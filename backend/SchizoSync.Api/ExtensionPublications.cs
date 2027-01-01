using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.WebUtilities;
using Npgsql;

internal static class ExtensionPublications
{
  private static readonly string[] Networks = ["YouTube", "Instagram", "Facebook", "TikTok"];
  private static readonly string[] States = ["draft", "planned", "sent", "scheduled", "published", "unconfirmed", "failed"];
  internal record Destination(Guid Id, string Title, string Profile, int Tracked, int Scheduled, int Failed);
  internal record Result(Guid Id, string Title, IReadOnlyList<RelatedDestination> Destinations);
  internal record RelatedDestination(string Network, string State, string? Url);

  internal static bool Valid(string network, string value) => network switch
  {
    "YouTube" => Regex.IsMatch(value, @"\A[A-Za-z0-9_-]{11}\z"),
    "Instagram" => Regex.IsMatch(value, @"\A[A-Za-z0-9_-]{3,32}\z"),
    "Facebook" or "TikTok" => Regex.IsMatch(value, @"\A[0-9]{4,32}\z"),
    _ => false
  };

  internal static string? PostReference(string network, string? value)
  {
    if (value is not { Length: > 0 and <= 2048 } || !Uri.TryCreate(value, UriKind.Absolute, out var url) ||
        url.Scheme != "https" || url.UserInfo.Length != 0 || !url.IsDefaultPort) return null;
    var parts = url.AbsolutePath.Trim('/').Split('/');
    var first = parts[0];
    var id = (network, url.IdnHost) switch
    {
      ("YouTube", "www.youtube.com" or "youtube.com") when first == "watch" && parts.Length == 1 =>
          QueryHelpers.ParseQuery(url.Query)["v"].ToString(),
      ("YouTube", "www.youtube.com" or "youtube.com") when first is "shorts" or "live" && parts.Length == 2 => parts[1],
      ("YouTube", "youtu.be") when parts.Length == 1 => first,
      ("Instagram", "www.instagram.com" or "instagram.com") when first is "p" or "reel" or "reels" or "tv" && parts.Length == 2 => parts[1],
      ("TikTok", "www.tiktok.com" or "tiktok.com") when parts.Length == 3 && first.StartsWith('@') && parts[1] == "video" => parts[2],
      ("Facebook", "www.facebook.com" or "facebook.com" or "m.facebook.com") when first is "watch" or "video.php" && parts.Length == 1 =>
          QueryHelpers.ParseQuery(url.Query)["v"].ToString(),
      ("Facebook", "www.facebook.com" or "facebook.com" or "m.facebook.com") when first == "reel" && parts.Length == 2 => parts[1],
      ("Facebook", "www.facebook.com" or "facebook.com" or "m.facebook.com") when parts.Length == 3 && parts[1] == "videos" => parts[2],
      _ => ""
    };
    return Valid(network, id) ? id : null;
  }

  private static async Task<JsonDocument?> Workspace(string owner, NpgsqlDataSource db, CancellationToken ct)
  {
    await using var sql = db.CreateCommand("SELECT document::text FROM workspaces WHERE owner_id=$1");
    sql.Parameters.AddWithValue(owner);
    return await sql.ExecuteScalarAsync(ct) is string raw ? JsonDocument.Parse(raw) : null;
  }

  private static IEnumerable<JsonElement> Array(JsonElement element, string key) =>
      element.ValueKind == JsonValueKind.Object && element.TryGetProperty(key, out var array) &&
      array.ValueKind == JsonValueKind.Array ? array.EnumerateArray() : [];

  private static JsonElement Object(JsonElement element, string key) =>
      element.ValueKind == JsonValueKind.Object && element.TryGetProperty(key, out var value) &&
      value.ValueKind == JsonValueKind.Object ? value : default;

  private static string? Text(JsonElement element, string key) =>
      element.ValueKind == JsonValueKind.Object && element.TryGetProperty(key, out var value) &&
      value.ValueKind == JsonValueKind.String ? value.GetString() : null;

  private static bool Active(JsonElement item) => item.ValueKind == JsonValueKind.Object &&
      (!item.TryGetProperty("archived", out var archived) || archived.ValueKind != JsonValueKind.True);

  private static JsonElement Targets(JsonElement post) => Object(Object(post, "plan"), "redes");

  internal static async Task<IReadOnlyList<Destination>> List(string owner, string network, NpgsqlDataSource db, CancellationToken ct)
  {
    using var workspace = await Workspace(owner, db, ct);
    if (workspace == null) return [];
    var root = workspace.RootElement;
    var counts = new Dictionary<(Guid Profile, Guid Target), (int All, int Scheduled, int Failed)>();
    foreach (var post in Array(root, "posts"))
    {
      if (!Guid.TryParse(Text(post, "profile"), out var profile) ||
          !Guid.TryParse(Text(Object(Targets(post), network), "destino"), out var target)) continue;
      var state = Text(Object(post, "states"), network);
      var count = counts.GetValueOrDefault((profile, target));
      counts[(profile, target)] = (count.All + 1, count.Scheduled + (state == "scheduled" ? 1 : 0),
          count.Failed + (state == "failed" ? 1 : 0));
    }
    var destinations = new List<Destination>();
    foreach (var profile in Array(root, "profiles").Where(Active))
    {
      if (!Guid.TryParse(Text(profile, "id"), out var id)) continue;
      foreach (var target in Array(profile, "channels").Where(Active))
      {
        if (Text(target, "network") != network || !Guid.TryParse(Text(target, "id"), out var targetId) ||
            Text(target, "name") is not { Length: > 0 and <= 200 } title) continue;
        var count = counts.GetValueOrDefault((id, targetId));
        destinations.Add(new(targetId, title, Text(profile, "name") ?? "", count.All, count.Scheduled, count.Failed));
      }
    }
    return destinations;
  }

  internal static async Task<Result?> Related(string owner, string network, string reference, string[] allowed,
      NpgsqlDataSource db, CancellationToken ct)
  {
    using var workspace = await Workspace(owner, db, ct);
    if (workspace == null) return null;
    var root = workspace.RootElement;
    var links = new Dictionary<(Guid Post, string Network), string>();
    foreach (var item in Array(root, "events"))
    {
      var key = Text(item, "network") ?? "";
      var url = Text(item, "url");
      if (Guid.TryParse(Text(item, "post"), out var id) && PostReference(key, url) != null)
        links.TryAdd((id, key), url!);
    }
    var candidates = links.Where(link => link.Key.Network == network && PostReference(network, link.Value) == reference)
        .Select(link => link.Key.Post).ToHashSet();
    if (network == "YouTube")
    {
      // YouTube references use the confirmed upload and the allowed channel, never a manual event link.
      candidates.Clear();
      await using var sql = db.CreateCommand("SELECT post FROM publications WHERE owner_id=$1 AND video_id=$2 AND channel_id=ANY($3)");
      sql.Parameters.AddWithValue(owner); sql.Parameters.AddWithValue(reference); sql.Parameters.AddWithValue(allowed);
      await using var rows = await sql.ExecuteReaderAsync(ct);
      while (await rows.ReadAsync(ct)) candidates.Add(rows.GetGuid(0));
    }
    if (candidates.Count != 1) return null;
    var postId = candidates.Single();
    var post = Array(root, "posts").FirstOrDefault(item => Guid.TryParse(Text(item, "id"), out var id) && id == postId);
    var title = Text(Object(post, "plan"), "titulo");
    var selected = Targets(post);
    if (title == null || Object(selected, network).ValueKind == JsonValueKind.Undefined) return null;

    string? youtube = null;
    if (Object(selected, "YouTube").ValueKind != JsonValueKind.Undefined)
    {
      await using var sql = db.CreateCommand("""
        SELECT channel_id,video_id FROM publications
        WHERE owner_id=$1 AND post=$2 AND channel_id=ANY($3) AND video_id IS NOT NULL
        ORDER BY created DESC LIMIT 2
        """);
      sql.Parameters.AddWithValue(owner); sql.Parameters.AddWithValue(postId); sql.Parameters.AddWithValue(allowed);
      await using var rows = await sql.ExecuteReaderAsync(ct);
      if (await rows.ReadAsync(ct))
      {
        var video = rows.GetString(1);
        if (Valid("YouTube", video) && !await rows.ReadAsync(ct)) youtube = "https://www.youtube.com/watch?v=" + video;
      }
    }
    var states = Object(post, "states");
    var destinations = Networks.Where(item => Object(selected, item).ValueKind != JsonValueKind.Undefined)
        .Select(item =>
        {
          var state = Text(states, item) ?? "draft";
          var link = item == "YouTube" ? youtube : links.GetValueOrDefault((postId, item));
          return new RelatedDestination(item, States.Contains(state) ? state : "draft", link);
        }).ToArray();
    return new(postId, title, destinations);
  }
}
