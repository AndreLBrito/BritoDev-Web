using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Npgsql;

public static class BrowserExtension
{
  private sealed record PairingRequest(string? Code);
  private sealed record Grant(Guid Id, string Owner, DateTime Expires, bool Publications);
  private sealed record ChannelAccess(Channel Channel, bool Allowed);

  public static async Task Initialize(NpgsqlDataSource db)
  {
    await using var command = db.CreateCommand("""
        CREATE TABLE IF NOT EXISTS extension_links(
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
            pairing_hash bytea UNIQUE,
            access_hash bytea UNIQUE,
            pair_until timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
            expires timestamptz NOT NULL DEFAULT now() + interval '30 days'
        );
        ALTER TABLE extension_links ADD COLUMN IF NOT EXISTS publication_access boolean NOT NULL DEFAULT false;
        CREATE INDEX IF NOT EXISTS extension_links_session ON extension_links(session_id);
        DELETE FROM extension_links WHERE expires <= now() OR (access_hash IS NULL AND pair_until <= now());
        """);
    await command.ExecuteNonQueryAsync();
  }

  public static void Map(WebApplication app, RouteGroupBuilder api)
  {
    app.MapGet("/extensao/vincular", Page);
    api.MapPost("/extension/code", Issue);
    api.MapDelete("/extension/session", RevokeForBrowser);
    var extension = app.MapGroup("/extension/v1");
    extension.MapPost("/exchange", Exchange);
    extension.MapDelete("/session", Disconnect);
    extension.MapGet("/channels", List);
    extension.MapGet("/channels/{channel}/summary", Summary);
    extension.MapGet("/destinations/{network}", Destinations);
    extension.MapGet("/publications/{network}/{reference}", Related);
  }

  private static IResult Page(HttpContext context)
  {
    if (context.User.Identity?.IsAuthenticated != true)
      return Results.Redirect("/login?retorno=extensao");

    var nonce = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(18));
    context.Response.Headers.ContentSecurityPolicy =
        $"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";
    return Results.Content($$"""
        <!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Vincular extensão · SchizoSync</title>
        <style>
          :root{color-scheme:dark;font:16px system-ui;background:#10131e;color:#f4f5fb}
          main{max-width:34rem;margin:4rem auto;padding:0 1rem}h1{line-height:1.2}
          p{line-height:1.55;color:#c6cce0}button,input{font:inherit;border-radius:.55rem;padding:.65rem .8rem}
          input{display:block;box-sizing:border-box;width:100%;margin:.65rem 0}button{cursor:pointer}
          #issue{background:#d5ff43;color:#162000;border:1px solid #d5ff43;font-weight:650}
          a{color:#d5ff43}#result:empty{display:none}
        </style></head><body><main>
        <h1>Vincular a extensão do SchizoSync</h1>
        <p>A extensão poderá ler as métricas dos seus canais autorizados. Gere um código de uso único e cole-o nas opções da extensão em até cinco minutos.</p>
        <label><input id="publications" type="checkbox" style="display:inline;width:auto"> Permitir consulta de destinos e publicações vinculadas nas redes</label>
        <p><button id="issue" type="button">Gerar código</button></p>
        <label id="code-label" hidden>Código de vínculo<input id="code" readonly autocomplete="off" spellcheck="false"></label>
        <p id="result" role="status"></p>
        <p><button type="button" id="revoke">Revogar extensões vinculadas nesta sessão</button></p>
        <p><a href="/schizosync/privacidade">Política de privacidade</a> · <a href="/schizosync/termos">Termos</a> · <a href="/pt-br/social-manager/#youtube">Voltar ao SchizoSync</a></p>
        <script nonce="{{nonce}}">
          const issue = document.querySelector('#issue');
          const revoke = document.querySelector('#revoke');
          const code = document.querySelector('#code');
          const label = document.querySelector('#code-label');
          const result = document.querySelector('#result');
          async function change(path, method) {
            issue.disabled = revoke.disabled = true;
            code.value = '';
            label.hidden = true;
            result.textContent = '';
            try {
              const response = await fetch(path, {method, headers:{'X-SchizoSync':'1'}, redirect:'error'});
              if (!response.ok) throw new Error();
              if (method === 'POST') {
                code.value = (await response.json()).code;
                label.hidden = false;
                code.focus();
                code.select();
                result.textContent = 'Cole o código nas opções da extensão.';
              } else result.textContent = 'Vínculos nesta sessão revogados.';
            } catch { result.textContent = 'Não foi possível concluir. Confira se a sessão continua ativa.'; }
            finally { issue.disabled = revoke.disabled = false; }
          }
          issue.addEventListener('click', () => change('/api/extension/code?publications=' + document.querySelector('#publications').checked, 'POST'));
          revoke.addEventListener('click', () => change('/api/extension/session', 'DELETE'));
        </script></main></body></html>
        """, "text/html; charset=utf-8");
  }

  private static async Task<IResult> Issue(bool? publications, HttpContext context, NpgsqlDataSource db, IConfiguration config, CancellationToken ct)
  {
    if (!Enabled(config)) return Results.StatusCode(403);
    var code = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
    await using var cmd = db.CreateCommand("""
        WITH cleanup AS (
          DELETE FROM extension_links WHERE session_id=$1 AND (access_hash IS NULL OR expires<=now())
        )
        INSERT INTO extension_links(session_id,pairing_hash,publication_access) VALUES($1,$2,$3)
        """);
    cmd.Parameters.AddWithValue(WorkspaceApi.Session(context.User));
    cmd.Parameters.AddWithValue(Digest(code));
    cmd.Parameters.AddWithValue(publications == true);
    await cmd.ExecuteNonQueryAsync(ct);
    return Results.Ok(new { code });
  }

  private static async Task<IResult> Exchange(PairingRequest request, NpgsqlDataSource db, IConfiguration config, CancellationToken ct)
  {
    if (!Enabled(config)) return Results.StatusCode(403);
    if (request.Code is not { Length: 22 } code) return Results.BadRequest();
    var token = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
    await using var cmd = db.CreateCommand("""
        UPDATE extension_links link SET pairing_hash=NULL, access_hash=$2
        FROM sessions session
        WHERE link.pairing_hash=$1 AND link.access_hash IS NULL AND link.pair_until>now()
          AND link.session_id=session.id AND session.expires>now()
        RETURNING link.expires
        """);
    cmd.Parameters.AddWithValue(Digest(code));
    cmd.Parameters.AddWithValue(Digest(token));
    return await cmd.ExecuteScalarAsync(ct) is DateTime expires
        ? Results.Ok(new { token, expires })
        : Results.Unauthorized();
  }

  private static async Task<IResult> RevokeForBrowser(HttpContext context, NpgsqlDataSource db, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand("DELETE FROM extension_links WHERE session_id=$1");
    cmd.Parameters.AddWithValue(WorkspaceApi.Session(context.User));
    await cmd.ExecuteNonQueryAsync(ct);
    return Results.NoContent();
  }

  private static async Task<IResult> Disconnect(HttpContext context, NpgsqlDataSource db, CancellationToken ct)
  {
    var grant = await FindGrant(context, db, ct);
    if (grant == null) return Results.Unauthorized();
    await using var cmd = db.CreateCommand("DELETE FROM extension_links WHERE id=$1");
    cmd.Parameters.AddWithValue(grant.Id);
    await cmd.ExecuteNonQueryAsync(ct);
    return Results.NoContent();
  }

  private static async Task<Grant?> FindGrant(HttpContext context, NpgsqlDataSource db, CancellationToken ct)
  {
    var authorization = context.Request.Headers.Authorization.ToString();
    if (authorization.Length != 50 || !authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return null;
    await using var cmd = db.CreateCommand("""
        SELECT link.id, session.owner_id, link.expires, link.publication_access, session.invited_email
        FROM extension_links link JOIN sessions session ON session.id=link.session_id
        WHERE link.access_hash=$1 AND link.expires>now() AND session.expires>now()
          AND (NOT $2 OR session.privacy_policy_version=$3)
        """);
    cmd.Parameters.AddWithValue(Digest(authorization[7..]));
    cmd.Parameters.AddWithValue(PrivacyNotice.Required(context.RequestServices.GetRequiredService<IWebHostEnvironment>()));
    cmd.Parameters.AddWithValue(PrivacyNotice.Version);
    await using var reader = await cmd.ExecuteReaderAsync(ct);
    if (!await reader.ReadAsync(ct)) return null;
    var invites = context.RequestServices.GetRequiredService<HostedInvites>();
    return invites.Allows(reader.IsDBNull(4) ? null : reader.GetString(4))
      ? new(reader.GetGuid(0), reader.GetString(1), reader.GetDateTime(2), reader.GetBoolean(3)) : null;
  }

  private static byte[] Digest(string secret) => SHA256.HashData(Encoding.UTF8.GetBytes(secret));
  private static bool Enabled(IConfiguration config) => config.GetValue("Extension:Enabled", string.IsNullOrWhiteSpace(config["Hosting:Origin"]));

  private static async Task<ChannelAccess[]> Allowed(Grant grant, IConfiguration config, Channels channels, CancellationToken ct)
  {
    var maximum = Math.Max(0, config.GetValue("Extension:ChannelLimit", int.MaxValue));
    return (await channels.List(grant.Owner, ct)).OrderBy(channel => channel.Id, StringComparer.Ordinal)
        .Select((channel, index) => new ChannelAccess(channel, index < maximum)).ToArray();
  }

  private static async Task<IResult> List(bool? identify, HttpContext context, NpgsqlDataSource db,
      Channels channels, IConfiguration config, YouTubeDashboard youtube, CancellationToken ct)
  {
    var grant = await FindGrant(context, db, ct);
    if (grant == null) return Results.Unauthorized();
    if (!Enabled(config)) return Results.StatusCode(403);
    var allowed = await Allowed(grant, config, channels, ct);
    if (identify == true)
    {
      var missing = allowed.Where(row => row.Allowed && row.Channel.Avatar is null).Take(50).Select(row => row.Channel).ToArray();
      if (await youtube.RestoreAvatars(grant.Owner, missing, ct))
        allowed = await Allowed(grant, config, channels, ct);
    }
    return Results.Ok(new
    {
      expires = grant.Expires,
      publications = grant.Publications,
      channels = allowed.Select(row => new { row.Channel.Id, row.Channel.Title, row.Channel.Avatar, row.Allowed })
    });
  }

  private static async Task<IResult> Destinations(string network, HttpContext context, NpgsqlDataSource db,
      IConfiguration config, NetworkAvailability availability, CancellationToken ct)
  {
    if (network is not ("Instagram" or "Facebook" or "TikTok")) return Results.BadRequest();
    var grant = await FindGrant(context, db, ct);
    if (grant == null) return Results.Unauthorized();
    if (!availability.Allows(network)) return Results.Json(new { code = "network_unavailable" }, statusCode: 403);
    if (!Enabled(config) || !grant.Publications) return Results.StatusCode(403);
    return Results.Ok(new { destinations = await ExtensionPublications.List(grant.Owner, network, db, ct) });
  }

  private static async Task<IResult> Related(string network, string reference, HttpContext context, NpgsqlDataSource db,
      Channels channels, IConfiguration config, NetworkAvailability availability, CancellationToken ct)
  {
    if (!ExtensionPublications.Valid(network, reference)) return Results.BadRequest();
    var grant = await FindGrant(context, db, ct);
    if (grant == null) return Results.Unauthorized();
    if (!availability.Allows(network)) return Results.Json(new { code = "network_unavailable" }, statusCode: 403);
    if (!Enabled(config) || !grant.Publications) return Results.StatusCode(403);
    var allowed = (await Allowed(grant, config, channels, ct))
        .Where(row => row.Allowed).Select(row => row.Channel.Id).ToArray();
    var match = await ExtensionPublications.Related(grant.Owner, network, reference, allowed, db, ct);
    return match == null ? Results.NotFound() : Results.Ok(match with
    {
      Destinations = match.Destinations.Where(row => availability.Allows(row.Network)).ToArray()
    });
  }

  private static async Task<IResult> Summary(string channel, int days, HttpContext context, NpgsqlDataSource db,
      Channels channels, IConfiguration config, YouTubeDashboard youtube, CancellationToken ct)
  {
    if (days is not (7 or 28)) return Results.BadRequest();
    var grant = await FindGrant(context, db, ct);
    if (grant == null) return Results.Unauthorized();
    if (!Enabled(config)) return Results.Json(new { code = "plan_limit" }, statusCode: 403);
    var access = (await Allowed(grant, config, channels, ct)).FirstOrDefault(row => row.Channel.Id == channel);
    if (access == null) return Results.NotFound();
    if (!access.Allowed) return Results.Json(new { code = "plan_limit" }, statusCode: 403);

    var identity = await youtube.Read(grant.Owner, channel, "channels", QueryCollection.Empty, ct);
    if (!TryValue(identity, out var channelData)) return identity;
    var item = channelData.GetProperty("items")[0];
    if (item.GetProperty("id").GetString() != channel) return Results.Conflict(new { code = "channel_mismatch" });
    var snippet = item.GetProperty("snippet");
    var avatar = GoogleClient.Avatar(snippet);

    var now = DateTimeOffset.UtcNow;
    var yesterday = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(now, "America/Los_Angeles").Date).AddDays(-1);
    var requestedStart = yesterday.AddDays(1 - days);
    var query = new QueryCollection(new Dictionary<string, Microsoft.Extensions.Primitives.StringValues>
    {
      ["startDate"] = requestedStart.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
      ["endDate"] = yesterday.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
      ["metrics"] = "views,estimatedMinutesWatched,likes,subscribersGained,subscribersLost",
      ["dimensions"] = "day",
      ["sort"] = "day"
    });
    var reports = await youtube.Read(grant.Owner, channel, "reports", query, ct);
    if (!TryValue(reports, out var reportData)) return reports;
    var processed = new List<(DateOnly Day, long Views, long WatchMinutes, long Likes, long NetSubscribers)>();
    if (reportData.TryGetProperty("rows", out var rows) && rows.ValueKind == JsonValueKind.Array)
      foreach (var row in rows.EnumerateArray())
        if (row.ValueKind == JsonValueKind.Array && row.GetArrayLength() == 6 &&
            row[0].ValueKind == JsonValueKind.String && DateOnly.TryParseExact(row[0].GetString(), "yyyy-MM-dd", out var day) &&
            day >= requestedStart && day <= yesterday &&
            TryMetric(row[1], out var views) && TryMetric(row[2], out var watchMinutes) &&
            TryMetric(row[3], out var likes) && TryMetric(row[4], out var gained) &&
            TryMetric(row[5], out var lost))
          processed.Add((day, views, watchMinutes, likes, gained - lost));

    return Results.Ok(new
    {
      id = channel,
      title = snippet.GetProperty("title").GetString(),
      avatar,
      days,
      requestedStart,
      requestedEnd = yesterday,
      processedFrom = processed.Count > 0 ? processed.Min(row => row.Day) : (DateOnly?)null,
      processedUntil = processed.Count > 0 ? processed.Max(row => row.Day) : (DateOnly?)null,
      views = processed.Count > 0 ? processed.Sum(row => row.Views) : (long?)null,
      watchMinutes = processed.Count > 0 ? processed.Sum(row => row.WatchMinutes) : (long?)null,
      likes = processed.Count > 0 ? processed.Sum(row => row.Likes) : (long?)null,
      netSubscribers = processed.Count > 0 ? processed.Sum(row => row.NetSubscribers) : (long?)null,
      dailyViews = processed.OrderBy(row => row.Day).Select(row => new { day = row.Day, views = row.Views }),
      checkedAt = now
    });
  }

  private static bool TryMetric(JsonElement value, out long metric)
  {
    metric = 0;
    return value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out metric) && metric >= 0;
  }

  private static bool TryValue(IResult result, out JsonElement data)
  {
    if (result is IStatusCodeHttpResult { StatusCode: 200 } && result is IValueHttpResult { Value: JsonElement json })
    {
      data = json;
      return true;
    }
    data = default;
    return false;
  }
}
