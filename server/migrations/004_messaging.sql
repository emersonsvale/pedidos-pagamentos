-- Caixa de saída: o evento nasce na mesma transação que mudou o pedido e só sai daqui depois
-- que o RabbitMQ confirma o recebimento.
CREATE TABLE outbox (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id        uuid NOT NULL DEFAULT gen_random_uuid(),
  type            text NOT NULL,
  order_id        uuid NOT NULL REFERENCES orders (id),
  correlation_id  text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Separação do pedido, criada por quem consome a fila. Uma linha por pedido: receber a mesma
-- mensagem duas vezes não separa duas vezes.
CREATE TABLE fulfillments (
  order_id    uuid PRIMARY KEY REFERENCES orders (id),
  status      text NOT NULL CHECK (status IN ('queued', 'cancelled')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
