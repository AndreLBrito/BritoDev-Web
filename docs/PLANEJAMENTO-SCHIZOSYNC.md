# Planejamento do SchizoSync

Este é o ponto de retomada do projeto. O [roteiro técnico original](social-manager-tarefas.md) conserva a numeração das fases e os testes de aceite. As hipóteses de planos e os requisitos originais da extensão estão no [planejamento do repositório](social-manager.md). Atualize este arquivo quando uma decisão for tomada.

## O que já está definido

- O SchizoSync é uma central multicanal. O YouTube vem primeiro, com Instagram, Facebook e TikTok previstos. As ferramentas avulsas gratuitas e o processamento local de mídia fazem parte da proposta original.
- A extensão será para **Chrome e Firefox**. O vidIQ é referência funcional para um painel dentro do YouTube, com identidade própria do SchizoSync.
- A implantação será na **KingHost**, passando por homologação privada, piloto e produção. O plano de hospedagem e o custo ainda precisam ser definidos. [Plano de implantação](PLANO-IMPLANTACAO.md)
- Angular, API .NET e PostgreSQL já existem no ambiente local. A primeira pendência de produto é fechar o ciclo real de publicação e acompanhamento pelo painel. [Guia do ambiente local](LEIA-PRIMEIRO.md)

## Próximas tarefas, por fase

A prioridade imediata é reconciliar o vídeo privado já enviado e validar o fluxo no próximo vídeo autorizado. O planejamento de dados, hospedagem e oferta pode avançar em paralelo.

A primeira versão hospedada oferece somente o YouTube. O desenvolvimento das outras redes pode avançar em paralelo, com liberação por rede após as revisões aplicáveis. A ordem de revisão é YouTube, Meta e TikTok. [Roteiro de conformidade](CONFORMIDADE-SCHIZOSYNC.md)

### 0–3 · Editor e central local

- [ ] Verificar que abrir uma publicação nova sem editar mantém o editor vazio e que alterações reais reaparecem ao recarregar a mesma aba.
- [ ] Conferir que importar YAML ou JSON no editor substitui os campos anteriores, preserva as referências locais de vídeo, capa e SRT ao salvar e funciona com arquivos antigos.
- [ ] Validar inclusão explícita em Publicações, exclusão da lista sem excluir a publicação na rede, busca, filtros e estados independentes por destino.
- [ ] Revalidar calendário, fuso, exportação ICS, histórico e restauração de backup com perfis e publicações de redes diferentes.

### 4 · YouTube de ponta a ponta

- [ ] Conferir o vídeo privado de teste do Kryven Filosófico no Studio. Vincular o ID à tentativa existente no SchizoSync e verificar como o estado aparece no acompanhamento e no histórico.
- [ ] No próximo envio autorizado, conferir o canal por ID, privacidade, capa, SRT e o padrão **Feito para crianças? Não**, com possibilidade de configurar **Sim** explicitamente.
- [ ] Acompanhar o vídeo desde a transferência até o processamento no YouTube. Validar quedas de conexão, retomada, falha de anexo e proteção contra reenvio duplicado. Conferir se o log local indica a etapa e a causa disponíveis.
- [ ] Testar dois canais na mesma conta Google, contas distintas, sessão expirada, reconexão e revogação. Comparar métricas, período e atualização do painel com o Studio.
- [x] Validar agendamento nativo com autorização específica e conferir data, fuso e estado na rede. O piloto com o Short Sofisma confirmou a publicação pública no horário de Brasília, legenda disponível e atualização de **Agendado na rede** para **Publicado** na lista.
- [x] Oferecer envio pelo Editor e acompanhamento no painel, com canal, horário, fuso e privacidade por perfil.
- [x] Implementar fila persistente do YouTube, retomada após reconexão, reagendamento e cancelamento. Validar o fluxo com YouTube simulado.
- [ ] Validar um segundo agendamento real com capa e repetir o teste de interrupção, mantendo a mesma tentativa.
- [ ] Revisar, depois do fluxo principal, o escopo da integração com IA para consultas, rascunhos, lotes e calendário, com permissões por ação.

#### Referência de produto e integração com IA

- [x] Usar o vidIQ como referência funcional para uma barra compacta com métricas selecionáveis, detalhes por demanda e vínculo de conta. [Barra de estatísticas do vidIQ](https://vidiq.com/features/real-time-stats/)
- [ ] Prototipar um conector MCP do SchizoSync com autorização própria por conta e canal, consultável por ChatGPT, Claude e outros clientes. O primeiro teste cobre listar canais autorizados e consultar períodos processados, reaproveitando os dados e limites da API. [Conector MCP do vidIQ](https://vidiq.com/mcp/)
- [ ] Avaliar fluxos guiados para analisar desempenho, pesquisar pautas e preparar títulos e descrições. Qualquer ação futura de agendar ou publicar exige autorização específica e confirmação da publicação. [Fluxos do vidIQ para agentes](https://vidiq.com/agent-skills/)

### 5 · Extensão para Chrome e Firefox

[Instalação e testes do protótipo](EXTENSAO-SCHIZOSYNC.md).

- [x] Compartilhar a barra e os ajustes de posição com Instagram, Facebook e TikTok. Mostrar os indicadores do SchizoSync por destino e localizar as versões vinculadas da mesma publicação.
- [ ] Habilitar métricas oficiais das demais redes após configurar os conectores de leitura e validar permissões e disponibilidade com contas reais.

- [ ] Prototipar a identificação do canal ativo por aba e verificar se ela distingue a identidade conectada do canal do vídeo assistido.
- [ ] Criar o painel com avatar, nome, visualizações recentes, período, última atualização e atalho para o SchizoSync. Definir permissões mínimas e o comportamento quando o canal não puder ser confirmado.
- [ ] Fazer a troca de canal limpar os dados anteriores e descartar respostas atrasadas. Testar duas abas, logout, revogação e limites do plano.
- [ ] Preparar pacotes, políticas e materiais para revisão nas lojas do Chrome e do Firefox.

### Assim que a extensão for concluída · Agendamento multirrede

[Levantamento das APIs e hipóteses de custo e recuperação](AGENDAMENTO-MULTIRREDE.md).

- [x] Retomar o agendamento após a validação inicial da extensão. O fluxo proposto de configuração única e envios diários está registrado no [levantamento de agendamento](AGENDAMENTO-MULTIRREDE.md).
- [ ] Desenhar um fluxo único para preparar e revisar mídia, texto e horários, com padrões por perfil e ajustes por rede. A pessoa deve poder configurar os destinos em lote, confirmar uma vez e acompanhar o resultado por canal.
- [ ] Mapear YouTube, Instagram, Facebook e TikTok por formato, tipo de conta e permissões. Priorizar o agendamento nativo quando ele for oferecido. Quando a rede exigir execução no horário, avaliar uma fila persistente e o que precisa estar disponível com a aba fechada. Indicar claramente quais destinos ainda exigem uma ação manual.
- [ ] Dimensionar o custo na KingHost com os volumes esperados, incluindo armazenamento temporário, transferência, processamento, cota e frequência de consultas. Reaproveitar a mesma mídia entre destinos quando possível e definir retenção e exclusão só depois de confirmar os envios pendentes.
- [ ] Definir o mínimo durável para recuperar o processo. Guardar estado por destino, horário e fuso, ID externo e dados necessários para evitar duplicatas e retomar falhas. Decidir quando a mídia precisa ficar temporariamente acessível e o que entra no backup.
- [x] Enviar vídeo, capa e SRT diretamente ao YouTube pelo comando local já pareado, com retomada e confirmação por API simulada.
- [ ] Validar o comando direto em um agendamento real autorizado. Levar o envio direto ao Editor hospedado e validar a autorização e a recuperação nesse fluxo.
- [ ] Mostrar atividade local sem som e validar aviso ao fechar a aba ou desligar o computador durante um envio. [Avisos do envio direto](AGENDAMENTO-MULTIRREDE.md#avisos-silenciosos-no-fluxo-de-envio-direto)
- [ ] Validar app fechado, reinício do servidor, autorização revogada, falha parcial, reagendamento, cancelamento e restauração de backup. Conferir que a ação recupera apenas o destino pendente e mantém a confirmação dos que já publicaram.

### 6 · Instagram, Facebook e TikTok

- [x] Preparar a publicação assistida no Editor com resumo de destinos, cópia de legenda, atalho para cada estúdio e confirmação independente no Histórico.
- [ ] Executar o roteiro com contas reais no Meta Business Suite e no TikTok Studio. [Roteiro e permissões do piloto](PILOTO-SCHIZOSYNC.md)
- [x] Registrar requisitos de Instagram Reels, Facebook vídeo e Reels, e TikTok vídeo para um conector futuro.
- [ ] Implementar os conectores conforme as aprovações e credenciais necessárias.
- [ ] Conferir que cada destino mantém sua versão do texto, horário e estado e que uma falha pode ser tratada isoladamente.

### 7 · Validação e marketing

- [ ] Usar o fluxo nos canais próprios e medir tempo economizado, etapas manuais e falhas.
- [ ] Definir o público inicial, preparar uma demonstração real e uma página de apresentação. Convidar criadores e acompanhar conexão de canais, primeira publicação e retorno ao produto.
- [ ] Validar disposição a pagar, cota e custo por conta ativa com a composição planejada dos planos. [Planos pagos](PILOTO-SCHIZOSYNC.md#planos-pagos)
- [ ] Definir mensagem, canais de divulgação e orçamento com base nos resultados do piloto.
- [ ] Atualizar a mensagem de lançamento para destacar liberdade, segurança e privacidade. Demonstrar o envio direto e a exportação dos dados em todos os planos. Validar as promessas antes de publicar.

### 8 · Dados, sincronização e servidor

- [ ] Fechar quais dados vão para o servidor e quais ficam locais. Decidir sobre sincronização de rascunhos salvos, retenção, exportação, exclusão e eventual uso de mídia temporária para agendamentos.
- [ ] Validar a importação opcional de dados locais, conflitos de sincronização e isolamento entre contas. Proteger tokens, sessões e backups e testar revogação.
- [x] Implementar fila PostgreSQL para o YouTube, com tentativas limitadas e proteção contra duplicatas. A publicação no horário usa o agendamento nativo.
- [ ] Medir disco, tráfego e processamento com vídeos reais e validar reinício e restauração na homologação. Aplicar a estratégia aos demais conectores conforme as regras de cada rede.
- [ ] Simular reinício, perda de conexão, restauração e carga de referência de 1.000 assinantes com volumes diferentes de contas gratuitas. Medir cota, custo e consumo de recursos para dimensionar a KingHost.

### 9 · KingHost, licenças e lançamento

- [x] Preparar configuração privada, pacote Docker Compose e comandos de backup e restauração.
- [x] Proteger o painel hospedado com acesso por convite e preparar uma área pública sem login, com consulta pelo @ de um canal do YouTube e orçamento próprio de API.
- [ ] Configurar a chave de consulta pública e validar retornos da API com canais reais antes de divulgar a ferramenta.
- [ ] Escolher a VPS KingHost e configurar endereço, OAuth e cópia externa do backup.
- [ ] Subir homologação privada. Validar HTTPS, OAuth, cookies, migrações, logs, alertas, restauração e reversão de versão.
- [x] Preparar limites, preços em estudo, demonstração e texto de convite. [Oferta de piloto](PILOTO-SCHIZOSYNC.md)
- [ ] Aprovar licenças, termos, privacidade e oferta antes da cobrança.
- [ ] Escolher um provedor de checkout hospedado e validar notificações assinadas e repetidas, limites aplicados no servidor, mudanças de plano, cancelamento e inadimplência.
- [ ] Abrir o piloto por convite e expandir para produção em etapas, acompanhando falhas, custo por conta e capacidade de suporte. [Plano de implantação na KingHost](PLANO-IMPLANTACAO.md)

### Vitrine pública e entrada do piloto

- [x] Exigir código de convite individual antes do Google e verificar o e-mail convidado no retorno.
- [x] Oferecer lista de espera com posição e indicação confirmada após resgate do convite.
- [x] Abrir editor, calendário e backup local sem conta.
- [x] Oferecer consulta pública por @ e comparação de dois canais do YouTube, com cache de 24 horas e limites por visitante e por dia.
- [x] Oferecer calculadora de tempo, gerador de calendário ICS e página pública de estado das integrações.
- [x] Adicionar a central **Novidades**, com atualizações, dicas e contador de avisos não lidos.
- [ ] Configurar a chave da consulta pública no ambiente de homologação e validar o fluxo com canais reais.
- [ ] Pedir autorização específica ao YouTube para incluir média de visualizações recentes e frequência de postagem.
- [ ] Validar os convites em ambiente hospedado e homologar os conectores automáticos de cada rede.

### Execução local e etapas externas

**Pode avançar no repositório com arquivos e contas fictícias.**

- Validar editor, importação, rascunhos, anexos, calendário, backup e restauração em navegador local.
- Desenvolver envio direto, fila, recuperação, confirmação por destino, avisos de atividade e interrupção, com respostas simuladas das redes. Ensaiar reinício e isolamento em PostgreSQL descartável.
- Completar checklist, central de pendências, histórico, exportações, diagnóstico, agendamento em lote e os controles de perfil, canal e plano.
- Implementar orçamento, cache, contagem por usuário e por publicação, limites mensais e distribuição da fila. Comparar os números reais do projeto Google Cloud na homologação.
- Desenvolver e empacotar a extensão para Chrome e Firefox. Testar identificação, posição, vínculo, revogação e troca de contexto com dados fictícios.
- Desenvolver os conectores, o MCP e os eventos de assinatura com simulações. Preparar scripts de implantação, testes de carga, política, demonstração, materiais de auditoria e marketing. A integração com um checkout específico começa após a escolha do provedor.

**Depende de acesso, decisão comercial ou revisão externa.**

- Usar canais reais para verificar OAuth, permissões, revogação e envio privado autorizado. Validar diferenças por formato e conta em Instagram, Facebook e TikTok.
- Escolher e contratar a VPS, configurar domínio, credenciais de produção e Google Cloud, implantar na KingHost e confirmar a cota configurada.
- Enviar e acompanhar a auditoria do YouTube assim que a homologação ficar online. Solicitar as permissões específicas de métricas e as revisões da Meta, TikTok e lojas de extensões.
- Escolher provedor de pagamento, definir licença e retenção, autorizar cobrança, convidar participantes e medir a aceitação antes de ampliar o piloto.

### Cota e conformidade da API do YouTube antes do piloto pago

**Marco de envio:** preparar a política de privacidade, a demonstração e a estimativa de consumo antes de colocar o SchizoSync online. Assim que a primeira versão estiver acessível por HTTPS, com a política pública e acesso de teste para revisão, enviar o pedido de auditoria e aumento da cota diária de uploads. A homologação pode continuar privada por convite. [Auditoria e extensão de cota do YouTube](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)

Lista fechada em ordem de execução.

1. [ ] Confirmar que existe **um único projeto** do Google Cloud para o SchizoSync em produção e aposentar os projetos extras criados para teste de cota. Manter credenciais separadas de desenvolvimento e produção dentro das regras.
2. [ ] Conferir no Google Cloud o consumo real de upload, capa, legenda, Analytics, busca e estado. O contador local já separa chamadas e estima o custo documentado por operação. [Calculadora de cota do YouTube](https://developers.google.com/youtube/v3/determine_quota_cost)
3. [ ] Implementar contador de cota no servidor, por dia e por usuário, registrando quanto cada envio e cada consulta consome.
4. [ ] Aplicar no servidor os limites de envio automático por plano. Gratuito sem envio automático, Creator com 40 por mês e Pro com 100 por mês. Contar um envio por rede e manter a mesma contagem em retomadas e reagendamentos.
5. [ ] Completar o cache das leituras de Analytics e estado pelo painel e pela extensão. O painel já reutiliza relatórios por 10 minutos e a lista e os detalhes dos vídeos por 90 segundos, com isolamento por conta, canal e autorização.
6. [ ] Trocar chamadas de busca por leitura direta de playlist ou canal sempre que essa alternativa atender à mesma necessidade e consumir menos cota.
7. [ ] Criar uma fila que distribua os envios ao longo do dia, considerando o cenário de 100 usuários tentando enviar no mesmo horário e o teto diário do projeto.
8. [ ] Validar em homologação a espera pelo orçamento diário da fila e o comportamento quando o Google sinalizar esgotamento próprio. O limite local já mantém a tentativa em espera até a virada do dia no fuso do Pacífico, sem consumir uma nova tentativa nem alterar agendamentos aceitos pela rede.
9. [ ] Preparar a página pública de política de privacidade do SchizoSync com link para a política do Google, conforme exigido para a auditoria.
10. [ ] Preencher e enviar o formulário de auditoria de conformidade e extensão de cota do YouTube API Services, com descrição do app, caso de uso e estimativa de chamadas por operação.
11. [ ] Enquanto a auditoria estiver pendente, testar o fluxo completo com vídeo privado. Liberar upload público somente após aprovação.
12. [x] Sinalizar no painel de administração e no log quando o consumo estimado ultrapassar 70% do orçamento local. Validar os limites reais e o monitoramento na homologação.
13. [ ] Registrar no histórico de cada publicação a cota consumida pela operação, para cruzar com o contador e auditar divergências.

**Critério de aceite:** nenhum usuário consegue esgotar a cota dos outros, nenhum envio se perde ou duplica por falta de cota e o pedido de extensão está enviado antes do início do piloto pago.

### 10 · Afiliados e parceiros

- [ ] Depois do piloto comercial, definir regras para links, cupons, atribuição de conversões, comissão recorrente e benefícios de parceiros.
- [ ] Conferir duplicatas, cancelamentos e reembolsos antes de liberar pagamentos.

## Dados do servidor

A proposta inicial é manter a mídia no computador e usar o servidor para conta, sincronização e acompanhamento.

| Onde                           | O que entra                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Servidor, proposta inicial** | Conta e perfis, vínculos com canais autorizados, preferências, textos e modelos sincronizados, calendário, histórico e estados por rede, IDs de publicações e métricas por período. Se houver cobrança, plano, limites e referência da assinatura no provedor. Tokens OAuth ficam protegidos e acessíveis apenas ao backend quando o fluxo exigir. |
| **Computador do usuário**      | Vídeos originais, capas, SRT, caminhos locais e edições temporárias da aba. A sincronização de rascunhos salvos explicitamente depende da decisão de produto. Uma mídia enviada para a rede de destino pode seguir pelo fluxo de upload disponível, sem armazenamento permanente na nuvem do SchizoSync.                                           |
| **Em aberto**                  | Quais campos sincronizar, prazos de retenção para métricas, histórico, logs e backups, exportação e exclusão de conta, e se alguma função precisa guardar mídia temporariamente. Agendar com o computador desligado depende do agendamento nativo da rede ou de aprovar uma estratégia específica para a mídia.                                    |

Os logs de produção devem guardar eventos de diagnóstico com acesso restrito e retenção definida, evitando credenciais, URLs de retomada e conteúdo de mídia. Os dados de cartão ficam no checkout hospedado do provedor.

## Licenças e valores

O Creator cobre o fluxo recorrente de criação. O Pro amplia volume, preparação em lote e gestão de múltiplos perfis. A lista de recursos e os limites de cada plano estão na [oferta do piloto](PILOTO-SCHIZOSYNC.md#planos-pagos). Os valores são mensais e a cobrança depende de validação.

| Plano    | Valor em estudo | Direção                                      |
| -------- | --------------- | -------------------------------------------- |
| Gratuito | R$ 0            | Ferramentas avulsas e experiência inicial.   |
| Creator  | R$ 19,99        | Fluxo recorrente de criação e gestão.        |
| Pro      | R$ 49,99        | Recursos avançados com benefício mensurável. |

- **Licença de uso e assinatura** — definir o acesso no painel, na extensão e no servidor, inclusive número de canais, sincronização, histórico e automações. Definir cancelamento, inadimplência e troca de plano. O roteiro prevê checkout hospedado e exclui o Mercado Pago da seleção.
- **Licença do software** — decidir se haverá partes abertas e revisar licenças de dependências, distribuição da extensão e termos de uso. A decisão de abrir o código continua pendente.

## Marketing

O posicionamento do SchizoSync será **liberdade para publicar, controle sobre os dados e privacidade da mídia**.

- **Liberdade:** escolha de canais, controle sobre quando publicar e exportação dos próprios dados em todos os planos.
- **Segurança:** permissões por canal, opção de revogar acessos e histórico que mostra o que aconteceu em cada destino.
- **Privacidade:** apresentar a mensagem **“Seu vídeo nunca passa pelo nosso servidor”** nas redes e nos fluxos em que o envio direto já estiver implementado e verificado. Explicar que o servidor guarda informações leves para sincronização e acompanhamento. Informar quando um fluxo exigir armazenamento temporário de mídia.
- **Validação:** testar a mensagem na demonstração e no piloto. Conferir o caminho dos arquivos e as opções de exportação antes de usar a promessa na página comercial.

O roteiro anterior prevê validação com criadores convidados e um programa de afiliados depois do piloto. A proposta para ligar essas etapas é mostrar um caso real dos próprios canais, preparar uma demonstração curta e uma página de apresentação, e convidar um grupo pequeno para testar. Medir quantos conectam um canal, concluem o primeiro fluxo e voltam a usar. Definir público prioritário, canais de divulgação, mensagem e orçamento após os primeiros testes.

## Decisões a registrar antes de abrir o piloto

- Quais recursos entram na primeira versão da extensão e em cada plano.
- Quais dados entram na sincronização, quais prazos de retenção serão usados e se há alguma necessidade de mídia temporária.
- Qual plano da KingHost atende a carga do piloto, onde ficará o PostgreSQL e quais serão os subdomínios.
- Qual será a licença do software, o provedor de pagamento e a oferta comercial testada.
