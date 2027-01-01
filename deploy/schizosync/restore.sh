#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -ne 2 || ! $1 =~ ^schizosync-restore-[a-z0-9-]+$ || ! -d $2 ]]; then
  printf 'Uso: %s schizosync-restore-NOME DIRETORIO_DO_BACKUP\n' "$0" >&2
  exit 2
fi
project=$1
backup=$(realpath -- "$2")
deployment=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
compose=(docker compose -p "$project" --project-directory "$deployment" --env-file "$deployment/.env" -f "$deployment/compose.yaml")
(
  cd "$backup"
  sha256sum --check SHA256SUMS
)
if [[ -n $("${compose[@]}" ps -aq) ]] || [[ -n $(docker volume ls -q --filter "label=com.docker.compose.project=$project") ]]; then
  printf 'O projeto de restauração deve ser novo. Escolha outro nome.\n' >&2
  exit 2
fi
"${compose[@]}" up -d --wait db
"${compose[@]}" exec -T db pg_restore -U schizosync -d schizosync --exit-on-error --single-transaction --no-owner < "$backup/database.dump"
"${compose[@]}" run --rm -T --no-deps --entrypoint tar api -C /state --no-same-owner --no-same-permissions -xf - < "$backup/state.tar"
printf 'Dados restaurados no projeto %s. A API e a fila continuam desligadas.\n' "$project"
