using System.Text.Json;

internal sealed record YouTubeReleasePolicy(bool PrivateOnly)
{
  internal static bool IsPrivateUpload(JsonElement status) =>
      status.ValueKind == JsonValueKind.Object &&
      status.TryGetProperty("privacyStatus", out var privacy) &&
      privacy.ValueKind == JsonValueKind.String && privacy.GetString() == "private" &&
      !status.TryGetProperty("publishAt", out _);

  internal static IResult ApprovalRequired() =>
      Results.Json(new { code = "youtube_public_approval_required" }, statusCode: 403);
}
