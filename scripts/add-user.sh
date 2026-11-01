#!/bin/sh
# Authelia users (/var/lib/authelia/users.yml):
#   doas ./scripts/add-user.sh <name>              adds a user
#   doas ./scripts/add-user.sh --password <name>   changes the password of one that exists
# The name is shown as written («Kobayashi82»); to sign in, upper or lower case doesn't matter (it's stored in lower
# case and Authelia searches without case). Whoever signs in can do everything on the page: there's no other kind of
# user. Authelia notices the change by itself (watch: true).
set -eu

usage() { echo "Uso: doas $0 [--password] <usuario>"; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Ejecútalo como root: doas $0 <usuario>"; exit 1; }

change=
if [ "${1:-}" = --password ]; then change=1; shift; fi
shown=${1:-}
[ -n "$shown" ] || usage
echo "$shown" | grep -Eq '^[A-Za-z0-9._-]{1,64}$' || { echo "Usuario: letras, números, punto, guion y guion bajo"; exit 1; }
user=$(echo "$shown" | tr 'A-Z' 'a-z')
[ -x /usr/local/bin/authelia ] || { echo "Authelia no está instalado (ejecuta install.sh)"; exit 1; }

DOMAIN=localhost
# shellcheck disable=SC1091
[ -r /etc/projectai/projectai.conf ] && . /etc/projectai/projectai.conf
file=/var/lib/authelia/users.yml

exists=
[ -f "$file" ] && grep -q "^  $user:\$" "$file" && exists=1
if [ -n "$change" ] && [ -z "$exists" ]; then echo "«$user» no existe en $file"; exit 1; fi
if [ -z "$change" ] && [ -n "$exists" ]; then echo "«$user» ya existe (para cambiar su contraseña: $0 --password $user)"; exit 1; fi

# -- install.sh passes the password it already asked for; otherwise it's asked here.
pass=${PA_PASSWORD:-}
while [ -z "$pass" ]; do
    stty -echo 2>/dev/null || true
    printf 'Contraseña web de %s: ' "$shown"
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
if [ -n "$change" ]; then
    # -- Only the password line of that user's block changes.
    tmp=$(mktemp)
    HASH=$hash awk -v u="  $user:" '
        $0 == u { inside = 1; print; next }
        /^  [^ ]/ { inside = 0 }
        inside && /^    password:/ { print "    password: '"'"'" ENVIRON["HASH"] "'"'"'"; next }
        { print }' "$file" > "$tmp"
    cat "$tmp" > "$file"
    rm -f "$tmp"
    echo "Contraseña de «$user» cambiada."
else
    [ -s "$file" ] || echo "users:" > "$file"
    cat >> "$file" <<YAML
  $user:
    displayname: '$shown'
    password: '$hash'
    email: '$user@$DOMAIN'
    groups: []
YAML
    echo "Añadido «$shown» a Authelia (para entrar, mayúsculas o minúsculas da igual)."
fi
chown authelia:authelia "$file"
chmod 600 "$file"
