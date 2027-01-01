# YouTube no SchizoSync

## Preparar uma vez por aplicativo

1. Crie ou selecione um [projeto Google Cloud](https://console.cloud.google.com/projectcreate). Ative [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) e [YouTube Analytics API](https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com).
2. Em [Google Auth Platform](https://console.cloud.google.com/auth/overview), configure o nome do aplicativo, os contatos, o público externo e a conta Google que vai testar. Mantenha em teste enquanto valida. Em Data Access, declare os escopos utilizados.
3. Em [Clientes](https://console.cloud.google.com/auth/clients), crie um cliente OAuth do tipo Aplicativo Web. Adicione a origem JavaScript exata `http://127.0.0.1:4282`, sem caminho. Para outro endereço, use o valor indicado na tela.
4. O ID público do SchizoSync já está configurado na meta `youtube-client-id` de `src/index.html`. Para usar outro projeto, troque esse valor ou remova a meta para habilitar a configuração manual. Nunca inclua o segredo.
5. Clique em **Conectar YouTube** e escolha uma identidade por vez. Repita para outros canais e contas. Se houver mais de um destino na mesma resposta, o aplicativo bloqueia a operação. Confira nome, identificador e ID. Para renovar o acesso, conecte novamente. O acesso de leitura sobrevive ao F5 nesta aba até expirar ou ser desconectado. Revogação no Google é separada.

## Reconexão e testes da versão local

Ao autorizar, confira o avatar, o nome, o @ e o ID antes de confirmar. O apelido é uma anotação local sobre o nome exibido pelo Google. O seletor sugere um destino local somente quando há correspondência única. Confira o perfil antes de confirmar, pois o ID passa a definir o destino dos envios. Um canal real só pode ser vinculado a um canal local por vez.

A lista fica neste navegador, separada do backup de roteiros. Os dados são descartados após 30 dias sem atualização, ao abrir o módulo. A sessão de leitura fica no `sessionStorage` por cliente OAuth e canal, com a expiração original. Ao recarregar, o app confere cada ID com o YouTube e recupera o canal selecionado. Scripts da mesma origem podem acessar esse armazenamento. A autorização de publicação continua apenas em memória. Após uma sincronização completa, a aba guarda o resumo diário e até 50 vídeos no sessionStorage. Quando o acesso expira, esses dados permanecem disponíveis para consulta até desconectar, esquecer ou encerrar a sessão da aba. Se a autorização expirar ou faltar, selecione Reconectar na linha do canal e escolha a identidade certa. Se o ID for diferente, o app recusa a troca. Desconectar preserva o apelido e o vínculo. Esquecer também remove o histórico local de contagens. Para revogar no Google, use o link em Configurações.

## Uso do painel

Alterne os canais pelo seletor de avatar. Em Visão geral, selecione o indicador para alterar o gráfico. Passe o mouse sobre a curva ou use as setas do teclado. As porcentagens exigem dois períodos completos e base positiva. Em Conteúdo, filtre e abra um vídeo. A aba Público acompanha o vídeo aberto. Volte à visão geral para limpar a seleção. Em Comparar canais, as curvas terminam na última data comum de referência e os dias ausentes permanecem em branco.

## Validar antes de liberar

- [ ] Conectar dois canais da mesma conta e outro de conta diferente. Conferir isolamento, comparação, expiração e revogação.
- [ ] Conferir períodos de 7, 30, 90 e 365 dias e intervalos personalizados com o Studio usando as datas apresentadas. Os relatórios diários usam o horário do Pacífico e podem ter atraso. Os dados por vídeo usam filtro de vídeo. Atribuição de inscritos por vídeo pode diferir do total do canal.
- [ ] Conferir diferenças entre contadores em 12, 24, 48 horas, 7 e 30 dias. É preciso ter medições próximas dos dois extremos. Coleta automática a cada 15 minutos enquanto o painel estiver carregado com acesso válido. Suspensão da aba, expiração e limites de armazenamento podem produzir lacunas. A atualização automática cobre a primeira página de 50 vídeos. Páginas anteriores são medidas ao carregar mais. Contagem de inscritos pode ser arredondada. Desconectar encerra a sessão do canal. Esquecer remove as medições e o vínculo neste navegador.
- [ ] No perfil local, use o identificador @ ou o ID do canal. No editor, selecione explicitamente o destino e anexe vídeo, capa JPG/PNG de até 2 MB e SRT opcional. Na seção YouTube do próprio editor, confira o canal e escolha o público e a privacidade. Primeiro teste em privado. Tente selecionar outro canal no consentimento e confira o bloqueio. Confira o resultado no Studio.
- [ ] Use um vídeo inédito para testar agendamento. A data vem do editor no fuso local e é enviada em UTC com privacidade privada. Verifique se o YouTube devolveu o agendamento. O aplicativo não notifica inscritos no upload. Após processar, use o botão de verificação para concluir anexos pendentes antes de fechar a aba. Teste uma interrupção mantendo a página aberta.
- [ ] Verificar cotas, requisitos de auditoria e consentimento para distribuição, políticas de privacidade, retenção e permissões. Não habilitar publicação via IA sem uma autorização específica.

Escopos de leitura: `youtube.readonly` e `yt-analytics.readonly`. No envio, `youtube.readonly` e `youtube.upload`, com `youtube.force-ssl` adicional para legendas. O aplicativo não solicita senha, refresh token ou segredo do cliente.

Fontes oficiais do [OAuth no navegador](https://developers.google.com/identity/oauth2/web/guides/use-token-model), [Analytics](https://developers.google.com/youtube/analytics/channel_reports), [envio de vídeos](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) e [agendamento](https://developers.google.com/youtube/data/reference/rest/v3/videos).

## Analytics e exportação

O painel solicita até 740 dias de dados diários para comparar períodos consecutivos. O intervalo personalizado inclui as duas datas e aceita até 365 dias. Confira a cobertura exibida antes de comparar. Interações somam likes, comentários e compartilhamentos. O contador de chamadas indica tentativas nesta página, incluindo partes e consultas de retomada. Ele não estima o saldo de cota do projeto Google.

Em Conteúdo, o ranking considera totais acumulados dos vídeos carregados que passam pelos filtros. A seta indica a razão entre as visualizações e a média dos vídeos com contagem disponível. Selecione até quatro vídeos. CSV e JSON exportam a lista filtrada ou, nas abas de análise, a série diária do período. As medições locais de 12, 24 e 48 horas exigem histórico suficiente.

## Recuperação de envio

Na sessão retomável, o progresso reflete blocos de 4 MiB confirmados. Após falha temporária, o aplicativo consulta o ponto confirmado e tenta recuperar até três vezes sem avanço. Para retomar manualmente, preserve a página, o canal, os arquivos e os campos originais. Uma nova autorização pode ser solicitada. Se o navegador ocultar o endereço de retomada, há envio simples até 64 MB, sem recuperação parcial.

A proteção entre abas usa Web Locks e uma marca local por canal e rascunho. A URL de retomada fica apenas em memória. Após recarregar ou em caso de resultado incerto, confira o Studio antes de descartar a pendência. Um rascunho novo ou outro navegador não compartilha essa proteção. Falhas de processamento e envio ficam no histórico. A confirmação de envio não garante publicação nem agendamento. Verifique o estado no Studio.

## Agendar do Ubuntu sem deixar o navegador aberto

O comando local usa a API do SchizoSync e um vínculo próprio, revogável e limitado a um canal do YouTube. Funciona com o modo local de `./desenvolvimento.sh api` ou `./desenvolvimento.sh local`.

1. Rode `./desenvolvimento.sh publicar-youtube autorizar` e abra o link no navegador onde você já usa o SchizoSync. Escolha o canal e clique em **Autorizar neste computador**. Caso o canal ainda não tenha permissão de enviar vídeo e legenda, autorize isso no Google uma vez e volte para concluir o vínculo.
2. Rode `./desenvolvimento.sh publicar-youtube validar "caminho/publicacao.yaml"` para conferir destino, horário, público infantil e arquivos. O YAML deve ter somente YouTube, com vídeo, destino e data futura. A hora no YAML é interpretada no fuso local.
3. Depois de revisar, rode `./desenvolvimento.sh publicar-youtube agendar "caminho/publicacao.yaml" --confirmar`. A API local e o comando precisam continuar em execução enquanto o arquivo é transferido. Depois de o YouTube confirmar o agendamento, ele publica no horário. Antes de enviar, a API valida o perfil e o destino do YAML e guarda os dados para registrar a publicação. Depois da confirmação, o vídeo aparece em **Publicações** e **Histórico**. A API recupera esse registro mesmo se o comando fechar antes de gravá-lo. No horário agendado, a API confere quando o YouTube torna o vídeo público e atualiza o item para **Publicado**. Um item removido de Publicações continua fora da lista. Veja o processamento no Studio ou em **Acompanhar envios**. Para registrar uma publicação feita antes dessa integração, rode `./desenvolvimento.sh publicar-youtube registrar "caminho/publicacao.yaml"` com o mesmo YAML. O comando consulta a tentativa existente e só atualiza a lista.

Se o comando for interrompido, rode-o novamente com o mesmo YAML e arquivos para consultar e, quando possível, retomar a tentativa. Confira o Studio se o comando indicar um resultado incerto. O comando usa `pt-BR` para o SRT. Abra <https://localhost:7282/local-publish/authorize> para revogar o acesso local do canal. Se o Google expirar ou revogar a autorização de publicação, autorize o canal novamente no painel.

O vínculo e os identificadores de tentativas ficam na pasta local ignorada pelo Git. Mantenha essa pasta entre as retomadas para preservar a referência da publicação.

Para conferir um vídeo depois do envio, use `./desenvolvimento.sh publicar-youtube conferir "caminho/publicacao.yaml"`. O comando consulta a visibilidade, o processamento, a legenda e os contadores do vídeo já associado à tentativa. Quando o vídeo estiver público, também consulta até 28 dias recentes do YouTube Analytics no fuso do Pacífico. O arquivo original do vídeo e os anexos podem estar em outro local. Se o relatório estiver vazio, os dados detalhados ainda podem estar em processamento.
