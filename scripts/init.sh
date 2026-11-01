#!/bin/sh
# First setup: .env, data folders, Authelia's secrets and first user, the tokens and WireGuard's template.
# It never overwrites what is already there: running it again only fills in what is missing.
set -eu
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
    cp .env.example .env
    echo "Creado .env: rellena DOMAIN (y lo demás si hace falta) y vuelve a ejecutar «make init»."
    exit 0
fi

# shellcheck disable=SC1091
. ./.env
[ -n "${DOMAIN:-}" ] && [ "$DOMAIN" != mydomain.net ] || { echo "Pon tu dominio en DOMAIN (.env)"; exit 1; }

secret() { openssl rand -hex 32; }

# -- Empty tokens in .env get a random value.
fill_token() {
    if grep -q "^$1=$" .env; then
        sed -i "s|^$1=$|$1=$(secret)|" .env
        echo "Generado $1 en .env"
    fi
}
fill_token KWAKE_TOKEN
fill_token WAKE_TOKEN

mkdir -p data/caddy/data data/caddy/config data/hub data/wireguard/templates data/authelia/secrets

# -- Authelia's secrets (if you come from the old setup, put your old ones here instead: the database needs its key).
for name in session storage jwt; do
    if [ ! -s "data/authelia/secrets/$name" ]; then
        secret > "data/authelia/secrets/$name"
        echo "Generado data/authelia/secrets/$name"
    fi
done
chmod 700 data/authelia/secrets
chmod 600 data/authelia/secrets/*

# -- WireGuard's server template: the one with PostUp/PostDown → projectai-nat. The previous one is kept as .bak.
template=data/wireguard/templates/server.conf
if [ -f "$template" ] && ! cmp -s config/wireguard/server.conf "$template"; then
    cp "$template" "$template.bak"
    echo "Guardada la plantilla anterior de WireGuard en $template.bak"
fi
cp config/wireguard/server.conf "$template"

# -- First Authelia user, in the admin group.
if [ ! -s data/authelia/users.yml ]; then
    printf 'Usuario de Authelia: '
    read -r user
    ./scripts/add-user.sh "$user" 1
fi

echo
echo "Listo. «make up» para arrancar."
