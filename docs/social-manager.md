# SchizoSync — planejamento

Nome provisório para uma área própria com identidade BritoDev. Manter as ferramentas avulsas gratuitas no site e o processamento de mídia local. Usar .NET no backend quando necessário.

[Acompanhar tarefas e testes por etapa](social-manager-tarefas.md)

## Extensão do YouTube — requisito

- Exibir um painel discreto na própria página do YouTube com nome e avatar do canal ativo, visualizações recentes, período observado e última atualização.
- Acompanhar o canal em uso em cada aba, inclusive ao alternar canais da mesma conta Google. O canal do vídeo assistido não determina o painel.
- Confirmar a correspondência entre o ID do canal ativo e o canal autorizado. Ao trocar de canal, limpar o painel e descartar respostas antigas. Separar o cache por usuário, canal e período.
- Se a identidade não puder ser confirmada, solicitar seleção ou reconexão. Se o plano não cobrir o canal, indicar o limite sem exibir dados de outro canal. Reservar comparações para uma visualização explicitamente multicanal.
- Validar em protótipo a identificação da sessão e a disponibilidade dos dados. Priorizar o último período processado com datas visíveis. Não prometer as últimas 48 horas em tempo real. Ver [modelo de dados do YouTube Analytics](https://developers.google.com/youtube/analytics/data_model).
- Testar troca de canal com requisição pendente, duas abas, logout, revogação de acesso e mudança de plano.

## Planos do SchizoSync

Consulte os preços mensais, limites e benefícios na [oferta do piloto](PILOTO-SCHIZOSYNC.md#planos-pagos). O Creator cobre a rotina de publicação e sincronização. O Pro amplia volume, gestão de perfis e relatórios.

Para o Gratuito, a proposta do piloto prevê um perfil local, até quatro destinos assistidos, calendário e backup local. Antes de ativar a cobrança, validar o custo por conta ativa e o que aparece na extensão. O suporte a múltiplos canais continua como requisito do produto.
