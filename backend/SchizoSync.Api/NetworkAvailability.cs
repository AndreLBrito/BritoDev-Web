internal sealed class NetworkAvailability
{
  private static readonly string[] Supported = ["YouTube", "Instagram", "Facebook", "TikTok"];

  internal NetworkAvailability(bool hosted, string? configured)
  {
    Enabled = hosted
      ? (configured ?? "YouTube").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
          .Distinct(StringComparer.Ordinal).ToArray()
      : Supported;
    if (!Allows("YouTube") || Enabled.Any(network => !Supported.Contains(network, StringComparer.Ordinal)))
      throw new InvalidOperationException("Hosting:EnabledNetworks deve incluir YouTube e conter apenas redes conhecidas.");
  }

  internal IReadOnlyList<string> Enabled { get; }
  internal bool Allows(string network) => Enabled.Contains(network, StringComparer.Ordinal);
}
