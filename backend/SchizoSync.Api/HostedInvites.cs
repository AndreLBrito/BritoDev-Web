internal sealed class HostedInvites(bool required, IReadOnlySet<string> emails)
{
  internal bool Allows(string? email) => !required || email is not null && emails.Contains(email);
}
