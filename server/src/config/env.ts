import { z } from 'zod';

const booleanFlag = z.enum(['true', 'false']).transform((value) => value === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  DATABASE_URL: z.url(),
  /** URL pública desta API, usada pelo provedor para enviar notificações. */
  PUBLIC_URL: z.url(),
  /** Quantos proxies confiáveis há na frente. Confiar em todos deixaria o cliente forjar o IP. */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  COOKIE_SECURE: booleanFlag.default(true),
  ORDER_TOKEN_SECRET: z.string().min(32),
  ADMIN_EMAIL: z.email(),
  ADMIN_PASSWORD: z.string().min(12),
  PAGSMILE_BASE_URL: z.url().default('https://gateway-test.pagsmile.com'),
  PAGSMILE_APP_ID: z.string().min(1).max(32),
  PAGSMILE_SECURITY_KEY: z.string().min(1),
  PAGSMILE_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(8000),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }).default('amqp://guest:guest@localhost:5672'),
  /** all roda tudo no mesmo processo; api e worker dividem o trabalho em dois. */
  PROCESS_ROLE: z.enum(['all', 'api', 'worker']).default('all'),
  WORKER_INTERVAL_MS: z.coerce.number().int().min(100).default(2000),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Só o nome da variável e o motivo: o valor pode ser um segredo.
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuração inválida:\n${problems.join('\n')}`);
  }
  return result.data;
}
