# 1. Um monólito em módulos

## Contexto

O escopo é pequeno: catálogo, pedidos, cobrança e admin. Pedido e pagamento mudam juntos e precisam concordar sempre.

## Decisão

Uma aplicação e um banco, com fronteiras por pasta:

- `domain` tem as regras e não conhece HTTP nem a Pagsmile.
- `payments` depende da interface `PaymentProvider`, com dois métodos: criar cobrança e consultar estado. `PagsmileProvider` é a única classe que conhece os nomes, status e erros deles.
- `http` valida a entrada, autentica e traduz erros.
- `worker` chama o mesmo serviço de pagamentos que a API.
- `messaging` publica o que aconteceu com o pedido e consome a fila de separação.

O SQL é escrito à mão. As garantias deste sistema estão em índices parciais, `FOR UPDATE` e `SKIP LOCKED`, e quem revisa precisa ver isso no código.

## Alternativas

- **Serviços separados para pedidos e pagamentos:** trocaria uma transação por consistência eventual, sem time nem carga que justifique.
- **ORM:** ajudaria nos CRUDs, que são poucos, e esconderia as travas, que são o centro do problema.

## Consequências

Trocar de provedor é escrever outra classe com dois métodos e outra rota de notificação. API e worker são o mesmo programa. `PROCESS_ROLE` decide se rodam juntos, como no Compose, ou em processos separados que escalam à parte, como no Kubernetes.
