import type { Grind } from './api';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export const brl = (cents: number) => money.format(cents / 100);
export const when = (iso: string) => date.format(new Date(iso));

const LABELS: Record<string, string> = {
  awaiting_payment: 'Aguardando pagamento',
  paid: 'Pago',
  refunded: 'Reembolsado',
  creating: 'Gerando Pix',
  pending: 'Pix gerado',
  uncertain: 'Sem resposta do provedor',
  failed: 'Recusado',
  expired: 'Pix expirado',
  cancelled: 'Pix cancelado',
  superseded: 'Substituído por outro Pix',
};
export const statusLabel = (status: string | null) => (status && LABELS[status]) || status || '';

const SOURCES: Record<string, string> = {
  api: 'loja',
  webhook: 'aviso do provedor',
  reconciliation: 'conferência automática',
};
export const sourceLabel = (source: string) => SOURCES[source] ?? source;

export function eventLabel(event: { type: string; toStatus: string | null }): string {
  if (event.type === 'amount_mismatch') return 'Atenção: valor pago diferente do cobrado';
  if (event.type === 'duplicate_payment') return 'Atenção: segundo pagamento, precisa de reembolso';
  const subject = event.type === 'order_status' ? 'Pedido' : 'Cobrança';
  return `${subject}: ${statusLabel(event.toStatus)}`;
}

export const GRINDS: { value: Grind; option: string; label: string }[] = [
  { value: 'whole', option: 'Em grão', label: 'em grão' },
  { value: 'fine', option: 'Fina, espresso', label: 'moagem fina' },
  { value: 'medium', option: 'Média, coador', label: 'moagem média' },
  { value: 'coarse', option: 'Grossa, prensa', label: 'moagem grossa' },
];

export function itemName(name: string, grind?: Grind | null) {
  const label = GRINDS.find((g) => g.value === grind)?.label;
  return label ? `${name}, ${label}` : name;
}
