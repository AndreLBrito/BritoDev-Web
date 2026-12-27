$ErrorActionPreference = 'Stop'
$secret = Read-Host 'Cole o segredo do cliente OAuth do Google' -MaskInput
if ([string]::IsNullOrWhiteSpace($secret)) { throw 'Segredo vazio.' }
try {
    @{ 'Google:ClientSecret' = $secret.Trim() } | ConvertTo-Json | dotnet user-secrets set --project "$PSScriptRoot/SchizoSync.Api"
    if ($LASTEXITCODE) { throw 'Não foi possível gravar no User Secrets.' }
} finally {
    Remove-Variable secret
}
