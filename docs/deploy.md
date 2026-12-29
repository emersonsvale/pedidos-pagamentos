# Estratégia de deploy

Plano para AWS, escrito em [Terraform](../infra/terraform) e [Kubernetes](../infra/k8s).

**O que foi verificado:** os manifestos rodaram em um cluster Kubernetes local, com uma compra completa, da loja à fila de separação. O Terraform passou por `validate`. Nada foi criado na AWS.

```mermaid
flowchart LR
  U[Internet] --> A[Balanceador com HTTPS]
  subgraph EKS
    A --> E[API, 2 a 6 cópias]
    W[Worker, 2 cópias]
  end
  E --> R[(RDS PostgreSQL Multi-AZ)]
  W --> R
  W <--> Q{{Amazon MQ, RabbitMQ}}
  E --> N[NAT] --> P[Pagsmile]
  W --> N
```

- **Rede:** nós, banco e broker em sub-redes privadas. Só o balanceador é público. Banco e broker aceitam conexão apenas do cluster.
- **API e worker separados:** um pico de compras aumenta a API por CPU sem multiplicar o worker. As duas cópias do worker dividem o trabalho sem conflito.
- **EKS Auto Mode:** a AWS cuida dos nós, do balanceador e dos discos.
- **Um broker só, e não três:** com ele fora, a loja vende e os eventos esperam no banco. Pagar por três nós não se justifica neste volume.

Para esta loja sozinha, ECS Fargate custaria menos e daria menos trabalho. Kubernetes se paga quando já existe um cluster ou quando outros serviços vão dividir a mesma base.

## Primeira vez

```bash
cd infra/terraform
terraform init -backend-config=backend.hcl   # bucket, key e region do state
terraform apply -var domain=loja.example.com -var github_repository=dono/repositorio
```

1. Criar no DNS os registros da saída `certificate_validation`.
2. Gravar as credenciais da Pagsmile no segredo `pedidos/pagsmile`, com as chaves `PAGSMILE_APP_ID` e `PAGSMILE_SECURITY_KEY`. É o único preenchido à mão.
3. Instalar o [External Secrets](https://external-secrets.io) no cluster, no namespace `external-secrets`.
4. Trocar conta, domínio e certificado em `infra/k8s/cluster` e `infra/k8s/overlays/production`, e aplicar `kubectl apply -k infra/k8s/cluster`.
5. Rodar `infra/k8s/deploy.sh production` e apontar o DNS da loja para o balanceador.

## Configuração e segredos

Configuração comum fica no ConfigMap. Os segredos ficam no Secrets Manager, e o External Secrets os copia para o cluster com uma identidade que só lê esses quatro. A imagem não contém segredo. Homologação e produção têm contas AWS separadas.

As senhas são geradas no `apply` e vão direto para a AWS, sem passar pelo state. A exceção é a do RabbitMQ, porque o provider ainda não aceita senha write-only nesse recurso; por isso o bucket do state precisa ser restrito.

Trocar `ORDER_TOKEN_SECRET` invalida o acesso dos compradores aos pedidos em andamento; deve ser feito só em caso de vazamento.

## Entrega

1. O CI roda em cada pull request. A `main` só aceita com ele verde.
2. O merge gera uma imagem marcada com o hash do commit e publica no ECR, onde uma etiqueta não pode ser sobrescrita. O GitHub acessa a AWS por OIDC, sem chave guardada, e dentro do cluster só alcança o namespace da loja.
3. `deploy.sh` aplica a configuração e roda a migração em um Job. Se falhar, o deploy para e a versão atual continua no ar.
4. O Kubernetes troca as cópias aos poucos. Cada nova só recebe tráfego quando `/health/ready` responde. Ao desligar, a aplicação termina as requisições e o ciclo do worker em andamento.
5. Homologação primeiro, com uma compra completa no sandbox. Produção com aprovação manual.

Os passos 2 a 5 estão descritos, mas não automatizados: dependem de uma conta AWS.

## Rollback

`kubectl rollout undo deployment/api deployment/worker -n pedidos` volta para a versão anterior. Se as cópias novas não ficarem saudáveis, as antigas nem chegam a sair.

O banco não volta. Por isso cada migração precisa funcionar com a versão anterior do código: primeiro acrescenta, depois migra os dados, e só remove em um deploy seguinte.

## Logs e alertas

Os logs são JSON na saída padrão, com `reqId` em cada linha. No EKS, o complemento `amazon-cloudwatch-observability` os envia ao CloudWatch. O mesmo id volta no cabeçalho `x-request-id`, segue na mensagem do RabbitMQ e fica gravado em `order_events`, ligando uma reclamação ao histórico do pedido.

| Alerta                                                | Por quê                               |
| ----------------------------------------------------- | ------------------------------------- |
| Log de erro "valor confirmado difere do cobrado"      | Possível fraude ou erro de integração |
| Log de erro "segundo pagamento recebido"              | Há dinheiro a devolver                |
| Notificação pendente há mais de 5 minutos             | Worker parado ou provedor fora        |
| Linha em `outbox` há mais de 5 minutos                | RabbitMQ fora                         |
| Qualquer mensagem em `fulfillment.dead`               | Pedido pago que ninguém vai separar   |
| Aumento de cobranças em `uncertain`                   | Provedor instável                     |
| Respostas 5xx acima de 1% ou `/health/ready` falhando | Aplicação ou banco                    |

## Backup

RDS com cópia automática e recuperação para qualquer ponto dos últimos 14 dias. Próximo passo: uma cópia semanal em outra região. A restauração deve ser ensaiada a cada trimestre. Depois de restaurar, a reconciliação atualiza as cobranças que ficaram em aberto; pagamentos de pedidos criados após o ponto restaurado precisam ser conferidos no painel do provedor.

O RabbitMQ não precisa de backup: o que ele guarda pode ser refeito a partir de `orders`.

## Demonstração em um servidor só

`compose.production.yaml` sobe tudo em uma máquina, com o simulador no lugar da Pagsmile. No Coolify, basta apontar para esse arquivo, preencher as variáveis e ligar um domínio a `app` (porta 3000) e outro a `simulator` (porta 4000). Usa cerca de 220 MB de memória em repouso.
