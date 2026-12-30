# SchizoSync — tarefas e testes

[Decisões de produto, extensão e preços provisórios](social-manager.md)

Trabalhar na ordem abaixo. Marcar cada tarefa após validar o comportamento. Ao terminar cada etapa, registrar o teste realizado, o resultado e o commit. Se uma integração depender de aprovação externa, registrar o bloqueio e manter a alternativa manual.

## 0. Ponto de partida no ambiente de desenvolvimento

- [x] Central de publicações no bloco Criadores do BritoDev.
- [x] Importação e exportação YAML e JSON com texto e horário por rede.
- [x] Vídeo e capa locais, prévia, cópia de texto e atalhos para os painéis.
- [x] Exportação de lembretes de calendário em ICS.

Referência inicial em `29f00d7`. O lembrete não confirma postagem nem agendamento. Não há contas conectadas nessa versão.

## 1. Área própria e perfis locais

- [x] 1.1 Criar uma área Angular separada com navegação lateral, identidade BritoDev, layout móvel e retorno ao site. Preservar a central gratuita e reaproveitar seus componentes. Reservar `socialmanager.britodev.com.br` como nome provisório, sem configurar DNS.
- [x] 1.2 Definir perfis e destinos com identificador estável, nome, rede e vínculo entre eles. Diferenciar destino cadastrado manualmente de canal autenticado.
- [x] 1.3 Implementar persistência local em IndexedDB por uma interface que também aceite uma API futura. Tratar indisponibilidade do armazenamento.
- [x] 1.4 Criar, editar, alternar e arquivar perfis. Permitir vários canais da mesma rede e conta Google. Exibir o perfil ativo e o destino escolhido.
- [x] 1.5 Exportar e restaurar backup versionado sem segredos nem mídia. Mostrar conflitos antes de substituir dados.

**Teste de aceite** — cadastrar Kryven e BritoDev, cada um com um YouTube. Alternar, renomear e recarregar. Restaurar o backup em outro perfil de navegador e verificar que os vínculos continuam corretos. Um backup inválido deve preservar os dados existentes.

## 2. Central multicanal

- [x] 2.1 Cadastrar modelos de descrição, links, hashtags, idioma, privacidade e horários por perfil.
- [x] 2.2 Ampliar o YAML e o JSON com perfil e destino opcional por rede. Manter arquivos antigos e atualizar o modelo para download. Pedir escolha explícita se o destino faltar ou for ambíguo.
- [x] 2.3 Aplicar padrões do perfil, depois valores gerais da publicação e por último ajustes de cada rede. Mostrar o resultado antes de qualquer envio.
- [x] 2.4 Associar vídeo, capa e SRT separadamente. Reaproveitar ferramentas de legendas e imagens. Indicar quais arquivos precisam ser selecionados novamente ao reabrir.
- [x] 2.5 Preparar uma fila com vários vídeos, permitindo perfis diferentes, horários e validações por destino. Manter a confirmação individual inicialmente.

**Teste de aceite** — importar dois roteiros de canais diferentes, alterar apenas o TikTok de um deles e conferir os quatro destinos. Importar um arquivo antigo e outro com perfil inexistente. Nenhum deles deve escolher um canal silenciosamente.

## 3. Calendário e histórico local

- [x] 3.1 Salvar automaticamente rascunhos, duplicar, pesquisar e filtrar por perfil, data e rede.
- [x] 3.2 Criar calendário semanal e mensal, com fuso explícito, edição de horários e exportação ICS.
- [x] 3.3 Diferenciar rascunho, planejado, enviado, agendado pela rede, publicado e falha. Identificar confirmações manuais. Registrar o ID externo quando disponível.
- [x] 3.4 Mostrar falhas por destino e repetir somente a etapa pendente. A checagem remota fica nas integrações das fases 4 e 6.

**Teste de aceite** — fechar e reabrir o navegador, conferir datas e simular sucesso em uma rede e falha em outra. Um lembrete vencido nunca deve marcar uma publicação como realizada.

### Validação das fases 1 a 3

- No navegador, criar dois perfis, importar o modelo e registrar YouTube publicado e TikTok com falha. A recarga e a restauração em outro contexto mantiveram os dois estados. Um backup inválido foi rejeitado sem substituir os dados.
- No lote, usar o mesmo nome base para os arquivos associados, como `aula.mp4`, `aula.png`, `aula.srt` e `aula.yaml`. O vídeo é obrigatório nesse modo. A importação só de YAML ou JSON continua disponível separadamente.
- Na semana e no mês, a alteração de horário foi refletida no calendário. A exportação ICS respeita o intervalo visível e os filtros. Após recarregar, é necessário escolher as mídias novamente.
- As sete telas foram verificadas com largura de 360 px. O modo local não autentica canais, envia arquivos nem verifica o estado remoto. A confirmação de status é manual por rede.

## 4. YouTube no navegador

Implementação local disponível com demonstração. As caixas abaixo dependem de validação real. Consulte o [roteiro de configuração e testes](social-manager-youtube.md).

- [ ] 4.1 Configurar um projeto de teste e OAuth com permissões de leitura. Validar seleção de dois canais na mesma conta e de canais em contas distintas. Não incluir segredos no frontend.
- [ ] 4.2 Confirmar o ID autorizado, mostrar nome e avatar e permitir reconectar ou desconectar cada canal. Tratar expiração e revogação.
- [ ] 4.3 Criar painel por canal e comparação explícita entre canais autorizados. Exibir período, atualização e dados indisponíveis. Começar por visualizações, inscritos e vídeos recentes.
- [ ] 4.4 Solicitar permissão de envio somente ao publicar. Validar destino imediatamente antes do envio. Testar título, descrição, privacidade, capa e legendas conforme suporte.
- [ ] 4.5 Testar agendamento nativo, validar data futura e fuso e consultar o estado devolvido pelo YouTube. Registrar cotas, aprovações e limitações encontradas.

**Teste de aceite** — selecionar Kryven com autorização do BritoDev e confirmar o bloqueio. Com autorização correta, testar um vídeo privado descartável. Testar agendamento apenas com autorização específica e cancelar antes da publicação.

### Rodada 4.1 a 4.3 — conexão, persistência e marca

- [x] Aviso opcional sobre contas de marca, prévia, troca de identidade, erros específicos e convite para conectar outro canal.
- [x] Diretório local por ID, apelidos, vínculo com perfis, estados de sessão, atualização de nome e avatar, prevenção de duplicação e reconexão individual.
- [x] Aplicar SchizoSync, símbolo e favicon na área independente. Manter rotas e dados existentes, crédito BritoDev e três idiomas.
- [ ] Teste pelo proprietário após atualizar a página. Reautorizar as identidades do mesmo Gmail, confirmar os nomes e conferir se a reconexão errada é bloqueada. Validar outra conta se disponível, sem publicar.
- [ ] Validar expiração real, revogação e retorno do Google. Manter autorização interativa enquanto o aplicativo usa o fluxo por token no navegador.

### Implementação local e simulações

- [x] 4.4 Implementar intervalos de 90 e 365 dias e personalizados, comparação e ranking de vídeos, sinalização de desempenho atípico, exportação CSV e JSON, acompanhamento das chamadas e revisão de disponibilidade das métricas.
- [x] 4.5 Implementar progresso, recuperação de uploads, prevenção de duplicidade e atualização do histórico usando respostas simuladas antes de validar envios reais.
- [ ] 4.6 Preparar permissões granulares e novos contratos de IA para consultas, rascunhos, lote e calendário. O diretório de canais já é separado dos tokens. Não conceder acesso automático aos dados do YouTube.

Testes com dados reais exigem comparação com o Studio pelo proprietário e autorização específica para upload privado e agendamento.

## 5. Extensão para Chrome e Firefox

[Instalação, permissões e roteiro de testes da extensão](EXTENSAO-SCHIZOSYNC.md).

- [ ] Validar o [símbolo do SchizoSync](schizosync/README.md) como favicon e junto às estatísticas.

- [ ] 5.1 Prototipar o painel na página do YouTube com permissões mínimas. Verificar se é possível confirmar o canal ativo por aba de forma confiável.
- [ ] 5.2 Mostrar avatar, nome, visualizações recentes, janela dos dados, atualização e acesso ao painel completo. Evitar prometer tempo real sem fonte compatível.
- [ ] 5.3 Limpar os dados antigos ao mudar de canal, ignorar respostas atrasadas e isolar o cache. Se o canal não puder ser confirmado, ocultar métricas e pedir reconexão.
- [ ] 5.4 Simular permissões de planos. Um canal sem acesso deve mostrar o limite, nunca os números de outro canal.

**Teste de aceite** — usar duas abas, assistir a vídeos de terceiros, trocar de canal durante uma consulta, sair da conta e revogar acesso. Conferir se a extensão não exibe métricas do canal anterior.

## 6. Meta e TikTok

- [ ] 6.1 Separar os conectores de Instagram, Facebook e TikTok. Documentar por rede os tipos de conta, permissões, revisão, capas, legendas e agendamento disponíveis.
- [ ] 6.2 Validar primeiro o fluxo assistido para Instagram e página do Facebook no Meta Business Suite. Em seguida, testar o TikTok Studio.
- [ ] 6.3 Prototipar apenas integrações permitidas no cliente. Se houver exigência de segredo, auditoria ou execução remota, encaminhar a integração à etapa 8 e manter a preparação manual.
- [ ] 6.4 Exibir destino, horário e estado individual de cada rede na mesma publicação.

**Teste de aceite** — preparar um único vídeo para as quatro redes. Conferir que o texto específico de cada uma é preservado e que uma integração indisponível não bloqueia as demais.

## 7. Validação antes de contratar infraestrutura

- [ ] 7.1 Usar o fluxo completo nos próprios canais. Registrar tempo economizado, erros de destino, tarefas repetitivas e dependência de computador ligado.
- [ ] 7.2 Testar com criadores convidados, coletar feedback e medir interesse em sincronização, histórico e automação.
- [ ] 7.3 Revisar limites e benefícios antes de cobrar. Hipóteses mensais de Creator a R$ 19,99 e Pro a R$ 49,99. Concentrar o uso recorrente no Creator e reservar ganhos avançados mensuráveis ao Pro.
- [ ] 7.4 Escolher a primeira função que justifica o backend e estimar custo por usuário ativo. Revisar preços de renovação da KingHost, backup e monitoramento.

**Decisão de avanço** — registrar quais necessidades foram observadas, o que continuará gratuito e quais funções exigem servidor. Não contratar infraestrutura nesta etapa.

## 8. Backend .NET, inicialmente local

- [ ] 8.1 Criar API ASP.NET Core e PostgreSQL em ambiente local, com migrações, autenticação e autorização por usuário, perfil e canal.
- [ ] 8.2 Adicionar sincronização opcional e migração de dados locais com confirmação, resolução de conflitos e restauração. Manter o modo local funcional.
- [ ] 8.3 Proteger tokens OAuth, segredos e backups. Implementar revogação, exclusão de dados, logs sem credenciais e limites de uso.
- [ ] 8.4 Concluir os conectores que exigem servidor e aprovações. Preferir agendamento nativo. Para tarefas remotas, usar fila persistente, tentativas limitadas e prevenção de duplicidade.
- [ ] 8.5 Testar reinício do serviço, perda de conexão, isolamento entre clientes, restauração de backup e carga. Simular 1.000 assinantes com diferentes volumes de usuários gratuitos e picos simultâneos.

**Teste de aceite** — um cliente não consegue consultar nem publicar em canais de outro. Uma tarefa interrompida não duplica a postagem. Registrar latência, erros, memória, CPU, armazenamento e custo projetado antes de escolher a VPS.

## 9. Piloto comercial e produção

- [ ] 9.1 Definir planos e integrar checkout hospedado de provedor elegível, sem Mercado Pago. Não armazenar dados de cartão. Validar notificações assinadas e repetidas em ambiente de testes.
- [ ] 9.2 Aplicar os limites no servidor. Testar assinatura, cancelamento, inadimplência e mudança de plano sem apagar dados locais.
- [ ] 9.3 Revisar privacidade, retenção, permissões das plataformas e exposição de segredos antes de abrir o código.
- [ ] 9.4 Após aprovação, provisionar subdomínio, HTTPS, monitoramento, alertas e rollback. Liberar a poucos usuários antes de ampliar.

**Teste de aceite** — validar o fluxo completo em homologação, medir o custo por conta e confirmar restauração e reversão da versão.

## 10. Afiliados e parceiros — última fase, após o piloto comercial

- [ ] Sistema de afiliados.
- [ ] Links de indicação.
- [ ] Cupons promocionais.
- [ ] Controle de conversões.
- [ ] Comissões recorrentes configuráveis.
- [ ] Plano especial para parceiros.

Validar atribuição, cancelamentos, reembolsos e prevenção de duplicidade antes de liberar comissões. Percentuais e benefícios ainda estão em aberto.

## Melhorias de interface concluídas

- [x] Em **Arquivos locais**, salvar neste dispositivo as referências ao vídeo, à capa e à legenda SRT por rascunho. Ao reabrir, recuperar automaticamente os arquivos disponíveis. Se necessário, pedir apenas permissão de acesso. Solicitar nova seleção só para o arquivo que não puder ser recuperado, inclusive em navegadores sem suporte.
- [x] Na lista de vídeos, permitir escolher o critério e inverter a ordem com um clique em ↑/↓. Para data, indicar **Mais recentes** ou **Mais antigos**, sem texto explicativo.
- [x] No editor de publicações, identificar os botões abaixo da descrição com o título **Modelos de descrição**. Mostrar uma prévia do texto ao passar o mouse ou focar pelo teclado. Permitir conferir a prévia também no celular. Deixar claro que aplicar o modelo substitui a descrição atual.
- [x] Retirar **Sessões e consumo** do cabeçalho compartilhado. Mover as sessões para **Conta e segurança**, identificar a data de expiração e separar o consumo global da API em uma área administrativa.
- [x] No editor, identificar o status atual de cada rede no SchizoSync e rotular o seletor como **Novo status**. Evitar sugerir uma mudança por padrão e esclarecer que o registro manual não publica nem agenda na rede.

## Rotina de entrega

- [ ] Para cada entrega, testar o cenário de aceite, incluir regressões automatizadas quando aplicável e verificar desktop, celular e idiomas afetados.
- [ ] No frontend, executar `node --test scripts/*.test.mjs`, `npm run lint`, `npm run format:check` e `npm run build`. No backend, acrescentar `dotnet test`.
- [ ] Registrar pendências, manter commits pequenos e publicar somente com autorização.

Implementação local das fases 1 a 3 no commit fc3b415. Verificações concluídas com 49 testes aprovados.

## Integração com IA

- [x] Descoberta do guia central no HTML e gravação direta de perfis com autorização por sessão.
- [ ] Manter o guia versionado e o contrato atualizado em cada funcionalidade. Adicionar operações para leitura, rascunhos, calendário e mídias com permissões separadas.
- [ ] Avaliar adaptadores MCP para ChatGPT e Claude Code e instalação guiada sem terminal. Exigir autorização independente para publicar.
