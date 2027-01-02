using System.Net.Http.Headers;
using System.Text.Json;

public sealed class GoogleClient(HttpClient http, IConfiguration config)
{
  internal Task<HttpResponseMessage> Send(HttpRequestMessage request, CancellationToken ct) => http.SendAsync(request, ct);
  public const string TokenUrl = "https://oauth2.googleapis.com/token";

  internal async Task<JsonElement> Read(string url, string token, CancellationToken ct)
  {
    using var request = new HttpRequestMessage(HttpMethod.Get, url);
    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
    using var response = await http.SendAsync(request, ct);
    if (response is CallBudget.DailyLimitResponse) throw new CallBudget.DailyLimitException();
    response.EnsureSuccessStatusCode();
    return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
  }

  internal async Task<(string Subject, string? Email, bool Verified)> LoginIdentity(string token, CancellationToken ct)
  {
    var user = await Read("https://openidconnect.googleapis.com/v1/userinfo", token, ct);
    return (user.GetProperty("sub").GetString() ?? throw new InvalidDataException(),
        user.TryGetProperty("email", out var email) && email.ValueKind == JsonValueKind.String ? email.GetString() : null,
        user.TryGetProperty("email_verified", out var verified) && verified.ValueKind == JsonValueKind.True);
  }

  public async Task<(Channel Channel, JsonElement Statistics)> Mine(string token, CancellationToken ct)
  {
    var data = await Read("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", token, ct);
    var item = data.GetProperty("items").EnumerateArray().Single();
    var snippet = item.GetProperty("snippet");
    return (new Channel(item.GetProperty("id").GetString()!,
        snippet.GetProperty("title").GetString()!, Avatar(snippet)), item.GetProperty("statistics"));
  }

  internal static string? Avatar(JsonElement snippet) =>
      snippet.TryGetProperty("thumbnails", out var images) &&
      images.TryGetProperty("default", out var thumbnail) &&
      thumbnail.TryGetProperty("url", out var image) &&
      image.ValueKind == JsonValueKind.String ? image.GetString() : null;

  public async Task<string?> Renew(string refresh, CancellationToken ct)
  {
    using var form = new FormUrlEncodedContent(new Dictionary<string, string>
    {
      ["client_id"] = config["Google:ClientId"]!,
      ["client_secret"] = config["Google:ClientSecret"]!,
      ["grant_type"] = "refresh_token",
      ["refresh_token"] = refresh
    });
    using var response = await http.PostAsync(TokenUrl, form, ct);
    if (response.StatusCode == System.Net.HttpStatusCode.BadRequest)
    {
      var error = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
      if (error.TryGetProperty("error", out var code) && code.GetString() == "invalid_grant") return null;
    }
    response.EnsureSuccessStatusCode();
    return (await response.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("access_token").GetString() ?? throw new InvalidDataException();
  }
}
