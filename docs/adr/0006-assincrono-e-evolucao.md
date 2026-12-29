# 6. O que é assíncrono hoje e quando entra mensageria

## Decisão

Dois trabalhos já são assíncronos: processar notificações e reconciliar cobranças. A fila é o próprio PostgreSQL. O worker retira linhas com `FOR UPDATE SKIP LOCKED`, então várias instâncias dividem o trabalho, e já grava o próximo horário na retirada: se o processo cair, a linha volta sozinha.

A criação do pedido e da cobrança é síncrona, porque o comprador está esperando o resultado.

**Por que não um broker agora:** gravar a notificação e enfileirar o trabalho é uma operação só, na mesma transação. Com um broker seriam duas, e apareceria o problema de gravar em um e falhar no outro.

## Quando mudar

| Sinal                                                            | Mudança                                                               |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| Outros sistemas precisam saber do pedido (estoque, nota, e-mail) | Tabela de saída (outbox) gravada com o evento, publicada em um broker |
| O worker disputa CPU com a API                                   | Mesmo código, processo separado                                       |
| Caixa de entrada com atraso constante                            | Mais instâncias; depois, broker com fila de mensagens mortas          |
| Leitura do admin pesa no banco                                   | Réplica de leitura                                                    |
| `order_events` e `webhook_inbox` muito grandes                   | Partição por mês e retenção definida                                  |

## Limites atuais

- O worker retira 10 notificações e 10 cobranças a cada 2 segundos por instância. São cerca de 5 de cada por segundo, se o provedor responder rápido.
- O limite de requisições é por instância. Com várias, precisa ir para o balanceador ou um armazenamento comum.
- Não foi feito teste de carga. Os números acima são cálculo, não medição.
