using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Npgsql;
using NpgsqlTypes;

public static class WorkspaceApi
{
  public static async Task Initialize(NpgsqlDataSource db)
  {
    await using var cmd = db.CreateCommand("""
        CREATE TABLE IF NOT EXISTS workspaces(
            owner_id text PRIMARY KEY, account uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
            revision bigint NOT NULL DEFAULT 0, document jsonb, updated timestamptz DEFAULT now());
        ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
        CREATE TABLE IF NOT EXISTS sessions(
            id uuid PRIMARY KEY, owner_id text NOT NULL, agent text NOT NULL, seen timestamptz NOT NULL DEFAULT now(),
            expires timestamptz NOT NULL);
        ALTER TABLE sessions ADD COLUMN IF NOT EXISTS privacy_policy_version text;
        ALTER TABLE sessions ADD COLUMN IF NOT EXISTS invited_email text;
        CREATE TABLE IF NOT EXISTS measurements(
            owner_id text NOT NULL, channel_id text NOT NULL, video text NOT NULL, sampled timestamptz NOT NULL,
            views bigint, subs bigint, likes bigint, comments bigint,
            PRIMARY KEY(owner_id,channel_id,video,sampled),
            FOREIGN KEY(owner_id,channel_id) REFERENCES youtube_channels ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS api_usage(day date NOT NULL, category text NOT NULL, calls integer NOT NULL, PRIMARY KEY(day,category));
        ALTER TABLE api_usage ADD COLUMN IF NOT EXISTS units integer;
        CREATE TABLE IF NOT EXISTS publish_grants(
            owner_id text NOT NULL, channel_id text NOT NULL, protected_refresh text NOT NULL,captions boolean NOT NULL,
            PRIMARY KEY(owner_id,channel_id), FOREIGN KEY(owner_id,channel_id) REFERENCES youtube_channels ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS publications(
            owner_id text NOT NULL, channel_id text NOT NULL, post uuid NOT NULL, transfer uuid NOT NULL UNIQUE,
            destination text, video_id text, created timestamptz DEFAULT now(),
            PRIMARY KEY(owner_id,channel_id,post),
            FOREIGN KEY(owner_id,channel_id) REFERENCES youtube_channels ON DELETE CASCADE);
        ALTER TABLE publications ADD COLUMN IF NOT EXISTS total_bytes bigint;
        ALTER TABLE publications ADD COLUMN IF NOT EXISTS private_upload boolean NOT NULL DEFAULT false;
        ALTER TABLE publications ADD COLUMN IF NOT EXISTS title text;
        ALTER TABLE publications ADD COLUMN IF NOT EXISTS workspace_registered boolean NOT NULL DEFAULT false;
        ALTER TABLE publications ADD COLUMN IF NOT EXISTS workspace_receipt jsonb;
        ALTER TABLE publications ADD COLUMN IF NOT EXISTS workspace_next_check_at timestamptz;
        ALTER TABLE publications ADD COLUMN IF NOT EXISTS workspace_publish_at timestamptz;
        CREATE INDEX IF NOT EXISTS publications_workspace_visibility ON publications(workspace_next_check_at)
            WHERE workspace_registered AND workspace_publish_at IS NOT NULL AND workspace_next_check_at IS NOT NULL;
        CREATE INDEX IF NOT EXISTS publications_workspace_recovery ON publications(workspace_next_check_at)
            WHERE workspace_receipt IS NOT NULL AND NOT workspace_registered;
        DELETE FROM sessions WHERE expires<now();
        """);
    await cmd.ExecuteNonQueryAsync();
  }

  public static string Owner(ClaimsPrincipal user) => user.FindFirstValue(ClaimTypes.NameIdentifier) ?? throw new UnauthorizedAccessException();
  public static Guid Session(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue("sid")!);
  public static readonly TimeSpan SessionLifetime = TimeSpan.FromDays(30);

  public static async Task Register(ClaimsPrincipal user, HttpContext ctx, DateTimeOffset expires)
  {
    var id = Guid.NewGuid();
    var agent = ctx.Request.Headers.UserAgent.ToString();
    await using var cmd = ctx.RequestServices.GetRequiredService<NpgsqlDataSource>().CreateCommand("""
        INSERT INTO sessions(id,owner_id,agent,expires,privacy_policy_version,invited_email) VALUES($1,$2,$3,$4,$5,$6)
        """);
    cmd.Parameters.AddWithValue(id);
    cmd.Parameters.AddWithValue(Owner(user));
    cmd.Parameters.AddWithValue(agent[..Math.Min(agent.Length, 200)]);
    cmd.Parameters.AddWithValue(expires.UtcDateTime);
    cmd.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)user.FindFirstValue(PrivacyNotice.Claim) ?? DBNull.Value);
    cmd.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)user.FindFirstValue(ClaimTypes.Email) ?? DBNull.Value);
    await cmd.ExecuteNonQueryAsync(ctx.RequestAborted);
    ((ClaimsIdentity)user.Identity!).AddClaim(new Claim("sid", id.ToString()));
  }

  public static async Task Validate(CookieValidatePrincipalContext c)
  {
    var now = c.Options.TimeProvider!.GetUtcNow();
    var expires = now + SessionLifetime;
    var renew = c.Properties.ExpiresUtc <= now + SessionLifetime / 2;
    if (c.Principal?.FindFirst("sid") == null)
    {
      await Register(c.Principal!, c.HttpContext, expires);
      renew = true;
    }
    else
    {
      var sql = renew
          ? "UPDATE sessions SET expires=GREATEST(expires,$3), seen=now() WHERE id=$1 AND owner_id=$2 AND expires>now() RETURNING 1"
          : "SELECT 1 FROM sessions WHERE id=$1 AND owner_id=$2 AND expires>now()";
      await using var cmd = c.HttpContext.RequestServices.GetRequiredService<NpgsqlDataSource>().CreateCommand(sql);
      cmd.Parameters.AddWithValue(Session(c.Principal));
      cmd.Parameters.AddWithValue(Owner(c.Principal));
      if (renew) cmd.Parameters.AddWithValue(expires.UtcDateTime);
      if (await cmd.ExecuteScalarAsync(c.HttpContext.RequestAborted) == null)
      {
        c.RejectPrincipal();
        return;
      }
    }
    if (renew)
    {
      c.Properties.IssuedUtc = now;
      c.Properties.ExpiresUtc = expires;
      c.ShouldRenew = true;
    }
  }

  public static void Map(RouteGroupBuilder api)
  {
    api.MapGet("/workspace", async (ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct) =>
    {
      await using var ensure = db.CreateCommand("INSERT INTO workspaces(owner_id) VALUES($1) ON CONFLICT DO NOTHING");
      ensure.Parameters.AddWithValue(Owner(user));
      await ensure.ExecuteNonQueryAsync(ct);
      await using var cmd = db.CreateCommand("""
            SELECT json_build_object('account',account,'admin',is_admin,'revision',revision,'data',document)::text FROM workspaces WHERE owner_id=$1
            """);
      cmd.Parameters.AddWithValue(Owner(user));
      return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!, "application/json");
    });
    api.MapPut("/workspace", async (Update update, ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct) =>
    {
      var data = update.Data;
      if (data.ValueKind != JsonValueKind.Object || !data.TryGetProperty("version", out var v) || v.ToString() != "1" ||
          new[] { "profiles", "posts", "events", "languages" }.Any(k => !data.TryGetProperty(k, out var a) || a.ValueKind != JsonValueKind.Array)
          || !data.TryGetProperty("active", out var active) || active.ValueKind != JsonValueKind.String) return Results.BadRequest();
      await using var cmd = db.CreateCommand("""
            UPDATE workspaces SET document=$1,revision=revision+1,updated=now()
            WHERE owner_id=$2 AND account=$3 AND revision=$4 RETURNING revision
            """);
      cmd.Parameters.AddWithValue(NpgsqlDbType.Jsonb, data.GetRawText());
      cmd.Parameters.AddWithValue(Owner(user)); cmd.Parameters.AddWithValue(update.Account); cmd.Parameters.AddWithValue(update.Revision);
      return await cmd.ExecuteScalarAsync(ct) is long revision ? Results.Ok(new { revision }) : Results.Conflict();
    });
    api.MapGet("/sessions", async (ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct) =>
    {
      await using var cmd = db.CreateCommand("SELECT id,agent,expires FROM sessions WHERE owner_id=$1 AND expires>now() ORDER BY seen DESC");
      cmd.Parameters.AddWithValue(Owner(user));
      await using var rows = await cmd.ExecuteReaderAsync(ct);
      List<object> sessions = [];
      while (await rows.ReadAsync(ct)) sessions.Add(new { id = rows.GetGuid(0), agent = rows.GetString(1), expires = rows.GetDateTime(2), current = rows.GetGuid(0) == Session(user) });
      return sessions;
    });
    api.MapDelete("/sessions/{id:guid}", async (Guid id, ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct) =>
    {
      await End(db, user, id, ct);
      return Results.NoContent();
    });
    api.MapPost("/logout", async (ClaimsPrincipal user, NpgsqlDataSource db, CancellationToken ct) =>
    {
      await End(db, user, Session(user), ct);
      return Results.SignOut(authenticationSchemes: [CookieAuthenticationDefaults.AuthenticationScheme]);
    });
  }
  private static async Task End(NpgsqlDataSource db, ClaimsPrincipal user, Guid id, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand("DELETE FROM sessions WHERE owner_id=$1 AND id=$2");
    cmd.Parameters.AddWithValue(Owner(user)); cmd.Parameters.AddWithValue(id); await cmd.ExecuteNonQueryAsync(ct);
  }
  public record Update(Guid Account, long Revision, JsonElement Data);
}
