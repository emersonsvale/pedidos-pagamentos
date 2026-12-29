# 4. Timeout, indisponibilidade e estados incertos

## Contexto

Um timeout não diz se a cobrança foi criada. Tratar como falha pode cobrar duas vezes; tratar como sucesso deixa o comprador sem QR code.

## Decisão

O cliente da Pagsmile classifica toda falha em três tipos:

| Tipo        | Quando                                                    | O que acontece                                          |
| ----------- | --------------------------------------------------------- | ------------------------------------------------------- |
| `rejected`  | Recusa de negócio (40002) ou 4xx, exceto 408 e 429        | Cobrança vira `failed`; o comprador pode tentar de novo |
| `duplicate` | O provedor já tem esse `out_trade_no`                     | Veja abaixo                                             |
| `unknown`   | Timeout, rede, 5xx, 408, 429 ou resposta fora do contrato | Cobrança vira `uncertain`                               |

Na dúvida, o tipo é `unknown`. Uma resposta que não reconhecemos nunca conta como recusa.

A recusa de negócio chega com HTTP 200 no sandbox, embora a documentação mostre 400. Por isso o código do corpo vale mais que o status HTTP.

**Saída do estado incerto.** O comprador tenta de novo com o mesmo `out_trade_no`:

- Se a primeira tentativa não chegou, a cobrança é criada normalmente.
- Se chegou, o provedor acusa duplicidade. A consulta não devolve o QR code, e o comprador nunca o viu. A cobrança vira `superseded` e outra é criada. A antiga continua sendo vigiada: se algum pagamento aparecer nela, é registrado.

**Sem nova tentativa automática na criação.** O comprador está esperando na tela; a API responde 503 com uma mensagem clara depois de 8 segundos e ele decide.

**Reconciliação.** O worker consulta as cobranças em aberto com intervalo crescente, de 15 segundos a 1 hora, por cerca de três dias. Isso cobre notificação perdida e pagamento feito durante uma queda.

**Transições.** Um pagamento confirmado não regride por mensagem atrasada. O contrário vale: dinheiro recebido em cobrança já expirada é registrado. Um segundo pagamento no mesmo pedido gera o evento `duplicate_payment` e um log de erro, para devolução.

## Consequências

Provedor fora do ar não derruba loja, consulta de pedido nem admin: só a geração de Pix. Por isso o health check não inclui o provedor. Um circuit breaker não foi feito; com o limite de 8 segundos e o volume previsto, traria mais estado do que benefício.
