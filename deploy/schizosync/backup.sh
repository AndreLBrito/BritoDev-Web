#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -ne 1 || -e $1 ]]; then
  printf 'Uso: %s NOVO_DIRETORIO_DE_BACKUP\n' "$0" >&2
  exit 2
fi
destination=$(realpath -m -- "$1")
deployment=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
compose=(docker compose --project-directory "$deployment" --env-file "$deployment/.env" -f "$deployment/compose.yaml")
mkdir -- "$destination"

restart=()
for service in api edge; do
  if [[ -n $("${compose[@]}" ps -q --status running "$service") ]]; then restart+=("$service"); fi
done

finish() {
  if (( ${#restart[@]} )); then "${compose[@]}" up -d "${restart[@]}"; fi
}
trap finish EXIT

"${compose[@]}" stop edge api
"${compose[@]}" exec -T db pg_dump -U schizosync -d schizosync --format=custom --no-owner > "$destination/database.dump"
"${compose[@]}" run --rm -T --no-deps --entrypoint tar api -C /state -cf - keys media > "$destination/state.tar"
(
  cd "$destination"
  sha256sum database.dump state.tar > SHA256SUMS
)
