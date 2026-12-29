# 3. Pedidos e cobranças sem duplicidade

## Contexto

O comprador clica duas vezes, a rede cai depois do envio, o navegador repete. Nenhum desses casos pode gerar dois pedidos ou duas cobranças.

## Decisão

### Pedido

O navegador gera um `Idempotency-Key` (UUID) por conteúdo de carrinho e o repete enquanto o conteúdo for o mesmo. No servidor:

1. A chave tem índice único. O `INSERT ... ON CONFLICT DO NOTHING` decide quem ganha em requisições simultâneas; quem perde devolve o pedido do vencedor.
2. Um hash do conteúdo é guardado. A mesma chave com outro conteúdo recebe 409.
3. A busca pela chave vem antes da conferência de preços. Se o produto mudou entre a tentativa e a repetição, a repetição ainda devolve o pedido original.

### Cobrança

1. Dentro de uma transação, a API trava o pedido e procura uma cobrança em aberto. Se houver, devolve essa.
2. Se não houver, grava uma nova em `creating` e **só depois de confirmar a transação** chama o provedor. O registro existe antes de qualquer dinheiro.
3. O índice único parcial é a garantia final, independente do código.
4. O `out_trade_no` nasce com a cobrança e é reaproveitado na nova tentativa, para o provedor recusar a duplicata.

A chamada HTTP fica fora da transação para que um provedor lento não prenda conexões e travas. Em troca, um processo pode cair no meio: `creating` vale por 60 segundos e depois pode ser retomado.

### Ordem das travas

Toda transação trava o **pedido primeiro e a cobrança depois**. A versão inicial invertia a ordem em um ponto: atualizava a cobrança e, ao gravar o evento, a chave estrangeira travava o pedido. Dois cliques simultâneos causavam deadlock no PostgreSQL e um erro 500. O teste "cliques simultâneos geram uma cobrança só" encontrou o problema e protege a correção.

## Alternativas

- **Desabilitar o botão:** está lá, mas é só conforto. Não cobre rede nem duas abas.
- **Lock no Redis:** mais uma dependência para uma garantia mais fraca que a do índice único.
