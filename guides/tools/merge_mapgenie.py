# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow"]
# ///
"""Enriquece un mapa de Zelda Dungeon (mapdata/<juego>/map.json) con los datos de Map Genie.

Se queda con lo bueno de cada uno:
  - Base: Zelda Dungeon tal cual (teselas, nombres de lugar, caminos Kolog, etiquetas, wiki y
    los mismos id de marcador, así el progreso marcado se conserva).
  - De Map Genie: descripciones y capturas, pegadas a los marcadores de Zelda Dungeon que
    emparejan (misma categoría y mismo sitio), y las categorías que Zelda Dungeon no tiene
    (poes, memorias, materiales, criaturas…), añadidas ocultas al empezar.
  - Lo que no empareja en una categoría que ya tiene Zelda Dungeon no se añade (serían duplicados).

Las coordenadas se alinean con los marcadores que tienen el mismo nombre en las dos fuentes
(santuarios, cuevas, raíces…). En TotK, Map Genie pone cielo, superficie y subsuelo apilados en
una sola imagen; se separan por los huecos entre ellos.

Uso (después de import_zeldadungeon.py, que reescribe map.json):
    uv run tools/merge_mapgenie.py totk botw
    uv run tools/merge_mapgenie.py totk --no-media
La exportación de Map Genie (window.mapData) se busca en Descargas por el id del mapa.
Se puede relanzar: antes de fusionar quita lo que añadió la vez anterior.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import import_mapgenie as mg  # noqa: E402  (red, iconos, imágenes y exportaciones)

OUT_DIR = mg.OUT_DIR

GAMES = {
    "totk": {
        "map_id": 536, "url": "https://mapgenie.io/zelda-tears-of-the-kingdom/maps/hyrule",
        "layers": ["sky", "surface", "depths"],   # de arriba abajo en la imagen de Map Genie
        # categoría de Map Genie -> categoría de Zelda Dungeon (las de igual nombre se emparejan solas)
        "map": {
            "Shrine": "santuarios", "Korok Seed": "kolog", "Dragon Tear": "lagrimas", "Talus": "petraroks",
            "Temple": "templos", "Cave": "cuevas", "Well": "pozos", "Chasm": "simas", "Settlement": "pueblos",
            "Ancient Tablet": "tablillas", "Koltin": "koltin", "Treasure Chest": "cofres",
            "Chest": "cofres", "Weapon": "cofres", "Shield": "cofres", "Arrows": "cofres", "Gem": "cofres",
            "Rupees": "cofres", "Armor": "c-armaduras",
        },
        # ya están en Zelda Dungeon de otra forma (nombres de lugar, entradas de cueva): no se añaden
        "skip": {"Area", "Landmark", "Province", "Building", "Cave Entrance"},
    },
    "botw": {
        "map_id": 446, "url": "https://mapgenie.io/zelda-breath-of-the-wild/maps/hyrule",
        "layers": ["main"],
        # (una lista: empareja con cualquiera de esas categorías; en BotW los cofres van por contenido)
        "map": {
            "Shrine": "santuarios", "Korok Seed": "kolog", "Tower": "torres", "Sheikah Tower": "torres",
            "Talus": "petraroks", "Stone Talus": "petraroks", "Settlement": "asentamientos", "Village": "pueblos",
            "Memory": "recuerdos", "Great Fairy Fountain": "hadas", "Tech Lab": "laboratorios", "Ancient Tech Lab": "laboratorios",
            "Weapon": ["c-armas-1", "c-armas-2", "c-lanzas", "c-varas", "c-arcos", "c-unicos"],
            "Shield": ["c-escudos"], "Arrow Chest": ["c-flechas"], "Arrows": ["c-flechas"],
            "Gem": ["c-gemas-raras", "c-gemas"], "Rupees": ["c-rupias-grandes", "c-rupias"],
            "Armor": ["c-ropa", "c-unicos"], "Material": ["c-materiales"],
            "Treasure Chest": ["c-gemas-raras", "c-gemas", "c-rupias-grandes", "c-rupias", "c-materiales", "c-ropa",
                               "c-unicos", "c-armas-1", "c-armas-2", "c-lanzas", "c-varas", "c-arcos", "c-flechas", "c-escudos"],
        },
        "skip": {"Area", "Landmark", "Province", "Region", "Building"},
    },
}

# Grupo de Map Genie -> grupo de Zelda Dungeon (o uno nuevo: id, nombre es)
GROUP_MAP = {
    "Locations": "lugares", "Collectibles": "colec", "Services": "servicios", "Loot": "cofres",
    "Treasure": "cofres", "Quests": "misiones", "Enemies": "jefes", "Other": "otros",
}
NEW_GROUPS = {"Ore Deposits": ("vetas", "Vetas de mineral"), "Materials": ("materiales", "Materiales"),
              "Creatures": ("criaturas", "Criaturas")}

norm = lambda s: re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()  # noqa: E731


def merc(lat: float, lng: float) -> tuple[float, float]:
    """Mercator a píxeles de mundo con zoom 0 (256 px)."""
    r = math.radians(max(-85.0511, min(85.0511, lat)))
    return (lng + 180) / 360 * 256, (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 256


def fit(pairs: list[tuple[float, float]]) -> tuple[float, float]:
    """Recta por mínimos cuadrados: y = a·x + b."""
    n = len(pairs)
    sx = sum(p[0] for p in pairs); sy = sum(p[1] for p in pairs)
    sxx = sum(p[0] ** 2 for p in pairs); sxy = sum(p[0] * p[1] for p in pairs)
    a = (n * sxy - sx * sy) / (n * sxx - sx * sx)
    return a, (sy - a * sx) / n


def strip_previous(data: dict) -> None:
    data["markers"] = [m for m in data["markers"] if not str(m["id"]).startswith("mg:")]
    for m in data["markers"]:
        for k in ("d", "img"):
            m.pop(k, None)
    data["cats"] = [c for c in data["cats"] if not c.get("mg")]
    data["groups"] = [g for g in data["groups"] if not g.get("mg")]


def merge(game: str, args) -> None:
    cfg = GAMES[game]
    path = OUT_DIR / game / "map.json"
    if not path.exists():
        sys.exit(f"No existe {path}: genera antes el mapa con import_zeldadungeon.py")
    data = json.loads(path.read_text(encoding="utf-8"))
    strip_previous(data)

    found = mg.load_exports(args.markers).get(cfg["map_id"])
    if not found:
        sys.exit(f"{game}: no encuentro la exportación de Map Genie (mapa {cfg['map_id']}) en Descargas")
    locs, src = found
    print(f"{data['name']}: {len(locs)} marcadores de Map Genie ({src.name})")
    md, html = mg.page_data(cfg["url"], "https://mapgenie.io/")
    mcats = {c["id"]: c for g in md["groups"] for c in g["categories"]}
    mgroup = {g["id"]: g["title"] for g in md["groups"]}

    # 1) Capa de cada marcador de Map Genie: bandas separadas por los huecos más grandes en latitud
    layers = cfg["layers"]
    cuts = []
    if len(layers) > 1:
        lats = sorted(lc["latitude"] for lc in locs)
        gaps = sorted(((lats[i] - lats[i - 1], (lats[i] + lats[i - 1]) / 2) for i in range(1, len(lats))), reverse=True)
        cuts = sorted((g[1] for g in gaps[: len(layers) - 1]), reverse=True)
    layer_of = lambda lat: layers[sum(lat < c for c in cuts)]  # noqa: E731

    # 2) Alineación por capa con los nombres únicos que coinciden en las dos fuentes
    zd_by_layer: dict[str, list[dict]] = {}
    for m in data["markers"]:
        zd_by_layer.setdefault(m["l"], []).append(m)
    tf: dict[str, tuple] = {}
    for lay in layers:
        zmap: dict[str, list[dict]] = {}
        for m in zd_by_layer.get(lay, []):
            if m.get("n"):
                zmap.setdefault(norm(m["n"]), []).append(m)
        gmap: dict[str, list[dict]] = {}
        for lc in locs:
            if layer_of(lc["latitude"]) == lay:
                gmap.setdefault(norm(lc["title"]), []).append(lc)
        pairs = [(merc(gmap[k][0]["latitude"], gmap[k][0]["longitude"]), zmap[k][0]["p"])
                 for k in gmap if k in zmap and len(gmap[k]) == 1 and len(zmap[k]) == 1]
        for _ in range(3):   # se ajusta, se quitan los que se alejan mucho y se vuelve a ajustar
            if len(pairs) < 6:
                break
            ax, bx = fit([(g[0], z[1]) for g, z in pairs])
            ay, by = fit([(g[1], z[0]) for g, z in pairs])
            res = [math.hypot(ax * g[0] + bx - z[1], ay * g[1] + by - z[0]) for g, z in pairs]
            med = statistics.median(res)
            pairs = [p for p, r in zip(pairs, res) if r <= max(4 * med, 1e-9)]
        if len(pairs) < 6:
            sys.exit(f"{game}/{lay}: muy pocos nombres en común ({len(pairs)}) para alinear")
        tf[lay] = (ax, bx, ay, by, med)
        print(f"  {lay}: alineado con {len(pairs)} puntos, error típico {med:.1f}")

    def to_zd(lc: dict) -> tuple[str, list[float]]:
        lay = layer_of(lc["latitude"])
        ax, bx, ay, by, _ = tf[lay]
        x, y = merc(lc["latitude"], lc["longitude"])
        return lay, [round(ay * y + by, 1), round(ax * x + bx, 1)]

    # 3) Categorías: emparejadas con Zelda Dungeon, omitidas o nuevas
    zd_cats = {c["id"]: c for c in data["cats"]}
    by_en = {norm(c.get("en")): c["id"] for c in data["cats"]} | {norm(c.get("src")): c["id"] for c in data["cats"] if c.get("src")}
    target: dict[int, tuple[str, ...]] = {}   # categoría de Map Genie -> categorías de Zelda Dungeon con las que empareja
    for cid, c in mcats.items():
        if c["title"] in cfg["skip"]:
            continue
        t = cfg["map"].get(c["title"]) or by_en.get(norm(c["title"]))
        t = tuple(x for x in ([t] if isinstance(t, str) else t or []) if x in zd_cats)
        if t:
            target[cid] = t
        elif c["title"] in cfg["map"]:
            cfg["skip"].add(c["title"])   # emparejaba con algo que este mapa no tiene: ni se fusiona ni se añade

    # 4) Emparejar por cercanía (uno a uno, de más cerca a más lejos) y pegar descripción e imágenes
    media: dict[str, str] = {}

    def extra(o: dict, lc: dict) -> None:
        if (lc.get("description") or "").strip():
            o["d"] = lc["description"].strip()
        imgs = [m for m in lc.get("media") or [] if m.get("type") == "image" and m.get("url") and m.get("file_name")]
        if imgs:   # en WebP, como las descarga mg.download_media
            o["img"] = [mg.webp.webp_name(m["file_name"]) for m in imgs]
            media.update({mg.webp.webp_name(m["file_name"]): m["url"] for m in imgs})

    groups: dict[tuple[int, str], list] = {}   # (categoría de Map Genie, capa) -> [(marcador, punto)]
    for lc in locs:
        if lc["category_id"] in target:
            lay, p = to_zd(lc)
            groups.setdefault((lc["category_id"], lay), []).append((lc, p))
    taken: set[str] = set()   # marcadores de Zelda Dungeon ya emparejados (un marcador, una pareja)
    stats: dict[str, list[int]] = {}
    for (mcid, lay), gs in sorted(groups.items(), key=lambda e: len(target[e[0][0]])):   # primero las más concretas
        tset = set(target[mcid])
        zs = [m for m in zd_by_layer.get(lay, []) if m["c"] in tset and m["id"] not in taken]
        used_g, used_z = set(), set()
        # Primero por nombre (único en los dos lados), aunque estén lejos: cada fuente pone el punto
        # de un santuario o templo en un sitio algo distinto (entrada, centro…)
        gname: dict[str, list[int]] = {}
        zname: dict[str, list[int]] = {}
        for i, (lc, _) in enumerate(gs):
            if lc.get("title") and norm(lc["title"]) != norm(mcats.get(lc["category_id"], {}).get("title")):
                gname.setdefault(norm(lc["title"]), []).append(i)
        for j, z in enumerate(zs):
            if z.get("n"):
                zname.setdefault(norm(z["n"]), []).append(j)
        for k, ii in gname.items():
            if len(ii) == 1 and len(zname.get(k, [])) == 1:
                i, j = ii[0], zname[k][0]
                used_g.add(i); used_z.add(j)
                extra(zs[j], gs[i][0])
        # Después, el resto por cercanía
        thr = max(6 * tf[lay][4], 12)
        cand = []
        for i, (lc, p) in enumerate(gs):
            if i in used_g:
                continue
            for j, z in enumerate(zs):
                if j in used_z:
                    continue
                d = math.hypot(p[0] - z["p"][0], p[1] - z["p"][1])
                if d <= thr:
                    cand.append((d, i, j))
        cand.sort()
        for d, i, j in cand:
            if i in used_g or j in used_z:
                continue
            used_g.add(i); used_z.add(j)
            extra(zs[j], gs[i][0])
        taken.update(zs[j]["id"] for j in used_z)
        s = stats.setdefault(mcats[mcid]["title"], [0, 0])
        s[0] += len(used_g); s[1] += len(gs)

    # 5) Categorías nuevas (solo Map Genie): iconos de su sprite, ocultas al empezar
    sizes = mg.cut_icons(html, OUT_DIR / game / "icons" / "mg", "https://mapgenie.io/")
    known_groups = {g["id"] for g in data["groups"]}
    new_cats: dict[int, dict] = {}
    added = 0
    for lc in locs:
        cid = lc["category_id"]
        c = mcats.get(cid)
        if not c or c["title"] in cfg["skip"] or target.get(cid):
            continue
        if cid not in new_cats:
            gtitle = mgroup.get(c["group_id"], "Other")
            gid = GROUP_MAP.get(gtitle)
            if gid not in known_groups:
                gid, gname = NEW_GROUPS.get(gtitle, (mg.slug(gtitle), mg.GROUP_ES.get(gtitle, gtitle)))
                if gid not in known_groups:
                    data["groups"].append({"id": gid, "name": gname, "en": gtitle, "mg": True})
                    known_groups.add(gid)
            w, h, ay = sizes.get(c["icon"], (0, 0, 0))
            new_cats[cid] = {"id": f"mg-{c['icon']}-{cid}", "name": mg.CAT_ES.get(c["title"], c["title"]), "en": c["title"],
                             "group": gid, "on": False, "icon": f"mg/{c['icon']}.png" if w else "", "w": w, "h": h,
                             "ay": ay, "z": 0, "mg": True}
            data["cats"].append(new_cats[cid])
        lay, p = to_zd(lc)
        o = {"id": f"mg:{lc['id']}", "c": new_cats[cid]["id"], "l": lay, "p": p}
        if lc.get("title") and lc["title"] != c["title"]:
            o["n"] = lc["title"]
        extra(o, lc)
        data["markers"].append(o)
        added += 1

    # Orden del panel: las categorías nuevas detrás de las de su grupo
    order = [g["id"] for g in data["groups"]]
    data["cats"].sort(key=lambda c: (order.index(c["group"]) if c["group"] in order else 99, bool(c.get("mg"))))
    src_note = data.get("source", {})
    data["source"] = {**src_note, "extra": {"name": "Map Genie", "url": cfg["url"]}}

    tmp = path.with_suffix(".json.part")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)

    tot_m = sum(s[0] for s in stats.values())
    print(f"  descripciones/capturas pegadas a {tot_m} marcadores de Zelda Dungeon:")
    print("    (categoría de Map Genie: emparejados/total) " + ", ".join(f"{t} {s[0]}/{s[1]}" for t, s in sorted(stats.items(), key=lambda e: -e[1][1])))
    print(f"  {added} marcadores nuevos en {len(new_cats)} categorías solo de Map Genie (ocultas al empezar)")
    if media and not args.no_media:
        mg.download_media(media, OUT_DIR / game / "media", "https://mapgenie.io/", args.workers)
    print(f"Listo: {path}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("games", nargs="+", choices=list(GAMES))
    ap.add_argument("--markers", nargs="*", default=[], help="exportaciones JSON (por defecto: las de Descargas)")
    ap.add_argument("--no-media", action="store_true", help="no descarga las capturas")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    for g in args.games:
        merge(g, args)


if __name__ == "__main__":
    main()
