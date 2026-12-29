-- Só acrescenta: a versão anterior do código continua funcionando durante o deploy.
ALTER TABLE products ADD COLUMN grindable boolean NOT NULL DEFAULT false;

ALTER TABLE order_items
  ADD COLUMN grind text CHECK (grind IN ('whole', 'fine', 'medium', 'coarse')),
  -- O mesmo café pode entrar duas vezes no pedido, uma em cada moagem.
  DROP CONSTRAINT order_items_pkey,
  ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ADD CONSTRAINT order_items_line_key UNIQUE NULLS NOT DISTINCT (order_id, product_id, grind);
