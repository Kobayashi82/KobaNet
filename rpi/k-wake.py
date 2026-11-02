#!/usr/bin/env python3
"""k-wake: wakes the PC from the WireGuard tunnel.

Runs on the Raspberry, listens only on its WireGuard address and does two things:

  POST /wake    sends the magic packet to the house network (the VPS can't: it isn't in the house)
  GET  /status  whether the PC answers on the house network (even if its own WireGuard is down)

Only Python's standard library. Settings in /etc/k-wake.env (see k-wake.env.example).
"""

import hmac
import json
import os
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def env(key, default=""):
    # systemd removes the quotes of /etc/k-wake.env; by hand they may still be there.
    return os.environ.get(key, default).strip().strip('"').strip()


def parse_mac(text):
    hexa = "".join(c for c in text if c not in ":-. ")
    if len(hexa) != 12:
        return None
    try:
        return bytes.fromhex(hexa)
    except ValueError:
        return None


LISTEN = env("LISTEN", "10.0.0.3:9099")
TOKEN = env("KWAKE_TOKEN")
PC_MAC = parse_mac(env("PC_MAC"))
PC_LAN_IP = env("PC_LAN_IP")
# Where the packet goes: the house network's broadcast (192.168.1.255) is the one that always works;
# 255.255.255.255 too, but with several network cards it only leaves through one.
BROADCASTS = [b for b in env("BROADCAST", "255.255.255.255").replace(",", " ").split() if b]
# The PC is on the house network when one of these ports answers. Windows doesn't answer ping by default,
# so TCP first (K-Desktop 2502, SSH 22, SMB 445, RDP 3389…) and ping as a last resort.
PC_PORTS = [int(p) for p in env("PC_PORTS", "2502,22,445,3389").replace(",", " ").split() if p.isdigit()]

if PC_MAC is None:
    sys.exit("k-wake: PC_MAC no es una MAC válida (AA:BB:CC:DD:EE:FF)")


def magic_packet(mac):
    return b"\xff" * 6 + mac * 16


def send_wake():
    packet = magic_packet(PC_MAC)
    sent = 0
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for address in BROADCASTS:
            for port in (9, 7):
                # Three times: it is UDP, one can get lost.
                for _ in range(3):
                    try:
                        s.sendto(packet, (address, port))
                        sent += 1
                    except OSError as err:
                        print(f"k-wake: {address}:{port}: {err}", flush=True)
    return sent


def tcp_open(host, port, timeout=0.8):
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def ping(host):
    try:
        return subprocess.run(["ping", "-c", "1", "-W", "1", host], stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, timeout=3).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


# Whether the PC answers on the house network, checked in the background every few seconds: /status answers at once
# with the last result. Checking on demand took more than the VPS waits when the PC is off (each port waits for its
# timeout), and the Raspberry showed as disconnected.
_lan_state = None


def _check_lan():
    return any(tcp_open(PC_LAN_IP, p) for p in PC_PORTS) or ping(PC_LAN_IP)


def _watch_lan():
    global _lan_state
    while True:
        try:
            _lan_state = _check_lan()
        except Exception as err:  # never let the thread die
            print(f"k-wake: comprobando el PC: {err}", flush=True)
        time.sleep(3)


def pc_on_lan():
    return _lan_state if PC_LAN_IP else None


class Handler(BaseHTTPRequestHandler):
    server_version = "k-wake"
    sys_version = ""

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authorized(self):
        if not TOKEN:
            return True
        given = self.headers.get("X-KWake-Token", "")
        return hmac.compare_digest(given.encode(), TOKEN.encode())

    def do_GET(self):
        if not self.authorized():
            return self.reply(401, {"error": "token"})
        if self.path == "/status":
            return self.reply(200, {"pc": {"lan": pc_on_lan()}})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        if not self.authorized():
            return self.reply(401, {"error": "token"})
        if self.path == "/wake":
            sent = send_wake()
            print(f"k-wake: paquete mágico enviado ({sent}) desde {self.client_address[0]}", flush=True)
            return self.reply(200 if sent else 500, {"sent": sent})
        self.reply(404, {"error": "not found"})

    def log_message(self, fmt, *args):
        pass  # /status every few seconds would fill the journal


def main():
    if PC_LAN_IP:
        threading.Thread(target=_watch_lan, daemon=True).start()
    host, _, port = LISTEN.rpartition(":")
    server = ThreadingHTTPServer((host, int(port)), Handler)
    print(f"k-wake: escuchando en {LISTEN}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
