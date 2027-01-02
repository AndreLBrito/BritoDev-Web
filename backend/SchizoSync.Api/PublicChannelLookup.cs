using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Caching.Memory;

internal static class PublicChannelLookup
{
  internal const string PagePath = "/schizosync/canais";
  internal const string LookupPath = PagePath + "/consulta";
  internal const string RateLimit = "public-channel-lookup";
  internal static readonly HttpRequestOptionsKey<bool> ChargesPublicBudget = new("SchizoSync.PublicChannelLookup");

  private sealed record Query(string? Handle, bool Accepted);
  private sealed record Channel(string Title, string Url, long? Views, long? Subscribers, long? Videos, DateTimeOffset CheckedAt);
  private sealed record Lookup(Channel? Channel);

  internal static void Map(WebApplication app)
  {
    app.MapGet(PagePath, LookupPage);
    app.MapPost(LookupPath, ReadChannel).RequireRateLimiting(RateLimit);
  }

  private static async Task<IResult> ReadChannel(HttpContext context, IConfiguration config, GoogleClient google,
      IMemoryCache cache, CancellationToken ct)
  {
    if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit)
      limit.MaxRequestBodySize = 1024;
    if (!context.Request.HasJsonContentType() || context.Request.ContentLength > 1024)
      return Results.BadRequest();
    Query? query;
    try { query = await context.Request.ReadFromJsonAsync<Query>(ct); }
    catch (JsonException) { return Results.BadRequest(); }
    if (query is not { Accepted: true, Handle: { Length: <= 128 } raw })
      return Results.BadRequest();
    var handle = raw.Trim();
    if (handle.StartsWith('@')) handle = handle[1..];
    if (handle.Length == 0 || handle.EnumerateRunes().Count() > 30 ||
        !handle.EnumerateRunes().All(character => Rune.IsLetterOrDigit(character) ||
            Rune.GetUnicodeCategory(character) is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark ||
            character.Value is '.' or '-' or '_' or '·'))
      return Results.BadRequest();
    handle = handle.Normalize(NormalizationForm.FormC);
    if (config["Google:PublicApiKey"] is not { Length: > 0 } apiKey ||
        CallBudget.Limit(config, "public_channel") <= 0)
      return Results.Json(new { code = "lookup_disabled" }, statusCode: 503);

    var key = (typeof(PublicChannelLookup), handle.ToUpperInvariant());
    if (cache.TryGetValue<Lookup>(key, out var cached) && cached != null)
      return Result(cached);

    const string endpoint = "https://www.googleapis.com/youtube/v3/channels";
    var url = QueryHelpers.AddQueryString(endpoint, new Dictionary<string, string?>
    {
      ["part"] = "snippet,statistics",
      ["forHandle"] = "@" + handle,
      ["fields"] = "items(id,snippet(title),statistics(viewCount,subscriberCount,hiddenSubscriberCount,videoCount))"
    });
    using var request = new HttpRequestMessage(HttpMethod.Get, url);
    request.Headers.Add("X-Goog-Api-Key", apiKey);
    request.Options.Set(ChargesPublicBudget, true);

    try
    {
      using var response = await google.Send(request, ct);
      if (response.StatusCode is HttpStatusCode.TooManyRequests or HttpStatusCode.Forbidden)
        return Results.Json(new { code = "lookup_unavailable" }, statusCode: (int)response.StatusCode == 429 ? 429 : 503);
      if (!response.IsSuccessStatusCode) return Results.StatusCode(502);
      var body = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
      if (!body.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
        return Results.StatusCode(502);
      if (items.GetArrayLength() == 0)
        return Result(cache.Set(key, new Lookup(null), TimeSpan.FromMinutes(1)));
      var item = items[0];
      var id = item.GetProperty("id").GetString();
      var title = item.GetProperty("snippet").GetProperty("title").GetString();
      var stats = item.GetProperty("statistics");
      if (id is null || !Regex.IsMatch(id, @"\AUC[A-Za-z0-9_-]{22}\z") || string.IsNullOrWhiteSpace(title))
        return Results.StatusCode(502);
      var hidden = !stats.TryGetProperty("hiddenSubscriberCount", out var visibility) || visibility.ValueKind != JsonValueKind.False;
      var channel = new Channel(title, "https://www.youtube.com/channel/" + id, Count(stats, "viewCount"),
          hidden ? null : Count(stats, "subscriberCount"), Count(stats, "videoCount"), DateTimeOffset.UtcNow);
      return Result(cache.Set(key, new Lookup(channel), TimeSpan.FromHours(24)));
    }
    catch (Exception error) when (error is HttpRequestException or JsonException or InvalidOperationException or KeyNotFoundException ||
        error is OperationCanceledException && !ct.IsCancellationRequested)
    {
      return Results.StatusCode(502);
    }
  }

  private static long? Count(JsonElement stats, string field) =>
      stats.TryGetProperty(field, out var value) && value.ValueKind == JsonValueKind.String &&
      long.TryParse(value.GetString(), NumberStyles.None, CultureInfo.InvariantCulture, out var count)
        ? count : null;

  private static IResult Result(Lookup result) => result.Channel is { } channel
      ? Results.Ok(channel)
      : Results.NotFound(new { code = "channel_not_found" });

  private static IResult LookupPage(HttpContext context, IConfiguration config)
  {
    var available = !string.IsNullOrWhiteSpace(config["Google:PublicApiKey"]) && CallBudget.Limit(config, "public_channel") > 0;
    if (!available)
      return Page(context, "Consultar canal do YouTube", """
        <p>A consulta pública ainda não está disponível neste ambiente.</p>
        <p>Quando estiver ativa, você poderá consultar os totais públicos de um canal usando o @, sem entrar no painel.</p>
        """);
    return Page(context, "Consultar canal do YouTube", """
      <p>Digite o @ do canal para ver visualizações totais, vídeos públicos e inscritos quando essa informação estiver disponível.</p>
      <form id="channel-form">
        <label for="handle">Identificador do canal</label>
        <input id="handle" placeholder="@nomedocanal" maxlength="128" autocomplete="off" autocapitalize="off" required>
        <label for="comparison">Segundo canal (opcional)</label>
        <input id="comparison" placeholder="@outrocanal" maxlength="128" autocomplete="off" autocapitalize="off">
        <label class="consent"><input id="accept" type="checkbox" required>
          <span>Li e aceito a <a href="/schizosync/privacidade" target="_blank" rel="noopener">política de privacidade</a>.</span>
        </label>
        <button type="submit">Consultar</button>
      </form>
      <p class="muted">Sem login e sem histórico de consultas na sua conta.</p>
      <p id="status" role="status"></p>
      <section id="result" class="channel-results" aria-label="Dados públicos dos canais"></section>
      <template id="channel-card"><article>
        <h2></h2>
        <dl>
          <div><dt>Visualizações totais</dt><dd data-key="views"></dd></div>
          <div><dt>Inscritos</dt><dd data-key="subscribers"></dd></div>
          <div><dt>Vídeos públicos</dt><dd data-key="videos"></dd></div>
        </dl>
        <p class="muted"></p>
        <p><a target="_blank" rel="noopener noreferrer">Abrir no YouTube ↗</a></p>
      </article></template>
      """, """
      const form = document.querySelector('#channel-form');
      const status = document.querySelector('#status');
      const result = document.querySelector('#result');
      const button = form.querySelector('button');
      const count = new Intl.NumberFormat('pt-BR');
      const errors = {
        400: 'Confira o @ do canal.',
        404: 'Canal não encontrado.',
        429: 'Limite de consultas atingido. Tente mais tarde.',
        503: 'Consulta indisponível no momento.',
      };
      async function lookup(handle) {
        try {
          const response = await fetch('/schizosync/canais/consulta', {
            method: 'POST', credentials: 'omit', cache: 'no-store',
            headers: { 'Content-Type': 'application/json', 'X-SchizoSync': '1' },
            body: JSON.stringify({ handle, accepted: document.querySelector('#accept').checked }),
          });
          if (!response.ok) return { error: errors[response.status] || 'O YouTube não respondeu.' };
          return await response.json();
        } catch {
          return { error: 'Falha na consulta. Confira sua conexão.' };
        }
      }
      form.addEventListener('submit', async event => {
        event.preventDefault();
        result.replaceChildren();
        button.disabled = true;
        status.textContent = 'Consultando o YouTube…';
        const handles = ['#handle', '#comparison'].map(id => document.querySelector(id).value.trim()).filter(Boolean);
        try {
          for (const handle of handles) {
            const data = await lookup(handle);
            const card = document.querySelector('#channel-card').content.cloneNode(true);
            card.querySelector('h2').textContent = data.title || handle;
            if (data.error) {
              card.querySelector('dl').remove();
              card.querySelector('a').parentElement.remove();
              card.querySelector('.muted').textContent = data.error;
            } else {
              for (const cell of card.querySelectorAll('[data-key]')) {
                const value = data[cell.dataset.key];
                cell.textContent = value == null ? 'Indisponível' : count.format(value);
              }
              card.querySelector('a').href = data.url;
              card.querySelector('.muted').textContent = 'Fonte: YouTube Data API · ' +
                new Date(data.checkedAt).toLocaleString('pt-BR') + '. Inscritos podem ser arredondados pelo YouTube.';
            }
            result.append(card);
          }
        } finally {
          status.textContent = '';
          button.disabled = false;
        }
      });
      """);
  }

  internal static IResult Page(HttpContext context, string title, string body, string? script = null)
  {
    var nonce = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(18));
    context.Response.Headers.ContentSecurityPolicy =
      $"default-src 'none'; style-src 'nonce-{nonce}'; script-src 'nonce-{nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
    if (context.RequestServices.GetRequiredService<IWebHostEnvironment>() is { } environment && PrivacyNotice.Required(environment))
      context.Response.Headers["X-Robots-Tag"] = "noindex";
    return Results.Content($$"""
      <!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><title>{{title}} · SchizoSync</title>
      <style nonce="{{nonce}}">
        :root{color-scheme:dark;color:#eef0ee;background:#0e1210;font:16px/1.55 system-ui,sans-serif}
        body{margin:0} a{color:#d5ff43} header,main,footer{max-width:44rem;margin:auto;padding:0 1.25rem}
        header{display:flex;justify-content:space-between;padding-block:1.25rem;border-bottom:1px solid #37413a}
        main{padding-block:clamp(2rem,7vw,5rem) 2.5rem} h1,h2,p{margin:0 0 .8rem} h1{font-size:clamp(2.1rem,5vw,3.35rem);line-height:1.05}
        h2{margin-top:1.5rem} form{margin-block:1.75rem 1rem;max-width:30rem;display:grid;gap:.65rem}
        input:not([type=checkbox]){width:100%;box-sizing:border-box;background:#171d18;border:1px solid #526055;color:inherit;padding:.8rem;border-radius:.55rem;font:inherit}
        label{font-weight:600}.consent{display:flex;align-items:flex-start;font-weight:400;gap:.5rem}.consent input{margin-top:.4rem}
        button,.button{display:inline-block;width:fit-content;background:#d5ff43;color:#101807;border:0;padding:.65rem 1rem;border-radius:.55rem;font:inherit;font-weight:650;cursor:pointer;text-decoration:none}
        button:disabled{opacity:.65}.actions{display:flex;align-items:center;gap:1rem;flex-wrap:wrap;margin-bottom:2rem}
        .channel-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:1.25rem}
        dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr));gap:.75rem}
        dl div{background:#171d18;border:1px solid #37413a;border-radius:.65rem;padding:.85rem} dd{font-size:1.4rem;font-weight:700;margin:0}
        .muted,dt{color:#bac6bd;font-size:.9rem} footer{border-top:1px solid #37413a;padding-block:1.25rem}
        :focus-visible{outline:2px solid #d5ff43;outline-offset:4px}
      </style></head>
      <body><header><strong>SchizoSync</strong><a href="/schizosync/ferramentas">Ferramentas</a></header>
        <main><h1>{{title}}</h1>{{body}}</main>
        <footer><a href="{{PrivacyNotice.PrivacyPath}}">Privacidade</a> · <a href="{{PrivacyNotice.TermsPath}}">Termos</a></footer>
        {{(script is null ? "" : "<script nonce=\"" + nonce + "\">" + script + "</script>")}}
      </body></html>
      """, "text/html; charset=utf-8");
  }
}
