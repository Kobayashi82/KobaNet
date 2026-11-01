#!/bin/sh
# Ports of the VPS that go straight to a machine through the tunnel (they don't pass through Caddy):
# SSH and Sunshine/Moonlight. Called by WireGuard (PostUp/PostDown): projectai-nat up|down <interface>.
# Every port here must also be in «ports:» of the wireguard service in docker-compose.yml.

ACTION=${1:-up}
WG=${2:-wg0}
PC=${PC_IP:-10.0.0.2}
RPI=${RPI_IP:-10.0.0.3}

# protocol   port(s)       destination
FORWARDS="
tcp         2022          $PC:22
tcp         2023          $RPI:22
tcp         47984         $PC
tcp         47989         $PC
tcp         48010         $PC
udp         47998:48000   $PC
udp         48002         $PC
udp         48010         $PC
"

if [ "$ACTION" = down ]; then OP=-D; else OP=-A; fi
ipt() { iptables "$@" || [ "$OP" = -D ]; }

ipt "$OP" FORWARD -i "$WG" -j ACCEPT
ipt "$OP" FORWARD -o "$WG" -j ACCEPT
ipt -t nat "$OP" POSTROUTING -o eth+ -j MASQUERADE

echo "$FORWARDS" | while read -r proto port dest; do
    [ -n "$proto" ] || continue
    ipt -t nat "$OP" PREROUTING -i eth+ -p "$proto" --dport "$port" -j DNAT --to-destination "$dest"
done

# Replies have to come back through the tunnel: the machines see the VPS (10.0.0.1) as the sender.
ipt -t nat "$OP" POSTROUTING -o "$WG" -d "$PC" -j MASQUERADE
ipt -t nat "$OP" POSTROUTING -o "$WG" -d "$RPI" -j MASQUERADE
exit 0
