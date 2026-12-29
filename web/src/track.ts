import { api } from './api';

const seen = new Set<string>();

/** Conta o acesso a um produto, uma vez por visita. Falhar aqui não pode atrapalhar a compra. */
export function trackView(productId: string) {
  if (seen.has(productId)) return;
  seen.add(productId);
  api('POST', `/products/${productId}/views`).catch(() => {});
}
