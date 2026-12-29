# Estratégia de deploy

Plano para AWS. Não há ambiente publicado; a imagem é um contêiner comum e serve em qualquer nuvem equivalente.

```mermaid
flowchart LR
  U[Internet] --> A[Balanceador com HTTPS]
  A --> E1[ECS Fargate, zona A]
  A --> E2[ECS Fargate, zona B]
  E1 --> R[(RDS PostgreSQL Multi-AZ)]
  E2 --> R
  E1 --> N[NAT] --> P[Pagsmile]
  E2 --> N
```

- **Rede:** contêineres e banco em sub-redes privadas. Só o balanceador é público. O banco aceita conexão apenas do grupo de segurança da aplicação.
- **Capacidade inicial:** duas tarefas de 0,5 vCPU e 1 GB, uma por zona. O worker roda nas duas sem conflito. Aumento automático por CPU.

## Configuração e segredos

Configuração comum fica na definição da tarefa. `DATABASE_URL`, `ORDER_TOKEN_SECRET`, `ADMIN_PASSWORD` e `PAGSMILE_SECURITY_KEY` ficam no Secrets Manager e entram como variáveis na partida. A imagem não contém segredo. Homologação e produção têm contas, bancos e credenciais separadas. Em produção, `COOKIE_SECURE=true` e `TRUST_PROXY=true`.

Trocar `ORDER_TOKEN_SECRET` invalida o acesso dos compradores aos pedidos em andamento; deve ser feito só em caso de vazamento.

## Entrega

1. O CI roda em cada pull request. A `main` só aceita com ele verde.
2. O merge gera uma imagem marcada com o hash do commit e publica no ECR. O GitHub acessa a AWS por OIDC, sem chave guardada.
3. Uma tarefa avulsa roda `node server/dist/db/migrate-cli.js`. Se falhar, o deploy para.
4. O serviço troca as tarefas aos poucos. Cada nova só recebe tráfego quando `/health/ready` responde. Ao desligar, a aplicação termina as requisições e o ciclo do worker em andamento.
5. Homologação primeiro, com uma compra completa no sandbox. Produção com aprovação manual.

## Rollback

O disjuntor do ECS volta sozinho para a versão anterior se as tarefas novas não ficarem saudáveis. Manualmente, basta apontar para a imagem do commit anterior.

O banco não volta. Por isso cada migração precisa funcionar com a versão anterior do código: primeiro acrescenta, depois migra os dados, e só remove em um deploy seguinte.

## Logs e alertas

Os logs são JSON na saída padrão, enviados ao CloudWatch, com `reqId` em cada linha. O mesmo id volta no cabeçalho `x-request-id` e fica gravado em `order_events`, ligando uma reclamação ao histórico do pedido.

| Alerta                                                | Por quê                               |
| ----------------------------------------------------- | ------------------------------------- |
| Log de erro "valor confirmado difere do cobrado"      | Possível fraude ou erro de integração |
| Log de erro "segundo pagamento recebido"              | Há dinheiro a devolver                |
| Notificação pendente há mais de 5 minutos             | Worker parado ou provedor fora        |
| Aumento de cobranças em `uncertain`                   | Provedor instável                     |
| Respostas 5xx acima de 1% ou `/health/ready` falhando | Aplicação ou banco                    |

## Backup

RDS com cópia automática e recuperação para qualquer ponto dos últimos 14 dias, além de uma cópia semanal em outra região. A restauração deve ser ensaiada a cada trimestre. Depois de restaurar, a reconciliação atualiza as cobranças que ficaram em aberto; pagamentos de pedidos criados após o ponto restaurado precisam ser conferidos no painel do provedor.
