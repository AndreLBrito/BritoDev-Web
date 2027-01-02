using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using System.Text;
using System.Text.RegularExpressions;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.WebUtilities;
using Npgsql;

public static class LocalPublishing
{
  private const string Root = "/local-publish";
  private sealed record Approval(string? Pair, string Channel);
  private sealed record TransferGrant(Guid? Transfer, string? Video, string? Attachment);
  private static readonly Regex Key = new(@"\A[A-Za-z0-9_-]{43}\z");

  public static async Task Initialize(NpgsqlDataSource db)
  {
    await using var cmd = db.CreateCommand("""
        CREATE TABLE IF NOT EXISTS local_publish_clients(
            token_id text PRIMARY KEY,
            pending_until timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
            owner_id text,
            channel_id text,
            FOREIGN KEY (owner_id, channel_id) REFERENCES youtube_channels ON DELETE CASCADE
        );
        CREATE UNIQUE INDEX IF NOT EXISTS local_publish_client_channel
            ON local_publish_clients(owner_id, channel_id);
        """);
    await cmd.ExecuteNonQueryAsync();
  }

  public static void Map(WebApplication app)
  {
    var routes = app.MapGroup(Root).AddEndpointFilter(async (context, next) =>
    {
      var c = context.HttpContext;
      var ip = c.Connection.RemoteIpAddress;
      if (ip is { IsIPv4MappedToIPv6: true }) ip = ip.MapToIPv4();
      if (ip == null || !IPAddress.IsLoopback(ip) ||
          !c.Request.Host.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase))
        return Results.NotFound();
      return await next(context);
    });

    routes.MapGet("/authorize", Page);
    routes.MapPost("/authorize", Authorize).RequireAuthorization();
    routes.MapDelete("/authorize/{channel}", Revoke).RequireAuthorization();
    routes.MapPost("/pair", Pair);

    var authenticated = routes.MapGroup("").AddEndpointFilter(Authenticate);
    authenticated.MapGet("/connection", (HttpContext context) => Results.Ok(new
    {
      id = context.User.FindFirstValue("local-publish-channel"),
      title = context.User.FindFirstValue("local-publish-title")
    }));
    var publish = authenticated.MapGroup("/channels/{id}/publish/{post:guid}");
    publish.MapPost("/receipt", PublicationWorkspace.Register);
    publish.MapPost("/direct-grant", DirectGrant);
    publish.MapGet("/report", LocalVideoReport.Read);
    publish.MapMethods("/{actionName}", ["POST", "PUT"], Publishing.Send);
    publish.MapPost("/status", (string id, Guid post, HttpContext context, NpgsqlDataSource db,
        GoogleClient google, Channels channels, PublishingAccess access,
        Microsoft.AspNetCore.DataProtection.IDataProtectionProvider protection, DiagnosticLog log, CancellationToken ct) =>
      PublishingRecovery.Check(id, post, new(null), context.User, db, google, channels, access, protection, log, ct));
  }

  private static async Task<IResult> DirectGrant(string id, Guid post, TransferGrant grant, HttpContext context,
      NpgsqlDataSource db, IDataProtectionProvider protection, PublishingAccess access, CallBudget budget, CancellationToken ct)
  {
    // A browser never needs the credential issued by this paired loopback endpoint.
    if (context.Request.Headers.ContainsKey("Origin") || context.Request.Headers.ContainsKey("Sec-Fetch-Site"))
      return Results.StatusCode(StatusCodes.Status403Forbidden);

    var owner = WorkspaceApi.Owner(context.User);
    var requestedTransfer = grant.Transfer.HasValue && grant.Video == null && grant.Attachment == null;
    var requestedAttachment = !grant.Transfer.HasValue && grant.Video != null &&
      Regex.IsMatch(grant.Video, @"\A[A-Za-z0-9_-]{11}\z") && grant.Attachment is "cover" or "caption";
    if (!requestedTransfer && !requestedAttachment) return Results.BadRequest();

    using var lookup = db.CreateCommand(requestedTransfer
      ? "SELECT destination FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND transfer=$4 AND video_id IS NULL AND workspace_receipt IS NOT NULL"
      : "SELECT video_id FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id=$4");
    lookup.Parameters.AddWithValue(owner);
    lookup.Parameters.AddWithValue(id);
    lookup.Parameters.AddWithValue(post);
    lookup.Parameters.AddWithValue(requestedTransfer ? (object)grant.Transfer!.Value : grant.Video!);
    if (await lookup.ExecuteScalarAsync(ct) is not string value) return Results.NotFound();

    string? uri = null;
    if (requestedTransfer)
    {
      string url;
      try { url = protection.CreateProtector("upload.v1", owner, id, post.ToString()).Unprotect(value); }
      catch (CryptographicException) { return Results.Conflict(new { code = "transfer_unavailable" }); }
      if (!Uri.TryCreate(url, UriKind.Absolute, out var endpoint) ||
          endpoint.Scheme != Uri.UriSchemeHttps || endpoint.Host != "www.googleapis.com" ||
          !endpoint.IsDefaultPort || endpoint.UserInfo.Length != 0 || endpoint.Fragment.Length != 0 ||
          !endpoint.AbsolutePath.StartsWith("/upload/", StringComparison.Ordinal))
        return Results.Conflict(new { code = "transfer_unavailable" });
      uri = endpoint.AbsoluteUri;
    }

    var accessToken = await access.Token(owner, id, grant.Attachment == "caption", ct);
    if (accessToken == null) return Results.Unauthorized();
    if (requestedAttachment &&
        !await budget.Reserve("data", grant.Attachment == "caption" ? CallBudget.CaptionUnits : CallBudget.CoverUnits, ct))
      return CallBudget.Exhausted();
    return Results.Ok(new { uri, accessToken });
  }

  private static string? BearerId(HttpRequest request)
  {
    var value = request.Headers.Authorization.ToString();
    if (value.Length != 50 || !value.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ||
        !Key.IsMatch(value[7..])) return null;
    return WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(value[7..])));
  }

  private static async Task<IResult> Pair(HttpContext context, NpgsqlDataSource db, CancellationToken ct)
  {
    if (BearerId(context.Request) is not { } token) return Results.Unauthorized();
    await using var cmd = db.CreateCommand("""
        WITH expired AS (DELETE FROM local_publish_clients WHERE owner_id IS NULL AND pending_until <= now())
        INSERT INTO local_publish_clients(token_id) VALUES($1) ON CONFLICT DO NOTHING
        """);
    cmd.Parameters.AddWithValue(token);
    await cmd.ExecuteNonQueryAsync(ct);
    return Results.Ok(new { url = Root + "/authorize?pair=" + token });
  }

  private static async ValueTask<object?> Authenticate(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
  {
    var c = context.HttpContext;
    if (BearerId(c.Request) is not { } token) return Results.Unauthorized();
    var db = c.RequestServices.GetRequiredService<NpgsqlDataSource>();
    await using var cmd = db.CreateCommand("""
        SELECT a.owner_id,a.channel_id,b.title FROM local_publish_clients a
        JOIN youtube_channels b USING (owner_id,channel_id)
        WHERE a.token_id=$1
        """);
    cmd.Parameters.AddWithValue(token);
    await using (var row = await cmd.ExecuteReaderAsync(c.RequestAborted))
    {
      if (!await row.ReadAsync(c.RequestAborted)) return Results.Unauthorized();
      var channel = row.GetString(1);
      if (c.Request.RouteValues["id"] is string requested && requested != channel) return Results.NotFound();
      c.User = new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, row.GetString(0)),
        new Claim("local-publish-channel", channel),
        new Claim("local-publish-title", row.GetString(2))
      ], "LocalPublish"));
    }
    return await next(context);
  }

  private static async Task<IResult> Page(string? pair, HttpContext context, Channels store, CancellationToken ct)
  {
    if (pair != null && !Key.IsMatch(pair)) return Results.BadRequest();
    if (context.User.Identity?.IsAuthenticated != true)
      return Results.Redirect(pair == null ? "/login?retorno=publicacao-local" : "/login?retorno=publicacao-local&pair=" + pair);
    var entries = await store.List(WorkspaceApi.Owner(context.User), ct);
    var options = string.Join("", entries.Select(c =>
      "<option value=\"" + HtmlEncoder.Default.Encode(c.Id) + "\">" + HtmlEncoder.Default.Encode(c.Title) + "</option>"));
    var nonce = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(18));
    context.Response.Headers.ContentSecurityPolicy =
      $"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";
    return Results.Content($$$"""
      <!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Publicação local · SchizoSync</title>
      <style>body{color-scheme:dark;background:#10131e;color:#f1f5ff;font:16px system-ui}main{max-width:34rem;margin:4rem auto;padding:0 1rem}p{line-height:1.5}select,button{font:inherit;padding:.55rem;margin:.35rem .35rem .35rem 0}a{color:#d5ff43}</style>
      <main><h1>Publicação local</h1>
      <p>Autorize o comando local a enviar vídeos e legendas ao canal escolhido sem precisar deixar o painel aberto. Só vincule se você iniciou a autorização no próprio computador.</p>
      <label>Canal do YouTube <select id="channel"><option value="">Selecione um canal</option>{{{options}}}</select></label>
      <p><button id="approve" type="button">Autorizar neste computador</button>
      <button id="revoke" type="button">Revogar autorização local</button></p>
      <p id="result" role="status"></p>
      <a href="/pt-br/social-manager/#youtube">Voltar ao SchizoSync</a>
      <script nonce="{{{nonce}}}">
      const pair=new URLSearchParams(location.search).get('pair');
      const channel=document.querySelector('#channel');
      const approve=document.querySelector('#approve');
      const revoke=document.querySelector('#revoke');
      const result=document.querySelector('#result');
      approve.disabled=!pair;
      approve.addEventListener('click', async () => {
        if(!channel.value) {result.textContent='Selecione o canal.';return;}
        approve.disabled=true;
        let approved=false;
        try {
          const response=await fetch('/local-publish/authorize',{method:'POST',headers:{'X-SchizoSync':'1','Content-Type':'application/json'},body:JSON.stringify({pair,channel:channel.value})});
          approved=response.ok;
          if(response.status===428) {
            const grant=document.createElement('a');
            grant.href='/api/channels/'+encodeURIComponent(channel.value)+'/publish/authorize?captions=true';
            grant.target='_blank';
            grant.rel='noopener';
            grant.textContent='Autorizar envio e legendas no Google';
            result.replaceChildren(grant,' e depois clique em Autorizar neste computador.');
          } else result.textContent=response.ok?'Computador autorizado. Você pode fechar esta aba.':'Não foi possível vincular. Gere um novo link se este tiver expirado.';
        } catch {result.textContent='Não foi possível conectar ao SchizoSync.';}
        finally {approve.disabled=approved;}
      });
      revoke.addEventListener('click', async () => {
        if(!channel.value) {result.textContent='Selecione o canal.';return;}
        try {
          const response=await fetch('/local-publish/authorize/'+encodeURIComponent(channel.value),{method:'DELETE',headers:{'X-SchizoSync':'1'}});
          result.textContent=response.ok?'Autorização local revogada.':'Não foi possível revogar a autorização.';
        } catch {result.textContent='Não foi possível conectar ao SchizoSync.';}
      });
      </script></main></html>
      """, "text/html; charset=utf-8");
  }

  private static async Task<IResult> Authorize(Approval approval, HttpContext context, NpgsqlDataSource db,
      Channels channels, PublishingAccess access, CancellationToken ct)
  {
    if (approval.Pair is not { } pair || !Key.IsMatch(pair)) return Results.BadRequest();
    var owner = WorkspaceApi.Owner(context.User);
    if (!(await channels.List(owner, ct)).Any(c => c.Id == approval.Channel)) return Results.NotFound();
    await using (var pending = db.CreateCommand("SELECT 1 FROM local_publish_clients WHERE token_id=$1 AND owner_id IS NULL AND pending_until>now()"))
    {
      pending.Parameters.AddWithValue(pair);
      if (await pending.ExecuteScalarAsync(ct) == null) return Results.Conflict();
    }
    if (await access.Token(owner, approval.Channel, true, ct) == null) return Results.StatusCode(428);

    await using var conn = await db.OpenConnectionAsync(ct);
    await using var tx = await conn.BeginTransactionAsync(ct);
    NpgsqlCommand Command(string sql)
    {
      var cmd = new NpgsqlCommand(sql, conn, tx);
      cmd.Parameters.AddWithValue(owner);
      cmd.Parameters.AddWithValue(approval.Channel);
      return cmd;
    }
    await using (var channel = Command("SELECT 1 FROM youtube_channels WHERE owner_id=$1 AND channel_id=$2 FOR UPDATE"))
      if (await channel.ExecuteScalarAsync(ct) == null) return Results.NotFound();
    await using (var remove = Command("DELETE FROM local_publish_clients WHERE owner_id=$1 AND channel_id=$2"))
      await remove.ExecuteNonQueryAsync(ct);
    await using (var write = Command("""
        UPDATE local_publish_clients SET owner_id=$1,channel_id=$2
        WHERE token_id=$3 AND owner_id IS NULL AND pending_until>now() RETURNING 1
        """))
    {
      write.Parameters.AddWithValue(pair);
      if (await write.ExecuteScalarAsync(ct) == null) return Results.Conflict();
    }
    await tx.CommitAsync(ct);
    return Results.NoContent();
  }

  private static async Task<IResult> Revoke(string channel, HttpContext context, NpgsqlDataSource db, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand("DELETE FROM local_publish_clients WHERE owner_id=$1 AND channel_id=$2");
    cmd.Parameters.AddWithValue(WorkspaceApi.Owner(context.User));
    cmd.Parameters.AddWithValue(channel);
    await cmd.ExecuteNonQueryAsync(ct);
    return Results.NoContent();
  }
}
