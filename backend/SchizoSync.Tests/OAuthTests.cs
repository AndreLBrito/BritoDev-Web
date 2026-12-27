using Npgsql;
using Microsoft.Extensions.Configuration;
using System.Net;
using System.Text.Json;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Authentication.OAuth;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;

public class OAuthTests
{
  private sealed class FakeGoogle : HttpMessageHandler
  {
    public string Owner = Guid.NewGuid().ToString();
    public string Channel = "UCfirst";
    public bool Revoked;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
      if (request.RequestUri!.AbsolutePath == "/token")
      {
        var form = await request.Content!.ReadAsStringAsync(cancellationToken);
        if (form.Contains("grant_type=refresh_token"))
        {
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
          Assert.Equal("bytes 0-2/3", request.Content!.Headers.ContentRange!.ToString());
          return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { id = "video1", snippet = new { channelId = Channel }, status = new { privacyStatus = "private" } }) };
        }
        if (request.RequestUri.AbsolutePath.EndsWith("videos"))
        {
          var response = new HttpResponseMessage(HttpStatusCode.OK);
          response.Headers.Location = new Uri("https://www.googleapis.com/upload/mock");
          return response;
        }
        if (request.RequestUri.AbsolutePath.EndsWith("captions")) Assert.Contains("video1", await request.Content!.ReadAsStringAsync(cancellationToken));
        return new(HttpStatusCode.OK);
      }
      Assert.Equal("test-access", request.Headers.Authorization?.Parameter);
      if (request.RequestUri.AbsolutePath.EndsWith("/userinfo"))
        return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { sub = Owner }) };
      return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { items = new[] { new { id = Channel, snippet = new { title = "Teste" }, statistics = new { viewCount = "123" } } } }) };
    }
  }

  private static async Task Authorize(HttpClient client, string path, string scheme)
  {
    using var start = await client.GetAsync(path);
    Assert.Equal(HttpStatusCode.Redirect, start.StatusCode);
    var query = QueryHelpers.ParseQuery(start.Headers.Location!.Query);
    Assert.Equal("S256", query["code_challenge_method"]);
    if (path.Contains("authorize")) { Assert.Contains("youtube.upload", query["scope"].ToString()); Assert.Equal("offline", query["access_type"]); } else if (scheme == "youtube") Assert.Equal("offline", query["access_type"]);
    using var response = await client.GetAsync(QueryHelpers.AddQueryString("/oauth/" + scheme + "?code=test", "state", query["state"].ToString()));
    Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
    Assert.DoesNotContain("error", response.Headers.Location!.ToString());
  }

  [Fact]
  public async Task SeparatesOwnersAndChecksRenewedChannel()
  {
    var google = new FakeGoogle();
    using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
    {
      builder.UseSetting("Collection:Disabled", "true"); builder.UseSetting("Google:ClientSecret", "test-secret");
      builder.ConfigureServices(s =>
      {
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
    HttpClient Browser() => factory.CreateClient(new() { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });
    using var first = Browser();
    Assert.Equal(HttpStatusCode.Unauthorized, (await first.GetAsync("/api/channels")).StatusCode);
    await Authorize(first, "/login", "login");
    await Authorize(first, "/connect", "youtube");
    google.Channel = "UCsecond";
    await Authorize(first, "/connect", "youtube");
    var channels = await first.GetStringAsync("/api/channels");
    Assert.Contains("UCfirst", channels);
    Assert.Contains("UCsecond", channels);
    Assert.DoesNotContain("test-refresh", channels);
    const string stats = "/api/channels/UCsecond/statistics";
    Assert.Contains("123", await first.GetStringAsync(stats));
    Assert.Equal(HttpStatusCode.Conflict, (await first.GetAsync("/api/channels/UCfirst/statistics")).StatusCode);
    const string dashboard = "/api/channels/UCsecond/youtube/";
    Assert.Contains("UCsecond", await first.GetStringAsync(dashboard + "channels"));
    Assert.Equal(HttpStatusCode.BadRequest, (await first.GetAsync(dashboard + "unsupported")).StatusCode);
    Assert.Equal(HttpStatusCode.BadRequest, (await first.GetAsync(dashboard + "reports?dimensions=day&filters=channel==UCfirst")).StatusCode);
    Assert.Equal(HttpStatusCode.OK, (await first.GetAsync(dashboard + "reports?metrics=likes&startDate=2026-12-18&endDate=2026-12-24")).StatusCode);
    Assert.Equal(HttpStatusCode.BadRequest, (await first.GetAsync(dashboard + "reports?metrics=likes&startDate=2026-12-24&endDate=2026-12-18")).StatusCode);

    var workspace = await first.GetFromJsonAsync<JsonElement>("/api/workspace");
    var data = new { version = 1, active = "", profiles = Array.Empty<object>(), posts = Array.Empty<object>(), languages = new[] { "pt-BR" }, events = Array.Empty<object>() };
    Assert.False(workspace.GetProperty("admin").GetBoolean());
    Assert.Equal(HttpStatusCode.Forbidden, (await first.GetAsync("/api/usage")).StatusCode);
    var update = new { account = workspace.GetProperty("account"), revision = 0, data };
    first.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    Assert.Equal(HttpStatusCode.OK, (await first.PutAsJsonAsync("/api/workspace", update)).StatusCode);
    Assert.Equal(HttpStatusCode.Conflict, (await first.PutAsJsonAsync("/api/workspace", update)).StatusCode);
    Assert.Contains("pt-BR", await first.GetStringAsync("/api/workspace"));
    await Authorize(first, "/api/channels/UCsecond/publish/authorize?captions=true", "youtube");
    const string permission = "/api/channels/UCsecond/publish/permission?captions=true";
    Assert.Contains("true", await first.GetStringAsync(permission));
    factory.Services.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>().Remove(("publish", google.Owner, "UCsecond"));
    Assert.Contains("true", await first.GetStringAsync(permission));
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
    var block = new ByteArrayContent([1, 2, 3]); block.Headers.ContentRange = new(0, 2, 3);
    Assert.Equal(HttpStatusCode.OK, (await first.PutAsync(upload.Headers.Location, block)).StatusCode);
    Assert.Equal(HttpStatusCode.NoContent, (await first.PostAsync(route + "caption?videoId=video1&language=pt-BR", new StringContent("SRT"))).StatusCode);
    first.DefaultRequestHeaders.Remove("X-SchizoSync");
    google.Revoked = true;
    Assert.Equal(HttpStatusCode.Conflict, (await first.GetAsync(stats)).StatusCode);
    using var second = Browser();
    google.Owner = Guid.NewGuid().ToString();
    await Authorize(second, "/login", "login");
    Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(dashboard + "channels")).StatusCode);
    Assert.Contains("false", await second.GetStringAsync(permission));
    Assert.DoesNotContain("pt-BR", await second.GetStringAsync("/api/workspace"));
    Assert.Equal("[]", await second.GetStringAsync("/api/channels"));
    Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(stats)).StatusCode);
    Assert.Equal(HttpStatusCode.Forbidden, (await first.DeleteAsync("/api/channels/UCfirst")).StatusCode);
    first.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    foreach (var id in new[] { "UCfirst", "UCsecond" })
      Assert.Equal(HttpStatusCode.NoContent, (await first.DeleteAsync("/api/channels/" + id)).StatusCode);
    Assert.Equal("[]", await first.GetStringAsync("/api/channels"));
    var sessions = await first.GetFromJsonAsync<JsonElement>("/api/sessions");
    Assert.Equal(HttpStatusCode.NoContent, (await first.DeleteAsync("/api/sessions/" + sessions[0].GetProperty("id"))).StatusCode);
    Assert.Equal(HttpStatusCode.Unauthorized, (await first.GetAsync("/api/workspace")).StatusCode);
  }
}
