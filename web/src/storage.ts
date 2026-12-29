/** Guarda no navegador o token que dá acesso a cada pedido, já que a loja não tem cadastro. */
const KEY = 'orders';

export interface SavedOrder {
  id: string;
  token: string;
  createdAt: string;
  totalCents: number;
}

export function savedOrders(): SavedOrder[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function saveOrder(order: SavedOrder) {
  const others = savedOrders().filter((o) => o.id !== order.id);
  localStorage.setItem(KEY, JSON.stringify([order, ...others].slice(0, 50)));
}
