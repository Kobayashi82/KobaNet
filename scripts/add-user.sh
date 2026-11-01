#!/bin/sh
# Adds a user to Authelia (/var/lib/authelia/users.yml): doas ./scripts/add-user.sh <name>
# Whoever signs in through Authelia can do everything on the page: there's no other kind of user.
# Authelia notices the change by itself (watch: true).
set -eu

[ "$(id -u)" = 0 ] || { echo "Ejecútalo como root: doas $0 <usuario>"; exit 1; }
user=${1:-}
[ -n "$user" ] || { echo "Uso: doas $0 <usuario>"; exit 1; }
echo "$user" | grep -Eq '^[a-z0-9._-]+$' || { echo "Usuario: solo minúsculas, números, punto, guion y guion bajo"; exit 1; }
[ -x /usr/local/bin/authelia ] || { echo "Authelia no está instalado (ejecuta install.sh)"; exit 1; }

DOMAIN=localhost
# shellcheck disable=SC1091
[ -r /etc/projectai/projectai.conf ] && . /etc/projectai/projectai.conf
file=/var/lib/authelia/users.yml

if [ -f "$file" ] && grep -q "^  $user:" "$file"; then
    echo "«$user» ya existe en $file"
    exit 1
fi

# -- install.sh passes the password it already asked for; otherwise it's asked here.
pass=${PA_PASSWORD:-}
while [ -z "$pass" ]; do
    stty -echo 2>/dev/null || true
    printf 'Contraseña web de %s: ' "$user"
    read -r pass
    printf '\nRepítela: '
    read -r again
    stty echo 2>/dev/null || true
    echo
    [ -n "$pass" ] && [ "$pass" = "$again" ] && break
    pass=
    echo "No coinciden (o está vacía). Otra vez."
done

hash=$(/usr/local/bin/authelia crypto hash generate argon2 --password "$pass" | sed -n 's/^Digest: //p')
[ -n "$hash" ] || { echo "No se pudo calcular el hash"; exit 1; }

install -d -o authelia -g authelia -m 700 /var/lib/authelia
[ -s "$file" ] || echo "users:" > "$file"
cat >> "$file" <<YAML
  $user:
    displayname: '$user'
    password: '$hash'
    email: '$user@$DOMAIN'
    groups: []
YAML
chown authelia:authelia "$file"
chmod 600 "$file"
echo "Añadido «$user» a Authelia."
