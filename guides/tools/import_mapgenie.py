# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow"]
# ///
"""Importa juegos de Map Genie (teselas, iconos, imágenes y marcadores) a mapdata/.

Map Genie no publica los marcadores en abierto: se exportan desde el navegador (window.mapData,
p. ej. con tools/mapgenie-export.user.js) y se dejan en la carpeta Descargas. Este script los
encuentra solo (por el id de mapa, da igual el nombre del archivo) y descarga él las teselas,
los iconos, las imágenes y la configuración de cada mapa. Los datos son de Map Genie: solo para uso local.

Uso:
    uv run tools/import_mapgenie.py oot rdr2 ds1 ds2 kcd2 tow2 dkb atom gta6 pbz  # juegos predefinidos (ver PRESETS)
    uv run tools/import_mapgenie.py <url de mapa> [<url> …] --id <carpeta> --name "Nombre"
    uv run tools/import_mapgenie.py dkb --no-tiles        # solo map.json, iconos e imágenes
    uv run tools/import_mapgenie.py oot --max-zoom 16     # más detalle (unas 4 veces más teselas)

Se puede interrumpir y relanzar: sigue donde lo dejó. Cada nivel de zoom se activa en map.json
en cuanto está completo, así la web nunca muestra un zoom vacío. Cada mapa lleva su propia
geometría (tamaño, zoom), así que los mapas de un juego no tienen por qué medir lo mismo.
"""

from __future__ import annotations

import argparse
import http.client
import io
import json
import math
import re
import ssl
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

import webp   # tools/webp.py: las teselas y las fotos se guardan en WebP

BASE_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = BASE_DIR / "mapdata"
MG = "https://mapgenie.io"
TILES = "https://tiles.mapgenie.io/games/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
MAX_LEVEL_TILES = 20000   # zoom máximo por defecto: el último nivel con como mucho estas teselas por mapa
MAX_DISCOVERY = 4096      # teselas a sondear, como mucho, para hallar un mapa sin límites declarados
MANY = 300                # categorías con más marcadores que esto en un mismo mapa empiezan ocultas (p. ej. las 3400 plantas de RDR2)


def mg(game: str, *maps) -> list[tuple[str, str | None, str | None]]:
    """Mapas de mapgenie.io: slug o (slug, id de capa, nombre)."""
    out = []
    for m in maps:
        s, lid, name = (m, None, None) if isinstance(m, str) else m
        out.append((f"{MG}/{game}/maps/{s}", lid, name))
    return out


# Juegos predefinidos: id (carpeta en mapdata/) -> nombre y mapas (url, id de capa, nombre en español)
PRESETS = {
    "oot": {"name": "Ocarina of Time", "maps": mg("the-legend-of-zelda-ocarina-of-time",
            ("child-past", "nino", "Niño (pasado)"), ("adult-future", "adulto", "Adulto (futuro)"))},
    "rdr2": {"name": "Red Dead Redemption 2", "maps": [("https://rdr2map.com/", "mundo", "Mundo")],
             "styles": {"Default": "Normal", "Detailed": "Detallado"}},
    "ds1": {"name": "Death Stranding", "maps": mg("death-stranding", ("world", "mundo", "Mundo"))},
    "ds2": {"name": "Death Stranding 2", "maps": mg("death-stranding-2", ("mexico", "mexico", "México"), "australia")},
    "kcd2": {"name": "Kingdom Come: Deliverance II", "maps": mg("kingdom-come-deliverance-2", "trosky", "kuttenberg")},
    "tow2": {"name": "The Outer Worlds 2", "maps": mg(
        "the-outer-worlds-2", "ships", "horizon-point-station", "paradise-island", "golden-ridge", "free-market-station",
        "praetor", "cloister", "acs-undisputed-claim", "reconstituted-horizon-point")},
    "atom": {"name": "Atomfall", "maps": mg("atomfall", ("northern-england", "norte", "Norte de Inglaterra"))},
    # max_zoom: zoom máximo de Map Genie para ese juego (con menos basta y son muchas menos teselas)
    "dkb": {"name": "Donkey Kong Bananza", "max_zoom": 14, "maps": mg(
        "donkey-kong-bananza", "ingot-isle", "divide", "resort", "radiance", "lagoon", "freezer", "tempest", "groove",
        "hilltop", "forest", "landfill", "feast", "canyon", "junction", "racing", "forbidden")},
    "gta6": {"name": "Grand Theft Auto VI", "maps": mg("grand-theft-auto-6", "leonida")},
    "pbz": {"name": "Phantom Blade Zero", "maps": mg(
        "phantom-blade-zero", "weeping-creek-valley", "crimson-forest", "village-of-lu", "pangzhen",
        "the-mandates-encampment", "meigu-lake", "mountain-of-imprisonment", "mount-soulrend")},
}

# Grupo de Map Genie -> (id, nombre es, visible al empezar). El orden es el del panel;
# los grupos que no estén aquí van detrás, con su nombre en inglés y visibles.
GROUPS = {
    "Collectibles": ("colec", "Coleccionables", True),
    "Locations": ("lugares", "Lugares", True),
    "Items": ("objetos", "Objetos", True),
    "Pickups": ("recogibles", "Recogibles", True),
    "Amenities": ("servicios", "Servicios", True),
    "Events": ("eventos", "Eventos", False),
    "Minigames": ("minijuegos", "Minijuegos", False),
    "Madam Nazar's Items": ("nazar", "Objetos de Madam Nazar", False),
    "Online": ("online", "Online", False),
    "Enemies": ("enemigos", "Enemigos", False),
    "Dangers": ("peligros", "Peligros", False),
    "Other": ("otros", "Otros", False),
}

from mapgenie_es import CAT_ES, GROUP_ES  # noqa: E402  (nombres en español)

slug = lambda s: re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")  # noqa: E731


# ---------- red ----------
_conns = threading.local()   # una conexión abierta por hilo y servidor
_ssl = ssl.create_default_context()   # uno para todas: crearlo por conexión cuesta ~0,4 s en Windows


def get(url: str, referer: str, tries: int = 4, hops: int = 5) -> bytes | None:
    """Devuelve el contenido, o None si no existe (Map Genie responde 403 a lo que no existe)."""
    u = urllib.parse.urlsplit(url)
    path = (u.path or "/") + (f"?{u.query}" if u.query else "")
    pool = _conns.__dict__.setdefault("pool", {})
    for i in range(tries):
        conn = pool.get(u.netloc) or pool.setdefault(u.netloc, http.client.HTTPSConnection(u.netloc, timeout=30, context=_ssl))
        try:
            conn.request("GET", path, headers={"User-Agent": UA, "Referer": referer})
            r = conn.getresponse()
            body = r.read()
            if r.status == 200:
                return body
            if r.status in (403, 404):
                return None
            if r.status in (301, 302, 303, 307, 308) and r.getheader("Location") and hops:
                return get(urllib.parse.urljoin(url, r.getheader("Location")), referer, tries, hops - 1)
            if i == tries - 1:
                raise RuntimeError(f"HTTP {r.status}: {url}")
        except (http.client.HTTPException, OSError):
            conn.close()
            pool.pop(u.netloc, None)
            if i == tries - 1:
                raise
        time.sleep(1.5 * (i + 1))
    return None


def page_data(url: str, referer: str) -> tuple[dict, str]:
    html = (get(url, referer) or b"").decode("utf-8")
    i = html.find("window.mapData")
    if i < 0:
        sys.exit(f"No encuentro window.mapData en {url}")
    data, _ = json.JSONDecoder().raw_decode(html, html.index("{", i))
    return data, html


def pmap(fn, items, workers: int) -> list:
    with ThreadPoolExecutor(workers) as ex:
        return list(ex.map(fn, items))


# ---------- geometría ----------
def lon2x(lng: float, z: int) -> int:
    return int((lng + 180) / 360 * 2 ** z)


def lat2y(lat: float, z: int) -> int:
    r = math.radians(max(-85.0511, min(85.0511, lat)))
    return int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z)


def bounds_at(ts: dict, z: int) -> tuple[int, int, int, int]:
    """(xmin, xmax, ymin, ymax) de las teselas a zoom z (por debajo del último declarado: escalado)."""
    b = ts["bounds"]
    if str(z) in b:
        e = b[str(z)]
        return e["x"]["min"], e["x"]["max"], e["y"]["min"], e["y"]["max"]
    lower = max(int(k) for k in b if int(k) < z)
    x0, x1, y0, y1 = bounds_at(ts, lower)
    f = 2 ** (z - lower)
    return x0 * f, (x1 + 1) * f - 1, y0 * f, (y1 + 1) * f - 1


def rect(x0: int, x1: int, y0: int, y1: int) -> dict:
    return {"x": {"min": x0, "max": x1}, "y": {"min": y0, "max": y1}}


class TileLayer:
    """Las teselas de un estilo de un mapa, guardadas en tiles/<capa>/<k>/<x>_<y>.<ext>,
    con k = zoom de Map Genie - zr y x, y relativos a la tesela raíz (rx, ry) del zoom zr."""

    def __init__(self, layer_id: str, ts: dict, out: Path, referer: str):
        self.id, self.ts, self.out, self.referer = layer_id, ts, out, referer
        self.ext = "webp"   # en disco siempre WebP: llegan en JPG o PNG y se convierten al guardarlas
        self.bounded = bool(ts.get("bounds"))
        self.missing_file = out / "missing.txt"
        self.missing = set(self.missing_file.read_text().split()) if self.missing_file.exists() else set()
        self.lock = threading.Lock()

    def tile_url(self, z: int, x: int, y: int) -> str:
        return TILES + self.ts["pattern"].replace("{z}", str(z)).replace("{x}", str(x)).replace("{y}", str(y))

    def discover(self, seeds: list[tuple[float, float]], workers: int) -> None:
        """Mapa sin límites declarados: busca qué teselas existen al zoom mínimo, desde el punto de
        inicio y los marcadores, extendiéndose a las vecinas. Se guarda en extent.json."""
        if self.bounded:
            return
        z0 = self.ts["min_zoom"]
        cache = self.out / "extent.json"
        if cache.exists():
            self.ts["bounds"] = {str(z0): json.loads(cache.read_text())}
            return
        n = 2 ** z0
        frontier = list({(lon2x(lng, z0), lat2y(lat, z0)) for lat, lng in seeds})
        frontier = [t for t in frontier if 0 <= t[0] < n and 0 <= t[1] < n]
        seen, found, checked = set(frontier), [], 0
        while frontier and checked < MAX_DISCOVERY:
            ok = pmap(lambda t: get(self.tile_url(z0, *t), self.referer) is not None, frontier, workers)
            checked += len(frontier)
            nxt = []
            for t, hit in zip(frontier, ok):
                if not hit:
                    continue
                found.append(t)
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nt = (t[0] + dx, t[1] + dy)
                    if 0 <= nt[0] < n and 0 <= nt[1] < n and nt not in seen:
                        seen.add(nt)
                        nxt.append(nt)
            frontier = nxt
        if not found:
            sys.exit(f"{self.id}: no encuentro ninguna tesela del mapa (zoom {z0})")
        xs, ys = [t[0] for t in found], [t[1] for t in found]
        ext = rect(min(xs), max(xs), min(ys), max(ys))
        self.out.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(ext))
        self.ts["bounds"] = {str(z0): ext}

    def root(self) -> tuple[int, int, int]:
        """Zoom y tesela en los que cabe todo el mapa: será el zoom 0 de KobaWeb."""
        mz = self.ts["min_zoom"]
        x0, x1, y0, y1 = bounds_at(self.ts, mz)
        for d in range(mz + 1):
            if x0 >> d == x1 >> d and y0 >> d == y1 >> d:
                return mz - d, x0 >> d, y0 >> d
        return 0, 0, 0

    def default_max_zoom(self) -> int:
        top = self.ts.get("tiles_max_zoom") or self.ts["max_zoom"]
        z = self.ts["min_zoom"]
        while z < top:
            x0, x1, y0, y1 = bounds_at(self.ts, z + 1)
            if (x1 - x0 + 1) * (y1 - y0 + 1) > MAX_LEVEL_TILES:
                break
            z += 1
        return z

    def setup(self, max_zoom: int) -> None:
        self.zr, self.rx, self.ry = self.root()
        self.min_k = self.ts["min_zoom"] - self.zr
        self.max_k = max_zoom - self.zr

    def level(self, k: int) -> list[tuple[str, Path, str]]:
        """Teselas del nivel k: (url, destino, clave). Con límites, el rectángulo; sin ellos, por encima
        del zoom mínimo, solo las hijas de las teselas que existen en el nivel anterior."""
        f = 2 ** k
        if self.bounded or k == self.min_k:
            x0, x1, y0, y1 = bounds_at(self.ts, self.zr + k)
            cells = [(x - self.rx * f, y - self.ry * f) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
        else:
            cells = []
            for p in (self.out / str(k - 1)).glob(f"*.{self.ext}"):
                px, py = map(int, p.stem.split("_"))
                cells += [(2 * px + dx, 2 * py + dy) for dy in (0, 1) for dx in (0, 1)]
        return [(self.tile_url(self.zr + k, x + self.rx * f, y + self.ry * f), self.out / f"{k}/{x}_{y}.{self.ext}", f"{k}/{x}_{y}")
                for x, y in cells]

    def pending(self, k: int):
        return [t for t in self.level(k) if t[2] not in self.missing and not t[1].exists()]

    def done(self) -> int:
        """Último nivel completo (todos los anteriores también)."""
        k = self.min_k - 1
        while k < self.max_k and not self.pending(k + 1):
            k += 1
        return k

    def mark_missing(self, key: str) -> None:
        with self.lock:
            self.missing.add(key)
            self.out.mkdir(parents=True, exist_ok=True)
            with self.missing_file.open("a") as fh:
                fh.write(key + "\n")


def fetch_level(layers: list[TileLayer], k: int, workers: int) -> None:
    jobs = [(lay, t) for lay in layers if lay.min_k <= k <= lay.max_k for t in lay.pending(k)]
    if not jobs:
        return
    print(f"  zoom {k}: {len(jobs)} teselas…", flush=True)
    done = 0
    lock = threading.Lock()

    def work(job):
        nonlocal done
        lay, (url, dest, key) = job
        data = get(url, lay.referer)
        if data:
            try:
                webp.write_file(dest, webp.encode(data))
            except Exception as e:   # tesela rota: no se guarda, y se vuelve a pedir la próxima vez
                print(f"    {key}: {e}", flush=True)
        else:
            lay.mark_missing(key)
        with lock:
            done += 1
            if done % 5000 == 0:
                print(f"    {done}/{len(jobs)}", flush=True)

    pmap(work, jobs, workers)


# ---------- iconos e imágenes ----------
def cut_icons(html: str, out: Path, referer: str) -> dict[str, tuple[int, int, int]]:
    """Recorta el sprite de marcadores. Devuelve icono -> (ancho, alto, ancla y) en px de pantalla."""
    # La página lo trae de una de dos formas: la URL completa del CDN, o "marker_sprite_url" relativa
    # (y con las barras escapadas) que redirige al CDN
    m = re.search(r"https://media\.mapgenie\.io/[^\"' ]*/markers/(?:v\d+/)?markers@2x\.png", html)
    rel = re.search(r'"marker_sprite_url":"([^"]+?)(?:\?[^"]*)?"', html)
    if m:
        url = m.group(0)
    elif rel:
        url = urllib.parse.urljoin(referer, rel.group(1).replace("\\/", "/"))
    else:
        print("  aviso: no encuentro el sprite de iconos; los marcadores serán puntos")
        return {}
    png = get(url, referer)
    index = json.loads(get(url.replace(".png", ".json"), referer) or b"{}")
    if not png or not index:
        print("  aviso: no pude bajar el sprite de iconos; los marcadores serán puntos")
        return {}
    sheet = Image.open(io.BytesIO(png))
    out.mkdir(parents=True, exist_ok=True)
    sizes = {}
    for name, s in index.items():
        sheet.crop((s["x"], s["y"], s["x"] + s["width"], s["y"] + s["height"])).save(out / f"{name}.png")
        r = s.get("pixelRatio", 1)
        w, h = round(s["width"] / r), round(s["height"] / r)
        sizes[name] = (w, h, h if h > w * 1.15 else round(h / 2))   # chincheta: ancla en la punta
    return sizes


def download_media(urls: dict[str, str], out: Path, referer: str, workers: int) -> None:
    todo = {n: u for n, u in urls.items() if not (out / n).exists()}
    if not todo:
        return
    print(f"  {len(todo)} imágenes por bajar…", flush=True)
    out.mkdir(parents=True, exist_ok=True)

    def work(item):
        name, url = item
        data = get(url, referer)
        if not data:
            return
        try:   # las fotos se guardan en WebP (su nombre ya acaba en .webp, ver webp.webp_name)
            webp.write_file(out / name, webp.encode(data, webp.MEDIA_MAX_SIDE) if name.endswith(".webp") else data)
        except Exception as e:
            print(f"    {name}: {e}", flush=True)

    pmap(work, todo.items(), workers)


# ---------- marcadores exportados ----------
def downloads_dir() -> Path:
    """Carpeta Descargas real (en Windows puede estar movida a otro disco)."""
    try:
        import os
        import winreg
        key = r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as k:
            val, _ = winreg.QueryValueEx(k, "{374DE290-123F-4565-9164-39C4925E467B}")
        return Path(os.path.expandvars(val))
    except (ImportError, OSError):
        return Path.home() / "Downloads"


def load_exports(files: list[str]) -> dict[int, tuple[list[dict], Path]]:
    """map_id -> (locations, archivo). Si un mapa sale en varios archivos, gana el más reciente."""
    paths = [Path(f) for f in files] if files else [p for p in downloads_dir().glob("*.json") if p.stat().st_size < 300_000_000]
    best: dict[int, tuple[list[dict], Path, float]] = {}
    for p in paths:
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(d, dict) or not isinstance(d.get("locations"), list):
            continue
        groups: dict[int, list[dict]] = {}
        for loc in d["locations"]:
            if isinstance(loc, dict) and "map_id" in loc:
                groups.setdefault(loc["map_id"], []).append(loc)
        mt = p.stat().st_mtime
        for mid, locs in groups.items():
            if mid not in best or mt > best[mid][2]:
                best[mid] = (locs, p, mt)
    return {k: (v[0], v[1]) for k, v in best.items()}


# ---------- un juego ----------
def import_game(game_id: str, name: str | None, maps: list[tuple[str, str | None, str | None]], styles: dict,
                exports: dict, args) -> None:
    out = OUT_DIR / game_id
    out.mkdir(parents=True, exist_ok=True)
    pages = []
    for url, lid, lname in maps:
        referer = "{0.scheme}://{0.netloc}/".format(urllib.parse.urlsplit(url))
        md, html = page_data(url, referer)
        pages.append((url, referer, md, html, lid or md["map"]["slug"], lname or md["map"]["title"]))
    name = name or pages[0][2]["map"]["title"]
    print(f"{name}: {len(pages)} mapa(s)", flush=True)

    # Iconos y categorías (las de todos los mapas del juego, sin repetir)
    sizes = cut_icons(pages[0][3], out / "icons", pages[0][1])
    cats: dict[int, dict] = {}
    group_of: dict[int, tuple[str, str, str, bool]] = {}
    for _, _, md, _, _, _ in pages:
        for g in md["groups"]:
            gid, ges, on = GROUPS.get(g["title"], (slug(g["title"]), GROUP_ES.get(g["title"], g["title"]), True))
            group_of[g["id"]] = (gid, ges, g["title"], on)
            for c in g["categories"]:
                if c["id"] in cats:
                    continue
                w, h, ay = sizes.get(c["icon"], (0, 0, 0))
                cid = c["icon"] if not any(x["id"] == c["icon"] for x in cats.values()) else f"{c['icon']}-{c['id']}"
                cats[c["id"]] = {"id": cid, "name": CAT_ES.get(c["title"], c["title"]), "en": c["title"], "group": gid,
                                 "on": on, "icon": f"{c['icon']}.png" if w else "", "w": w, "h": h, "ay": ay, "z": 0}

    tile_layers: list[TileLayer] = []
    layers, markers, media = [], [], {}
    for url, referer, md, html, lid, lname in pages:
        locs, src = exports.get(md["map"]["id"], ([], None))
        print(f"  {md['map']['title']}: " + (f"{len(locs)} marcadores ({src.name})" if src else "sin marcadores exportados"), flush=True)
        cfg = md["mapConfig"]
        seeds = [(cfg["start_lat"], cfg["start_lng"])] + [(lc["latitude"], lc["longitude"]) for lc in locs]
        sets = sorted(cfg["tile_sets"], key=lambda t: t.get("order", 0))
        if args.first_style:
            sets = sets[:1]
        group = []
        for i, ts in enumerate(sets):
            sid = lid if i == 0 else f"{lid}-{slug(ts['name'])}"
            tl = TileLayer(sid, ts, out / "tiles" / sid, referer)
            tl.discover(seeds, args.workers)
            if group and tl.root() != group[0].root():
                print(f"  aviso: el estilo {ts['name']} de {lname} no coincide con el principal; se omite")
                continue
            group.append(tl)
        # zoom pedido, pero nunca por encima del que tiene de verdad cada mapa
        max_zoom = min(min(args.max_zoom, t.ts.get("tiles_max_zoom") or t.ts["max_zoom"]) if args.max_zoom
                       else t.default_max_zoom() for t in group)
        for t in group:
            t.setup(max_zoom)
        main = group[0]
        full = 256 * 2 ** main.max_k
        ox, oy = main.rx * full, main.ry * full
        n = 256 * 2 ** max_zoom

        def pt(lat: float, lng: float) -> list[float]:
            r = math.radians(max(-85.0511, min(85.0511, lat)))
            px = (lng + 180) / 360 * n - ox
            py = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n - oy
            return [round(full / 2 - py, 1), round(px - full / 2, 1)]

        x0, x1, y0, y1 = bounds_at(main.ts, max_zoom)
        bx, by = (x1 + 1) * 256 - ox, (y1 + 1) * 256 - oy
        center = pt(cfg["start_lat"], cfg["start_lng"])
        if not (0 <= center[1] + full / 2 <= bx and 0 <= full / 2 - center[0] <= by):
            center = [round(full / 2 - by / 2, 1), round(bx / 2 - full / 2, 1)]   # fuera del mapa: su centro

        for i, t in enumerate(group):
            sname = styles.get(t.ts["name"], t.ts["name"])
            # Si el mapa se llama como el juego (p. ej. rdr2map.com), en inglés es «World»: si no, repetiría el título
            mt = "World" if md["map"]["title"] == name else md["map"]["title"]
            lay = {"id": t.id, "name": lname if len(group) == 1 else f"{lname} · {sname}",
                   "en": mt if len(group) == 1 else f"{mt} · {t.ts['name']}",
                   "tiles": f"tiles/{t.id}", "ext": t.ext,
                   "geo": {"coords": full, "tile": 256, "maxK": main.max_k, "minZoom": main.min_k, "box": [bx, by], "center": center}}
            if i:
                lay["markers"] = lid
            layers.append(lay)
            tile_layers.append(t)

        for loc in locs:
            c = cats.get(loc["category_id"])
            if not c:
                continue
            o = {"id": str(loc["id"]), "c": c["id"], "l": lid, "p": pt(loc["latitude"], loc["longitude"])}
            if loc.get("title") and loc["title"] != c["en"]:
                o["n"] = loc["title"]
            if (loc.get("description") or "").strip():
                o["d"] = loc["description"].strip()
            imgs = [m for m in loc.get("media") or [] if m.get("type") == "image" and m.get("url") and m.get("file_name")]
            if imgs:
                o["img"] = [webp.webp_name(m["file_name"]) for m in imgs]
                media.update({webp.webp_name(m["file_name"]): m["url"] for m in imgs})
            markers.append(o)

    counts: dict[str, int] = {}
    per_map: dict[tuple[str, str], int] = {}
    for m in markers:
        counts[m["c"]] = counts.get(m["c"], 0) + 1
        per_map[m["c"], m["l"]] = per_map.get((m["c"], m["l"]), 0) + 1
    for (cid, _), n in per_map.items():
        if n > MANY:   # demasiados en un mismo mapa: empiezan ocultos
            next(c for c in cats.values() if c["id"] == cid)["on"] = False
    order = [v[0] for v in GROUPS.values()] + [g[0] for g in group_of.values()]
    cat_list = sorted((c for c in cats.values() if not markers or c["id"] in counts), key=lambda c: order.index(c["group"]))
    groups = []
    for gid, ges, gen, _ in sorted(group_of.values(), key=lambda g: order.index(g[0])):
        if any(c["group"] == gid for c in cat_list) and all(g["id"] != gid for g in groups):
            groups.append({"id": gid, "name": ges, "en": gen})

    def geo(lay: dict, t: TileLayer) -> dict:
        """Geometría que ve la web: hasta el último nivel completo de esa capa."""
        g = lay["geo"]
        k = max(t.done(), g["minZoom"])
        f = 2 ** (g["maxK"] - k)
        return {"size": 256 * 2 ** k, "coords": g["coords"], "tile": 256, "maxZoom": k, "minZoom": g["minZoom"],
                "box": [round(g["box"][0] / f, 1), round(g["box"][1] / f, 1)], "center": g["center"]}

    def write() -> None:
        lays = [{**{k: v for k, v in lay.items() if k != "geo"}, "map": geo(lay, t)} for lay, t in zip(layers, tile_layers)]
        data = {
            "name": name,
            "source": {"name": "Map Genie", "url": pages[0][0]},
            "map": lays[0]["map"],
            "layers": lays,
            "defaultLayer": lays[0]["id"],
            "groups": groups,
            "cats": cat_list,
            "markers": markers,
            "labels": [],
        }
        tmp = out / "map.json.part"
        tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        tmp.replace(out / "map.json")

    write()
    print(f"  {len(markers)} marcadores, {len(cat_list)} categorías, {len(layers)} capas", flush=True)

    if media and not args.no_media:
        download_media(media, out / "media", pages[0][1], args.workers)

    if not args.no_tiles:
        for k in range(min(t.min_k for t in tile_layers), max(t.max_k for t in tile_layers) + 1):
            fetch_level(tile_layers, k, args.workers)
            write()
        if any(t.done() < t.max_k for t in tile_layers):
            print("  aviso: faltan teselas (¿error de red?); relánzalo para completarlas")
    print(f"Listo: {out}", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("targets", nargs="+", help=f"juegos predefinidos ({', '.join(PRESETS)}) o URL de mapas de Map Genie")
    ap.add_argument("--id", help="carpeta en mapdata/ (con URL)")
    ap.add_argument("--name", help="nombre del juego (con URL)")
    ap.add_argument("--markers", nargs="*", default=[], help="exportaciones JSON (por defecto: las de Descargas)")
    ap.add_argument("--max-zoom", type=int, help="zoom máximo de Map Genie (por defecto, el último nivel razonable)")
    ap.add_argument("--first-style", action="store_true", help="solo el primer estilo de cada mapa")
    ap.add_argument("--workers", type=int, default=8, help="descargas simultáneas")
    ap.add_argument("--no-tiles", action="store_true", help="no descarga teselas")
    ap.add_argument("--no-media", action="store_true", help="no descarga las imágenes de los marcadores")
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")   # la consola de Windows no siempre es UTF-8

    exports = load_exports(args.markers)
    urls = [t for t in args.targets if t.startswith("http")]
    names = [t for t in args.targets if not t.startswith("http")]
    for n in names:
        if n not in PRESETS:
            sys.exit(f"Juego desconocido: {n} (predefinidos: {', '.join(PRESETS)})")
    if urls and not args.id:
        sys.exit("Con URL hay que indicar --id (carpeta en mapdata/) y, si quieres, --name")
    for n in names:
        p = PRESETS[n]
        a = argparse.Namespace(**vars(args))
        a.max_zoom = args.max_zoom or p.get("max_zoom")
        import_game(n, p["name"], p["maps"], p.get("styles", {}), exports, a)
    if urls:
        import_game(args.id, args.name, [(u, None, None) for u in urls], {}, exports, args)


if __name__ == "__main__":
    main()
