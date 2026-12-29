import type { FastifyPluginAsync } from 'fastify';
import type { Db } from '../db/pool.js';

/** O RabbitMQ fica de fora de propósito: sem ele a loja vende e os eventos esperam no banco. */
export const healthRoutes =
  (db: Db): FastifyPluginAsync =>
  async (app) => {
    app.get('/live', { logLevel: 'warn' }, async () => ({ status: 'ok' }));
    app.get('/ready', { logLevel: 'warn' }, async (request, reply) => {
      try {
        await db.query('SELECT 1');
        return { status: 'ok' };
      } catch (err) {
        request.log.error({ err }, 'banco indisponível');
        return reply.status(503).send({ status: 'unavailable' });
      }
    });
  };
