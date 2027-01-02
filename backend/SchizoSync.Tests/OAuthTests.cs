using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Options;
using Npgsql;
using Microsoft.Extensions.Configuration;
using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Authentication.OAuth;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Builder;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

public class OAuthTests
{
  private sealed class LoopbackForTest : IStartupFilter
  {
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
      app.Use((context, nextMiddleware) =>
      {
        context.Connection.RemoteIpAddress = IPAddress.Loopback;
        return nextMiddleware();
      });
      next(app);
    };
  }

  private sealed class MediaFixture : IDisposable
  {
    private readonly DirectoryInfo directory = Directory.CreateTempSubdirectory("schizosync-media-");
    public string Root { get; }
    public string Outside { get; }
    public MediaFixture()
    {
      Root = directory.CreateSubdirectory("media").FullName;
      Outside = Path.Combine(directory.FullName, "outside.mp4");
      File.WriteAllText(Outside, "outside");
      File.WriteAllBytes(Path.Combine(Root, "test.mp4"), [1, 2, 3, 4]);
      File.CreateSymbolicLink(Path.Combine(Root, "link.mp4"), Outside);
    }
    public void Dispose() => directory.Delete(recursive: true);
  }

  private sealed class FakeGoogle : HttpMessageHandler
  {
    public string Owner = Guid.NewGuid().ToString();
    public string Email = "outside@example.test";
    public bool Verified = true;
    public string Channel = "UCfirst";
    public bool Revoked;
    public bool PromoteProbe;
    public bool DirectUploadFinished;
    public bool DirectPrivateReceipt;
    public bool RejectNextReport;
    public int Renewals;
    public int PublicLookups;
    public int VideoReads;
    public DateTimeOffset? ReceiptSchedule;
    public bool ReceiptPublic;
    public bool MockQueueSchedule;
    public int QueuedTransfers;
    public long QueuedBytes;
    public const string ReceiptVideo = "LocalVid123";
    public const string PrivateReceiptVideo = "PrivateVid1";
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
      if (request.RequestUri!.AbsolutePath == "/token")
      {
        var form = await request.Content!.ReadAsStringAsync(cancellationToken);
        if (form.Contains("grant_type=refresh_token"))
        {
          Renewals++;
          Assert.Contains("refresh_token=test-refresh", form);
          if (Revoked) return new(HttpStatusCode.BadRequest) { Content = JsonContent.Create(new { error = "invalid_grant" }) };
        }
        else Assert.Contains("code_verifier=", form);
        return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { access_token = "test-access", refresh_token = "test-refresh", token_type = "Bearer", expires_in = 3600 }) };
      }
      if (request.RequestUri.AbsolutePath.StartsWith("/upload/"))
      {
        if (request.Method == HttpMethod.Put)
        {
          var range = request.Content!.Headers.ContentRange!.ToString();
          if (range == "bytes 0-8388607/8388609")
          {
            QueuedBytes += (await request.Content!.ReadAsByteArrayAsync(cancellationToken)).Length;
            var partialQueued = new HttpResponseMessage(HttpStatusCode.PermanentRedirect);
            partialQueued.Headers.TryAddWithoutValidation("Range", "bytes=0-8388607");
            return partialQueued;
          }
          if (range == "bytes 8388608-8388608/8388609")
          {
            QueuedBytes += (await request.Content!.ReadAsByteArrayAsync(cancellationToken)).Length;
            Interlocked.Increment(ref QueuedTransfers);
            return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { id = ReceiptVideo,
              snippet = new { channelId = Channel }, status = new { privacyStatus = "private" } }) };
          }
          if (range is "bytes 0-1/3" or "bytes */3")
          {
            if (range == "bytes */3" && DirectUploadFinished)
              return new(HttpStatusCode.OK) { Content = JsonContent.Create(new {
                id = DirectPrivateReceipt ? PrivateReceiptVideo : ReceiptVideo,
                snippet = new { channelId = Channel, title = "Agendamento" },
                status = new { privacyStatus = "private", uploadStatus = "uploaded", publishAt = DirectPrivateReceipt ? null : ReceiptSchedule }
              }) };
            if (range == "bytes */3" && PromoteProbe)
              return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { id = "video2", snippet = new { channelId = Channel, title = "Recovered" }, status = new { privacyStatus = "private", uploadStatus = "uploaded" } }) };
            var partial = new HttpResponseMessage(HttpStatusCode.PermanentRedirect);
            partial.Headers.TryAddWithoutValidation("Range", "bytes=0-1");
            return partial;
          }
          Assert.Equal("bytes 2-2/3", range);
          return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { id = ReceiptSchedule == null ? "video1" : ReceiptVideo, snippet = new { channelId = Channel }, status = new { privacyStatus = "private" } }) };
        }
        if (request.RequestUri.AbsolutePath.EndsWith("videos"))
        {
          var response = new HttpResponseMessage(HttpStatusCode.OK);
          response.Headers.Location = new Uri("https://www.googleapis.com/upload/mock");
          return response;
        }
        if (request.RequestUri.AbsolutePath.EndsWith("captions")) Assert.Contains(ReceiptSchedule == null ? "video1" : ReceiptVideo, await request.Content!.ReadAsStringAsync(cancellationToken));
        return new(HttpStatusCode.OK);
      }
      if (request.Headers.TryGetValues("X-Goog-Api-Key", out var apiKey))
      {
        Assert.Equal("fixture-public-key", Assert.Single(apiKey));
        Assert.Null(request.Headers.Authorization);
        Assert.Equal("www.googleapis.com", request.RequestUri.Host);
        Assert.Equal("/youtube/v3/channels", request.RequestUri.AbsolutePath);
        var handle = QueryHelpers.ParseQuery(request.RequestUri.Query)["forHandle"].ToString();
        Interlocked.Increment(ref PublicLookups);
        if (handle == "@inexistente") return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { items = Array.Empty<object>() }) };
        Assert.Contains(handle, new[] { "@criador", "@oculto" });
        return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { items = new[] { new
        {
          id = "UC" + new string('q', 22), snippet = new { title = "Canal de exemplo" },
          statistics = new { viewCount = "1234", videoCount = "7", subscriberCount = "0", hiddenSubscriberCount = handle == "@oculto" }
        } } }) };
      }
      Assert.Equal("test-access", request.Headers.Authorization?.Parameter);
      var reportQuery = QueryHelpers.ParseQuery(request.RequestUri.Query);
      if (request.RequestUri.AbsolutePath.EndsWith("/reports") &&
          reportQuery.TryGetValue("metrics", out var metric) &&
          reportQuery.TryGetValue("dimensions", out var dimension) && dimension == "day")
      {
        var date = reportQuery["endDate"].ToString();
        object[] row = metric.ToString() switch
        {
          "views" => [date, 321],
          "views,estimatedMinutesWatched,likes,subscribersGained,subscribersLost" => [date, 321, 180, 12, 3, 5],
          _ => []
        };
        if (metric.ToString().StartsWith("views,engagedViews,"))
        {
          Assert.Equal("video==" + ReceiptVideo, reportQuery["filters"].ToString());
          return new(HttpStatusCode.OK) { Content = JsonContent.Create(new
          {
            columnHeaders = new[] { new { name = "day" }, new { name = "views" }, new { name = "engagedViews" } },
            rows = new object[][] { [date, 6, 0] }
          }) };
        }
        if (row.Length > 0)
          return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { rows = new[] { row } }) };
      }
      if (RejectNextReport && request.RequestUri.AbsolutePath.EndsWith("/reports"))
      {
        RejectNextReport = false;
        return new(HttpStatusCode.Unauthorized);
      }
      if (request.RequestUri.AbsolutePath.EndsWith("/channels") && reportQuery.TryGetValue("id", out var requestedChannels))
      {
        var items = requestedChannels.ToString().Split(',').Select(id => new
        {
          id,
          snippet = new { thumbnails = new { @default = new { url = "https://yt3.ggpht.com/ytc/" + id } } }
        }).ToArray();
        return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { items }) };
      }
      if (request.RequestUri.AbsolutePath.EndsWith("/userinfo"))
        return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { sub = Owner, email = Email, email_verified = Verified }) };
      if (request.RequestUri.AbsolutePath.EndsWith("/videos"))
      {
        if (MockQueueSchedule && request.Method == HttpMethod.Put)
        {
          var update = await request.Content!.ReadFromJsonAsync<JsonElement>(cancellationToken);
          Assert.Equal(ReceiptVideo, update.GetProperty("id").GetString());
          var status = update.GetProperty("status");
          Assert.Equal("private", status.GetProperty("privacyStatus").GetString());
          ReceiptSchedule = status.TryGetProperty("publishAt", out var value) ? value.GetDateTimeOffset() : null;
          return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { id = ReceiptVideo }) };
        }
        var id = QueryHelpers.ParseQuery(request.RequestUri.Query)["id"].ToString();
        if ((id == ReceiptVideo && (ReceiptSchedule.HasValue || MockQueueSchedule)) ||
            (id == PrivateReceiptVideo && DirectPrivateReceipt))
          return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { items = new[] {
            new { id, snippet = new { channelId = Channel, title = "Agendamento" },
              status = new { privacyStatus = ReceiptPublic && !DirectPrivateReceipt ? "public" : "private", uploadStatus = "processed", publishAt = ReceiptPublic || DirectPrivateReceipt ? (DateTimeOffset?)null : ReceiptSchedule } }
          } }) };
        Interlocked.Increment(ref VideoReads);
        var channel = id == "oldVideo001" ? Channel : "UCother";
        return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { items = new[] { new { id, snippet = new { channelId = channel, title = "Antigo" }, status = new { privacyStatus = "private", uploadStatus = "uploaded" } } } }) };
      }
      return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { items = new[] { new { id = Channel, snippet = new { title = "Teste" }, statistics = new { viewCount = "123" } } } }) };
    }
  }

  private static string FormToken(string html)
  {
    var token = System.Text.RegularExpressions.Regex.Match(html, @"name=""__RequestVerificationToken"" value=""([^""]+)""").Groups[1].Value;
    Assert.NotEmpty(token);
    return WebUtility.HtmlDecode(token);
  }

  private static async Task<HttpResponseMessage> HostedConsent(HttpClient client, string code, bool accept = true)
  {
    var entry = await client.GetStringAsync("/login");
    Assert.DoesNotContain("Continuar com Google", entry);
    using var inviteForm = new FormUrlEncodedContent(new Dictionary<string, string>
    {
      ["__RequestVerificationToken"] = FormToken(entry), ["invitation"] = code
    });
    var consent = await client.PostAsync("/login", inviteForm);
    if (!accept) return consent;
    using (consent)
    {
      var html = await consent.Content.ReadAsStringAsync();
      Assert.Contains("Continuar com Google", html);
      using var form = new FormUrlEncodedContent(new Dictionary<string, string>
      {
        ["__RequestVerificationToken"] = FormToken(html), ["invitation"] = code, ["accept"] = "yes"
      });
      return await client.PostAsync("/login", form);
    }
  }

  private static async Task<string?> Authorize(HttpClient client, string path, string scheme, string? hostedInvitation = null)
  {
    using var start = hostedInvitation is null ? await client.GetAsync(path) : await HostedConsent(client, hostedInvitation);
    Assert.Equal(HttpStatusCode.Redirect, start.StatusCode);
    var query = QueryHelpers.ParseQuery(start.Headers.Location!.Query);
    Assert.Equal("S256", query["code_challenge_method"]);
    Assert.Equal(new Uri(client.BaseAddress!, "/oauth/" + scheme).AbsoluteUri, query["redirect_uri"].ToString());
    if (path.Contains("authorize")) { Assert.Contains("youtube.upload", query["scope"].ToString()); Assert.Equal("offline", query["access_type"]); } else if (scheme == "youtube") Assert.Equal("offline", query["access_type"]);
    using var response = await client.GetAsync(QueryHelpers.AddQueryString("/oauth/" + scheme + "?code=test", "state", query["state"].ToString()));
    Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
    Assert.DoesNotContain("error", response.Headers.Location!.ToString());
    return response.Headers.TryGetValues("Set-Cookie", out var cookies)
        ? cookies.FirstOrDefault(cookie => cookie.StartsWith("__Host-SchizoSync="))?.Split(';')[0]
        : null;
  }

  [Fact]
  public async Task HostedPilotRequiresVerifiedInviteAndSeparatesWorkspaces()
  {
    const string origin = "https://pilot.example.test";
    using var media = new MediaFixture();
    var panelFolder = Directory.CreateDirectory(Path.Combine(media.Root, "pt-br", "social-manager"));
    File.WriteAllText(Path.Combine(panelFolder.FullName, "index.html"), "<!doctype html><title>Painel privado de teste</title>");
    Directory.CreateDirectory(Path.Combine(media.Root, "internal"));
    File.WriteAllText(Path.Combine(media.Root, "internal", "private.js"), "/* private bundle fixture */");
    var google = new FakeGoogle { Email = "first@example.test", Verified = false };
    using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
    {
      builder.UseEnvironment("Production");
      builder.UseSetting("Hosting:Origin", origin);
      builder.UseSetting("AllowedHosts", "pilot.example.test");
      builder.UseSetting("Hosting:AllowedEmails", "first@example.test,second@example.test");
      builder.UseSetting("Hosting:WebRoot", media.Root);
      builder.UseSetting("Google:PublicApiKey", "fixture-public-key");
      builder.UseSetting("Budget:public_channel", "3");
      builder.UseSetting("PublishingQueue:Path", Path.Combine(media.Root, "queue"));
      builder.UseSetting("DataProtection:KeyDirectory", Path.Combine(media.Root, "keys"));
      builder.UseSetting("Collection:Disabled", "true");
      builder.UseSetting("Google:ClientSecret", "test-secret");
      builder.ConfigureServices(services =>
      {
        services.AddSingleton<IStartupFilter, LoopbackForTest>();
        services.PostConfigureAll<OAuthOptions>(options => options.Backchannel = new HttpClient(google, false));
        services.AddHttpClient<GoogleClient>().ConfigurePrimaryHttpMessageHandler(() => google);
      });
    });
    HttpClient Browser(string host = origin) => factory.CreateClient(new()
    { BaseAddress = new Uri(host), AllowAutoRedirect = false });
    using var first = Browser();
    using var guest = Browser();
    using var entry = await guest.GetAsync("/pt-br/social-manager/");
    Assert.Equal(HttpStatusCode.Redirect, entry.StatusCode);
    Assert.Equal("/login", entry.Headers.Location?.ToString());
    Assert.Equal(HttpStatusCode.Redirect, (await guest.GetAsync("/pt-br/social-manager/index.html")).StatusCode);
    Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync("/internal/private.js")).StatusCode);
    Assert.Contains("Painel privado de teste", await guest.GetStringAsync("/pt-br/social-manager/?modo=local"));
    Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync("/api/workspace")).StatusCode);
    Assert.Contains("/schizosync/canais", await guest.GetStringAsync("/"));
    Assert.Contains("Consultar canal", await guest.GetStringAsync("/schizosync/canais"));
    guest.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    const string lookup = "/schizosync/canais/consulta";
    Assert.Equal(HttpStatusCode.BadRequest, (await guest.PostAsJsonAsync(lookup, new { handle = "@criador", accepted = false })).StatusCode);
    Assert.Equal(HttpStatusCode.BadRequest, (await guest.PostAsJsonAsync(lookup, new { handle = "https://example.test/channel", accepted = true })).StatusCode);
    Assert.Equal(0, google.PublicLookups);
    async Task<JsonElement> Lookup(string handle)
    {
      using var response = await guest.PostAsJsonAsync(lookup, new { handle, accepted = true });
      Assert.Equal(HttpStatusCode.OK, response.StatusCode);
      Assert.False(response.Headers.Contains("Set-Cookie"));
      return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
    Assert.Contains("Segundo canal", await guest.GetStringAsync("/schizosync/canais"));
    Assert.Contains("Economia estimada", await guest.GetStringAsync("/schizosync/tempo"));
    Assert.Contains("BEGIN:VCALENDAR", await guest.GetStringAsync("/schizosync/calendario"));
    Assert.Contains("Em homologação", await guest.GetStringAsync("/schizosync/estado"));
    var creator = await Lookup("@criador");
    Assert.Equal(1234, creator.GetProperty("views").GetInt64());
    Assert.Equal(7, creator.GetProperty("videos").GetInt64());
    Assert.Equal(0, creator.GetProperty("subscribers").GetInt64());
    Assert.Equal("https://www.youtube.com/channel/UC" + new string('q', 22), creator.GetProperty("url").GetString());
    Assert.Equal(1234, (await Lookup("CRIADOR")).GetProperty("views").GetInt64());
    Assert.Equal(1, google.PublicLookups);
    Assert.Equal(JsonValueKind.Null, (await Lookup("@oculto")).GetProperty("subscribers").ValueKind);
    Assert.Equal(HttpStatusCode.NotFound, (await guest.PostAsJsonAsync(lookup, new { handle = "@inexistente", accepted = true })).StatusCode);
    Assert.Equal(HttpStatusCode.TooManyRequests, (await guest.PostAsJsonAsync(lookup, new { handle = "@sobrecota", accepted = true })).StatusCode);
    Assert.Equal(3, google.PublicLookups);
    using var publicNotice = await first.GetAsync("/schizosync/privacidade");
    Assert.Equal(HttpStatusCode.OK, publicNotice.StatusCode);
    Assert.Contains("https://policies.google.com/privacy", await publicNotice.Content.ReadAsStringAsync());
    Assert.Contains("https://www.youtube.com/t/terms", await first.GetStringAsync("/schizosync/termos"));
    using var withoutToken = new FormUrlEncodedContent(new Dictionary<string, string> { ["accept"] = "yes" });
    Assert.Equal(HttpStatusCode.BadRequest, (await first.PostAsync("/login", withoutToken)).StatusCode);
    var store = factory.Services.GetRequiredService<NpgsqlDataSource>();
    async Task<string> Issue(string email)
    {
      var code = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
      await using var cmd = store.CreateCommand("INSERT INTO pilot_invites(code_hash,email) VALUES($1,$2)");
      cmd.Parameters.AddWithValue(SHA256.HashData(Encoding.UTF8.GetBytes(code)));
      cmd.Parameters.AddWithValue(email);
      await cmd.ExecuteNonQueryAsync();
      return code;
    }
    var firstCode = await Issue("first@example.test");
    var secondCode = await Issue("second@example.test");
    using var invalid = await HostedConsent(first, "invalid", accept: false);
    Assert.DoesNotContain("Continuar com Google", await invalid.Content.ReadAsStringAsync());
    using var invited = await HostedConsent(first, firstCode);
    var query = QueryHelpers.ParseQuery(invited.Headers.Location!.Query);
    Assert.Contains("email", query["scope"].ToString());
    async Task Reject(HttpClient browser)
    {
      using var start = await HostedConsent(browser, firstCode);
      var state = QueryHelpers.ParseQuery(start.Headers.Location!.Query)["state"].ToString();
      using var rejected = await browser.GetAsync(QueryHelpers.AddQueryString("/oauth/login?code=test", "state", state));
      Assert.Equal("/?error=oauth", rejected.Headers.Location?.ToString());
      Assert.Equal(HttpStatusCode.Unauthorized, (await browser.GetAsync("/api/workspace")).StatusCode);
    }
    await Reject(first);
    google.Verified = true;
    google.Email = "outside@example.test";
    await Reject(first);
    google.Email = "FIRST@example.test";
    var invitedCookie = await Authorize(first, "/login", "login", hostedInvitation: firstCode);
    Assert.NotNull(invitedCookie);
    var returning = await first.GetStringAsync("/login");
    Assert.Contains("Continuar com Google", returning);
    Assert.DoesNotContain("Continuar com Google", await first.GetStringAsync("/login?novo=1"));
    using var returnForm = new FormUrlEncodedContent(new Dictionary<string, string>
    {
      ["__RequestVerificationToken"] = FormToken(returning), ["accept"] = "yes"
    });
    using var returnStart = await first.PostAsync("/login", returnForm);
    Assert.Equal(HttpStatusCode.Redirect, returnStart.StatusCode);
    var returnState = QueryHelpers.ParseQuery(returnStart.Headers.Location!.Query)["state"].ToString();
    using var returned = await first.GetAsync(QueryHelpers.AddQueryString("/oauth/login?code=test", "state", returnState));
    Assert.Equal("/pt-br/social-manager/#youtube", returned.Headers.Location?.ToString());
    using var reused = await HostedConsent(guest, firstCode, accept: false);
    Assert.DoesNotContain("Continuar com Google", await reused.Content.ReadAsStringAsync());
    Assert.Contains("Painel privado de teste", await first.GetStringAsync("/pt-br/social-manager/"));
    Assert.Contains("private bundle fixture", await first.GetStringAsync("/internal/private.js"));
    await using (var acceptance = factory.Services.GetRequiredService<NpgsqlDataSource>().CreateCommand("""
        SELECT privacy_policy_version FROM sessions WHERE owner_id=$1
        """))
    {
      acceptance.Parameters.AddWithValue(google.Owner);
      Assert.Equal("2027-01-02.3", await acceptance.ExecuteScalarAsync());
    }
    var row = JsonNode.Parse(await first.GetStringAsync("/api/workspace"))!.AsObject();
    row["data"] = new JsonObject
    {
      ["version"] = 1, ["active"] = "fixture-first-account", ["profiles"] = new JsonArray(),
      ["posts"] = new JsonArray(), ["events"] = new JsonArray(), ["languages"] = new JsonArray()
    };
    first.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    Assert.Equal(HttpStatusCode.OK, (await first.PutAsJsonAsync("/api/workspace", new
      { account = row["account"], revision = row["revision"], data = row["data"] })).StatusCode);
    Assert.Contains("fixture-first-account", await first.GetStringAsync("/api/workspace"));
    var hostedRuntime = await first.GetFromJsonAsync<JsonElement>("/schizosync/runtime");
    Assert.Equal("YouTube", Assert.Single(hostedRuntime.GetProperty("networks").EnumerateArray()).GetString());
    Assert.True(hostedRuntime.GetProperty("youtubePrivateOnly").GetBoolean());
    Assert.Equal(HttpStatusCode.Forbidden, (await first.PostAsync("/api/extension/code", null)).StatusCode);

    const string waitlist = "/schizosync/lista-de-espera";
    async Task<(string Html, string Code)> JoinWaitlist(string email, string reference = "")
    {
      var page = await guest.GetStringAsync(waitlist);
      using var form = new FormUrlEncodedContent(new Dictionary<string, string>
      {
        ["__RequestVerificationToken"] = FormToken(page), ["email"] = email, ["accept"] = "yes", ["refcode"] = reference
      });
      using var response = await guest.PostAsync(waitlist, form);
      Assert.Equal(HttpStatusCode.OK, response.StatusCode);
      var html = await response.Content.ReadAsStringAsync();
      var code = System.Text.RegularExpressions.Regex.Match(html, @"refcode=([A-Za-z0-9_-]{22})").Groups[1].Value;
      return (html, code);
    }
    await JoinWaitlist("earlier@example.test");
    var referrer = await JoinWaitlist("referrer@example.test");
    Assert.Contains("<strong>2</strong>", referrer.Html);
    Assert.NotEmpty(referrer.Code);
    var referred = await JoinWaitlist("second@example.test", referrer.Code);
    Assert.Contains("<strong>3</strong>", referred.Html);
    Assert.Empty((await JoinWaitlist("referrer@example.test")).Code);
    var positionPath = waitlist + "/posicao?code=" + referrer.Code;
    Assert.Contains("<strong>2</strong>", await guest.GetStringAsync(positionPath));

    using var second = Browser();
    google.Owner = Guid.NewGuid().ToString();
    google.Email = "second@example.test";
    await Authorize(second, "/login", "login", hostedInvitation: secondCode);
    Assert.Contains("<strong>1</strong>", await guest.GetStringAsync(positionPath));
    Assert.DoesNotContain("fixture-first-account", await second.GetStringAsync("/api/workspace"));
    Assert.Equal("[]", await second.GetStringAsync("/api/youtube/jobs/"));
    second.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    Assert.Equal(HttpStatusCode.MethodNotAllowed, (await second.PostAsync("/api/youtube/jobs/", null)).StatusCode);

    using var proxy = Browser("http://pilot.example.test");
    Assert.Equal(HttpStatusCode.Forbidden, (await proxy.GetAsync("/schizosync/runtime")).StatusCode);
    proxy.DefaultRequestHeaders.Add("X-Forwarded-Proto", "https");
    Assert.True((await proxy.GetFromJsonAsync<JsonElement>("/schizosync/runtime")).GetProperty("integrated").GetBoolean());

    var recoveredKeys = Directory.CreateDirectory(Path.Combine(media.Root, "recovered-keys"));
    foreach (var key in Directory.EnumerateFiles(Path.Combine(media.Root, "keys"), "*.xml"))
      File.Copy(key, Path.Combine(recoveredKeys.FullName, Path.GetFileName(key)));
    using var recovered = factory.WithWebHostBuilder(builder =>
    {
      builder.UseSetting("DataProtection:KeyDirectory", recoveredKeys.FullName);
      builder.UseSetting("Hosting:EnablePublishing", "true");
      builder.UseSetting("Extension:Enabled", "true");
    });
    using var restoredBrowser = recovered.CreateClient(new()
      { BaseAddress = new Uri(origin), AllowAutoRedirect = false, HandleCookies = false });
    restoredBrowser.DefaultRequestHeaders.Add("Cookie", invitedCookie);
    Assert.Contains("fixture-first-account", await restoredBrowser.GetStringAsync("/api/workspace"));

    restoredBrowser.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    async Task<HttpResponseMessage> Stage(string privacy, DateTimeOffset? publishAt = null)
    {
      using var form = new MultipartFormDataContent();
      var status = new JsonObject { ["privacyStatus"] = privacy, ["selfDeclaredMadeForKids"] = false };
      if (publishAt.HasValue) status["publishAt"] = publishAt.Value;
      form.Add(JsonContent.Create(new
      {
        post = Guid.NewGuid(), channel = "UC" + new string('a', 22), profile = Guid.NewGuid(), target = Guid.NewGuid(),
        metadata = new { snippet = new { title = "Teste" }, status },
        language = "pt-BR", date = publishAt?.ToString("yyyy-MM-dd'T'HH:mm") ?? "", description = "", hashtags = ""
      }), "metadata");
      return await restoredBrowser.PostAsync("/api/youtube/jobs/", form);
    }
    using var publicUpload = await Stage("public");
    Assert.Equal(HttpStatusCode.Forbidden, publicUpload.StatusCode);
    Assert.Contains("youtube_public_approval_required", await publicUpload.Content.ReadAsStringAsync());
    Assert.Equal(HttpStatusCode.Forbidden, (await Stage("unlisted")).StatusCode);
    Assert.Equal(HttpStatusCode.Forbidden, (await Stage("private", DateTimeOffset.UtcNow.AddHours(2))).StatusCode);
    using var privateUpload = await Stage("private");
    Assert.Equal(HttpStatusCode.Conflict, privateUpload.StatusCode);
    Assert.Contains("destination_unavailable", await privateUpload.Content.ReadAsStringAsync());

    using var pairing = await restoredBrowser.PostAsync("/api/extension/code?publications=true", null);
    var code = (await pairing.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
    using var extensionClient = recovered.CreateClient(new()
      { BaseAddress = new Uri(origin), AllowAutoRedirect = false, HandleCookies = false });
    extensionClient.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    using var exchange = await extensionClient.PostAsJsonAsync("/extension/v1/exchange", new { code });
    extensionClient.DefaultRequestHeaders.Authorization = new("Bearer",
        (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString());
    using var unavailable = await extensionClient.GetAsync("/extension/v1/destinations/Instagram");
    Assert.Equal(HttpStatusCode.Forbidden, unavailable.StatusCode);
    Assert.Contains("network_unavailable", await unavailable.Content.ReadAsStringAsync());

  }

  [Theory]
  [InlineData(false)]
  [InlineData(true)]
  public async Task SeparatesOwnersAndChecksRenewedChannel(bool external)
  {
    var origin = external ? "https://painel.teste.example" : "https://localhost";
    using var media = new MediaFixture();
    var keys = Directory.CreateDirectory(Path.Combine(media.Root, "keys"));
    const string previousApp = "SchizoSync legacy test";
    var google = new FakeGoogle();
    using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
    {
      builder.UseSetting("Collection:Disabled", "true"); builder.UseSetting("Google:ClientSecret", "test-secret");
      builder.UseSetting("LocalMedia:Root", media.Root);
      builder.UseSetting("PublishingQueue:Path", Path.Combine(media.Root, "queue"));
      builder.UseSetting("LocalPublishing:Enabled", "true");
      builder.UseSetting("DataProtection:KeyDirectory", keys.FullName);
      builder.UseSetting("DataProtection:LegacyApplicationNames:0", previousApp);
      if (external)
      {
        builder.UseSetting("DevelopmentAccess:Origin", origin);
        builder.UseSetting("Extension:ChannelLimit", "1");
      }
      builder.ConfigureServices(s =>
      {
        s.AddSingleton<IStartupFilter, LoopbackForTest>();
        s.AddSingleton(provider =>
        {
          var connection = new NpgsqlConnectionStringBuilder(provider.GetRequiredService<IConfiguration>().GetConnectionString("Database")) { SearchPath = "schizosync_tests" };
          var testDb = NpgsqlDataSource.Create(connection.ConnectionString);
          using var schema = testDb.CreateCommand("CREATE SCHEMA IF NOT EXISTS schizosync_tests");
          schema.ExecuteNonQuery();
          return testDb;
        });
        s.PostConfigureAll<OAuthOptions>(o => o.Backchannel = new HttpClient(google, false));
        s.AddHttpClient<GoogleClient>().ConfigurePrimaryHttpMessageHandler(() => google);
      });
    });
    HttpClient Browser(string? address = null) => factory.CreateClient(new() { BaseAddress = new Uri(address ?? origin), AllowAutoRedirect = false });
    using var rejected = Browser("https://unlisted.example");
    rejected.DefaultRequestHeaders.Add("X-Forwarded-Host", new Uri(origin).Host);
    Assert.False((await rejected.GetFromJsonAsync<JsonElement>("/schizosync/runtime")).GetProperty("integrated").GetBoolean());
    Assert.Equal(HttpStatusCode.NotFound, (await rejected.GetAsync("/LOGIN")).StatusCode);
    Assert.Equal(HttpStatusCode.NotFound, (await rejected.GetAsync("/oauth/login?code=test")).StatusCode);
    Assert.Equal(HttpStatusCode.Unauthorized, (await rejected.GetAsync("/api/workspace")).StatusCode);
    using var first = Browser();
    Assert.True((await first.GetFromJsonAsync<JsonElement>("/schizosync/runtime")).GetProperty("integrated").GetBoolean());
    using var failedCallback = await first.GetAsync("/oauth/youtube?error=access_denied");
    Assert.Equal(HttpStatusCode.Redirect, failedCallback.StatusCode);
    Assert.Equal("/authorization-error", failedCallback.Headers.Location?.ToString());
    Assert.Equal(HttpStatusCode.Unauthorized, (await first.GetAsync("/api/channels")).StatusCode);
    var sessionCookie = await Authorize(first, "/login", "login");
    Assert.NotNull(sessionCookie);
    await Authorize(first, "/connect", "youtube");
    google.Channel = "UCsecond";
    await Authorize(first, "/connect", "youtube");
    var channels = await first.GetStringAsync("/api/channels");
    Assert.Contains("UCfirst", channels);
    Assert.Contains("UCsecond", channels);
    Assert.DoesNotContain("test-refresh", channels);
    Assert.Equal(HttpStatusCode.NotFound, (await first.GetAsync("/connect?channel=UCunregistered")).StatusCode);
    using var reconnect = await first.GetAsync("/connect?channel=UCfirst");
    var state = QueryHelpers.ParseQuery(reconnect.Headers.Location!.Query)["state"].ToString();
    using var wrong = await first.GetAsync(QueryHelpers.AddQueryString("/oauth/youtube?code=test", "state", state));
    Assert.Equal("/authorization-error?reason=channel", wrong.Headers.Location?.ToString());
    Assert.Equal(channels, await first.GetStringAsync("/api/channels"));

    // Reload a session and channel saved before the app name was made stable.
    var legacy = DataProtectionProvider.Create(keys, config => config.SetApplicationName(previousApp));
    var format = factory.Services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>()
        .Get(CookieAuthenticationDefaults.AuthenticationScheme).TicketDataFormat;
    var ticket = format.Unprotect(sessionCookie.Split('=', 2)[1])!;
    var expiry = DateTimeOffset.UtcNow.AddDays(7);
    ticket.Properties.IssuedUtc = expiry.AddDays(-14);
    ticket.Properties.ExpiresUtc = expiry;
    var previousFormat = new TicketDataFormat(legacy.CreateProtector(
        "Microsoft.AspNetCore.Authentication.Cookies.CookieAuthenticationMiddleware", "Cookies", "v2"));
    var oldRefresh = legacy.CreateProtector("SchizoSync.YouTube.v1", google.Owner, "UCsecond").Protect("test-refresh");
    var db = factory.Services.GetRequiredService<NpgsqlDataSource>();
    await using (var updateGrant = db.CreateCommand("UPDATE youtube_channels SET protected_refresh=$3 WHERE owner_id=$1 AND channel_id=$2"))
    {
      updateGrant.Parameters.AddWithValue(google.Owner);
      updateGrant.Parameters.AddWithValue("UCsecond");
      updateGrant.Parameters.AddWithValue(oldRefresh);
      Assert.Equal(1, await updateGrant.ExecuteNonQueryAsync());
    }
    await using (var expireSoon = db.CreateCommand("UPDATE sessions SET expires=$2 WHERE id=$1"))
    {
      expireSoon.Parameters.AddWithValue(WorkspaceApi.Session(ticket.Principal));
      expireSoon.Parameters.AddWithValue(expiry.UtcDateTime);
      Assert.Equal(1, await expireSoon.ExecuteNonQueryAsync());
    }
    using var restarted = factory.WithWebHostBuilder(_ => { });
    using var continuing = restarted.CreateClient(new() { BaseAddress = first.BaseAddress!, AllowAutoRedirect = false });
    continuing.DefaultRequestHeaders.Add("Cookie", "__Host-SchizoSync=" + previousFormat.Protect(ticket));
    using var restored = await continuing.GetAsync("/api/channels/UCsecond/youtube/channels");
    Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
    var renewedCookie = Assert.Single(restored.Headers.GetValues("Set-Cookie")).Split(';')[0].Split('=', 2)[1];
    var renewed = format.Unprotect(renewedCookie)!;
    Assert.True(renewed.Properties.ExpiresUtc > DateTimeOffset.UtcNow.AddDays(29));
    Assert.Equal(WorkspaceApi.Session(ticket.Principal), WorkspaceApi.Session(renewed.Principal));
    await using (var checkExpiry = db.CreateCommand("SELECT expires FROM sessions WHERE id=$1"))
    {
      checkExpiry.Parameters.AddWithValue(WorkspaceApi.Session(ticket.Principal));
      Assert.True((DateTime)(await checkExpiry.ExecuteScalarAsync())! > DateTime.UtcNow.AddDays(29));
    }
    const string stats = "/api/channels/UCsecond/statistics";
    Assert.Contains("123", await first.GetStringAsync(stats));
    Assert.Equal(HttpStatusCode.Conflict, (await first.GetAsync("/api/channels/UCfirst/statistics")).StatusCode);
    const string dashboard = "/api/channels/UCsecond/youtube/";
    Assert.Contains("UCsecond", await first.GetStringAsync(dashboard + "channels"));
    var previousVideoReads = google.VideoReads;
    var videoDetails = await first.GetStringAsync(dashboard + "videos?id=oldVideo001");
    Assert.Contains("oldVideo001", videoDetails);
    Assert.Equal(videoDetails, await first.GetStringAsync(dashboard + "videos?part=snippet&id=oldVideo001"));
    Assert.Equal(1, google.VideoReads - previousVideoReads);
    Assert.Equal("[]", (await first.GetFromJsonAsync<JsonElement>(dashboard + "videos?id=badVideo001")).GetProperty("items").GetRawText());
    Assert.Equal(HttpStatusCode.BadRequest, (await first.GetAsync(dashboard + "unsupported")).StatusCode);
    Assert.Equal(HttpStatusCode.BadRequest, (await first.GetAsync(dashboard + "reports?dimensions=day&filters=channel==UCfirst")).StatusCode);
    Assert.Equal(HttpStatusCode.OK, (await first.GetAsync(dashboard + "reports?metrics=likes&startDate=2026-12-18&endDate=2026-12-24")).StatusCode);
    Assert.Equal(HttpStatusCode.BadRequest, (await first.GetAsync(dashboard + "reports?metrics=likes&startDate=2026-12-24&endDate=2026-12-18")).StatusCode);
    var renewals = google.Renewals;
    google.RejectNextReport = true;
    Assert.Equal(HttpStatusCode.OK, (await first.GetAsync(dashboard + "reports?metrics=views&startDate=2026-12-18&endDate=2026-12-24")).StatusCode);
    Assert.Equal(renewals + 1, google.Renewals);

    var workspace = await first.GetFromJsonAsync<JsonElement>("/api/workspace");
    var data = new { version = 1, active = "", profiles = Array.Empty<object>(), posts = Array.Empty<object>(), languages = new[] { "pt-BR" }, events = Array.Empty<object>() };
    Assert.False(workspace.GetProperty("admin").GetBoolean());
    Assert.Equal(HttpStatusCode.Forbidden, (await first.GetAsync("/api/usage")).StatusCode);
    var update = new { account = workspace.GetProperty("account"), revision = 0, data };
    first.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    Assert.Equal(HttpStatusCode.OK, (await first.PutAsJsonAsync("/api/workspace", update)).StatusCode);
    Assert.Equal(HttpStatusCode.Conflict, (await first.PutAsJsonAsync("/api/workspace", update)).StatusCode);
    Assert.Contains("pt-BR", await first.GetStringAsync("/api/workspace"));
    using var pairing = await first.PostAsync("/api/extension/code", content: null);
    Assert.Equal(HttpStatusCode.OK, pairing.StatusCode);
    var code = (await pairing.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
    using var addon = restarted.CreateClient(new() { BaseAddress = first.BaseAddress!, AllowAutoRedirect = false, HandleCookies = false });
    addon.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    using var exchanged = await addon.PostAsJsonAsync("/extension/v1/exchange", new { code });
    Assert.Equal(HttpStatusCode.OK, exchanged.StatusCode);
    var token = (await exchanged.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
    Assert.Equal(HttpStatusCode.Unauthorized, (await addon.PostAsJsonAsync("/extension/v1/exchange", new { code })).StatusCode);
    addon.DefaultRequestHeaders.Authorization = new("Bearer", token);
    var extensionChannels = (await addon.GetFromJsonAsync<JsonElement>("/extension/v1/channels")).GetProperty("channels");
    Assert.Equal(2, extensionChannels.GetArrayLength());
    var identified = (await addon.GetFromJsonAsync<JsonElement>("/extension/v1/channels?identify=true")).GetProperty("channels");
    foreach (var channel in identified.EnumerateArray())
      if (channel.GetProperty("allowed").GetBoolean())
        Assert.Equal("https://yt3.ggpht.com/ytc/" + channel.GetProperty("id").GetString(), channel.GetProperty("avatar").GetString());
      else
        Assert.Equal(JsonValueKind.Null, channel.GetProperty("avatar").ValueKind);
    var extensionRoute = "/extension/v1/channels/";
    Assert.Equal(HttpStatusCode.Unauthorized, (await addon.GetAsync("/api/workspace")).StatusCode);
    Assert.Equal(HttpStatusCode.BadRequest, (await addon.GetAsync(extensionRoute + "UCsecond/summary?days=8")).StatusCode);
    Assert.Equal(HttpStatusCode.NotFound, (await addon.GetAsync(extensionRoute + "UCunregistered/summary?days=7")).StatusCode);
    if (external)
    {
      var beforeLimit = google.Renewals;
      Assert.Equal(HttpStatusCode.Forbidden, (await addon.GetAsync(extensionRoute + "UCsecond/summary?days=7")).StatusCode);
      Assert.Equal(beforeLimit, google.Renewals);
    }
    var metricChannel = external ? "UCfirst" : "UCsecond";
    google.Channel = metricChannel;
    var summary = await addon.GetFromJsonAsync<JsonElement>(extensionRoute + metricChannel + "/summary?days=7");
    Assert.Equal(metricChannel, summary.GetProperty("id").GetString());
    Assert.Equal(321, summary.GetProperty("views").GetInt64());
    Assert.Equal(180, summary.GetProperty("watchMinutes").GetInt64());
    Assert.Equal(12, summary.GetProperty("likes").GetInt64());
    Assert.Equal(-2, summary.GetProperty("netSubscribers").GetInt64());
    var daily = Assert.Single(summary.GetProperty("dailyViews").EnumerateArray());
    Assert.Equal(321, daily.GetProperty("views").GetInt64());
    Assert.Equal(summary.GetProperty("requestedEnd").GetString(), daily.GetProperty("day").GetString());
    Assert.Equal(summary.GetProperty("requestedEnd").GetString(), summary.GetProperty("processedUntil").GetString());
    const string extensionDestinations = "/extension/v1/destinations/Instagram";
    const string instagramReference = "/extension/v1/publications/Instagram/DemoReel";
    Assert.Equal(HttpStatusCode.Forbidden, (await addon.GetAsync(extensionDestinations)).StatusCode);
    Assert.Equal(HttpStatusCode.Forbidden, (await addon.GetAsync(instagramReference)).StatusCode);
    string? multiToken = null;
    if (!external)
    {
      var profile = Guid.NewGuid();
      var destination = Guid.NewGuid();
      var post = Guid.NewGuid();
      const string video = "DemoVid0001";
      var document = JsonNode.Parse(await first.GetStringAsync("/api/workspace"))!.AsObject();
      document["data"]!["profiles"]!.AsArray().Add(JsonSerializer.SerializeToNode(new {
        id = profile, name = "Criador",
        channels = new[] { new { id = destination, name = "@criador", network = "Instagram" } }
      }));
      document["data"]!["posts"]!.AsArray().Add(JsonSerializer.SerializeToNode(new {
        id = post, profile, plan = new {
          titulo = "Mesmo vídeo", redes = new {
            Instagram = new { destino = destination }, YouTube = new { }, TikTok = new { }
          }
        }, states = new { Instagram = "published", YouTube = "sent", TikTok = "failed" }
      }));
      document["data"]!["events"]!.AsArray().Add(JsonSerializer.SerializeToNode(new {
        post, network = "Instagram", url = "https://www.instagram.com/reel/DemoReel/?igsh=fixture"
      }));
      Assert.Equal(HttpStatusCode.OK, (await first.PutAsJsonAsync("/api/workspace",
          new { account = document["account"], revision = document["revision"], data = document["data"] })).StatusCode);
      await using (var receipt = db.CreateCommand("""
        INSERT INTO publications(owner_id, channel_id, post, transfer, video_id) VALUES ($1,$2,$3,$4,$5)
        """))
      {
        receipt.Parameters.AddWithValue(google.Owner); receipt.Parameters.AddWithValue("UCsecond");
        receipt.Parameters.AddWithValue(post); receipt.Parameters.AddWithValue(Guid.NewGuid()); receipt.Parameters.AddWithValue(video);
        await receipt.ExecuteNonQueryAsync();
      }
      var grant = await first.PostAsync("/api/extension/code?publications=true", null);
      var optIn = (await grant.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
      var access = await addon.PostAsJsonAsync("/extension/v1/exchange", new { code = optIn });
      multiToken = (await access.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
      addon.DefaultRequestHeaders.Authorization = new("Bearer", multiToken);
      var statsByDestination = await addon.GetFromJsonAsync<JsonElement>(extensionDestinations);
      var statsRow = Assert.Single(statsByDestination.GetProperty("destinations").EnumerateArray());
      Assert.Equal(destination, statsRow.GetProperty("id").GetGuid());
      Assert.Equal(1, statsRow.GetProperty("tracked").GetInt32());
      Assert.Equal(0, statsRow.GetProperty("scheduled").GetInt32());
      var linkedPost = await addon.GetFromJsonAsync<JsonElement>(instagramReference);
      Assert.Equal(post, linkedPost.GetProperty("id").GetGuid());
      var linkedDestinations = linkedPost.GetProperty("destinations").EnumerateArray().ToArray();
      Assert.Contains(linkedDestinations, item => item.GetProperty("network").GetString() == "TikTok" &&
          item.GetProperty("state").GetString() == "failed" && item.GetProperty("url").ValueKind == JsonValueKind.Null);
      Assert.Contains(linkedDestinations, item => item.GetProperty("url").GetString() == "https://www.youtube.com/watch?v=" + video);
      Assert.Equal(post, (await addon.GetFromJsonAsync<JsonElement>("/extension/v1/publications/YouTube/" + video)).GetProperty("id").GetGuid());
      Assert.Equal(HttpStatusCode.NotFound, (await addon.GetAsync("/extension/v1/publications/TikTok/123456")).StatusCode);
    }
    google.Channel = "UCsecond";
    string? mediaUrl = null;
    if (external)
      Assert.Equal(HttpStatusCode.NotFound, (await first.PostAsJsonAsync("/api/local-media", new { kind = "video", path = "test.mp4" })).StatusCode);
    else
    {
      using var linked = await first.PostAsJsonAsync("/api/local-media", new { kind = "video", path = "test.mp4" });
      Assert.Equal(HttpStatusCode.OK, linked.StatusCode);
      mediaUrl = (await linked.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("url").GetString();
      using var rangeRequest = new HttpRequestMessage(HttpMethod.Get, mediaUrl);
      rangeRequest.Headers.Range = new(1, 2);
      using var range = await first.SendAsync(rangeRequest);
      Assert.Equal(HttpStatusCode.PartialContent, range.StatusCode);
      Assert.Equal(new byte[] { 2, 3 }, await range.Content.ReadAsByteArrayAsync());
      foreach (var path in new[] { media.Outside, "../outside.mp4", "link.mp4" })
        Assert.Equal(HttpStatusCode.NotFound, (await first.PostAsJsonAsync("/api/local-media", new { kind = "video", path })).StatusCode);
    }
    var permission = "/api/channels/UCsecond/publish/permission?captions=true";
    var previousProtection = new EphemeralDataProtectionProvider()
      .CreateProtector("SchizoSync.Publish.v1", google.Owner, "UCsecond");
    await using (var previousGrant = factory.Services.GetRequiredService<NpgsqlDataSource>().CreateCommand("""
      INSERT INTO publish_grants(owner_id, channel_id, protected_refresh, captions) VALUES ($1,$2,$3,true)
      """))
    {
      previousGrant.Parameters.AddWithValue(google.Owner);
      previousGrant.Parameters.AddWithValue("UCsecond");
      previousGrant.Parameters.AddWithValue(previousProtection.Protect("test-old-refresh"));
      await previousGrant.ExecuteNonQueryAsync();
    }
    Assert.Contains("false", await first.GetStringAsync(permission));
    Assert.Equal(HttpStatusCode.NoContent, (await first.PostAsJsonAsync("/api/diagnostics",
      new { operation = "youtube.publish.permission", category = "http", status = 500 })).StatusCode);
    Assert.Equal(HttpStatusCode.BadRequest, (await first.PostAsJsonAsync("/api/diagnostics",
      new { operation = "youtube.publish.permission", category = "arbitrary text" })).StatusCode);
    await Authorize(first, "/api/channels/UCsecond/publish/authorize?captions=true", "youtube");
    Assert.Contains("true", await first.GetStringAsync(permission));
    factory.Services.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>().Remove(("publish", google.Owner, "UCsecond"));
    Assert.Contains("true", await first.GetStringAsync(permission));
    using var localPublisher = restarted.CreateClient(new() { BaseAddress = first.BaseAddress!, HandleCookies = false, AllowAutoRedirect = false });
    localPublisher.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    var localToken = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
    localPublisher.DefaultRequestHeaders.Authorization = new("Bearer", localToken);
    const string local = "/local-publish";
    if (external)
    {
      var denied = await localPublisher.PostAsync(local + "/pair", null);
      Assert.False(denied.IsSuccessStatusCode);
    }
    else
    {
      Assert.Equal(HttpStatusCode.Unauthorized, (await localPublisher.GetAsync(local + "/connection")).StatusCode);
      Assert.Equal(HttpStatusCode.OK, (await localPublisher.PostAsync(local + "/pair", null)).StatusCode);
      var pair = WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(localToken)));
      Assert.Equal(HttpStatusCode.Unauthorized, (await localPublisher.PostAsJsonAsync(local + "/authorize", new { pair, channel = "UCsecond" })).StatusCode);
      Assert.Equal(HttpStatusCode.NoContent, (await first.PostAsJsonAsync(local + "/authorize", new { pair, channel = "UCsecond" })).StatusCode);
      var connected = await localPublisher.GetFromJsonAsync<JsonElement>(local + "/connection");
      Assert.Equal("UCsecond", connected.GetProperty("id").GetString());
      Assert.Equal(HttpStatusCode.Unauthorized, (await localPublisher.GetAsync("/api/workspace")).StatusCode);
      Assert.Equal(HttpStatusCode.NotFound, (await localPublisher.PostAsJsonAsync(local + "/channels/UCfirst/publish/" + Guid.NewGuid() + "/status", new { })).StatusCode);
      var receiptPost = Guid.NewGuid();
      var localRoute = local + "/channels/UCsecond/publish/" + receiptPost + "/";
      var publishAt = DateTimeOffset.UtcNow.AddHours(2);
      google.ReceiptSchedule = publishAt;
      var original = JsonNode.Parse(await first.GetStringAsync("/api/workspace"))!.AsObject();
      var targetId = Guid.NewGuid();
      var profileId = Guid.NewGuid();
      var originalData = original["data"]!.AsObject();
      var profiles = originalData["profiles"]!.AsArray();
      profiles.Add(JsonSerializer.SerializeToNode(new { id = profileId, name = "Perfil local", archived = false,
        channels = new[] { new { id = targetId, name = "Canal local", network = "YouTube", archived = false } } }));
      Assert.Equal(HttpStatusCode.OK, (await first.PutAsJsonAsync("/api/workspace",
        new { account = original["account"], revision = original["revision"], data = originalData })).StatusCode);
      var receipt = new { profile = "Perfil local", target = "Canal local", title = "Agendamento", description = "",
        hashtags = "", date = publishAt.ToString("yyyy-MM-dd'T'HH:mm"), publishAt, kids = false, video = "/media/video.mp4" };
      using var localStart = new HttpRequestMessage(HttpMethod.Post, localRoute + "start")
      {
        Content = JsonContent.Create(new { snippet = new { title = "Agendamento" }, status = new { privacyStatus = "private", selfDeclaredMadeForKids = false, publishAt }, workspaceReceipt = receipt })
      };
      localStart.Headers.Add("X-Upload-Content-Type", "video/mp4");
      localStart.Headers.Add("X-Upload-Content-Length", "3");
      localStart.Content.Headers.ContentLength = (await localStart.Content.ReadAsByteArrayAsync()).Length;
      using var localUpload = await localPublisher.SendAsync(localStart);
      Assert.Equal(HttpStatusCode.Created, localUpload.StatusCode);
      var transfer = (await localUpload.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("transfer").GetGuid();
      var localResume = await localPublisher.PostAsJsonAsync(localRoute + "status", new { });
      Assert.Equal(transfer, (await localResume.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("transfer").GetGuid());
      const string grantAction = "direct-grant";
      Assert.Equal(HttpStatusCode.Unauthorized, (await first.PostAsJsonAsync(localRoute + grantAction, new { transfer })).StatusCode);
      Assert.Equal(HttpStatusCode.NotFound, (await localPublisher.PostAsJsonAsync(localRoute + grantAction, new { transfer = Guid.NewGuid() })).StatusCode);
      Assert.Equal(HttpStatusCode.NotFound, (await localPublisher.PostAsJsonAsync(localRoute + grantAction,
          new { video = FakeGoogle.ReceiptVideo, attachment = "caption" })).StatusCode);
      using (var browserGrant = new HttpRequestMessage(HttpMethod.Post, localRoute + grantAction) { Content = JsonContent.Create(new { transfer }) })
      {
        browserGrant.Headers.Add("Origin", "https://localhost:7282");
        Assert.Equal(HttpStatusCode.Forbidden, (await localPublisher.SendAsync(browserGrant)).StatusCode);
      }
      using var videoGrant = await localPublisher.PostAsJsonAsync(localRoute + grantAction, new { transfer });
      Assert.Equal(HttpStatusCode.OK, videoGrant.StatusCode);
      Assert.True(videoGrant.Headers.CacheControl?.NoStore);
      var grant = await videoGrant.Content.ReadFromJsonAsync<JsonElement>();
      Assert.Equal("https://www.googleapis.com/upload/mock", grant.GetProperty("uri").GetString());
      Assert.Equal("test-access", grant.GetProperty("accessToken").GetString());
      Assert.False(grant.TryGetProperty("refreshToken", out _));

      // The workstation finished the upload directly. The local API only probes Google afterwards.
      google.DirectUploadFinished = true;
      await using (var probe = restarted.Services.GetRequiredService<NpgsqlDataSource>().CreateCommand("""
        UPDATE publications SET workspace_next_check_at=now() WHERE post=$1
        """))
      {
        probe.Parameters.AddWithValue(receiptPost);
        await probe.ExecuteNonQueryAsync();
      }
      await restarted.Services.GetServices<IHostedService>().OfType<LocalPublicationRecovery>().Single().Recover(CancellationToken.None);
      google.DirectUploadFinished = false;
      Assert.Equal(HttpStatusCode.NotFound, (await localPublisher.PostAsJsonAsync(localRoute + grantAction, new { transfer })).StatusCode);
      Assert.Equal(HttpStatusCode.NotFound, (await localPublisher.PostAsJsonAsync(localRoute + grantAction,
          new { video = "oldVideo001", attachment = "caption" })).StatusCode);
      using var captionGrant = await localPublisher.PostAsJsonAsync(localRoute + grantAction, new { video = FakeGoogle.ReceiptVideo, attachment = "caption" });
      Assert.Equal(HttpStatusCode.OK, captionGrant.StatusCode);
      var caption = await captionGrant.Content.ReadFromJsonAsync<JsonElement>();
      Assert.Equal("test-access", caption.GetProperty("accessToken").GetString());
      Assert.Equal(JsonValueKind.Null, caption.GetProperty("uri").ValueKind);
      var updated = JsonNode.Parse(await first.GetStringAsync("/api/workspace"))!.AsObject();
      var updatedData = updated["data"]!.AsObject();
      var savedPost = updatedData["posts"]!.AsArray().First(node => node!["id"]!.ToString() == receiptPost.ToString());
      Assert.Equal("scheduled", savedPost!["states"]!["YouTube"]!.ToString());
      Assert.Equal(targetId.ToString(), savedPost["plan"]!["redes"]!["YouTube"]!["destino"]!.ToString());
      Assert.Single(updatedData["events"]!.AsArray(), e => e!["post"]!.ToString() == receiptPost.ToString());
      await using (var due = restarted.Services.GetRequiredService<NpgsqlDataSource>().CreateCommand("""
          UPDATE publications SET workspace_publish_at=now()-interval '1 second',workspace_next_check_at=now() WHERE post=$1
          """))
      {
        due.Parameters.AddWithValue(receiptPost);
        await due.ExecuteNonQueryAsync();
      }
      var recovery = restarted.Services.GetServices<IHostedService>().OfType<LocalPublicationRecovery>().Single();
      await recovery.Recover(CancellationToken.None);
      var stillPrivate = await first.GetFromJsonAsync<JsonElement>("/api/workspace");
      var stillScheduled = stillPrivate.GetProperty("data").GetProperty("posts").EnumerateArray()
        .First(node => node.GetProperty("id").GetString() == receiptPost.ToString());
      Assert.Equal("scheduled", stillScheduled.GetProperty("states").GetProperty("YouTube").GetString());
      google.ReceiptPublic = true;
      await using (var retry = restarted.Services.GetRequiredService<NpgsqlDataSource>().CreateCommand("UPDATE publications SET workspace_next_check_at=now() WHERE post=$1"))
      {
        retry.Parameters.AddWithValue(receiptPost);
        await retry.ExecuteNonQueryAsync();
      }
      await recovery.Recover(CancellationToken.None);
      await recovery.Recover(CancellationToken.None);
      updated = JsonNode.Parse(await first.GetStringAsync("/api/workspace"))!.AsObject();
      updatedData = updated["data"]!.AsObject();
      savedPost = updatedData["posts"]!.AsArray().First(node => node!["id"]!.ToString() == receiptPost.ToString());
      Assert.Equal("published", savedPost!["states"]!["YouTube"]!.ToString());
      Assert.Single(updatedData["events"]!.AsArray(), e => e!["post"]!.ToString() == receiptPost.ToString() && e["stage"]!.ToString() == "published");
      updatedData["posts"]!.AsArray().Remove(savedPost);
      Assert.Equal(HttpStatusCode.OK, (await first.PutAsJsonAsync("/api/workspace",
        new { account = updated["account"], revision = updated["revision"], data = updatedData })).StatusCode);
      Assert.Equal(HttpStatusCode.NoContent, (await localPublisher.PostAsJsonAsync(localRoute + "receipt", receipt)).StatusCode);
      var report = await localPublisher.GetFromJsonAsync<JsonElement>(localRoute + "report");
      Assert.Equal("public", report.GetProperty("video").GetProperty("privacy").GetString());
      var analytics = report.GetProperty("analytics");
      Assert.Equal(6, analytics.GetProperty("rows")[0][1].GetInt32());
      Assert.Equal(0, analytics.GetProperty("rows")[0][2].GetInt32());
      Assert.Equal(HttpStatusCode.NotFound,
        (await localPublisher.GetAsync(local + "/channels/UCfirst/publish/" + receiptPost + "/report")).StatusCode);
      Assert.Equal(HttpStatusCode.NotFound,
        (await localPublisher.GetAsync(local + "/channels/UCsecond/publish/" + Guid.NewGuid() + "/report")).StatusCode);
      var afterDelete = await first.GetFromJsonAsync<JsonElement>("/api/workspace");
      Assert.DoesNotContain(afterDelete.GetProperty("data").GetProperty("posts").EnumerateArray(),
        node => node.GetProperty("id").GetString() == receiptPost.ToString());
      google.ReceiptSchedule = null;
      google.ReceiptPublic = false;
      var privatePost = Guid.NewGuid();
      var privateRoute = local + "/channels/UCsecond/publish/" + privatePost + "/";
      var privateReceipt = new { receipt.profile, receipt.target, receipt.title, receipt.description,
        receipt.hashtags, date = "", privacy = "private", receipt.kids, receipt.video };
      async Task<HttpResponseMessage> StartPrivate(object status)
      {
        using var request = new HttpRequestMessage(HttpMethod.Post, privateRoute + "start")
        {
          Content = JsonContent.Create(new { snippet = new { title = receipt.title }, status, workspaceReceipt = privateReceipt })
        };
        request.Headers.Add("X-Upload-Content-Type", "video/mp4");
        request.Headers.Add("X-Upload-Content-Length", "3");
        request.Content.Headers.ContentLength = (await request.Content.ReadAsByteArrayAsync()).Length;
        return await localPublisher.SendAsync(request);
      }
      Assert.Equal(HttpStatusCode.BadRequest, (await StartPrivate(new { privacyStatus = "public", selfDeclaredMadeForKids = false })).StatusCode);
      Assert.Equal(HttpStatusCode.BadRequest, (await StartPrivate(new { privacyStatus = "private", selfDeclaredMadeForKids = false, publishAt })).StatusCode);
      Assert.Equal(HttpStatusCode.Created, (await StartPrivate(new { privacyStatus = "private", selfDeclaredMadeForKids = false })).StatusCode);
      // A public test receipt with the same video ID would be a duplicate in the simulated channel.
      // Make the fake provider return a separate ID for this private test.
      google.DirectPrivateReceipt = true;
      google.DirectUploadFinished = true;
      var privateStatus = await localPublisher.PostAsJsonAsync(privateRoute + "status", new { });
      var checkPrivate = await privateStatus.Content.ReadFromJsonAsync<JsonElement>();
      Assert.Equal("confirmed", checkPrivate.GetProperty("state").GetString());
      Assert.Equal("private", checkPrivate.GetProperty("video").GetProperty("privacy").GetString());
      Assert.Equal(JsonValueKind.Null, checkPrivate.GetProperty("video").GetProperty("publishAt").ValueKind);
      Assert.Equal(HttpStatusCode.NoContent, (await localPublisher.PostAsJsonAsync(privateRoute + "receipt", privateReceipt)).StatusCode);
      var privateWorkspace = await first.GetFromJsonAsync<JsonElement>("/api/workspace");
      var privateEntry = privateWorkspace.GetProperty("data").GetProperty("posts").EnumerateArray()
          .Single(node => node.GetProperty("id").GetGuid() == privatePost);
      Assert.Equal("sent", privateEntry.GetProperty("states").GetProperty("YouTube").GetString());
      google.DirectPrivateReceipt = false;
      google.DirectUploadFinished = false;
      Assert.Equal(HttpStatusCode.NoContent, (await first.DeleteAsync(local + "/authorize/UCsecond")).StatusCode);
      Assert.Equal(HttpStatusCode.Unauthorized, (await localPublisher.GetAsync(local + "/connection")).StatusCode);
    }
    var route = "/api/channels/UCsecond/publish/" + Guid.NewGuid() + "/";
    async Task<HttpResponseMessage> Start()
    {
      var init = new HttpRequestMessage(HttpMethod.Post, route + "start");
      init.Headers.Add("X-Upload-Content-Type", "video/mp4");
      init.Headers.Add("X-Upload-Content-Length", "3");
      init.Content = new StringContent(JsonSerializer.Serialize(new { snippet = new { title = "Test" }, status = new { privacyStatus = "private" } }), System.Text.Encoding.UTF8, "application/json");
      return await first.SendAsync(init);
    }
    var upload = await Start();
    Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
    Assert.Equal(HttpStatusCode.Conflict, (await Start()).StatusCode);
    first.DefaultRequestHeaders.Add("X-SchizoSync-Upload-Flow", "partial-202");
    var firstBlock = new ByteArrayContent([1, 2]); firstBlock.Headers.ContentRange = new(0, 1, 3);
    using var accepted = await first.PutAsync(upload.Headers.Location, firstBlock);
    Assert.Equal(HttpStatusCode.Accepted, accepted.StatusCode);
    Assert.Equal("bytes=0-1", Assert.Single(accepted.Headers.GetValues("Range")));
    using var partialStatus = await first.PostAsJsonAsync(route + "status", new { });
    Assert.Equal(HttpStatusCode.OK, partialStatus.StatusCode);
    var partial = await partialStatus.Content.ReadFromJsonAsync<JsonElement>();
    Assert.Equal("incomplete", partial.GetProperty("state").GetString());
    Assert.Equal(2, partial.GetProperty("received").GetInt64());
    var block = new ByteArrayContent([3]); block.Headers.ContentRange = new(2, 2, 3);
    Assert.Equal(HttpStatusCode.OK, (await first.PutAsync(upload.Headers.Location, block)).StatusCode);
    async Task<int> WeightedUnitsBeyondCalls()
    {
      await using var usage = db.CreateCommand($"SELECT COALESCE(units,calls)-calls FROM api_usage WHERE day={CallBudget.Today} AND category='data'");
      return Convert.ToInt32(await usage.ExecuteScalarAsync());
    }
    var beforeAttachments = await WeightedUnitsBeyondCalls();
    using var cover = new ByteArrayContent([1, 2, 3]);
    cover.Headers.ContentType = new("image/png");
    Assert.Equal(HttpStatusCode.NoContent, (await first.PostAsync(route + "cover?videoId=video1", cover)).StatusCode);
    Assert.Equal(HttpStatusCode.NoContent, (await first.PostAsync(route + "caption?videoId=video1&language=pt-BR", new StringContent("SRT"))).StatusCode);
    Assert.Equal(448, await WeightedUnitsBeyondCalls() - beforeAttachments);
    route = "/api/channels/UCsecond/publish/" + Guid.NewGuid() + "/";
    using var missingReceipt = await Start();
    Assert.Equal(HttpStatusCode.Created, missingReceipt.StatusCode);
    google.PromoteProbe = true;
    using var recovered = await first.PostAsJsonAsync(route + "status", new { });
    Assert.Equal(HttpStatusCode.OK, recovered.StatusCode);
    var confirmed = await recovered.Content.ReadFromJsonAsync<JsonElement>();
    Assert.Equal("uploaded", confirmed.GetProperty("video").GetProperty("processing").GetString());
    Assert.Contains("video2", await first.GetStringAsync("/api/youtube/upload-attempts"));
    var previousUpload = Guid.NewGuid();
    await using (var cmd = factory.Services.GetRequiredService<NpgsqlDataSource>().CreateCommand("""
      INSERT INTO publications(owner_id, channel_id, post, transfer) VALUES ($1,$2,$3,$4)
      """))
    {
      cmd.Parameters.AddWithValue(google.Owner);
      cmd.Parameters.AddWithValue("UCsecond");
      cmd.Parameters.AddWithValue(previousUpload);
      cmd.Parameters.AddWithValue(Guid.NewGuid());
      await cmd.ExecuteNonQueryAsync();
    }
    var legacyStatus = $"/api/channels/UCsecond/publish/{previousUpload}/status";
    using var needsId = await first.PostAsJsonAsync(legacyStatus, new { });
    Assert.Contains("needs_video_id", await needsId.Content.ReadAsStringAsync());
    Assert.Equal(HttpStatusCode.NotFound, (await first.PostAsJsonAsync(legacyStatus, new { videoId = "badVideo001" })).StatusCode);
    Assert.Equal(HttpStatusCode.OK, (await first.PostAsJsonAsync(legacyStatus, new { videoId = "oldVideo001" })).StatusCode);
    Assert.Contains("oldVideo001", await first.GetStringAsync("/api/youtube/upload-attempts"));
    var queueId = Guid.Empty;
    if (!external)
    {
      const string jobs = "/api/youtube/jobs/";
      google.Channel = "UC" + new string('q', 22);
      await Authorize(first, "/connect", "youtube");
      await Authorize(first, $"/api/channels/{google.Channel}/publish/authorize?captions=true", "youtube");
      var document = JsonNode.Parse(await first.GetStringAsync("/api/workspace"))!.AsObject();
      var profile = Guid.NewGuid();
      var target = Guid.NewGuid();
      document["data"]!["profiles"]!.AsArray().Add(JsonSerializer.SerializeToNode(new { id = profile, name = "Fila",
        archived = false, channels = new[] { new { id = target, name = "YouTube", network = "YouTube", archived = false } } }));
      document["data"]!["bindings"] = JsonSerializer.SerializeToNode(new[] { new { id = google.Channel, localId = target, alias = "" } });
      Assert.Equal(HttpStatusCode.OK, (await first.PutAsJsonAsync("/api/workspace", new
        { account = document["account"], revision = document["revision"], data = document["data"] })).StatusCode);

      var post = Guid.NewGuid();
      var at = DateTimeOffset.FromUnixTimeMilliseconds(DateTimeOffset.UtcNow.AddHours(2).ToUnixTimeMilliseconds());
      async Task<Guid> Stage(Guid postId)
      {
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent(JsonSerializer.Serialize(new {
          post = postId, channel = google.Channel, profile, target, language = "pt-BR",
          date = at.ToString("yyyy-MM-dd'T'HH:mm"), description = "Teste", hashtags = "",
          metadata = new { snippet = new { title = "Agendamento" }, status = new {
            privacyStatus = "private", selfDeclaredMadeForKids = false, publishAt = at } }
        })), "metadata");
        var video = new ByteArrayContent(new byte[8388609]);
        video.Headers.ContentType = new("video/mp4");
        form.Add(video, "video", "test.mp4");
        var thumbnail = new ByteArrayContent([1, 2, 3]);
        thumbnail.Headers.ContentType = new("image/png");
        form.Add(thumbnail, "cover", "test.png");
        form.Add(new StringContent("Legenda"), "srt", "test.srt");
        using var staged = await first.PostAsync(jobs, form);
        Assert.True(staged.IsSuccessStatusCode, await staged.Content.ReadAsStringAsync());
        return (await staged.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
      }
      queueId = await Stage(post);
      Assert.Equal(queueId, await Stage(post));
      var cancelled = await Stage(Guid.NewGuid());
      Assert.Equal(HttpStatusCode.NoContent, (await first.PutAsJsonAsync(jobs + cancelled + "/schedule",
          new { publishAt = (DateTimeOffset?)null })).StatusCode);
      var moved = at.AddHours(1);
      Assert.Equal(HttpStatusCode.NoContent, (await first.PutAsJsonAsync(jobs + queueId + "/schedule",
          new { publishAt = moved, date = moved.ToString("yyyy-MM-dd'T'HH:mm") })).StatusCode);
      using var receipts = await first.GetAsync(jobs);
      Assert.Contains("cancelled", await receipts.Content.ReadAsStringAsync());
      Assert.Equal(0, google.QueuedTransfers);

      google.MockQueueSchedule = true;
      google.ReceiptSchedule = moved;
      google.Revoked = true;
      foreach (var app in new[] { factory, restarted })
        await app.Services.GetServices<IHostedService>().Single(service =>
            service.GetType().Name == "YouTubeQueueWorker").StopAsync(CancellationToken.None);
      await using (var due = db.CreateCommand("UPDATE youtube_jobs SET available_at=now() WHERE id=$1"))
      {
        due.Parameters.AddWithValue(queueId);
        await due.ExecuteNonQueryAsync();
      }
      using var queueRestart = factory.WithWebHostBuilder(_ => { });
      _ = queueRestart.Services;
      async Task WaitFor(string state)
      {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await using var lookup = db.CreateCommand("SELECT state FROM youtube_jobs WHERE id=$1");
        lookup.Parameters.AddWithValue(queueId);
        try
        {
          while (await lookup.ExecuteScalarAsync(timeout.Token) as string != state)
            await Task.Delay(250, timeout.Token);
        }
        catch (OperationCanceledException) when (timeout.IsCancellationRequested)
        {
          Assert.Fail($"Fila não atingiu {state}. Estado atual: {await lookup.ExecuteScalarAsync()}.");
        }
      }
      await WaitFor("permission_required");
      Assert.Equal(0, google.QueuedTransfers);
      google.Revoked = false;
      await Authorize(first, $"/api/channels/{google.Channel}/publish/authorize?captions=true", "youtube");
      var restartedConfig = queueRestart.Services.GetRequiredService<IConfiguration>();
      var originalUploadBudget = restartedConfig["Budget:upload"];
      restartedConfig["Budget:upload"] = "0";
      Assert.Equal(HttpStatusCode.NoContent, (await first.PostAsync(jobs + queueId + "/resume", null)).StatusCode);
      await WaitFor("quota_wait");
      Assert.Equal(0, google.QueuedTransfers);
      await using (var waiting = db.CreateCommand($"""
          SELECT tries=0 AND payload IS NOT NULL AND video_id IS NULL AND
            available_at=(({CallBudget.Today}+1)::timestamp AT TIME ZONE 'America/Los_Angeles')
          FROM youtube_jobs WHERE id=$1
          """))
      {
        waiting.Parameters.AddWithValue(queueId);
        Assert.Equal(true, await waiting.ExecuteScalarAsync());
      }
      restartedConfig["Budget:upload"] = originalUploadBudget;
      await using (var readyAgain = db.CreateCommand("UPDATE youtube_jobs SET available_at=now() WHERE id=$1 AND state='quota_wait'"))
      {
        readyAgain.Parameters.AddWithValue(queueId);
        await readyAgain.ExecuteNonQueryAsync();
      }
      await WaitFor("sent");
      Assert.Contains("scheduled", await first.GetStringAsync(jobs));
      Assert.Equal(1, google.QueuedTransfers);
      Assert.Equal(8388609, google.QueuedBytes);
      Assert.Contains(post.ToString(), await first.GetStringAsync("/api/workspace"));
      var remoteTime = moved.AddHours(1);
      Assert.Equal(HttpStatusCode.NoContent, (await first.PutAsJsonAsync(jobs + queueId + "/schedule",
          new { publishAt = remoteTime, date = remoteTime.ToString("yyyy-MM-dd'T'HH:mm") })).StatusCode);
      Assert.Equal(remoteTime, google.ReceiptSchedule);
      Assert.Equal(HttpStatusCode.NoContent, (await first.PutAsJsonAsync(jobs + queueId + "/schedule",
          new { publishAt = (DateTimeOffset?)null })).StatusCode);
      Assert.Null(google.ReceiptSchedule);
      Assert.Contains("cancelled_private", await first.GetStringAsync(jobs));
      google.MockQueueSchedule = false;
      Assert.Equal(HttpStatusCode.NoContent, (await first.DeleteAsync("/api/channels/" + google.Channel)).StatusCode);
      google.Channel = "UCsecond";
      google.ReceiptSchedule = null;
    }
    first.DefaultRequestHeaders.Remove("X-SchizoSync");
    google.Revoked = true;
    Assert.Equal(HttpStatusCode.Conflict, (await first.GetAsync(stats)).StatusCode);
    using var second = Browser();
    google.Owner = Guid.NewGuid().ToString();
    await Authorize(second, "/login", "login");
    if (mediaUrl != null) Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(mediaUrl)).StatusCode);
    Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(dashboard + "channels")).StatusCode);
    Assert.Contains("false", await second.GetStringAsync(permission));
    if (multiToken != null)
    {
      second.DefaultRequestHeaders.Add("X-SchizoSync", "1");
      using var other = restarted.CreateClient(new() { BaseAddress = first.BaseAddress!, AllowAutoRedirect = false, HandleCookies = false });
      other.DefaultRequestHeaders.Add("X-SchizoSync", "1");
      using var otherGrant = await second.PostAsync("/api/extension/code?publications=true", null);
      var otherCode = (await otherGrant.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
      using var otherToken = await other.PostAsJsonAsync("/extension/v1/exchange", new { code = otherCode });
      other.DefaultRequestHeaders.Authorization = new("Bearer",
          (await otherToken.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString());
      Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(instagramReference)).StatusCode);
      Assert.Empty((await other.GetFromJsonAsync<JsonElement>(extensionDestinations)).GetProperty("destinations").EnumerateArray());
    }
    Assert.DoesNotContain("pt-BR", await second.GetStringAsync("/api/workspace"));
    Assert.Equal("[]", await second.GetStringAsync("/api/channels"));
    Assert.Equal("[]", await second.GetStringAsync("/api/youtube/jobs/"));
    Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(stats)).StatusCode);
    Assert.Equal(HttpStatusCode.Forbidden, (await first.DeleteAsync("/api/channels/UCfirst")).StatusCode);
    first.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    foreach (var id in new[] { "UCfirst", "UCsecond" })
      Assert.Equal(HttpStatusCode.NoContent, (await first.DeleteAsync("/api/channels/" + id)).StatusCode);
    Assert.Equal("[]", await first.GetStringAsync("/api/channels"));
    var sessions = await first.GetFromJsonAsync<JsonElement>("/api/sessions");
    Assert.Equal(HttpStatusCode.NoContent, (await first.DeleteAsync("/api/sessions/" + sessions[0].GetProperty("id"))).StatusCode);
    Assert.Equal(HttpStatusCode.Unauthorized, (await first.GetAsync("/api/workspace")).StatusCode);
    Assert.Equal(HttpStatusCode.Unauthorized, (await addon.GetAsync("/extension/v1/channels")).StatusCode);
  }
}
