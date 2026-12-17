#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
secret() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
if [ ! -f .env ]; then
  project="${COMPOSE_PROJECT_NAME:-internal-chatbot}"
  volumes=$(docker volume ls --format "{{.Name}}")
  if printf "%s\n" "$volumes" | grep -Fx -e "${project}_postgres_data" -e "${project}_n8n_data" >/dev/null; then
    echo 'Existing volumes found. Copy the previous .env into this folder before starting. Do not regenerate keys.' >&2
    exit 1
  fi
  trap 'rm -f .env.tmp' EXIT HUP INT TERM
  sed -e "s/__GENERATE_POSTGRES_ADMIN_PASSWORD__/$(secret)/" \
      -e "s/__GENERATE_N8N_DB_PASSWORD__/$(secret)/" \
      -e "s/__GENERATE_N8N_ENCRYPTION_KEY__/$(secret)/" \
      -e "s/__GENERATE_N8N_RUNNERS_AUTH_TOKEN__/$(secret)/" .env.example > .env.tmp
  mv .env.tmp .env
  trap - EXIT HUP INT TERM
  echo 'Created .env with random credentials. Keep this file private and back it up safely.'
fi
if grep -Eq '__GENERATE_[A-Z_]+__' .env; then
  echo '.env contains placeholders. Configure credentials before starting. Never remove .env for an existing database.' >&2
  exit 1
fi
docker compose up -d --build --remove-orphans
docker compose ps
echo 'Initial setup: http://localhost:5678 (n8n), http://localhost:8080 (chatbot test page).'
