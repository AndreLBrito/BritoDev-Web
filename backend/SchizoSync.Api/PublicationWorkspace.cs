using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Npgsql;
using NpgsqlTypes;

internal static class PublicationWorkspace
{
  internal sealed record Receipt(string Profile, string Target, string Title, string Description, string Hashtags,
      string Date, DateTimeOffset? PublishAt, bool Kids, string Video, string? Cover, string? Srt, string? Privacy = null, Dictionary<string, string>? Paths = null);

  internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
  private sealed record Destination(Guid Profile, Guid Target, string Name);

  private static bool Valid(Receipt receipt) =>
      !string.IsNullOrWhiteSpace(receipt.Profile) && !string.IsNullOrWhiteSpace(receipt.Target) &&
      !string.IsNullOrWhiteSpace(receipt.Title) && receipt.Title.Length <= 100 &&
      receipt.Description is { Length: <= 5000 } && receipt.Hashtags is { Length: <= 5000 } &&
      (receipt.PublishAt.HasValue
        ? DateTime.TryParseExact(receipt.Date, "yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)
        : receipt.Date is { Length: <= 32 } && receipt.Privacy is ("public" or "private" or "unlisted")) &&
      !string.IsNullOrWhiteSpace(receipt.Video) &&
      new[] { receipt.Video, receipt.Cover, receipt.Srt }.All(path => path == null || (path.Length <= 4096 && !path.Any(char.IsControl))) &&
      ValidPaths(receipt.Paths);

  internal static bool ValidPaths(Dictionary<string, string>? paths) =>
    paths == null || paths.All(entry => entry.Key is ("video" or "capa" or "srt") &&
        entry.Value is { Length: > 0 and <= 4096 } && !entry.Value.Any(char.IsControl));

  internal static async Task<Receipt?> Prepare(string owner, string channel, Receipt? receipt, NpgsqlDataSource db, CancellationToken ct)
  {
    if (receipt == null || !Valid(receipt)) return null;
    await using var cmd = db.CreateCommand("SELECT document::text FROM workspaces WHERE owner_id=$1");
    cmd.Parameters.AddWithValue(owner);
    if (await cmd.ExecuteScalarAsync(ct) is not string raw || JsonNode.Parse(raw) is not JsonObject workspace ||
        FindDestination(workspace, channel, receipt) is not { } destination) return null;
    return receipt with { Profile = destination.Profile.ToString(), Target = destination.Target.ToString() };
  }

  internal static async Task<bool> HasBoundDestination(string owner, string channel, Guid profile, Guid target,
      NpgsqlDataSource db, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand("SELECT document::text FROM workspaces WHERE owner_id=$1");
    cmd.Parameters.AddWithValue(owner);
    if (await cmd.ExecuteScalarAsync(ct) is not string raw || JsonNode.Parse(raw) is not JsonObject workspace ||
        workspace["profiles"] is not JsonArray profiles || workspace["bindings"] is not JsonArray bindings) return false;
    return profiles.OfType<JsonObject>().Any(p => Active(p) && p["id"]?.ToString() == profile.ToString() &&
        p["channels"] is JsonArray channels && channels.OfType<JsonObject>().Any(c => Active(c) &&
            c["id"]?.ToString() == target.ToString() && c["network"]?.ToString() == "YouTube")) &&
        bindings.OfType<JsonObject>().Any(b => b["id"]?.ToString() == channel && b["localId"]?.ToString() == target.ToString());
  }

  internal static Task<IResult> Register(string id, Guid post, Receipt receipt, HttpContext context, NpgsqlDataSource db,
      GoogleClient google, Channels channels, PublishingAccess access, IDataProtectionProvider protection,
      DiagnosticLog log, CancellationToken ct)
    => Reconcile(WorkspaceApi.Owner(context.User), id, post, receipt, db, google, channels, access, protection, log, ct);

  internal static async Task<IResult> Reconcile(string owner, string id, Guid post, Receipt receipt, NpgsqlDataSource db,
      GoogleClient google, Channels channels, PublishingAccess access, IDataProtectionProvider protection,
      DiagnosticLog log, CancellationToken ct)
  {
    bool registered;
    await using (var already = db.CreateCommand("SELECT workspace_registered,workspace_receipt::text,workspace_publish_at FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3"))
    {
      already.Parameters.AddWithValue(owner);
      already.Parameters.AddWithValue(id);
      already.Parameters.AddWithValue(post);
      await using var row = await already.ExecuteReaderAsync(ct);
      if (!await row.ReadAsync(ct)) return Results.NotFound();
      registered = row.GetBoolean(0);
      if (registered && (!row.IsDBNull(2) || !receipt.PublishAt.HasValue)) return Results.NoContent();
      if (!row.IsDBNull(1)) receipt = JsonSerializer.Deserialize<Receipt>(row.GetString(1), Json)!;
    }
    if (!Valid(receipt)) return Results.BadRequest();

    var checkedVideo = await PublishingRecovery.CheckForOwner(owner, id, post, new(null), db, google, channels, access, protection, log, ct);
    if (CallBudget.Exhausted(checkedVideo)) return checkedVideo;
    if (checkedVideo is not IValueHttpResult { Value: PublishingRecovery.Confirmation { Video: var video } })
      return Results.Conflict(new { code = "video_unconfirmed" });
    if (video.Title != receipt.Title.Trim() || !Regex.IsMatch(video.Id, @"\A[A-Za-z0-9_-]{11}\z")) return Results.Conflict();
    var published = video.Privacy == "public" && receipt.PublishAt <= DateTimeOffset.UtcNow;
    if (receipt.PublishAt.HasValue && !published && (!DateTimeOffset.TryParse(video.PublishAt, CultureInfo.InvariantCulture, DateTimeStyles.None, out var scheduled) || scheduled != receipt.PublishAt))
      return Results.Conflict(new { code = "schedule_unconfirmed" });
    if (!receipt.PublishAt.HasValue && video.Privacy != receipt.Privacy) return Results.Conflict();
    if (registered)
    {
      await using var track = db.CreateCommand("""
          UPDATE publications SET workspace_publish_at=$4,workspace_next_check_at=GREATEST($4,now())
          WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND workspace_registered AND workspace_publish_at IS NULL
          """);
      track.Parameters.AddWithValue(owner);
      track.Parameters.AddWithValue(id);
      track.Parameters.AddWithValue(post);
      track.Parameters.AddWithValue(receipt.PublishAt!.Value.UtcDateTime);
      await track.ExecuteNonQueryAsync(ct);
      return Results.NoContent();
    }
    var stage = !receipt.PublishAt.HasValue ? "sent" : published ? "published" : "scheduled";

    await using var conn = await db.OpenConnectionAsync(ct);
    await using var tx = await conn.BeginTransactionAsync(ct);
    await using (var claim = new NpgsqlCommand("""
        UPDATE publications SET workspace_registered=true,workspace_receipt=NULL,workspace_publish_at=$5,
          workspace_next_check_at=CASE WHEN NOT $6 AND $5 IS NOT NULL THEN GREATEST($5,now()) END
        WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id=$4 AND NOT workspace_registered RETURNING 1
        """, conn, tx))
    {
      claim.Parameters.AddWithValue(owner);
      claim.Parameters.AddWithValue(id);
      claim.Parameters.AddWithValue(post);
      claim.Parameters.AddWithValue(video.Id);
      claim.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)receipt.PublishAt?.UtcDateTime ?? DBNull.Value);
      claim.Parameters.AddWithValue(published);
      if (await claim.ExecuteScalarAsync(ct) == null) return Results.NoContent();
    }

    await using var load = new NpgsqlCommand("SELECT document::text FROM workspaces WHERE owner_id=$1 FOR UPDATE", conn, tx);
    load.Parameters.AddWithValue(owner);
    if (await load.ExecuteScalarAsync(ct) is not string raw || JsonNode.Parse(raw) is not JsonObject workspace ||
        workspace["posts"] is not JsonArray posts || workspace["events"] is not JsonArray events)
      return Results.Conflict(new { code = "workspace_unavailable" });
    if (FindDestination(workspace, id, receipt) is not { } destination)
      return Results.Conflict(new { code = "destination_unavailable" });
    var profileId = destination.Profile.ToString();
    var targetId = destination.Target.ToString();

    var existing = posts.OfType<JsonObject>().FirstOrDefault(p => p["id"]?.ToString() == post.ToString());
    var at = DateTimeOffset.UtcNow.ToString("O");
    if (existing == null)
    {
      var paths = new JsonObject();
      if (receipt.Paths != null)
      {
        foreach (var (kind, path) in receipt.Paths) paths[kind] = path;
      }
      else
      {
        paths["video"] = receipt.Video;
        if (!string.IsNullOrEmpty(receipt.Cover)) paths["capa"] = receipt.Cover;
        if (!string.IsNullOrEmpty(receipt.Srt)) paths["srt"] = receipt.Srt;
      }
      posts.Insert(0, new JsonObject
      {
        ["id"] = post.ToString(),
        ["profile"] = profileId,
        ["plan"] = new JsonObject
        {
          ["perfil"] = profileId, ["titulo"] = video.Title, ["descricao"] = receipt.Description,
          ["hashtags"] = receipt.Hashtags, ["data"] = receipt.Date, ["arquivos"] = paths,
          ["redes"] = new JsonObject { ["YouTube"] = new JsonObject
          {
            ["destino"] = targetId, ["feitoParaCriancas"] = receipt.Kids ? "sim" : "nao"
          } }
        },
        ["files"] = new JsonObject
        {
          ["video"] = Path.GetFileName(receipt.Video), ["cover"] = Path.GetFileName(receipt.Cover) ?? "",
          ["srt"] = Path.GetFileName(receipt.Srt) ?? ""
        },
        ["states"] = new JsonObject { ["YouTube"] = stage },
        ["updated"] = at
      });
    }
    else if (existing["states"] is JsonObject states)
    {
      states["YouTube"] = stage;
      existing["updated"] = at;
      if (receipt.PublishAt.HasValue && existing["plan"] is JsonObject plan && plan["redes"]?["YouTube"] is JsonObject network)
        network["data"] = receipt.Date;
    }
    events.Insert(0, new JsonObject
    {
      ["post"] = post.ToString(), ["profile"] = profileId, ["target"] = destination.Name,
      ["title"] = video.Title, ["at"] = at, ["network"] = "YouTube", ["stage"] = stage,
      ["note"] = video.Id + " · " + (receipt.PublishAt?.ToString("O") ?? video.Privacy),
    });
    await SaveWorkspace(owner, workspace, conn, tx, ct);
    await tx.CommitAsync(ct);
    return Results.NoContent();
  }

  internal static async Task<bool> ConfirmPublic(string owner, string channel, Guid post, NpgsqlDataSource db,
      GoogleClient google, Channels channels, PublishingAccess access, IDataProtectionProvider protection,
      DiagnosticLog log, CancellationToken ct)
  {
    var checkedVideo = await PublishingRecovery.CheckForOwner(owner, channel, post, new(null), db, google, channels, access, protection, log, ct);
    if (checkedVideo is not IValueHttpResult
        { Value: PublishingRecovery.Confirmation { Video: { Privacy: "public", Processing: "processed" } video } })
      return false;

    await using var conn = await db.OpenConnectionAsync(ct);
    await using var tx = await conn.BeginTransactionAsync(ct);
    await using var complete = new NpgsqlCommand("""
        UPDATE publications SET workspace_next_check_at=NULL
        WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id=$4
          AND workspace_registered AND workspace_publish_at<=now() AND workspace_next_check_at IS NOT NULL
        RETURNING 1
        """, conn, tx);
    complete.Parameters.AddWithValue(owner);
    complete.Parameters.AddWithValue(channel);
    complete.Parameters.AddWithValue(post);
    complete.Parameters.AddWithValue(video.Id);
    if (await complete.ExecuteScalarAsync(ct) == null) return false;

    await using var load = new NpgsqlCommand("SELECT document::text FROM workspaces WHERE owner_id=$1 FOR UPDATE", conn, tx);
    load.Parameters.AddWithValue(owner);
    if (await load.ExecuteScalarAsync(ct) is string raw && JsonNode.Parse(raw) is JsonObject workspace &&
        workspace["posts"] is JsonArray posts && workspace["events"] is JsonArray events)
    {
      var key = post.ToString();
      var item = posts.OfType<JsonObject>().FirstOrDefault(p => p["id"]?.ToString() == key);
      var scheduled = events.OfType<JsonObject>().FirstOrDefault(e =>
          e["post"]?.ToString() == key && e["network"]?.ToString() == "YouTube" && e["stage"]?.ToString() == "scheduled");
      if (item?["states"] is JsonObject states && states["YouTube"]?.ToString() == "scheduled")
      {
        var at = DateTimeOffset.UtcNow.ToString("O");
        states["YouTube"] = "published";
        item["updated"] = at;
        var published = scheduled?.DeepClone().AsObject() ?? new JsonObject
        {
          ["post"] = key, ["profile"] = item["profile"]?.ToString() ?? "", ["target"] = channel,
          ["title"] = video.Title, ["network"] = "YouTube"
        };
        published["at"] = at;
        published["stage"] = "published";
        published["note"] = video.Id + " · Público";
        events.Insert(0, published);
        await SaveWorkspace(owner, workspace, conn, tx, ct);
      }
    }
    await tx.CommitAsync(ct);
    return true;
  }

  private static async Task SaveWorkspace(string owner, JsonObject workspace, NpgsqlConnection conn, NpgsqlTransaction tx, CancellationToken ct)
  {
    await using var save = new NpgsqlCommand("UPDATE workspaces SET document=$2,revision=revision+1,updated=now() WHERE owner_id=$1", conn, tx);
    save.Parameters.AddWithValue(owner);
    save.Parameters.AddWithValue(NpgsqlDbType.Jsonb, workspace.ToJsonString());
    await save.ExecuteNonQueryAsync(ct);
  }

  private static Destination? FindDestination(JsonObject workspace, string id, Receipt receipt)
  {
    if (workspace["profiles"] is not JsonArray profiles) return null;
    var profile = profiles.OfType<JsonObject>().FirstOrDefault(p => Active(p) && Matches(p, receipt.Profile));
    if (profile?["channels"] is not JsonArray targets || !Guid.TryParse(profile["id"]?.ToString(), out var profileId)) return null;
    var target = targets.OfType<JsonObject>().FirstOrDefault(c => Active(c) && c["network"]?.ToString() == "YouTube" && Matches(c, receipt.Target));
    if (target == null || !Guid.TryParse(target["id"]?.ToString(), out var targetId)) return null;
    if (workspace["bindings"] is JsonArray bindings &&
        bindings.OfType<JsonObject>().Any(b => b["localId"]?.ToString() == targetId.ToString() && b["id"]?.ToString() != id))
      return null;
    return new(profileId, targetId, target["name"]?.ToString() ?? receipt.Target);
  }

  private static bool Active(JsonObject entry) => entry["archived"]?.GetValue<bool>() != true;
  private static bool Matches(JsonObject entry, string name) =>
    string.Equals(entry["id"]?.ToString(), name, StringComparison.OrdinalIgnoreCase) ||
    string.Equals(entry["name"]?.ToString().Trim(), name.Trim(), StringComparison.OrdinalIgnoreCase);
}
