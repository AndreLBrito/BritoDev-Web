using System.Net;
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
    if (scheme == "youtube") Assert.Equal("offline", query["access_type"]);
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
      builder.UseSetting("Google:ClientSecret", "test-secret");
      builder.ConfigureServices(s =>
      {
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
    google.Revoked = true;
    Assert.Equal(HttpStatusCode.Conflict, (await first.GetAsync(stats)).StatusCode);
    using var second = Browser();
    google.Owner = Guid.NewGuid().ToString();
    await Authorize(second, "/login", "login");
    Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(dashboard + "channels")).StatusCode);
    Assert.Equal("[]", await second.GetStringAsync("/api/channels"));
    Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(stats)).StatusCode);
    Assert.Equal(HttpStatusCode.Forbidden, (await first.DeleteAsync("/api/channels/UCfirst")).StatusCode);
    first.DefaultRequestHeaders.Add("X-SchizoSync", "1");
    foreach (var id in new[] { "UCfirst", "UCsecond" })
      Assert.Equal(HttpStatusCode.NoContent, (await first.DeleteAsync("/api/channels/" + id)).StatusCode);
    Assert.Equal("[]", await first.GetStringAsync("/api/channels"));
  }
}
