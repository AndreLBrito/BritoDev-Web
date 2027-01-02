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
    local|tunel|build|frontend|testes|publicar-youtube)
        if ! command -v node >/dev/null; then
            printf 'Node.js não encontrado. Instale uma versão compatível e disponibilize node no PATH.\n' >&2
            exit 1
        fi
        ;;
esac

database=schizosync
if [[ ${1:-} == tunel ]]; then
    if [[ $# -ne 2 || $2 != https://* ]]; then
        printf 'Uso: %s tunel https://endereco-do-tunel\n' "$0" >&2
        exit 2
    fi
    export DevelopmentAccess__Origin="$2"
    export Collection__Disabled=true
    database=schizosync_preview
fi

if [[ ${1:-} == local || ${1:-} == tunel ]]; then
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
        if [[ $database == schizosync_preview ]]; then
            export PGPASSFILE="$runtime/pgpass"
            if [[ $(postgres psql -XAtw -h 127.0.0.1 -p 55432 -U schizosync -d postgres \
                -c "SELECT 1 FROM pg_database WHERE datname = 'schizosync_preview'") != 1 ]]; then
                postgres createdb -w -h 127.0.0.1 -p 55432 -U schizosync "$database"
            fi
        fi
        export ConnectionStrings__Database="Host=127.0.0.1;Port=55432;Database=$database;Username=schizosync;Password=$(<"$runtime/db-password")"
        export Google__ClientSecret="${Google__ClientSecret:-$(<"$runtime/google-client-secret")}"
        export ASPNETCORE_Kestrel__Certificates__Default__Path="$runtime/https/localhost.crt"
        export ASPNETCORE_Kestrel__Certificates__Default__KeyPath="$runtime/https/localhost.key"
        export Collection__Disabled="${Collection__Disabled:-true}"
        export Diagnostics__Path="$runtime/logs/schizosync.jsonl"
        if [[ $database == schizosync ]]; then export LocalPublishing__Enabled=true; fi
        export PublishingQueue__Path="${PublishingQueue__Path:-$runtime/fila-$database}"
        export LocalMedia__Root="${LocalMedia__Root:-$HOME/Criacao}"
        export DataProtection__KeyDirectory="${DataProtection__KeyDirectory:-$runtime/api-home/.aspnet/DataProtection-Keys}"
        export DataProtection__LegacyApplicationNames__0="${DataProtection__LegacyApplicationNames__0:-$HOME/Desenvolvimento/BritoDev-Web/backend/SchizoSync.Api/}"
        export DataProtection__LegacyApplicationNames__1="${DataProtection__LegacyApplicationNames__1:-$HOME/Codex/BritoDev/repositorios/SchizoSync/backend/SchizoSync.Api/}"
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
    publicar-youtube)
        shift
        if [[ ${1:-} == agendar || ${1:-} == enviar-privado ]]; then
            lock_directory="$runtime/youtube-cli"
            mkdir -p -m 700 -- "$lock_directory"
            exec flock -n -E 75 "$lock_directory/upload.lock" node scripts/local-youtube.mjs "$@"
        fi
        exec node scripts/local-youtube.mjs "$@"
        ;;
    navegador)
        pin=$(openssl x509 -in "$runtime/https/localhost.crt" -pubkey -noout |
            openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64 -A)
        exec google-chrome --user-data-dir="$runtime/chrome" \
            --ignore-certificate-errors-spki-list="$pin" 'https://localhost:7282/pt-br/social-manager/'
        ;;
    ajuda) printf 'Uso: %s {local|tunel|api|frontend|build|testes|banco|parar-banco|navegador|publicar-youtube}\n' "$0" ;;
    *) printf 'Comando desconhecido: %s\n' "$1" >&2; exit 2 ;;
esac
