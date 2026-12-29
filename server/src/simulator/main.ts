import { Simulator } from './simulator.js';

const port = Number(process.env.SIMULATOR_PORT ?? 4000);
const { app } = new Simulator({
  appId: process.env.PAGSMILE_APP_ID ?? 'app_simulador',
  securityKey: process.env.PAGSMILE_SECURITY_KEY ?? 'chave_simulador',
  publicUrl: process.env.SIMULATOR_PUBLIC_URL ?? `http://localhost:${port}`,
});
await app.listen({ port, host: '0.0.0.0' });
console.log(`Simulador da Pagsmile em http://localhost:${port}`);
