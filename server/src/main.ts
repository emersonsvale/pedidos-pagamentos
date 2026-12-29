import { loadEnv } from './config/env.js';
import { createPool } from './db/pool.js';
import { buildApp } from './http/app.js';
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
const app = await buildApp({ env, db, payments });
const worker = new Worker(db, payments, app.log, env.WORKER_INTERVAL_MS);

// Uma conexão ociosa que cai emite "error" no pool; sem este ouvinte, o processo morreria.
db.on('error', (err) => app.log.error({ err }, 'conexão ociosa com o banco caiu'));

await app.listen({ port: env.PORT, host: '0.0.0.0' });
worker.start();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'encerrando');
    void app
      .close()
      .then(() => worker.stop())
      .then(() => db.end())
      .then(() => process.exit(0));
  });
}
