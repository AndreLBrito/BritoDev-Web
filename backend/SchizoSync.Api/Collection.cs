using System.Net;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;

public sealed class CallBudget(NpgsqlDataSource db, IConfiguration config) : DelegatingHandler
{
  public static int Limit(IConfiguration config, string key) => config.GetValue<int?>("Budget:" + key) ?? (key == "reports" ? 2000 : key == "upload" ? 100 : key == "public_channel" ? 60 : 6000);
  public const string Today = "(now() AT TIME ZONE 'America/Los_Angeles')::date";
  protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
  {
    var uri = request.RequestUri!;
    if (uri.Host is "www.googleapis.com" or "youtubeanalytics.googleapis.com" && (request.Method != HttpMethod.Put || uri.AbsolutePath == "/youtube/v3/videos"))
    {
      var category = uri.Host.StartsWith("youtubeanalytics.") ? "reports" : uri.AbsolutePath.StartsWith("/upload/") ? "upload" : "data";
      if (request.Options.TryGetValue(PublicChannelLookup.ChargesPublicBudget, out var publicLookup) && publicLookup &&
          !await Reserve("public_channel", ct))
        return new HttpResponseMessage(HttpStatusCode.TooManyRequests);
      if (!await Reserve(category, ct)) return new HttpResponseMessage(HttpStatusCode.TooManyRequests);
    }
    return await base.SendAsync(request, ct);
  }
  private async Task<bool> Reserve(string category, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand($"""
        INSERT INTO api_usage(day,category,calls) SELECT {Today},$1,1 WHERE $2>0
        ON CONFLICT(day,category) DO UPDATE SET calls=api_usage.calls+1 WHERE api_usage.calls<$2 RETURNING calls
        """);
    cmd.Parameters.AddWithValue(category); cmd.Parameters.AddWithValue(Limit(config, category));
    return await cmd.ExecuteScalarAsync(ct) != null;
  }

}

public sealed class Collection(IServiceScopeFactory scopes, NpgsqlDataSource db, ILogger<Collection> log) : BackgroundService
{
  protected override async Task ExecuteAsync(CancellationToken ct)
  {
    using var timer = new PeriodicTimer(TimeSpan.FromMinutes(15));
    do
    {
      try { await Collect(ct); }
      catch (Exception e) when (!ct.IsCancellationRequested) { log.LogWarning("Coleta indisponível: {Type}", e.GetType().Name); }
    } while (await timer.WaitForNextTickAsync(ct));
  }
  private async Task Collect(CancellationToken ct)
  {
    await using var clean = db.CreateCommand("DELETE FROM measurements WHERE sampled<now()-interval '30 days'");
    await clean.ExecuteNonQueryAsync(ct);
    await using var cmd = db.CreateCommand("""
        SELECT owner_id,channel_id FROM youtube_channels c WHERE NOT EXISTS
        (SELECT FROM measurements m WHERE m.owner_id=c.owner_id AND m.channel_id=c.channel_id AND video='' AND sampled>now()-interval '12 minutes')
        """);
    List<(string, string)> channels = [];
    await using (var rows = await cmd.ExecuteReaderAsync(ct))
    {
      while (await rows.ReadAsync(ct)) channels.Add((rows.GetString(0), rows.GetString(1)));
    }
    using var scope = scopes.CreateScope();
    var dashboard = scope.ServiceProvider.GetRequiredService<YouTubeDashboard>();
    foreach (var (owner, id) in channels)
    {
      try
      {
        async Task<JsonElement> Items(string resource, string query = "")
        {
          var request = new DefaultHttpContext().Request;
          if (query != "") request.QueryString = new QueryString(query);
          var response = await dashboard.Read(owner, id, resource, request.Query, ct);
          if (response is not IValueHttpResult result || (response as IStatusCodeHttpResult)?.StatusCode != 200) throw new InvalidOperationException();
          return JsonSerializer.SerializeToElement(result.Value).GetProperty("items");
        }
        var now = DateTime.UtcNow;
        var channel = (await Items("channels"))[0];
        await Sample(owner, id, "", channel.GetProperty("statistics"), now, ct);
        var list = await Items("playlistItems");
        var ids = string.Join(",", list.EnumerateArray().Select(x => x.GetProperty("contentDetails").GetProperty("videoId").GetString()));
        if (ids.Length == 0) continue;
        var videos = await Items("videos", "?id=" + ids);
        foreach (var v in videos.EnumerateArray())
          await Sample(owner, id, v.GetProperty("id").GetString()!, v.GetProperty("statistics"), now, ct);
      }
      catch (Exception e) when (!ct.IsCancellationRequested) { log.LogWarning("Falha ao atualizar canal: {Type}", e.GetType().Name); }
    }
  }
  private async Task Sample(string owner, string id, string video, JsonElement stats, DateTime time, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand("INSERT INTO measurements VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING");
    cmd.Parameters.AddWithValue(owner); cmd.Parameters.AddWithValue(id); cmd.Parameters.AddWithValue(video); cmd.Parameters.AddWithValue(time);
    foreach (var key in new[] { "viewCount", "subscriberCount", "likeCount", "commentCount" })
    {
      var hidden = key == "subscriberCount" && stats.TryGetProperty("hiddenSubscriberCount", out var h) && h.GetBoolean();
      cmd.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Bigint, !hidden && stats.TryGetProperty(key, out var value) && long.TryParse(value.ToString(), out var n) ? n : DBNull.Value);
    }
    await cmd.ExecuteNonQueryAsync(ct);
  }
  public static void Map(RouteGroupBuilder api)
  {
    api.MapGet("/channels/{id}/samples", async (string id, string? video, ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct) =>
    {
      await using var cmd = db.CreateCommand("""
            SELECT COALESCE(json_agg(json_strip_nulls(json_build_object('at',floor(extract(epoch from sampled)*1000),
            'views',views,'subs',subs,'likes',likes,'comments',comments)) ORDER BY sampled),'[]')::text
            FROM measurements WHERE owner_id=$1 AND channel_id=$2 AND video=$3 AND sampled>now()-interval '30 days'
            """);
      cmd.Parameters.AddWithValue(WorkspaceApi.Owner(user)); cmd.Parameters.AddWithValue(id); cmd.Parameters.AddWithValue(video ?? "");
      return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!, "application/json");
    });
    api.MapGet("/usage", async (ClaimsPrincipal user, NpgsqlDataSource db, IConfiguration config, CancellationToken ct) =>
    {
      await using var access = db.CreateCommand("SELECT is_admin FROM workspaces WHERE owner_id=$1");
      access.Parameters.AddWithValue(WorkspaceApi.Owner(user));
      if (await access.ExecuteScalarAsync(ct) is not true) return Results.StatusCode(403);
      await using var cmd = db.CreateCommand($"SELECT category,calls FROM api_usage WHERE day={CallBudget.Today}");
      await using var rows = await cmd.ExecuteReaderAsync(ct);
      var usage = new Dictionary<string, int>();
      while (await rows.ReadAsync(ct)) usage[rows.GetString(0)] = rows.GetInt32(1);
      return Results.Ok(new[] { "data", "reports", "upload" }.Select(key => new { key, calls = usage.GetValueOrDefault(key), limit = CallBudget.Limit(config, key) }));
    });
  }
}
