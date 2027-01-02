using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;
using Npgsql;
using NpgsqlTypes;

internal sealed class YouTubeQueue(IConfiguration config, IWebHostEnvironment environment)
{
  internal sealed record Input(Guid Post, string Channel, Guid Profile, Guid Target, JsonElement Metadata,
      string Language, string Date, string Description, string Hashtags, string? Timezone, Dictionary<string, string>? Paths);
  internal sealed record Schedule(DateTimeOffset? PublishAt, string? Date);
  internal sealed record Media(string Type, long Bytes, string Name);
  internal sealed record Payload(Input Input, Media Video, Media? Cover, Media? Srt);

  internal const long MaxVideo = 2L * 1024 * 1024 * 1024;
  internal const long MaxSrt = 100L * 1024 * 1024;
  private const long MaxCover = 2 * 1024 * 1024;
  private const long MaxRequest = MaxVideo + MaxSrt + MaxCover + 256 * 1024;
  private readonly string root = Path.GetFullPath(config["PublishingQueue:Path"] ?? ".schizosync-queue", environment.ContentRootPath);
  internal string Folder(Guid job) => Path.Combine(root, job.ToString("N"));
  internal void Remove(Guid job)
  {
    try { Directory.Delete(Folder(job), true); }
    catch (DirectoryNotFoundException) { }
  }

  private DateTime nextCleanup;
  internal async Task RemoveOrphans(NpgsqlConnection connection, CancellationToken ct)
  {
    if (nextCleanup > DateTime.UtcNow || !Directory.Exists(root)) return;
    nextCleanup = DateTime.UtcNow.AddHours(1);
    foreach (var path in Directory.EnumerateDirectories(root))
    {
      if (!Guid.TryParseExact(Path.GetFileName(path), "N", out var job) ||
          Directory.GetLastWriteTimeUtc(path) > DateTime.UtcNow.AddDays(-1)) continue;
      await using var exists = new NpgsqlCommand("SELECT 1 FROM youtube_jobs WHERE id=$1 AND payload IS NOT NULL", connection);
      exists.Parameters.AddWithValue(job);
      if (await exists.ExecuteScalarAsync(ct) == null) Remove(job);
    }
  }

  internal static async Task Initialize(NpgsqlDataSource db)
  {
    await using var sql = db.CreateCommand("""
      CREATE TABLE IF NOT EXISTS youtube_jobs (
        id uuid PRIMARY KEY, owner_id text NOT NULL, channel_id text NOT NULL, post uuid NOT NULL,
        title text NOT NULL, payload jsonb, publish_at timestamptz, video_id text,
        state text NOT NULL DEFAULT 'queued', tries integer NOT NULL DEFAULT 0,
        available_at timestamptz NOT NULL DEFAULT now(), created timestamptz NOT NULL DEFAULT now(),
        updated timestamptz NOT NULL DEFAULT now(), cover_done boolean NOT NULL DEFAULT false,
        srt_done boolean NOT NULL DEFAULT false, UNIQUE(owner_id,channel_id,post)
      );
      ALTER TABLE youtube_jobs ADD COLUMN IF NOT EXISTS timezone text;
      CREATE INDEX IF NOT EXISTS youtube_jobs_due ON youtube_jobs (available_at) WHERE state IN ('queued','working','quota_wait');
      """);
    await sql.ExecuteNonQueryAsync();
  }

  internal static void Map(RouteGroupBuilder api, bool enabled)
  {
    var routes = api.MapGroup("/youtube/jobs");
    routes.MapGet("/", List);
    if (!enabled) return;
    routes.MapPost("/", Stage);
    routes.MapPut("/{job:guid}/schedule", ChangeSchedule);
    routes.MapPost("/{job:guid}/resume", Resume);
  }

  private static async Task<IResult> List(ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct)
  {
    await using var sql = db.CreateCommand("""
      SELECT j.id,j.post,j.channel_id,j.title,CASE
        WHEN j.state='sent' AND p.workspace_registered AND p.workspace_publish_at IS NOT NULL
          THEN CASE WHEN p.workspace_next_check_at IS NULL THEN 'published' ELSE 'scheduled' END
        ELSE j.state END,j.publish_at,COALESCE(j.video_id,p.video_id),j.updated,
        COALESCE(j.payload->'srt' <> 'null'::jsonb,false),
        (j.publish_at IS NOT NULL),j.timezone,
        (p.post IS NULL AND j.state IN ('queued','permission_required','late','approval_required','quota_wait')) OR
          (j.state='sent' AND j.video_id IS NOT NULL AND j.publish_at>now()+interval '2 minutes')
      FROM youtube_jobs j LEFT JOIN publications p ON
        (p.owner_id,p.channel_id,p.post)=(j.owner_id,j.channel_id,j.post)
      WHERE j.owner_id=$1 ORDER BY j.created DESC LIMIT 100
      """);
    sql.Parameters.AddWithValue(WorkspaceApi.Owner(user));
    var jobs = new List<object>();
    await using var rows = await sql.ExecuteReaderAsync(ct);
    while (await rows.ReadAsync(ct))
      jobs.Add(new
      {
        id = rows.GetGuid(0), post = rows.GetGuid(1), channel = rows.GetString(2), title = rows.GetString(3),
        state = rows.GetString(4), publishAt = rows.IsDBNull(5) ? (DateTime?)null : rows.GetDateTime(5),
        videoId = rows.IsDBNull(6) ? null : rows.GetString(6), updated = rows.GetDateTime(7),
        captions = rows.GetBoolean(8), scheduled = rows.GetBoolean(9),
        timezone = rows.IsDBNull(10) ? null : rows.GetString(10), editable = rows.GetBoolean(11)
      });
    return Results.Ok(jobs);
  }

  private static async Task<IResult> Stage(HttpContext context, YouTubeQueue queue, NpgsqlDataSource db,
      PublishingAccess access, DiagnosticLog log, YouTubeReleasePolicy release, CancellationToken ct)
  {
    var request = context.Request;
    if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
      size.MaxRequestBodySize = MaxRequest;
    if (!MediaTypeHeaderValue.TryParse(request.ContentType, out var type) ||
        !type.MediaType.Equals("multipart/form-data", StringComparison.OrdinalIgnoreCase) ||
        HeaderUtilities.RemoveQuotes(type.Boundary).Value is not { Length: > 0 and <= 128 } boundary)
      return Results.BadRequest();
    var reader = new MultipartReader(boundary, request.Body) { BodyLengthLimit = 65536 };
    var job = Guid.NewGuid();
    var owner = WorkspaceApi.Owner(context.User);
    var retained = false;
    try
    {
      var section = await reader.ReadNextSectionAsync(ct);
      if (section == null || Name(section) != "metadata") return Results.BadRequest();
      var input = await JsonSerializer.DeserializeAsync<Input>(section.Body, PublicationWorkspace.Json, ct);
      if (input == null || !Valid(input, out var title, out var publishAt)) return Results.BadRequest();
      if (release.PrivateOnly && !YouTubeReleasePolicy.IsPrivateUpload(input.Metadata.GetProperty("status")))
        return YouTubeReleasePolicy.ApprovalRequired();
      if (!await PublicationWorkspace.HasBoundDestination(owner, input.Channel, input.Profile, input.Target, db, ct))
        return Results.Conflict(new { code = "destination_unavailable" });
      // Serialize requests touching the same publication without holding a transaction during the upload.
      await using var connection = await db.OpenConnectionAsync(ct);
      await using var guard = new NpgsqlCommand("SELECT pg_try_advisory_lock(hashtextextended($1,17))", connection);
      guard.Parameters.AddWithValue(owner + "/" + input.Channel + "/" + input.Post);
      if (await guard.ExecuteScalarAsync(ct) is not true) return Results.Conflict();
      await using var existing = new NpgsqlCommand("""
        SELECT id FROM youtube_jobs WHERE owner_id=$1 AND channel_id=$2 AND post=$3
        """, connection);
      existing.Parameters.AddWithValue(owner); existing.Parameters.AddWithValue(input.Channel); existing.Parameters.AddWithValue(input.Post);
      if (await existing.ExecuteScalarAsync(ct) is Guid previous)
        return Results.Ok(new { id = previous });
      if (await access.Token(owner, input.Channel, publishAt != null, ct) == null) return Results.Unauthorized();

      if (OperatingSystem.IsWindows()) Directory.CreateDirectory(queue.Folder(job));
      else Directory.CreateDirectory(queue.Folder(job), UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
      var parts = new Dictionary<string, Media>();
      reader.BodyLengthLimit = MaxVideo;
      while ((section = await reader.ReadNextSectionAsync(ct)) != null)
      {
        var kind = Name(section);
        if (kind is not ("video" or "cover" or "srt") || parts.ContainsKey(kind)) return Results.BadRequest();
        if (!ContentDispositionHeaderValue.TryParse(section.ContentDisposition, out var disposition)) return Results.BadRequest();
        var filename = Path.GetFileName(HeaderUtilities.RemoveQuotes(disposition.FileNameStar.HasValue ? disposition.FileNameStar : disposition.FileName).Value ?? "");
        if (filename.Length is 0 or > 255 || filename.Any(char.IsControl)) return Results.BadRequest();
        var contentType = section.ContentType ?? "application/octet-stream";
        if (kind == "video" && !Regex.IsMatch(contentType, @"\Avideo/[a-zA-Z0-9.+-]+\z") ||
            kind == "cover" && contentType is not ("image/png" or "image/jpeg")) return Results.BadRequest();
        var limit = kind switch { "video" => MaxVideo, "cover" => MaxCover, _ => MaxSrt };
        await using var file = new FileStream(Path.Combine(queue.Folder(job), kind), FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, true);
        var buffer = new byte[65536];
        int read;
        while ((read = await section.Body.ReadAsync(buffer, ct)) > 0)
        {
          if (file.Position + read > limit) return Results.StatusCode(413);
          await file.WriteAsync(buffer.AsMemory(0, read), ct);
        }
        if (file.Position == 0) return Results.BadRequest();
        file.Flush(flushToDisk: true);
        parts.Add(kind, new(contentType, file.Position, filename));
      }
      if (!parts.TryGetValue("video", out var video)) return Results.BadRequest();
      if (parts.ContainsKey("srt") && await access.Token(owner, input.Channel, true, ct) == null)
        return Results.Unauthorized();
      await using var sql = new NpgsqlCommand("""
        INSERT INTO youtube_jobs(id,owner_id,channel_id,post,title,payload,publish_at,available_at,timezone)
        SELECT $1,$2,$3,$4,$5,$6,$7,COALESCE(GREATEST(now(),$7-interval '30 minutes'),now()),$8
        WHERE NOT EXISTS (SELECT 1 FROM publications WHERE owner_id=$2 AND channel_id=$3 AND post=$4)
          AND ($7 IS NULL OR $7>now()+interval '1 minute')
        """, connection);
      sql.Parameters.AddWithValue(job); sql.Parameters.AddWithValue(owner); sql.Parameters.AddWithValue(input.Channel);
      sql.Parameters.AddWithValue(input.Post); sql.Parameters.AddWithValue(title);
      sql.Parameters.AddWithValue(NpgsqlDbType.Jsonb, JsonSerializer.Serialize(new Payload(input, video, parts.GetValueOrDefault("cover"),
          parts.GetValueOrDefault("srt")), PublicationWorkspace.Json));
      sql.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)publishAt?.UtcDateTime ?? DBNull.Value);
      sql.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)input.Timezone ?? DBNull.Value);
      // A client disconnect during commit must not remove media a worker can already see.
      retained = true;
      if (await sql.ExecuteNonQueryAsync(CancellationToken.None) != 1)
      {
        retained = false;
        return Results.Conflict(new { code = "upload_exists_or_schedule_elapsed" });
      }
      log.Write("api", "youtube.publish.queue", "staged", 202, context.TraceIdentifier);
      return Results.Accepted("/api/youtube/jobs/", new { id = job });
    }
    catch (Exception e) when (e is JsonException or InvalidDataException) { return Results.BadRequest(); }
    finally { if (!retained) queue.Remove(job); }
  }

  private static string? Name(MultipartSection section) =>
    ContentDispositionHeaderValue.TryParse(section.ContentDisposition, out var value) ? HeaderUtilities.RemoveQuotes(value.Name).Value : null;

  private static bool Valid(Input input, out string title, out DateTimeOffset? publishAt)
  {
    title = "";
    publishAt = null;
    if (input.Post == Guid.Empty || input.Profile == Guid.Empty || input.Target == Guid.Empty ||
        !Regex.IsMatch(input.Channel ?? "", @"\AUC[A-Za-z0-9_-]{22}\z") ||
        !Regex.IsMatch(input.Language ?? "", @"\A[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*\z") ||
        input.Description is not { Length: <= 5000 } || input.Hashtags is not { Length: <= 5000 } ||
        input.Date is not { Length: <= 32 } || input.Timezone?.Length > 100 || !PublicationWorkspace.ValidPaths(input.Paths) || input.Metadata.ValueKind != JsonValueKind.Object ||
        !input.Metadata.TryGetProperty("snippet", out var snippet) || snippet.ValueKind != JsonValueKind.Object ||
        !snippet.TryGetProperty("title", out var name) || name.ValueKind != JsonValueKind.String ||
        name.GetString()?.Trim() is not { Length: > 0 and <= 100 } validated ||
        !input.Metadata.TryGetProperty("status", out var status) || status.ValueKind != JsonValueKind.Object ||
        !status.TryGetProperty("privacyStatus", out var privacy) || privacy.ValueKind != JsonValueKind.String ||
        privacy.GetString() is not ("private" or "unlisted" or "public") ||
        !status.TryGetProperty("selfDeclaredMadeForKids", out var kids) || kids.ValueKind is not (JsonValueKind.False or JsonValueKind.True))
      return false;
    title = validated;
    if (!status.TryGetProperty("publishAt", out var date)) return true;
    if (!ValidDate(input.Date) || date.ValueKind != JsonValueKind.String || !date.TryGetDateTimeOffset(out var at) || privacy.GetString() != "private" ||
        at <= DateTimeOffset.UtcNow.AddMinutes(1) || at > DateTimeOffset.UtcNow.AddDays(90)) return false;
    publishAt = at;
    return true;
  }

  private static bool ValidDate(string? value) =>
    DateTime.TryParseExact(value, "yyyy-MM-dd'T'HH:mm", System.Globalization.CultureInfo.InvariantCulture,
        System.Globalization.DateTimeStyles.None, out _);

  private static async Task<IResult> ChangeSchedule(Guid job, Schedule request, ClaimsPrincipal user, NpgsqlDataSource db,
      YouTubeQueue queue, PublishingAccess access, GoogleClient google, YouTubeReleasePolicy release, CancellationToken ct)
  {
    var at = request.PublishAt;
    if (release.PrivateOnly && at.HasValue) return YouTubeReleasePolicy.ApprovalRequired();
    if (at.HasValue && (!ValidDate(request.Date) || at <= DateTimeOffset.UtcNow.AddMinutes(1) || at > DateTimeOffset.UtcNow.AddDays(90)))
      return Results.BadRequest();
    await using var sql = db.CreateCommand("""
      UPDATE youtube_jobs j SET publish_at=COALESCE($3,publish_at),updated=now(),tries=0,
        available_at=COALESCE(GREATEST(now(),$3-interval '30 minutes'),now()),
        state=CASE WHEN $3 IS NULL THEN 'cancelled' ELSE 'queued' END,
        payload=CASE WHEN $3 IS NULL THEN NULL ELSE jsonb_set(payload,'{input,date}',to_jsonb($4::text)) END
      WHERE id=$1 AND owner_id=$2 AND state IN ('queued','permission_required','late','approval_required','quota_wait')
        AND ($3 IS NULL OR publish_at IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM publications p WHERE (p.owner_id,p.channel_id,p.post)=(j.owner_id,j.channel_id,j.post))
      """);
    sql.Parameters.AddWithValue(job); sql.Parameters.AddWithValue(WorkspaceApi.Owner(user));
    sql.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)at?.UtcDateTime ?? DBNull.Value);
    sql.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)request.Date ?? DBNull.Value);
    if (await sql.ExecuteNonQueryAsync(ct) != 1)
      return await YouTubeSchedule.Change(job, WorkspaceApi.Owner(user), request, db, access, google, ct);
    if (at == null) queue.Remove(job);
    return Results.NoContent();
  }

  private static async Task<IResult> Resume(Guid job, ClaimsPrincipal user, NpgsqlDataSource db, YouTubeReleasePolicy release, CancellationToken ct)
  {
    await using var sql = db.CreateCommand("""
      UPDATE youtube_jobs SET state='queued',tries=0,available_at=now(),updated=now()
      WHERE id=$1 AND owner_id=$2 AND (state IN ('permission_required','failed') OR (state='approval_required' AND NOT $3)) AND payload IS NOT NULL
      """);
    sql.Parameters.AddWithValue(job); sql.Parameters.AddWithValue(WorkspaceApi.Owner(user));
    sql.Parameters.AddWithValue(release.PrivateOnly);
    return await sql.ExecuteNonQueryAsync(ct) == 1 ? Results.NoContent() : Results.Conflict();
  }
}
