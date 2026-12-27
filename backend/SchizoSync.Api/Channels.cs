using Microsoft.AspNetCore.DataProtection;
using Npgsql;

public sealed record Channel(string Id, string Title);
public sealed class Channels(NpgsqlDataSource database, IDataProtectionProvider protection)
{
  private IDataProtector Protector(string owner, string id) =>
      protection.CreateProtector("SchizoSync.YouTube.v1", owner, id);

  public async Task Initialize(CancellationToken ct)
  {
    await using var cmd = database.CreateCommand("""
            CREATE TABLE IF NOT EXISTS youtube_channels (
                owner_id text NOT NULL,
                channel_id text NOT NULL,
                title text NOT NULL,
                protected_refresh text NOT NULL,
                PRIMARY KEY (owner_id,channel_id)
            )
            """);
    await cmd.ExecuteNonQueryAsync(ct);
  }

  public async Task Save(string owner, Channel channel, string refresh, CancellationToken ct)
  {
    ArgumentException.ThrowIfNullOrWhiteSpace(refresh);
    await using var cmd = database.CreateCommand("""
            INSERT INTO youtube_channels VALUES ($1,$2,$3,$4)
            ON CONFLICT (owner_id,channel_id) DO UPDATE
            SET title=excluded.title, protected_refresh=excluded.protected_refresh
            """);
    cmd.Parameters.AddWithValue(owner);
    cmd.Parameters.AddWithValue(channel.Id);
    cmd.Parameters.AddWithValue(channel.Title);
    cmd.Parameters.AddWithValue(Protector(owner, channel.Id).Protect(refresh));
    await cmd.ExecuteNonQueryAsync(ct);
  }

  public async Task<List<Channel>> List(string owner, CancellationToken ct)
  {
    await using var cmd = database.CreateCommand(
        "SELECT channel_id,title FROM youtube_channels WHERE owner_id=$1 ORDER BY title");
    cmd.Parameters.AddWithValue(owner);
    await using var rows = await cmd.ExecuteReaderAsync(ct);
    List<Channel> result = [];
    while (await rows.ReadAsync(ct)) result.Add(new(rows.GetString(0), rows.GetString(1)));
    return result;
  }

  public async Task<string?> Read(string owner, string id, CancellationToken ct)
  {
    await using var cmd = database.CreateCommand(
        "SELECT protected_refresh FROM youtube_channels WHERE owner_id=$1 AND channel_id=$2");
    cmd.Parameters.AddWithValue(owner);
    cmd.Parameters.AddWithValue(id);
    return await cmd.ExecuteScalarAsync(ct) is string value ? Protector(owner, id).Unprotect(value) : null;
  }

  public async Task<bool> Remove(string owner, string id, CancellationToken ct)
  {
    await using var cmd = database.CreateCommand(
        "DELETE FROM youtube_channels WHERE owner_id=$1 AND channel_id=$2");
    cmd.Parameters.AddWithValue(owner);
    cmd.Parameters.AddWithValue(id);
    return await cmd.ExecuteNonQueryAsync(ct) == 1;
  }
}
