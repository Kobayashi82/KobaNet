#!/bin/sh
# ProjectAI on Alpine Linux, without Docker: WireGuard, Caddy, Authelia and the hub as OpenRC services, SSH only with
# your key (no passwords, no root) and fail2ban against whoever keeps trying.
#
#   doas ./install.sh        (or as root)
#
# The first time it asks everything at the start (your user and password, your SSH key, the domain, WireGuard and the
# web password) and then installs without asking anything else. Running it again later updates everything and keeps
# what is already set up (keys, users, secrets, services, certificates); it only asks for what is missing.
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

# ── questions: all at the start, only what is missing ───────────────

DOMAIN_RE='^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'
USER_RE='^[a-z_][a-z0-9_-]{0,31}$'
KEY_RE='^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com) [A-Za-z0-9+/=]+( .*)?$'

if [ ! -f "$CONF" ]; then
    install -d -m 755 /etc/projectai
    install -m 600 projectai.conf.example "$CONF"
    set_conf DOMAIN ''
fi
# shellcheck disable=SC1090
. "$CONF"

interactive() { [ -t 0 ] || die "$1 (ejecútalo en una terminal para que lo pregunte)"; }

# -- ask "question" default regex "what's wrong" → $answer (lowercase)
ask() {
    while :; do
        if [ -n "$2" ]; then printf '  %s [%s]: ' "$1" "$2"; else printf '  %s: ' "$1"; fi
        read -r answer
        answer=${answer:-$2}
        # -- Domains and system users always in lower case; the web user keeps how it was written (KEEP_CASE=1).
        [ -n "${KEEP_CASE:-}" ] || answer=$(echo "$answer" | tr 'A-Z' 'a-z')
        echo "$answer" | grep -Eq "$3" && [ "$answer" != root ] && return
        echo "  $4"
    done
}

# -- ask_secret "question" → $answer (typed twice, hidden, not empty)
ask_secret() {
    while :; do
        stty -echo
        printf '  %s: ' "$1"; read -r first_try
        printf '\n  Repítela: '; read -r second_try
        stty echo
        echo
        if [ -n "$first_try" ] && [ "$first_try" = "$second_try" ]; then answer=$first_try; return; fi
        echo "  No coinciden, o está vacía. Otra vez."
    done
}

# -- choose "question" "option" … → $choice (1, 2…)
choose() {
    question=$1; shift
    while :; do
        echo "  $question"
        n=0
        for option; do n=$((n + 1)); echo "    $n) $option"; done
        printf '  Elige [1]: '; read -r choice
        choice=${choice:-1}
        case $choice in '' | *[!0-9]*) ;; *) [ "$choice" -ge 1 ] && [ "$choice" -le "$n" ] && return ;; esac
        echo "  Escribe uno de los números"
    done
}

user_pass=
key_mode=
key_text=
wg_src=
wg_tmp=
web_pass=
web_user=
asked=
# -- A pasted wg0.conf has the server's private key: never left behind in /tmp, even if something fails.
trap '[ -z "$wg_tmp" ] || rm -f "$wg_tmp"' EXIT

# -- 1. Your user and its password (the password is for doas: SSH won't take it).
if ! echo "${ADMIN_USER:-}" | grep -Eq "$USER_RE" || [ "$ADMIN_USER" = root ]; then
    interactive "Falta ADMIN_USER en $CONF"
    say "1/5 · Tu usuario en el VPS"
    caller=${DOAS_USER:-${SUDO_USER:-}}
    [ "$caller" != root ] || caller=
    ask "Nombre (el único que podrá entrar por SSH)" "$caller" "$USER_RE" "Solo minúsculas, números, - y _ (y no root)"
    ADMIN_USER=$answer
    set_conf ADMIN_USER "$ADMIN_USER"
    asked=1
fi
user_pw=$(awk -F: -v u="$ADMIN_USER" '$1 == u { print $2 }' /etc/shadow)
case "$user_pw" in
    '' | '!'* | '*'*)
        interactive "$ADMIN_USER no tiene contraseña"
        [ -n "$asked" ] || say "1/5 · Tu usuario en el VPS"
        echo "  La contraseña de $ADMIN_USER sirve para doas (por SSH se entra solo con la llave)."
        ask_secret "Contraseña de $ADMIN_USER"
        user_pass=$answer
        asked=1
        ;;
esac

# -- 2. Your SSH key: pasted, root's, or a new one made here.
home=$(awk -F: -v u="$ADMIN_USER" '$1 == u { print $6 }' /etc/passwd)
home=${home:-/home/$ADMIN_USER}
keys="$home/.ssh/authorized_keys"
if [ ! -s "$keys" ]; then
    interactive "$ADMIN_USER no tiene llave SSH"
    say "2/5 · Tu llave SSH (solo se podrá entrar con ella)"
    if [ -s /root/.ssh/authorized_keys ]; then
        choose "¿Qué llave usará $ADMIN_USER?" "Pegar una llave pública (la .pub de tu ordenador)" \
            "La de root (la que pusiste al crear el VPS)" "Generar una nueva aquí (te digo dónde queda la privada)"
        case $choice in 1) key_mode=paste ;; 2) key_mode=root ;; 3) key_mode=generate ;; esac
    else
        choose "¿Qué llave usará $ADMIN_USER?" "Pegar una llave pública (la .pub de tu ordenador)" \
            "Generar una nueva aquí (te digo dónde queda la privada)"
        case $choice in 1) key_mode=paste ;; 2) key_mode=generate ;; esac
    fi
    if [ "$key_mode" = paste ]; then
        while :; do
            printf '  Pega la llave pública (una línea, «ssh-ed25519 AAAA… comentario»): '
            read -r key_text
            echo "$key_text" | grep -Eq "$KEY_RE" && break
            echo "  Eso no parece una llave pública (es el contenido del .pub, no la privada)"
        done
    fi
    asked=1
fi

# -- 3. The domain.
if ! echo "${DOMAIN:-}" | grep -Eq "$DOMAIN_RE" || [ "$DOMAIN" = mydomain.net ]; then
    interactive "Falta DOMAIN en $CONF"
    say "3/5 · Tu dominio"
    ask "Dominio (sin www ni https)" "" "$DOMAIN_RE" "No parece un dominio (ej. kobayashi82.net)"
    DOMAIN=$answer
    set_conf DOMAIN "$DOMAIN"
    asked=1
fi

# -- 4. WireGuard: the old wg0.conf (pasted or a file) keeps keys and peers; the PC and the RPi change nothing.
if [ ! -f /etc/wireguard/wg0.conf ]; then
    if [ -n "${WG_IMPORT:-}" ]; then
        [ -f "$WG_IMPORT" ] || die "WG_IMPORT: no existe $WG_IMPORT"
        wg_src=$WG_IMPORT
    else
        interactive "Falta la configuración de WireGuard"
        say "4/5 · WireGuard"
        choose "¿Traes el wg0.conf de antes? (conserva claves y peers: el PC y la Raspberry no cambian nada)" \
            "Pegar su contenido" "Está en un fichero de este VPS" "No: claves nuevas (los peers se añaden luego con wg-peer.sh)"
        case $choice in
            1)
                wg_tmp=$(mktemp)
                chmod 600 "$wg_tmp"
                while :; do
                    echo "  Pega el contenido de wg0.conf y pulsa Ctrl-D en una línea vacía:"
                    cat > "$wg_tmp"
                    grep -q '^\[Interface\]' "$wg_tmp" && grep -q '^PrivateKey' "$wg_tmp" && break
                    echo "  No tiene [Interface] y PrivateKey: ¿es el wg0.conf del servidor? Otra vez."
                done
                wg_src=$wg_tmp
                ok "Recibido ($(grep -c '^\[Peer\]' "$wg_tmp" || true) peers)"
                ;;
            2)
                while :; do
                    printf '  Ruta del fichero: '; read -r wg_src
                    [ -f "$wg_src" ] && grep -q '^PrivateKey' "$wg_src" && break
                    echo "  No existe, o no es un wg0.conf de servidor"
                done
                set_conf WG_IMPORT "$wg_src"
                ;;
        esac
    fi
    asked=1
fi

# -- 5. Your user on the web (Authelia): its name (yours on the VPS is only the suggestion) and its password.
if [ ! -s /var/lib/authelia/users.yml ]; then
    interactive "Falta el usuario de Authelia"
    say "5/5 · Tu usuario de la web (Authelia, para entrar en https://$DOMAIN)"
    KEEP_CASE=1
    ask "Usuario de la web (mayúsculas o minúsculas da igual al entrar)" "$ADMIN_USER" '^[A-Za-z0-9._-]{1,64}$' "Solo letras, números, punto, guion y guion bajo"
    KEEP_CASE=
    web_user=$answer
    if [ -n "$user_pass" ]; then
        choose "¿Qué contraseña para la web?" "La misma que la de $ADMIN_USER en el VPS" "Otra"
    else
        choice=2
    fi
    if [ "$choice" = 1 ]; then web_pass=$user_pass; else ask_secret "Contraseña web"; web_pass=$answer; fi
    asked=1
fi

[ -z "$asked" ] || say "Ya está todo: instalo sin preguntar nada más"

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
# -- The folder can be entered by the services (Caddy and Authelia read their files in it as their own users);
# -- projectai.conf, with the tokens, only by root (the services get it from their init scripts, which run as root).
chmod 755 /etc/projectai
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
if [ -n "$user_pass" ]; then
    printf '%s:%s\n' "$ADMIN_USER" "$user_pass" | chpasswd -c sha512 2>/dev/null ||
        printf '%s:%s\n' "$ADMIN_USER" "$user_pass" | chpasswd -c SHA512
    ok "Contraseña de $ADMIN_USER puesta"
fi
home=$(awk -F: -v u="$ADMIN_USER" '$1 == u { print $6 }' /etc/passwd)
keys="$home/.ssh/authorized_keys"
install -d -m 700 -o "$ADMIN_USER" -g "$ADMIN_USER" "$home/.ssh"
keyfile=
case $key_mode in
    paste)
        printf '%s\n' "$key_text" >> "$keys"
        ok "Añadida la llave pública que has pegado"
        ;;
    root)
        cat /root/.ssh/authorized_keys >> "$keys"
        ok "Copiada la llave de root"
        ;;
    generate)
        keyfile=/root/${ADMIN_USER}_ed25519
        rm -f "$keyfile" "$keyfile.pub"
        ssh-keygen -q -t ed25519 -N '' -C "$ADMIN_USER@$DOMAIN" -f "$keyfile"
        cat "$keyfile.pub" >> "$keys"
        ok "Generada una llave nueva (la privada te la enseño al final)"
        ;;
esac
[ -f "$keys" ] && chown "$ADMIN_USER:$ADMIN_USER" "$keys" && chmod 600 "$keys"
# -- Before closing passwords and root: your key has to be there, or you'd be locked out.
[ -s "$keys" ] || die "$ADMIN_USER no tiene llave SSH ($keys): no cierro el acceso sin ella"
ssh-keygen -l -f "$keys" >/dev/null 2>&1 || die "$keys no tiene ninguna llave pública válida"
# -- And a password: doas needs it, and a locked account (no password) can't even log in with a key.
case "$(awk -F: -v u="$ADMIN_USER" '$1 == u { print $2 }' /etc/shadow)" in
    '' | '!'* | '*'*) die "$ADMIN_USER no tiene contraseña: no sigo" ;;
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
install -d -m 755 /etc/fail2ban/jail.d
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
install -d -m 755 /etc/sysctl.d
echo 'net.ipv4.ip_forward = 1' > /etc/sysctl.d/90-projectai.conf
sysctl -q -p /etc/sysctl.d/90-projectai.conf
rc-update add sysctl boot >/dev/null 2>&1 || true

install -D -m 755 config/wireguard/nat.sh /usr/local/sbin/projectai-nat
install -d -m 700 /etc/wireguard /etc/wireguard/peers
wgconf=/etc/wireguard/wg0.conf
if [ ! -f "$wgconf" ] && [ -n "$wg_src" ]; then
    install -m 600 "$wg_src" "$wgconf"
    [ -z "$wg_tmp" ] || rm -f "$wg_tmp"
    ok "Traído tu wg0.conf (claves y peers)"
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
    install -D -m 755 "$bin" /usr/local/bin/authelia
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
    PA_PASSWORD=$web_pass "$REPO/scripts/add-user.sh" "$web_user" >/dev/null
    ok "Usuario web $web_user creado"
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
# -- «started» isn't enough (a service that fails keeps being restarted): each one has to be listening.
listening() { netstat -tln 2>/dev/null | grep -Eq "[:.]$1 "; }
check_port() {
    if listening "$2"; then
        ok "$1 escucha en el puerto $2"
    else
        warn "$1 no escucha en el puerto $2. Últimas líneas de /var/log/projectai/$3:"
        tail -n 5 "/var/log/projectai/$3" 2>/dev/null | sed 's/^/      /'
    fi
}
check_port Authelia 9091 authelia.log
check_port Caddy 443 caddy.log
check_port "El hub" 4000 hub.log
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

if [ -n "$keyfile" ]; then
    say "Tu llave privada nueva"
    cat <<EOF
  Está en $keyfile (solo root puede leerla). Cópiala a tu ordenador ANTES de cerrar esta sesión:
  guárdala como ~/.ssh/${ADMIN_USER}_vps (en Windows: C:\Users\<tú>\.ssh\\${ADMIN_USER}_vps) y entra con
      ssh -i ~/.ssh/${ADMIN_USER}_vps $ADMIN_USER@$DOMAIN
  En Linux o macOS, antes: chmod 600 ~/.ssh/${ADMIN_USER}_vps. Si quieres ponerle frase: ssh-keygen -p -f ~/.ssh/${ADMIN_USER}_vps
  Cuando ya entres con ella, bórrala del VPS: doas rm $keyfile $keyfile.pub
EOF
    if [ -t 0 ]; then
        printf '  ¿La muestro ahora para copiarla? [S/n]: '
        read -r show
        case $show in n | N) ;; *) echo; cat "$keyfile"; echo ;; esac
    fi
fi
