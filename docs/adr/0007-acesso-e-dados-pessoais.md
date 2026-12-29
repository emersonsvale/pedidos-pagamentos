# 7. Acesso do comprador, do admin e dados pessoais

## Decisão

**Comprador sem cadastro.** Ao criar o pedido, a API devolve um token: HMAC do id do pedido com um segredo do servidor. Consultar e pagar exigem esse token em `x-order-token`. Sem ele a resposta é 404, para não revelar quais pedidos existem. Nada é guardado no banco, e trocar o segredo invalida todos os tokens.

**Admin com sessão no servidor.** O cookie é `HttpOnly`, `SameSite=Strict`, `Secure` em produção e restrito a `/api/admin`. O banco guarda só o hash do token, e sair apaga a sessão de verdade, o que um JWT não faria. O login aceita 5 tentativas por minuto. As rotas administrativas são registradas dentro de um bloco com a verificação aplicada: uma rota nova já nasce protegida.

**CPF não é guardado.** A Pagsmile exige; a API valida os dígitos, repassa e esquece. Não vai para o banco nem para o log, e há um teste para isso. O custo: ao gerar outro Pix, o comprador digita de novo.

**Entrada estrita.** Campo desconhecido é recusado. Um preço enviado pelo navegador gera erro em vez de ser ignorado em silêncio.

**Front-end.** A política de conteúdo só permite recursos do próprio domínio, sem script ou estilo embutido na página. O link de pagamento recebido do provedor só é aceito se for `http` ou `https`.

## Consequências

O token do comprador não expira e fica no navegador: quem usa aquele navegador vê o pedido. Para uma loja real, o próximo passo é um link por e-mail com validade. Para mais de um administrador, uma tabela de usuários com senha em Argon2 e segundo fator.
