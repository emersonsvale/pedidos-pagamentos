# Torra: pedidos e pagamentos

[![CI](https://github.com/emersonsvale/pedidos-pagamentos/actions/workflows/ci.yml/badge.svg)](https://github.com/emersonsvale/pedidos-pagamentos/actions/workflows/ci.yml)

![Página inicial da loja Torra, com a foto de um café sendo coado](docs/imagens/abertura.webp)

Loja de café fictícia com catálogo, pedidos, cobrança Pix pela Pagsmile e área administrativa. O foco é o caminho do dinheiro: o que acontece quando o comprador clica duas vezes, quando o provedor não responde, quando a notificação se perde, chega repetida ou é falsa.

| Loja                                                                              | Pagamento                                                                          |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| ![Vitrine de produtos com o painel do pedido ao lado](docs/imagens/produtos.webp) | ![Pedido aguardando pagamento, com QR code Pix e histórico](docs/imagens/pix.webp) |
| **Admin: visão geral**                                                            | **Admin: pedidos**                                                                 |
| ![Faturamento, gráfico por dia e produtos mais vendidos](docs/imagens/admin.webp) | ![Lista de pedidos com a situação de cada um](docs/imagens/admin-pedidos.webp)     |

Os pedidos e clientes das imagens são inventados.

## Índice

- [Rodar em um comando](#rodar-em-um-comando)
- [Stack](#stack)
- [Arquitetura](#arquitetura), [decisões](#decisões-adrs) e [modelo de dados](#modelo-de-dados)
- [Desenvolvimento sem Docker](#desenvolvimento-sem-docker), [configuração](#configuração) e [testes](#testes-e-verificações)
- [Integração de pagamento](#integração-de-pagamento)
- [Deploy](#deploy)
- [Limitações conhecidas](#limitações-conhecidas)
- [Acessibilidade e interface](#acessibilidade-e-interface)
- [Uso de inteligência artificial](#uso-de-inteligência-artificial)

## Rodar em um comando

Precisa de Docker com Compose.

```bash
docker compose up --build
```

- Loja: http://localhost:3000
- Admin: http://localhost:3000/admin, com `admin@example.com` e `senha-local-123` (só para uso local)
- Filas no RabbitMQ: http://localhost:15672, com `app` e `app`

O Compose sobe PostgreSQL, RabbitMQ, migrações, produtos e pedidos de exemplo, a aplicação e um **simulador da Pagsmile**, para testar tudo sem credenciais. Na página do pedido, "Abrir página de pagamento" leva ao simulador, onde dá para pagar, expirar ou reembolsar a cobrança. CPF de teste publicado pela Pagsmile: `110.323.418-82`.

## Stack

| Parte          | Escolha                                                             |
| -------------- | ------------------------------------------------------------------- |
| API e worker   | Node 22, TypeScript, Fastify 5, Zod 4                               |
| Banco          | PostgreSQL 16, SQL direto com `pg`, migrações em arquivos `.sql`    |
| Mensageria     | RabbitMQ 4, com caixa de saída (outbox) no PostgreSQL               |
| Front-end      | Vue 3, Vite, Lenis (rolagem suave)                                  |
| Pagamento      | Pagsmile, Pix (`/trade/pay`, `/trade/query` e notificação assinada) |
| Testes         | Vitest contra PostgreSQL e RabbitMQ reais e o simulador             |
| Infraestrutura | Docker, Docker Compose, Kubernetes, Terraform (AWS), GitHub Actions |

## Arquitetura

Um programa só, que roda inteiro em um processo ou dividido em API e worker (`PROCESS_ROLE`). O PostgreSQL guarda a verdade; o RabbitMQ leva a notícia de um pedido pago para quem precisa agir sobre ele. Com o RabbitMQ fora do ar, a loja continua vendendo.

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
  P -->|mesma transação| O[(outbox)]
  O -->|publica e espera confirmação| Q{{RabbitMQ}}
  Q -->|order.paid, order.refunded| F[Separação do pedido]
  F --> DB
```

| Pasta                  | Responsabilidade                                                         |
| ---------------------- | ------------------------------------------------------------------------ |
| `server/src/domain`    | Regras de produto, pedido, dinheiro, CPF e transições de cobrança        |
| `server/src/payments`  | Contrato do provedor, cliente Pagsmile, assinatura e serviço de cobrança |
| `server/src/worker`    | Processa notificações e reconcilia cobranças em aberto                   |
| `server/src/messaging` | Caixa de saída, conexão com o RabbitMQ e fila de separação               |
| `server/src/http`      | Rotas, validação de entrada, autenticação e formato dos erros            |
| `server/src/simulator` | Imitação local da Pagsmile, usada no Compose e nos testes                |
| `web/src`              | Loja, acompanhamento do pedido e admin                                   |
| `infra/k8s`            | Manifestos Kubernetes, para teste local e produção                       |
| `infra/terraform`      | Rede, EKS, RDS, Amazon MQ, segredos e permissões na AWS                  |

### Decisões (ADRs)

1. [Um monólito em módulos](docs/adr/0001-monolito-modular.md)
2. [Modelo de dados, índices e migrações](docs/adr/0002-modelo-de-dados.md)
3. [Pedidos e cobranças sem duplicidade](docs/adr/0003-idempotencia.md)
4. [Timeout, indisponibilidade e estados incertos](docs/adr/0004-falhas-do-provedor.md)
5. [Notificação avisa, consulta confirma](docs/adr/0005-notificacoes.md)
6. [Mensageria com RabbitMQ e quando entraria o Kafka](docs/adr/0006-assincrono-e-evolucao.md)
7. [Acesso do comprador, do admin e dados pessoais](docs/adr/0007-acesso-e-dados-pessoais.md)

### Modelo de dados

```mermaid
erDiagram
  products ||--o{ order_items : "aparece em"
  orders ||--|{ order_items : contem
  orders ||--o{ payments : "tentativas de"
  orders ||--o{ order_events : historico
  payments ||--o{ order_events : "origina"
  orders ||--o| fulfillments : separacao
  orders ||--o{ outbox : "eventos a publicar"
  products ||--o{ product_views : "acessos por dia"
  order_items {
    int unit_price_cents
    text_array coffees
    text_array grinds
  }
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

Valores são inteiros em centavos. Nome, preço e cafés do item são copiados para o pedido, com a moagem de cada café. Detalhes e índices no [ADR 2](docs/adr/0002-modelo-de-dados.md).

## Desenvolvimento sem Docker

Precisa de Node 22, PostgreSQL 16 com os bancos `pedidos` e `pedidos_test`, e RabbitMQ 4 (`docker run -p 5672:5672 rabbitmq:4-alpine`).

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
| `RABBITMQ_URL`                             | Conexão com o RabbitMQ                                             |
| `PROCESS_ROLE`                             | `all` (padrão), `api` ou `worker`                                  |
| `PUBLIC_URL`                               | Endereço público da API, usado na `notify_url` enviada ao provedor |
| `ORDER_TOKEN_SECRET`                       | Assina o token de acesso ao pedido (mínimo de 32 caracteres)       |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`            | Acesso administrativo                                              |
| `PAGSMILE_BASE_URL`                        | `https://gateway-test.pagsmile.com` no sandbox                     |
| `PAGSMILE_APP_ID`, `PAGSMILE_SECURITY_KEY` | Credenciais da Pagsmile                                            |
| `PAGSMILE_TIMEOUT_MS`                      | Espera máxima por resposta do provedor (padrão 8000)               |
| `WORKER_INTERVAL_MS`                       | Intervalo do worker (padrão 2000)                                  |
| `COOKIE_SECURE`                            | `true` em produção: cookie só por HTTPS e cabeçalho HSTS           |
| `TRUST_PROXY`                              | Quantos proxies confiáveis há na frente, para limitar pelo IP real |
| `DEMO_ORDERS`                              | `true` cria pedidos inventados no `npm run seed`                   |
| `VITE_WHATSAPP_NUMBER`                     | Número do botão de WhatsApp, lido no build do front-end            |
| `PORT`, `LOG_LEVEL`, `NODE_ENV`            | Execução                                                           |

### Testes e verificações

```bash
export TEST_DATABASE_URL=postgres://app:app@localhost:5432/pedidos_test
npm test             # limpa as tabelas desse banco a cada teste
npm run lint
npm run typecheck
npm run build
```

São 55 testes de integração e de regra. Os casos do enunciado estão em:

| Caso                                      | Arquivo                         |
| ----------------------------------------- | ------------------------------- |
| Pedido válido e valores adulterados       | `server/test/orders.test.ts`    |
| Pedido repetido e simultâneo              | `server/test/orders.test.ts`    |
| Cobrança repetida e cliques simultâneos   | `server/test/payments.test.ts`  |
| Confirmação válida e notificação inválida | `server/test/payments.test.ts`  |
| Timeout, erro 500 e provedor fora do ar   | `server/test/payments.test.ts`  |
| Rotas administrativas sem sessão          | `server/test/admin.test.ts`     |
| Mensagem repetida, broker fora do ar, DLQ | `server/test/messaging.test.ts` |

O CI (`.github/workflows/ci.yml`) instala, audita dependências, roda lint, tipos, testes e build, e depois sobe a aplicação pelo Compose e em um cluster Kubernetes descartável. O Terraform é formatado e validado.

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

A estratégia completa, com segredos, logs, rollback e backup, está em [docs/deploy.md](docs/deploy.md). O Terraform cria a infraestrutura na AWS e o Kubernetes roda a aplicação. Nada foi criado na AWS: o Terraform passou por `validate`, não por `apply`.

Para experimentar em um cluster local, com [kind](https://kind.sigs.k8s.io):

```bash
kind create cluster
docker build -t pedidos-pagamentos:local . && kind load docker-image pedidos-pagamentos:local
infra/k8s/deploy.sh local
kubectl port-forward -n pedidos svc/simulator 4000 &
kubectl port-forward -n pedidos svc/api 3000:80
```

`compose.production.yaml` serve para uma demonstração pública em um servidor só.

## Limitações conhecidas

- **O pagamento foi testado de ponta a ponta só no simulador deste repositório, não em um sandbox real.** O enunciado pede integração com um ambiente de testes real, então este requisito está atendido em parte. Situação de cada opção em 29/12/2026:
  - **Pagsmile:** a credencial própria depende de contato comercial. O cliente chamou o sandbox com a credencial de exemplo da documentação: o servidor respondeu, mas recusou o Pix com `trade-type-restricted`. O teste corrigiu o código, porque a recusa chega com HTTP 200 e não com 400, e confirmou o `not-exist` de uma cobrança inexistente. Falta confirmar o fuso do campo `timestamp` (usamos UTC).
  - **Juntos Se Faz:** depois do cadastro, o gateway pediu um Pix de R$ 8,90 para ativar a conta. O pagamento não foi feito, então não houve token nem integração.
  - Com uma credencial da Pagsmile, a troca é só de configuração (veja [Integração de pagamento](#integração-de-pagamento)).
- Reembolso feito no painel do provedor só é percebido pela notificação. Reembolso parcial aparece como reembolso total.
- Um segundo pagamento no mesmo pedido fica sinalizado no histórico, mas a devolução é manual.
- Existe um único administrador, definido por variável de ambiente, sem segundo fator.
- O limite de requisições fica na memória de cada instância.
- A separação do pedido é um registro no banco: mostra o consumo da fila, mas não fala com um estoque de verdade.
- O número do WhatsApp é fictício.
- Não há controle de estoque, frete nem envio de e-mail. O comprador acessa o pedido pelo navegador em que comprou.
- Produto cadastrado no admin aparece sem foto: as imagens ficam no front-end, ligadas pelo SKU.

## Acessibilidade e interface

A foto de abertura ocupa a tela inteira, com o botão que leva aos produtos. "Escolher moagem" abre uma janela com a moagem e a quantidade; no kit, cada café tem a sua. O pedido é montado ao lado, sem cadastro e sem página de carrinho.

Todo campo tem máscara ou limite, e o servidor valida tudo de novo. O painel administrativo é um ambiente à parte, com pedidos, produtos, clientes, faturamento e os produtos mais vendidos, menos vendidos e mais acessados.

A loja respeita "reduzir movimento": nesse modo não há rolagem suave nem paralaxe. Janelas prendem o foco e fecham com Esc, e erros são anunciados ao leitor de tela.

## Uso de inteligência artificial

Este projeto foi desenvolvido com IA como ferramenta principal de execução.

- **Ferramentas:** Claude (Anthropic) para código, testes e documentação; Gemini (Google) para as fotos dos produtos.
- **Etapas:** leitura do enunciado e da documentação da Pagsmile, desenho da arquitetura, implementação, testes, infraestrutura, interface e redação dos documentos.
- **Direção:** o objetivo, a identidade visual e as rodadas de revisão da interface seguiram o meu direcionamento.
- **Validação:** 55 testes automatizados contra PostgreSQL e RabbitMQ reais, incluindo concorrência e falhas do provedor; compra completa pelo Compose e em um cluster Kubernetes local. O teste de cliques simultâneos revelou um deadlock entre pedido e cobrança, corrigido com uma ordem única de travas (veja o ADR 3).
