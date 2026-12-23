# Arquitetura

## Objetivo

Apresentar a BritoDev e o trabalho de André Brito em uma experiência estática, rápida e acessível, direcionada tanto a negócios quanto a parceiros de tecnologia.

## Decisões

- **Angular 22 estável e componentes standalone:** reduz configuração e segue o padrão atual do framework.
- **Organização por funcionalidade:** páginas ficam em `features`, enquanto a estrutura persistente do site fica em `layout`.
- **Seções da Home como componentes:** cada trecho da narrativa possui responsabilidade, conteúdo e estilo próprios em `features/home/sections`.
- **Roteamento com carregamento sob demanda:** a Home e a página de rota inexistente são carregadas por `loadComponent`.
- **Sem camada compartilhada prematura:** `shared` só será criado quando existir código com uso real em mais de uma funcionalidade.
- **SCSS em duas camadas:** `_tokens.scss` concentra a identidade visual; `_base.scss` expõe tokens como propriedades CSS e contém regras globais essenciais. Estilos específicos permanecem junto aos componentes.
- **Ícones vetoriais seletivos:** `@lucide/angular` fornece componentes standalone e permite incluir apenas os ícones efetivamente usados.
- **Aplicação estática:** não há backend, estado global, biblioteca de interface, autenticação ou persistência nesta etapa.
- **Acessibilidade:** a estrutura usa elementos semânticos, rótulos de navegação, link para pular ao conteúdo, foco visível, menu mobile com estado exposto e redução de movimento conforme preferência do sistema.
- **SEO técnico estático:** `index.html` concentra canonical, metadados sociais e dados estruturados; `robots.txt` e `sitemap.xml` são publicados como assets. A Home restaura a diretiva de indexação e a página de rota inexistente aplica `noindex`.

## Fluxo de composição

`App` compõe `SiteLayout`, que mantém cabeçalho, área principal com `router-outlet` e rodapé. O roteador insere a funcionalidade ativa na área principal. A Home atua apenas como composição das seções de apresentação, serviços, processo, projetos, trajetória e contato.

## Evolução esperada

Novas páginas devem ser adicionadas em `features`. Componentes só devem migrar para `shared` quando forem reutilizados e tiverem uma responsabilidade clara. Serviços e interfaces devem surgir apenas quando houver comportamento ou contrato concreto que os justifique.

## Teleprompter e reconhecimento local

A rota do teleprompter carrega sob demanda. O modo Karaokê usa o [modelo Vosk](https://alphacephei.com/vosk/models) do idioma da página (português, inglês ou espanhol) e o worker de [Vosk Browser](https://github.com/ccoreilly/vosk-browser). As licenças e os créditos ficam em `public/voice`.

- `npm start` e `npm run build` executam `scripts/prepare-voice.mjs`. Na primeira execução, a preparação baixa os três arquivos ZIP oficiais, confere o SHA-256 e gera arquivos estáticos em `.angular/voice/assets`. Requer `tar` e, fora do Windows, `unzip`. O pacote do Vosk está fixado porque o script extrai o worker empacotado. Ao atualizar, valide o formato do pacote e o protocolo de mensagens.
- O navegador só carrega o motor e o modelo após confirmação. O worker usa um banco separado por idioma e recompõe as partes de até 8 MiB e reutiliza o modelo extraído no IndexedDB da origem. O modo automático independe do microfone.
- Em HTTPS ou localhost, um AudioWorklet envia amostras ao worker local. O reconhecimento usa o vocabulário do roteiro. Resultados parciais podem chegar em grupos e conter erros. Pausar ou ocultar a página libera o microfone.
- Execute `node --test scripts/teleprompter.test.mjs scripts/voice-tracker.test.mjs` com Node 24 para verificar a segmentação e o alinhamento. No navegador, valide permissão recusada, retomada, troca de trecho, cache e remoção do modelo.

### Gravação de voz

A gravação é opcional e independente da leitura. O gravador e o Karaokê compartilham a captura do navegador por meio de faixas clonadas. A última faixa liberada encerra a captura. O gravador continua ativo em segundo plano até a pessoa escolher Parar ou sair da página.

As gravações ficam na memória da aba, sem armazenamento no servidor. Antes de recarregar ou trocar de página, baixe os arquivos que deseja guardar. O formato original depende do MediaRecorder do navegador. A exportação opcional em WAV decodifica o áudio para PCM de 16 bits a 48 kHz no dispositivo e exige memória adicional proporcional à duração. Converter para WAV não recupera detalhes perdidos na compressão.
