using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

public sealed class DiagnosticLog(IConfiguration configuration)
{
  private const long FileLimit = 1024 * 1024;
  private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
  private readonly string? path = configuration["Diagnostics:Path"];
  private readonly object gate = new();

  public void Write(string source, string operation, string category, int? status = null, string? trace = null, DateTimeOffset? occurredAt = null)
  {
    if (string.IsNullOrWhiteSpace(path)) return;
    var line = JsonSerializer.Serialize(new { at = (occurredAt ?? DateTimeOffset.UtcNow).ToUniversalTime(), source, operation, category, status, trace }, Json);
    try
    {
      lock (gate)
      {
        var file = new FileInfo(path);
        if (file.Exists && file.Length >= FileLimit) File.Move(path, path + ".1", overwrite: true);
        File.AppendAllText(path, line + "\n");
      }
    }
    catch (IOException) { }
    catch (UnauthorizedAccessException) { }
  }

  private sealed record ClientEvent(string Operation, string Category, int? Status, DateTimeOffset? At);

  public static void Map(RouteGroupBuilder api)
  {
    api.MapPost("/diagnostics", async (HttpContext context, DiagnosticLog log) =>
    {
      if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit)
        limit.MaxRequestBodySize = 1024;
      if (!context.Request.HasJsonContentType() || context.Request.ContentLength > 1024) return Results.BadRequest();
      ClientEvent? entry;
      try { entry = await context.Request.ReadFromJsonAsync<ClientEvent>(context.RequestAborted); }
      catch (JsonException) { return Results.BadRequest(); }
      if (entry is null ||
          entry.Operation is not ("workspace.load" or "workspace.save" or "youtube.dashboard" or
              "youtube.publish.validation" or "youtube.publish.permission" or "youtube.publish.transfer" or "youtube.publish.verify") ||
          entry.Category is not ("http" or "network" or "timeout" or "popup_blocked" or "authorization_cancelled" or
              "invalid_range" or "upload_interrupted" or "invalid_upload_response" or "unexpected") ||
          entry.Status is < 400 or > 599)
        return Results.BadRequest();
      var now = DateTimeOffset.UtcNow;
      var at = entry.At is { } clientTime && clientTime >= now.AddDays(-7) && clientTime <= now.AddMinutes(5) ? clientTime : now;
      log.Write("browser", entry.Operation, entry.Category, entry.Status, context.TraceIdentifier, at);
      return Results.NoContent();
    });
  }
}
