# Plano de implantação do SchizoSync

A hospedagem escolhida é a KingHost. O primeiro objetivo é validar o painel integrado em homologação privada. A proposta é servir Angular e API .NET pela mesma origem HTTPS, com um PostgreSQL dedicado. Isso acompanha o fluxo atual de sessão por cookie e mantém o site institucional BritoDev no fluxo previsto pelo Worker do repositório. [Planejamento do SchizoSync](PLANEJAMENTO-SCHIZOSYNC.md) · [Configuração de arquivos estáticos no Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/binding/)

## 1. Pacote de homologação privada

O pacote em [deploy/schizosync](../deploy/schizosync/) serve Angular e API pela mesma origem HTTPS. O Caddy termina o TLS e encaminha para a API em loopback. Apenas 80 e 443 são publicados. O banco tem volume próprio. As chaves do ASP.NET e a mídia temporária ficam no volume de estado da aplicação. O modo hospedado exige origem configurada e login Google com e-mail verificado na lista de convidados. O estado da fila permanece disponível para consulta e a aceitação de novos envios fica desativada por padrão.

Os padrões do lançamento hospedado habilitam apenas o YouTube e deixam a extensão desativada. Ajuste cada disponibilidade depois da aprovação correspondente. Use as páginas de privacidade e termos do SchizoSync no roteiro de revisão. [Conformidade por rede](CONFORMIDADE-SCHIZOSYNC.md)

A página inicial hospedada apresenta o acesso por convite e as ferramentas abertas. O servidor exige sessão válida para acessar o painel integrado e os dados da conta. O editor, o calendário e o backup local ficam disponíveis sem login no navegador. A consulta em `/schizosync/canais` usa exclusivamente informações públicas do YouTube. A página fica disponível sem login e a consulta é ativada com `SCHIZOSYNC_YOUTUBE_PUBLIC_API_KEY`, uma chave restrita à YouTube Data API no projeto de produção. A consulta tem limite diário próprio definido por `SCHIZOSYNC_PUBLIC_LOOKUPS_PER_DAY`, de 60 por padrão, e continua sujeita ao orçamento geral da API. A consulta e o comparador exibem inscritos quando visíveis, visualizações totais e vídeos públicos. O cache de canais dura 24 horas, compartilhado entre visitantes. O serviço mantém limitação temporária em memória e evita manter histórico individual de consultas. Métricas derivadas ficam pendentes da permissão específica do YouTube. [Consulta oficial por @](https://developers.google.com/youtube/data/reference/rest/v3/channels/list) · [Políticas sobre métricas derivadas](https://developers.google.com/youtube/terms/developer-policies-guide#additional-policies-for-derived-metrics-and-data-storage)

Gere convites com `./convite.sh email-do-testador@example.com`, dentro de `deploy/schizosync` após subir os serviços. O endereço também precisa estar em `SCHIZOSYNC_ALLOWED_EMAILS`. O código vence em sete dias e é resgatado uma única vez pela conta Google verificada com o mesmo e-mail. Um navegador reconhecido pode voltar por até 90 dias com a mesma conta Google. Para outro navegador ou outra conta, emita um novo código. Envie o código diretamente ao convidado.

A lista de espera registra inscrições voluntárias. A posição tem link próprio e a indicação conta depois que o indicado resgata um convite. O contato e a seleção dos convidados são manuais. A central **Novidades** é atualizada junto com as versões do painel, e as marcações de leitura ficam no navegador.

## 2. Subir na KingHost

1. Escolha uma VPS com Docker Engine e Compose, espaço para a fila e o backup e acesso administrativo. A KingHost oferece imagens para VPS. A capacidade fica condicionada à medição real e ao volume do piloto. [Sistemas da VPS KingHost](https://king.host/wiki/artigo/vps-kinghost-quais-sistemas-operacionais-posso-instalar/)
2. Aponte o subdomínio de homologação para a VPS. Crie um cliente Google OAuth de tipo aplicação Web próprio para a homologação. Cadastre as URLs exatas `https://SUBDOMINIO/oauth/login` e `https://SUBDOMINIO/oauth/youtube`. Adicione os testadores também no Google se o projeto estiver no modo de teste. [Autorização na API do YouTube](https://developers.google.com/youtube/data/guides/authentication)
3. Na VPS, faça checkout da branch `SchizoSync`. Entre em `deploy/schizosync`, copie `homologacao.env.example` para `.env` e proteja o arquivo com `chmod 600 .env`. Preencha host, e-mails convidados, cliente OAuth da homologação e senhas distintas para a administração do banco e para a aplicação. Use uma senha para a aplicação sem caracteres reservados da connection string, como `;`. A aplicação usa um usuário sem privilégios administrativos do PostgreSQL.
4. Rode `docker compose config --quiet` e `docker compose up -d --build`. O esquema é inicializado pela API. Confirme `/health`, valide login de dois convidados e rejeição de uma terceira conta. Para um teste específico de envio, altere `SCHIZOSYNC_ENABLE_PUBLISHING` para `true` e recrie os serviços da aplicação com `docker compose up -d`. Mantenha `SCHIZOSYNC_YOUTUBE_PUBLIC_APPROVED=false` até a aprovação. Com essa configuração, o servidor aceita apenas uploads privados sem agendamento público.
5. Registre a revisão implantada e mantenha o backup do banco, das chaves e da mídia temporária antes de atualizar. O plano institucional BritoDev continua sendo publicado pelo fluxo próprio.

### Backup e restauração

O ensaio automatizado de dados fictícios usou PostgreSQL 17, as permissões da aplicação e as opções de dump e restauração descritas abaixo. Foram conferidos os workspaces, o marcador de isolamento e os registros da fila após restaurar em banco vazio. O ensaio ponta a ponta com o Compose e o domínio de homologação fica para a VPS.

Rode `./backup.sh /CAMINHO_PRIVADO/backup-NOVO` a partir de `deploy/schizosync`. O script pausa API e proxy para obter um conjunto consistente de banco, chaves e mídia temporária, calcula as somas de verificação e volta a iniciar os serviços que estavam ativos. O diretório precisa ser novo. Mantenha esse conjunto em armazenamento com acesso restrito e uma cópia criptografada fora da VPS. A mídia de trabalhos pendentes precisa acompanhar as chaves e o banco.

Rode `./restore.sh schizosync-restore-ensaio /CAMINHO_PRIVADO/backup-NOVO` para restaurar em outro projeto Compose. O script exige projeto novo e deixa somente o banco ativo. Antes de abrir o ambiente restaurado, configure outro host, OAuth próprio e publicação desativada. Valide perfis e filas por conta, chaves e referências aos anexos. Use o backup de homologação para ensaiar. Evite usar dados reais em demonstrações.

Para atualizar, prefira parar a entrada de novas publicações, concluir trabalhos ativos, fazer o backup e manter a imagem anterior. Se a versão anterior for incompatível com o esquema atualizado, restaure o backup em um ambiente separado antes de trocar o destino. Conte como recuperação concluída somente após validar a leitura de contas e a integridade dos trabalhos pendentes.

## 3. Liberar um piloto

- Assim que a primeira versão estiver online em HTTPS, enviar a solicitação de auditoria do YouTube e o pedido de aumento da cota diária de uploads. Deixar formulário, estimativa de chamadas, política de privacidade pública e acesso de teste preparados para esse momento. A solicitação pode seguir enquanto a homologação permanece restrita por convite. Manter os testes de envio privados até a aprovação para upload público. [Formulário de auditoria e extensão de cota](https://support.google.com/youtube/contact/yt_api_form)

- Automatizar build, testes e publicação da imagem. Definir alertas para indisponibilidade, falhas de backup e consumo da cota do YouTube. Ensaiar o retorno à versão anterior junto com a estratégia de alterações de esquema.
- Conferir consentimento OAuth, cotas, requisitos de verificação aplicáveis e política de privacidade antes de convidar usuários. [Cotas e auditorias da API do YouTube](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)

## 4. Abrir produção em etapas

- Aprovar a política de retenção e exclusão de dados e revisar as permissões do ambiente de produção.
- Configurar domínio, credenciais e banco próprios. Validar migração, recuperação e rollback com o mesmo processo de entrega usado no piloto.
- Se houver cobrança no lançamento, validar checkout, cancelamento e limites dos planos antes de habilitar assinaturas. Expandir o acesso após conferir falhas, custo por conta ativa e capacidade de suporte no piloto.

O desenvolvimento local segue pelo [`desenvolvimento.sh`](../desenvolvimento.sh) com PostgreSQL local. No roteiro acima, Docker serve para empacotar e reproduzir o ambiente de homologação e implantação.
