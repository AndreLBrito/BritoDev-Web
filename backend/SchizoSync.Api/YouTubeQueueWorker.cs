using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;

internal sealed class YouTubeQueueWorker(NpgsqlDataSource db, YouTubeQueue queue, IServiceScopeFactory scopes, YouTubeReleasePolicy release,
    DiagnosticLog diagnostics, ILogger<YouTubeQueueWorker> logger) : BackgroundService
{
  private sealed record Job(Guid Id, string Owner, string Channel, Guid Post, DateTime? PublishAt,
      YouTubeQueue.Payload Payload, string? VideoId, bool CoverDone, bool SrtDone, int Tries);

  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
    try
    {
      do
      {
        try { await Tick(stoppingToken); }
        catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
        {
          logger.LogWarning("Fila do YouTube indisponível ({ErrorType}).", ex.GetType().Name);
          diagnostics.Write("api", "youtube.publish.queue", "worker_error");
        }
      } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
  }

  private async Task Tick(CancellationToken ct)
  {
    await using var connection = await db.OpenConnectionAsync(ct);
    // One transfer per staging volume. A stopped process releases this lock on disconnect.
    await using var guard = new NpgsqlCommand("SELECT pg_try_advisory_lock(542380722639::bigint)", connection);
    if (await guard.ExecuteScalarAsync(ct) is not true) return;
    await using (var clean = new NpgsqlCommand("""
      UPDATE youtube_jobs SET payload=NULL,state=CASE WHEN state='sent' THEN state ELSE 'expired' END,updated=now()
      WHERE payload IS NOT NULL AND state IN ('sent','cancelled','late','failed','unconfirmed','permission_required','destination_unavailable','approval_required')
        AND (state IN ('sent','cancelled') OR updated<now()-interval '7 days')
      RETURNING id
      """, connection))
    await using (var rows = await clean.ExecuteReaderAsync(ct))
      while (await rows.ReadAsync(ct)) queue.Remove(rows.GetGuid(0));
    await queue.RemoveOrphans(connection, ct);

    Job? job = null;
    await using (var claim = new NpgsqlCommand("""
      UPDATE youtube_jobs j SET state='working',updated=now()
      WHERE id=(SELECT id FROM youtube_jobs WHERE state IN ('working','queued','quota_wait') AND available_at<=now()
        ORDER BY available_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id,owner_id,channel_id,post,publish_at,payload::text,video_id,cover_done,srt_done,tries
      """, connection))
    await using (var rows = await claim.ExecuteReaderAsync(ct))
      if (await rows.ReadAsync(ct))
        job = new(rows.GetGuid(0), rows.GetString(1), rows.GetString(2), rows.GetGuid(3),
            rows.IsDBNull(4) ? null : rows.GetDateTime(4),
            JsonSerializer.Deserialize<YouTubeQueue.Payload>(rows.GetString(5), PublicationWorkspace.Json)!,
            rows.IsDBNull(6) ? null : rows.GetString(6), rows.GetBoolean(7), rows.GetBoolean(8), rows.GetInt32(9));
    if (job == null) return;
    var outcome = "retry";
    try
    {
      using var scope = scopes.CreateScope();
      outcome = await Process(job, scope.ServiceProvider, ct);
    }
    catch (Exception ex) when (!ct.IsCancellationRequested)
    {
      logger.LogWarning("Falha na fila do YouTube para o trabalho {Job} ({ErrorType}).", job.Id, ex.GetType().Name);
    }
    if (outcome == "retry") outcome = job.Tries >= 4 ? "failed" : "queued";
    await using var finish = new NpgsqlCommand($"""
      UPDATE youtube_jobs SET state=$2,updated=now(),tries=tries+CASE WHEN $2='quota_wait' THEN 0 ELSE 1 END,
        available_at=CASE WHEN $2='quota_wait'
          THEN (({CallBudget.Today} + 1)::timestamp AT TIME ZONE 'America/Los_Angeles')
          ELSE now() + LEAST(15*power(2,tries),240)*interval '1 second' END
      WHERE id=$1
      """, connection);
    finish.Parameters.AddWithValue(job.Id); finish.Parameters.AddWithValue(outcome);
    await finish.ExecuteNonQueryAsync(ct);
    diagnostics.Write("api", "youtube.publish.queue", outcome, trace: job.Id.ToString());
  }

  private async Task<string> Process(Job job, IServiceProvider services, CancellationToken ct)
  {
    var (owner, channel, post) = (job.Owner, job.Channel, job.Post);
    var access = services.GetRequiredService<PublishingAccess>();
    var channels = services.GetRequiredService<Channels>();
    var google = services.GetRequiredService<GoogleClient>();
    var protection = services.GetRequiredService<IDataProtectionProvider>();
    var cache = services.GetRequiredService<IMemoryCache>();
    var input = job.Payload.Input;
    if (release.PrivateOnly && !YouTubeReleasePolicy.IsPrivateUpload(input.Metadata.GetProperty("status")))
      return "approval_required";
    var folder = queue.Folder(job.Id);
    var video = job.VideoId;
    if (!await PublicationWorkspace.HasBoundDestination(owner, channel, input.Profile, input.Target, db, ct)) return "destination_unavailable";
    if (await access.Token(owner, channel, job.Payload.Srt != null || job.PublishAt.HasValue, ct) == null) return "permission_required";

    Task<IResult> Send(string action, Publishing.UploadRequest request) =>
      Publishing.SendForOwner(owner, channel, post, action, request with { QueueTransfer = true, PrivateOnly = release.PrivateOnly }, google, channels, db, access, cache, protection, diagnostics, ct);

    if (video == null)
    {
      var result = await PublishingRecovery.CheckForOwner(owner, channel, post, new(null), db, google, channels, access, protection, diagnostics, ct);
      if (result is IValueHttpResult { Value: PublishingRecovery.Confirmation { Video.Id: var found } })
        video = found;
      else
      {
        if (CallBudget.Exhausted(result)) return "quota_wait";
        var probe = (result as IValueHttpResult)?.Value;
        if (probe is PublishingRecovery.ProbeState { State: "permission_required" }) return "permission_required";
        if (probe is PublishingRecovery.ProbeState { State: "expired" }) return "unconfirmed";
        var newTransfer = Code(result) == 404 || probe is PublishingRecovery.ProbeState { State: "needs_video_id" };
        var offset = 0L;
        Guid transfer;
        if (newTransfer)
        {
          if (job.PublishAt <= DateTime.UtcNow.AddMinutes(1)) return "late";
          if (probe != null)
          {
            await using var clear = db.CreateCommand("""
              DELETE FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id IS NULL AND destination IS NULL
              """);
            clear.Parameters.AddWithValue(owner); clear.Parameters.AddWithValue(channel); clear.Parameters.AddWithValue(post);
            await clear.ExecuteNonQueryAsync(ct);
          }
          var metadata = JsonNode.Parse(input.Metadata.GetRawText())!;
          if (job.PublishAt.HasValue) metadata["status"]!["publishAt"] = job.PublishAt.Value;
          var encoded = JsonSerializer.SerializeToUtf8Bytes(metadata, PublicationWorkspace.Json);
          await using var json = new MemoryStream(encoded);
          var started = await Send("start", new("POST", json, json.Length, "application/json",
              VideoLength: job.Payload.Video.Bytes, VideoType: job.Payload.Video.Type));
          if (started is not IValueHttpResult { Value: Publishing.UploadStarted start }) return Failure(started);
          transfer = start.Transfer;
        }
        else if (probe is PublishingRecovery.Incomplete { Received: long received } resume)
        {
          if (job.PublishAt <= DateTime.UtcNow.AddMinutes(1)) return "late";
          (offset, transfer) = (received, resume.Transfer);
        }
        else return "retry";

        await using var file = Open(folder, "video");
        if (file.Length != job.Payload.Video.Bytes || offset >= file.Length) return "unconfirmed";
        file.Position = offset;
        var buffer = new byte[8 * 1024 * 1024];
        while (offset < file.Length)
        {
          if (job.PublishAt <= DateTime.UtcNow.AddMinutes(1)) return "late";
          var length = (int)Math.Min(buffer.Length, file.Length - offset);
          await file.ReadExactlyAsync(buffer.AsMemory(0, length), ct);
          var end = offset + length - 1;
          await using var body = new MemoryStream(buffer, 0, length, false);
          string? accepted = null;
          var uploaded = await Send(transfer.ToString(), new("PUT", body, length, job.Payload.Video.Type,
              FormattableString.Invariant($"bytes {offset}-{end}/{file.Length}"), PartialRange: range => accepted = range));
          if (uploaded is IValueHttpResult { Value: JsonElement response })
          {
            video = response.GetProperty("id").GetString()!;
            break;
          }
          if (Code(uploaded) != 308) return Failure(uploaded);
          if (accepted != FormattableString.Invariant($"bytes=0-{end}")) return "retry";
          offset += length;
        }
        if (video == null) return "retry";
      }
      await SaveField(job.Id, "video_id", video, ct);
    }

    foreach (var attachment in new[] { (Kind: "cover", Media: job.Payload.Cover, Done: job.CoverDone),
        (Kind: "caption", Media: job.Payload.Srt, Done: job.SrtDone) })
    {
      if (attachment.Media == null || attachment.Done) continue;
      await using var file = Open(folder, attachment.Kind == "caption" ? "srt" : attachment.Kind);
      if (file.Length != attachment.Media.Bytes) return "failed";
      var result = await Send(attachment.Kind, new("POST", file, file.Length, attachment.Media.Type,
          VideoId: video, Language: input.Language));
      if (Code(result) != 204) return Failure(result);
      await SaveField(job.Id, attachment.Kind == "caption" ? "srt_done" : "cover_done", true, ct);
    }

    var status = input.Metadata.GetProperty("status");
    var receipt = new PublicationWorkspace.Receipt(input.Profile.ToString(), input.Target.ToString(),
        input.Metadata.GetProperty("snippet").GetProperty("title").GetString()!, input.Description, input.Hashtags,
        input.Date, job.PublishAt.HasValue ? new DateTimeOffset(job.PublishAt.Value, TimeSpan.Zero) : null,
        status.GetProperty("selfDeclaredMadeForKids").GetBoolean(), job.Payload.Video.Name, job.Payload.Cover?.Name,
        job.Payload.Srt?.Name, status.GetProperty("privacyStatus").GetString(), input.Paths ?? new());
    var registered = await PublicationWorkspace.Reconcile(owner, channel, post, receipt, db, google, channels, access, protection, diagnostics, ct);
    if (Code(registered) != 204) return Failure(registered);
    return "sent";
  }

  private static FileStream Open(string folder, string name) =>
    new(Path.Combine(folder, name), FileMode.Open, FileAccess.Read, FileShare.Read, 65536, true);

  private async Task SaveField(Guid job, string field, object value, CancellationToken ct)
  {
    var statement = field switch
    {
      "video_id" => "UPDATE youtube_jobs SET video_id=$2 WHERE id=$1",
      "cover_done" => "UPDATE youtube_jobs SET cover_done=$2 WHERE id=$1",
      _ => "UPDATE youtube_jobs SET srt_done=$2 WHERE id=$1"
    };
    await using var sql = db.CreateCommand(statement);
    sql.Parameters.AddWithValue(job); sql.Parameters.AddWithValue(value);
    await sql.ExecuteNonQueryAsync(ct);
  }

  private static int? Code(IResult result) => (result as IStatusCodeHttpResult)?.StatusCode;
  private static string Failure(IResult result) =>
    CallBudget.Exhausted(result) ? "quota_wait" : Code(result) is 401 or 403 ? "permission_required" : "retry";
}
