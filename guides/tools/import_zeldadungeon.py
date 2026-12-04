# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow"]
# ///
"""Importa los mapas interactivos de Zelda Dungeon (BotW y TotK) a mapdata/.

Fuente: https://github.com/zeldadungeon/maps (teselas, iconos y marcadores).
Copia las teselas (pasándolas a WebP) y los iconos, y convierte los marcadores a mapdata/<juego>/map.json,
el formato que lee static/map.js. Los datos son de Zelda Dungeon: solo para uso local.

Uso:
    uv run tools/import_zeldadungeon.py                 # descarga el repo (git) y lo importa
    uv run tools/import_zeldadungeon.py --src <carpeta> # usa un clon ya descargado
    uv run tools/import_zeldadungeon.py --games totk    # solo un juego
    uv run tools/import_zeldadungeon.py --src <carpeta> --no-tiles   # solo map.json

Reescribe map.json desde cero: si se había fusionado con Map Genie, vuelve a lanzar después
    uv run tools/merge_mapgenie.py botw totk
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import webp  # noqa: E402  (tools/webp.py: las teselas se guardan en WebP)

BASE_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = BASE_DIR / "mapdata"
REPO = "https://github.com/zeldadungeon/maps.git"
WIKI = "https://www.zeldadungeon.net/wiki/"

GROUPS = [
    ("colec", "Coleccionables", "Collectibles"),
    ("lugares", "Lugares", "Locations"),
    ("cofres", "Cofres", "Chests"),
    ("misiones", "Misiones", "Quests"),
    ("jefes", "Jefes y enemigos", "Bosses and enemies"),
    ("servicios", "Servicios", "Services"),
    ("otros", "Otros", "Other"),
]

# Nombre de categoría en Zelda Dungeon -> (id, nombre, grupo, visible al empezar)
CATS = {
    "botw": {
        "Korok Seed": ("kolog", "Semillas Kolog", "colec", True),
        "Shrine": ("santuarios", "Santuarios", "lugares", True),
        "Sheikah Tower": ("torres", "Torres sheikah", "lugares", True),
        "Memory": ("recuerdos", "Recuerdos", "colec", True),
        "Great Fairy": ("hadas", "Grandes Hadas", "lugares", True),
        "Tech Lab": ("laboratorios", "Laboratorios", "lugares", True),
        "Stable": ("postas", "Postas", "lugares", True),
        "Village": ("pueblos", "Pueblos", "lugares", True),
        "Settlement": ("asentamientos", "Asentamientos", "lugares", False),
        "Goddess Statue": ("estatuas", "Estatuas de la Diosa", "lugares", False),
        "Cooking Pot": ("ollas", "Ollas", "servicios", False),
        "Raft": ("balsas", "Balsas", "otros", False),
        "Stone Talus": ("petraroks", "Petraroks", "jefes", False),
        "Hinox": ("hinox", "Hinox", "jefes", False),
        "Molduga": ("moldoras", "Moldoras", "jefes", False),
        "Lynel": ("centaleones", "Centaleones", "jefes", False),
        "Guardian": ("guardianes", "Guardianes", "jefes", False),
        "Main Quest": ("principales", "Misiones principales", "misiones", False),
        "Shrine Quest": ("desafios", "Desafíos de santuario", "misiones", False),
        "Side Quest": ("secundarias", "Misiones secundarias", "misiones", False),
        "Quest Objective": ("objetivos", "Objetivos de misión", "misiones", False),
        "Inn": ("posadas", "Posadas", "servicios", False),
        "General Store": ("tiendas", "Tiendas", "servicios", False),
        "Armor Shop": ("ropa", "Tiendas de ropa", "servicios", False),
        "Dye Shop": ("tinte", "Tintorería", "servicios", False),
        "Jewelry Shop": ("joyeria", "Joyería", "servicios", False),
        "Rare gems": ("c-gemas-raras", "Gemas raras", "cofres", False),
        "Common gems": ("c-gemas", "Gemas comunes", "cofres", False),
        "Big rupees": ("c-rupias-grandes", "Rupias grandes", "cofres", False),
        "Small rupees": ("c-rupias", "Rupias pequeñas", "cofres", False),
        "Materials": ("c-materiales", "Materiales", "cofres", False),
        "Clothing": ("c-ropa", "Ropa", "cofres", False),
        "Uniques": ("c-unicos", "Objetos únicos", "cofres", False),
        "One-handed weapons": ("c-armas-1", "Armas a una mano", "cofres", False),
        "Two-handed weapons": ("c-armas-2", "Armas a dos manos", "cofres", False),
        "Spears": ("c-lanzas", "Lanzas", "cofres", False),
        "Rods": ("c-varas", "Varas", "cofres", False),
        "Bows": ("c-arcos", "Arcos", "cofres", False),
        "Arrows": ("c-flechas", "Flechas", "cofres", False),
        "Shields": ("c-escudos", "Escudos", "cofres", False),
    },
    "totk": {
        "Korok Seed": ("kolog", "Semillas Kolog", "colec", True),
        "Shrine of Light": ("santuarios", "Santuarios", "lugares", True),
        "Lightroot": ("raices", "Raíces de luz", "lugares", True),
        "Skyview Tower": ("torres", "Torres de observación", "lugares", True),
        "Dungeon": ("templos", "Templos", "lugares", True),
        "Cave": ("cuevas", "Cuevas", "lugares", True),
        "Well": ("pozos", "Pozos", "lugares", True),
        "Chasm": ("simas", "Simas", "lugares", True),
        "Great Fairy": ("hadas", "Grandes Hadas", "lugares", True),
        "Tech Lab": ("laboratorios", "Laboratorios", "lugares", False),
        "Stable": ("postas", "Postas", "lugares", True),
        "Village": ("pueblos", "Pueblos", "lugares", True),
        "Other Travel Gate": ("viaje", "Otros puntos de viaje", "lugares", False),
        "Ascend Point": ("ascenso", "Puntos de ascenso", "lugares", False),
        "Goddess Statue": ("estatuas", "Estatuas de la Diosa", "lugares", False),
        "Cherry Tree": ("cerezos", "Cerezos", "lugares", False),
        "Dragon's Tear": ("lagrimas", "Lágrimas del dragón", "colec", True),
        "Sage's Will": ("sabios", "Voluntades de sabio", "colec", True),
        "Old Map": ("mapas", "Mapas antiguos", "colec", True),
        "Yiga Schematic": ("yiga", "Planos del clan Yiga", "colec", True),
        "Stone Tablet": ("tablillas", "Tablillas de piedra", "colec", False),
        "Hudson Sign": ("carteles", "Carteles de Karid", "colec", False),
        "Koltin Balloon": ("koltin", "Globos de Koltin", "colec", False),
        "Device Dispenser": ("dispensadores", "Dispensadores zonnan", "otros", False),
        "Large Zonaite Deposit": ("zonnanita", "Vetas grandes de zonnanita", "otros", False),
        "Treasure Chest": ("cofres", "Cofres", "cofres", False),
        "Armor": ("c-armaduras", "Armaduras", "cofres", True),
        "Unique Weapon": ("c-armas", "Armas únicas", "cofres", False),
        "Hinox": ("hinox", "Hinox", "jefes", False),
        "Stone Talus": ("petraroks", "Petraroks", "jefes", False),
        "Gleeok": ("grioks", "Grioks", "jefes", False),
        "Molduga": ("moldoras", "Moldoras", "jefes", False),
        "Lynel": ("centaleones", "Centaleones", "jefes", False),
        "Frox": ("gomugomas", "Gomugomas", "jefes", False),
        "Flux Construct": ("colgaroks", "Colgaroks", "jefes", False),
        "Dungeon Boss": ("jefes-templo", "Jefes de templo", "jefes", False),
        "Gloom Spawn": ("penumbra", "Manos de penumbra", "jefes", False),
        "Cooking Pot": ("ollas", "Ollas", "servicios", False),
        "Inn": ("posadas", "Posadas", "servicios", False),
        "General Store": ("tiendas", "Tiendas", "servicios", False),
        "Armor Shop": ("ropa", "Tiendas de ropa", "servicios", False),
        "Other Shops": ("otras-tiendas", "Otras tiendas", "servicios", False),
        "Bargainer Statue": ("trueque", "Estatuas del trueque", "servicios", False),
    },
}

# Categorías que son nombres de lugar (se dibujan como texto, no se marcan)
LABEL_CATS = {"Region", "Subregion", "Landmark", "Location"}
# Archivos de objetos sueltos (animales, materiales, enemigos): miles de puntos, de momento no
SKIP_FILES = {"creatures.json", "materials.json", "monsters.json", "migrate.json"}

GAMES = {
    "botw": {
        "name": "Breath of the Wild",
        "map": {"size": 24000, "coords": 24000, "tile": 750, "center": [-3750, -1900]},
        "layers": [("main", "Hyrule", "Hyrule", "tiles", "markers")],
    },
    "totk": {
        "name": "Tears of the Kingdom",
        "map": {"size": 36096, "coords": 12032, "tile": 564, "center": [101, -255]},
        "layers": [
            ("sky", "Cielo", "Sky", "tiles/sky", "markers/sky"),
            ("surface", "Superficie", "Surface", "tiles/surface", "markers/surface"),
            ("depths", "Subsuelo", "Depths", "tiles/depths", "markers/depths"),
        ],
        "default": "surface",
    },
}


def r(v: float) -> float:
    return round(float(v), 1)


def pt(p) -> list[float]:
    return [r(p[0]), r(p[1])]


def fetch_repo(dest: Path) -> Path:
    print("Descargando el repo de Zelda Dungeon (solo BotW y TotK)…")
    subprocess.run(["git", "clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", REPO, str(dest)], check=True)
    subprocess.run(["git", "-C", str(dest), "sparse-checkout", "set", "public/botw", "public/totk"], check=True)
    return dest


def convert(game: str, src: Path) -> dict:
    cfg = GAMES[game]
    names = CATS[game]
    pub = src / "public" / game
    cats: dict[str, dict] = {}
    markers: list[dict] = []
    labels: list[dict] = []
    unknown: set[str] = set()

    for layer_id, _, _, _, mdir in cfg["layers"]:
        for f in sorted((pub / mdir).glob("*.json")):
            if f.name in SKIP_FILES:
                continue
            data = json.loads(f.read_text(encoding="utf-8"))
            if not isinstance(data, list):
                continue
            for cat in data:
                if not isinstance(cat, dict) or "layers" not in cat:
                    continue
                cname = cat["name"]
                if cname in LABEL_CATS:
                    for lay in cat["layers"]:
                        z = [lay.get("minZoom", 0), lay.get("maxZoom", 99)]
                        for m in lay["markers"]:
                            if m.get("name"):
                                labels.append({"l": layer_id, "p": pt(m["coords"]), "n": m["name"], "z": z})
                    continue
                # BotW: semillas por región y cofres por tipo comparten nombre de archivo
                key = "Korok Seed" if f.name == "seeds.json" else cname
                if key not in names:
                    unknown.add(key)
                    cid, es, group, on = key.lower().replace(" ", "-"), key, "otros", False
                else:
                    cid, es, group, on = names[key]
                for lay in cat["layers"]:
                    icon = lay.get("icon") or {}
                    c = cats.get(cid)
                    if c is None:
                        c = cats[cid] = {"id": cid, "name": es, "en": key, "group": group, "on": on,
                                         "icon": icon.get("url", ""), "w": icon.get("width", 24), "h": icon.get("height", 24),
                                         "z": lay.get("minZoom", 0), "src": cname}
                    c["z"] = min(c["z"], lay.get("minZoom", 0))
                    if group == "misiones":  # Zelda Dungeon las esconde hasta mucho zoom; aquí van apagadas, así que al encenderlas se ven ya
                        c["z"] = 0
                    for m in lay["markers"]:
                        coords = m["coords"]
                        path = m.get("path")
                        if coords and isinstance(coords[0], list):  # semillas de BotW: [punto, (camino…)]
                            path = coords if len(coords) > 1 else None
                            coords = coords[0]
                        o = {"id": m["id"], "c": cid, "l": layer_id, "p": pt(coords)}
                        if m.get("name"):
                            o["n"] = m["name"]
                        if m.get("link"):
                            o["k"] = m["link"]
                        if m.get("loc"):
                            o["loc"] = m["loc"]
                        if "elv" in m:
                            o["e"] = round(m["elv"])
                        if path:
                            o["path"] = [pt(q) for q in path]
                        if m.get("tags"):
                            o["t"] = m["tags"]
                        if icon.get("url") and icon["url"] != c["icon"]:
                            o["i"] = [icon["url"], icon.get("width", 24), icon.get("height", 24)]
                        if cid == "kolog" and "x2" in (lay.get("name") or ""):
                            o["w"] = 2  # dos semillas en el mismo sitio
                        markers.append(o)

    ids = [m["id"] for m in markers]
    if len(ids) != len(set(ids)):
        sys.exit(f"{game}: hay identificadores repetidos; revisa la conversión")
    if unknown:
        print(f"  {game}: categorías sin traducir (van a «Otros»): {', '.join(sorted(unknown))}")

    order = list(names.values())
    rank = {v[0]: i for i, v in enumerate(order)}
    m = cfg["map"]
    max_zoom = round(math.log2(m["size"] / m["tile"]))
    return {
        "name": cfg["name"],
        "source": {"name": "Zelda Dungeon", "url": "https://www.zeldadungeon.net/", "wiki": WIKI},
        "map": {**m, "maxZoom": max_zoom},
        "layers": [{"id": i, "name": n, "en": en, "tiles": t, "ext": "webp"} for i, n, en, t, _ in cfg["layers"]],
        "defaultLayer": cfg.get("default", cfg["layers"][0][0]),
        "groups": [{"id": g, "name": n, "en": en} for g, n, en in GROUPS if any(c["group"] == g for c in cats.values())],
        "cats": sorted(cats.values(), key=lambda c: rank.get(c["id"], 999)),
        "markers": markers,
        "labels": labels,
    }


def import_game(game: str, src: Path, tiles: bool = True) -> None:
    pub = src / "public" / game
    if not pub.is_dir():
        sys.exit(f"No encuentro {pub}")
    out = OUT_DIR / game
    print(f"{GAMES[game]['name']}:")
    data = convert(game, src)
    out.mkdir(parents=True, exist_ok=True)
    for sub in ("tiles", "icons") if tiles else ():
        print(f"  copiando {sub}…")
        if (out / sub).exists():
            shutil.rmtree(out / sub)
        shutil.copytree(pub / sub, out / sub)
    if tiles:
        print("  pasando las teselas a WebP…")
        webp.convert_folder(out / "tiles")
    (out / "map.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    counts: dict[str, int] = {}
    for mk in data["markers"]:
        counts[mk["c"]] = counts.get(mk["c"], 0) + mk.get("w", 1)
    print(f"  {len(data['markers'])} marcadores, {len(data['labels'])} nombres de lugar, {len(data['cats'])} categorías")
    print("  " + ", ".join(f"{c['name']} {counts[c['id']]}" for c in data["cats"][:8]) + "…")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--src", help="Clon ya descargado de zeldadungeon/maps")
    ap.add_argument("--games", nargs="+", default=list(GAMES), choices=list(GAMES))
    ap.add_argument("--no-tiles", action="store_true", help="Solo regenera map.json (no copia teselas ni iconos)")
    args = ap.parse_args()
    if args.src:
        src = Path(args.src).resolve()
        for g in args.games:
            import_game(g, src, not args.no_tiles)
    else:
        with tempfile.TemporaryDirectory() as tmp:
            src = fetch_repo(Path(tmp) / "zdmaps")
            for g in args.games:
                import_game(g, src, not args.no_tiles)
    print(f"Listo: {OUT_DIR}")


if __name__ == "__main__":
    main()
