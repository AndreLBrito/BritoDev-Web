using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;
using NpgsqlTypes;

public static class Publishing
{
  private const string Upload = "https://www.googleapis.com/upload/youtube/v3/";
  public static void Map(RouteGroupBuilder api)
  {
    PublishingRecovery.Map(api);
    var routes = api.MapGroup("/channels/{id}/publish");
    routes.MapGet("/permission", async (string id, bool captions, ClaimsPrincipal user, PublishingAccess access, CancellationToken ct) => Results.Ok(new { authorized = await access.Token(WorkspaceApi.Owner(user), id, captions, ct) != null }));
    routes.MapGet("/authorize", async (string id, bool captions, ClaimsPrincipal user, Channels channels, CancellationToken ct) =>
    {
      var owner = WorkspaceApi.Owner(user);
      if (await channels.Read(owner, id, ct) == null) return Results.NotFound();
      return Results.Challenge(new AuthenticationProperties
      {
        RedirectUri = "/authorized",
        Items ={
                ["owner"]=owner,["publish"]=id,["captions"]=captions?"1":"0",["session"]=WorkspaceApi.Session(user).ToString()
            }
      }, ["youtube"]);
    });
    routes.MapMethods("/{post:guid}/{actionName}", ["POST", "PUT", "DELETE"], Send);
  }
  internal static async Task<IResult> Send(string id, Guid post, string actionName, HttpContext context,
      GoogleClient google, Channels channels, NpgsqlDataSource db, PublishingAccess access, IMemoryCache cache, IDataProtectionProvider protection, DiagnosticLog log, CancellationToken ct)
  {
    var user = context.User;
    var owner = WorkspaceApi.Owner(user);
    var request = context.Request;
    if (await channels.Read(owner, id, ct) == null) return Results.NotFound();
    NpgsqlCommand Command(string sql)
    {
      var cmd = db.CreateCommand(sql);
      cmd.Parameters.AddWithValue(owner); cmd.Parameters.AddWithValue(id); cmd.Parameters.AddWithValue(post);
      return cmd;
    }
    if (request.Method == "DELETE" && actionName == "pending")
    {
      await using var clear = Command("DELETE FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND video_id IS NULL");
      await clear.ExecuteNonQueryAsync(ct);
      return Results.NoContent();
    }
    var token = await access.Token(owner, id, actionName == "caption", ct);
    if (token == null) return Results.Unauthorized();
    var protector = protection.CreateProtector("upload.v1", owner, id, post.ToString());
    var init = actionName == "start" && request.Method == "POST";
    var chunk = request.Method == "PUT" && Guid.TryParse(actionName, out _);
    var transfer = Guid.NewGuid();
    long bytes = 0;
    string url;
    if (init)
    {
      if (request.ContentLength is null or > 65536 || !long.TryParse(request.Headers["X-Upload-Content-Length"], out bytes) || bytes <= 0 ||
          !request.Headers["X-Upload-Content-Type"].ToString().StartsWith("video/")) return Results.BadRequest();
      url = Upload + "videos?uploadType=resumable&part=snippet,status&notifySubscribers=false";
    }
    else if (chunk)
    {
      transfer = Guid.Parse(actionName);
      await using var destination = Command("SELECT destination FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND transfer=$4 AND video_id IS NULL");
      destination.Parameters.AddWithValue(transfer);
      if (await destination.ExecuteScalarAsync(ct) is not string encrypted) return Results.NotFound();
      url = protector.Unprotect(encrypted);
    }
    else if (request.Method == "POST" && actionName is "cover" or "caption")
    {
      await using var saved = Command("SELECT video_id FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3");
      if (await saved.ExecuteScalarAsync(ct) is not string video || video != request.Query["videoId"]) return Results.NotFound();
      url = actionName == "cover" ? Upload + "thumbnails/set?uploadType=media&videoId=" + Uri.EscapeDataString(video) : Upload + "captions?part=snippet&uploadType=multipart";
    }
    else return Results.BadRequest();
    using var message = new HttpRequestMessage(chunk ? HttpMethod.Put : HttpMethod.Post, url);
    message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
    if (init)
    {
      var body = await request.ReadFromJsonAsync<JsonElement>(ct);
      if (!body.TryGetProperty("snippet", out var snippet) || !snippet.TryGetProperty("title", out var title) || string.IsNullOrWhiteSpace(title.GetString()) ||
          !body.TryGetProperty("status", out var status) || !status.TryGetProperty("privacyStatus", out var privacy) ||
          privacy.GetString() is not ("public" or "private" or "unlisted")) return Results.BadRequest();
      if (status.TryGetProperty("publishAt", out var at) && (privacy.GetString() != "private" || !at.TryGetDateTimeOffset(out var scheduled) || scheduled <= DateTimeOffset.UtcNow)) return Results.BadRequest();
      PublicationWorkspace.Receipt? receipt = null;
      if (user.Identity?.AuthenticationType == "LocalPublish")
      {
        if (!body.TryGetProperty("workspaceReceipt", out var payload)) return Results.BadRequest();
        try { receipt = payload.Deserialize<PublicationWorkspace.Receipt>(PublicationWorkspace.Json); }
        catch (JsonException) { return Results.BadRequest(); }
        if (receipt == null || receipt.Title?.Trim() != title.GetString()?.Trim() ||
            !status.TryGetProperty("publishAt", out var publishAt) || publishAt.GetDateTimeOffset() != receipt.PublishAt ||
            !status.TryGetProperty("selfDeclaredMadeForKids", out var kids) ||
            kids.ValueKind != (receipt.Kids ? JsonValueKind.True : JsonValueKind.False))
          return Results.BadRequest();
        receipt = await PublicationWorkspace.Prepare(owner, id, receipt, db, ct);
        if (receipt == null) return Results.Conflict(new { code = "destination_unavailable" });
      }
      message.Content = JsonContent.Create(new { snippet, status });
      foreach (var h in new[] { "X-Upload-Content-Type", "X-Upload-Content-Length" }) message.Headers.Add(h, request.Headers[h].ToString());
      await using var reserve = Command("""
          INSERT INTO publications(owner_id,channel_id,post,transfer,total_bytes,title,workspace_receipt,workspace_next_check_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $7 IS NOT NULL THEN now()+interval '2 minutes' END) ON CONFLICT DO NOTHING
          """);
      reserve.Parameters.AddWithValue(transfer);
      reserve.Parameters.AddWithValue(bytes);
      reserve.Parameters.AddWithValue(title.GetString()!);
      reserve.Parameters.AddWithValue(NpgsqlDbType.Jsonb,
        receipt == null ? DBNull.Value : (object)JsonSerializer.Serialize(receipt, PublicationWorkspace.Json));
      if (await reserve.ExecuteNonQueryAsync(ct) != 1) return Results.Conflict();
    }
    else
    {
      if (chunk && !ContentRangeHeaderValue.TryParse(request.Headers.ContentRange.ToString(), out _)) return Results.BadRequest();
      if (actionName == "caption")
      {
        var language = request.Query["language"].ToString();
        if (!System.Text.RegularExpressions.Regex.IsMatch(language, @"^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*$")) return Results.BadRequest();
        var multipart = new MultipartContent("related");
        multipart.Add(JsonContent.Create(new { snippet = new { videoId = request.Query["videoId"].ToString(), language, name = language, isDraft = false } }));
        var content = new StreamContent(request.Body);
        content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        multipart.Add(content);
        message.Content = multipart;
      }
      else
      {
        message.Content = new StreamContent(request.Body);
        message.Content.Headers.ContentLength = request.ContentLength ?? 0;
        if (request.ContentType != null) message.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(request.ContentType);
        if (chunk) message.Content.Headers.ContentRange = ContentRangeHeaderValue.Parse(request.Headers.ContentRange.ToString());
      }
    }
    using var response = await google.Send(message, ct);
    if ((int)response.StatusCode == 308)
    {
      if (response.Headers.TryGetValues("Range", out var ranges)) context.Response.Headers.Range = ranges.First();
      return request.Headers["X-SchizoSync-Upload-Flow"] == "partial-202"
        ? Results.Accepted()
        : Results.StatusCode(308);
    }
    if ((int)response.StatusCode is 401 or 403) cache.Remove(("publish", owner, id));
    if (!response.IsSuccessStatusCode)
    {
      if (init)
      {
        await using var release = Command("DELETE FROM publications WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND transfer=$4");
        release.Parameters.AddWithValue(transfer); await release.ExecuteNonQueryAsync(ct);
      }
      return Results.StatusCode((int)response.StatusCode);
    }
    if (init)
    {
      if (response.Headers.Location is not { IsAbsoluteUri: true, Scheme: "https", Host: "www.googleapis.com" } location) return Results.StatusCode(502);
      await using var save = Command("UPDATE publications SET destination=$4 WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND transfer=$5");
      save.Parameters.AddWithValue(protector.Protect(location.AbsoluteUri)); save.Parameters.AddWithValue(transfer);
      await save.ExecuteNonQueryAsync(ct);
      log.Write("api", "youtube.publish.transfer", "started", 201, context.TraceIdentifier);
      return Results.Created($"/api/channels/{id}/publish/{post}/{transfer}", new { transfer });
    }
    if (!chunk) return Results.NoContent();
    var result = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
    if (result.GetProperty("snippet").GetProperty("channelId").GetString() != id) return Results.Conflict();
    await using var complete = Command("UPDATE publications SET destination=NULL,video_id=$4,workspace_next_check_at=CASE WHEN workspace_receipt IS NOT NULL THEN now() END WHERE owner_id=$1 AND channel_id=$2 AND post=$3 AND transfer=$5");
    complete.Parameters.AddWithValue(result.GetProperty("id").GetString()!); complete.Parameters.AddWithValue(transfer);
    await complete.ExecuteNonQueryAsync(CancellationToken.None);
    log.Write("api", "youtube.publish.transfer", "completed", 200, context.TraceIdentifier);
    return Results.Ok(result);
  }
}
