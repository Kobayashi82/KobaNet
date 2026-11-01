#!/bin/sh
# Ports of the VPS that go straight to a machine through the tunnel (they don't pass through Caddy):
# SSH to the PC and the Raspberry, and Sunshine/Moonlight. WireGuard calls it (PostUp/PostDown in wg0.conf):
#   projectai-nat up|down <wireguard interface>
# Installed as /usr/local/sbin/projectai-nat; the IPs come from /etc/projectai/projectai.conf.

ACTION=${1:-up}
WG=${2:-wg0}
[ -f /etc/projectai/projectai.conf ] && . /etc/projectai/projectai.conf
PC=${PC_IP:-10.0.0.2}
RPI=${RPI_IP:-10.0.0.3}
# The card that faces the internet: the one of the default route (eth0, ens3…).
EXT=$(ip -4 route show default | awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }')
[ -n "$EXT" ] || { echo "projectai-nat: no default route" >&2; exit 1; }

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

# -- Yours, from projectai.conf: FORWARDS_EXTRA="tcp 8899 10.0.0.3; udp 51413 10.0.0.2"
FORWARDS="$FORWARDS
$(echo "${FORWARDS_EXTRA:-}" | tr ';' '\n')"

if [ "$ACTION" = down ]; then OP=-D; else OP=-A; fi
# -- Going down, a rule that isn't there is not an error.
ipt() { iptables "$@" || [ "$OP" = -D ]; }

ipt "$OP" FORWARD -i "$WG" -j ACCEPT
ipt "$OP" FORWARD -o "$WG" -j ACCEPT

echo "$FORWARDS" | while read -r proto port dest; do
    [ -n "$proto" ] || continue
    case "$proto" in tcp | udp) ;; *) echo "projectai-nat: «$proto $port $dest» no vale (tcp|udp puerto destino)" >&2; continue ;; esac
    ipt -t nat "$OP" PREROUTING -i "$EXT" -p "$proto" --dport "$port" -j DNAT --to-destination "$dest"
done

# -- Replies have to come back through the tunnel: the machines see the VPS (10.0.0.1) as the sender.
ipt -t nat "$OP" POSTROUTING -o "$WG" -d "$PC" -j MASQUERADE
ipt -t nat "$OP" POSTROUTING -o "$WG" -d "$RPI" -j MASQUERADE
exit 0
