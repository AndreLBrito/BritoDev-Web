#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 1 ]]; then
  printf 'Uso: %s EMAIL_CONVIDADO\n' "$0" >&2
  exit 2
fi
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
docker compose run --rm -T --no-deps api issue-invite "$1"
