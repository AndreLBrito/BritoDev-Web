# Plano de implantação do SchizoSync

A hospedagem escolhida é a KingHost. O primeiro objetivo é validar o painel integrado em homologação privada. A proposta é servir Angular e API .NET pela mesma origem HTTPS, com um PostgreSQL dedicado. Isso acompanha o fluxo atual de sessão por cookie e mantém o site institucional BritoDev no fluxo previsto pelo Worker do repositório. [Planejamento do SchizoSync](PLANEJAMENTO-SCHIZOSYNC.md) · [Configuração de arquivos estáticos no Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/binding/)

## 1. Preparar o aplicativo

- Substituir as verificações de `https://localhost:7282` no Angular por configuração do ambiente. Revisar separadamente as pontes de importação e automação que apontam para portas locais.
- Criar uma configuração explícita de produção para a API, que hoje aceita apenas `Development` e `Testing`. Definir a origem e o host públicos e validar HTTPS e cookies atrás do proxy escolhido.
- Aplicar alterações de esquema como etapa de implantação. Configurar credenciais por ambiente, persistir as chaves do ASP.NET Data Protection e manter um único coletor no piloto. [Persistência do ASP.NET Data Protection](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/configuration/overview)

## 2. Subir homologação privada

- Empacotar o Angular e a API juntos em uma imagem. Docker Compose é a proposta para reproduzir o ambiente caso o plano escolhido na KingHost seja uma VPS compatível. Dimensionar com base nos testes locais e conferir renovação, armazenamento persistente, backups e monitoramento. Comparar o custo de operar o PostgreSQL na VPS com o de um serviço gerenciado antes de contratar.
- Usar um subdomínio de teste, um banco próprio com dados de teste e credenciais OAuth separadas das locais. Configurar os retornos de login e autorização do YouTube para o endereço HTTPS de homologação. [Autorização na API do YouTube](https://developers.google.com/youtube/data/guides/authentication)
- Validar login, isolamento entre contas, reconexão de canais, sincronização, coleta, rascunhos, agendamento e um envio de teste privado. Fazer um reinício e verificar a continuidade das sessões e a restauração de um backup.

## 3. Liberar um piloto

- Automatizar build, testes e publicação da imagem. Definir alertas para indisponibilidade, falhas de backup e consumo da cota do YouTube. Ensaiar o retorno à versão anterior junto com a estratégia de alterações de esquema.
- Conferir consentimento OAuth, cotas, requisitos de verificação aplicáveis e política de privacidade antes de convidar usuários. [Cotas e auditorias da API do YouTube](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)

## 4. Abrir produção em etapas

- Aprovar a política de retenção e exclusão de dados e revisar as permissões do ambiente de produção.
- Configurar domínio, credenciais e banco próprios. Validar migração, recuperação e rollback com o mesmo processo de entrega usado no piloto.
- Se houver cobrança no lançamento, validar checkout, cancelamento e limites dos planos antes de habilitar assinaturas. Expandir o acesso após conferir falhas, custo por conta ativa e capacidade de suporte no piloto.

O desenvolvimento local segue pelo [`desenvolvimento.sh`](../desenvolvimento.sh) com PostgreSQL local. No roteiro acima, Docker serve para empacotar e reproduzir o ambiente de homologação e implantação.
