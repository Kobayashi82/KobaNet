#!/bin/sh
# Installs k-wake on the Raspberry: sudo ./install.sh
# The first time it asks what it needs (suggesting what it can find out by itself) and saves it in /etc/k-wake.env.
# Running it again updates k-wake and keeps the settings.
set -eu
cd "$(dirname "$0")"

say() { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Ejecútalo con sudo: sudo ./install.sh"
command -v python3 >/dev/null || die "Falta python3 (sudo apt install python3)"
command -v systemctl >/dev/null || die "Este instalador es para un sistema con systemd (Raspberry Pi OS)"

ENV=/etc/k-wake.env

# -- ask "question" default regex "what's wrong" → $answer
ask() {
    while :; do
        if [ -n "$2" ]; then printf '  %s [%s]: ' "$1" "$2"; else printf '  %s: ' "$1"; fi
        read -r answer
        answer=${answer:-$2}
        echo "$answer" | grep -Eq "$3" && return
        echo "  $4"
    done
}

if [ ! -f "$ENV" ]; then
    [ -t 0 ] || die "Falta $ENV (ejecútalo en una terminal para que lo pregunte)"
    say "Configuración de k-wake"

    # -- This Raspberry's WireGuard address: only the tunnel will reach k-wake.
    wg_ip=$(ip -4 -o addr show wg0 2>/dev/null | awk '{ split($4, a, "/"); print a[1]; exit }')
    [ -n "$wg_ip" ] || warn "No veo wg0 levantado: ¿está WireGuard conectado al VPS? (sudo wg show)"
    ask "IP de WireGuard de esta Raspberry" "${wg_ip:-10.0.0.3}" '^10\.0\.0\.[0-9]{1,3}$' "Tiene que ser 10.0.0.x"
    listen="$answer:9099"

    echo "  El token está en el VPS: doas grep KWAKE_TOKEN /etc/projectai/projectai.conf"
    ask "KWAKE_TOKEN (pégalo)" "" '^[A-Za-z0-9]{16,}$' "Pega solo el valor (lo que va después de KWAKE_TOKEN=)"
    token=$answer

    ask "IP del PC en la red de casa (fíjala en el router para que no cambie)" "" '^([0-9]{1,3}\.){3}[0-9]{1,3}$' "Una IP como 192.168.1.50"
    pc_ip=$answer

    # -- If the PC is on now, its MAC is in the neighbour table after a ping.
    ping -c 1 -W 1 "$pc_ip" >/dev/null 2>&1 || true
    mac=$(ip neigh show "$pc_ip" 2>/dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "lladdr") { print toupper($(i + 1)); exit } }')
    if [ -n "$mac" ]; then
        ok "El PC está encendido: su MAC es $mac"
    else
        echo "  No veo el PC ahora (¿apagado?). Su MAC sale en Windows con: ipconfig /all → «Dirección física»"
        echo "  de la tarjeta por cable (o en el alias «wake» que usabas antes en esta Raspberry)."
    fi
    ask "MAC del PC (la de la tarjeta con Wake-on-LAN)" "$mac" '^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$' "Una MAC como AA:BB:CC:DD:EE:FF"
    pc_mac=$(echo "$answer" | tr 'a-f-' 'A-F:')

    # -- The house network's broadcast: the one of the card that reaches the PC.
    lan_if=$(ip -4 route get "$pc_ip" 2>/dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }')
    brd=$(ip -4 -o addr show "${lan_if:-eth0}" 2>/dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "brd") { print $(i + 1); exit } }')
    ask "Broadcast de la red de casa" "${brd:-192.168.1.255}" '^([0-9]{1,3}\.){3}[0-9]{1,3}$' "Una IP como 192.168.1.255"
    broadcast="$answer 255.255.255.255"

    umask 077
    cat > "$ENV" <<EOF
# k-wake: written by install.sh (see k-wake.env.example for what each line is).
LISTEN=$listen
KWAKE_TOKEN=$token
PC_MAC=$pc_mac
PC_LAN_IP=$pc_ip
PC_PORTS=2502,22,445,3389
BROADCAST="$broadcast"
EOF
    umask 022
    ok "Guardado en $ENV"
fi

say "Instalando"
install -D -m 755 k-wake.py /opt/k-wake/k-wake.py
install -m 644 k-wake.service /etc/systemd/system/k-wake.service
chmod 600 "$ENV"
systemctl daemon-reload
systemctl enable k-wake >/dev/null 2>&1
systemctl restart k-wake
ok "k-wake instalado y en marcha (arranca solo al encender)"

# -- With ufw on, let the tunnel reach it (and only the tunnel).
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active'; then
    port=$(sed -n 's/^LISTEN=.*:\([0-9]*\)$/\1/p' "$ENV")
    ufw allow in on wg0 to any port "${port:-9099}" proto tcp >/dev/null
    ok "ufw: abierto el puerto ${port:-9099} solo desde wg0"
fi

say "El router para el VPS (datos de Orange desde fuera)"
command -v socat >/dev/null || apt-get install -y -q socat >/dev/null
wg_ip=$(ip -4 -o addr show wg0 2>/dev/null | awk '{ split($4, a, "/"); print a[1]; exit }')
router=$(ip -4 route show default 2>/dev/null | awk '{ print $3; exit }')
printf 'LISTEN_IP=%s\nROUTER=%s\n' "${wg_ip:-10.0.0.3}" "${router:-192.168.1.1}" > /etc/router-vps.env
install -m 644 router-vps.service /etc/systemd/system/router-vps.service
systemctl daemon-reload
systemctl enable router-vps >/dev/null 2>&1
systemctl restart router-vps
ok "router-vps: ${wg_ip:-10.0.0.3}:9098 → ${router:-192.168.1.1}:80, solo para el VPS"
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active'; then
    ufw allow in on wg0 to any port 9098 proto tcp >/dev/null
    ok "ufw: abierto el 9098 solo desde wg0"
fi

say "Vigilante del WiFi y registros en disco"
install -m 755 wifi-vigilante /usr/local/bin/wifi-vigilante
install -m 644 wifi-vigilante.service /etc/systemd/system/wifi-vigilante.service
systemctl daemon-reload
systemctl enable wifi-vigilante >/dev/null 2>&1
systemctl restart wifi-vigilante
ok "wifi-vigilante: reinicia el WiFi a los 3 min sin router, y la Raspberry a los 10"
mkdir -p /etc/systemd/journald.conf.d
install -m 644 50-persistente.conf /etc/systemd/journald.conf.d/50-persistente.conf
systemctl restart systemd-journald
journalctl --flush >/dev/null 2>&1 || true
ok "registros guardados en la tarjeta (máximo 50 MB)"

say "Comprobación"
sleep 2
LISTEN=$(sed -n 's/^LISTEN=//p' "$ENV")
KWAKE_TOKEN=$(sed -n 's/^KWAKE_TOKEN=//p' "$ENV")
if command -v curl >/dev/null && answer=$(curl -fsS -m 5 -H "X-KWake-Token: $KWAKE_TOKEN" "http://$LISTEN/status" 2>&1); then
    ok "Responde en $LISTEN: $answer"
else
    warn "No responde en $LISTEN todavía: sudo journalctl -u k-wake -n 20"
fi
cat <<EOF

  En la página del VPS, la Raspberry tiene que salir «Conectada».
  Para cambiar algo: sudo nano $ENV && sudo systemctl restart k-wake
EOF
