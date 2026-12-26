# Social Manager · IA local

Um agente com terminal local pode preparar um perfil por vez. Use Node 24 com as dependências do projeto instaladas. Salve o JSON em UTF-8 fora do repositório e rode na raiz do BritoDev.

```powershell
npm run social:send -- "C:\caminho\perfil.json"
```

Para automação, envie o JSON pela entrada padrão de `node scripts/social-send.mjs -`. Informe ao usuário o código de 12 caracteres impresso no terminal. Não inclua senhas ou tokens no arquivo.

Em **IA local**, digite o código, clique em **Receber perfil**, revise e escolha **Salvar alterações** ou **Descartar**. Também é possível colar o JSON diretamente e clicar em **Revisar alterações**.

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

O processo oferece o JSON em memória por até cinco minutos em `127.0.0.1:4283/v1/profile` e encerra após uma leitura autorizada. Isso confirma apenas a transferência. O navegador mantém os dados no IndexedDB da origem escolhida. A origem padrão é `http://127.0.0.1:4282`. Para outro ambiente local, defina `$env:SOCIAL_ORIGIN` com a origem exata antes do comando. Use o mesmo navegador e endereço dos seus cadastros. Nenhuma rede social é acessada.
