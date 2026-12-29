import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Token que dá ao comprador acesso ao próprio pedido, sem exigir cadastro. Ele é derivado do id
 * em vez de sorteado, para que repetir a criação com a mesma chave devolva o mesmo token sem
 * que ele precise ficar salvo no banco.
 */
export const orderToken = (secret: string, orderId: string) =>
  createHmac('sha256', secret).update(`order:${orderId}`).digest('base64url');

export function isOrderToken(secret: string, orderId: string, token: unknown): boolean {
  if (typeof token !== 'string') return false;
  const expected = Buffer.from(orderToken(secret, orderId));
  const received = Buffer.from(token);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
