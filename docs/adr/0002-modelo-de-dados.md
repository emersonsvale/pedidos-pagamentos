# 2. Modelo de dados, índices e migrações

## Decisão

**Dinheiro é inteiro, em centavos.** A conversão para o decimal do provedor acontece só no cliente da Pagsmile e recusa valores com mais de duas casas em vez de arredondar.

**O pedido guarda uma cópia do nome e do preço.** Mudar o produto não muda um pedido feito.

**Pedido e cobrança são tabelas diferentes.** Um pedido pode ter várias tentativas de Pix: uma expira, outra é paga. O estado do pedido é simples (aguardando, pago, reembolsado); a complexidade fica na cobrança.

**`order_events` registra cada mudança**, com origem (API, notificação, reconciliação) e o id de correlação que aparece nos logs.

**A moagem é uma lista, na ordem dos cafés do produto.** `products.coffees` diz quais cafés vêm no produto: vazio para uma caneca, um para o pacote, quatro para o kit. `order_items` copia essa lista e guarda uma moagem para cada café. Um `CHECK` exige o mesmo tamanho nas duas. O mesmo produto em duas moagens são duas linhas. Uma tabela filha traria mais uma junção em toda leitura para uma lista curta que nunca é consultada sozinha.

**Acesso a produto é somado por dia**, sem identificar ninguém. Responde "o que mais olham" e não cresce com o tráfego.

**Cliente é o e-mail do pedido.** A loja não tem cadastro, então a lista de clientes do admin é um agrupamento de `orders`, e não uma tabela a manter em dia.

### Índices e para que servem

| Índice                                      | Consulta ou garantia                                         |
| ------------------------------------------- | ------------------------------------------------------------ |
| `orders.idempotency_key` único              | Um pedido por tentativa de compra                            |
| `payments_one_open_per_order_idx`           | Único e parcial: no máximo uma cobrança em aberto por pedido |
| `payments.out_trade_no` único               | Identifica a cobrança no provedor                            |
| `orders_page_idx`, `orders_status_page_idx` | Lista do admin, com e sem filtro de status                   |
| `products_active_page_idx`                  | Vitrine, só com produtos ativos                              |
| `payments_next_check_idx`                   | Parcial: cobranças que o worker precisa conferir             |
| `webhook_inbox_pending_idx`                 | Parcial: notificações ainda não processadas                  |
| `orders_customer_idx`                       | Clientes do admin e pedidos de um cliente                    |
| `product_views_day_idx`                     | Mais acessados no período                                    |

Os parciais ficam pequenos mesmo com muitos pedidos, porque cobrança encerrada sai do índice.

**Paginação por cursor** `(created_at, id)`, e não por `OFFSET`: a página 500 custa o mesmo que a primeira e um pedido novo não desloca os outros. A data viaja como texto porque o `Date` do JavaScript perde os microssegundos do PostgreSQL e a paginação pularia linhas.

**Status em `text` com `CHECK`**, não `ENUM`: acrescentar um valor é uma migração simples e transacional.

## Migrações

Arquivos `.sql` numerados, aplicados em ordem por um comando separado da aplicação. Cada arquivo é uma transação. Um advisory lock evita execução dupla. Não há migração de volta: a correção é outra migração, e as mudanças precisam ser compatíveis com a versão anterior do código (acrescentar, migrar os dados, remover em outro deploy).
