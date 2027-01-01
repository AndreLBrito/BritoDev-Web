using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Primitives;
using Npgsql;

internal static class LocalVideoReport
{
  private static readonly TimeZoneInfo Pacific = TimeZoneInfo.FindSystemTimeZoneById("America/Los_Angeles");

  internal static async Task<IResult> Read(string id, Guid post, HttpContext context, NpgsqlDataSource db,
      GoogleClient google, Channels channels, PublishingAccess access, IDataProtectionProvider protection,
      DiagnosticLog log, YouTubeDashboard dashboard, CancellationToken ct)
  {
    var owner = WorkspaceApi.Owner(context.User);
    await using var saved = db.CreateCommand("""
        SELECT COALESCE(workspace_publish_at,created) FROM publications
        WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id IS NOT NULL
        """);
    saved.Parameters.AddWithValue(owner);
    saved.Parameters.AddWithValue(id);
    saved.Parameters.AddWithValue(post);
    if (await saved.ExecuteScalarAsync(ct) is not DateTime reference) return Results.NotFound();

    var status = await PublishingRecovery.CheckForOwner(owner, id, post, new(null), db, google, channels, access, protection, log, ct);
    if (status is not IValueHttpResult { Value: PublishingRecovery.Confirmation { Video: var video } })
      return status;

    var checkedAt = DateTimeOffset.UtcNow;
    if (video.Privacy == "public" && DateTimeOffset.TryParse(video.PublishedAt, CultureInfo.InvariantCulture, DateTimeStyles.None, out var actual))
      reference = actual.UtcDateTime;
    var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(checkedAt, Pacific).DateTime);
    var first = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(reference, Pacific));
    var earliest = today.AddDays(-27);
    var start = first < earliest ? earliest : first;
    JsonElement? analytics = null;
    int? analyticsError = null;
    if (video.Privacy == "public" && start <= today)
    {
      var query = new QueryCollection(new Dictionary<string, StringValues>
      {
        ["startDate"] = start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["endDate"] = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["filters"] = "video==" + video.Id,
        ["metrics"] = "views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,subscribersGained,subscribersLost",
        ["dimensions"] = "day",
        ["sort"] = "day"
      });
      var report = await dashboard.Read(owner, id, "reports", query, ct);
      if (report is IValueHttpResult { Value: JsonElement data }) analytics = data;
      else if (report is IStatusCodeHttpResult response) analyticsError = response.StatusCode;
    }
    return Results.Ok(new { video, checkedAt, analytics, analyticsError, start, end = today });
  }
}
