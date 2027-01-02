using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;
using NpgsqlTypes;

internal static class YouTubeSchedule
{
  internal static async Task<IResult> Change(Guid job, string owner, YouTubeQueue.Schedule change,
      NpgsqlDataSource db, PublishingAccess access, GoogleClient google, CancellationToken ct)
  {
    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
    timeout.CancelAfter(TimeSpan.FromSeconds(15));
    ct = timeout.Token;
    await using var connection = await db.OpenConnectionAsync(ct);
    await using var tx = await connection.BeginTransactionAsync(ct);
    string channel, video;
    Guid post;
    DateTime old;
    await using (var select = new NpgsqlCommand("""
      SELECT channel_id,post,video_id,publish_at FROM youtube_jobs
      WHERE id=$1 AND owner_id=$2 AND state='sent' AND video_id IS NOT NULL
        AND publish_at>now()+interval '2 minutes' FOR UPDATE
      """, connection, tx))
    {
      select.Parameters.AddWithValue(job); select.Parameters.AddWithValue(owner);
      await using var rows = await select.ExecuteReaderAsync(ct);
      if (!await rows.ReadAsync(ct)) return Results.Conflict();
      (channel, post, video, old) = (rows.GetString(0), rows.GetGuid(1), rows.GetString(2), rows.GetDateTime(3));
    }

    try
    {
      var token = await access.Token(owner, channel, true, ct);
      if (token == null) return Results.Unauthorized();
      const string endpoint = "https://www.googleapis.com/youtube/v3/videos";
      var read = endpoint + "?part=snippet,status&id=" + Uri.EscapeDataString(video);
      var item = await ReadOwnPrivateVideo(google, read, token, video, channel, ct);
      if (!item.HasValue) return Results.Conflict();
      var status = item.Value.GetProperty("status");
      var expected = change.PublishAt?.UtcDateTime;
      if (ReadSchedule(status) != expected)
      {
        // Preserve a schedule edited directly in Studio and refuse a change close to publication.
        if (ReadSchedule(status) != old || old <= DateTime.UtcNow.AddMinutes(2)) return Results.Conflict();
        var settings = new Dictionary<string, JsonElement>();
        foreach (var field in new[] { "privacyStatus", "selfDeclaredMadeForKids", "license",
            "embeddable", "publicStatsViewable", "containsSyntheticMedia" })
          if (status.TryGetProperty(field, out var value)) settings[field] = value;
        if (change.PublishAt.HasValue) settings["publishAt"] = JsonSerializer.SerializeToElement(change.PublishAt.Value.UtcDateTime);
        using var update = new HttpRequestMessage(HttpMethod.Put, endpoint + "?part=status")
        {
          Content = JsonContent.Create(new { id = video, status = settings })
        };
        update.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (item.Value.TryGetProperty("etag", out var etag) && etag.ValueKind == JsonValueKind.String)
          update.Headers.TryAddWithoutValidation("If-Match", etag.GetString());
        using var response = await google.Send(update, ct);
        if (response is CallBudget.DailyLimitResponse) return CallBudget.Exhausted();
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) return Results.Unauthorized();
        if (!response.IsSuccessStatusCode) return Results.StatusCode(502);
        var updated = await ReadOwnPrivateVideo(google, read, token, video, channel, ct);
        if (!updated.HasValue || ReadSchedule(updated.Value.GetProperty("status")) != expected)
          return Results.Conflict(new { code = "schedule_unconfirmed" });
      }
      await using (var save = new NpgsqlCommand("""
        UPDATE youtube_jobs SET publish_at=$2,state=CASE WHEN $2 IS NULL THEN 'cancelled_private' ELSE 'sent' END,
          updated=now() WHERE id=$1
        """, connection, tx))
      {
        save.Parameters.AddWithValue(job);
        save.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)expected ?? DBNull.Value);
        await save.ExecuteNonQueryAsync(ct);
      }
      await using (var track = new NpgsqlCommand("""
        UPDATE publications SET workspace_publish_at=$1,workspace_next_check_at=$1
          WHERE owner_id=$2 AND channel_id=$3 AND post=$4 AND video_id=$5
        """, connection, tx))
      {
        track.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)expected ?? DBNull.Value);
        track.Parameters.AddWithValue(owner); track.Parameters.AddWithValue(channel); track.Parameters.AddWithValue(post);
        track.Parameters.AddWithValue(video);
        await track.ExecuteNonQueryAsync(ct);
      }
      await UpdateWorkspace(connection, tx, owner, post, change.Date, video, expected, ct);
      await tx.CommitAsync(ct);
      return Results.NoContent();
    }
    catch (CallBudget.DailyLimitException) { return CallBudget.Exhausted(); }
    catch (HttpRequestException ex) when (ex.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
    { return Results.Unauthorized(); }
    catch (HttpRequestException) { return Results.StatusCode(502); }
  }

  private static DateTime? ReadSchedule(JsonElement status) =>
    status.TryGetProperty("publishAt", out var field) && field.ValueKind == JsonValueKind.String && field.TryGetDateTimeOffset(out var date)
      ? date.UtcDateTime : null;

  private static async Task<JsonElement?> ReadOwnPrivateVideo(GoogleClient google, string url, string token, string video,
      string channel, CancellationToken ct)
  {
    var items = (await google.Read(url, token, ct)).GetProperty("items");
    if (items.GetArrayLength() != 1) return null;
    var item = items[0];
    return item.GetProperty("id").GetString() == video && item.GetProperty("snippet").GetProperty("channelId").GetString() == channel &&
      item.GetProperty("status").GetProperty("privacyStatus").GetString() == "private" ? item : null;
  }

  private static async Task UpdateWorkspace(NpgsqlConnection connection, NpgsqlTransaction tx, string owner, Guid post,
      string? date, string video, DateTime? publishAt, CancellationToken ct)
  {
    await using var load = new NpgsqlCommand("SELECT document::text FROM workspaces WHERE owner_id=$1 FOR UPDATE", connection, tx);
    load.Parameters.AddWithValue(owner);
    if (await load.ExecuteScalarAsync(ct) is not string raw || JsonNode.Parse(raw) is not JsonObject workspace ||
        workspace["posts"] is not JsonArray posts || workspace["events"] is not JsonArray events) return;
    var key = post.ToString();
    var item = posts.OfType<JsonObject>().FirstOrDefault(p => p["id"]?.ToString() == key);
    if (item?["states"] is not JsonObject states || item["plan"]?["redes"]?["YouTube"] is not JsonObject settings) return;
    var at = DateTime.UtcNow.ToString("O");
    var state = publishAt.HasValue ? "scheduled" : "sent";
    states["YouTube"] = state;
    settings["data"] = publishAt.HasValue ? date : "";
    item["updated"] = at;
    var latest = events.OfType<JsonObject>().FirstOrDefault(e => e["post"]?.ToString() == key && e["network"]?.ToString() == "YouTube");
    if (latest?.DeepClone() is JsonObject next)
    {
      next["at"] = at;
      next["stage"] = state;
      next["note"] = video + " · " + (publishAt?.ToString("O") ?? "Agendamento cancelado. Vídeo privado.");
      events.Insert(0, next);
    }
    await using var save = new NpgsqlCommand("UPDATE workspaces SET document=$2,revision=revision+1,updated=now() WHERE owner_id=$1", connection, tx);
    save.Parameters.AddWithValue(owner); save.Parameters.AddWithValue(NpgsqlDbType.Jsonb, workspace.ToJsonString());
    await save.ExecuteNonQueryAsync(ct);
  }
}
