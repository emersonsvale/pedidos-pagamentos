import { createHash } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../domain/errors.js';
import { isValidSignature } from '../payments/signature.js';
import type { Deps } from './app.js';

const notification = z.object({
  app_id: z.string(),
  out_trade_no: z.string().min(1).max(64),
  trade_status: z.string().min(1).max(40),
});

export const webhookRoutes =
  ({ env, db }: Deps): FastifyPluginAsync =>
  async (app) => {
    // A assinatura vale para os bytes recebidos, então aqui o JSON não é interpretado antes.
    app.removeAllContentTypeParsers();
    app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
      done(null, body);
    });

    app.post('/pagsmile', async (request, reply) => {
      const raw = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const signature = request.headers['pagsmile-signature'];
      if (!isValidSignature(env.PAGSMILE_SECURITY_KEY, raw, signature)) {
        request.log.warn('notificação com assinatura inválida');
        throw new AppError(401, 'invalid_signature', 'Assinatura inválida');
      }

      let json: unknown;
      try {
        json = JSON.parse(raw.toString('utf8'));
      } catch {
        throw new AppError(400, 'invalid_json', 'JSON inválido');
      }
      const event = notification.parse(json);
      if (event.app_id !== env.PAGSMILE_APP_ID) {
        throw new AppError(400, 'unknown_app', 'app_id desconhecido');
      }

      // Só persiste e responde: a Pagsmile pede retorno rápido. O worker faz o resto.
      const { rowCount } = await db.query(
        `INSERT INTO webhook_inbox (body_hash, out_trade_no, trade_status, correlation_id)
         VALUES ($1, $2, $3, $4) ON CONFLICT (body_hash) DO NOTHING`,
        [
          createHash('sha256').update(raw).digest('hex'),
          event.out_trade_no,
          event.trade_status,
          request.id,
        ],
      );
      request.log.info(
        { status: event.trade_status, duplicate: !rowCount },
        'notificação recebida',
      );
      return reply.type('text/plain').send('success');
    });
  };
