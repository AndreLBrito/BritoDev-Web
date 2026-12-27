$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$name = 'schizosync-dev-db'
if (docker container ls -a --filter "name=^/$name$" --format '{{.Names}}') {
    docker start $name
    exit $LASTEXITCODE
}
$password = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:POSTGRES_PASSWORD = $password
try {
    docker run -d --name $name -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD -e POSTGRES_USER=schizosync -v schizosync-dev-data:/var/lib/postgresql/data postgres:17-alpine
    if ($LASTEXITCODE) { throw 'Docker' }
    @{ 'ConnectionStrings:Database' = "Host=127.0.0.1;Port=55432;Database=schizosync;Username=schizosync;Password=$password" } | ConvertTo-Json | dotnet user-secrets set --project SchizoSync.Api
    if ($LASTEXITCODE) { throw 'User Secrets' }
} finally { Remove-Item Env:POSTGRES_PASSWORD }
