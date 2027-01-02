using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Caching.Memory;

public sealed class YouTubeDashboard(Channels store, GoogleClient google, IMemoryCache cache)
{
  private const string Data = "https://www.googleapis.com/youtube/v3/";
  private record Access(string Token, JsonElement Identity, Guid Version);
  private static string? Target(string resource, string id, IQueryCollection query, JsonElement channel)
  {
    var fields = new SortedDictionary<string, string?>(
        query.ToDictionary(x => x.Key, x => (string?)x.Value.ToString()), StringComparer.Ordinal);
    bool Only(params string[] names) => fields.Keys.All(names.Contains);
    switch (resource)
    {
      case "playlistItems" when Only("part", "playlistId", "maxResults", "pageToken"):
        fields["playlistId"] = channel.GetProperty("contentDetails").GetProperty("relatedPlaylists").GetProperty("uploads").GetString();
        fields["part"] = "contentDetails";
        fields["maxResults"] = "50";
        return QueryHelpers.AddQueryString(Data + resource, fields);
      case "videos" when Only("part", "id") && Regex.IsMatch(query["id"].ToString(), @"^[\w-]{1,32}(,[\w-]{1,32}){0,49}$"):
        fields["part"] = "snippet,contentDetails,statistics,status";
        return QueryHelpers.AddQueryString(Data + resource, fields);
      case "reports" when Only("ids", "startDate", "endDate", "dimensions", "metrics", "sort", "filters", "maxResults"):
        if (fields.ContainsKey("dimensions") && fields["dimensions"] is not ("day" or "country" or "deviceType" or "insightTrafficSourceType")) return null;
        if (fields.TryGetValue("filters", out var filter) && !Regex.IsMatch(filter!, @"^video==[\w-]{1,32}$")) return null;
        if (!fields.ContainsKey("dimensions") && (fields.ContainsKey("sort") || fields.ContainsKey("maxResults") ||
            !DateOnly.TryParseExact(fields.GetValueOrDefault("startDate"), "yyyy-MM-dd", out var start) ||
            !DateOnly.TryParseExact(fields.GetValueOrDefault("endDate"), "yyyy-MM-dd", out var end) ||
            end.DayNumber - start.DayNumber is < 0 or >= 365)) return null;
        fields["ids"] = "channel==" + id;
        return QueryHelpers.AddQueryString("https://youtubeanalytics.googleapis.com/v2/reports", fields);
      default: return null;
    }
  }

  public async Task<bool> RestoreAvatars(string owner, IReadOnlyList<Channel> channels, CancellationToken ct)
  {
    if (channels.Count == 0) return false;
    var key = (owner, "extension-avatar-lookup");
    if (cache.TryGetValue(key, out _)) return false;
    cache.Set(key, true, TimeSpan.FromMinutes(30));

    try
    {
      var source = channels[0].Id;
      var token = cache.TryGetValue<Access>((owner, source), out var access) && access is not null
        ? access.Token
        : await store.Read(owner, source, ct) is { } refresh ? await google.Renew(refresh, ct) : null;
      if (token is null) return false;
      var ids = channels.Select(channel => channel.Id).ToHashSet(StringComparer.Ordinal);
      var url = QueryHelpers.AddQueryString(Data + "channels", new Dictionary<string, string?>
      {
        ["part"] = "snippet",
        ["id"] = string.Join(",", ids),
        ["fields"] = "items(id,snippet(thumbnails(default(url))))"
      });
      var result = await google.Read(url, token, ct);
      if (!result.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) return false;
      var updated = false;
      foreach (var item in items.EnumerateArray())
        if (item.TryGetProperty("id", out var idValue) && idValue.GetString() is { } id && ids.Contains(id) &&
            item.TryGetProperty("snippet", out var snippet) && GoogleClient.Avatar(snippet) is { } avatar)
        {
          await store.RememberAvatar(owner, id, avatar, ct);
          updated = true;
        }
      return updated;
    }
    catch (HttpRequestException) { return false; }
    catch (CryptographicException) { return false; }
  }

  public async Task<IResult> Read(string owner, string id, string resource, IQueryCollection query, CancellationToken ct)
  {
    var key = (owner, id);
    for (var attempt = 0; ; attempt++)
    {
      var usedCache = false;
      try
      {
        var refresh = await store.Read(owner, id, ct);
        if (refresh == null) return Results.NotFound();
        if (!cache.TryGetValue<Access>(key, out var access) || access is null)
        {
          var token = await google.Renew(refresh, ct);
          if (token == null) return Results.Conflict(new { code = "reconnect" });
          var identity = await google.Read(Data + "channels?part=snippet,contentDetails,statistics&mine=true", token, ct);
          var items = identity.GetProperty("items");
          if (items.GetArrayLength() != 1 || items[0].GetProperty("id").GetString() != id)
            return Results.Conflict(new { code = "channel_mismatch" });
          if (GoogleClient.Avatar(items[0].GetProperty("snippet")) is { } avatar)
            await store.RememberAvatar(owner, id, avatar, ct);
          access = new Access(token, identity, Guid.NewGuid());
          cache.Set(key, access, TimeSpan.FromMinutes(10));
        }
        else usedCache = true;
        if (resource == "channels") return Results.Ok(access.Identity);
        var url = Target(resource, id, query, access.Identity.GetProperty("items")[0]);
        if (url == null) return Results.BadRequest();
        // A renewed connection gets a fresh cache even when the owner and channel IDs stay the same.
        var responseKey = (owner, id, access.Version, url);
        if (cache.TryGetValue<JsonElement>(responseKey, out var cached)) return Results.Ok(cached);
        var result = await google.Read(url, access.Token, ct);
        if (resource == "videos")
          result = JsonSerializer.SerializeToElement(new
          {
            items = result.GetProperty("items").EnumerateArray()
              .Where(v => v.GetProperty("snippet").GetProperty("channelId").GetString() == id).ToArray()
          });
        var ttl = resource == "reports" ? TimeSpan.FromMinutes(10) : TimeSpan.FromSeconds(90);
        cache.Set(responseKey, result, ttl);
        return Results.Ok(result);
      }
      catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.Unauthorized)
      {
        cache.Remove(key);
        if (usedCache && attempt == 0) continue;
        return Results.StatusCode(502);
      }
      catch (CryptographicException) { return Results.Conflict(new { code = "grant_unreadable" }); }
      catch (HttpRequestException e) when (e.StatusCode == HttpStatusCode.TooManyRequests) { return Results.StatusCode(429); }
      catch (HttpRequestException) { return Results.StatusCode(502); }
    }
  }
}
