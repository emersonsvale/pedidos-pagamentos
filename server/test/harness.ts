import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { loadEnv } from '../src/config/env.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';
import { createProduct, type Product } from '../src/domain/products.js';
import { buildApp } from '../src/http/app.js';
import { PagsmileProvider } from '../src/payments/pagsmile.js';
import { PaymentService } from '../src/payments/service.js';
import { Simulator } from '../src/simulator/simulator.js';
import { Worker } from '../src/worker/worker.js';

/** CPF de teste publicado na documentação do sandbox da Pagsmile. */
export const TEST_CPF = '11032341882';

const address = (app: FastifyInstance) =>
  `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

/** API real, PostgreSQL real e provedor simulado via HTTP: só a Pagsmile é de mentira. */
export async function createHarness() {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error('Defina TEST_DATABASE_URL com um banco só para testes');
  if (!new URL(databaseUrl).pathname.endsWith('_test')) {
    throw new Error('Os testes apagam os dados: o nome do banco precisa terminar em _test');
  }
  await migrate(databaseUrl);

  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: databaseUrl,
    PUBLIC_URL: 'http://127.0.0.1',
    COOKIE_SECURE: 'false',
    ORDER_TOKEN_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
    ADMIN_EMAIL: 'admin@example.com',
    ADMIN_PASSWORD: 'senha-de-teste-123',
    PAGSMILE_APP_ID: 'app_teste',
    PAGSMILE_SECURITY_KEY: 'chave_teste',
  });
  const db = createPool(databaseUrl);
  const simulator = new Simulator({
    appId: env.PAGSMILE_APP_ID,
    securityKey: env.PAGSMILE_SECURITY_KEY,
    publicUrl: 'http://simulador',
  });
  await simulator.app.listen({ port: 0, host: '127.0.0.1' });

  // A porta da API só existe depois do listen, por isso a URL de aviso é preenchida em seguida.
  const config = {
    baseUrl: address(simulator.app),
    appId: env.PAGSMILE_APP_ID,
    securityKey: env.PAGSMILE_SECURITY_KEY,
    timeoutMs: 300,
    notifyUrl: '',
  };
  const payments = new PaymentService(db, new PagsmileProvider(config));
  const app = await buildApp({ env, db, payments });
  await app.listen({ port: 0, host: '127.0.0.1' });
  config.notifyUrl = `${address(app)}/webhooks/pagsmile`;
  const worker = new Worker(db, payments, app.log, 1000);

  let ip = 0;
  /** Cada chamada sai de um IP, para o limite de requisições não interferir nos testes. */
  const request = (
    method: 'GET' | 'POST' | 'PUT',
    url: string,
    body?: object | string,
    headers: Record<string, string> = {},
  ) => {
    ip++;
    return app.inject({
      method,
      url,
      headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { payload: body }),
      remoteAddress: `10.0.${ip >> 8}.${ip & 255}`,
    });
  };

  const product = (priceCents = 3490, coffees: string[] = []): Promise<Product> =>
    createProduct(db, {
      sku: `T-${randomUUID().toUpperCase()}`,
      name: 'Produto de teste',
      description: '',
      priceCents,
      coffees,
      active: true,
    });

  const orderBody = (item: Product, quantity = 2) => ({
    customer: { name: 'Pessoa de Teste', email: 'teste@example.com' },
    items: [{ productId: item.id, quantity }],
    expectedTotalCents: item.priceCents * quantity,
  });

  const placeOrder = async (item?: Product, quantity?: number) => {
    const body = orderBody(item ?? (await product()), quantity);
    const response = await request('POST', '/api/orders', body, {
      'idempotency-key': randomUUID(),
    });
    const { order, accessToken } = response.json();
    const headers = { 'x-order-token': accessToken as string };
    return {
      id: order.id as string,
      get: async () => (await request('GET', `/api/orders/${order.id}`, undefined, headers)).json(),
      pay: () => request('POST', `/api/orders/${order.id}/payments`, { cpf: TEST_CPF }, headers),
    };
  };

  /** Antecipa os prazos do worker e roda uma passada, sem esperar o relógio. */
  const runWorker = async () => {
    await db.query('UPDATE payments SET next_check_at = now() WHERE next_check_at IS NOT NULL');
    await db.query('UPDATE webhook_inbox SET next_attempt_at = now() WHERE processed_at IS NULL');
    await worker.tick();
  };

  const loginAdmin = async () => {
    const response = await request('POST', '/api/admin/login', {
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    return { cookie: String(response.headers['set-cookie']).split(';')[0]! };
  };

  return {
    env,
    db,
    app,
    simulator,
    request,
    product,
    orderBody,
    placeOrder,
    runWorker,
    loginAdmin,
    lastTrade: () => [...simulator.trades.values()].at(-1)!,
    reset: async () => {
      simulator.trades.clear();
      simulator.failures.length = 0;
      simulator.payCalls = 0;
      await db.query(`TRUNCATE products, orders, order_items, payments, order_events,
        webhook_inbox, admin_sessions, product_views,
        outbox, fulfillments RESTART IDENTITY`);
    },
    close: async () => {
      await app.close();
      await simulator.app.close();
      await db.end();
    },
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
