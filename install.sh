#!/bin/sh
# KobaNet on Alpine Linux, without Docker: WireGuard, Caddy, Authelia and the hub as OpenRC services, SSH only with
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
SNAPPYMAIL_SERIES=3
PHP=php84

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
    say "1/12 · Tu usuario en el VPS"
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
        [ -n "$asked" ] || say "1/12 · Tu usuario en el VPS"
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
    say "2/12 · Tu llave SSH (solo se podrá entrar con ella)"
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
    say "3/12 · Tu dominio"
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
        say "4/12 · WireGuard"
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
    say "5/12 · Tu usuario de la web (Authelia, para entrar en https://$DOMAIN)"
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

# -- 6. Your own mail (maddy): whether you want it, your mailbox, and the relay it sends through.
# -- The relay's key is never kept in projectai.conf (the services read that file): only in /etc/maddy/relay.conf.
relay_conf_key() { [ -r /etc/maddy/relay.conf ] && awk '$1 == "auth" && $2 == "plain" { print $4 }' /etc/maddy/relay.conf; }
mail_say() { [ -n "$mail_asked" ] || say "6/12 · Tu correo (tú@$DOMAIN en este VPS)"; mail_asked=1; asked=1; }
mail_asked=
mail_addr=
mail_aliases=
mail_pass=
relay_key=
if [ "${MAIL:-}" != yes ] && [ "${MAIL:-}" != no ]; then
    interactive "Falta MAIL en $CONF (yes o no)"
    mail_say
    choose "¿Montar tu correo aquí? (recibir en tú@$DOMAIN y leerlo con Thunderbird, el móvil…)" "Sí" "No"
    if [ "$choice" = 1 ]; then MAIL=yes; else MAIL=no; fi
    set_conf MAIL "$MAIL"
fi
if [ "$MAIL" = yes ]; then
    if [ ! -s /var/lib/maddy/credentials.db ]; then
        interactive "Falta tu buzón de correo"
        mail_say
        # -- The mailbox's name is what you log in with; your public addresses can be aliases of it, so whoever knows
        # -- them still doesn't know the login (maddy can't ban repeated failures on IMAP and 587).
        ask "Tu buzón: el usuario con el que entras (lo de antes de @$DOMAIN; mejor uno que no des a nadie)" "$ADMIN_USER" \
            '^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$' "Solo minúsculas, números, punto, guion y guion bajo"
        mail_addr=$answer@$DOMAIN
        ask "Tus direcciones públicas, que llegan a ese buzón (separadas por espacios; Enter: ninguna)" "" \
            '^([a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?( +|$))*$' "Solo minúsculas, números, punto, guion y guion bajo"
        mail_aliases=$answer
        if [ -n "$user_pass" ]; then
            choose "¿Qué contraseña para el correo?" "La misma que la de $ADMIN_USER en el VPS" "Otra"
        else
            choice=2
        fi
        if [ "$choice" = 1 ]; then mail_pass=$user_pass; else ask_secret "Contraseña del correo"; mail_pass=$answer; fi
    fi
    # -- A relay.conf from before these settings existed: its relay and user come into projectai.conf (and its key stays).
    if [ -z "${MAIL_RELAY:-}" ] && [ -n "$(relay_conf_key)" ]; then
        MAIL_RELAY=$(awk '$1 == "targets" { sub("^tcp://", "", $2); print $2 }' /etc/maddy/relay.conf)
        MAIL_RELAY_USER=$(awk '$1 == "auth" && $2 == "plain" { print $3 }' /etc/maddy/relay.conf)
        set_conf MAIL_RELAY "$MAIL_RELAY"
        set_conf MAIL_RELAY_USER "$MAIL_RELAY_USER"
    fi
    if [ -z "${MAIL_RELAY:-}" ]; then
        interactive "Falta MAIL_RELAY en $CONF"
        mail_say
        choose "¿Por dónde se envía? (Clouding bloquea los puertos 25 y 587 de salida)" \
            "Brevo, puerto 2525 (gratis; antes crea la cuenta y autentica tu dominio en ella)" "Otro relay SMTP" \
            "Ninguno: solo recibir"
        case $choice in
            1) MAIL_RELAY=smtp-relay.brevo.com:2525 ;;
            2)
                ask "Servidor:puerto del relay" "" '^[a-z0-9.-]+:[0-9]+$' "Así: smtp.ejemplo.com:2525"
                MAIL_RELAY=$answer
                ;;
            3) MAIL_RELAY=none ;;
        esac
        set_conf MAIL_RELAY "$MAIL_RELAY"
    fi
    if [ "$MAIL_RELAY" != none ] && [ -z "$(relay_conf_key)" ]; then
        interactive "Falta la clave del relay de correo"
        mail_say
        KEEP_CASE=1
        ask "Usuario SMTP del relay (en Brevo: SMTP y API → «Iniciar sesión»)" "${MAIL_RELAY_USER:-}" '^[^ ]+$' "Sin espacios"
        KEEP_CASE=
        MAIL_RELAY_USER=$answer
        set_conf MAIL_RELAY_USER "$MAIL_RELAY_USER"
        ask_secret "Clave SMTP del relay"
        relay_key=$answer
    fi
    # -- The webmail: SnappyMail at https://mail.<domain>, to read and write from any browser.
    if [ "${WEBMAIL:-}" != yes ] && [ "${WEBMAIL:-}" != no ]; then
        interactive "Falta WEBMAIL en $CONF (yes o no)"
        mail_say
        choose "¿Webmail en https://mail.$DOMAIN? (SnappyMail: leer y escribir desde el navegador, con tu usuario del correo)" "Sí" "No"
        if [ "$choice" = 1 ]; then WEBMAIL=yes; else WEBMAIL=no; fi
        set_conf WEBMAIL "$WEBMAIL"
    fi
fi
[ "$MAIL" = yes ] || WEBMAIL=no

# -- 7. Gitea: a copy of the Gitea at home (its repos push here on every commit), at https://gitea.<domain>.
gitea_admin=
if [ "${GITEA:-}" != yes ] && [ "${GITEA:-}" != no ]; then
    interactive "Falta GITEA en $CONF (yes o no)"
    say "7/12 · Gitea (copia de tus repos en https://gitea.$DOMAIN)"
    choose "¿Montar Gitea aquí? (unos 120 MB más tus repos; lo normal es que sea espejo del Gitea de casa)" "Sí" "No"
    if [ "$choice" = 1 ]; then GITEA=yes; else GITEA=no; fi
    set_conf GITEA "$GITEA"
    asked=1
fi
if [ "$GITEA" = yes ] && [ ! -s /var/lib/gitea/db/gitea.db ]; then
    interactive "Falta el administrador de Gitea"
    # -- The same name as in the Gitea at home: the mirrors keep the same paths (Usuario/repo).
    KEEP_CASE=1
    ask "Tu usuario en Gitea (el mismo que en el Gitea de casa; la contraseña la genero yo)" "$ADMIN_USER" \
        '^[A-Za-z0-9._-]{1,40}$' "Solo letras, números, punto, guion y guion bajo"
    KEEP_CASE=
    gitea_admin=$answer
    asked=1
fi

# -- 8. Vaultwarden: your passwords, with the Bitwarden apps and browser extension, at https://vault.<domain>.
if [ "${VAULTWARDEN:-}" != yes ] && [ "${VAULTWARDEN:-}" != no ]; then
    interactive "Falta VAULTWARDEN en $CONF (yes o no)"
    say "8/12 · Vaultwarden (tus contraseñas con las apps de Bitwarden, en https://vault.$DOMAIN)"
    choose "¿Montar Vaultwarden aquí? (unos 40 MB de RAM; tu cuenta la creas luego desde su página)" "Sí" "No"
    if [ "$choice" = 1 ]; then VAULTWARDEN=yes; else VAULTWARDEN=no; fi
    set_conf VAULTWARDEN "$VAULTWARDEN"
    asked=1
fi

# -- 9. FileBrowser: your files from the browser, at https://drive.<domain>, behind Authelia, on a disk of their own.
if [ "${FILEBROWSER:-}" != yes ] && [ "${FILEBROWSER:-}" != no ]; then
    interactive "Falta FILEBROWSER en $CONF (yes o no)"
    say "9/12 · FileBrowser (tus archivos desde el navegador, en https://drive.$DOMAIN, con Authelia)"
    choose "¿Montar FileBrowser aquí? (sus archivos van en un disco propio de ${FILEBROWSER_MB:-1024} MB: nunca llena el VPS)" "Sí" "No"
    if [ "$choice" = 1 ]; then FILEBROWSER=yes; else FILEBROWSER=no; fi
    set_conf FILEBROWSER "$FILEBROWSER"
    asked=1
fi

# -- 10. K-Log: your films and games (the films synced with K-Movies), at https://log.<domain>, behind Authelia.
if [ "${KLOG:-}" != yes ] && [ "${KLOG:-}" != no ]; then
    interactive "Falta KLOG en $CONF (yes o no)"
    say "10/12 · K-Log (tus películas y juegos, sincronizado con K-Movies, en https://log.$DOMAIN)"
    choose "¿Montar K-Log aquí? (unos 60 MB de RAM: docs/KLOG.md)" "Sí" "No"
    if [ "$choice" = 1 ]; then KLOG=yes; else KLOG=no; fi
    set_conf KLOG "$KLOG"
    asked=1
fi

# -- 11. Notices by Telegram too, from a Telegram account of yours (its own number) to you. Its keys and its login are
# -- asked near the end, once the packages are installed (the login code arrives at that moment).
if [ "${TELEGRAM:-}" != yes ] && [ "${TELEGRAM:-}" != no ]; then
    interactive "Falta TELEGRAM en $CONF (yes o no)"
    say "11/12 · Avisos por Telegram (además del correo)"
    choose "¿Avisos también por Telegram? (necesitas una cuenta de Telegram para el VPS y sus claves de my.telegram.org)" "Sí" "No"
    if [ "$choice" = 1 ]; then TELEGRAM=yes; else TELEGRAM=no; fi
    set_conf TELEGRAM "$TELEGRAM"
    asked=1
fi

# -- 12. K-Radar: the friends radar (radar/), and optionally the car's TK-Star GPS in it. The GPS login is never kept
# -- in projectai.conf (the services read that file): only in /etc/k-radar/k-radar.conf.
kradar_conf_has() { [ -r /etc/k-radar/k-radar.conf ] && grep -q "^KRADAR_$1=." /etc/k-radar/k-radar.conf; }
radar_say() { [ -n "$radar_asked" ] || say "12/12 · K-Radar (el radar de amigos, en https://radar.$DOMAIN)"; radar_asked=1; asked=1; }
radar_asked=
tk_user=
tk_pass=
if [ "${RADAR:-}" != yes ] && [ "${RADAR:-}" != no ]; then
    interactive "Falta RADAR en $CONF (yes o no)"
    radar_say
    choose "¿Montar K-Radar aquí? (servidor del radar de amigos y su app de Android: docs/RADAR.md)" "Sí" "No"
    if [ "$choice" = 1 ]; then RADAR=yes; else RADAR=no; fi
    set_conf RADAR "$RADAR"
fi
if [ "$RADAR" = yes ]; then
    if [ "${RADAR_GPS:-}" != yes ] && [ "${RADAR_GPS:-}" != no ]; then
        interactive "Falta RADAR_GPS en $CONF (yes o no)"
        radar_say
        choose "¿Un GPS TK-Star (el del coche) en K-Radar? (lo ves como una persona más y avisa si se mueve sin ti)" "Sí" "No"
        if [ "$choice" = 1 ]; then RADAR_GPS=yes; else RADAR_GPS=no; fi
        set_conf RADAR_GPS "$RADAR_GPS"
    fi
    if [ "$RADAR_GPS" = yes ]; then
        KEEP_CASE=1
        if ! kradar_conf_has TKSTAR_USER; then
            interactive "Falta el usuario del GPS TK-Star"
            radar_say
            ask "Usuario del GPS en la app TKSTAR (el número o IMEI del dispositivo)" "" '^[^ ]+$' "Sin espacios"
            tk_user=$answer
        fi
        if ! kradar_conf_has TKSTAR_PASS; then
            interactive "Falta la contraseña del GPS TK-Star"
            radar_say
            ask_secret "Contraseña del GPS en la app TKSTAR"
            tk_pass=$answer
        fi
        KEEP_CASE=
    fi
fi

[ -z "$asked" ] || say "Ya está todo: instalo sin preguntar nada más"
[ -z "$asked" ] || [ "$TELEGRAM" = no ] || echo "  (salvo el inicio de sesión de Telegram, casi al final: su código llega en ese momento)"

# ── packages ─────────────────────────────────────────────────────────

say "Paquetes"
# -- A line at the end of /etc/apk/repositories (some images leave the last one without a newline: it'd be glued).
add_repo() {
    grep -qxF "$1" /etc/apk/repositories && return 0
    [ -z "$(tail -c1 /etc/apk/repositories)" ] || echo >> /etc/apk/repositories
    echo "$1" >> /etc/apk/repositories
}
main=$(grep -Em1 '^[^#@].*/main/?$' /etc/apk/repositories) || die "No encuentro el repositorio main en /etc/apk/repositories"
if ! grep -Eq '^[^#@].*/community/?$' /etc/apk/repositories; then
    add_repo "${main%/main*}/community"
    ok "Activado el repositorio community"
fi
apk update -q
# -- Everything already installed, up to date too (apk add alone never updates). A new kernel needs a reboot: said at
# -- the end.
apk_log=$(mktemp)
apk upgrade --no-progress > "$apk_log" 2>&1 || { tail -n 20 "$apk_log"; rm -f "$apk_log"; die "apk upgrade ha fallado"; }
upgraded=$(grep -c 'Upgrading' "$apk_log" || true)
rm -f "$apk_log"
if [ "$upgraded" -gt 0 ]; then ok "Actualizados $upgraded paquetes del sistema"; else ok "El sistema ya estaba al día"; fi
apk add -q openssh doas fail2ban iptables wireguard-tools caddy nodejs curl openssl tzdata libqrencode-tools ca-certificates sqlite \
    earlyoom earlyoom-openrc
node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' ||
    die "El hub necesita Node 22 o más (hay $(node --version)): usa una versión de Alpine más nueva"
ok "Instalados (Node $(node --version), $(caddy version | cut -d' ' -f1))"

if [ -n "${TZ:-}" ] && [ -f "/usr/share/zoneinfo/$TZ" ]; then
    ln -sf "/usr/share/zoneinfo/$TZ" /etc/localtime
    echo "$TZ" > /etc/timezone
fi

# -- Swap: a cushion so that a peak of memory slows things down instead of killing a service (SWAP_MB=0: none).
swap_mb=${SWAP_MB:-1024}
if [ "$swap_mb" -gt 0 ] && [ "$(awk 'NR > 1' /proc/swaps | wc -l)" = 0 ]; then
    # -- Some images bring a small /swapfile that isn't even on: it's made again with the size asked.
    if [ ! -f /swapfile ] || [ "$(stat -c %s /swapfile)" != $((swap_mb * 1024 * 1024)) ]; then
        rm -f /swapfile
        dd if=/dev/zero of=/swapfile bs=1M count="$swap_mb" 2>/dev/null || die "No se pudo crear /swapfile"
        chmod 600 /swapfile
        mkswap /swapfile >/dev/null
    fi
    swapon /swapfile || die "No se pudo activar /swapfile"
    ok "Swap de $((swap_mb)) MB en /swapfile"
fi
if [ -f /swapfile ]; then
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    rc-update add swap boot >/dev/null 2>&1 || true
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
# -- doas with your password; only «doas reboot» (exactly that, no arguments) without it. The last rule that matches
# -- wins, so the exception goes after.
printf 'permit persist :wheel\npermit nopass %s cmd reboot args\npermit nopass %s cmd /sbin/reboot args\n' \
    "$ADMIN_USER" "$ADMIN_USER" > /etc/doas.d/projectai.conf
chmod 600 /etc/doas.d/projectai.conf
ok "$ADMIN_USER en wheel: doas con su contraseña (doas reboot, sin ella)"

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

# -- The welcome on every login: the one the image brings (Clouding's, or Alpine's) is emptied; a text of yours stays.
if [ -s /etc/motd ] && grep -qE 'Cloud Server|Welcome to Alpine' /etc/motd; then
    : > /etc/motd
    ok "Sin el mensaje de bienvenida de la imagen al entrar por SSH"
fi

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
printf 'net.ipv4.ip_forward = 1\n# -- The swap only when the memory really runs out.\nvm.swappiness = 10\n' > /etc/sysctl.d/90-projectai.conf
# -- /etc/sysctl.conf is applied after sysctl.d and some images (Clouding's) set vm.swappiness=0 there: with 0, when
# -- memory runs out the kernel rereads programs from disk endlessly instead of swapping, and the VPS hangs.
[ -f /etc/sysctl.conf ] && sed -i 's/^[[:space:]]*vm\.swappiness/# (projectai: in sysctl.d) &/' /etc/sysctl.conf
sysctl -q -p /etc/sysctl.d/90-projectai.conf
rc-update add sysctl boot >/dev/null 2>&1 || true

# -- earlyoom: when memory and swap both run low, it kills the biggest process instead of letting the VPS hang (the
# -- kernel's OOM killer acts too late). projectai-check starts that service again and emails it.
cat > /etc/conf.d/earlyoom <<'EOF'
# ProjectAI (install.sh). Acts when available memory AND free swap are both below 10 %.
set_priority=yes
avoid_cmds="^(init|sshd|sshd-session|crond|syslogd|earlyoom)$"
EOF
rc-update add earlyoom default >/dev/null 2>&1 || true
rc-service -q earlyoom restart >/dev/null 2>&1 || rc-service -q earlyoom start

# -- The clock: busybox ntpd (in the base system) keeps it in time. Authelia refuses to start with the clock a few
# -- seconds off, and without Authelia every service behind it gives 502: it happened after the nightly upgrade's
# -- reboot on 2026-12-12, with ntpd not enabled.
rc-update add ntpd default >/dev/null 2>&1 || true
rc-service -q ntpd start >/dev/null 2>&1 || true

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
# -- Without mail, Gitea or Vaultwarden, their blocks are left out (Caddy would keep asking for certificates nobody uses).
drop=
[ "$MAIL" = yes ] || drop="$drop -e /^#.@mail:begin/,/^#.@mail:end/d"
# -- mail.<domain>: SnappyMail, or only a plain answer (the block is there anyway for the certificate).
if [ "$WEBMAIL" = yes ]; then drop="$drop -e /#.@nowebmail:begin/,/#.@nowebmail:end/d"; else drop="$drop -e /#.@webmail:begin/,/#.@webmail:end/d"; fi
[ "$GITEA" = yes ] || drop="$drop -e /^#.@gitea:begin/,/^#.@gitea:end/d"
[ "$VAULTWARDEN" = yes ] || drop="$drop -e /^#.@vault:begin/,/^#.@vault:end/d"
[ "$FILEBROWSER" = yes ] || drop="$drop -e /^#.@drive:begin/,/^#.@drive:end/d"
[ "$KLOG" = yes ] || drop="$drop -e /^#.@klog:begin/,/^#.@klog:end/d"
[ "${FITNESS_SHARE:-no}" = yes ] || drop="$drop -e /^#.@share:begin/,/^#.@share:end/d"
[ "${RADAR:-no}" = yes ] || drop="$drop -e /^#.@radar:begin/,/^#.@radar:end/d"
# shellcheck disable=SC2086
sed -e '' $drop config/caddy/Caddyfile > /etc/projectai/Caddyfile
chmod 644 /etc/projectai/Caddyfile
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
# -- The game guides, served by the hub at /guias/ (its pages and markers; the progress goes in /var/lib/projectai/guides).
# -- Their maps are big and not in git: scripts/mapas-al-vps.ps1 uploads them from the PC to /var/lib/projectai-maps.
rm -rf /opt/projectai/guides.new
install -d -m 755 /opt/projectai/guides.new
cp -R guides/pages guides/static /opt/projectai/guides.new/
for f in guides/mapdata/*/map.json; do
    [ -f "$f" ] || continue
    install -D -m 644 "$f" "/opt/projectai/guides.new/mapdata/$(basename "$(dirname "$f")")/map.json"
done
chown -R root:root /opt/projectai/guides.new
chmod -R a+rX,go-w /opt/projectai/guides.new
rm -rf /opt/projectai/guides
mv /opt/projectai/guides.new /opt/projectai/guides
install -d -o projectai -g projectai -m 755 /var/lib/projectai-maps
maps=$(ls /var/lib/projectai-maps/*/pack.sqlite 2>/dev/null | wc -l)
if [ "$maps" -gt 0 ]; then ok "Guías en https://$DOMAIN/guias/ ($maps mapas)"; else warn "Guías sin mapas todavía: súbelos desde el PC con scripts\\mapas-al-vps.ps1 (docs/GUIAS.md)"; fi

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

# ── mail (maddy) ─────────────────────────────────────────────────────

# -- maddy's tool, as maddy. It loads the whole config and fails without the certificate (Caddy may not have it yet):
# -- it runs on a copy without TLS, which is only read to find the databases.
maddy_run() {
    mtmp=$(mktemp)
    sed -e 's#^tls file .*#tls off#' -e 's#tls://0\.0\.0\.0:993#tcp://127.0.0.1:993#' /etc/maddy/maddy.conf > "$mtmp"
    chown maddy "$mtmp"
    su -s /bin/sh -c "cd /var/lib/maddy && maddy --config $mtmp $*" maddy && mrc=0 || mrc=$?
    rm -f "$mtmp"
    return $mrc
}

if [ "$MAIL" = yes ]; then
    say "Correo (maddy)"
    apk add -q maddy maddy-openrc
    install -d -o maddy -g maddy -m 750 /var/lib/maddy
    sed "s/@DOMAIN@/$DOMAIN/g" config/maddy/maddy.conf > /etc/maddy/maddy.conf
    chmod 644 /etc/maddy/maddy.conf
    [ -f /etc/maddy/aliases ] || touch /etc/maddy/aliases
    # -- Sorting into folders (koba@ → Koba, forwarded from Gmail → Gmail...): the rules are yours, so the file is only
    # -- created empty, never overwritten. The folders it names are created further down.
    install -m 755 config/maddy/projectai-mailfolders /usr/local/sbin/projectai-mailfolders
    if [ ! -f /etc/maddy/carpetas ]; then
        cat > /etc/maddy/carpetas <<'EOF'
# Carpeta de cada correo que llega (projectai-mailfolders, CORREO.md). "dirección: Carpeta"; lo demás va a INBOX.
# Tras cambiarlo no hace falta reiniciar nada; una carpeta nueva hay que crearla antes (o volver a ejecutar install.sh):
#   doas -u maddy maddy imap-mboxes create buzón@dominio Carpeta
#
# Reenvíos desde otras cuentas (ganan aunque lleguen a otra dirección tuya):
#   tu.cuenta@gmail.com: Gmail
# Direcciones propias:
#   contacto@dominio: Contacto
EOF
        chown root:maddy /etc/maddy/carpetas
        chmod 644 /etc/maddy/carpetas
    fi

    # -- The relay: its key is the one just typed, or the one already in relay.conf.
    [ -n "$relay_key" ] || relay_key=$(relay_conf_key || true)
    tmp=$(mktemp)
    if [ "$MAIL_RELAY" != none ] && [ -n "$relay_key" ]; then
        cat > "$tmp" <<EOF
# Written by install.sh from MAIL_RELAY and MAIL_RELAY_USER (projectai.conf). It has the relay's key: not in git.
target.smtp relay_out {
    hostname mail.$DOMAIN
    starttls yes
    auth plain $MAIL_RELAY_USER $relay_key
    targets tcp://$MAIL_RELAY
}
EOF
        sending="por $MAIL_RELAY"
    else
        cat > "$tmp" <<EOF
# Written by install.sh: no relay (MAIL_RELAY=none), so mail to other domains is refused.
msgpipeline relay_out {
    default_destination {
        reject 554 5.7.1 "Sending outside $DOMAIN is not enabled on this server"
    }
}
EOF
        sending="desactivado (solo recibe)"
    fi
    install -o root -g maddy -m 640 "$tmp" /etc/maddy/relay.conf
    rm -f "$tmp"
    relay_key=
    ok "Configuración: recibe en el 25, IMAPS en el 993, envío en el 587 $sending"

    # -- Your mailbox.
    if [ -n "$mail_addr" ]; then
        printf '%s\n' "$mail_pass" | maddy_run creds create "$mail_addr" >/dev/null 2>&1 ||
            die "No se pudo crear el usuario de correo $mail_addr"
        maddy_run imap-acct create "$mail_addr" >/dev/null 2>&1 || die "No se pudo crear el buzón de $mail_addr"
        maddy_run imap-acct appendlimit -v 33554432 "$mail_addr" >/dev/null 2>&1 ||
            warn "No se pudo poner el límite de subida de $mail_addr (eM Client no podrá mover ni borrar)"
        mail_pass=
        ok "Buzón $mail_addr creado"
        # -- Its public addresses: one line each in /etc/maddy/aliases (the ones already there are kept). It can also
        # -- send as them (authorize_sender in maddy.conf goes through the aliases).
        for alias in $mail_aliases; do
            grep -q "^$alias@$DOMAIN:" /etc/maddy/aliases || echo "$alias@$DOMAIN: $mail_addr" >> /etc/maddy/aliases
            ok "$alias@$DOMAIN llega a $mail_addr"
        done
    fi

    # -- Every mailbox with an upload limit (32 MB). Without one maddy announces a bare APPENDLIMIT and eM Client reads
    # -- it as 0: it can't move, delete or save to Sent («No está permitido subir a esta carpeta»). Also fixes old ones.
    for acct in $(maddy_run imap-acct list 2>/dev/null); do
        case $(maddy_run imap-acct appendlimit "$acct" 2>/dev/null) in
            'No limit'*) maddy_run imap-acct appendlimit -v 33554432 "$acct" >/dev/null 2>&1 &&
                ok "Límite de subida de 32 MB en $acct (para eM Client)" ;;
        esac
    done

    # -- The folders /etc/maddy/carpetas sorts into, in every mailbox (a missing one would leave the mail in INBOX).
    folders=$(sed -e 's/#.*//' -e '/:/!d' -e 's/.*:[[:space:]]*//' -e 's/[[:space:]]*$//' /etc/maddy/carpetas | sort -u)
    for acct in $(maddy_run imap-acct list 2>/dev/null); do
        have=$(maddy_run imap-mboxes list "$acct" 2>/dev/null | cut -f1)
        for folder in $folders; do
            printf '%s\n' "$have" | grep -qx "$folder" && continue
            maddy_run imap-mboxes create "$acct" "$folder" >/dev/null 2>&1 && ok "Carpeta $folder en $acct"
        done
    done

    # -- The certificate: Caddy gets mail.<domain> (it needs the DNS record), maddy-certs copies it every day.
    install -m 755 config/maddy/maddy-certs /etc/periodic/daily/maddy-certs
    rc-update add crond default >/dev/null 2>&1 || true
    rc-service crond start >/dev/null 2>&1 || true
    rc-update add maddy default >/dev/null 2>&1 || true
    cert=
    for _ in $(seq 30); do
        if /etc/periodic/daily/maddy-certs; then cert=1; break; fi
        sleep 2
    done
    if [ -n "$cert" ]; then
        rc-service maddy restart >/dev/null 2>&1 || rc-service maddy start >/dev/null || die "No arranca maddy (grep maddy /var/log/messages)"
        ok "maddy en marcha con el certificado de mail.$DOMAIN"
    else
        warn "Caddy aún no tiene el certificado de mail.$DOMAIN (¿existe ya el registro A de mail?)."
        warn "maddy arrancará solo cuando lo tenga (maddy-certs, cada día; o ahora: doas /etc/periodic/daily/maddy-certs)"
    fi

    # -- The rules that find codes and links in a mail (shared by the Telegram notices and the API below).
    install -d -m 755 /usr/local/lib/projectai
    install -m 644 config/notify/projectai_mailtext.py /usr/local/lib/projectai/projectai_mailtext.py
    # -- The K-Mail app's notices through Firebase (shared by projectai-mailwatch and the API's test notice). Its key,
    # -- /etc/projectai/fcm.json, is put there by hand (CORREO.md, «App K-Mail»): readable by maddy too.
    apk add -q py3-cryptography
    install -m 644 config/notify/projectai_push.py /usr/local/lib/projectai/projectai_push.py
    if [ -f /etc/projectai/fcm.json ]; then chown root:maddy /etc/projectai/fcm.json; chmod 640 /etc/projectai/fcm.json; fi

    # -- The mailbox for the «KobaNet» extension (Correo) and the K-Mail app: https://mail.<domain>/api/. Who can use
    # -- it (each phone and browser, its own token) is managed in the KobaNet page → Accesos. mailapi.conf only says
    # -- which mailbox: the first time, yours (or the first one). Its old TOKEN line (before Accesos) is dropped.
    if [ ! -f /etc/maddy/mailapi.conf ]; then
        api_acct=${mail_addr:-$(maddy_run imap-acct list 2>/dev/null | head -n 1)}
        tmp=$(mktemp)
        cat > "$tmp" <<EOF
# Written by install.sh: which mailbox projectai-mailapi shows (CORREO.md). Not in git.
ACCOUNT=$api_acct
EOF
        install -o root -g maddy -m 640 "$tmp" /etc/maddy/mailapi.conf
        rm -f "$tmp"
    fi
    sed -i '/^TOKEN=/d; /^# A new token:/d' /etc/maddy/mailapi.conf
    install -m 755 config/maddy/projectai-mailapi /usr/local/sbin/projectai-mailapi
    install -m 755 config/maddy/kobanet-token /usr/local/bin/kobanet-token
    rm -f /usr/local/bin/correo-token  # its old name
    install -m 755 openrc/projectai-mailapi /etc/init.d/projectai-mailapi
    # -- https://mail.<domain>/app: K-Mail's download page (the APK itself: app/compilar.ps1 -Publicar from the PC)
    install -d -m 755 /var/www/k-mail
    install -m 644 config/k-mail/index.html config/k-mail/icon.svg config/k-mail/icon-192.png /var/www/k-mail/
    # -- https://<domain>/extension: the Chrome extension to download (a page and a .zip of extension/KobaNet)
    install -d -m 755 /var/www/kobanet-extension
    install -m 644 config/extension/index.html /var/www/kobanet-extension/
    install -m 644 extension/KobaNet/icons/icon128.png /var/www/kobanet-extension/icon.png
    python3 - extension/KobaNet /var/www/kobanet-extension <<'PY' || warn "No se pudo hacer el .zip de la extensión"
import json, os, sys, zipfile, datetime
src, out = sys.argv[1], sys.argv[2]
tmp = os.path.join(out, "KobaNet.zip.new")
with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            p = os.path.join(root, f)
            z.write(p, os.path.join("KobaNet", os.path.relpath(p, src)))
os.chmod(tmp, 0o644)
os.replace(tmp, os.path.join(out, "KobaNet.zip"))
version = json.load(open(os.path.join(src, "manifest.json"), encoding="utf-8"))["version"]
info = {"version": version, "size": os.path.getsize(os.path.join(out, "KobaNet.zip")),
        "date": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")}
with open(os.path.join(out, "version.json"), "w") as f:
    json.dump(info, f)
os.chmod(os.path.join(out, "version.json"), 0o644)
PY
    # -- https://<domain>/android: the Android app's download page (the APK itself: android/compilar.ps1 -Publicar)
    install -d -m 755 /var/www/kobanet-android
    install -m 644 config/android/index.html hub/public/icons/icon.svg /var/www/kobanet-android/
    rc-update add projectai-mailapi default >/dev/null 2>&1 || true
    if rc-service projectai-mailapi restart >/dev/null 2>&1 || rc-service projectai-mailapi start >/dev/null 2>&1; then
        ok "API del correo para la extensión y K-Mail (accesos: página de KobaNet → modo edición → Accesos)"
    else
        warn "No arranca projectai-mailapi (mira /var/log/projectai/mailapi.log)"
    fi
fi

# ── webmail (SnappyMail) ─────────────────────────────────────────────

if [ "$WEBMAIL" = yes ]; then
    say "Webmail (SnappyMail)"
    apk add -q "$PHP-fpm" "$PHP-ctype" "$PHP-curl" "$PHP-dom" "$PHP-iconv" "$PHP-mbstring" "$PHP-openssl" \
        "$PHP-pdo_sqlite" "$PHP-sodium" "$PHP-xml" "$PHP-zip" "$PHP-intl" "$PHP-fileinfo" "$PHP-simplexml" \
        "$PHP-xmlwriter" "$PHP-opcache" "$PHP-session" "$PHP-gd"
    system_user snappymail /var/lib/snappymail

    # -- SnappyMail itself, from its GitHub releases (Alpine has no package): the newest of its series.
    web=/usr/share/webapps/snappymail
    installed=$(ls "$web/snappymail/v" 2>/dev/null | sort -V | tail -n1 || true)
    latest=$(curl -fsSL "https://api.github.com/repos/the-djmaze/snappymail/releases?per_page=30" |
        grep -o "\"tag_name\": *\"v${SNAPPYMAIL_SERIES}\.[0-9.]*\"" | grep -o "${SNAPPYMAIL_SERIES}\.[0-9.]*" | sort -V | tail -n1 || true)
    if [ -z "$latest" ]; then
        [ -n "$installed" ] || die "No puedo saber qué versión de SnappyMail descargar (GitHub)"
        warn "No se pudo consultar GitHub: sigo con SnappyMail $installed"
    elif [ "$installed" != "$latest" ]; then
        work=$(mktemp -d)
        curl -fsSL -o "$work/s.tgz" "https://github.com/the-djmaze/snappymail/releases/download/v$latest/snappymail-$latest.tar.gz" ||
            die "No se pudo descargar SnappyMail $latest"
        install -d -m 755 "$work/web"
        tar -xzf "$work/s.tgz" -C "$work/web" || die "El paquete de SnappyMail $latest está dañado"
        [ -f "$work/web/index.php" ] && [ -d "$work/web/snappymail/v/$latest" ] || die "SnappyMail $latest no trae lo esperado"
        rm -rf "$web.new"
        mv "$work/web" "$web.new"
        rm -rf "$work"
        install -d -m 755 /usr/share/webapps
        rm -rf "$web.old"
        [ ! -d "$web" ] || mv "$web" "$web.old"
        mv "$web.new" "$web"
        rm -rf "$web.old"
        ok "SnappyMail $latest${installed:+ (antes $installed)}"
    else
        ok "SnappyMail $installed (al día)"
    fi
    # -- The code, only readable (by Caddy and PHP); the data, only SnappyMail's, outside the web folder.
    install -m 644 config/snappymail/include.php "$web/include.php"
    chown -R root:root "$web"
    chmod -R a+rX,go-w "$web"
    sm_data=/var/lib/snappymail/_data_/_default_
    for d in /var/lib/snappymail /var/lib/snappymail/_data_ "$sm_data" "$sm_data/configs" "$sm_data/domains"; do
        install -d -o snappymail -g snappymail -m 750 "$d"
    done
    # -- Its settings (what isn't in application.ini keeps SnappyMail's default) and the only domain it knows: this one.
    # -- With «domains/disabled» there, SnappyMail doesn't copy its examples (gmail, hotmail, a catch-all «default»…).
    [ -f "$sm_data/domains/disabled" ] || install -o snappymail -g snappymail -m 640 /dev/null "$sm_data/domains/disabled"
    sed "s/@DOMAIN@/$DOMAIN/g" config/snappymail/application.ini > "$sm_data/configs/application.ini"
    sed "s/@DOMAIN@/$DOMAIN/g" config/snappymail/domain.json > "$sm_data/domains/$DOMAIN.json"
    find "$sm_data/domains" -maxdepth 1 -type f -name '*.json' ! -name "$DOMAIN.json" -delete
    chown snappymail:snappymail "$sm_data/configs/application.ini" "$sm_data/domains/$DOMAIN.json"
    chmod 640 "$sm_data/configs/application.ini" "$sm_data/domains/$DOMAIN.json"
    # -- Our plugin (looks, for every theme), enabled in application.ini.
    install -d -o snappymail -g snappymail -m 750 "$sm_data/plugins" "$sm_data/plugins/kobanet"
    install -o snappymail -g snappymail -m 640 config/snappymail/plugins/kobanet/index.php config/snappymail/plugins/kobanet/style.css \
        config/snappymail/plugins/kobanet/kobanet.js "$sm_data/plugins/kobanet/"

    # -- PHP: only SnappyMail's pool (the package's «www» would listen on 127.0.0.1:9000 for nothing).
    printf '; KobaNet: not used (SnappyMail has its own pool, snappymail.conf).\n' > "/etc/$PHP/php-fpm.d/www.conf"
    install -m 644 config/snappymail/php-fpm.conf "/etc/$PHP/php-fpm.d/snappymail.conf"
    install -d -m 755 "/var/log/$PHP"
    [ -f "/var/log/$PHP/snappymail.log" ] || install -o snappymail -g snappymail -m 640 /dev/null "/var/log/$PHP/snappymail.log"
    "php-fpm${PHP#php}" -t >/dev/null 2>&1 || die "PHP-FPM no acepta su configuración (php-fpm${PHP#php} -t)"
    rc-update add "php-fpm${PHP#php}" default >/dev/null 2>&1 || true
    rc-service "php-fpm${PHP#php}" restart >/dev/null 2>&1 || rc-service "php-fpm${PHP#php}" start >/dev/null ||
        die "No arranca php-fpm${PHP#php} (mira /var/log/$PHP/)"

    # -- fail2ban: who keeps failing the webmail's login.
    install -m 644 config/fail2ban/snappymail.conf /etc/fail2ban/filter.d/projectai-snappymail.conf
    install -m 644 config/fail2ban/snappymail.local /etc/fail2ban/jail.d/projectai-snappymail.local
    rc-service fail2ban restart >/dev/null 2>&1 || warn "fail2ban no se reinicia (fail2ban-client -t)"
    ok "Webmail en https://mail.$DOMAIN (entras con tu usuario y contraseña del correo)"
elif [ -f /etc/fail2ban/jail.d/projectai-snappymail.local ]; then
    rm -f /etc/fail2ban/jail.d/projectai-snappymail.local
    rc-service fail2ban restart >/dev/null 2>&1 || true
    rc-service -q "php-fpm${PHP#php}" stop 2>/dev/null || true
    rc-update del "php-fpm${PHP#php}" default >/dev/null 2>&1 || true
fi

# ── Gitea ────────────────────────────────────────────────────────────

gitea_pass=
if [ "$GITEA" = yes ]; then
    say "Gitea"
    # -- From edge, like Vaultwarden: the stable branch is far behind (1.24 against 28.x) and the Gitea at home is new.
    # -- Once a database has been migrated by a newer Gitea, an older one can't open it: never back to stable.
    add_repo "@edge-community $(echo "$main" | sed -E 's#/[^/]+/main/?$##')/edge/community"
    apk update -q
    apk add -q gitea@edge-community gitea-openrc
    # -- Alpine's gitea user has www-data as its group (shared with Caddy): its files are only for the user.
    for d in /var/lib/gitea /var/lib/gitea/git /var/lib/gitea/data /var/lib/gitea/db /var/lib/gitea/custom /var/log/gitea; do
        install -d -o gitea -g www-data -m 750 "$d"
    done
    install -d -o gitea -g www-data -m 755 /etc/gitea

    # -- The secrets: the ones already in app.ini (changing them would log everyone out and break the tokens), or new.
    ini_get() { [ -r /etc/gitea/app.ini ] && awk -F' *= *' -v k="$1" '$1 == k { print $2; exit }' /etc/gitea/app.ini; }
    sedargs="-e s#@DOMAIN@#$DOMAIN#g"
    for key in SECRET_KEY INTERNAL_TOKEN JWT_SECRET LFS_JWT_SECRET; do
        value=$(ini_get "$key" || true)
        case $value in '' | @*) value=$(gitea generate secret "$key") || die "gitea generate secret $key falló" ;; esac
        sedargs="$sedargs -e s#@${key}@#$value#"
    done
    tmp=$(mktemp)
    # shellcheck disable=SC2086
    sed $sedargs config/gitea/app.ini > "$tmp"
    install -o gitea -g www-data -m 600 "$tmp" /etc/gitea/app.ini
    rm -f "$tmp"
    sedargs=
    value=

    rc-update add gitea default >/dev/null 2>&1 || true
    rc-service gitea restart >/dev/null 2>&1 || rc-service gitea start >/dev/null || die "No arranca Gitea (mira /var/log/gitea/)"
    up=
    for _ in $(seq 30); do
        if netstat -tln 2>/dev/null | grep -Eq '[:.]3000 '; then up=1; break; fi
        sleep 2
    done
    [ -n "$up" ] || die "Gitea no escucha en el puerto 3000 (mira /var/log/gitea/)"
    ok "Gitea en marcha: https://gitea.$DOMAIN"

    # -- Your admin, with a random password that Gitea makes you change the first time you log in.
    if [ -n "$gitea_admin" ]; then
        out=$(su -s /bin/sh -c "cd /var/lib/gitea && gitea admin user create --config /etc/gitea/app.ini --admin \
            --username '$gitea_admin' --email '$ADMIN_USER@$DOMAIN' --random-password --must-change-password" gitea 2>&1) ||
            die "No se pudo crear el administrador de Gitea: $out"
        gitea_pass=$(printf '%s\n' "$out" | sed -n "s/.*generated random password is '\(.*\)'.*/\1/p")
        ok "Administrador $gitea_admin creado"
    fi
fi

# ── Vaultwarden ──────────────────────────────────────────────────────

if [ "$VAULTWARDEN" = yes ]; then
    say "Vaultwarden"
    # -- The stable branch can be behind what the Bitwarden apps need (since their 2026.8, Vaultwarden 1.37.2 or newer):
    # -- it comes from edge, as a tagged repository that is only used for these three packages (the rest stays stable).
    add_repo "@edge-community $(echo "$main" | sed -E 's#/[^/]+/main/?$##')/edge/community"
    apk update -q
    apk add -q vaultwarden@edge-community vaultwarden-web-vault@edge-community vaultwarden-openrc@edge-community
    ok "$(vaultwarden --version 2>/dev/null | head -n1) (de edge)"
    # -- Its web, compressed once at the highest level (Caddy serves those files: much faster than on every visit).
    apk add -q zstd
    install -m 755 config/vaultwarden/precompress /etc/periodic/daily/vaultwarden-precompress
    /etc/periodic/daily/vaultwarden-precompress || warn "No se pudo comprimir la web de Vaultwarden (sigue funcionando, más lenta)"

    # -- Its mail goes out through maddy with vault@<domain>, an account that only sends (no mailbox). Its password is
    # -- the one already in /etc/conf.d/vaultwarden, or a new random one.
    vw_conf=/etc/conf.d/vaultwarden
    smtp_pass=
    vw_drop=
    if [ "$MAIL" = yes ]; then
        smtp_pass=$(sed -n 's/^export SMTP_PASSWORD=//p' "$vw_conf" 2>/dev/null || true)
        if [ -z "$smtp_pass" ]; then
            smtp_pass=$(openssl rand -hex 24)
            if maddy_run creds list 2>/dev/null | grep -qx "vault@$DOMAIN"; then
                printf '%s\n' "$smtp_pass" | maddy_run creds password "vault@$DOMAIN" >/dev/null 2>&1 ||
                    die "No se pudo cambiar la contraseña de vault@$DOMAIN en maddy"
            else
                printf '%s\n' "$smtp_pass" | maddy_run creds create "vault@$DOMAIN" >/dev/null 2>&1 ||
                    die "No se pudo crear vault@$DOMAIN en maddy"
            fi
            ok "Cuenta de envío vault@$DOMAIN en maddy"
        fi
    else
        vw_drop="-e /^#.@smtp:begin/,/^#.@smtp:end/d"
    fi
    tmp=$(mktemp)
    # shellcheck disable=SC2086
    sed -e "s#@DOMAIN@#$DOMAIN#g" -e "s#@SMTP_PASSWORD@#$smtp_pass#" $vw_drop config/vaultwarden/vaultwarden.conf > "$tmp"
    install -m 600 "$tmp" "$vw_conf"
    rm -f "$tmp"
    smtp_pass=
    install -d -o vaultwarden -g vaultwarden -m 750 /var/lib/vaultwarden /var/log/vaultwarden
    [ -f /var/log/vaultwarden/vaultwarden.log ] || install -o vaultwarden -g vaultwarden -m 640 /dev/null /var/log/vaultwarden/vaultwarden.log

    # -- fail2ban: who keeps failing the login.
    install -m 644 config/fail2ban/vaultwarden.conf /etc/fail2ban/filter.d/projectai-vaultwarden.conf
    install -m 644 config/fail2ban/vaultwarden.local /etc/fail2ban/jail.d/projectai-vaultwarden.local
    rc-service fail2ban restart >/dev/null 2>&1 || warn "fail2ban no se reinicia (fail2ban-client -t)"

    rc-update add vaultwarden default >/dev/null 2>&1 || true
    rc-service vaultwarden restart >/dev/null 2>&1 || rc-service vaultwarden start >/dev/null ||
        die "No arranca Vaultwarden (mira /var/log/vaultwarden/)"
    up=
    for _ in $(seq 30); do
        if netstat -tln 2>/dev/null | grep -Eq '[:.]8222 '; then up=1; break; fi
        sleep 2
    done
    [ -n "$up" ] || die "Vaultwarden no escucha en el puerto 8222 (mira /var/log/vaultwarden/)"
    ok "Vaultwarden en marcha: https://vault.$DOMAIN"
elif [ -f /etc/fail2ban/jail.d/projectai-vaultwarden.local ]; then
    rm -f /etc/fail2ban/jail.d/projectai-vaultwarden.local
    rc-service fail2ban restart >/dev/null 2>&1 || true
fi

# ── FileBrowser ──────────────────────────────────────────────────────

if [ "$FILEBROWSER" = yes ]; then
    say "FileBrowser"
    apk add -q e2fsprogs
    system_user filebrowser /var/lib/filebrowser

    # -- The program: one static binary from its GitHub releases (Alpine has no package), checked against its sums.
    # -- The project is archived since 2026-09: this keeps the last release (docs/FILEBROWSER.md).
    installed=$(/usr/local/bin/filebrowser version 2>/dev/null | grep -o 'v[0-9][0-9.]*' | head -n1 || true)
    latest=$(curl -fsSL https://api.github.com/repos/filebrowser/filebrowser/releases/latest |
        grep -o '"tag_name": *"v[0-9.]*"' | grep -o 'v[0-9.]*' || true)
    if [ -z "$latest" ]; then
        [ -n "$installed" ] || die "No puedo saber qué versión de FileBrowser descargar (GitHub)"
        warn "No se pudo consultar GitHub: sigo con FileBrowser $installed"
    elif [ "$installed" != "$latest" ]; then
        case $(uname -m) in x86_64) fb_arch=amd64 ;; aarch64) fb_arch=arm64 ;; armv7*) fb_arch=armv7 ;; *) die "Arquitectura no soportada: $(uname -m)" ;; esac
        work=$(mktemp -d)
        base="https://github.com/filebrowser/filebrowser/releases/download/$latest"
        asset="linux-$fb_arch-filebrowser.tar.gz"
        curl -fsSL -o "$work/fb.tgz" "$base/$asset" || die "No se pudo descargar FileBrowser $latest"
        curl -fsSL -o "$work/sums" "$base/filebrowser_${latest#v}_checksums.txt" || die "No se pudo descargar la suma de FileBrowser"
        [ "$(awk -v a="$asset" '$2 == a { print $1 }' "$work/sums")" = "$(sha256sum "$work/fb.tgz" | awk '{ print $1 }')" ] ||
            die "La suma SHA-256 de FileBrowser no coincide: no lo instalo"
        tar -xzf "$work/fb.tgz" -C "$work" filebrowser
        rc-service -q filebrowser stop 2>/dev/null || true
        install -m 755 "$work/filebrowser" /usr/local/bin/filebrowser
        rm -rf "$work"
        ok "FileBrowser $latest${installed:+ (antes $installed)} (suma SHA-256 comprobada)"
    else
        ok "FileBrowser $installed (al día)"
    fi
    warn "FileBrowser está archivado desde 2026-09: sin más arreglos de seguridad (Authelia delante lo protege; ver docs/FILEBROWSER.md)"

    # -- Its files, on a disk of their own (an ext4 image): when it's full, FileBrowser says so and the VPS doesn't
    # -- notice. Made once; to change its size later, see docs/FILEBROWSER.md.
    img=/var/lib/archivos.img
    mnt=/srv/archivos
    fb_mb=${FILEBROWSER_MB:-1024}
    if [ ! -f "$img" ]; then
        free_mb=$(df -Pm /var/lib | awk 'NR == 2 { print $4 }')
        [ "$free_mb" -gt $((fb_mb + 1024)) ] || die "No hay sitio para un disco de $fb_mb MB (quedan $free_mb MB; FILEBROWSER_MB)"
        dd if=/dev/zero of="$img" bs=1M count="$fb_mb" 2>/dev/null || die "No se pudo crear $img"
        chmod 600 "$img"
        mkfs.ext4 -q -F -m 0 -L archivos "$img" || die "No se pudo formatear $img"
        ok "Disco de $fb_mb MB para los archivos ($img)"
    fi
    install -d -m 755 "$mnt"
    # -- discard: what is deleted in it goes back to the VPS disk at once (the image only takes what it holds).
    if ! grep -q "^$img " /etc/fstab; then
        [ -z "$(tail -c1 /etc/fstab)" ] || echo >> /etc/fstab
        echo "$img $mnt ext4 loop,nodev,nosuid,noexec,noatime,discard 0 0" >> /etc/fstab
    elif ! grep -q "^$img .*discard" /etc/fstab; then
        sed -i "s#^\($img $mnt ext4 [^ ]*\)#\1,discard#" /etc/fstab
        ! mountpoint -q "$mnt" || mount -o remount,discard "$mnt" || true
    fi
    mountpoint -q "$mnt" || mount "$mnt" || die "No se pudo montar $mnt"
    rmdir "$mnt/lost+found" 2>/dev/null || true
    [ "$(stat -c %U "$mnt")" = filebrowser ] || chown -R filebrowser:filebrowser "$mnt"
    chmod 750 "$mnt"

    # -- Its settings. Its database can't be opened while it runs: stopped first.
    rc-service -q filebrowser stop 2>/dev/null || true
    install -d -o filebrowser -g filebrowser -m 750 /var/lib/filebrowser
    fb() { su -s /bin/sh -c "cd /var/lib/filebrowser && /usr/local/bin/filebrowser --database /var/lib/filebrowser/filebrowser.db $*" filebrowser; }
    [ -f /var/lib/filebrowser/filebrowser.db ] || fb config init >/dev/null 2>&1 || die "FileBrowser: config init falló"
    # -- Who you are comes from Authelia (Remote-User, which Caddy only passes after its login): no login of its own.
    fb config set --address 127.0.0.1 --port 8086 --root "$mnt" --auth.method=proxy --auth.header=Remote-User \
        --auth.logoutPage "https://auth.$DOMAIN/logout" --branding.name Archivos --branding.disableExternal \
        --disableExec >/dev/null 2>&1 || die "FileBrowser: config set falló"
    # -- Your user (the first one of Authelia), as administrator. Its password is random: it's never asked.
    owner=$(awk '/^users:/ { u = 1; next } u && /^  [^ ]/ { sub(/^  /, ""); sub(/:.*$/, ""); gsub(/["'"'"']/, ""); print; exit }' /var/lib/authelia/users.yml)
    [ -n "$owner" ] || die "No encuentro tu usuario en /var/lib/authelia/users.yml"
    if ! fb users ls 2>/dev/null | awk 'NR > 1 { print $2 }' | grep -qx "$owner"; then
        fb users add "$owner" "$(openssl rand -hex 24)" --perm.admin >/dev/null 2>&1 || die "FileBrowser: no se pudo crear $owner"
        ok "Tu usuario $owner (administrador)"
    fi

    install -m 755 openrc/filebrowser /etc/init.d/filebrowser
    rc-update add filebrowser default >/dev/null 2>&1 || true
    rc-service filebrowser start >/dev/null || die "No arranca FileBrowser (mira /var/log/filebrowser.log)"
    up=
    for _ in $(seq 15); do
        if netstat -tln 2>/dev/null | grep -Eq '[:.]8086 '; then up=1; break; fi
        sleep 2
    done
    [ -n "$up" ] || die "FileBrowser no escucha en el puerto 8086 (mira /var/log/filebrowser.log)"
    ok "FileBrowser en marcha: https://drive.$DOMAIN ($(df -Ph "$mnt" | awk 'NR == 2 { print $4 }') libres)"
elif rc-update show default 2>/dev/null | grep -qw filebrowser; then
    # -- Off: the service stops; its disk and files stay where they are.
    rc-service -q filebrowser stop 2>/dev/null || true
    rc-update del filebrowser default >/dev/null 2>&1 || true
fi

# ── K-Log ────────────────────────────────────────────────────────────

if [ "$KLOG" = yes ]; then
    say "K-Log"
    system_user klog /var/lib/klog
    # -- The program is in log/ of this repo, like the hub.
    rm -rf /opt/klog.new
    install -d -m 755 /opt/klog.new
    cp -R log/src log/public log/package.json /opt/klog.new/
    chown -R root:root /opt/klog.new
    chmod -R a+rX,go-w /opt/klog.new
    rm -rf /opt/klog
    mv /opt/klog.new /opt/klog
    ok "K-Log en /opt/klog"
    install -d -o klog -g klog -m 700 /var/lib/klog
    sed "s#^command=.*#command=$(command -v node)#" openrc/klog > /etc/init.d/klog
    chmod 755 /etc/init.d/klog
    rc-update add klog default >/dev/null 2>&1 || true
    rc-service klog restart >/dev/null || die "No arranca K-Log (mira /var/log/klog.log)"
    up=
    for _ in $(seq 15); do
        if netstat -tln 2>/dev/null | grep -Eq '[:.]4030 '; then up=1; break; fi
        sleep 1
    done
    [ -n "$up" ] || die "K-Log no escucha en el puerto 4030 (mira /var/log/klog.log)"
    ok "K-Log en marcha: https://log.$DOMAIN (datos en /var/lib/klog)"
elif rc-update show default 2>/dev/null | grep -qw klog; then
    # -- Off: the service stops; its data stays in /var/lib/klog.
    rc-service -q klog stop 2>/dev/null || true
    rc-update del klog default >/dev/null 2>&1 || true
fi

# ── Buzón ────────────────────────────────────────────────────────────

if [ "${BUZON:-no}" = yes ]; then
    say "Buzón"
    system_user buzon /var/lib/buzon
    rm -rf /opt/buzon.new
    install -d -m 755 /opt/buzon.new
    cp buzon/server.mjs buzon/buzon.mjs buzon/guia.md buzon/index.html /opt/buzon.new/
    chown -R root:root /opt/buzon.new
    chmod -R a+rX,go-w /opt/buzon.new
    rm -rf /opt/buzon
    mv /opt/buzon.new /opt/buzon
    install -d -o buzon -g buzon -m 700 /var/lib/buzon
    sed -e "s#^command=.*#command=$(command -v node)#" -e "s#__DOMAIN__#$DOMAIN#" openrc/buzon > /etc/init.d/buzon
    chmod 755 /etc/init.d/buzon
    # -- Its notices to the phone go through projectai-telegram, with nothing else as root (docs/BUZON.md).
    if [ "${TELEGRAM:-no}" = yes ]; then
        printf 'permit nopass buzon as root cmd /usr/local/sbin/projectai-telegram args\n' > /etc/doas.d/buzon.conf
        chmod 600 /etc/doas.d/buzon.conf
    else
        rm -f /etc/doas.d/buzon.conf
    fi
    rc-update add buzon default >/dev/null 2>&1 || true
    rc-service buzon restart >/dev/null || die "No arranca el Buzón (mira /var/log/buzon.log)"
    ok "Buzón en el puerto 4050; su tarjeta se añade en KobaNet (docs/BUZON.md)"
elif rc-update show default 2>/dev/null | grep -qw buzon; then
    # -- Off: the service stops; its data stays in /var/lib/buzon.
    rc-service -q buzon stop 2>/dev/null || true
    rc-update del buzon default >/dev/null 2>&1 || true
fi

# ── Fitness share ────────────────────────────────────────────────────

if [ "${FITNESS_SHARE:-no}" = yes ]; then
    say "Fitness share"
    system_user fitshare /var/lib/fitness-share
    rm -rf /opt/fitness-share
    install -d -m 755 /opt/fitness-share
    install -m 644 share/server.mjs /opt/fitness-share/
    install -d -o fitshare -g fitshare -m 700 /var/lib/fitness-share
    sed "s#^command=.*#command=$(command -v node)#" openrc/fitness-share > /etc/init.d/fitness-share
    chmod 755 /etc/init.d/fitness-share
    rc-update add fitness-share default >/dev/null 2>&1 || true
    rc-service fitness-share restart >/dev/null || die "No arranca Fitness share (mira /var/log/fitness-share.log)"
    ok "Fitness share en https://fitness.share.$DOMAIN (DNS: CNAME fitness.share → $DOMAIN). Familias: docs/SHARE.md"
elif rc-update show default 2>/dev/null | grep -qw fitness-share; then
    # -- Off: the service stops; its data stays in /var/lib/fitness-share.
    rc-service -q fitness-share stop 2>/dev/null || true
    rc-update del fitness-share default >/dev/null 2>&1 || true
fi

# ── K-Radar ──────────────────────────────────────────────────────────

if [ "${RADAR:-no}" = yes ]; then
    say "K-Radar"
    # -- The program is in radar/: radar/server/desplegar.ps1 puts it in /opt/k-radar from the PC and
    # -- installs its Python packages there with uv. Here only what it needs around it.
    apk add -q uv
    system_user kradar /var/lib/k-radar
    install -d -o kradar -g kradar -m 700 /var/lib/k-radar
    install -d -m 755 /opt/k-radar /var/www/k-radar
    install -d -o root -g kradar -m 750 /etc/k-radar
    # -- The registration secret: made once (the first phone registers with it; the rest, with an invite).
    if [ ! -f /etc/k-radar/k-radar.conf ]; then
        tmp=$(mktemp)
        cat > "$tmp" <<EOF
# Written by install.sh: K-Radar's settings (KRADAR_* in radar/server/k_radar/config.py). Not in git.
# The secret to register the first phone (later ones come in with an invite from the app).
KRADAR_REGISTER_SECRET=$(openssl rand -hex 12)
EOF
        install -o root -g kradar -m 640 "$tmp" /etc/k-radar/k-radar.conf
        rm -f "$tmp"
    fi
    # -- ntfy, the pushes to the phones (https://radar.<domain>/push/): two users, the server's (writes kr-*) and the
    # -- phones' (reads kr-*); their tokens go to k-radar.conf the first time.
    apk add -q ntfy ntfy-openrc
    install -m 644 config/ntfy/server.yml /etc/ntfy/server.yml
    install -d -o ntfy -g ntfy -m 750 /var/lib/ntfy
    rc-update add ntfy default >/dev/null 2>&1 || true
    rc-service ntfy restart >/dev/null || die "No arranca ntfy (mira /var/log/ntfy.log)"
    for u in kradar-server:write-only kradar-app:read-only; do
        name=${u%%:*}
        ntfy user list 2>&1 | grep -q "user $name " || NTFY_PASSWORD=$(openssl rand -hex 16) ntfy user add "$name" >/dev/null 2>&1
        ntfy access "$name" 'kr-*' "${u#*:}" >/dev/null 2>&1
    done
    chown ntfy:ntfy /var/lib/ntfy/user.db
    if ! grep -q '^KRADAR_NTFY_TOKEN=' /etc/k-radar/k-radar.conf; then
        server_tok=$(ntfy token add kradar-server 2>&1 | grep -o 'tk_[A-Za-z0-9]*' | head -n 1)
        app_tok=$(ntfy token add kradar-app 2>&1 | grep -o 'tk_[A-Za-z0-9]*' | head -n 1)
        cat >> /etc/k-radar/k-radar.conf <<EOF
# ntfy (pushes): K-Radar publishes with the first token; the phones read with the second
KRADAR_NTFY_URL=http://127.0.0.1:4025
KRADAR_NTFY_TOKEN=$server_tok
KRADAR_NTFY_APP_TOKEN=$app_tok
EOF
    fi
    ok "ntfy en marcha: los avisos de K-Radar (https://radar.$DOMAIN/push/)"
    # -- The car's theft alert (K-Radar.md, phase 8) also goes by Telegram: kradar may run projectai-telegram as root
    # -- (its session is root's), exactly that and with no arguments; the text goes on stdin.
    printf 'permit nopass kradar as root cmd /usr/local/sbin/projectai-telegram args\n' > /etc/doas.d/k-radar.conf
    chmod 600 /etc/doas.d/k-radar.conf
    if ! grep -q '^KRADAR_TELEGRAM_CMD=' /etc/k-radar/k-radar.conf; then
        cat >> /etc/k-radar/k-radar.conf <<EOF
# Telegram (the car's theft alert): a command that sends what it gets on stdin
KRADAR_TELEGRAM_CMD="doas -n /usr/local/sbin/projectai-telegram"
EOF
    fi
    # -- The car's TK-Star GPS (RADAR_GPS=yes): what was asked at the start goes to k-radar.conf; the owner is the first
    # -- registered user (id 1) unless KRADAR_TKSTAR_OWNER is changed there by hand.
    if [ "${RADAR_GPS:-no}" = yes ]; then
        for kv in "TKSTAR_USER=$tk_user" "TKSTAR_PASS=$tk_pass"; do
            [ -n "${kv#*=}" ] || continue
            sed -i "/^KRADAR_${kv%%=*}=/d" /etc/k-radar/k-radar.conf
            printf 'KRADAR_%s\n' "$kv" >> /etc/k-radar/k-radar.conf
        done
        kradar_conf_has TKSTAR_OWNER || echo 'KRADAR_TKSTAR_OWNER=1' >> /etc/k-radar/k-radar.conf
    fi
    # -- https://radar.<domain>/app: the app's download page (the APK and version.json: K-Radar's app/compilar.ps1 -Publicar)
    install -m 644 config/k-radar/index.html config/k-radar/icon.svg /var/www/k-radar/
    install -m 755 openrc/k-radar /etc/init.d/k-radar
    rc-update add k-radar default >/dev/null 2>&1 || true
    if [ -x /opt/k-radar/.venv/bin/python ]; then
        rc-service k-radar restart >/dev/null || die "No arranca K-Radar (mira /var/log/k-radar.log)"
        ok "K-Radar en marcha: https://radar.$DOMAIN (datos en /var/lib/k-radar)"
    else
        warn "Falta el programa de K-Radar: súbelo desde el PC con radar/server/desplegar.ps1"
    fi
elif rc-update show default 2>/dev/null | grep -qw k-radar; then
    # -- Off: the services stop; their data stays in /var/lib/k-radar and /var/lib/ntfy.
    rc-service -q k-radar stop 2>/dev/null || true
    rc-update del k-radar default >/dev/null 2>&1 || true
    rc-service -q ntfy stop 2>/dev/null || true
    rc-update del ntfy default >/dev/null 2>&1 || true
fi

# ── backups ──────────────────────────────────────────────────────────

say "Copias de seguridad"
install -m 755 config/backup/projectai-backup /etc/periodic/daily/projectai-backup
install -d -o root -g "$ADMIN_USER" -m 750 /var/backups/projectai
rc-update add crond default >/dev/null 2>&1 || true
rc-service crond start >/dev/null 2>&1 || true
ok "Cada día a las 02:00 en /var/backups/projectai (las últimas ${BACKUP_KEEP:-3}; el PC se las lleva, ver docs/COPIAS.md)"

# ── notices and weekly updates ───────────────────────────────────────

say "Avisos y actualizaciones"
install -m 755 config/notify/projectai-notify /usr/local/sbin/projectai-notify
install -m 755 config/notify/projectai-check /etc/periodic/15min/projectai-check
install -m 755 config/notify/projectai-upgrade /etc/periodic/weekly/projectai-upgrade
# -- The weekly jobs (the update) on Saturday at 00:00, not Alpine's 03:00. Changes only that line of root's crontab.
sed -i 's|^[0-9*]*[[:space:]]*[0-9*]*[[:space:]]*\*[[:space:]]*\*[[:space:]]*6[[:space:]]*run-parts /etc/periodic/weekly$|0	0	*	*	6	run-parts /etc/periodic/weekly|' /etc/crontabs/root
# -- Every minute, the house's public address for the hub (from home, the page opens the PC by the local network).
install -m 755 config/notify/projectai-homeip /usr/local/sbin/projectai-homeip
grep -q 'projectai-homeip' /etc/crontabs/root || printf '*\t*\t*\t*\t*\t/usr/local/sbin/projectai-homeip\n' >> /etc/crontabs/root
/usr/local/sbin/projectai-homeip || true
# -- After every boot, an email saying so (and how the services came back). Enabled, not started now: starting it
# -- is what sends that email.
install -m 755 config/notify/projectai-boot /usr/local/sbin/projectai-boot
install -m 755 openrc/projectai-boot /etc/init.d/projectai-boot
rc-update add projectai-boot default >/dev/null 2>&1 || true
notify_new=
if [ "$MAIL" = yes ]; then
    # -- The notices go out with vps@<domain>, an account that only sends (no mailbox). Its password, the one already
    # -- in /etc/projectai/notify.conf, or a new random one.
    notify_pass=$(sed -n 's/^NOTIFY_PASS=//p' /etc/projectai/notify.conf 2>/dev/null || true)
    if [ -z "$notify_pass" ]; then
        notify_pass=$(openssl rand -hex 24)
        if maddy_run creds list 2>/dev/null | grep -qx "vps@$DOMAIN"; then
            printf '%s\n' "$notify_pass" | maddy_run creds password "vps@$DOMAIN" >/dev/null 2>&1 ||
                die "No se pudo cambiar la contraseña de vps@$DOMAIN en maddy"
        else
            printf '%s\n' "$notify_pass" | maddy_run creds create "vps@$DOMAIN" >/dev/null 2>&1 ||
                die "No se pudo crear vps@$DOMAIN en maddy"
        fi
        umask 077
        printf '# Written by install.sh: the password of vps@%s (maddy), which sends the notices.\nNOTIFY_PASS=%s\n' \
            "$DOMAIN" "$notify_pass" > /etc/projectai/notify.conf
        umask 022
        chmod 600 /etc/projectai/notify.conf
        notify_new=1
    fi
    notify_pass=
    # -- Who gets them: NOTIFY_TO, or else your first public address (aliases), or else your mailbox (the first one
    # -- that isn't a sending account).
    if [ -z "${NOTIFY_TO:-}" ]; then
        NOTIFY_TO=$(awk -F': *' 'NF == 2 && $1 ~ /@/ { print $1; exit }' /etc/maddy/aliases 2>/dev/null || true)
        [ -n "$NOTIFY_TO" ] || NOTIFY_TO=$(maddy_run creds list 2>/dev/null | grep -vE "^(vps|vault)@" | head -n1 || true)
        [ -z "$NOTIFY_TO" ] || set_conf NOTIFY_TO "$NOTIFY_TO"
    fi
    if [ -n "${NOTIFY_TO:-}" ]; then
        if [ -n "$notify_new" ]; then
            printf 'A partir de ahora este VPS te escribe aquí cuando algo falla, cuando se arregla y cuando se\nactualiza (los sábados a las 00:00). Ver docs/AVISOS.md.\n' |
                /usr/local/sbin/projectai-notify "Avisos activados" && ok "Correo de prueba enviado a $NOTIFY_TO" ||
                warn "No se pudo enviar el correo de prueba a $NOTIFY_TO (¿maddy en marcha?)"
        fi
        ok "Avisos a $NOTIFY_TO: cada 15 min si algo cambia, al arrancar el VPS y la actualización de los sábados (00:00)"
    else
        warn "Sin NOTIFY_TO en $CONF: los avisos solo van a /var/log/messages"
    fi
else
    warn "Sin correo propio (MAIL=no): los avisos solo van a /var/log/messages (grep projectai /var/log/messages)"
fi
# -- Telegram: Telethon from Alpine, and the account's keys and login (once: the session is kept and reused).
if [ "$TELEGRAM" = yes ]; then
    apk add -q py3-telethon
    install -m 755 config/notify/projectai-telegram /usr/local/sbin/projectai-telegram
    if /usr/local/sbin/projectai-telegram --check; then
        ok "Avisos también por Telegram ($(sed -n 's/^TG_TO=//p' /etc/projectai/telegram.conf))"
    elif [ -t 0 ]; then
        say "Avisos por Telegram: inicio de sesión"
        if /usr/local/sbin/projectai-telegram --setup; then
            ok "Avisos también por Telegram"
        else
            warn "Telegram no ha quedado listo: vuelve a probar con doas projectai-telegram --setup (el correo sigue funcionando)"
        fi
    else
        warn "Falta iniciar la sesión de Telegram: doas projectai-telegram --setup (en una terminal)"
    fi
    # -- With your own mail too: a Telegram message for every new email (who it's for, and whether it's spam).
    if [ "$MAIL" = yes ]; then
        install -m 755 config/notify/projectai-mailwatch /usr/local/sbin/projectai-mailwatch
        install -m 755 openrc/projectai-mailwatch /etc/init.d/projectai-mailwatch
        rc-update add projectai-mailwatch default >/dev/null 2>&1 || true
        if rc-service projectai-mailwatch restart >/dev/null 2>&1 || rc-service projectai-mailwatch start >/dev/null 2>&1; then
            ok "Aviso por Telegram de cada correo nuevo (y de lo que cae en spam)"
        else
            warn "No arranca projectai-mailwatch (mira /var/log/projectai/mailwatch.log)"
        fi
    fi
fi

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
# -- The tiles of what this script installs on the VPS (mail, Vaultwarden, Gitea, drive, K-Log, K-Radar), in their
# -- sections as config/tiles/pagina.json says: each one only once, so one deleted from the page stays deleted
# -- (scripts/default-tiles.mjs).
if listening 4000; then
    DOMAIN=$DOMAIN WEBMAIL=${WEBMAIL:-no} VAULTWARDEN=${VAULTWARDEN:-no} GITEA=${GITEA:-no} FILEBROWSER=${FILEBROWSER:-no} \
        KLOG=${KLOG:-no} RADAR=${RADAR:-no} GITEA_USER=$gitea_admin node scripts/default-tiles.mjs \
        || warn "No se pudieron poner las tarjetas de los servicios del VPS (ponlas a mano desde la página)"
fi
wg show wg0 >/dev/null 2>&1 && ok "wg0 levantado: $(wg show wg0 peers | wc -l) peers" || warn "wg0 no está levantado"
if [ "$MAIL" = yes ]; then
    for port in 25 587 993; do
        if listening "$port"; then ok "maddy escucha en el puerto $port"; else warn "maddy no escucha en el puerto $port (grep maddy /var/log/messages)"; fi
    done
fi
if [ "$GITEA" = yes ]; then
    if listening 3000; then ok "Gitea escucha en el puerto 3000"; else warn "Gitea no escucha en el puerto 3000 (mira /var/log/gitea/)"; fi
fi
if [ "$WEBMAIL" = yes ]; then
    code=$(curl -s -o /dev/null -w '%{http_code}' --resolve "mail.$DOMAIN:443:127.0.0.1" "https://mail.$DOMAIN/" || true)
    if [ "$code" = 200 ]; then ok "El webmail responde (https://mail.$DOMAIN)"; else warn "El webmail responde $code (mira /var/log/$PHP/snappymail.log)"; fi
fi
if [ "$VAULTWARDEN" = yes ]; then
    if listening 8222; then ok "Vaultwarden escucha en el puerto 8222"; else warn "Vaultwarden no escucha en el puerto 8222 (mira /var/log/vaultwarden/)"; fi
fi
if [ "$FILEBROWSER" = yes ]; then
    if listening 8086; then ok "FileBrowser escucha en el puerto 8086"; else warn "FileBrowser no escucha en el puerto 8086 (mira /var/log/filebrowser.log)"; fi
fi
if [ "$KLOG" = yes ]; then
    if listening 4030; then ok "K-Log escucha en el puerto 4030"; else warn "K-Log no escucha en el puerto 4030 (mira /var/log/klog.log)"; fi
fi
if [ "${FITNESS_SHARE:-no}" = yes ]; then
    if listening 4060; then ok "Fitness share escucha en el puerto 4060"; else warn "Fitness share no escucha en el puerto 4060 (mira /var/log/fitness-share.log)"; fi
fi
if [ "${BUZON:-no}" = yes ]; then
    if listening 4050; then ok "El Buzón escucha en el puerto 4050"; else warn "El Buzón no escucha en el puerto 4050 (mira /var/log/buzon.log)"; fi
fi
if [ "${RADAR:-no}" = yes ]; then
    if listening 4020; then ok "K-Radar escucha en el puerto 4020"; else warn "K-Radar no escucha en el puerto 4020 (mira /var/log/k-radar.log)"; fi
fi

say "Listo"
cat <<EOF
  Página:           https://$DOMAIN   (login en https://auth.$DOMAIN)
  WireGuard:        clave pública del servidor $(wg show wg0 public-key 2>/dev/null || echo '?')
                    nuevo peer: doas ./scripts/wg-peer.sh <nombre> <10.0.0.x>
  k-wake (RPi):     KWAKE_TOKEN de $CONF en /etc/k-wake.env de la Raspberry
  K-Desktop:        «Encender mediante URL» → POST https://$DOMAIN/wake, cabecera X-Wake-Token (WAKE_TOKEN)
  Registros:        /var/log/projectai/ · fail2ban-client status sshd
  Copias:           /var/backups/projectai (cada día) · ahora: doas /etc/periodic/daily/projectai-backup
EOF
if [ "$MAIL" = yes ]; then
    case $MAIL_RELAY in
        none) spf='v=spf1 -all' ;;
        smtp-relay.brevo.com:*) spf='v=spf1 include:spf.brevo.com -all' ;;
        *) spf='v=spf1 include:<el que diga tu relay> -all' ;;
    esac
    ext=$(ip -4 route show default | awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }')
    ip4=$(ip -4 -o addr show dev "$ext" 2>/dev/null | awk '{ split($4, a, "/"); print a[1]; exit }')
    cat <<EOF
  Correo:           IMAP mail.$DOMAIN:993 (SSL/TLS) · SMTP mail.$DOMAIN:587 (STARTTLS) · usuario: la dirección entera
                    webmail: $([ "$WEBMAIL" = yes ] && echo "https://mail.$DOMAIN (ver docs/CORREO.md)" || echo 'no (WEBMAIL=no)')
                    otro buzón: doas -u maddy maddy creds create x@$DOMAIN && doas -u maddy maddy imap-acct create x@$DOMAIN
                                && doas -u maddy maddy imap-acct appendlimit -v 33554432 x@$DOMAIN
    DNS del correo: A    mail    → ${ip4:-<IP del VPS>}
                    MX   @       → mail.$DOMAIN (prioridad 10)
                    TXT  @       → $spf
                    TXT  _dmarc  → v=DMARC1; p=reject;
                    y los DKIM del relay (Brevo: los CNAME brevo1/brevo2._domainkey que da al autenticar el dominio)
    Cortafuegos:    25, 587 y 993/tcp abiertos en Clouding
EOF
fi
if [ "$GITEA" = yes ]; then
    cat <<EOF
  Gitea:            https://gitea.$DOMAIN (DNS: CNAME gitea → $DOMAIN, si no tienes el comodín *)
                    espejos desde el Gitea de casa: ver docs/GITEA.md
EOF
    [ -z "$gitea_pass" ] || cat <<EOF
                    entra como $gitea_admin con la contraseña  $gitea_pass  (te pedirá cambiarla)
EOF
fi
if [ "$VAULTWARDEN" = yes ]; then
    cat <<EOF
  Vaultwarden:      https://vault.$DOMAIN (DNS: CNAME vault → $DOMAIN, si no tienes el comodín *)
                    tu cuenta: https://vault.$DOMAIN/admin (con Authelia) → Users → Invite User (ver docs/VAULTWARDEN.md)
EOF
fi
if [ "$FILEBROWSER" = yes ]; then
    cat <<EOF
  FileBrowser:      https://drive.$DOMAIN (DNS: CNAME drive → $DOMAIN, si no tienes el comodín *)
                    con tu login de Authelia; archivos en /srv/archivos (${FILEBROWSER_MB:-1024} MB, sin copia: docs/FILEBROWSER.md)
EOF
fi
if [ "$KLOG" = yes ]; then
    cat <<EOF
  K-Log:            https://log.$DOMAIN (DNS: CNAME log → $DOMAIN, si no tienes el comodín *)
                    con tu login de Authelia; claves y K-Movies en sus Settings (docs/KLOG.md)
EOF
fi
if [ "${RADAR:-no}" = yes ]; then
    cat <<EOF
  K-Radar:          https://radar.$DOMAIN (DNS: CNAME radar → $DOMAIN, si no tienes el comodín *); la app en /app
                    secreto de registro en /etc/k-radar/k-radar.conf (docs/RADAR.md)
EOF
fi
cat <<EOF

  Antes de cerrar esta sesión, comprueba en otra ventana que entras: ssh $ADMIN_USER@$DOMAIN
EOF
# -- A new kernel was installed (the running one's modules are gone): it only takes effect after a reboot.
if [ ! -d "/lib/modules/$(uname -r)" ]; then
    say "Reinicia el VPS"
    echo "  Se ha instalado un kernel nuevo. Cuando hayas comprobado que entras por SSH: doas reboot (vuelve en ~30 s;"
    echo "  todo arranca solo)."
fi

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
