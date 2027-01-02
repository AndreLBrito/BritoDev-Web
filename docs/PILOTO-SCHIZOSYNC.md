# Piloto privado do SchizoSync

## Demonstração e teste manual

1. Crie o perfil **Piloto SchizoSync** e os quatro destinos listados no [YAML de demonstração](exemplos/piloto-multirrede.yaml). Importe pelo Editor. Os nomes e as datas são fictícios. Ajuste as datas para o dia do teste e confirme o fuso do perfil.
2. Anexe um vídeo próprio que possa ser usado no piloto. Use um vídeo vertical curto em MP4, com áudio próprio, e confira a prévia e as opções de cada conta.
3. Em **Editor → Publicação**, confira os quatro textos e horários. Em Instagram e Facebook, abra o Business Suite e verifique se a conta profissional ou a Página correta está ativa. Em TikTok, confira a identidade no Studio. Cada botão abre o estúdio correspondente. A confirmação é feita dentro da plataforma.
4. No SchizoSync, registre um destino como planejado, outro como agendado e outro como falha com motivo. Use **Agendado na rede** só após verificar o agendamento no estúdio. Registre o link quando estiver disponível.
5. Atualize a página, confira **Publicações**, **Calendário** e **Histórico** e exporte um backup. Reabra a publicação, altere somente o destino com falha e confirme que os outros resultados permaneceram.
6. Na homologação, use dois usuários Google convidados. Verifique que cada conta vê apenas seus perfis, canais e trabalhos. Uma terceira conta ausente da lista deve ser recusada. Faça um ensaio de restauração com dados fictícios antes de usar o ambiente com convidados.

## Permissões e automação por rede

| Destino e formato         | Requisitos da API para um conector futuro                                                                                                                                                                                                                      | Agendamento e verificação                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instagram, Reel           | Conta profissional. Com Instagram Login, `instagram_business_basic` e `instagram_business_content_publish`. Com Facebook Login, conta profissional vinculada a uma Página e permissões do fluxo escolhido. Confirmar o método permitido para entrega de mídia. | O fluxo documentado cria um contêiner, verifica o processamento e solicita a publicação. O SchizoSync teria de controlar o horário de execução desse fluxo. No piloto, conferir no Business Suite se a conta oferece agendamento. [Publicação no Instagram](https://developers.facebook.com/documentation/instagram-platform/content-publishing)                                                                 |
| Facebook, vídeo de Página | Token da Página, tarefa `CREATE_CONTENT` e `pages_show_list`, `pages_read_engagement` e `pages_manage_posts`.                                                                                                                                                  | A referência de vídeos oferece horário agendado. Validar estados de upload, processamento e publicação da Página. [Vídeos de Página](https://developers.facebook.com/docs/graph-api/reference/page/videos/)                                                                                                                                                                                                      |
| Facebook, Reel de Página  | Mesmas permissões de Página, com o fluxo específico de sessão de upload e publicação do Reel.                                                                                                                                                                  | A referência de Reels descreve `SCHEDULED` e a janela superior a 10 minutos e de até 29 dias. A confirmação no piloto vem do Business Suite. [Publicação de Reels](https://developers.facebook.com/documentation/video-api/guides/reels-publishing)                                                                                                                                                              |
| TikTok, vídeo             | App aprovado para `video.upload` (rascunho) ou `video.publish` (Direct Post). Direct Post requer consultar a conta e as opções atuais, obter consentimento e passar pela auditoria para liberar publicação com visibilidade além de privada.                   | O envio como rascunho é finalizado pelo criador. O Direct Post permite iniciar e consultar o resultado, com a privacidade e as interações escolhidas pelo criador. O Studio segue como caminho do piloto. [Content Posting API](https://developers.tiktok.com/docs/en/content-posting-api-overview) · [Consulta de estado](https://developers.tiktok.com/docs/en/content-posting-api-reference-get-video-status) |

## Planos pagos

Esta é a composição planejada dos planos. A cobrança e os limites de acesso ainda precisam ser implementados e validados no piloto.

### Creator · R$ 19,99/mês

1. **Envio automático para o YouTube com agendamento confirmado na rede.** Permite preparar o vídeo com antecedência e conferir se o YouTube aceitou o horário.
2. **Até 40 envios automáticos por mês.** Atende uma rotina recorrente. Cada rede conta como um envio. Retomar ou reagendar o mesmo envio preserva a contagem.
3. **3 perfis sincronizados e até 5 canais conectados.** Dá espaço para organizar projetos diferentes na mesma conta.
4. **Sincronização de perfis, modelos, calendário e histórico entre dispositivos.** Permite continuar de onde o criador parou.
5. **Modelos de descrição, links e hashtags com padrões de canal, horário, fuso, idioma e privacidade por perfil.** Reduz o preenchimento repetido e os erros de configuração.
6. **Adaptação automática de texto por rede com alerta de caracteres e regras de hashtags.** Evita refazer o texto para cada destino.
7. **Checklist de capa, SRT, privacidade, conteúdo feito para crianças, link e título duplicado.** Ajuda a identificar esquecimentos antes de publicar.
8. **Área “Precisa da sua atenção”.** Reúne falha, arquivo inacessível, canal desconectado e horário perdido com uma ação pronta para resolver cada caso.
9. **Fila com retomada automática após queda de conexão e proteção contra duplicata.** Evita reiniciar o trabalho e publicar o mesmo vídeo duas vezes.
10. **Histórico completo por publicação, com linha do tempo por rede.** Permite saber o que aconteceu em cada destino.
11. **Comparação de desempenho entre os próprios canais e períodos, com CSV e JSON.** Ajuda a avaliar resultados e reutilizar os dados em planilhas.
12. **Melhor horário sugerido a partir do histórico do próprio canal.** Ajuda a escolher o horário com base no desempenho observado. A liberação depende da autorização aplicável para métricas derivadas. [Políticas do YouTube](https://developers.google.com/youtube/terms/developer-policies-guide#additional-policies-for-derived-metrics-and-data-storage)
13. **Importação em lote com associação de vídeo, capa e legenda pelo nome do arquivo.** Diminui o trabalho de anexar mídia item por item.

### Pro · R$ 49,99/mês

1. **Todos os recursos do Creator.** Mantém o mesmo fluxo de trabalho ao ampliar a operação.
2. **Até 100 envios automáticos por mês, com agendamento em lote.** Atende maior volume e permite programar vários vídeos de uma vez.
3. **10 perfis sincronizados e até 15 canais conectados.** Acomoda mais marcas, clientes e projetos.
4. **Preparação em lote e reutilização de configurações entre perfis.** Reduz repetição em campanhas e rotinas semelhantes.
5. **Pendências e falhas de todos os perfis em uma tela.** Permite resolver o que está bloqueando a operação sem trocar de perfil.
6. **Comparação por perfil, período e formato, com exportação.** Ajuda a comparar estratégias de conteúdo em operações maiores.
7. **Relatório em CSV e PDF para clientes e patrocinadores.** Facilita compartilhar resultados e prestar contas.
8. **Calendário consolidado dos perfis com filtro por rede, canal e estado.** Ajuda a coordenar vários destinos na mesma agenda.
9. **Prioridade na fila quando a cota diária estiver disputada.** Ajuda a organizar os envios de maior volume dentro do teto do dia. O agendamento já confirmado na rede permanece válido.
10. **Histórico estendido e logs técnicos completos por publicação, com cópia do diagnóstico para suporte.** Facilita investigar falhas recorrentes. A duração da retenção será definida antes da cobrança. Os logs e diagnósticos omitem credenciais e URLs de retomada.

### Disponível em todos os planos

- Exportação dos próprios dados, desvinculação de contas e recuperação de acesso, inclusive no Gratuito.
- Preparação e publicação assistida para Instagram, Facebook e TikTok. O envio automático de cada rede só entra nos planos pagos após a homologação correspondente.

Um destino assistido é um cadastro usado para preparar e acompanhar o conteúdo. Um canal conectado tem autorização ativa. O piloto segue por convite e a cobrança depende da validação de cota, custo por conta, suporte e das condições de cancelamento e troca de plano.

## Convite e acompanhamento

Na demonstração, mostre que o criador escolhe onde e quando publicar, pode revogar acessos e pode exportar os próprios dados em qualquer plano. Quando o envio direto estiver validado no destino demonstrado, mostre o vídeo saindo do computador para a rede e use a frase **“Seu vídeo nunca passa pelo nosso servidor”**. No piloto, confira se a pessoa entende quais dados ficam sincronizados e quem recebe o arquivo.

Convide inicialmente cinco criadores que já publiquem em pelo menos duas redes. Mostre a preparação de um único vídeo, os horários por destino e o Histórico. Meça o tempo até preparar a publicação, quantos destinos foram concluídos, quantas vezes precisaram sair do fluxo e se voltaram na semana seguinte.

**Rascunho de convite**

> Oi, [nome]. Estou testando o SchizoSync, uma ferramenta para preparar um vídeo uma vez e acompanhar a publicação em cada canal. Você toparia experimentar com um vídeo seu em uma sessão curta? Quero entender o que poupa tempo e onde o fluxo ainda atrapalha. O piloto é gratuito e o horário e a confirmação de publicação ficam com você.
