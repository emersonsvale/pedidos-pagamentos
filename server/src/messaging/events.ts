import { z } from 'zod';

export const eventType = z.enum(['order.created', 'order.paid', 'order.refunded']);
export type EventType = z.infer<typeof eventType>;

/**
 * Contrato publicado no exchange `orders`. Sem nome, e-mail ou CPF: quem precisar consulta o
 * pedido, e a fila não vira mais um lugar com dado pessoal. Campo novo é aceito sem quebrar
 * quem já consome.
 */
export const orderEvent = z.object({
  eventId: z.uuid(),
  type: eventType,
  orderId: z.uuid(),
  correlationId: z.string(),
  occurredAt: z.iso.datetime(),
});
export type OrderMessage = z.infer<typeof orderEvent>;
