using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;

internal static class PrivacyNotice
{
  internal const string Version = "2027-01-02.3";
  internal const string Claim = "schizosync_policy";
  internal const string PrivacyPath = "/schizosync/privacidade";
  internal const string TermsPath = "/schizosync/termos";

  internal static bool Required(IWebHostEnvironment environment) =>
    !environment.IsDevelopment() && !environment.IsEnvironment("Testing");

  internal static void Map(WebApplication app)
  {
    app.MapGet(PrivacyPath, () => Page("Política de privacidade do SchizoSync", """
      <p>O SchizoSync é um serviço BritoDev para preparar e acompanhar publicações em diferentes redes.
        Ele usa os Serviços de API do YouTube. Consulte também a
        <a href="https://policies.google.com/privacy">Política de Privacidade do Google</a>.</p>
      <h2>Consulta pública de canais</h2>
      <p>A consulta pelo @ funciona sem conta. Enviamos o identificador do canal ao YouTube para obter dados públicos.
        O SchizoSync não registra um histórico das suas consultas. Podemos reutilizar resultados públicos por alguns minutos
        e manter uma contagem diária de chamadas para respeitar a cota do serviço.</p>
      <h2>Lista de espera e convites</h2>
      <p>Se você optar pela lista de espera, guardamos o e-mail, a data de inscrição e o vínculo de indicação para
        ordenar inscrições e entrar em contato sobre o piloto. Para retirar a inscrição, use o e-mail de contato abaixo.
        No piloto, registramos o resgate do convite associado ao e-mail convidado.</p>
      <h2>Conta e canais</h2>
      <p>Ao entrar com Google, o SchizoSync usa o identificador da conta e, no ambiente hospedado,
        seu e-mail verificado para conferir o convite. Usamos cookies para manter a sessão e reconhecer por até 90 dias
        o navegador onde você aceitou o convite. Para entrar de novo, o Google ainda precisa confirmar a mesma conta.
        Quando você autoriza um canal, consultamos dados como nome, avatar, vídeos e métricas autorizadas.
        O servidor protege a credencial de atualização para manter a conexão. A senha do Google é informada ao Google.</p>
      <h2>Editor, sincronização e mídia</h2>
      <p>No modo integrado, guardamos perfis, configurações, textos, destinos, programação e registros de envio
        para sincronizar sua conta. O editor usa armazenamento do navegador para recuperar edições e referências de arquivos e lembrar quais novidades foram lidas.
        Se você usar a fila de envio pelo servidor, o arquivo, a capa e a legenda ficam em armazenamento temporário
        para entrega ao YouTube. Depois que o trabalho termina, a fila limpa os arquivos temporários.
        Quando um trabalho precisa de recuperação, os arquivos podem ficar guardados por até sete dias a partir da última atualização do trabalho.
        Agendamentos futuros mantêm a mídia enquanto aguardam execução. Backups operacionais podem incluir arquivos de trabalhos pendentes.</p>
      <h2>Extensão e diagnóstico</h2>
      <p>O vínculo da extensão permite consultar os canais autorizados. Com permissão adicional, permite consultar
        destinos e publicações relacionadas. Ao pedir uma relação, a extensão envia a rede e o identificador da publicação
        ao SchizoSync. Preferências e o vínculo ficam no navegador. O painel também registra eventos técnicos
        de diagnóstico para investigar falhas.</p>
      <h2>Controle dos seus dados</h2>
      <p>Você pode desconectar um canal no painel, revogar o vínculo da extensão e gerenciar a autorização em
        <a href="https://myaccount.google.com/permissions">Permissões da Conta Google</a>. Para solicitar a exclusão
        de dados guardados pelo SchizoSync ou tirar dúvidas, escreva para
        <a href="mailto:contato@britodev.com.br">contato@britodev.com.br</a>.
        Para excluir um vídeo publicado, use os controles do YouTube. Excluir os dados do SchizoSync preserva o vídeo na rede.</p>
      <p><a href="/schizosync/termos">Termos de uso do SchizoSync</a></p>
      """));

    app.MapGet(TermsPath, () => Page("Termos de uso do SchizoSync", """
      <p>O SchizoSync ajuda a organizar e acompanhar publicações. Ao usar os recursos do YouTube no SchizoSync,
        você também concorda em seguir os <a href="https://www.youtube.com/t/terms">Termos de Serviço do YouTube</a>
        e as <a href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/">Diretrizes da Comunidade do YouTube</a>.</p>
      <p>Antes de confirmar um envio, confira o canal, a mídia, a visibilidade, o horário e a classificação infantil.
        Use apenas material que você tem autorização para publicar.</p>
      <p><a href="/schizosync/privacidade">Política de privacidade do SchizoSync</a></p>
      """));
  }

  internal static IResult Consent(HttpContext context, IAntiforgery antiforgery, bool extension, string invitation = "")
  {
    var token = antiforgery.GetAndStoreTokens(context);
    var encode = HtmlEncoder.Default;
    return Page("Entrar no SchizoSync", $$"""
      <p>Leia os <a href="{{TermsPath}}" target="_blank" rel="noopener">termos de uso</a> e a
        <a href="{{PrivacyPath}}" target="_blank" rel="noopener">política de privacidade</a> antes de continuar.</p>
      <form method="post" action="/login">
        <input type="hidden" name="{{encode.Encode(token.FormFieldName)}}" value="{{encode.Encode(token.RequestToken!)}}">
        <input type="hidden" name="invitation" value="{{encode.Encode(invitation)}}">
        <input type="hidden" name="retorno" value="{{(extension ? "extensao" : "")}}">
        <label><input type="checkbox" name="accept" value="yes" required> Li e aceito os termos de uso e a política de privacidade.</label>
        <p><button type="submit">Continuar com Google</button></p>
      </form>
      {{(invitation.Length == 0 ? "<p><a href=\"/login?novo=1\">Usar outro convite</a></p>" : "")}}
      """);
  }

  internal static AuthenticationProperties Login(string? target, bool accepted, string? pairing = null, bool localPublishing = false)
  {
    var properties = new AuthenticationProperties
    {
      RedirectUri = target switch
      {
        "extensao" => "/extensao/vincular",
        "publicacao-local" when localPublishing => pairing == null
          ? "/local-publish/authorize"
          : Microsoft.AspNetCore.WebUtilities.QueryHelpers.AddQueryString("/local-publish/authorize", "pair", pairing),
        _ => "/pt-br/social-manager/#youtube"
      }
    };
    if (accepted) properties.Items[Claim] = Version;
    return properties;
  }

  private static IResult Page(string title, string body) => Results.Content($$"""
      <!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>{{title}}</title>
      <style>
        :root{color-scheme:dark;background:#10131e;color:#f1f4ff;font:16px/1.6 system-ui}
        main{max-width:42rem;margin:4rem auto;padding:0 1rem}
        h1,h2{line-height:1.2}a{color:#d5ff43}button{font:inherit;padding:.55rem .8rem;cursor:pointer}
      </style></head><body><main><h1>{{title}}</h1><p>Versão {{Version}}</p>{{body}}</main></body></html>
      """, "text/html; charset=utf-8");
}
