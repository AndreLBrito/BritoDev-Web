# Social Manager — planejamento

Nome provisório para uma área própria com identidade BritoDev. Manter as ferramentas avulsas gratuitas no site e o processamento de mídia local. Usar .NET no backend quando necessário.

[Acompanhar tarefas e testes por etapa](social-manager-tarefas.md)

## Extensão do YouTube — requisito

- Exibir um painel discreto na própria página do YouTube com nome e avatar do canal ativo, visualizações recentes, período observado e última atualização.
- Acompanhar o canal em uso em cada aba, inclusive ao alternar canais da mesma conta Google. O canal do vídeo assistido não determina o painel.
- Confirmar a correspondência entre o ID do canal ativo e o canal autorizado. Ao trocar de canal, limpar o painel e descartar respostas antigas. Separar o cache por usuário, canal e período.
- Se a identidade não puder ser confirmada, solicitar seleção ou reconexão. Se o plano não cobrir o canal, indicar o limite sem exibir dados de outro canal. Reservar comparações para uma visualização explicitamente multicanal.
- Validar em protótipo a identificação da sessão e a disponibilidade dos dados. Priorizar o último período processado com datas visíveis. Não prometer as últimas 48 horas em tempo real. Ver [modelo de dados do YouTube Analytics](https://developers.google.com/youtube/analytics/data_model).
- Testar troca de canal com requisição pendente, duas abas, logout, revogação de acesso e mudança de plano.

## Lembrete para a próxima revisão dos planos

Hipóteses mensais em reais. Não usar como preços publicados ou configuração de cobrança sem nova decisão.

| Plano    | Preço sugerido | Direção                                                                                                  |
| -------- | -------------- | -------------------------------------------------------------------------------------------------------- |
| Gratuito | R$ 0           | Ferramentas avulsas e experiência inicial útil.                                                          |
| Creator  | R$ 19,99       | Concentrar o uso recorrente, trazendo recursos tanto do Gratuito quanto do Pro.                          |
| Pro      | R$ 49,99       | Poucos diferenciais avançados com valor mensurável. Admitir mais custo de servidor quando houver margem. |

Antes de fechar os planos, revisar os limites de canais conectados, o que aparece na extensão e o custo por cliente ativo. Preservar o suporte a múltiplos canais como requisito do produto.
