-- Acessos somados por dia: responde "o que mais olham" sem guardar quem olhou.
CREATE TABLE product_views (
  product_id  uuid NOT NULL REFERENCES products (id),
  day         date NOT NULL,
  views       integer NOT NULL DEFAULT 1,
  PRIMARY KEY (product_id, day)
);
CREATE INDEX product_views_day_idx ON product_views (day);

-- Clientes são agrupados pelo e-mail do pedido, já que a loja não tem cadastro.
CREATE INDEX orders_customer_idx ON orders (lower(customer_email), created_at DESC);
