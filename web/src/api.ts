export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  priceCents: number;
  /** Cafés que vêm no produto, cada um com a sua moagem. */
  coffees: string[];
  active: boolean;
}
export type Grind = 'whole' | 'fine' | 'medium' | 'coarse';
export interface OrderSummary {
  id: string;
  customerName: string;
  customerEmail: string;
  status: string;
  totalCents: number;
  createdAt: string;
}
export interface Payment {
  id: string;
  status: string;
  amountCents: number;
  qrCode: string | null;
  payUrl: string | null;
}
export interface OrderDetail extends OrderSummary {
  items: {
    productId: string;
    name: string;
    coffees: { name: string; grind: Grind }[];
    unitPriceCents: number;
    quantity: number;
  }[];
  payments: Payment[];
  history: {
    type: string;
    fromStatus: string | null;
    toStatus: string | null;
    source: string;
    createdAt: string;
  }[];
}
export interface ProductStats {
  id: string;
  sku: string;
  name: string;
  sold: number;
  revenueCents: number;
  views: number;
}
export interface Totals {
  revenueCents: number;
  paidOrders: number;
  orders: number;
}
export interface Overview {
  current: Totals;
  previous: Totals;
  daily: { day: string; revenueCents: number; paidOrders: number }[];
  bestSellers: ProductStats[];
  worstSellers: ProductStats[];
  mostViewed: ProductStats[];
}
export interface Customer {
  id: string;
  name: string;
  email: string;
  orders: number;
  paidCents: number;
  lastOrderAt: string;
}
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  options: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${url}`, {
      method,
      headers: {
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(0, 'network', 'Sem conexão com o servidor. Tente de novo.');
  }
  if (response.status === 204) return undefined as T;
  const json = await response.json().catch(() => null);
  if (!response.ok || json === null) {
    const detail = json?.error?.details?.[0]?.message;
    const message = json?.error?.message ?? 'O servidor não respondeu como esperado.';
    throw new ApiError(
      response.status,
      json?.error?.code ?? 'unknown',
      detail ? `${message}: ${detail}` : message,
    );
  }
  return json as T;
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Algo deu errado.';
