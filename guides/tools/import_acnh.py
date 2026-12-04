# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow"]
# ///
"""Genera pages/animal-crossing/data.json (y las imágenes en pages/animal-crossing/img/) con los datos de Animal Crossing: New Horizons.

Fuente: el paquete npm «animal-crossing» (datos de la comunidad sacados del juego, versión 2.0, con los nombres
oficiales en cada idioma). Se descarga de registry.npmjs.org y solo se guarda lo que usa la página. Las imágenes se bajan
de acnhcdn.com una vez (las que ya están no se vuelven a bajar), reducidas a 96 px como mucho y en WebP.

Uso:
    uv run tools/import_acnh.py
"""

from __future__ import annotations

import io
import json
import sys
import tarfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

BASE_DIR = Path(__file__).resolve().parent.parent
OUT = BASE_DIR / "pages" / "animal-crossing" / "data.json"
IMG = OUT.parent / "img"
SIZE = 96   # lado máximo de las imágenes (se ven a 36 px; así siguen nítidas en pantallas de alta densidad)
VERSION = "8.2.0"
URL = f"https://registry.npmjs.org/animal-crossing/-/animal-crossing-{VERSION}.tgz"


def load() -> dict[str, list]:
    with urllib.request.urlopen(URL, timeout=120) as r:
        raw = r.read()
    out = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tar:
        for m in tar.getmembers():
            if m.isfile() and m.name.startswith("package/lib/data/") and m.name.endswith(".json"):
                out[Path(m.name).stem] = json.load(tar.extractfile(m))
    return out


def es(x: dict, key: str = "translations") -> str:
    t = x.get(key) or {}
    return t.get("eUes") or t.get("uSes") or x.get("name", "")


def hemi(x: dict, h: str) -> dict:
    d = (x.get("hemispheres") or {}).get(h) or {}
    return {"m": d.get("monthsArray") or [], "h": d.get("timeArray") or []}


IMAGES: dict[str, str] = {}   # ruta local (img/<tipo>/<id>.png) -> url


def img(kind: str, ident, url) -> str | None:
    if not url or not str(url).startswith("http"):
        return None
    path = f"img/{kind}/{ident}.webp"
    IMAGES[path] = url
    return path


def fetch_images() -> None:
    todo = [(p, u) for p, u in IMAGES.items() if not (OUT.parent / p).exists()]
    def get(job):
        path, url = job
        dest = OUT.parent / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        for _ in range(3):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=30) as r:
                    im = Image.open(io.BytesIO(r.read()))
                im = im.convert("RGBA")
                im.thumbnail((SIZE, SIZE), Image.LANCZOS)
                tmp = dest.with_suffix(".part")
                im.save(tmp, "WEBP", quality=85, method=6)
                tmp.replace(dest)
                return True
            except OSError:
                continue
        return False
    with ThreadPoolExecutor(8) as ex:
        ok = sum(ex.map(get, todo))
    print(f"imágenes: {ok} nuevas de {len(todo)} pendientes ({len(IMAGES)} en total)")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    d = load()
    items = d["Items"]
    sheet = lambda name: [x for x in items if x["sourceSheet"] == name]  # noqa: E731

    creatures = {}
    for key, src in (("fish", "Fish"), ("bugs", "Insects"), ("sea", "Sea Creatures")):
        creatures[key] = [{
            "id": int(x["internalId"]), "num": int(x["num"]), "es": es(x), "en": x["name"], "sell": int(x["sell"]),
            "where": x.get("whereHow"), "shadow": x.get("shadow"), "speed": x.get("movementSpeed"),
            "n": hemi(x, "north"), "s": hemi(x, "south"), "img": img(key, x["internalId"], x.get("iconImage")),
        } for x in d["Creatures"] if x["sourceSheet"] == src]
        creatures[key].sort(key=lambda c: c["num"])

    fossils = [{"id": int(x["internalId"]), "es": es(x), "en": x["name"], "group": x.get("fossilGroup") or x["name"],
                "img": img("fossils", x["internalId"], x.get("image"))} for x in sheet("Fossils")]
    art = [{"id": int(x["internalId"]), "es": es(x), "en": x["name"], "title": x.get("realArtworkTitle"), "artist": x.get("artist"),
            "img": img("art", x["internalId"], x.get("image"))}
           for x in sheet("Artwork") if x.get("genuine")]
    villagers = [{"id": x["filename"], "es": es(x), "en": x["name"], "species": x["species"], "pers": x["personality"],
                  "bday": x.get("birthday"), "img": img("villagers", x["filename"], x.get("iconImage"))} for x in d["Villagers"]]
    recipes = [{"id": int(x["internalId"]), "es": es(x), "en": x["name"], "cat": x["category"],
                "src": (x.get("source") or [""])[0], "event": x.get("seasonEvent"),
                "img": img("recipes", x["internalId"], x.get("image"))} for x in d["Recipes"]]
    music = [{"id": int(x["internalId"]), "es": es(x), "en": x["name"], "hidden": x.get("source") == ["K.K. concert"],
              "img": img("music", x["internalId"], x.get("albumImage"))} for x in sheet("Music")]
    gyroids = [{"id": int(x["translations"]["id"]), "es": es(x), "en": x["name"],
                "img": img("gyroids", x["translations"]["id"], ((x.get("variations") or [{}])[0]).get("image"))} for x in sheet("Gyroids")]
    reactions = [{"id": x["iconFilename"], "es": es(x), "en": x["name"], "src": (x.get("source") or [""])[0],
                  "img": img("reactions", x["iconFilename"], x.get("image"))} for x in d["Reactions"]]
    miles = [{"id": x["internalName"], "en": x["name"], "desc": x.get("achievementCriteria"), "cat": x["internalCategory"],
              "tiers": int(x["numOfTiers"]), "req": [t.get("required") for t in (x.get("tiers") or {}).values()]}
             for x in d["Achievements"]]

    data = {"source": f"animal-crossing@{VERSION} (npm)", **creatures, "fossils": fossils, "art": art, "villagers": villagers,
            "recipes": recipes, "music": music, "gyroids": gyroids, "reactions": reactions, "miles": miles}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    fetch_images()
    print(f"{OUT}: " + ", ".join(f"{k} {len(v)}" for k, v in data.items() if isinstance(v, list)))


if __name__ == "__main__":
    main()
