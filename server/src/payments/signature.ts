import { createHmac, timingSafeEqual } from 'node:crypto';

/** Assinatura da Pagsmile: HMAC-SHA256 do corpo bruto, em hexadecimal. */
export const signBody = (secret: string, rawBody: Buffer) =>
  createHmac('sha256', secret).update(rawBody).digest('hex');

/**
 * Confere o cabeçalho `Pagsmile-Signature: t=<unix>,v2=<hex>`.
 *
 * O `t` não entra na conta do HMAC, então quem copiasse uma notificação poderia trocá-lo à
 * vontade: checar a idade daria falsa segurança. A proteção contra repetição é outra: a
 * notificação só dispara uma consulta ao provedor, e nunca muda o pedido por si só.
 */
export function isValidSignature(secret: string, rawBody: Buffer, header: unknown): boolean {
  if (typeof header !== 'string') return false;
  const parts = new Map(
    header.split(',').map((part) => {
      const at = part.indexOf('=');
      return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as const;
    }),
  );
  const received = parts.get('v2') ?? '';
  if (!/^\d+$/.test(parts.get('t') ?? '') || !/^[0-9a-f]{64}$/i.test(received)) return false;
  return timingSafeEqual(
    Buffer.from(received, 'hex'),
    Buffer.from(signBody(secret, rawBody), 'hex'),
  );
}
