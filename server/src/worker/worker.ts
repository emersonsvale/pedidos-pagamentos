import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/pool.js';
import { ProviderError } from '../payments/provider.js';
import type { PaymentService } from '../payments/service.js';

const BATCH = 10;
/** Depois de tantas consultas sem definição (cerca de três dias), para de perguntar. */
const MAX_CHECKS = 80;
const MAX_WEBHOOK_ATTEMPTS = 12;

interface Job {
  outTradeNo: string;
  correlationId: string;
  source: 'webhook' | 'reconciliation';
}

/**
 * Processa as notificações recebidas e confere as cobranças em aberto. Várias instâncias podem
 * rodar juntas: SKIP LOCKED divide as linhas e o próximo horário, gravado já na retirada, faz
 * a tarefa voltar sozinha se o processo cair no meio.
 */
export class Worker {
  private timer?: NodeJS.Timeout;
  private running: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly db: Db,
    private readonly payments: PaymentService,
    private readonly log: FastifyBaseLogger,
    private readonly intervalMs: number,
  ) {}

  start() {
    const loop = async () => {
      await this.tick().catch((err: unknown) => this.log.error({ err }, 'falha no worker'));
      if (!this.stopped) this.timer = setTimeout(schedule, this.intervalMs);
    };
    const schedule = () => {
      this.running = loop();
    };
    schedule();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  async tick() {
    await Promise.all([this.processWebhooks(), this.reconcile()]);
  }

  private async processWebhooks() {
    const { rows } = await this.db.query<{
      id: string;
      out_trade_no: string;
      correlation_id: string;
      attempts: number;
    }>(
      `UPDATE webhook_inbox SET attempts = attempts + 1,
         next_attempt_at = now() + LEAST(interval '1 hour', interval '30 seconds' * 2 ^ attempts)
       WHERE id IN (SELECT id FROM webhook_inbox
         WHERE processed_at IS NULL AND next_attempt_at <= now()
         ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING id, out_trade_no, correlation_id, attempts`,
      [BATCH],
    );
    await Promise.all(
      rows.map(async (row) => {
        const done = await this.sync({
          outTradeNo: row.out_trade_no,
          correlationId: row.correlation_id,
          source: 'webhook',
        });
        if (!done && row.attempts < MAX_WEBHOOK_ATTEMPTS) return;
        if (!done) this.log.error({ inboxId: row.id }, 'notificação abandonada após tentativas');
        await this.db.query('UPDATE webhook_inbox SET processed_at = now() WHERE id = $1', [
          row.id,
        ]);
      }),
    );
  }

  private async reconcile() {
    const { rows } = await this.db.query<{ out_trade_no: string }>(
      `UPDATE payments SET check_attempts = check_attempts + 1,
         next_check_at = CASE WHEN check_attempts >= $2 THEN NULL
           ELSE now() + LEAST(interval '1 hour', interval '15 seconds' * 2 ^ LEAST(check_attempts, 8)) END
       WHERE id IN (SELECT id FROM payments WHERE next_check_at <= now()
         ORDER BY next_check_at LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING out_trade_no`,
      [BATCH, MAX_CHECKS],
    );
    await Promise.all(
      rows.map((row) =>
        this.sync({
          outTradeNo: row.out_trade_no,
          correlationId: randomUUID(),
          source: 'reconciliation',
        }),
      ),
    );
  }

  private async sync(job: Job): Promise<boolean> {
    const log = this.log.child({ reqId: job.correlationId, source: job.source });
    try {
      await this.payments.sync(job.outTradeNo, job.source, {
        correlationId: job.correlationId,
        log,
      });
      return true;
    } catch (error) {
      if (error instanceof ProviderError) {
        log.warn({ kind: error.kind, reason: error.reason }, 'consulta ao provedor falhou');
      } else {
        log.error({ err: error }, 'erro ao sincronizar cobrança');
      }
      return false;
    }
  }
}
