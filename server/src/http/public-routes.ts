import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isValidCpf } from '../domain/cpf.js';
import { AppError, notFound } from '../domain/errors.js';
import { isOrderToken, orderToken } from '../domain/order-token.js';
import { createOrder, getOrder, orderInput } from '../domain/orders.js';
import { pageQuery } from '../domain/pagination.js';
import { getActiveProduct, listProducts } from '../domain/products.js';
import { countView } from '../domain/reports.js';
import type { Deps } from './app.js';

const idParam = z.object({ id: z.uuid() });
const paymentInput = z.strictObject({
  cpf: z
    .string()
    .max(20)
    .transform((value) => value.replace(/\D/g, ''))
    .refine(isValidCpf, 'CPF inválido'),
});

const writeLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

export const publicRoutes =
  ({ env, db, payments }: Deps): FastifyPluginAsync =>
  async (app) => {
    /** Quem não tem o token recebe 404, para não revelar quais pedidos existem. */
    const authorizedOrderId = (request: FastifyRequest): string => {
      const { id } = idParam.parse(request.params);
      if (!isOrderToken(env.ORDER_TOKEN_SECRET, id, request.headers['x-order-token'])) {
        throw notFound('Pedido');
      }
      return id;
    };

    app.get('/products', async (request) => listProducts(db, pageQuery.parse(request.query)));

    app.get('/products/:id', async (request) =>
      getActiveProduct(db, idParam.parse(request.params).id),
    );

    app.post('/products/:id/views', async (request, reply) => {
      await countView(db, idParam.parse(request.params).id);
      return reply.status(204).send();
    });

    app.post('/orders', writeLimit, async (request, reply) => {
      const key = z.uuid().safeParse(request.headers['idempotency-key']);
      if (!key.success) {
        throw new AppError(
          400,
          'idempotency_key_required',
          'Envie o cabeçalho Idempotency-Key com um UUID',
        );
      }
      const input = orderInput.parse(request.body);
      const { id, created } = await createOrder(db, key.data, input, request.id);
      return reply.status(created ? 201 : 200).send({
        order: await getOrder(db, id),
        accessToken: orderToken(env.ORDER_TOKEN_SECRET, id),
      });
    });

    app.get('/orders/:id', async (request) => getOrder(db, authorizedOrderId(request)));

    app.post('/orders/:id/payments', writeLimit, async (request) => {
      const id = authorizedOrderId(request);
      const { cpf } = paymentInput.parse(request.body);
      await payments.start(id, cpf, { correlationId: request.id, log: request.log });
      return getOrder(db, id);
    });
  };
