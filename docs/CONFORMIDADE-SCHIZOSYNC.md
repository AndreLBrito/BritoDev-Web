# Conformidade para o lançamento do SchizoSync

O primeiro lançamento hospedado oferece **YouTube**. Instagram, Facebook e TikTok continuam disponíveis no desenvolvimento e ganham acesso no ambiente hospedado individualmente depois de passar pelas revisões aplicáveis. Cada plataforma decide sobre seu próprio aplicativo e suas permissões.

## Critérios de entrega para todo o produto

- Documentar quais dados entram, onde ficam, para que são usados e como a pessoa pode exportar, revogar acesso e pedir exclusão. Atualizar o aviso de privacidade quando mudar a finalidade ou o caminho dos dados.
- Pedir os escopos necessários em cada etapa e mostrar conta, canal, título, descrição, visibilidade, público infantil e horário antes de executar um envio. A pessoa deve poder selecionar os destinos e corrigir a configuração antes de confirmar.
- Usar HTTPS, proteção de credenciais, isolamento por conta e permissões verificadas no servidor. Excluir tokens, dados de acesso e URLs de retomada dos logs e das evidências da auditoria.
- Registrar a fonte e o período das métricas. Revisar cada cálculo, comparação e exportação à luz das regras do provedor. Manter os indicadores do SchizoSync claramente identificados quando apresentados junto com métricas das redes.
- Cobrar pelo fluxo de trabalho próprio do SchizoSync, como planejamento multirrede, biblioteca, sincronização e automação. Verificar cada proposta de plano à luz das regras sobre funcionalidades gratuitas do YouTube e sobre valor independente. [Guia de conformidade do YouTube](https://developers.google.com/youtube/terms/developer-policies-guide)
- Montar evidências por requisito com versão testada, configuração, conta fictícia, passos e resultado. Preparar uma demonstração curta de cada escopo solicitado. Guardar o projeto, o protocolo e a resposta de cada revisão.

## 1. YouTube — prioridade do lançamento

- [x] Preparar páginas de privacidade e termos com acesso sem login e registrar no login hospedado a versão aceita. Incluir declaração sobre as Diretrizes da Comunidade na confirmação de envio pelo painel. Revisar o texto antes de divulgar a política de produção. [Políticas para desenvolvedores](https://developers.google.com/youtube/terms/developer-policies)
- [ ] Conferir isolamento, expiração, revogação no produto e no Google e exclusão de dados associados. Mapear tópicos como logs, mídias temporárias, caches e restauração de backups. Testar exclusão dentro dos prazos aplicáveis e garantir que uma restauração não reative os dados de uma conta já excluída. [Regras de armazenamento e exclusão](https://developers.google.com/youtube/terms/developer-policies#e-handling-youtube-data-and-content)
- [x] Restringir os envios do ambiente hospedado a privados sem agendamento enquanto a aprovação estiver pendente. Manter a liberação pública controlada no servidor.
- [ ] Validar o envio direto e o histórico antes de anunciar que a mídia fica fora dos servidores do SchizoSync. Testar título, descrição, visibilidade, escolha de canal, retomada e cancelamento. [Funcionalidade mínima exigida](https://developers.google.com/youtube/terms/required-minimum-functionality#uploading-videos)
- [ ] Revisar atribuição, identidade visual e comportamento da extensão nas páginas do YouTube. Confirmar a autorização escrita aplicável a mudanças na interface antes de liberar a distribuição. Manter a extensão desativada por padrão no ambiente hospedado. [Políticas de experiência e marca do YouTube](https://developers.google.com/youtube/terms/developer-policies#f-user-experience)
- [ ] Preparar o pedido de auditoria e extensão da cota antes da primeira versão online. Validar o acesso para revisão e enviar assim que o ambiente estiver pronto. Seguir o [roteiro de cota do YouTube](PLANEJAMENTO-SCHIZOSYNC.md#cota-e-conformidade-da-api-do-youtube-antes-do-piloto-pago). [Auditoria e pedidos de cota](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)

## 2. Meta — Instagram e Facebook

- [ ] Configurar os produtos e permissões de Instagram e Facebook no app da Meta conforme os fluxos escolhidos. Validar o acesso inicial com contas de teste e funções no app.
- [ ] Conferir a verificação empresarial e a verificação do provedor de tecnologia aplicáveis. Pedir acesso avançado e preparar um vídeo por permissão com o caso de uso observável. [App Review](https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction) · [Verificação do provedor](https://developers.facebook.com/docs/development/release/tech-providers)
- [ ] Testar o fluxo de mídia por formato e login. Para o Instagram, validar a URL acessível à Meta e, onde houver suporte no fluxo escolhido, o upload retomável. Se uma URL temporária assinada for usada, verificar acesso pelo coletor da Meta, prazo, remoção da cópia e efeito na promessa de privacidade. [Publicação no Instagram](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
- [ ] Revisar separadamente Instagram e Facebook e só habilitar cada rede depois de confirmar a disponibilidade das permissões necessárias.

## 3. TikTok

- [ ] Preparar a revisão do app e a auditoria de Content Posting com a conta de teste e o vídeo que mostra seleção de conta, prévia, privacidade, consentimento e resultado. [Revisão de apps](https://developers.tiktok.com/doc/app-review-guidelines/) · [Diretrizes de publicação](https://developers.tiktok.com/docs/en/content-sharing-guidelines)
- [ ] Antes da auditoria do Direct Post, limitar testes ao modo privado com contas privadas e respeitar o teto publicado de cinco usuários por janela de 24 horas. Validar a alternativa de rascunho e qual confirmação a pessoa precisa fazer no TikTok. [Direct Post e rascunhos](https://developers.tiktok.com/docs/en/content-posting-api-overview)
- [ ] Confirmar na auditoria se a experiência de agendamento proposta atende às regras de consentimento do TikTok antes de oferecer envio público automático.

## Disponibilidade por ambiente

O pacote hospedado usa `SCHIZOSYNC_ENABLED_NETWORKS=YouTube` e `SCHIZOSYNC_ENABLE_EXTENSION=false` por padrão. A disponibilidade governa os fluxos oferecidos no editor e as consultas de extensão por rede. Cadastros, importações, históricos e backups mantêm os dados que a pessoa já possui. Os testes locais continuam podendo usar as quatro redes. Alterar a configuração de rede é uma etapa de implantação posterior à aprovação aplicável.
