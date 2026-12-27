# SchizoSync API

Ambiente local independente do Angular. Requer SDK .NET 10, Docker em modo Linux e PowerShell 7. Execute na pasta `backend`.

```powershell
pwsh -File ./Start-Database.ps1
dotnet test
dotnet run --project SchizoSync.Api
```

O script inicia o PostgreSQL 17 em 127.0.0.1:55432 com volume próprio. Na criação ele grava a conexão no User Secrets do projeto. Preserve o volume e os segredos juntos. Para parar o banco use `docker stop schizosync-dev-db`. A inicialização cria a primeira tabela de canais de forma idempotente. O teste usa esse banco com identificadores aleatórios e um provedor Google simulado.

## Primeiro login

No cliente web do Google já usado pelo projeto, mantenha as origens do Angular e adicione os dois URIs de redirecionamento autorizados abaixo.

- `https://localhost:7282/oauth/login`
- `https://localhost:7282/oauth/youtube`

Em **Gerenciar Segredos do Usuário** do projeto SchizoSync.Api, adicione a chave `Google:ClientSecret` com o segredo do mesmo cliente. Preserve a chave de conexão. Nunca coloque o segredo no Angular, no Git ou na conversa. Reinicie a API e abra [a página local](https://localhost:7282/). O certificado de desenvolvimento precisa ser confiável no navegador.

Execute `npm run build` na raiz antes de iniciar a API. Abra [o painel integrado](https://localhost:7282/pt-br/social-manager/#youtube). A API serve o Angular compilado na mesma origem HTTPS e usa o cookie do login. O modo local da porta 4282 mantém o armazenamento do navegador separado. Para trazer perfis e roteiros, use Backup e restaure em um espaço vazio. Ao mudar de origem, selecione os arquivos de mídia novamente. Em navegadores compatíveis, o IndexedDB guarda referências locais por conta e rascunho. O backup não inclui permissões nem arquivos de mídia.

O consumo global em Administração e a rota GET /api/usage exigem workspaces.is_admin habilitado pelo administrador do banco para a conta correspondente. O padrão é false.

Entre com a conta pessoal. Depois use **Conectar canal do YouTube** para cada identidade. O cookie identifica o usuário do SchizoSync e a autorização de canal não substitui esse login. Os tokens de renovação são protegidos com Data Protection por usuário e canal. A chave do Data Protection precisa ser preservada para ler os dados após reiniciar.

## Rotas locais

- `GET /health` verifica PostgreSQL e informa se o cliente Google está configurado.
- `GET /api/channels` lista IDs e títulos do usuário autenticado.
- `GET /api/channels/{id}/youtube/{resource}` consulta channels, playlistItems, videos ou reports. A API confere o proprietário e limita a consulta ao canal autorizado. A identidade e o acesso ficam em memória por até dez minutos.
- `GET /api/channels/{id}/statistics` renova o acesso sob demanda e confere a identidade antes de retornar contagens. HTTP 409 indica autorização inválida ou divergência de canal.
- `DELETE /api/channels/{id}` remove o vínculo local. A revogação no Google é separada.
- `POST /api/logout` encerra a sessão local.

As operações de escrita exigem o cabeçalho `X-SchizoSync: 1`. A aplicação está restrita a desenvolvimento.

## Conta e sincronização

Em **Sessões e consumo**, confira as sessões autenticadas e encerre a atual ou outra sessão. A sessão dura até 14 dias. O encerramento de sessão preserva os vínculos do YouTube e a coleta. Para excluir o vínculo use Configurações do YouTube no painel.

O documento JSONB da conta inclui perfis, vínculos, preferências de canal, modelos, rascunhos, datas, estados e histórico. Cada gravação verifica a conta e a revisão. Reabra a página para carregar edições de outro dispositivo. Se outra aba gravou primeiro, baixe o backup do trabalho local antes de atualizar. Vídeos, capas e legendas continuam locais e precisam ser anexados novamente após recarregar.

Em **Backup**, com os dois endereços em execução, escolha **Importar do navegador · 4282** para trazer os dados de http://127.0.0.1:4282. Autorize a transferência no navegador original e confira a prévia. A opção 7282 lê o IndexedDB anterior da própria origem HTTPS. A confirmação substitui o espaço da conta. Exporte uma cópia antes se já houver conteúdo. Para outras origens, use exportação e importação JSON.

## Coleta e limites

Com o processo .NET e PostgreSQL ligados, o serviço coleta totais por canal e pelos 50 vídeos mais recentes a cada 15 minutos. Retém 30 dias de amostras. As diferenças de 12, 24 e 48 horas precisam de uma amostra próxima do início de cada janela. Suspensão do computador ou acesso revogado podem gerar lacunas. Os relatórios têm cache de dez minutos.

Os limites locais diários são configuráveis em Budget:reports, Budget:data e Budget:upload. Contam chamadas de relatórios, consultas da Data API e operações de início de envio e anexos. Os blocos de mídia não consomem esse contador. A janela usa a data do Pacífico. Esses limites não representam o saldo oficial de unidades de cota do Google Cloud.

## Publicação

O primeiro envio pede autorização em janela separada. O servidor guarda o token de renovação protegido por conta e canal. Enviar legendas exige permissão adicional. Os próximos envios reutilizam a autorização enquanto estiver válida. O servidor encaminha blocos ao Google, protege o endereço retomável no banco e evita duplicar envios por rascunho e canal. Mantenha a aba aberta até concluir a transferência e os anexos. A programação usa a data nativa do YouTube. Confira no Studio antes de descartar qualquer envio interrompido.
