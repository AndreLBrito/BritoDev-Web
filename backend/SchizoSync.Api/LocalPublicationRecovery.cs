using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Npgsql;

public sealed class LocalPublicationRecovery(IServiceScopeFactory scopes, NpgsqlDataSource db, DiagnosticLog log) : BackgroundService
{
  private sealed record Pending(string Owner, string Channel, Guid Post, string? Receipt);

  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
    while (await timer.WaitForNextTickAsync(stoppingToken))
    {
      try { await Recover(stoppingToken); }
      catch (Exception error) when (!stoppingToken.IsCancellationRequested)
      {
        log.Write("api", "youtube.publish.workspace", error.GetType().Name);
      }
    }
  }

  public async Task Recover(CancellationToken ct)
  {
    Pending? next = null;
    await using (var cmd = db.CreateCommand("""
        WITH pending AS (
          SELECT owner_id,channel_id,post FROM publications
          WHERE workspace_next_check_at <= now() AND (
              (workspace_receipt IS NOT NULL AND NOT workspace_registered
               AND (video_id IS NOT NULL OR (destination IS NOT NULL AND created > now()-interval '7 days')))
              OR (workspace_registered AND workspace_publish_at <= now() AND video_id IS NOT NULL)
            )
          ORDER BY workspace_next_check_at LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE publications p SET workspace_next_check_at=now() +
          CASE WHEN COALESCE(p.workspace_publish_at,p.created) > now()-interval '15 minutes' THEN interval '1 minute' ELSE interval '1 hour' END
        FROM pending WHERE p.owner_id=pending.owner_id AND p.channel_id=pending.channel_id AND p.post=pending.post
        RETURNING p.owner_id,p.channel_id,p.post,p.workspace_receipt::text
        """))
    await using (var row = await cmd.ExecuteReaderAsync(ct))
      if (await row.ReadAsync(ct)) next = new(row.GetString(0), row.GetString(1), row.GetGuid(2), row.IsDBNull(3) ? null : row.GetString(3));
    if (next == null) return;

    using var scope = scopes.CreateScope();
    var provider = scope.ServiceProvider;
    var google = provider.GetRequiredService<GoogleClient>();
    var channels = provider.GetRequiredService<Channels>();
    var access = provider.GetRequiredService<PublishingAccess>();
    var protection = provider.GetRequiredService<IDataProtectionProvider>();

    if (next.Receipt == null)
    {
      if (await PublicationWorkspace.ConfirmPublic(next.Owner, next.Channel, next.Post, db, google, channels, access, protection, log, ct))
        log.Write("api", "youtube.publish.workspace", "public_confirmed");
      return;
    }

    var receipt = JsonSerializer.Deserialize<PublicationWorkspace.Receipt>(next.Receipt, PublicationWorkspace.Json)!;
    var result = await PublicationWorkspace.Reconcile(next.Owner, next.Channel, next.Post, receipt, db,
        google, channels, access, protection, log, ct);
    if (result is IStatusCodeHttpResult { StatusCode: 204 })
      log.Write("api", "youtube.publish.workspace", "registered");
  }
}
