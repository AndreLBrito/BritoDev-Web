using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;

public sealed class PublishingAccess(NpgsqlDataSource db, IDataProtectionProvider protection, IMemoryCache cache, GoogleClient google, DiagnosticLog log)
{
  private IDataProtector Protector(string owner, string channel) => protection.CreateProtector("SchizoSync.Publish.v1", owner, channel);
  private record Grant(string Token, bool Captions);
  public async Task Save(string owner, string channel, string refresh, bool captions, string access, CancellationToken ct)
  {
    ArgumentException.ThrowIfNullOrWhiteSpace(refresh);
    await using var cmd = db.CreateCommand("""
        INSERT INTO publish_grants(owner_id,channel_id,protected_refresh,captions) VALUES($1,$2,$3,$4)
        ON CONFLICT(owner_id,channel_id) DO UPDATE SET protected_refresh=excluded.protected_refresh,captions=excluded.captions
        """);
    cmd.Parameters.AddWithValue(owner);
    cmd.Parameters.AddWithValue(channel);
    cmd.Parameters.AddWithValue(Protector(owner, channel).Protect(refresh));
    cmd.Parameters.AddWithValue(captions);
    await cmd.ExecuteNonQueryAsync(ct);
    cache.Set(("publish", owner, channel), new Grant(access, captions), TimeSpan.FromMinutes(40));
  }
  public async Task<string?> Token(string owner, string channel, bool captions, CancellationToken ct)
  {
    var key = ("publish", owner, channel);
    if (cache.TryGetValue<Grant>(key, out var grant) && grant != null) return !captions || grant.Captions ? grant.Token : null;
    await using var cmd = db.CreateCommand("SELECT protected_refresh,captions FROM publish_grants WHERE owner_id=$1 AND channel_id=$2");
    cmd.Parameters.AddWithValue(owner);
    cmd.Parameters.AddWithValue(channel);
    string encrypted;
    bool withCaptions;
    await using (var reader = await cmd.ExecuteReaderAsync(ct))
    {
      if (!await reader.ReadAsync(ct)) return null;
      encrypted = reader.GetString(0);
      withCaptions = reader.GetBoolean(1);
    }
    if (captions && !withCaptions) return null;
    string refresh;
    try { refresh = Protector(owner, channel).Unprotect(encrypted); }
    catch (CryptographicException)
    {
      log.Write("api", "youtube.publish.permission", "grant_unreadable");
      return null;
    }
    var token = await google.Renew(refresh, ct);
    if (token == null || (await google.Mine(token, ct)).Channel.Id != channel) return null;
    cache.Set(key, new Grant(token, withCaptions), TimeSpan.FromMinutes(40));
    return token;
  }
}
