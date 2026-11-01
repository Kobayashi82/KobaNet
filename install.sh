#!/bin/sh
# ProjectAI on Alpine Linux, without Docker: WireGuard, Caddy, Authelia and the hub as OpenRC services, SSH only with
# your key (no passwords, no root) and fail2ban against whoever keeps trying.
#
#   doas ./install.sh        (or as root)
#
# The first time it creates /etc/projectai/projectai.conf and stops: fill it in and run it again. Running it again
# later updates everything and keeps what is already set up (keys, users, secrets, services, certificates).
set -eu
cd "$(dirname "$0")"
REPO=$(pwd)

CONF=/etc/projectai/projectai.conf
AUTHELIA_SERIES=4.39

say() { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# -- KEY=value in the config file (replaced, or added at the end).
set_conf() {
    if grep -q "^$1=" "$CONF"; then sed -i "s|^$1=.*|$1=$2|" "$CONF"; else echo "$1=$2" >> "$CONF"; fi
}

[ "$(id -u)" = 0 ] || die "Ejecútalo como root: doas ./install.sh"
[ -f /etc/alpine-release ] || die "Este script es para Alpine Linux"

# ── configuration ────────────────────────────────────────────────────

if [ ! -f "$CONF" ]; then
    install -d -m 700 /etc/projectai
    install -m 600 projectai.conf.example "$CONF"
    set_conf DOMAIN ''
    say "Creado $CONF (lo demás de ese fichero ya tiene valores; se puede cambiar luego)"
fi

# -- Asks for a value until it's valid: ask KEY "question" default regex "what's wrong"
ask() {
    while :; do
        if [ -n "$3" ]; then printf '  %s [%s]: ' "$2" "$3"; else printf '  %s: ' "$2"; fi
        read -r answer
        answer=$(echo "${answer:-$3}" | tr 'A-Z' 'a-z')
        if echo "$answer" | grep -Eq "$4" && [ "$answer" != root ]; then
            set_conf "$1" "$answer"
            return
        fi
        echo "  $5"
    done
}

# shellcheck disable=SC1090
. "$CONF"
DOMAIN_RE='^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'
USER_RE='^[a-z_][a-z0-9_-]{0,31}$'
need_domain=; need_user=
echo "${DOMAIN:-}" | grep -Eq "$DOMAIN_RE" && [ "$DOMAIN" != mydomain.net ] || need_domain=1
echo "${ADMIN_USER:-}" | grep -Eq "$USER_RE" && [ "$ADMIN_USER" != root ] || need_user=1
if [ -n "$need_domain$need_user" ]; then
    [ -t 0 ] || die "Faltan DOMAIN o ADMIN_USER en $CONF (o ejecútalo en una terminal para que los pregunte)"
    say "Configuración"
    if [ -n "$need_domain" ]; then ask DOMAIN "Tu dominio (sin www ni https)" "" "$DOMAIN_RE" "No parece un dominio (ej. kobayashi82.net)"; fi
    if [ -n "$need_user" ]; then
        # -- Whoever ran doas/sudo is most likely the one.
        caller=${DOAS_USER:-${SUDO_USER:-}}
        [ "$caller" = root ] && caller=
        ask ADMIN_USER "Tu usuario en el VPS (el único que entrará por SSH, con su llave)" "$caller" "$USER_RE" \
            "Solo minúsculas, números, - y _ (y no root: root no podrá entrar por SSH)"
    fi
    # shellcheck disable=SC1090
    . "$CONF"
    ok "Guardado en $CONF"
fi

# ── packages ─────────────────────────────────────────────────────────

say "Paquetes"
if ! grep -Eq '^[^#].*/community/?$' /etc/apk/repositories; then
    main=$(grep -Em1 '^[^#].*/main/?$' /etc/apk/repositories) || die "No encuentro el repositorio main en /etc/apk/repositories"
    echo "${main%/main*}/community" >> /etc/apk/repositories
    ok "Activado el repositorio community"
fi
apk update -q
apk add -q openssh doas fail2ban iptables wireguard-tools caddy nodejs curl openssl tzdata libqrencode-tools ca-certificates
node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' ||
    die "El hub necesita Node 22 o más (hay $(node --version)): usa una versión de Alpine más nueva"
ok "Instalados (Node $(node --version), $(caddy version | cut -d' ' -f1))"

if [ -n "${TZ:-}" ] && [ -f "/usr/share/zoneinfo/$TZ" ]; then
    ln -sf "/usr/share/zoneinfo/$TZ" /etc/localtime
    echo "$TZ" > /etc/timezone
fi

# -- Tokens that are still empty get a random value.
for key in KWAKE_TOKEN WAKE_TOKEN; do
    eval "value=\${$key:-}"
    if [ -z "$value" ]; then
        set_conf "$key" "$(openssl rand -hex 32)"
        ok "Generado $key en $CONF"
    fi
done
chmod 600 "$CONF"
# shellcheck disable=SC1090
. "$CONF"

# ── your user, SSH and fail2ban ──────────────────────────────────────

say "Usuario $ADMIN_USER y SSH"
if ! id "$ADMIN_USER" >/dev/null 2>&1; then
    adduser -D -s /bin/ash "$ADMIN_USER"
    ok "Creado el usuario $ADMIN_USER"
fi
addgroup "$ADMIN_USER" wheel 2>/dev/null || true
home=$(awk -F: -v u="$ADMIN_USER" '$1 == u { print $6 }' /etc/passwd)
keys="$home/.ssh/authorized_keys"
if [ ! -s "$keys" ] && [ -s /root/.ssh/authorized_keys ]; then
    install -d -m 700 -o "$ADMIN_USER" -g "$ADMIN_USER" "$home/.ssh"
    install -m 600 -o "$ADMIN_USER" -g "$ADMIN_USER" /root/.ssh/authorized_keys "$keys"
    ok "Copiadas a $ADMIN_USER las llaves SSH de root"
fi
# -- Before closing passwords and root: your key has to be there, or you'd be locked out.
[ -s "$keys" ] || die "$ADMIN_USER no tiene llave SSH ($keys). Añádela y vuelve a ejecutar: no cierro el acceso sin ella"
grep -Eq '^(ssh-|ecdsa-|sk-)' "$keys" || die "$keys no parece tener ninguna llave pública"

# -- A password for doas (SSH won't ask for it). A locked account (no password) can't even log in with a key.
pw=$(awk -F: -v u="$ADMIN_USER" '$1 == u { print $2 }' /etc/shadow)
case "$pw" in
    '' | '!'* | '*'*)
        [ -t 0 ] || die "$ADMIN_USER no tiene contraseña: ponle una (passwd $ADMIN_USER) y vuelve a ejecutar"
        echo "  $ADMIN_USER necesita una contraseña para doas (SSH entrará solo con la llave):"
        until passwd "$ADMIN_USER"; do :; done
        ;;
esac
install -d -m 755 /etc/doas.d
echo 'permit persist :wheel' > /etc/doas.d/projectai.conf
chmod 600 /etc/doas.d/projectai.conf
ok "$ADMIN_USER en wheel: doas con su contraseña"

# -- Some images use dropbear instead of OpenSSH: both can't have port 22.
if rc-service dropbear status >/dev/null 2>&1; then
    die "Esta máquina usa dropbear como servidor SSH. Instala y prueba OpenSSH primero (apk add openssh; rc-update add sshd; rc-service dropbear stop; rc-service sshd start) y vuelve a ejecutar"
fi
install -d -m 755 /etc/ssh/sshd_config.d
sed "s/@ADMIN_USER@/$ADMIN_USER/" config/ssh/projectai.conf > /etc/ssh/sshd_config.d/00-projectai.conf
chmod 644 /etc/ssh/sshd_config.d/00-projectai.conf
# -- sshd keeps the first value it reads: ours goes on the very first line, before anything the image set.
first='Include /etc/ssh/sshd_config.d/00-projectai.conf'
[ "$(head -n1 /etc/ssh/sshd_config)" = "$first" ] || sed -i "1i $first" /etc/ssh/sshd_config
[ -f /etc/ssh/ssh_host_ed25519_key ] || ssh-keygen -A >/dev/null
sshd -t || die "La configuración de sshd no es válida: no la aplico"
effective=$(sshd -T -C "user=$ADMIN_USER,host=check,addr=203.0.113.1")
for want in 'permitrootlogin no' 'passwordauthentication no' 'kbdinteractiveauthentication no'; do
    echo "$effective" | grep -qi "^$want\$" || die "sshd no queda con «$want»: revisa /etc/ssh/sshd_config"
done
rc-update add sshd default >/dev/null 2>&1 || true
rc-service sshd restart >/dev/null
ok "SSH: solo $ADMIN_USER, solo con llave, sin root (esta sesión sigue abierta)"

rc-update add syslog boot >/dev/null 2>&1 || true
rc-service syslog start >/dev/null 2>&1 || true
touch /var/log/messages
sed -e "s/@F2B_MAXRETRY@/${F2B_MAXRETRY:-5}/" -e "s/@F2B_FINDTIME@/${F2B_FINDTIME:-10m}/" -e "s/@F2B_BANTIME@/${F2B_BANTIME:-1h}/" \
    config/fail2ban/projectai.local > /etc/fail2ban/jail.d/projectai.local
rc-update add fail2ban default >/dev/null 2>&1 || true
rc-service fail2ban restart >/dev/null
ok "fail2ban: ${F2B_MAXRETRY:-5} fallos en ${F2B_FINDTIME:-10m} → baneo de ${F2B_BANTIME:-1h} (doble cada vez)"

# ── service users and folders ────────────────────────────────────────

system_user() {
    addgroup -S "$1" 2>/dev/null || true
    id "$1" >/dev/null 2>&1 || adduser -S -D -H -h "$2" -s /sbin/nologin -G "$1" "$1"
}
system_user projectai /var/lib/projectai
system_user authelia /var/lib/authelia
system_user caddy /var/lib/caddy
install -d -m 755 /var/log/projectai /opt/projectai

# ── WireGuard ────────────────────────────────────────────────────────

say "WireGuard"
echo 'net.ipv4.ip_forward = 1' > /etc/sysctl.d/90-projectai.conf
sysctl -q -p /etc/sysctl.d/90-projectai.conf
rc-update add sysctl boot >/dev/null 2>&1 || true

install -m 755 config/wireguard/nat.sh /usr/local/sbin/projectai-nat
install -d -m 700 /etc/wireguard /etc/wireguard/peers
wgconf=/etc/wireguard/wg0.conf
# -- First time, in a terminal: bring the old wg0.conf over? (keys and peers kept: the PC and the RPi change nothing)
if [ ! -f "$wgconf" ] && [ -z "${WG_IMPORT:-}" ] && [ -t 0 ]; then
    while :; do
        printf '  ¿Ruta de tu wg0.conf antiguo para conservar claves y peers? (vacío = claves nuevas): '
        read -r WG_IMPORT
        [ -z "$WG_IMPORT" ] || [ -f "$WG_IMPORT" ] && break
        echo "  No existe $WG_IMPORT"
    done
    if [ -n "$WG_IMPORT" ]; then set_conf WG_IMPORT "$WG_IMPORT"; fi
fi
if [ -n "${WG_IMPORT:-}" ] && [ ! -f "$wgconf" ]; then
    [ -f "$WG_IMPORT" ] || die "WG_IMPORT: no existe $WG_IMPORT"
    install -m 600 "$WG_IMPORT" "$wgconf"
    ok "Traído $WG_IMPORT (claves y peers)"
elif [ ! -f "$wgconf" ]; then
    umask 077
    printf '[Interface]\nPrivateKey = %s\n' "$(wg genkey)" > "$wgconf"
    umask 022
    ok "Claves nuevas del servidor (añade los peers con scripts/wg-peer.sh)"
fi
# -- [Interface] always ours: address, port, MTU and the NAT script (the keys and the peers are kept).
tmp=$(mktemp)
awk -v port="${WG_PORT:-51820}" '
    /^\[Interface\]/ { print; print "Address = 10.0.0.1/24"; print "ListenPort = " port; print "MTU = 1280";
                       print "PostUp = /usr/local/sbin/projectai-nat up %i"; print "PostDown = /usr/local/sbin/projectai-nat down %i";
                       inside = 1; next }
    /^\[/ { inside = 0 }
    inside && /^[ \t]*(Address|ListenPort|MTU|PostUp|PostDown|PreUp|PreDown|DNS|SaveConfig)[ \t]*=/ { next }
    { print }' "$wgconf" > "$tmp"
install -m 600 "$tmp" "$wgconf"
rm -f "$tmp"
grep -q '^PrivateKey' "$wgconf" || die "$wgconf no tiene PrivateKey"
peers=$(grep -c '^\[Peer\]' "$wgconf" || true)
ok "wg0: 10.0.0.1, puerto ${WG_PORT:-51820}/udp, $peers peers"

# ── Authelia ─────────────────────────────────────────────────────────

say "Authelia"
case $(uname -m) in
    x86_64) arch=amd64 ;;
    aarch64) arch=arm64 ;;
    armv7*) arch=arm ;;
    *) die "Arquitectura no soportada: $(uname -m)" ;;
esac
installed=$(/usr/local/bin/authelia --version 2>/dev/null | grep -o 'v[0-9][0-9.]*' | head -n1 || true)
latest=$(curl -fsSL "https://api.github.com/repos/authelia/authelia/releases?per_page=50" |
    grep -o "\"tag_name\": *\"v${AUTHELIA_SERIES}\.[0-9]*\"" | grep -o "v${AUTHELIA_SERIES}\.[0-9]*" | head -n1 || true)
if [ -z "$latest" ]; then
    [ -n "$installed" ] || die "No puedo saber qué versión de Authelia descargar (GitHub)"
    warn "No se pudo consultar GitHub: sigo con Authelia $installed"
elif [ "$installed" != "$latest" ]; then
    work=$(mktemp -d)
    base="https://github.com/authelia/authelia/releases/download/$latest"
    asset="authelia-$latest-linux-$arch-musl.tar.gz"
    if ! curl -fsSL -o "$work/a.tgz" "$base/$asset"; then
        # -- No musl build for this arch: the glibc one with Alpine's compatibility layer.
        asset="authelia-$latest-linux-$arch.tar.gz"
        curl -fsSL -o "$work/a.tgz" "$base/$asset" || die "No se pudo descargar Authelia $latest"
        apk add -q gcompat
    fi
    if curl -fsSL -o "$work/a.sha256" "$base/$asset.sha256" 2>/dev/null; then
        [ "$(awk '{ print $1 }' "$work/a.sha256")" = "$(sha256sum "$work/a.tgz" | awk '{ print $1 }')" ] ||
            die "La suma SHA-256 de Authelia no coincide: no la instalo"
        ok "Suma SHA-256 comprobada"
    else
        warn "Authelia $latest no publica .sha256 para $asset: descargado por HTTPS de GitHub sin comprobar la suma"
    fi
    tar -xzf "$work/a.tgz" -C "$work"
    bin=$(find "$work" -type f -name 'authelia*' ! -name '*.tar.gz' ! -name '*.sha256' ! -name '*.yml' ! -name '*.md' | head -n1)
    [ -n "$bin" ] || die "No encuentro el ejecutable de Authelia dentro de $asset"
    install -m 755 "$bin" /usr/local/bin/authelia
    rm -rf "$work"
    ok "Authelia $latest${installed:+ (antes $installed)}"
else
    ok "Authelia $installed (al día)"
fi

install -d -o authelia -g authelia -m 700 /var/lib/authelia /var/lib/authelia/secrets
for name in session storage jwt; do
    if [ ! -s "/var/lib/authelia/secrets/$name" ]; then
        openssl rand -hex 32 > "/var/lib/authelia/secrets/$name"
        ok "Generado el secreto $name"
    fi
done
chown authelia:authelia /var/lib/authelia/secrets/*
chmod 600 /var/lib/authelia/secrets/*
install -m 640 -o root -g authelia config/authelia/configuration.yml /etc/projectai/authelia.yml
if [ ! -s /var/lib/authelia/users.yml ]; then
    echo "  Tu usuario de Authelia (el de la web; su contraseña es aparte de la del sistema):"
    "$REPO/scripts/add-user.sh" "$ADMIN_USER"
fi
env DOMAIN="$DOMAIN" X_AUTHELIA_CONFIG_FILTERS=template \
    AUTHELIA_SESSION_SECRET_FILE=/var/lib/authelia/secrets/session \
    AUTHELIA_STORAGE_ENCRYPTION_KEY_FILE=/var/lib/authelia/secrets/storage \
    AUTHELIA_IDENTITY_VALIDATION_RESET_PASSWORD_JWT_SECRET_FILE=/var/lib/authelia/secrets/jwt \
    /usr/local/bin/authelia validate-config --config /etc/projectai/authelia.yml >/dev/null ||
    die "Authelia no acepta /etc/projectai/authelia.yml"
ok "Configuración válida"

# ── Caddy and the hub ────────────────────────────────────────────────

say "Caddy y el hub"
install -m 644 config/caddy/Caddyfile /etc/projectai/Caddyfile
DOMAIN="$DOMAIN" caddy validate --config /etc/projectai/Caddyfile --adapter caddyfile >/dev/null 2>&1 ||
    die "Caddy no acepta /etc/projectai/Caddyfile (DOMAIN=$DOMAIN caddy validate --config /etc/projectai/Caddyfile)"
# -- Alpine's own caddy service would take 80/443 too: ours is projectai-caddy.
rc-update del caddy default >/dev/null 2>&1 || true
rc-service caddy stop >/dev/null 2>&1 || true

rm -rf /opt/projectai/hub.new
install -d -m 755 /opt/projectai/hub.new
cp -R hub/src hub/public hub/package.json /opt/projectai/hub.new/
chown -R root:root /opt/projectai/hub.new
chmod -R a+rX,go-w /opt/projectai/hub.new
rm -rf /opt/projectai/hub
mv /opt/projectai/hub.new /opt/projectai/hub
install -d -o projectai -g projectai -m 700 /var/lib/projectai
ok "Hub en /opt/projectai/hub, datos en /var/lib/projectai"

# ── services ─────────────────────────────────────────────────────────

say "Servicios"
for svc in projectai-wg projectai-authelia projectai-caddy projectai-hub; do
    src="openrc/$svc"
    case $svc in
        # -- Where Alpine puts the binaries, in case it ever changes.
        projectai-caddy) sed "s#^command=.*#command=$(command -v caddy)#" "$src" > "/etc/init.d/$svc" ;;
        projectai-hub) sed "s#^command=.*#command=$(command -v node)#" "$src" > "/etc/init.d/$svc" ;;
        *) cp "$src" "/etc/init.d/$svc" ;;
    esac
    chmod 755 "/etc/init.d/$svc"
    rc-update add "$svc" default >/dev/null 2>&1 || true
    rc-service "$svc" restart >/dev/null 2>&1 || rc-service "$svc" start >/dev/null || die "No arranca $svc (mira /var/log/projectai/)"
    ok "$svc"
done

# ── checks ───────────────────────────────────────────────────────────

say "Comprobaciones"
sleep 4
for svc in projectai-wg projectai-authelia projectai-caddy projectai-hub sshd fail2ban; do
    if rc-service "$svc" status >/dev/null 2>&1; then ok "$svc en marcha"; else warn "$svc no está en marcha (rc-service $svc status)"; fi
done
curl -fsS http://127.0.0.1:4000/health >/dev/null 2>&1 && ok "El hub responde" || warn "El hub no responde (/var/log/projectai/hub.log)"
netstat -tln 2>/dev/null | grep -q ':443 ' && ok "Caddy escucha en 443" || warn "Nada escucha en 443 (/var/log/projectai/caddy.log)"
wg show wg0 >/dev/null 2>&1 && ok "wg0 levantado: $(wg show wg0 peers | wc -l) peers" || warn "wg0 no está levantado"

say "Listo"
cat <<EOF
  Página:           https://$DOMAIN   (login en https://auth.$DOMAIN)
  WireGuard:        clave pública del servidor $(wg show wg0 public-key 2>/dev/null || echo '?')
                    nuevo peer: doas ./scripts/wg-peer.sh <nombre> <10.0.0.x>
  k-wake (RPi):     KWAKE_TOKEN de $CONF en /etc/k-wake.env de la Raspberry
  K-Desktop:        «Encender mediante URL» → POST https://$DOMAIN/wake, cabecera X-Wake-Token (WAKE_TOKEN)
  Registros:        /var/log/projectai/ · fail2ban-client status sshd

  Antes de cerrar esta sesión, comprueba en otra ventana que entras: ssh $ADMIN_USER@$DOMAIN
EOF
