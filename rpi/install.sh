#!/bin/sh
# Installs k-wake on the Raspberry: sudo ./install.sh
set -eu
cd "$(dirname "$0")"

install -D -m 755 k-wake.py /opt/k-wake/k-wake.py
install -m 644 k-wake.service /etc/systemd/system/k-wake.service
if [ ! -f /etc/k-wake.env ]; then
    install -m 600 k-wake.env.example /etc/k-wake.env
    echo "Edita /etc/k-wake.env (PC_MAC, PC_LAN_IP, BROADCAST, KWAKE_TOKEN) y vuelve a ejecutar este script."
    exit 0
fi

systemctl daemon-reload
systemctl enable --now k-wake
systemctl restart k-wake
sleep 1
systemctl --no-pager --lines=5 status k-wake
