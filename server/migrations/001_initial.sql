CREATE TABLE products (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku          text NOT NULL UNIQUE,
  name         text NOT NULL,
  description  text NOT NULL DEFAULT '',
  price_cents  integer NOT NULL CHECK (price_cents > 0),
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_active_page_idx ON products (created_at DESC, id DESC) WHERE active;

CREATE TABLE orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key  uuid NOT NULL UNIQUE,
  request_hash     text NOT NULL,
  customer_name    text NOT NULL,
  customer_email   text NOT NULL,
  status           text NOT NULL DEFAULT 'awaiting_payment'
                   CHECK (status IN ('awaiting_payment', 'paid', 'refunded')),
  total_cents      integer NOT NULL CHECK (total_cents > 0),
  currency         char(3) NOT NULL DEFAULT 'BRL',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_page_idx ON orders (created_at DESC, id DESC);
CREATE INDEX orders_status_page_idx ON orders (status, created_at DESC, id DESC);

-- Nome e preço são copiados: mudar o produto não pode mudar um pedido já feito.
CREATE TABLE order_items (
  order_id          uuid NOT NULL REFERENCES orders (id),
  product_id        uuid NOT NULL REFERENCES products (id),
  product_name      text NOT NULL,
  unit_price_cents  integer NOT NULL CHECK (unit_price_cents > 0),
  quantity          integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id         uuid NOT NULL REFERENCES orders (id),
  out_trade_no     text NOT NULL UNIQUE,
  trade_no         text,
  amount_cents     integer NOT NULL CHECK (amount_cents > 0),
  currency         char(3) NOT NULL DEFAULT 'BRL',
  status           text NOT NULL DEFAULT 'creating'
                   CHECK (status IN ('creating', 'pending', 'uncertain', 'paid', 'failed',
                                     'expired', 'cancelled', 'superseded', 'refunded')),
  provider_status  text,
  qr_code          text,
  pay_url          text,
  check_attempts   integer NOT NULL DEFAULT 0,
  next_check_at    timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
-- A garantia final contra cobrança duplicada: no máximo uma cobrança em aberto por pedido.
CREATE UNIQUE INDEX payments_one_open_per_order_idx ON payments (order_id)
  WHERE status IN ('creating', 'pending', 'uncertain');
CREATE INDEX payments_order_idx ON payments (order_id);
CREATE INDEX payments_next_check_idx ON payments (next_check_at) WHERE next_check_at IS NOT NULL;

CREATE TABLE order_events (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id        uuid NOT NULL REFERENCES orders (id),
  payment_id      uuid REFERENCES payments (id),
  type            text NOT NULL,
  from_status     text,
  to_status       text,
  source          text NOT NULL,
  correlation_id  text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, id);

-- Caixa de entrada: guarda a notificação antes de responder 200 ao provedor.
-- O corpo não é salvo porque traz dados pessoais do pagador; o provedor é reconsultado.
CREATE TABLE webhook_inbox (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  body_hash        text NOT NULL UNIQUE,
  out_trade_no     text NOT NULL,
  trade_status     text NOT NULL,
  correlation_id   text NOT NULL,
  attempts         integer NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  processed_at     timestamptz,
  received_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhook_inbox_pending_idx ON webhook_inbox (next_attempt_at) WHERE processed_at IS NULL;

CREATE TABLE admin_sessions (
  token_hash  text PRIMARY KEY,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
