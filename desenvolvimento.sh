#!/usr/bin/env bash
set -euo pipefail
umask 077

workspace=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
runtime="$workspace/.ambiente"
project="$workspace"
pg="$runtime/pg17/usr/lib/postgresql/17/bin"

export PATH="$runtime/bin:$HOME/.local/bin:$PATH"
export DOTNET_ROOT="$runtime/dotnet"
export DOTNET_CLI_HOME="$runtime/dotnet-home"
export NUGET_PACKAGES="$runtime/nuget"
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 NG_CLI_ANALYTICS=false

postgres() {
    local command=$1
    shift
    LD_LIBRARY_PATH="$runtime/pg17/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" \
        "$pg/$command" "$@"
}

start_database() {
    if ! postgres pg_ctl -D "$runtime/pgdata" status >/dev/null; then
        postgres pg_ctl -D "$runtime/pgdata" -l "$runtime/logs/postgres.log" -w start
    fi
}

cd -- "$project"
case "${1:-}" in
    local|build|frontend|testes)
        if ! command -v node >/dev/null; then
            printf 'Node.js não encontrado. Instale uma versão compatível e disponibilize node no PATH.\n' >&2
            exit 1
        fi
        ;;
esac

if [[ ${1:-} == local ]]; then
    npm run build
    "$DOTNET_ROOT/dotnet" restore backend/SchizoSync.slnx
    set -- api
fi

case "${1:-ajuda}" in
    banco) start_database ;;
    parar-banco) postgres pg_ctl -D "$runtime/pgdata" -m fast -w stop ;;
    build) npm run build ;;
    frontend) exec npm start -- --host 127.0.0.1 --port 4282 ;;
    api)
        start_database
        export ConnectionStrings__Database="Host=127.0.0.1;Port=55432;Database=schizosync;Username=schizosync;Password=$(<"$runtime/db-password")"
        export Google__ClientSecret="$(<"$runtime/google-client-secret")"
        export ASPNETCORE_Kestrel__Certificates__Default__Path="$runtime/https/localhost.crt"
        export ASPNETCORE_Kestrel__Certificates__Default__KeyPath="$runtime/https/localhost.key"
        export Collection__Disabled="${Collection__Disabled:-true}"
        export Diagnostics__Path="$runtime/logs/schizosync.jsonl"
        export LocalMedia__Root="${LocalMedia__Root:-$HOME/Criacao}"
        export HOME="$runtime/api-home"
        exec "$DOTNET_ROOT/dotnet" run --project backend/SchizoSync.Api --no-restore
        ;;
    testes)
        start_database
        export ConnectionStrings__Database="Host=127.0.0.1;Port=55432;Database=schizosync_tests;Username=schizosync;Password=$(<"$runtime/db-password")"
        node --test scripts/*.test.mjs
        npm run lint
        npm run format:check
        exec "$DOTNET_ROOT/dotnet" test backend/SchizoSync.slnx --no-restore
        ;;
    navegador)
        pin=$(openssl x509 -in "$runtime/https/localhost.crt" -pubkey -noout |
            openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64 -A)
        exec google-chrome --user-data-dir="$runtime/chrome" \
            --ignore-certificate-errors-spki-list="$pin" 'https://localhost:7282/pt-br/social-manager/'
        ;;
    ajuda) printf 'Uso: %s {local|api|frontend|build|testes|banco|parar-banco|navegador}\n' "$0" ;;
    *) printf 'Comando desconhecido: %s\n' "$1" >&2; exit 2 ;;
esac
