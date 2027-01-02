using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Npgsql;
using NpgsqlTypes;

internal static class PilotAccess
{
  internal const string Invitation = "pilot_invitation";
  internal const string ReturningOwner = "pilot_returning_owner";
  private const string BrowserCookie = "__Host-SchizoSync-Pilot";
  private static readonly TimeSpan BrowserLifetime = TimeSpan.FromDays(90);

  private static ITimeLimitedDataProtector BrowserProtection(HttpContext context) => context.RequestServices
    .GetRequiredService<IDataProtectionProvider>().CreateProtector("SchizoSync.PilotBrowser.v1").ToTimeLimitedDataProtector();

  internal static string? TrustedOwner(HttpContext context)
  {
    if (!context.Request.Cookies.TryGetValue(BrowserCookie, out var cookie)) return null;
    try { return BrowserProtection(context).Unprotect(cookie); }
    catch (CryptographicException) { return null; }
  }

  internal static void TrustBrowser(HttpContext context, string owner) =>
    context.Response.Cookies.Append(BrowserCookie, BrowserProtection(context).Protect(owner, BrowserLifetime),
      new CookieOptions { Secure = true, HttpOnly = true, SameSite = SameSiteMode.Lax, Path = "/", MaxAge = BrowserLifetime });

  internal static async Task<bool> IsReturning(NpgsqlDataSource db, string owner, string email, CancellationToken ct)
  {
    await using var cmd = db.CreateCommand("SELECT 1 FROM pilot_invites WHERE owner_id=$1 AND email=$2 AND used_at IS NOT NULL LIMIT 1");
    cmd.Parameters.AddWithValue(owner);
    cmd.Parameters.AddWithValue(email.Trim().ToLowerInvariant());
    return await cmd.ExecuteScalarAsync(ct) != null;
  }

  internal static async Task Initialize(NpgsqlDataSource db)
  {
    await using var cmd = db.CreateCommand("""
      CREATE TABLE IF NOT EXISTS pilot_invites (
        code_hash bytea PRIMARY KEY, email text NOT NULL, issued_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days', used_at timestamptz, owner_id text
      );
      CREATE TABLE IF NOT EXISTS pilot_waitlist (
        position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL UNIQUE,
        referral text NOT NULL UNIQUE, referred_by bigint REFERENCES pilot_waitlist(position),
        joined_at timestamptz NOT NULL DEFAULT now()
      );
      """);
    await cmd.ExecuteNonQueryAsync();
  }

  internal static string? Email(string? value) =>
    value is { Length: > 0 and <= 254 } email && MailAddress.TryCreate(email.Trim(), out var address) &&
    address.Address == email.Trim() ? address.Address.ToLowerInvariant() : null;

  internal static async Task<string> Issue(NpgsqlDataSource db, string email, CancellationToken ct)
  {
    var code = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
    await using var cmd = db.CreateCommand("INSERT INTO pilot_invites(code_hash,email) VALUES($1,$2)");
    cmd.Parameters.AddWithValue(Digest(code)); cmd.Parameters.AddWithValue(email);
    await cmd.ExecuteNonQueryAsync(ct);
    return code;
  }

  internal static async Task<bool> Available(NpgsqlDataSource db, string code, CancellationToken ct)
  {
    if (!ValidCode(code)) return false;
    await using var cmd = db.CreateCommand("SELECT 1 FROM pilot_invites WHERE code_hash=$1 AND used_at IS NULL AND expires_at>now()");
    cmd.Parameters.AddWithValue(Digest(code));
    return await cmd.ExecuteScalarAsync(ct) != null;
  }

  internal static async Task<bool> Redeem(NpgsqlDataSource db, string code, string email, string owner, CancellationToken ct)
  {
    if (!ValidCode(code)) return false;
    await using var cmd = db.CreateCommand("""
      UPDATE pilot_invites SET used_at=now(),owner_id=$3
      WHERE code_hash=$1 AND email=$2 AND used_at IS NULL AND expires_at>now() RETURNING 1
      """);
    cmd.Parameters.AddWithValue(Digest(code)); cmd.Parameters.AddWithValue(email.Trim().ToLowerInvariant());
    cmd.Parameters.AddWithValue(owner);
    return await cmd.ExecuteScalarAsync(ct) != null;
  }

  internal static IResult InvitationPage(HttpContext context, IAntiforgery antiforgery, string? target, bool rejected = false)
  {
    var token = antiforgery.GetAndStoreTokens(context);
    var message = rejected ? "<p role=\"alert\">Código inválido, vencido ou já utilizado.</p>" : "";
    return PublicChannelLookup.Page(context, "Acesso por convite", $$"""
      <p>Informe o código recebido para liberar a etapa de login.</p>
      {{message}}
      <form method="post" action="/login">
        <input type="hidden" name="{{token.FormFieldName}}" value="{{HtmlEncoder.Default.Encode(token.RequestToken!)}}">
        <input type="hidden" name="retorno" value="{{(target == "extensao" ? "extensao" : "")}}">
        <label for="invitation">Código de convite</label>
        <input id="invitation" name="invitation" maxlength="22" autocomplete="off" spellcheck="false" required>
        <button type="submit">Validar convite</button>
      </form>
      <p><a href="/schizosync/lista-de-espera">Entrar na lista de espera</a> · <a href="/schizosync/ferramentas">Usar ferramentas sem conta</a></p>
      """);
  }

  internal static void Map(WebApplication app)
  {
    app.MapGet("/schizosync/lista-de-espera", (HttpContext context, IAntiforgery anti, string? refcode) =>
      WaitlistPage(context, anti, refcode));
    app.MapPost("/schizosync/lista-de-espera", Join).RequireRateLimiting("waitlist");
    app.MapGet("/schizosync/lista-de-espera/posicao", CurrentPosition).RequireRateLimiting(PublicChannelLookup.RateLimit);
  }

  private static IResult WaitlistPage(HttpContext context, IAntiforgery anti, string? reference)
  {
    var token = anti.GetAndStoreTokens(context);
    return PublicChannelLookup.Page(context, "Lista de espera", $$"""
      <p>Deixe seu e-mail para registrar interesse no piloto do SchizoSync.</p>
      <form method="post" action="/schizosync/lista-de-espera">
        <input type="hidden" name="{{token.FormFieldName}}" value="{{HtmlEncoder.Default.Encode(token.RequestToken!)}}">
        <input type="hidden" name="refcode" value="{{(ValidCode(reference) ? reference : "")}}">
        <label for="waitlist-email">E-mail</label>
        <input id="waitlist-email" name="email" type="email" maxlength="254" autocomplete="email" required>
        <label class="consent"><input type="checkbox" name="accept" value="yes" required>
          <span>Aceito guardar meu e-mail para a lista de espera e o contato sobre o piloto. <a href="/schizosync/privacidade" target="_blank" rel="noopener">Privacidade</a></span>
        </label>
        <button type="submit">Entrar na lista</button>
      </form>
      """);
  }

  private static async Task<IResult> Join(HttpContext context, IAntiforgery anti, NpgsqlDataSource db, CancellationToken ct)
  {
    if (!context.Request.HasFormContentType || context.Request.ContentLength > 4096 ||
        !await anti.IsRequestValidAsync(context)) return Results.BadRequest();
    var form = await context.Request.ReadFormAsync(ct);
    var email = Email(form["email"]);
    if (email == null || form["accept"] != "yes") return Results.BadRequest();
    var code = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
    var reference = form["refcode"].ToString();
    await using var insert = db.CreateCommand("""
      INSERT INTO pilot_waitlist(email,referral,referred_by)
      VALUES($1,$2,(SELECT position FROM pilot_waitlist WHERE referral=$3))
      ON CONFLICT(email) DO NOTHING RETURNING position
      """);
    insert.Parameters.AddWithValue(email); insert.Parameters.AddWithValue(code);
    insert.Parameters.AddWithValue(NpgsqlDbType.Text, ValidCode(reference) ? reference : DBNull.Value);
    if (await insert.ExecuteScalarAsync(ct) is not long)
      return PublicChannelLookup.Page(context, "Lista de espera", "<p>Se este endereço já estiver na lista, a inscrição anterior foi preservada.</p>");
    return await CurrentPosition(context, db, code, ct);
  }

  private static async Task<IResult> CurrentPosition(HttpContext context, NpgsqlDataSource db, string? code, CancellationToken ct)
  {
    if (!ValidCode(code)) return Results.NotFound();
    // Only count a referral once the referred creator redeems a legitimate invitation.
    await using var lookup = db.CreateCommand("""
      WITH scores AS (
        SELECT w.position, count(referred.position) AS referrals
        FROM pilot_waitlist w LEFT JOIN pilot_waitlist referred ON referred.referred_by=w.position
          AND EXISTS(SELECT 1 FROM pilot_invites i WHERE i.email=referred.email AND i.used_at IS NOT NULL)
        GROUP BY w.position
      ), ranks AS (SELECT position, row_number() OVER(ORDER BY referrals DESC,position) AS rank FROM scores)
      SELECT rank FROM ranks WHERE position=(SELECT position FROM pilot_waitlist WHERE referral=$1)
      """);
    lookup.Parameters.AddWithValue(code!);
    if (await lookup.ExecuteScalarAsync(ct) is not long rank) return Results.NotFound();
    var link = HtmlEncoder.Default.Encode($"https://{context.Request.Host}/schizosync/lista-de-espera?refcode={code}");
    return PublicChannelLookup.Page(context, "Sua posição na lista de espera", $$"""
      <p>Sua posição agora é <strong>{{rank}}</strong>. O ranking pode mudar conforme novas indicações forem confirmadas.</p>
      <p>Uma indicação conta quando a pessoa indicada entra no piloto com um convite próprio.</p>
      <p><a href="/schizosync/lista-de-espera/posicao?code={{code}}">Guardar o link para acompanhar minha posição</a></p>
      <label for="referral">Seu link de indicação</label>
      <input id="referral" readonly value="{{link}}">
      """);
  }

  private static bool ValidCode(string? value) => value is { Length: 22 } && Regex.IsMatch(value, @"\A[A-Za-z0-9_-]{22}\z");
  private static byte[] Digest(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));
}
