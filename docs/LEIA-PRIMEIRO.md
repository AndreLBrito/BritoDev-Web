# BritoDev no Linux

Para retomar o produto, comece pelo [planejamento do SchizoSync](PLANEJAMENTO-SCHIZOSYNC.md). A sequência técnica de hospedagem está no [plano de implantação na KingHost](PLANO-IMPLANTACAO.md).

## Desenvolvimento local

Para subir o projeto completo para teste no Ubuntu, execute a partir da raiz do repositório.

```bash
./desenvolvimento.sh local
```

O comando compila o Angular, restaura as dependências .NET, inicia o PostgreSQL se necessário e sobe a API que serve o site e o painel. Quando a API estiver pronta, abra o [SchizoSync](https://localhost:7282/pt-br/social-manager/). Ctrl+C encerra a API no terminal. O PostgreSQL continua ativo para o próximo uso.

| Comando                            | Função                                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `./desenvolvimento.sh api`         | Inicia o PostgreSQL e a API com o Angular compilado em [localhost:7282](https://localhost:7282/pt-br/social-manager/) |
| `./desenvolvimento.sh navegador`   | Abre o painel em um perfil dedicado do Chrome, com uma exceção ao certificado HTTPS limitada à chave local do projeto |
| `./desenvolvimento.sh frontend`    | Inicia o Angular com recarga automática em [127.0.0.1:4282](http://127.0.0.1:4282/)                                   |
| `./desenvolvimento.sh build`       | Recompila o Angular servido pela API                                                                                  |
| `./desenvolvimento.sh testes`      | Roda os testes do frontend, lint, formatação e testes da API em um banco separado                                     |
| `./desenvolvimento.sh parar-banco` | Para o PostgreSQL local                                                                                               |

Use Node.js 24 LTS compatível com o Angular do projeto. O script também procura o Node.js em `~/.local/bin`. O SDK .NET 10, o npm, o PostgreSQL 17, os dados e a configuração privada ficam em `.ambiente/`, ignorada pelo Git. O banco `schizosync` foi restaurado do backup de 28/12 e o banco `schizosync_tests` é usado pela suíte .NET. O banco só escuta em `127.0.0.1:55432`.

O [log local de diagnóstico](../.ambiente/logs/schizosync.jsonl) recebe falhas da API integrada e etapas do navegador, como autorização, transferência e verificação do envio. A API mantém o arquivo atual e uma rotação de 1 MB. Os registros usam códigos de operação e status, sem credenciais, conteúdo de vídeos ou endereços de retomada. Se der erro, informe a hora aproximada e a ação que estava realizando.

Em **YouTube → Acompanhar envios**, use **Conferir no YouTube** para consultar um envio sem confirmação. Se uma tentativa antiga ainda aparece no Studio, cole o link ou o ID para vincular o vídeo existente e atualizar o histórico local.

No YAML ou JSON de uma publicação, `arquivos.video`, `arquivos.srt` e `arquivos.capa` aceitam caminhos absolutos ou relativos à pasta de mídia local. A API local usa `~/Criacao` como pasta de mídia. Para apontar para outra pasta, inicie com `LocalMedia__Root=/caminho/da/pasta ./desenvolvimento.sh api`. Ao salvar a publicação, esses caminhos ficam guardados com o restante do rascunho. Arquivos escolhidos manualmente ficam disponíveis no navegador usado para anexá-los.

Para usar o YouTube, entre com Google e reconecte cada canal no Linux. As chaves antigas dependiam do Windows. A coleta recorrente fica pausada por padrão neste ambiente. Depois de reconectar os canais, inicie a API com `Collection__Disabled=false ./desenvolvimento.sh api` para ativá-la.

## Código e documentação

| Caminho dentro do repositório | Conteúdo                                              |
| ----------------------------- | ----------------------------------------------------- |
| [`src`](../src/)              | Aplicação Angular, que inclui o site e as ferramentas |
| [`backend`](../backend/)      | API .NET e configuração do PostgreSQL local           |
| [`docs`](<>)                  | Arquitetura, estudos visuais e roteiro do SchizoSync  |

Para retomar, consulte o [roteiro de tarefas e testes](social-manager-tarefas.md), o [guia do frontend](../README.md) e o [guia da API](../backend/README.md).

## Sessão e canais conectados

Use o mesmo perfil do navegador e o endereço `https://localhost:7282` para manter a sessão local. Sessões ativas são renovadas por mais 30 dias. Sair ou revogar uma sessão na área de conta encerra seu acesso.

O ambiente Linux guarda as chaves em `.ambiente/api-home/.aspnet/DataProtection-Keys` e usa uma identidade estável para proteger sessões e autorizações. Preserve esse diretório junto dos dados ao mover o ambiente. Para uma implantação, use um diretório persistente e privado em `DataProtection__KeyDirectory`. Use `DataProtection__LegacyApplicationNames__0` e índices seguintes apenas para identidades anteriores conhecidas que usavam as mesmas chaves. [Data Protection do ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/configuration/overview)

Se uma autorização de leitura precisar ser refeita, use **Reconectar** no canal correspondente. A autorização de publicação é confirmada separadamente quando necessária.

## Teste integrado pelo túnel

Use um endereço HTTPS de teste. Aponte o túnel para `https://localhost:7282` e, com a API anterior encerrada, rode o comando na raiz do repositório.

```bash
./desenvolvimento.sh tunel https://endereco-do-tunel
```

Esse comando cria ou reabre o banco isolado `schizosync_preview`. O modo integrado só é oferecido à origem informada. O servidor usa anexos escolhidos pelo testador no próprio navegador e desabilita os anexos por caminho no computador que hospeda a API. Para voltar ao banco e ao login locais, encerre a API e rode `./desenvolvimento.sh local`.

No cliente OAuth **Aplicativo da Web** do Google, cadastre os retornos exatos da origem atual em **URIs de redirecionamento autorizados**.

- `https://endereco-do-tunel/oauth/login`
- `https://endereco-do-tunel/oauth/youtube`

Se o projeto OAuth estiver no modo de teste, inclua a conta convidada entre os usuários de teste. Um novo endereço do túnel exige atualizar o comando e os URIs. Para usar um cliente OAuth separado, forneça `Google__ClientId` e `Google__ClientSecret` pelo ambiente. [Configuração do OAuth do Google](https://developers.google.com/identity/protocols/oauth2/web-server)

Para testes do histórico real do Kryven, use o modo local com a conta proprietária. Em **YouTube → Acompanhar envios**, confira a tentativa, vincule o link ou ID do vídeo existente no Studio e verifique o estado antes de qualquer novo envio. No próximo vídeo autorizado, confira privacidade, capa, SRT, público infantil e processamento. Teste o agendamento com um vídeo descartável e horário futuro, observando o fuso exibido.

## Branches do BritoDev

- `main` concentra o código em produção.
- `SchizoSync` é o branch de desenvolvimento. Faça os commits e publique nele a cada entrega validada.
- Quando a `main` avançar, traga as mudanças para o `SchizoSync` com `git fetch origin && git merge origin/main`. Rode os testes antes de publicar o resultado.
