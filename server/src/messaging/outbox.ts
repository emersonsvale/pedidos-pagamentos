import { transaction, type Db, type Queryable } from '../db/pool.js';
import type { EventType, OrderMessage } from './events.js';

const BATCH = 50;

/** Recebe a conexão da transação que mudou o pedido: os dois são gravados ou nenhum é. */
export async function enqueue(
  tx: Queryable,
  event: { type: EventType; orderId: string; correlationId: string },
): Promise<void> {
  await tx.query('INSERT INTO outbox (type, order_id, correlation_id) VALUES ($1, $2, $3)', [
    event.type,
    event.orderId,
    event.correlationId,
  ]);
}

/**
 * Publica o que está na caixa de saída e apaga só depois da confirmação do broker. Se o processo
 * cair entre as duas coisas, a mensagem sai de novo: a entrega é "pelo menos uma vez" e quem
 * consome precisa ser idempotente.
 */
export async function flushOutbox(
  db: Db,
  publish: (messages: OrderMessage[]) => Promise<void>,
): Promise<number> {
  return transaction(db, async (tx) => {
    const { rows } = await tx.query<OrderMessage & { id: string; createdAt: Date }>(
      `SELECT id, event_id AS "eventId", type, order_id AS "orderId",
         correlation_id AS "correlationId", created_at AS "createdAt"
       FROM outbox ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [BATCH],
    );
    if (!rows.length) return 0;
    await publish(
      rows.map(({ id: _, createdAt, ...message }) => ({
        ...message,
        occurredAt: createdAt.toISOString(),
      })),
    );
    await tx.query('DELETE FROM outbox WHERE id = ANY($1::bigint[])', [rows.map((r) => r.id)]);
    return rows.length;
  });
}
