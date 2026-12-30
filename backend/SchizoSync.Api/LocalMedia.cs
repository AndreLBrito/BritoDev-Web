using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Caching.Memory;

public static class LocalMedia
{
  private sealed record ResolveRequest(string Kind, string Path);
  private sealed record MediaLink(string Owner, string Kind, string Path);

  public static void Map(RouteGroupBuilder api, string? directory)
  {
    if (string.IsNullOrWhiteSpace(directory)) return;
    var root = Path.GetFullPath(directory);
    api.MapPost("/local-media", async (HttpContext context, IMemoryCache cache) =>
    {
      if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit)
        limit.MaxRequestBodySize = 8192;
      if (!context.Request.HasJsonContentType() || context.Request.ContentLength > 8192) return Results.BadRequest();
      ResolveRequest? request;
      try { request = await context.Request.ReadFromJsonAsync<ResolveRequest>(context.RequestAborted); }
      catch (System.Text.Json.JsonException) { return Results.BadRequest(); }
      if (request == null || Find(root, request.Kind, request.Path) is not { } media) return Results.NotFound();
      var id = Guid.NewGuid().ToString("N");
      cache.Set(("local-media", id), new MediaLink(WorkspaceApi.Owner(context.User), request.Kind, media.File.FullName), TimeSpan.FromHours(2));
      return Results.Ok(new { url = "/api/local-media/" + id });
    });
    api.MapGet("/local-media/{id}", (string id, HttpContext context, IMemoryCache cache) =>
    {
      if (!cache.TryGetValue<MediaLink>(("local-media", id), out var link) || link == null ||
          link.Owner != WorkspaceApi.Owner(context.User) || Find(root, link.Kind, link.Path) is not { } media)
        return Results.NotFound();
      return Results.File(media.File.FullName, media.Type, lastModified: media.File.LastWriteTimeUtc, enableRangeProcessing: true);
    });
  }

  private static (FileInfo File, string Type)? Find(string root, string kind, string path)
  {
    if (string.IsNullOrWhiteSpace(path) || path.Length > 4096 || path.Any(char.IsControl)) return null;
    var type = (kind, Path.GetExtension(path).ToLowerInvariant()) switch
    {
      ("video", ".mp4" or ".m4v") => "video/mp4",
      ("video", ".mov") => "video/quicktime",
      ("video", ".webm") => "video/webm",
      ("video", ".mkv") => "video/x-matroska",
      ("video", ".avi") => "video/x-msvideo",
      ("srt", ".srt") => "text/plain",
      ("cover", ".png") => "image/png",
      ("cover", ".jpg" or ".jpeg") => "image/jpeg",
      ("cover", ".webp") => "image/webp",
      _ => null
    };
    if (type == null) return null;
    try
    {
      var full = Path.GetFullPath(path, root);
      var relative = Path.GetRelativePath(root, full);
      var parts = relative.Split(Path.DirectorySeparatorChar);
      if (Path.IsPathRooted(relative) || parts[0] is ".." or ".") return null;
      var current = root;
      if (File.GetAttributes(current).HasFlag(FileAttributes.ReparsePoint)) return null;
      foreach (var part in parts)
      {
        current = Path.Combine(current, part);
        if (File.GetAttributes(current).HasFlag(FileAttributes.ReparsePoint)) return null;
      }
      var file = new FileInfo(full);
      return file.Exists && file.Length > 0 ? (file, type) : null;
    }
    catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException)
    {
      return null;
    }
  }
}
