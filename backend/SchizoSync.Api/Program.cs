using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.HttpOverrides;
using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Caching.Memory;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.AspNetCore.WebUtilities;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var hosted = PrivacyNotice.Required(builder.Environment);
var networks = new NetworkAvailability(hosted, config["Hosting:EnabledNetworks"]);
builder.Services.AddSingleton(networks);
var youtubeRelease = new YouTubeReleasePolicy(hosted && !config.GetValue<bool>("Hosting:YouTubePublicApproved"));
builder.Services.AddSingleton(youtubeRelease);
var hostedOrigin = hosted ? ReadOrigin(config["Hosting:Origin"] ?? "", "Hosting:Origin") : null;
var allowedEmails = (config["Hosting:AllowedEmails"] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .ToHashSet(StringComparer.OrdinalIgnoreCase);
var invites = new HostedInvites(hosted, allowedEmails);
builder.Services.AddSingleton(invites);
var ready = !string.IsNullOrWhiteSpace(config["Google:ClientSecret"]) && !string.IsNullOrWhiteSpace(config["Google:ClientId"]);
var publishingEnabled = networks.Allows("YouTube") && (!hosted || config.GetValue<bool>("Hosting:EnablePublishing"));
if (hosted)
{
  if (!ready || allowedEmails.Count == 0 || allowedEmails.Any(email => !MailAddress.TryCreate(email, out var address) || address.Address != email) ||
      !Path.IsPathFullyQualified(config["DataProtection:KeyDirectory"] ?? "") ||
      !Path.IsPathFullyQualified(config["PublishingQueue:Path"] ?? ""))
    throw new InvalidOperationException("Configure OAuth próprio, Hosting:AllowedEmails e caminhos persistentes absolutos.");
  builder.Services.Configure<ForwardedHeadersOptions>(options =>
  {
    options.ForwardedHeaders = ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedFor;
    options.ForwardLimit = 1;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
    options.KnownProxies.Add(IPAddress.Loopback);
    options.KnownProxies.Add(IPAddress.IPv6Loopback);
  });
}
SessionProtection.Configure(builder);
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(config.GetConnectionString("Database")
    ?? throw new InvalidOperationException("Execute Start-Database.ps1.")));
builder.Services.AddSingleton<Channels>();
builder.Services.AddSingleton<YouTubeQueue>();
if (ready && publishingEnabled) builder.Services.AddHostedService<YouTubeQueueWorker>();
if (ready)
  builder.Services.AddHostedService<LocalPublicationRecovery>();
builder.Services.AddAntiforgery(options =>
{
  options.Cookie.Name = "__Host-SchizoSync-Consent";
  options.Cookie.Path = "/";
  options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
});
builder.Services.AddScoped<PublishingAccess>();
builder.Services.AddSingleton<DiagnosticLog>();
builder.Services.AddTransient<CallBudget>();
if (ready && builder.Configuration["Collection:Disabled"] != "true") builder.Services.AddHostedService<Collection>();
builder.Services.AddHttpClient<GoogleClient>().AddHttpMessageHandler<CallBudget>().ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddMemoryCache(); builder.Services.AddScoped<YouTubeDashboard>(); builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(options =>
{
  options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
  foreach (var policy in new[] { (Name: PublicChannelLookup.RateLimit, Limit: 12), (Name: "waitlist", Limit: 5), (Name: "invite", Limit: 25) })
    options.AddPolicy(policy.Name, context => System.Threading.RateLimiting.RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new()
        {
          Window = TimeSpan.FromMinutes(10), PermitLimit = policy.Limit, QueueLimit = 0
        }));
});
var auth = builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(o =>
    {
      o.Cookie.Name = "__Host-SchizoSync";
      o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
      o.Cookie.SameSite = SameSiteMode.Lax;
      o.SlidingExpiration = false;
      o.Events.OnSigningIn = c => WorkspaceApi.Register(c.Principal!, c.HttpContext, c.Properties.ExpiresUtc!.Value);
      o.Events.OnValidatePrincipal = async c =>
      {
        if (hosted && (!invites.Allows(c.Principal?.FindFirstValue(ClaimTypes.Email)) ||
            c.Principal?.FindFirstValue(PrivacyNotice.Claim) != PrivacyNotice.Version))
        {
          c.RejectPrincipal();
          await c.HttpContext.SignOutAsync();
          return;
        }
        await WorkspaceApi.Validate(c);
      };
      o.ExpireTimeSpan = WorkspaceApi.SessionLifetime;
      o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    });

if (ready)
  foreach (var scheme in new[] { "login", "youtube" })
  {
    var link = scheme == "youtube";
    auth.AddOAuth(scheme, o =>
    {
      o.ClientId = config["Google:ClientId"]!;
      o.ClientSecret = config["Google:ClientSecret"]!;
      o.AuthorizationEndpoint = "https://accounts.google.com/o/oauth2/v2/auth";
      o.TokenEndpoint = GoogleClient.TokenUrl;
      o.CallbackPath = "/oauth/" + scheme;
      o.UsePkce = true;
      if (link)
      {
        o.Scope.Add("https://www.googleapis.com/auth/youtube.readonly");
        o.Scope.Add("https://www.googleapis.com/auth/yt-analytics.readonly");
      }
      else
      {
        o.Scope.Add("openid");
        o.Scope.Add("profile");
        if (hosted) o.Scope.Add("email");
      }
      o.Events.OnRedirectToAuthorizationEndpoint = c =>
      {
        var url = QueryHelpers.AddQueryString(c.RedirectUri, "prompt", link ? "select_account consent" : "select_account");
        if (c.Properties.Items.ContainsKey("publish"))
        {
          var uri = new Uri(url);
          var fields = QueryHelpers.ParseQuery(uri.Query).ToDictionary(x => x.Key, x => (string?)x.Value.ToString());
          fields["access_type"] = "offline";
          fields["prompt"] = "consent";
          fields["scope"] = "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload" + (c.Properties.Items["captions"] == "1" ? " https://www.googleapis.com/auth/youtube.force-ssl" : "");
          c.Response.Redirect(QueryHelpers.AddQueryString(uri.GetLeftPart(UriPartial.Path), fields)); return Task.CompletedTask;
        }
        c.Response.Redirect(link ? QueryHelpers.AddQueryString(url, "access_type", "offline") : url);
        return Task.CompletedTask;
      };
      o.Events.OnCreatingTicket = async c =>
      {
        var services = c.HttpContext.RequestServices;
        var google = services.GetRequiredService<GoogleClient>();
        var ct = c.HttpContext.RequestAborted;
        if (!link)
        {
          var identity = await google.LoginIdentity(c.AccessToken!, ct);
          if (hosted && (!identity.Verified || !invites.Allows(identity.Email)))
            throw new InvalidOperationException("Conta fora da lista da homologação.");
          var subject = identity.Subject;
          if (hosted)
          {
            if (!c.Properties.Items.TryGetValue(PrivacyNotice.Claim, out var version) || version != PrivacyNotice.Version)
              throw new InvalidOperationException("Aceite da política pendente.");
            var pilotDb = services.GetRequiredService<NpgsqlDataSource>();
            var approved = c.Properties.Items.TryGetValue(PilotAccess.Invitation, out var invitation) && invitation != null
                ? await PilotAccess.Redeem(pilotDb, invitation, identity.Email!, subject, ct)
                : c.Properties.Items.TryGetValue(PilotAccess.ReturningOwner, out var ownerFromBrowser) &&
                  ownerFromBrowser == subject && await PilotAccess.IsReturning(pilotDb, subject, identity.Email!, ct);
            if (!approved) throw new InvalidOperationException("Convite inválido, vencido ou já utilizado.");
            PilotAccess.TrustBrowser(c.HttpContext, subject);
            c.Identity!.AddClaim(new Claim(ClaimTypes.Email, identity.Email!));
            c.Identity.AddClaim(new Claim(PrivacyNotice.Claim, version));
          }
          c.Identity!.AddClaim(new Claim(ClaimTypes.NameIdentifier, subject));
          c.Properties.IsPersistent = true;
          return;
        }
        var login = await c.HttpContext.AuthenticateAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        var owner = login.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(owner) || owner != c.Properties.Items["owner"])
          throw new InvalidOperationException("Autorização incompleta.");
        var result = await google.Mine(c.AccessToken!, ct);
        if (c.Properties.Items.TryGetValue("publish", out var expected))
        {
          if (result.Channel.Id != expected || c.Properties.Items["session"] != WorkspaceApi.Session(login.Principal!).ToString()) throw new InvalidOperationException("Canal inválido");
          if (string.IsNullOrWhiteSpace(c.RefreshToken)) throw new InvalidOperationException("Autorização incompleta.");
          var captions = c.Properties.Items["captions"] == "1";
          var granted = c.TokenResponse.Response?.RootElement;
          if (granted is { } json && json.TryGetProperty("scope", out var value))
          {
            var scopes = (value.GetString() ?? "").Split(' ');
            if (!scopes.Contains("https://www.googleapis.com/auth/youtube.upload") || (captions && !scopes.Contains("https://www.googleapis.com/auth/youtube.force-ssl"))) throw new InvalidOperationException("Escopo insuficiente.");
          }
          await services.GetRequiredService<PublishingAccess>().Save(owner, expected, c.RefreshToken, captions, c.AccessToken!, ct);
          return;
        }
        if (string.IsNullOrWhiteSpace(c.RefreshToken)) throw new InvalidOperationException();
        if (c.Properties.Items.TryGetValue("channel", out var reconnect) && reconnect != result.Channel.Id)
          throw new InvalidOperationException("channel_mismatch");
        await services.GetRequiredService<Channels>().Save(owner, result.Channel, c.RefreshToken, ct); services.GetRequiredService<IMemoryCache>().Remove((owner, result.Channel.Id));
      };
      if (link) o.Events.OnTicketReceived = c =>
      {
        c.HandleResponse();
        if (c.Properties!.Items.ContainsKey("publish")) c.Response.Redirect("/authorized");
        else c.Response.Redirect("/pt-br/social-manager/#youtube");
        return Task.CompletedTask;
      };
      o.Events.OnRemoteFailure = c =>
      {
        c.HandleResponse();
        var publishing = c.Properties?.Items.ContainsKey("publish") == true;
        var category = c.Failure?.Message.StartsWith("Correlation failed", StringComparison.OrdinalIgnoreCase) == true
          ? "correlation_failed" : "authorization_failed";
        c.HttpContext.RequestServices.GetRequiredService<DiagnosticLog>().Write(
            "api", publishing ? "youtube.publish.permission" : "oauth." + scheme, category, trace: c.HttpContext.TraceIdentifier);
        c.Response.Redirect(link
            ? c.Failure?.Message.Contains("channel_mismatch", StringComparison.Ordinal) == true
                ? "/authorization-error?reason=channel"
                : "/authorization-error"
            : "/?error=oauth");
        return Task.CompletedTask;
      };
    });
  }
var app = builder.Build();
if (hosted)
{
  app.UseForwardedHeaders();
  app.UseHsts();
}
var developmentOrigin = app.Environment.IsDevelopment() && config["DevelopmentAccess:Origin"] is { Length: > 0 } value
  ? ReadOrigin(value, "DevelopmentAccess:Origin")
  : null;
bool Integrated(HttpRequest request) => (hostedOrigin ?? developmentOrigin) is { } origin
  ? request.Host.Host.Equals(origin.IdnHost, StringComparison.OrdinalIgnoreCase) &&
    (request.Host.Port ?? 443) == origin.Port
  : request.Host.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase);
await app.Services.GetRequiredService<Channels>().Initialize(app.Lifetime.ApplicationStopping);
await WorkspaceApi.Initialize(app.Services.GetRequiredService<NpgsqlDataSource>());
await YouTubeQueue.Initialize(app.Services.GetRequiredService<NpgsqlDataSource>());
await BrowserExtension.Initialize(app.Services.GetRequiredService<NpgsqlDataSource>());
var database = app.Services.GetRequiredService<NpgsqlDataSource>();
await PilotAccess.Initialize(database);
if (args.Length == 2 && args[0] == "issue-invite")
{
  var email = PilotAccess.Email(args[1]);
  if (email == null || !invites.Allows(email)) throw new InvalidOperationException("Use um e-mail válido da lista de convidados.");
  Console.WriteLine(await PilotAccess.Issue(database, email, app.Lifetime.ApplicationStopping));
  return;
}
var localPublishing = !hosted && developmentOrigin == null && config.GetValue<bool>("LocalPublishing:Enabled");
if (localPublishing) await LocalPublishing.Initialize(app.Services.GetRequiredService<NpgsqlDataSource>());
var diagnostics = app.Services.GetRequiredService<DiagnosticLog>();
diagnostics.Write("api", "startup", "ready");
app.Use(async (c, next) =>
{
  var operation = (c.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText;
  await next();
  if (c.Response.StatusCode >= 400 &&
      (c.Request.Path.StartsWithSegments("/api") || c.Request.Path.StartsWithSegments("/extension")))
    diagnostics.Write("api", operation ?? "unmapped_api", "http", c.Response.StatusCode, c.TraceIdentifier);
});
app.UseExceptionHandler(error => error.Run(c =>
{
  var failure = c.Features.Get<Microsoft.AspNetCore.Diagnostics.IExceptionHandlerFeature>()?.Error;
  diagnostics.Write("api", "exception", failure?.GetType().Name ?? "unexpected", 500, c.TraceIdentifier);
  return Results.Problem(statusCode: 500).ExecuteAsync(c);
}));
app.Use(async (c, next) =>
{
  c.Response.Headers.CacheControl = "no-store";
  c.Response.Headers["Referrer-Policy"] = "no-referrer";
  c.Response.Headers["X-Frame-Options"] = "DENY";
  var consentForm = HttpMethods.IsPost(c.Request.Method) && c.Request.HasFormContentType &&
      ((hosted && c.Request.Path == "/login") || c.Request.Path == "/schizosync/lista-de-espera");
  if (!c.Request.IsHttps || (!HttpMethods.IsGet(c.Request.Method) && !consentForm && c.Request.Headers["X-SchizoSync"] != "1"))
  {
    c.Response.StatusCode = 403; return;
  }
  if (!Integrated(c.Request))
  {
    var path = c.Request.Path;
    if (path.StartsWithSegments("/api"))
    {
      c.Response.StatusCode = 401; return;
    }
    if (path.StartsWithSegments("/oauth") || path.StartsWithSegments("/login") ||
        path.StartsWithSegments("/connect") || path.StartsWithSegments("/authorized") ||
        path.StartsWithSegments("/extension") || path.StartsWithSegments("/extensao"))
    {
      c.Response.StatusCode = 404; return;
    }
  }
  await next();
});
var web = Path.GetFullPath(config["Hosting:WebRoot"] ?? "../../dist/britodev-web/browser", app.Environment.ContentRootPath);
if (hosted && !Directory.Exists(web)) throw new InvalidOperationException("Build do frontend ausente.");
if (hosted) app.Use(async (context, next) =>
{
  if (!context.Request.IsHttps || !Integrated(context.Request))
  {
    context.Response.StatusCode = 403;
    return;
  }
  await next();
});
app.UseRouting();
app.UseAuthentication();
if (hosted) app.Use(async (context, next) =>
{
  if (context.User.Identity?.IsAuthenticated != true && context.GetEndpoint() == null && !PublicTools.AllowsStatic(context.Request))
  {
    var path = context.Request.Path;
    if (path.StartsWithSegments("/pt-br/social-manager") || path.StartsWithSegments("/en/social-manager") ||
        path.StartsWithSegments("/es/social-manager"))
      context.Response.Redirect("/login");
    else context.Response.StatusCode = StatusCodes.Status404NotFound;
    return;
  }
  await next();
});
if (Directory.Exists(web))
{
  var files = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(web);
  app.UseWhen(c => !hosted || c.User.Identity?.IsAuthenticated == true || PublicTools.AllowsStatic(c.Request), branch =>
  {
    branch.UseWhen(c => c.Request.Path != "/", pages => pages.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files }));
    var contentTypes = new FileExtensionContentTypeProvider();
    contentTypes.Mappings[".yaml"] = "application/yaml";
    branch.UseStaticFiles(new StaticFileOptions { FileProvider = files, ContentTypeProvider = contentTypes });
  });
}
app.UseRateLimiter();
app.UseAuthorization();
PublicChannelLookup.Map(app);
PilotAccess.Map(app);
PublicTools.Map(app, hosted, publishingEnabled, youtubeRelease.PrivateOnly);
app.MapGet("/schizosync/runtime", (HttpRequest request) => Results.Ok(new { integrated = Integrated(request), networks = networks.Enabled, assistedNetworks = new[] { "YouTube", "Instagram", "Facebook", "TikTok" }, automaticYouTube = publishingEnabled, youtubePrivateOnly = youtubeRelease.PrivateOnly }));
app.MapGet("/health", async (NpgsqlDataSource db, CancellationToken ct) =>
{
  await using var cmd = db.CreateCommand("SELECT 1");
  await cmd.ExecuteScalarAsync(ct);
  return Results.Ok(new { status = "ok", googleConfigured = ready });
});
if (!hosted) app.MapGet("/", (HttpContext c) => Results.Content(
    "<meta charset=utf-8><title>SchizoSync API</title><h1>SchizoSync · API local</h1>" +
    (c.Request.Query.ContainsKey("error") ? "<p>Não foi possível concluir a autorização.</p>" : "") +
    (!ready ? "Configure Google:ClientSecret no User Secrets." : c.User.Identity?.IsAuthenticated == true ?
    "<a href='/pt-br/social-manager/#youtube'>Painel</a> · <a href='/connect'>Conectar canal do YouTube</a> · <a href='/api/channels'>Canais</a>" :
    "<a href='/login'>Entrar com Google</a>"), "text/html"));
app.MapGet("/authorization-error", (string? reason) => Results.Content(
    "<meta charset=utf-8><p>" + (reason == "channel"
        ? "O canal escolhido é diferente do canal que você tentou reconectar. Escolha a identidade correta no Google."
        : "Autorização não concluída. Confira a conta, o canal e as permissões.") +
    "</p><a href='/pt-br/social-manager/#youtube'>Voltar ao painel</a><script>if(window.opener){window.opener.postMessage('schizo-denied',location.origin);window.close()}</script>",
    "text/html"));
app.MapGet("/authorized", () => Results.Content("<meta charset=utf-8>Autorizado. Pode fechar esta janela.<script>window.opener?.postMessage('schizo-authorized',location.origin);window.close()</script>", "text/html")).RequireAuthorization();
PrivacyNotice.Map(app);
app.MapGet("/login", (string? retorno, string? pair, string? novo, HttpContext context, IAntiforgery antiforgery) =>
{
  if (!ready) return Results.StatusCode(503);
  if (!hosted) return Results.Challenge(PrivacyNotice.Login(retorno, false, pair, localPublishing), ["login"]);
  return novo == "1" || PilotAccess.TrustedOwner(context) == null
      ? PilotAccess.InvitationPage(context, antiforgery, retorno)
      : PrivacyNotice.Consent(context, antiforgery, retorno == "extensao");
});
if (hosted) app.MapPost("/login", async (HttpContext context, IAntiforgery antiforgery, NpgsqlDataSource database) =>
{
  if (!context.Request.HasFormContentType || context.Request.ContentLength > 4096 || !await antiforgery.IsRequestValidAsync(context))
    return Results.BadRequest();
  var form = await context.Request.ReadFormAsync(context.RequestAborted);
  var invitation = form["invitation"].ToString().Trim();
  var returningOwner = invitation.Length == 0 ? PilotAccess.TrustedOwner(context) : null;
  if (returningOwner == null && !await PilotAccess.Available(database, invitation, context.RequestAborted))
    return PilotAccess.InvitationPage(context, antiforgery, form["retorno"], rejected: true);
  if (form["accept"] != "yes")
    return PrivacyNotice.Consent(context, antiforgery, form["retorno"] == "extensao", invitation);
  var challenge = PrivacyNotice.Login(form["retorno"], true);
  if (returningOwner == null) challenge.Items[PilotAccess.Invitation] = invitation;
  else challenge.Items[PilotAccess.ReturningOwner] = returningOwner;
  return Results.Challenge(challenge, ["login"]);
}).RequireRateLimiting("invite");
app.MapGet("/connect", async (string? channel, ClaimsPrincipal user, Channels channels, CancellationToken ct) =>
{
  if (!ready) return Results.StatusCode(503);
  var owner = Owner(user);
  var properties = new AuthenticationProperties { RedirectUri = "/", Items = { ["owner"] = owner } };
  if (channel != null)
  {
    if (!(await channels.List(owner, ct)).Any(row => row.Id == channel)) return Results.NotFound();
    properties.Items["channel"] = channel;
  }
  return Results.Challenge(properties, ["youtube"]);
}).RequireAuthorization();
var api = app.MapGroup("/api").RequireAuthorization();
WorkspaceApi.Map(api);
BrowserExtension.Map(app, api);
DiagnosticLog.Map(api);
if (!hosted && developmentOrigin == null)
  LocalMedia.Map(api, config["LocalMedia:Root"]);
Collection.Map(api);
Publishing.Map(api, publishingEnabled);
YouTubeQueue.Map(api, publishingEnabled);
if (localPublishing) LocalPublishing.Map(app);
api.MapGet("/channels", (ClaimsPrincipal user, Channels store, CancellationToken ct) => store.List(Owner(user), ct));
api.MapGet("/channels/{id}/youtube/{resource}", (string id, string resource, ClaimsPrincipal user, HttpRequest request, YouTubeDashboard dashboard, CancellationToken ct) => dashboard.Read(Owner(user), id, resource, request.Query, ct));
api.MapDelete("/channels/{id}", async (string id, ClaimsPrincipal user, Channels store, IMemoryCache cache, CancellationToken ct) => { cache.Remove((Owner(user), id)); cache.Remove(("publish", Owner(user), id)); return await store.Remove(Owner(user), id, ct) ? Results.NoContent() : Results.NotFound(); });
api.MapGet("/channels/{id}/statistics", async (string id, ClaimsPrincipal user, Channels store, GoogleClient google, CancellationToken ct) =>
{
  if (!ready) return Results.StatusCode(503);
  try
  {
    var refresh = await store.Read(Owner(user), id, ct);
    if (refresh == null) return Results.NotFound();
    var token = await google.Renew(refresh, ct);
    if (token == null) return Results.Conflict(new { code = "reconnect" });
    var result = await google.Mine(token, ct);
    return result.Channel.Id == id ? Results.Ok(result.Statistics) : Results.Conflict(new { code = "channel_mismatch" });
  }
  catch (CryptographicException) { return Results.Conflict(new { code = "grant_unreadable" }); }
  catch (HttpRequestException) { return Results.StatusCode(502); }
});
app.Run();
static Uri ReadOrigin(string value, string option)
{
  if (!Uri.TryCreate(value, UriKind.Absolute, out var origin) || origin.Scheme != "https" ||
      origin.HostNameType != UriHostNameType.Dns || origin.UserInfo.Length != 0 ||
      origin.AbsolutePath != "/" || origin.Query.Length != 0 || origin.Fragment.Length != 0)
    throw new InvalidOperationException(option + " deve ser uma origem HTTPS sem caminho.");
  return origin;
}
static string Owner(ClaimsPrincipal user) => user.FindFirstValue(ClaimTypes.NameIdentifier) ?? throw new UnauthorizedAccessException();
public partial class Program;
