#!/bin/sh
# Adds a user to Authelia (data/authelia/users.yml): add-user.sh <name> [1 = admin]
set -eu
cd "$(dirname "$0")/.."

user=${1:-}
admin=${2:-}
[ -n "$user" ] || { echo "Uso: make user NAME=<usuario> [ADMIN=1]"; exit 1; }
echo "$user" | grep -Eq '^[a-z0-9._-]+$' || { echo "Usuario: solo minúsculas, números, punto, guion y guion bajo"; exit 1; }

# shellcheck disable=SC1091
[ -f .env ] && . ./.env
group=${ADMIN_GROUP:-admins}
file=data/authelia/users.yml

if [ -f "$file" ] && grep -q "^  $user:" "$file"; then
    echo "«$user» ya existe en $file"
    exit 1
fi

stty -echo 2>/dev/null || true
printf 'Contraseña de %s: ' "$user"
read -r pass
stty echo 2>/dev/null || true
echo

hash=$(docker run --rm authelia/authelia:4.39 authelia crypto hash generate argon2 --password "$pass" | sed -n 's/^Digest: //p')
[ -n "$hash" ] || { echo "No se pudo calcular el hash"; exit 1; }

mkdir -p data/authelia
[ -s "$file" ] || echo "users:" > "$file"
if [ "$admin" = 1 ]; then groups="['$group']"; else groups="[]"; fi
cat >> "$file" <<YAML
  $user:
    displayname: '$user'
    password: '$hash'
    email: '$user@${DOMAIN:-localhost}'
    groups: $groups
YAML
chmod 600 "$file"
echo "Añadido «$user»$( [ "$admin" = 1 ] && echo " (grupo $group)")."
