$ErrorActionPreference = 'Stop'
$secure = Read-Host 'Cole o segredo do cliente OAuth do Google' -AsSecureString
$secret = [System.Net.NetworkCredential]::new("", $secure).Password
if ([string]::IsNullOrWhiteSpace($secret)) { throw 'Segredo vazio.' }
try {
    @{ 'Google:ClientSecret' = $secret.Trim() } | ConvertTo-Json | dotnet user-secrets set --project "$PSScriptRoot/SchizoSync.Api"
    if ($LASTEXITCODE) { throw 'Não foi possível gravar no User Secrets.' }
} finally {
    $secure.Dispose()
    Remove-Variable secret, secure
}
