#!/bin/sh
# Adds a machine to the WireGuard tunnel: doas ./scripts/wg-peer.sh <name> <10.0.0.x>
# Creates its keys, adds it to /etc/wireguard/wg0.conf (and to the running tunnel) and prints the config to put on
# that machine, also as a QR. A copy stays in /etc/wireguard/peers/<name>.conf.
set -eu

[ "$(id -u)" = 0 ] || { echo "Ejecútalo como root: doas $0 <nombre> <10.0.0.x>"; exit 1; }
name=${1:-}
ip=${2:-}
echo "$name" | grep -Eq '^[A-Za-z0-9_-]+$' || { echo "Uso: doas $0 <nombre> <10.0.0.x>  (nombre: letras, números, - y _)"; exit 1; }
echo "$ip" | grep -Eq '^10\.0\.0\.([2-9]|[1-9][0-9]|1[0-9][0-9]|2[0-4][0-9]|25[0-4])$' || { echo "La IP tiene que ser 10.0.0.2 … 10.0.0.254"; exit 1; }

conf=/etc/wireguard/wg0.conf
[ -f "$conf" ] || { echo "No existe $conf (ejecuta install.sh)"; exit 1; }
grep -q "^# $name\$" "$conf" && { echo "Ya hay un peer «$name»"; exit 1; }
grep -Eq "^AllowedIPs *= *$ip/32" "$conf" && { echo "$ip ya está en uso"; exit 1; }

# shellcheck disable=SC1091
. /etc/projectai/projectai.conf
umask 077
key=$(wg genkey)
pub=$(echo "$key" | wg pubkey)
psk=$(wg genpsk)
server=$(awk -F' *= *' '/^PrivateKey/ { print $2; exit }' "$conf" | wg pubkey)

printf '\n[Peer]\n# %s\nPublicKey = %s\nPresharedKey = %s\nAllowedIPs = %s/32\n' "$name" "$pub" "$psk" "$ip" >> "$conf"
if wg show wg0 >/dev/null 2>&1; then
    printf '%s' "$psk" > /tmp/psk.$$
    wg set wg0 peer "$pub" preshared-key /tmp/psk.$$ allowed-ips "$ip/32"
    rm -f /tmp/psk.$$
fi

mkdir -p /etc/wireguard/peers
cat > "/etc/wireguard/peers/$name.conf" <<CONF
[Interface]
PrivateKey = $key
Address = $ip/24
MTU = 1280

[Peer]
PublicKey = $server
PresharedKey = $psk
Endpoint = $DOMAIN:${WG_PORT:-51820}
AllowedIPs = 10.0.0.0/24
PersistentKeepalive = 25
CONF

echo "Peer «$name» ($ip) añadido. Su configuración (también en /etc/wireguard/peers/$name.conf):"
echo
cat "/etc/wireguard/peers/$name.conf"
command -v qrencode >/dev/null && { echo; qrencode -t ansiutf8 < "/etc/wireguard/peers/$name.conf"; }
