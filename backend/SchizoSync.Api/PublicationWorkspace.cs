using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Npgsql;
using NpgsqlTypes;

internal static class PublicationWorkspace
{
  internal sealed record Receipt(string Profile, string Target, string Title, string Description, string Hashtags,
      string Date, DateTimeOffset PublishAt, bool Kids, string Video, string? Cover, string? Srt);

  internal static async Task<IResult> Register(string id, Guid post, Receipt receipt, HttpContext context, NpgsqlDataSource db,
      GoogleClient google, Channels channels, PublishingAccess access, IDataProtectionProvider protection,
      DiagnosticLog log, CancellationToken ct)
  {
    if (string.IsNullOrWhiteSpace(receipt.Profile) || string.IsNullOrWhiteSpace(receipt.Target) ||
        string.IsNullOrWhiteSpace(receipt.Title) || receipt.Title.Length > 100 ||
        receipt.Description is null || receipt.Description.Length > 5000 ||
        receipt.Hashtags is null || receipt.Hashtags.Length > 5000 ||
        !DateTime.TryParseExact(receipt.Date, "yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ||
        string.IsNullOrWhiteSpace(receipt.Video) ||
        new[] { receipt.Video, receipt.Cover, receipt.Srt }.Any(path => path != null && (path.Length > 4096 || path.Any(char.IsControl))))
      return Results.BadRequest();

    var owner = WorkspaceApi.Owner(context.User);
    await using (var already = db.CreateCommand("SELECT workspace_registered FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id IS NOT NULL"))
    {
      already.Parameters.AddWithValue(owner);
      already.Parameters.AddWithValue(id);
      already.Parameters.AddWithValue(post);
      if (await already.ExecuteScalarAsync(ct) is not bool registered) return Results.NotFound();
      if (registered) return Results.NoContent();
    }

    var checkedVideo = await PublishingRecovery.Check(id, post, new(null), context.User, db, google, channels, access, protection, log, ct);
    if (checkedVideo is not IValueHttpResult { Value: PublishingRecovery.Confirmation { Video: var video } })
      return Results.Conflict(new { code = "video_unconfirmed" });
    if (video.Title != receipt.Title.Trim() || !Regex.IsMatch(video.Id, @"\A[A-Za-z0-9_-]{11}\z")) return Results.Conflict();
    var published = video.Privacy == "public" && receipt.PublishAt <= DateTimeOffset.UtcNow;
    if (!published && (!DateTimeOffset.TryParse(video.PublishAt, CultureInfo.InvariantCulture, DateTimeStyles.None, out var scheduled) || scheduled != receipt.PublishAt))
      return Results.Conflict(new { code = "schedule_unconfirmed" });
    var stage = published ? "published" : "scheduled";

    await using var conn = await db.OpenConnectionAsync(ct);
    await using var tx = await conn.BeginTransactionAsync(ct);
    await using (var claim = new NpgsqlCommand("""
        UPDATE publications SET workspace_registered=true
        WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id=$4 AND NOT workspace_registered RETURNING 1
        """, conn, tx))
    {
      claim.Parameters.AddWithValue(owner);
      claim.Parameters.AddWithValue(id);
      claim.Parameters.AddWithValue(post);
      claim.Parameters.AddWithValue(video.Id);
      if (await claim.ExecuteScalarAsync(ct) == null) return Results.NoContent();
    }

    await using var load = new NpgsqlCommand("SELECT document::text FROM workspaces WHERE owner_id=$1 FOR UPDATE", conn, tx);
    load.Parameters.AddWithValue(owner);
    if (await load.ExecuteScalarAsync(ct) is not string raw || JsonNode.Parse(raw) is not JsonObject workspace ||
        workspace["profiles"] is not JsonArray profiles || workspace["posts"] is not JsonArray posts ||
        workspace["events"] is not JsonArray events)
      return Results.Conflict(new { code = "workspace_unavailable" });

    var profile = profiles.OfType<JsonObject>().FirstOrDefault(p => Active(p) && Matches(p, receipt.Profile));
    if (profile?["channels"] is not JsonArray targets || !Guid.TryParse(profile["id"]?.ToString(), out var profileId))
      return Results.Conflict(new { code = "profile_unavailable" });
    var target = targets.OfType<JsonObject>().FirstOrDefault(c => Active(c) && c["network"]?.ToString() == "YouTube" && Matches(c, receipt.Target));
    if (target == null || !Guid.TryParse(target["id"]?.ToString(), out var targetId))
      return Results.Conflict(new { code = "target_unavailable" });
    if (workspace["bindings"] is JsonArray bindings &&
        bindings.OfType<JsonObject>().Any(b => b["localId"]?.ToString() == targetId.ToString() && b["id"]?.ToString() != id))
      return Results.Conflict(new { code = "channel_mismatch" });

    if (!posts.OfType<JsonObject>().Any(p => p["id"]?.ToString() == post.ToString()))
    {
      var paths = new JsonObject { ["video"] = receipt.Video };
      if (!string.IsNullOrEmpty(receipt.Cover)) paths["capa"] = receipt.Cover;
      if (!string.IsNullOrEmpty(receipt.Srt)) paths["srt"] = receipt.Srt;
      var at = DateTimeOffset.UtcNow.ToString("O");
      posts.Insert(0, new JsonObject
      {
        ["id"] = post.ToString(),
        ["profile"] = profileId.ToString(),
        ["plan"] = new JsonObject
        {
          ["perfil"] = profileId.ToString(), ["titulo"] = video.Title, ["descricao"] = receipt.Description,
          ["hashtags"] = receipt.Hashtags, ["data"] = receipt.Date, ["arquivos"] = paths,
          ["redes"] = new JsonObject { ["YouTube"] = new JsonObject
          {
            ["destino"] = targetId.ToString(), ["feitoParaCriancas"] = receipt.Kids ? "sim" : "nao"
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
      events.Insert(0, new JsonObject
      {
        ["post"] = post.ToString(), ["profile"] = profileId.ToString(), ["target"] = target["name"]?.ToString() ?? receipt.Target,
        ["title"] = video.Title, ["at"] = at, ["network"] = "YouTube", ["stage"] = stage,
        ["note"] = video.Id + " · " + receipt.PublishAt.ToString("O"),
      });
      await using var save = new NpgsqlCommand("UPDATE workspaces SET document=$2,revision=revision+1,updated=now() WHERE owner_id=$1", conn, tx);
      save.Parameters.AddWithValue(owner);
      save.Parameters.AddWithValue(NpgsqlDbType.Jsonb, workspace.ToJsonString());
      await save.ExecuteNonQueryAsync(ct);
    }
    await tx.CommitAsync(ct);
    return Results.NoContent();
  }

  private static bool Active(JsonObject entry) => entry["archived"]?.GetValue<bool>() != true;
  private static bool Matches(JsonObject entry, string name) =>
    string.Equals(entry["id"]?.ToString(), name, StringComparison.OrdinalIgnoreCase) ||
    string.Equals(entry["name"]?.ToString().Trim(), name.Trim(), StringComparison.OrdinalIgnoreCase);
}
