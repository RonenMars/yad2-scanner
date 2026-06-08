#!/usr/bin/env bash
# Creates (or reuses) the "yad2-scanner" Neon project and writes its connection
# string into .env as DATABASE_URL. The macOS/Linux counterpart of
# setup_neon.ps1. Run from YOUR session so it uses the `neonctl auth` you already
# did:   ./setup_neon.sh
# Requires: neonctl (`npm i -g neonctl`) and jq (`brew install jq` /
#           `sudo apt install jq`).
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
env_path="$script_dir/.env"

command -v neonctl >/dev/null 2>&1 || { echo "neonctl not found — npm i -g neonctl"; exit 1; }
command -v jq      >/dev/null 2>&1 || { echo "jq not found — brew install jq / sudo apt install jq"; exit 1; }

echo "Looking for an existing 'yad2-scanner' project..."
project_id="$(neonctl projects list -o json \
  | jq -r '(.projects // .)[] | select(.name=="yad2-scanner") | .id' | head -n1)"

if [ -n "$project_id" ]; then
  echo "Reusing existing project: $project_id"
else
  echo "Creating project 'yad2-scanner'..."
  project_id="$(neonctl projects create --name yad2-scanner -o json | jq -r '.project.id')"
  echo "Created project: $project_id"
fi

uri="$(neonctl connection-string --project-id "$project_id" | tr -d '[:space:]')"
[ -n "$uri" ] || { echo "could not obtain a connection string"; exit 1; }

# Rewrite DATABASE_URL in .env. We drop any existing line and append the new one
# rather than sed-substitute, so the connection string (full of /, &, ?, =) is
# treated as a literal value with no escaping pitfalls.
if [ -f "$env_path" ]; then
  grep -v '^DATABASE_URL=' "$env_path" > "$env_path.tmp" 2>/dev/null || true
  mv "$env_path.tmp" "$env_path"
fi
printf 'DATABASE_URL=%s\n' "$uri" >> "$env_path"

masked="$(printf '%s' "$uri" | sed -E 's#://([^:]+):[^@]+@#://\1:****@#')"
echo
echo "DATABASE_URL written to .env (masked): $masked"
echo "Done."
