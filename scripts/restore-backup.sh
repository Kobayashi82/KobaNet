#!/bin/sh
# KobaNet: puts a backup (vps-YYYYMMDD-HHMM.tar.gz, from projectai-backup) back on this VPS, a new one or the same.
#
#   doas sh scripts/restore-backup.sh /path/vps-20261114-0200.tar.gz
#
# 1. Unpacks it over / (projectai.conf, WireGuard keys, Authelia, mail, Gitea's database, Vaultwarden…).
# 2. Runs install.sh, which finds everything already set up: it installs the packages and creates the service users,
#    and asks only for what a backup can't bring (your user's password for doas).
# 3. Unpacks it again, now that the service users exist (the owners of the files are right), and restarts it all.
set -eu
cd "$(dirname "$0")/.."

say() { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }
die() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Ejecútalo como root: doas sh scripts/restore-backup.sh <copia.tar.gz>"
[ $# = 1 ] && [ -f "$1" ] || die "Uso: doas sh scripts/restore-backup.sh <copia.tar.gz>"
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")

if [ -f "$archive.sha256" ]; then
    ( cd "$(dirname "$archive")" && sha256sum -c "$(basename "$archive").sha256" >/dev/null ) || die "La suma SHA-256 no coincide: la copia está dañada"
fi
tar -tzf "$archive" ./BACKUP-INFO.txt >/dev/null 2>&1 || die "Eso no es una copia de projectai-backup"
tar -xzOf "$archive" ./BACKUP-INFO.txt
printf '\n  Esto sobrescribe la configuración y los datos de este VPS con los de la copia. ¿Sigo? [s/N]: '
read -r yes
case $yes in s | S) ;; *) die "No he tocado nada" ;; esac

stop_all() {
    for svc in gitea maddy vaultwarden php-fpm84 filebrowser projectai-hub projectai-authelia; do
        rc-service -q "$svc" stop 2>/dev/null || true
    done
}

say "1/3 · Desempaqueto la copia"
# -- Your user first, so its home and its SSH key keep it as their owner.
admin=$(tar -xzOf "$archive" ./etc/projectai/projectai.conf | sed -n 's/^ADMIN_USER=//p' | tr -d '"'"'")
[ -n "$admin" ] || die "La copia no tiene ADMIN_USER en projectai.conf"
id "$admin" >/dev/null 2>&1 || adduser -D -s /bin/ash "$admin"
stop_all
tar -xzpf "$archive" -C / --exclude ./BACKUP-INFO.txt --exclude ./BACKUP-PACKAGES.txt

say "2/3 · install.sh"
sh ./install.sh

say "3/3 · Otra vez la copia, ya con los usuarios de los servicios"
stop_all
# -- K-Log was started by install.sh with an empty database: stopped, and its leftovers (-wal/-shm) out, so they
# -- can't be mixed with the database from the backup.
rc-service -q klog stop 2>/dev/null || true
rm -f /var/lib/klog/klog.db-wal /var/lib/klog/klog.db-shm
tar -xzpf "$archive" -C / --exclude ./BACKUP-INFO.txt --exclude ./BACKUP-PACKAGES.txt
for svc in projectai-authelia projectai-hub projectai-caddy maddy gitea vaultwarden php-fpm84 filebrowser klog kobaweb; do
    rc-update show default 2>/dev/null | grep -qw "$svc" || continue
    rc-service "$svc" restart >/dev/null 2>&1 || rc-service "$svc" start >/dev/null 2>&1 || printf '  ! %s no arranca\n' "$svc"
done
say "Restaurada. Comprueba que entras por SSH en otra ventana antes de cerrar esta."
