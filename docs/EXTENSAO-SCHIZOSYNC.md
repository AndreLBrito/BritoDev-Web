# SchizoSync no YouTube

A extensão consulta visualizações, horas assistidas, curtidas e saldo de inscritos de canais já autorizados no SchizoSync. Abra o painel para escolher 7 ou 28 dias, ver visualizações por dia e acessar o painel completo. Em posição automática, o botão aparece ao lado do logo quando há espaço. Use **Posição no YouTube** nas opções para escolher um dos cantos inferiores. Em **Métricas na barra**, marque as métricas que quer ver antes de abrir o painel. Quando o espaço entre o logo e a busca for menor, a barra reduz os indicadores visíveis e mantém o atalho no topo se o ícone couber. No painel, clique em **Mover barra**, arraste ou use as setas do teclado para posicioná-la em qualquer ponto visível da página e clique em **Travar posição**. Use **Restaurar posição padrão** para voltar ao topo. Os dados são do YouTube Analytics, com datas no horário do Pacífico. [Modelo de dados do YouTube Analytics](https://developers.google.com/youtube/analytics/data_model)

## Instalar no Ubuntu

Com Node.js e `zip` disponíveis, gere as duas variantes na raiz do repositório.

```bash
node scripts/build-extension.mjs
./desenvolvimento.sh local
```

- **Chrome** — abra `chrome://extensions`, ative **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha `dist/extensions/chrome`. [Extensões no modo de desenvolvedor](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
- **Firefox** — abra `about:debugging#/runtime/this-firefox`, clique em **Carregar extensão temporária** e selecione `dist/extensions/firefox/manifest.json`. O Firefox remove instalações temporárias ao reiniciar. [Instalação temporária no Firefox](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)
- As pastas e ZIPs ficam em `dist/extensions`. Os pacotes são de teste, sem assinatura e sem publicação nas lojas.

Para o certificado local, abra o painel e confirme que `https://localhost:7282/health` funciona no perfil usado para instalar a extensão. Em caso de erro de certificado no vínculo, instale como confiável o certificado local do SchizoSync no navegador ou use um ambiente de testes com HTTPS confiável.

## Vincular e testar

Abra **Configurações do SchizoSync** no menu de três pontos da extensão no Firefox. Com o ícone fixado na barra de ferramentas, o mesmo atalho aparece no menu do botão direito.

1. Entre no SchizoSync com Google e conecte os canais do YouTube pelas configurações do painel.
2. Clique no ícone da extensão, escolha **Vincular ao SchizoSync** e permita o acesso ao endereço do painel se o navegador solicitar.
3. Na aba do SchizoSync, clique em **Autorizar extensão**. As opções mostram a confirmação quando o vínculo termina. Se precisar fazer o vínculo manualmente, abra **Usar um código de vínculo**.
4. No YouTube Studio, visite a página que começa com `/channel/UC…` e abra o botão **SchizoSync** ao lado do logo ou no canto escolhido nas opções. O painel consulta o ID dessa página somente se estiver entre os canais autorizados.
5. No YouTube comum, a extensão tenta identificar a conta pelo link do próprio canal no menu ou pela foto do perfil quando ela coincide com a de um único canal autorizado. Se for necessário escolher manualmente, a seleção é lembrada após recarregar a mesma aba enquanto a foto de perfil continuar a mesma. Também é possível definir um canal padrão nas opções para quando a conta não puder ser identificada.
6. Abra uma segunda aba, troque de canal, alterne 7 e 28 dias e confira se cada painel mostra o destino esperado. Troque o contexto durante uma consulta para verificar que respostas atrasadas não aparecem.
7. Revogue o vínculo na página de autorização ou desvincule nas opções. A extensão perde acesso quando a sessão que autorizou o vínculo é encerrada ou revogada. Compare o período processado com o Studio.

As métricas ficam em memória enquanto a aba está visível. Mudanças de conta, navegação e abas ocultas limpam a exibição. No YouTube comum, a identificação usa somente a foto da barra do perfil e o link da própria conta. A escolha temporária da aba fica no armazenamento de sessão da extensão e é validada contra a foto atual e os canais autorizados antes de ser reutilizada.

### Permissões e dados

A extensão roda em `www.youtube.com` e `studio.youtube.com`. Ela pede acesso ao host HTTPS do SchizoSync no momento do vínculo. A permissão de injeção é usada na aba aberta para autorização, no endereço exato do vínculo, para receber o código após a confirmação. O código de uso único é trocado por uma credencial de leitura revogável, armazenada no perfil do navegador. A extensão envia ao SchizoSync a credencial, o ID do canal consultado e o período escolhido. O servidor guarda o resumo criptográfico da credencial e verifica a sessão e o acesso ao canal a cada consulta. As credenciais do Google permanecem no backend. A extensão não solicita escopos de publicação nem envia vídeos.

`Extension__Enabled=false` desativa a API da extensão. `Extension__ChannelLimit=1` permite simular o limite por conta na ordem do ID dos canais. Esses parâmetros de homologação ainda não representam os planos comerciais. O limite é aplicado no servidor antes da consulta ao YouTube.

Para publicação nas lojas, faltam validação com contas reais em Chrome e Firefox, política de privacidade pública, ícones e materiais de listagem aprovados, auditoria de permissões e assinatura. [Requisitos da Mozilla](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings)

### Texto para revisão nas lojas

**Nome** — SchizoSync no YouTube

**Descrição** — Consulte as visualizações dos seus canais autorizados no SchizoSync enquanto usa o YouTube ou o YouTube Studio. Veja o período processado pelo Analytics, alterne entre 7 e 28 dias e abra o painel completo para mais detalhes.

**Finalidade das permissões** — O acesso ao YouTube e ao Studio insere o painel e identifica o contexto do canal quando há um ID explícito. O armazenamento local mantém o vínculo do navegador. A permissão opcional ao endereço escolhido do SchizoSync permite autenticar a extensão e consultar as métricas desse canal.

**Privacidade em revisão** — A extensão usa o código de vínculo, uma credencial de leitura, o identificador do canal solicitado e o período escolhido para fazer as consultas. As métricas são exibidas na aba sem armazenamento permanente pela extensão. É possível desvincular nas opções ou revogar na página de vínculo do SchizoSync. A credencial da extensão tem validade máxima de 30 dias e depende da sessão que a autorizou. Os dados do YouTube e as credenciais Google são tratados pelo servidor SchizoSync. Valide a política pública do serviço, os prazos de retenção e o contato de privacidade antes de submeter às lojas.
