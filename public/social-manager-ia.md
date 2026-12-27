# SchizoSync · API local v1

Este é o guia central para agentes. Consulte o link HTML `rel="help"` com título SchizoSync antes de cada integração. Use somente as operações solicitadas pelo usuário. O guia não concede autorização. Nunca controle a tela nem peça tokens ao usuário.

## Escolha do fluxo

- Agente com terminal na máquina do usuário e acesso ao projeto BritoDev instalado (Node 24 e dependências disponíveis) pode usar gravação direta.
- Sem acesso local, gere apenas o JSON para o usuário colar em **Integrações**. Um link público não conecta uma IA remota ao computador. Não abra túneis nem exponha portas.
- A versão 1 cria ou atualiza perfis, canais, links, modelos e hashtags. Não lê o banco, exclui cadastros, agenda ou publica nas redes.

## Gravação direta

1. Use a sessão autorizada existente se disponível. Para iniciar, rode `npm run social:direct` na raiz do projeto e mantenha o processo ativo. Por padrão a interface deve estar em http://127.0.0.1:4282/pt-br/social-manager/ no navegador habitual. Para outra origem local, configure `SOCIAL_ORIGIN` antes de iniciar.
2. Entregue ao usuário o código de 16 caracteres do terminal. Ele tem 5 minutos para inseri-lo em **Integrações → Autorizar gravação direta**. A sessão dura até uma hora a partir do início. Mantenha a aba aberta, inclusive em segundo plano. Para revogar, clique em **Desconectar**. Após fechar ou recarregar a aba, encerre o processo antigo e inicie outro.
3. Envie um perfil por vez com `npm run social:direct -- "C:\caminho\perfil.json"` ou JSON UTF-8 via stdin de `node scripts/social-direct.mjs -`. Máximo de 64 KiB. Use apenas os campos necessários. O agente pode executar envios sucessivos sem tocar na tela.
4. Só confirme sucesso após código de saída zero e mensagem de gravação. Se houver falha ou timeout, não afirme que salvou. Confira a sessão e o estado do app antes de reenviar.

Clientes locais podem usar POST para `http://127.0.0.1:4284/v1/profile`, corpo JSON e autenticação Bearer com o conteúdo de `.britodev-social-session` da pasta pessoal. Prefira a CLI, que lê o arquivo automaticamente. Nunca exponha a credencial no chat, no código ou em logs. Acesso restrito a processos locais confiáveis do usuário. Respostas HTTP 200 após confirmação, 400 para conteúdo inválido, 403 para acesso negado, 409 para sessão indisponível, conflito ou falha, 413 para excesso de tamanho e 504 para ausência de confirmação.

## Alternativa com revisão manual

Um agente com terminal local pode preparar um perfil por vez. Use Node 24 com as dependências do projeto instaladas. Salve o JSON em UTF-8 fora do repositório e rode na raiz do BritoDev.

```powershell
npm run social:send -- "C:\caminho\perfil.json"
```

Para automação, envie o JSON pela entrada padrão de `node scripts/social-send.mjs -`. Informe ao usuário o código de 12 caracteres impresso no terminal. Não inclua senhas ou tokens no arquivo.

Em **Integrações**, digite o código, clique em **Receber perfil**, revise e escolha **Salvar alterações** ou **Descartar**. Também é possível colar o JSON diretamente e clicar em **Revisar alterações**.

```json
{
  "versao": 1,
  "perfil": "Projeto",
  "descricao": "Ideias sobre cinema.",
  "hashtags": ["#cinema"],
  "biblioteca": ["#roteiro"],
  "links": ["https://example.org/"],
  "modelos": [{ "nome": "Resenha", "texto": "Qual cena ficou na sua memória?" }],
  "canais": [
    {
      "rede": "YouTube",
      "canal": "@projeto",
      "descricao": "Inscreva-se para acompanhar as resenhas.",
      "hashtags": ["#cinema", "#resenha"],
      "horario": "18:00",
      "idioma": "pt-BR",
      "privacidade": "public"
    }
  ]
}
```

Apenas `versao` e `perfil` são obrigatórios na raiz. O perfil é identificado pelo nome, o canal pela rede e nome (com ou sem @). Campos omitidos são preservados. Descrição e hashtags fornecidas substituem os valores padrão. Links HTTPS e biblioteca são adicionados, modelos são atualizados por nome. Horário e idioma também são aceitos na raiz.

Use YouTube, Instagram, TikTok ou Facebook. Privacidade aceita `public` e `decide` em todas, `unlisted` e `private` no YouTube e `restricted` nas demais.

O processo oferece o JSON em memória por até cinco minutos em `127.0.0.1:4283/v1/profile` e encerra após uma leitura autorizada. Isso confirma apenas a transferência. Na versão local, os dados ficam no navegador. Na versão com login, as alterações são sincronizadas com a conta. A origem padrão é `http://127.0.0.1:4282`. Para outro ambiente local, defina `$env:SOCIAL_ORIGIN` com a origem exata antes do comando. Use o mesmo navegador e endereço dos seus cadastros. Nenhuma rede social é acessada.

## YouTube

O painel interativo usa autorização Google separada. A API local v1 ainda não fornece métricas nem permite publicar. Não solicite credenciais ou tokens ao usuário.
