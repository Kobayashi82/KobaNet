# KobaNet: avisos a la app K-Mail (Android) por Firebase Cloud Messaging, API HTTP v1. Lo usan projectai-mailwatch
# (un aviso por cada correo nuevo) y projectai-mailapi (el aviso de prueba del panel de KobaNet). Instalado en
# /usr/local/lib/projectai/projectai_push.py.
#
# La clave de la cuenta de servicio (consola de Firebase → Configuración → Cuentas de servicio) está en FCM_KEY,
# root:maddy 640. Sin ella no hay avisos y lo demás sigue igual. Firma el JWT con RS256: necesita py3-cryptography.
# Los mensajes son «notification» de prioridad alta: Android los pinta él solo aunque la app esté cerrada o quitada
# de recientes, en el canal «correo» que crea la app; al tocarlos llega a la app su «data» (folder, uid).
import base64
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

FCM_KEY = "/etc/projectai/fcm.json"
SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
_access = {"key": None, "token": None, "until": 0}


class PushError(Exception):
    pass


def available():
    return os.path.exists(FCM_KEY)


def _token():
    """Un token de acceso OAuth para FCM (se reutiliza hasta 5 minutos antes de caducar)."""
    if _access["token"] and time.time() < _access["until"]:
        return _access["token"]
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding

    with open(FCM_KEY, encoding="utf-8") as f:
        key = json.load(f)
    b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=")
    now = int(time.time())
    head = b64(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
    claims = b64(json.dumps({"iss": key["client_email"], "scope": SCOPE, "aud": key["token_uri"],
                             "iat": now, "exp": now + 3600}).encode())
    private = serialization.load_pem_private_key(key["private_key"].encode(), password=None)
    signature = b64(private.sign(head + b"." + claims, padding.PKCS1v15(), hashes.SHA256()))
    body = urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                   "assertion": (head + b"." + claims + b"." + signature).decode()}).encode()
    with urllib.request.urlopen(urllib.request.Request(key["token_uri"], data=body), timeout=20) as answer:
        got = json.load(answer)
    _access.update(key=key, token=got["access_token"], until=time.time() + int(got.get("expires_in", 3600)) - 300)
    return _access["token"]


def send(fcm_token, title, body, data=None, tag=None):
    """Un aviso a un dispositivo. "ok", o "dead" si Firebase dice que ese token ya no vale (app desinstalada,
    datos borrados…): hay que olvidarlo. Otros fallos: PushError."""
    try:
        access = _token()
    except Exception as err:  # sin red, clave mala…
        raise PushError(f"sin token de acceso de Firebase: {err}") from err
    notification = {"channel_id": "correo", "icon": "ic_stat_mail", "color": "#3d9bff",
                    "notification_priority": "PRIORITY_HIGH", "default_sound": True, "default_vibrate_timings": True}
    if tag:
        notification["tag"] = tag
    message = {"message": {
        "token": fcm_token,
        "notification": {"title": title[:120], "body": body[:300]},
        "data": {k: str(v) for k, v in (data or {}).items()},
        "android": {"priority": "high", "notification": notification},
    }}
    url = f"https://fcm.googleapis.com/v1/projects/{_access['key']['project_id']}/messages:send"
    req = urllib.request.Request(url, data=json.dumps(message).encode(), method="POST", headers={
        "Authorization": f"Bearer {access}", "Content-Type": "application/json; charset=utf-8"})
    try:
        with urllib.request.urlopen(req, timeout=20):
            return "ok"
    except urllib.error.HTTPError as err:
        detail = err.read().decode(errors="replace")[:400]
        if err.code == 404 or "UNREGISTERED" in detail or (err.code == 400 and "registration token" in detail):
            return "dead"
        raise PushError(f"HTTP {err.code} {detail}") from err
    except OSError as err:
        raise PushError(str(err)) from err
