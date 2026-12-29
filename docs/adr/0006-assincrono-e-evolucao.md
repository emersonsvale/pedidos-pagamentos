# 6. Mensageria com RabbitMQ e quando entraria o Kafka

## Contexto

Três trabalhos não precisam prender o comprador: processar notificações, reconciliar cobranças e avisar quem separa o pedido. Os dois primeiros são internos. O terceiro é diferente: hoje é a separação, amanhã são estoque, nota fiscal e e-mail, e o pagamento não deveria conhecer nenhum deles.

A criação do pedido e da cobrança continua síncrona, porque o comprador está esperando.

## Decisão

**Notificação e reconciliação usam o PostgreSQL como fila.** O worker retira linhas com `FOR UPDATE SKIP LOCKED` e já grava o próximo horário: se o processo cair, a linha volta sozinha. Uma fila externa aqui só acrescentaria um ponto de falha no caminho do dinheiro.

**Pedido pago ou reembolsado vira mensagem no RabbitMQ**, pela caixa de saída (outbox):

1. O evento é gravado em `outbox` na mesma transação que muda o pedido. Não existe pedido pago sem evento, nem evento de pagamento desfeito.
2. Uma tarefa publica e só apaga a linha depois da confirmação do broker.
3. Se o RabbitMQ cair, a loja continua vendendo e os eventos esperam no banco.

**A entrega é pelo menos uma vez.** Se o processo cair entre a confirmação e a exclusão, a mensagem sai de novo. Por isso o consumidor é idempotente: `fulfillments` tem uma linha por pedido, e um reembolso que chega antes do pagamento deixa o pedido cancelado, não na fila.

**Mensagem com problema não trava a fila.** São cinco tentativas com espera crescente e depois a fila de mortas, `fulfillment.dead`. As tentativas ficam no consumidor porque o RabbitMQ 4 deixou de contar devoluções no limite de entregas: devolver uma mensagem ruim a faria girar para sempre. O limite de entregas continua ligado para o outro caso, a mensagem que derruba o processo.

**As filas são quorum**, replicadas quando o broker tem mais de um nó. A mensagem leva só identificadores, nunca nome, e-mail ou CPF.

## Por que não Kafka

Kafka guarda um histórico que vários consumidores releem, com volume alto e ordem por partição. Aqui há um trabalho por mensagem, que alguém faz e termina, com nova tentativa individual e fila de mortas. É o caso de uso de uma fila, e o RabbitMQ entrega isso com bem menos operação.

Kafka passaria a fazer sentido se aparecesse:

- mais de um time querendo reler o histórico de pedidos, por exemplo para análise ou antifraude;
- necessidade de reconstruir um sistema novo a partir dos eventos antigos;
- volume de dezenas de milhares de eventos por segundo, como cliques e acessos.

A mudança seria pequena: a caixa de saída fica, e só muda quem publica. Os dois também podem conviver, com o Kafka para o histórico e o RabbitMQ para o trabalho.

## Quando mudar o resto

| Sinal                                          | Mudança                                               |
| ---------------------------------------------- | ----------------------------------------------------- |
| Outro sistema precisa do evento                | Nova fila ligada à mesma exchange, sem tocar na loja  |
| Caixa de entrada com atraso constante          | Mais cópias do worker                                 |
| Leitura do admin pesa no banco                 | Réplica de leitura; depois, totais diários já somados |
| `order_events` e `webhook_inbox` muito grandes | Partição por mês e retenção definida                  |

## Limites atuais

- O worker retira 10 notificações e 10 cobranças a cada 2 segundos por cópia. São cerca de 5 de cada por segundo, se o provedor responder rápido.
- O limite de requisições é por cópia da API. Com várias, precisa ir para o balanceador ou um armazenamento comum.
- Não foi feito teste de carga. Os números acima são cálculo, não medição.
