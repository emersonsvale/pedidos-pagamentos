import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { Env } from '../config/env.js';
import type { Db } from '../db/pool.js';
import { AppError } from '../domain/errors.js';
import type { PaymentService } from '../payments/service.js';
import { adminRoutes } from './admin-routes.js';
import { publicRoutes } from './public-routes.js';
import { webhookRoutes } from './webhook-routes.js';

export interface Deps {
  env: Env;
  db: Db;
  payments: PaymentService;
}

const WEB_DIR = fileURLToPath(new URL('../../../web/dist', import.meta.url));

/** Aceita o id de quem chamou só se for inofensivo para o log; senão, gera um. */
function requestId(header: unknown): string {
  return typeof header === 'string' && /^[\w-]{8,64}$/.test(header) ? header : randomUUID();
}

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const { env, db } = deps;
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-order-token"]'],
    },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 64 * 1024,
    genReqId: (req) => requestId(req.headers['x-request-id']),
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  app.setErrorHandler((error: FastifyError | AppError | ZodError, request, reply) => {
    const send = (status: number, code: string, message: string, details?: unknown) =>
      reply.status(status).send({ error: { code, message, details, requestId: request.id } });

    if (error instanceof AppError) return send(error.statusCode, error.code, error.message);
    if (error instanceof ZodError) {
      const details = error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return send(400, 'validation_error', 'Dados inválidos', details);
    }
    if (error.statusCode === 429) {
      return send(429, 'too_many_requests', 'Muitas tentativas. Aguarde um minuto');
    }
    if (error.statusCode && error.statusCode < 500) {
      return send(error.statusCode, 'bad_request', 'Requisição inválida');
    }
    request.log.error({ err: error }, 'erro não tratado');
    return send(500, 'internal_error', 'Erro interno');
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        // Só faz sentido com HTTPS; em http://localhost quebraria o carregamento.
        upgradeInsecureRequests: env.COOKIE_SECURE ? [] : null,
      },
    },
    strictTransportSecurity: env.COOKIE_SECURE,
  });
  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  app.get('/health/live', { logLevel: 'warn' }, async () => ({ status: 'ok' }));
  app.get('/health/ready', { logLevel: 'warn' }, async (request, reply) => {
    try {
      await db.query('SELECT 1');
      return { status: 'ok' };
    } catch (err) {
      request.log.error({ err }, 'banco indisponível');
      return reply.status(503).send({ status: 'unavailable' });
    }
  });

  await app.register(publicRoutes(deps), { prefix: '/api' });
  await app.register(adminRoutes(deps), { prefix: '/api/admin' });
  await app.register(webhookRoutes(deps), { prefix: '/webhooks' });

  const hasWeb = existsSync(WEB_DIR);
  if (hasWeb) await app.register(fastifyStatic, { root: WEB_DIR });
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !/^\/(api|webhooks|assets)\//.test(request.url);
    if (hasWeb && isPage) return reply.sendFile('index.html');
    return reply.status(404).send({
      error: { code: 'not_found', message: 'Rota não encontrada', requestId: request.id },
    });
  });
  return app;
}
