# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow"]
# ///
"""Pasa a WebP las teselas y las fotos de los mapas (mapdata/<juego>/), y ajusta su map.json.

Las teselas quedan del mismo tamaño; las fotos de los marcadores, como mucho de 1600 px por lado. A la vista son
iguales y ocupan en torno a un 70-90 % menos (en el disco y al enviarlas). Los iconos se quedan en PNG: son pocos y
pequeños.

Uso:
    uv run tools/webp.py                          # todos los juegos
    uv run tools/webp.py rdr2 totk                # solo esos
    uv run tools/webp.py --borrar-originales      # además borra los JPG/PNG que ya tienen su WebP

Sin --borrar-originales no borra nada: convierte, cambia map.json para que la web use los WebP y deja los originales
al lado, para poder comprobarlo antes. Se puede interrumpir y relanzar: lo ya convertido no se repite.

Los importadores (import_mapgenie.py, import_zeldadungeon.py, merge_mapgenie.py) ya guardan en WebP con estas mismas
funciones.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image

OUT_DIR = Path(__file__).resolve().parent.parent / "mapdata"
QUALITY = 80                         # como un JPG de buena calidad: sin diferencias visibles en teselas ni fotos
MEDIA_MAX_SIDE = 1600                # las fotos se ven en un visor a pantalla completa: más es tamaño sin ganancia
SOURCE_EXTS = {".jpg", ".jpeg", ".png"}


def encode(src: bytes | str | Path, max_side: int | None = None) -> bytes:
    """La imagen (bytes o ruta) en WebP. Conserva la transparencia si la tiene."""
    im = Image.open(io.BytesIO(src) if isinstance(src, bytes) else src)
    im.load()
    if im.mode not in ("RGB", "RGBA"):
        alpha = "A" in im.getbands() or "transparency" in im.info
        im = im.convert("RGBA" if alpha else "RGB")
    if max_side and max(im.size) > max_side:
        im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=QUALITY, method=4)
    return buf.getvalue()


def webp_name(name: str) -> str:
    """El nombre que tiene (o tendrá) un archivo una vez convertido: «foto.jpg» → «foto.webp»."""
    p = Path(name)
    return str(p.with_suffix(".webp")) if p.suffix.lower() in SOURCE_EXTS else name


def write_file(dest: Path, data: bytes) -> None:
    """Escribe sin dejar nunca un archivo a medias (si se interrumpe, queda el .part, que se repite)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    tmp.write_bytes(data)
    tmp.replace(dest)


def _convert(job: tuple[str, int | None]) -> tuple[int, int, str]:
    """En un proceso aparte: convierte un archivo. Devuelve (bytes antes, bytes después, error)."""
    path, max_side = Path(job[0]), job[1]
    dest = path.with_suffix(".webp")
    before = path.stat().st_size
    if dest.exists() and dest.stat().st_size:
        return before, dest.stat().st_size, ""
    try:
        data = encode(path, max_side)
        write_file(dest, data)
        return before, len(data), ""
    except Exception as e:   # una imagen rota no para el resto; se cuenta y no se borra su original
        return before, 0, f"{path}: {e}"


def originals(folder: Path) -> list[Path]:
    if not folder.is_dir():
        return []
    return [Path(d) / f for d, _, files in os.walk(folder) for f in files if Path(f).suffix.lower() in SOURCE_EXTS]


def convert_folder(folder: Path, max_side: int | None = None) -> None:
    """Convierte (en paralelo) todos los JPG/PNG de una carpeta y borra los originales que ya tienen su WebP."""
    files = originals(folder)
    if not files:
        return
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 1)) as pool:
        errors = [err for _, _, err in pool.map(_convert, [(str(p), max_side) for p in files], chunksize=64) if err]
    for p in files:
        if p.with_suffix(".webp").exists():
            p.unlink()
    if errors:
        print(f"  {len(errors)} imágenes no se pudieron convertir (se quedan como estaban):", *errors[:5], sep="\n    ")


def convert_game(game: Path, pool: ProcessPoolExecutor, delete: bool) -> bool:
    """Convierte un juego. True si todo fue bien (map.json ya usa los WebP)."""
    t0 = time.time()
    tiles, media = originals(game / "tiles"), originals(game / "media")
    jobs = [(str(p), None) for p in tiles] + [(str(p), MEDIA_MAX_SIDE) for p in media]
    print(f"{game.name}: {len(tiles)} teselas y {len(media)} fotos", flush=True)

    before = after = done = 0
    errors: list[str] = []
    for b, a, err in pool.map(_convert, jobs, chunksize=64):
        before, after, done = before + b, after + a, done + 1
        if err:
            errors.append(err)
        if done % 20000 == 0:
            print(f"  {done}/{len(jobs)}", flush=True)
    if errors:
        print(f"  {len(errors)} imágenes no se pudieron convertir; map.json no se toca:", *errors[:5], sep="\n    ")
        return False

    # map.json: las capas pasan a pedir .webp y los marcadores, sus fotos .webp
    path = game / "map.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    for lay in data.get("layers", []):
        lay["ext"] = "webp"
    for m in data.get("markers", []):
        if m.get("img"):
            m["img"] = [webp_name(f) if (game / "media" / webp_name(f)).exists() else f for f in m["img"]]
    write_file(path, json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    if before:
        print(f"  {before / 1e6:,.0f} MB -> {after / 1e6:,.0f} MB ({100 * (1 - after / before):.0f} % menos) "
              f"en {time.time() - t0:,.0f} s", flush=True)
    if delete:
        gone = 0
        for p in tiles + media:
            if p.with_suffix(".webp").exists():
                p.unlink()
                gone += 1
        print(f"  {gone} originales borrados", flush=True)
    return True


def main() -> None:
    sys.stdout.reconfigure(errors="replace")   # la consola de Windows no siempre tiene todos los caracteres
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("games", nargs="*", help="carpetas de mapdata/ (por defecto, todas)")
    ap.add_argument("--borrar-originales", dest="delete", action="store_true",
                    help="borra los JPG/PNG que ya tienen su WebP (después de comprobar que la web los ve bien)")
    ap.add_argument("--procesos", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    args = ap.parse_args()

    games = [OUT_DIR / g for g in args.games] if args.games else sorted(p for p in OUT_DIR.iterdir() if p.is_dir())
    missing = [g.name for g in games if not (g / "map.json").exists()]
    if missing:
        sys.exit(f"No son mapas (sin map.json): {', '.join(missing)}")
    ok = True
    with ProcessPoolExecutor(args.procesos) as pool:
        for g in games:
            ok = convert_game(g, pool, args.delete) and ok
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
