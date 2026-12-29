import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getOrder, listOrders, orderStatus } from '../domain/orders.js';
import { pageQuery } from '../domain/pagination.js';
import { createProduct, listProducts, productInput, updateProduct } from '../domain/products.js';
import { customersQuery, getOverview, listCustomers, overviewQuery } from '../domain/reports.js';
import { AdminAuth } from './admin-auth.js';
import type { Deps } from './app.js';

const idParam = z.object({ id: z.uuid() });
const loginInput = z.strictObject({ email: z.string().max(200), password: z.string().max(200) });
const ordersQuery = pageQuery.extend({
  status: orderStatus.optional(),
  email: z.string().max(200).optional(),
});

export const adminRoutes =
  ({ env, db }: Deps): FastifyPluginAsync =>
  async (app) => {
    const auth = new AdminAuth(db, env);

    app.post(
      '/login',
      { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const { email, password } = loginInput.parse(request.body);
        await auth.login(email, password, reply);
        return reply.status(204).send();
      },
    );

    // Tudo registrado aqui dentro exige sessão: uma rota nova já nasce protegida.
    await app.register(async (secured) => {
      secured.addHook('onRequest', auth.guard);

      secured.get('/session', async () => ({ email: env.ADMIN_EMAIL }));
      secured.post('/logout', async (request, reply) => {
        await auth.logout(request, reply);
        return reply.status(204).send();
      });

      secured.get('/overview', async (request) =>
        getOverview(db, overviewQuery.parse(request.query).days),
      );
      secured.get('/customers', async (request) =>
        listCustomers(db, customersQuery.parse(request.query)),
      );

      secured.get('/orders', async (request) => listOrders(db, ordersQuery.parse(request.query)));
      secured.get('/orders/:id', async (request) => getOrder(db, idParam.parse(request.params).id));

      secured.get('/products', async (request) =>
        listProducts(db, { ...pageQuery.parse(request.query), includeInactive: true }),
      );
      secured.post('/products', async (request, reply) =>
        reply.status(201).send(await createProduct(db, productInput.parse(request.body))),
      );
      secured.put('/products/:id', async (request) =>
        updateProduct(db, idParam.parse(request.params).id, productInput.parse(request.body)),
      );
    });
  };
