using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

internal static class SessionProtection
{
  public static void Configure(WebApplicationBuilder builder)
  {
    if (builder.Configuration["DataProtection:KeyDirectory"] is not { Length: > 0 } directory) return;
    var keys = new DirectoryInfo(directory);
    var primary = DataProtectionProvider.Create(keys, settings => settings.SetApplicationName("SchizoSync"));
    var previous = builder.Configuration.GetSection("DataProtection:LegacyApplicationNames").GetChildren()
        .Select(entry => entry.Value)
        .OfType<string>()
        .Where(name => name.Length > 0 && name != "SchizoSync")
        .Distinct(StringComparer.Ordinal)
        .Select(name => DataProtectionProvider.Create(keys, settings =>
            settings.SetApplicationName(name).DisableAutomaticKeyGeneration()))
        .ToArray();
    builder.Services.AddSingleton<IDataProtectionProvider>(new CompatibleProvider(primary, previous));
  }

  private sealed class CompatibleProvider(IDataProtectionProvider primary, IDataProtectionProvider[] previous)
      : IDataProtectionProvider
  {
    public IDataProtector CreateProtector(string purpose) =>
        new CompatibleProtector(primary.CreateProtector(purpose), previous.Select(p => p.CreateProtector(purpose)).ToArray());
  }

  private sealed class CompatibleProtector(IDataProtector primary, IDataProtector[] previous) : IDataProtector
  {
    public IDataProtector CreateProtector(string purpose) =>
        new CompatibleProtector(primary.CreateProtector(purpose), previous.Select(p => p.CreateProtector(purpose)).ToArray());

    public byte[] Protect(byte[] plaintext) => primary.Protect(plaintext);

    public byte[] Unprotect(byte[] protectedData)
    {
      try { return primary.Unprotect(protectedData); }
      catch (CryptographicException)
      {
        foreach (var protector in previous)
        {
          try { return protector.Unprotect(protectedData); }
          catch (CryptographicException) { }
        }
        throw;
      }
    }
  }
}
