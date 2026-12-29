# Pedidos e pagamentos

Loja de café fictícia (Torra) com catálogo, pedidos, cobrança Pix pela Pagsmile e área administrativa. O foco é o caminho do dinheiro: o que acontece quando o comprador clica duas vezes, quando o provedor não responde, quando a notificação se perde, chega repetida ou é falsa.

## Rodar em um comando

Precisa de Docker com Compose.

```bash
docker compose up --build
```

- Loja: http://localhost:3000
- Admin: http://localhost:3000/admin, com `admin@example.com` e `senha-local-123` (só para uso local)

O Compose sobe PostgreSQL, migrações, produtos de exemplo, a aplicação e um **simulador da Pagsmile**, para testar tudo sem credenciais. Na página do pedido, "Abrir página de pagamento" leva ao simulador, onde dá para pagar, expirar ou reembolsar a cobrança. CPF de teste publicado pela Pagsmile: `110.323.418-82`.

## Stack

| Parte          | Escolha                                                             |
| -------------- | ------------------------------------------------------------------- |
| API e worker   | Node 22, TypeScript, Fastify 5, Zod 4                               |
| Banco          | PostgreSQL 16, SQL direto com `pg`, migrações em arquivos `.sql`    |
| Front-end      | Vue 3, Vite, three.js                                               |
| Pagamento      | Pagsmile, Pix (`/trade/pay`, `/trade/query` e notificação assinada) |
| Testes         | Vitest contra um PostgreSQL real e o simulador, sem mocks de banco  |
| Infraestrutura | Docker, Docker Compose, GitHub Actions                              |

## Arquitetura

Um processo Node serve a API, o front-end compilado e o worker. O PostgreSQL é a única dependência com estado.

```mermaid
flowchart LR
  B[Navegador] -->|/api| H[HTTP: rotas e autenticação]
  H --> D[Domínio: produtos e pedidos]
  H --> P[Serviço de pagamentos]
  P -->|cria cobrança| G[Pagsmile]
  G -->|notificação assinada| W[Webhook]
  W --> I[(webhook_inbox)]
  K[Worker] --> I
  K --> P
  P -->|consulta estado| G
  D --> DB[(PostgreSQL)]
  P --> DB
```

| Pasta                  | Responsabilidade                                                         |
| ---------------------- | ------------------------------------------------------------------------ |
| `server/src/domain`    | Regras de produto, pedido, dinheiro, CPF e transições de cobrança        |
| `server/src/payments`  | Contrato do provedor, cliente Pagsmile, assinatura e serviço de cobrança |
| `server/src/worker`    | Processa notificações e reconcilia cobranças em aberto                   |
| `server/src/http`      | Rotas, validação de entrada, autenticação e formato dos erros            |
| `server/src/simulator` | Imitação local da Pagsmile, usada no Compose e nos testes                |
| `web/src`              | Loja, acompanhamento do pedido e admin                                   |

### Decisões (ADRs)

1. [Um monólito em módulos](docs/adr/0001-monolito-modular.md)
2. [Modelo de dados, índices e migrações](docs/adr/0002-modelo-de-dados.md)
3. [Pedidos e cobranças sem duplicidade](docs/adr/0003-idempotencia.md)
4. [Timeout, indisponibilidade e estados incertos](docs/adr/0004-falhas-do-provedor.md)
5. [Notificação avisa, consulta confirma](docs/adr/0005-notificacoes.md)
6. [O que é assíncrono hoje e quando entra mensageria](docs/adr/0006-assincrono-e-evolucao.md)
7. [Acesso do comprador, do admin e dados pessoais](docs/adr/0007-acesso-e-dados-pessoais.md)

### Modelo de dados

```mermaid
erDiagram
  products ||--o{ order_items : "aparece em"
  orders ||--|{ order_items : contem
  orders ||--o{ payments : "tentativas de"
  orders ||--o{ order_events : historico
  payments ||--o{ order_events : "origina"
  orders {
    uuid idempotency_key UK
    text request_hash
    text status
    int total_cents
  }
  payments {
    text out_trade_no UK
    text status
    int amount_cents
    timestamptz next_check_at
  }
  webhook_inbox {
    text body_hash UK
    text out_trade_no
    timestamptz processed_at
  }
```

Valores são inteiros em centavos. Nome e preço do item são copiados para o pedido. Detalhes e índices no [ADR 2](docs/adr/0002-modelo-de-dados.md).

## Desenvolvimento sem Docker

Precisa de Node 22 e PostgreSQL 16, com os bancos `pedidos` e `pedidos_test` criados.

```bash
npm ci
cp .env.example .env        # preencha ORDER_TOKEN_SECRET e ADMIN_PASSWORD
npm run migrate && npm run seed
npm run simulator           # terminal 1, porta 4000
npm run dev:server          # terminal 2, porta 3000
npm run dev:web             # terminal 3, com recarga automática
```

### Configuração

A aplicação valida as variáveis ao iniciar e para com o nome da que estiver errada, sem mostrar o valor.

| Variável                                   | Para quê                                                           |
| ------------------------------------------ | ------------------------------------------------------------------ |
| `DATABASE_URL`                             | Conexão com o PostgreSQL                                           |
| `PUBLIC_URL`                               | Endereço público da API, usado na `notify_url` enviada ao provedor |
| `ORDER_TOKEN_SECRET`                       | Assina o token de acesso ao pedido (mínimo de 32 caracteres)       |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`            | Acesso administrativo                                              |
| `PAGSMILE_BASE_URL`                        | `https://gateway-test.pagsmile.com` no sandbox                     |
| `PAGSMILE_APP_ID`, `PAGSMILE_SECURITY_KEY` | Credenciais da Pagsmile                                            |
| `PAGSMILE_TIMEOUT_MS`                      | Espera máxima por resposta do provedor (padrão 8000)               |
| `WORKER_INTERVAL_MS`                       | Intervalo do worker (padrão 2000)                                  |
| `COOKIE_SECURE`                            | `true` em produção: cookie só por HTTPS e cabeçalho HSTS           |
| `TRUST_PROXY`                              | `true` atrás de um proxy confiável, para limitar pelo IP real      |
| `PORT`, `LOG_LEVEL`, `NODE_ENV`            | Execução                                                           |

### Testes e verificações

```bash
export TEST_DATABASE_URL=postgres://app:app@localhost:5432/pedidos_test
npm test             # limpa as tabelas desse banco a cada teste
npm run lint
npm run typecheck
npm run build
```

São 42 testes de integração e de regra. Os casos do enunciado estão em:

| Caso                                      | Arquivo                        |
| ----------------------------------------- | ------------------------------ |
| Pedido válido e valores adulterados       | `server/test/orders.test.ts`   |
| Pedido repetido e simultâneo              | `server/test/orders.test.ts`   |
| Cobrança repetida e cliques simultâneos   | `server/test/payments.test.ts` |
| Confirmação válida e notificação inválida | `server/test/payments.test.ts` |
| Timeout, erro 500 e provedor fora do ar   | `server/test/payments.test.ts` |
| Rotas administrativas sem sessão          | `server/test/admin.test.ts`    |

O CI (`.github/workflows/ci.yml`) instala, audita dependências, roda lint, tipos, testes e build, e depois sobe o Compose e confere a saúde da aplicação.

### Migrações

`npm run migrate` aplica, em ordem, os arquivos novos de `server/migrations`. Cada um roda em uma transação e fica registrado em `schema_migrations`; um lock no banco impede duas execuções ao mesmo tempo. Para mudar o esquema, crie o próximo arquivo (`002_...sql`). Arquivo já aplicado não se edita.

## Integração de pagamento

1. `POST /api/orders` cria o pedido. O servidor busca os preços e calcula o total. O total mostrado ao comprador vai junto só para ser comparado.
2. `POST /api/orders/:id/payments` cria a cobrança Pix e devolve QR code e copia e cola.
3. A Pagsmile notifica `POST /webhooks/pagsmile`. A assinatura HMAC é conferida sobre os bytes recebidos, a notificação é gravada e a resposta sai na hora.
4. O worker consulta `/trade/query`. **Só essa consulta marca um pedido como pago**, e apenas se valor e moeda baterem.
5. Se a notificação não chegar, o worker consulta sozinho as cobranças em aberto.

Para usar o sandbox real, troque `PAGSMILE_BASE_URL`, `PAGSMILE_APP_ID` e `PAGSMILE_SECURITY_KEY`, e exponha `PUBLIC_URL` por HTTPS.

A API está descrita em [docs/openapi.yaml](docs/openapi.yaml). Erros seguem sempre `{ "error": { "code", "message", "details", "requestId" } }`.

## Deploy

A estratégia completa, com segredos, logs, rollback e backup, está em [docs/deploy.md](docs/deploy.md). Não há ambiente publicado.

## Limitações conhecidas

- **A integração não foi exercitada no sandbox real da Pagsmile.** Foi escrita pela documentação pública e testada contra o simulador deste repositório. Falta confirmar o fuso do campo `timestamp` (usamos UTC) e o código devolvido para uma cobrança inexistente.
- Reembolso feito no painel do provedor só é percebido pela notificação. Reembolso parcial aparece como reembolso total.
- Um segundo pagamento no mesmo pedido fica sinalizado no histórico, mas a devolução é manual.
- Existe um único administrador, definido por variável de ambiente, sem segundo fator.
- O limite de requisições fica na memória de cada instância.
- Não há controle de estoque, frete nem envio de e-mail. O comprador acessa o pedido pelo navegador em que comprou.
- Produto cadastrado no admin aparece sem foto: as imagens ficam no front-end, ligadas pelo SKU.

## Acessibilidade e interface

Produto, preço e botão de compra aparecem na primeira tela. O pedido é montado ao lado, sem cadastro e sem página de carrinho, e a cena animada fica depois dos produtos, para não atrasar quem veio comprar.

A loja funciona sem WebGL e respeita "reduzir movimento": nesse modo as cenas 3D não animam e os textos aparecem em sequência normal. Animações são decorativas e ficam fora da leitura de tela. As texturas 3D são geradas no navegador, e o three.js só é baixado depois do conteúdo.

## Uso de inteligência artificial

Este projeto foi desenvolvido com IA como ferramenta principal de execução.

- **Ferramentas:** Claude (Anthropic) para código, testes e documentação; Gemini (Google) para as fotos dos produtos.
- **Etapas:** leitura do enunciado e da documentação da Pagsmile, desenho da arquitetura, implementação, testes, infraestrutura, interface e redação dos documentos.
- **Direção:** o objetivo, a identidade visual e as rodadas de revisão da interface seguiram o meu direcionamento.
- **Validação:** 42 testes automatizados contra PostgreSQL real, incluindo concorrência e falhas do provedor; compra completa no navegador e pelo Compose. O teste de cliques simultâneos revelou um deadlock entre pedido e cobrança, corrigido com uma ordem única de travas (veja o ADR 3).
