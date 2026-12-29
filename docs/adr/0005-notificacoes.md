# 5. Notificação avisa, consulta confirma

## Contexto

A rota de notificação é pública. A assinatura da Pagsmile é um HMAC-SHA256 do corpo. O horário que vem no mesmo cabeçalho **não entra na assinatura**, então não serve para recusar mensagens antigas.

## Decisão

1. A assinatura é conferida sobre os bytes recebidos, antes de interpretar o JSON, com comparação em tempo constante. Inválida recebe 401 e não deixa registro no banco.
2. A notificação válida é gravada em `webhook_inbox` e a resposta `success` sai na hora. Se a gravação falhar, o provedor recebe erro e reenvia.
3. O worker lê a caixa de entrada e **consulta o provedor**. Só a resposta da consulta muda estado, e só vira pago se valor e moeda forem iguais aos da cobrança.

Com isso, reenviar uma notificação antiga e legítima não causa nada: ela apenas provoca outra consulta. O hash do corpo descarta repetições exatas, e as transições do [ADR 4](0004-falhas-do-provedor.md) cuidam do resto.

O corpo não é salvo, porque traz dados do pagador. Ficam o identificador, o status e o hash.

## Alternativas

- **Confiar no corpo assinado:** economiza uma chamada, mas uma chave vazada passaria a valer dinheiro.
- **Consultar dentro da própria requisição:** o provedor lento atrasaria a resposta e provocaria reenvios.

## Consequências

A confirmação leva o intervalo do worker (2 segundos) mais uma consulta. Uma notificação que falha volta com intervalo crescente e, após 12 tentativas, é abandonada com log de erro. A reconciliação ainda cobre a cobrança em aberto.
