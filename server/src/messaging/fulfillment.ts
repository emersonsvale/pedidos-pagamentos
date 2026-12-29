import { transaction, type Db } from '../db/pool.js';
import { recordEvent } from '../domain/orders.js';
import type { OrderMessage } from './events.js';

/**
 * Pedido pago entra na fila de separação; reembolsado sai dela. Funciona com mensagem repetida
 * e fora de ordem: se o reembolso chegar antes, a linha já nasce cancelada e o "pago" atrasado
 * não a ressuscita.
 */
export async function handleFulfillment(db: Db, message: OrderMessage): Promise<void> {
  if (message.type === 'order.created') return;
  const status = message.type === 'order.paid' ? 'queued' : 'cancelled';
  await transaction(db, async (tx) => {
    // Mesma ordem de travas do resto do sistema: primeiro o pedido.
    await tx.query('SELECT 1 FROM orders WHERE id = $1 FOR UPDATE', [message.orderId]);
    const { rowCount } = await tx.query(
      status === 'queued'
        ? `INSERT INTO fulfillments (order_id, status) VALUES ($1, 'queued')
           ON CONFLICT (order_id) DO NOTHING`
        : `INSERT INTO fulfillments (order_id, status) VALUES ($1, 'cancelled')
           ON CONFLICT (order_id) DO UPDATE SET status = 'cancelled', updated_at = now()
           WHERE fulfillments.status <> 'cancelled'`,
      [message.orderId],
    );
    if (!rowCount) return;
    await recordEvent(tx, {
      orderId: message.orderId,
      type: 'fulfillment_status',
      to: status,
      source: 'queue',
      correlationId: message.correlationId,
    });
  });
}
