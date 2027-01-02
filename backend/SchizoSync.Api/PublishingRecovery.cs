using System.Net;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Npgsql;

public static class PublishingRecovery
{
  private sealed record Attempt(Guid Post, string Channel, string ChannelTitle, string? Title, DateTime Created, string? VideoId);
  internal sealed record CheckInput(string? VideoId);
  internal sealed record Incomplete(string State, long? Received, long Total, Guid Transfer);
  internal sealed record ProbeState(string State);
  internal sealed record Confirmation(string State, VideoInfo Video);
  internal sealed record VideoInfo(string Id, string Title, string Privacy, string Processing, string? PublishAt,
      string? PublishedAt, bool? Captions, long? Views, long? Likes, long? Comments);

  public static void Map(RouteGroupBuilder api)
  {
    api.MapGet("/youtube/upload-attempts", List);
    api.MapPost("/channels/{id}/publish/{post:guid}/status", Check);
  }

  private static async Task<IResult> List(ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand("""
      SELECT p.post, p.channel_id, c.title, p.title, p.created, p.video_id
      FROM publications p JOIN youtube_channels c USING (owner_id, channel_id)
      WHERE p.owner_id=$1 ORDER BY p.created DESC LIMIT 20
      """);
    cmd.Parameters.AddWithValue(WorkspaceApi.Owner(user));
    await using var rows = await cmd.ExecuteReaderAsync(ct);
    var attempts = new List<Attempt>();
    while (await rows.ReadAsync(ct))
      attempts.Add(new(rows.GetGuid(0), rows.GetString(1), rows.GetString(2), rows.IsDBNull(3) ? null : rows.GetString(3), rows.GetDateTime(4), rows.IsDBNull(5) ? null : rows.GetString(5)));
    return Results.Ok(attempts);
  }

  internal static Task<IResult> Check(string id, Guid post, CheckInput input, ClaimsPrincipal user, NpgsqlDataSource db,
      GoogleClient google, Channels channels, PublishingAccess access, IDataProtectionProvider protection, DiagnosticLog log, CancellationToken ct)
    => CheckForOwner(WorkspaceApi.Owner(user), id, post, input, db, google, channels, access, protection, log, ct);

  internal static async Task<IResult> CheckForOwner(string owner, string id, Guid post, CheckInput input, NpgsqlDataSource db,
      GoogleClient google, Channels channels, PublishingAccess access, IDataProtectionProvider protection, DiagnosticLog log, CancellationToken ct)
  {
    var requested = input.VideoId;
    if (requested != null && !Regex.IsMatch(requested, @"\A[A-Za-z0-9_-]{11}\z")) return Results.BadRequest();
    string? saved;
    string? destination;
    long? bytes;
    Guid transfer;
    await using (var cmd = Command(db, owner, id, post, "SELECT video_id,destination,total_bytes,transfer FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3"))
    await using (var rows = await cmd.ExecuteReaderAsync(ct))
    {
      if (!await rows.ReadAsync(ct)) return Results.NotFound();
      saved = rows.IsDBNull(0) ? null : rows.GetString(0);
      destination = rows.IsDBNull(1) ? null : rows.GetString(1);
      bytes = rows.IsDBNull(2) ? null : rows.GetInt64(2);
      transfer = rows.GetGuid(3);
    }
    if (saved != null && requested != null && saved != requested) return Results.Conflict();
    if (saved == null && requested == null && (destination == null || bytes is null or <= 0))
      return Results.Ok(new ProbeState("needs_video_id"));

    VideoInfo? video;
    try
    {
      if ((saved ?? requested) is { } videoId)
      {
        var refresh = await channels.Read(owner, id, ct);
        var token = refresh == null ? null : await google.Renew(refresh, ct);
        if (token == null) return Results.Ok(new ProbeState("permission_required"));
        var data = await google.Read("https://www.googleapis.com/youtube/v3/videos?part=snippet,status,contentDetails,statistics&id=" + Uri.EscapeDataString(videoId), token, ct);
        var items = data.GetProperty("items");
        video = items.GetArrayLength() == 1 ? ReadVideo(items[0], id) : null;
        if (video?.Id != videoId) return Results.NotFound();
      }
      else
      {
        var token = await access.Token(owner, id, false, ct);
        if (token == null) return Results.Ok(new ProbeState("permission_required"));
        var url = protection.CreateProtector("upload.v1", owner, id, post.ToString()).Unprotect(destination!);
        using var request = new HttpRequestMessage(HttpMethod.Put, url) { Content = new ByteArrayContent([]) };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Content.Headers.ContentRange = new ContentRangeHeaderValue(bytes!.Value);
        using var response = await google.Send(request, ct);
        if ((int)response.StatusCode == 308)
        {
          var range = response.Headers.TryGetValues("Range", out var ranges) ? ranges.FirstOrDefault() : null;
          var match = Regex.Match(range ?? "", @"\Abytes=0-(\d+)\z", RegexOptions.IgnoreCase);
          long? received = match.Success && long.TryParse(match.Groups[1].Value, out var last) && last < bytes ? last + 1 : range == null ? 0 : null;
          return Results.Ok(new Incomplete("incomplete", received, bytes.Value, transfer));
        }
        if (response.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound)
          return Results.Ok(new ProbeState("expired"));
        if (response is CallBudget.DailyLimitResponse) return CallBudget.Exhausted();
        response.EnsureSuccessStatusCode();
        video = ReadVideo(await response.Content.ReadFromJsonAsync<JsonElement>(ct), id);
        if (video == null) return Results.StatusCode(502);
      }
    }
    catch (CallBudget.DailyLimitException) { return CallBudget.Exhausted(); }
    catch (CryptographicException) { return Results.Ok(new ProbeState("permission_required")); }
    catch (HttpRequestException e) when (e.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
    { return Results.Ok(new ProbeState("permission_required")); }
    catch (HttpRequestException) { return Results.StatusCode(502); }

    if (saved == null)
    {
      await using var confirm = Command(db, owner, id, post, """
        UPDATE publications p SET video_id=$4, destination=NULL, title=COALESCE(p.title,$6)
        WHERE p.owner_id=$1 AND p.channel_id=$2 AND p.post=$3 AND p.transfer=$5
          AND (p.video_id IS NULL OR p.video_id=$4)
          AND NOT EXISTS(SELECT 1 FROM publications other WHERE other.owner_id=$1 AND other.channel_id=$2 AND other.video_id=$4 AND other.post<>$3)
        """);
      confirm.Parameters.AddWithValue(video!.Id);
      confirm.Parameters.AddWithValue(transfer);
      confirm.Parameters.AddWithValue(video.Title);
      if (await confirm.ExecuteNonQueryAsync(ct) != 1) return Results.Conflict();
      log.Write("api", "youtube.publish.verify", "reconciled");
    }
    return Results.Ok(new Confirmation("confirmed", video));
  }

  private static VideoInfo? ReadVideo(JsonElement result, string channel)
  {
    if (!result.TryGetProperty("snippet", out var snippet) || snippet.GetProperty("channelId").GetString() != channel ||
        !result.TryGetProperty("id", out var id) || string.IsNullOrEmpty(id.GetString()) ||
        !result.TryGetProperty("status", out var status)) return null;
    var details = result.TryGetProperty("contentDetails", out var content) ? content : default;
    var stats = result.TryGetProperty("statistics", out var statistics) ? statistics : default;
    return new(id.GetString()!, Text(snippet, "title") ?? "", Text(status, "privacyStatus") ?? "",
        Text(status, "uploadStatus") ?? "", Text(status, "publishAt"), Text(snippet, "publishedAt"),
        bool.TryParse(Text(details, "caption"), out var captions) ? captions : null,
        Count(stats, "viewCount"), Count(stats, "likeCount"), Count(stats, "commentCount"));
  }

  private static string? Text(JsonElement obj, string name) =>
      obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(name, out var value) &&
      value.ValueKind == JsonValueKind.String ? value.GetString() : null;

  private static long? Count(JsonElement obj, string name) =>
      long.TryParse(Text(obj, name), System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture,
          out var value) ? value : null;

  private static NpgsqlCommand Command(NpgsqlDataSource db, string owner, string channel, Guid post, string sql)
  {
    var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue(owner);
    cmd.Parameters.AddWithValue(channel);
    cmd.Parameters.AddWithValue(post);
    return cmd;
  }
}
