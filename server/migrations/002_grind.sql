-- Só acrescenta: a versão anterior do código continua funcionando durante o deploy.
-- Cafés que vêm no produto, cada um com a sua moagem. Vazio: o produto não tem moagem.
ALTER TABLE products ADD COLUMN coffees text[] NOT NULL DEFAULT '{}';

ALTER TABLE order_items
  -- A moagem escolhida para cada café, na mesma ordem. O nome é copiado, como o do produto.
  ADD COLUMN coffees text[] NOT NULL DEFAULT '{}',
  ADD COLUMN grinds text[] NOT NULL DEFAULT '{}'
    CONSTRAINT order_items_grinds_valid CHECK (grinds <@ ARRAY['whole', 'fine', 'medium', 'coarse']),
  ADD CONSTRAINT order_items_grinds_match CHECK (cardinality(grinds) = cardinality(coffees)),
  -- O mesmo produto pode entrar duas vezes no pedido, uma em cada moagem.
  DROP CONSTRAINT order_items_pkey,
  ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ADD CONSTRAINT order_items_line_key UNIQUE (order_id, product_id, grinds);
