import Fastify from 'fastify';
import { loadEnv } from './config/env.js';
import { createPool } from './db/pool.js';
import { buildApp } from './http/app.js';
import { healthRoutes } from './http/health.js';
import { Broker } from './messaging/broker.js';
import { handleFulfillment } from './messaging/fulfillment.js';
import { PagsmileProvider } from './payments/pagsmile.js';
import { PaymentService } from './payments/service.js';
import { Worker } from './worker/worker.js';

const env = loadEnv();
const db = createPool(env.DATABASE_URL);
const provider = new PagsmileProvider({
  baseUrl: env.PAGSMILE_BASE_URL,
  appId: env.PAGSMILE_APP_ID,
  securityKey: env.PAGSMILE_SECURITY_KEY,
  timeoutMs: env.PAGSMILE_TIMEOUT_MS,
  notifyUrl: new URL('/webhooks/pagsmile', env.PUBLIC_URL).href,
});
const payments = new PaymentService(db, provider);

// O mesmo programa roda inteiro ou dividido, para a API e o trabalho de fundo escalarem à parte.
const runsApi = env.PROCESS_ROLE !== 'worker';
const runsWorker = env.PROCESS_ROLE !== 'api';

const app = runsApi
  ? await buildApp({ env, db, payments })
  : Fastify({ logger: { level: env.LOG_LEVEL } });
if (!runsApi) await app.register(healthRoutes(db), { prefix: '/health' });

// Uma conexão ociosa que cai emite "error" no pool; sem este ouvinte, o processo morreria.
db.on('error', (err) => app.log.error({ err }, 'conexão ociosa com o banco caiu'));

const background = runsWorker
  ? [
      new Worker(db, payments, app.log, env.WORKER_INTERVAL_MS),
      new Broker(db, (message) => handleFulfillment(db, message), app.log, {
        url: env.RABBITMQ_URL,
        intervalMs: env.WORKER_INTERVAL_MS,
      }),
    ]
  : [];

await app.listen({ port: env.PORT, host: '0.0.0.0' });
for (const job of background) job.start();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'encerrando');
    void app
      .close()
      .then(() => Promise.all(background.map((job) => job.stop())))
      .then(() => db.end())
      .then(() => process.exit(0));
  });
}
