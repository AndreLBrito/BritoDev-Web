#!/usr/bin/env bash
set -euo pipefail

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set ON_ERROR_STOP=1 <<'SQL'
\getenv app_password SCHIZOSYNC_DB_PASSWORD
CREATE ROLE schizosync LOGIN PASSWORD :'app_password';
ALTER DATABASE schizosync OWNER TO schizosync;
SQL
