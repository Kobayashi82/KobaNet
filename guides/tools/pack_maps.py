#!/usr/bin/env python3
"""
Packs each map's files (tiles, marker photos, icons) into one SQLite file: guides/mapdata/<map>/pack.sqlite.

Half a million small tiles as loose files would take ~4 KB of disk each and nearly every inode of the VPS; packed,
they are a dozen files. The hub serves /guias/mapdata/<map>/<path> from the pack (the path inside the map's folder,
e.g. tiles/norte/7/12_34.webp). The tiles go as they are; the photos (media/) are made at most MEDIA_WIDTH wide.

  python pack_maps.py [map ...]                    the loose files the importers left in guides/mapdata/<map>/
  python pack_maps.py --src <mapdata> [map ...]   from another mapdata folder with loose files (e.g. KobaWeb's)
  (needs Pillow: pip install pillow)

Without maps, every map folder of the source. Then upload them: scripts/mapas-al-vps.ps1.
"""
from __future__ import annotations

import io
import os
import sqlite3
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image

MEDIA_WIDTH = 1024
MEDIA_QUALITY = 72
HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "mapdata"


def shrink(path: str) -> bytes:
    """A photo: at most MEDIA_WIDTH wide, WebP. Already small: as it is."""
    data = Path(path).read_bytes()
    try:
        im = Image.open(io.BytesIO(data))
        if im.width <= MEDIA_WIDTH:
            return data
        im = im.resize((MEDIA_WIDTH, round(im.height * MEDIA_WIDTH / im.width)), Image.LANCZOS)
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGB")
        out = io.BytesIO()
        im.save(out, "WEBP", quality=MEDIA_QUALITY, method=4)
        return out.getvalue() if out.tell() < len(data) else data
    except Exception:
        return data


def pack(src: Path, name: str, pool: ProcessPoolExecutor):
    base = src / name
    dest_dir = OUT / name
    dest_dir.mkdir(parents=True, exist_ok=True)
    if (base / "map.json").exists() and base.resolve() != dest_dir.resolve():
        (dest_dir / "map.json").write_bytes((base / "map.json").read_bytes())
    tmp = dest_dir / "pack.sqlite.tmp"
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.execute("PRAGMA page_size=1024")  # many tiles of ~1 KB: small pages waste less
    db.execute("PRAGMA journal_mode=OFF")
    db.execute("PRAGMA synchronous=OFF")
    db.execute("CREATE TABLE files (path TEXT PRIMARY KEY, data BLOB NOT NULL) WITHOUT ROWID")
    t0 = time.time()
    loose, photos = [], []
    for root, _dirs, files in os.walk(base):
        for f in files:
            p = Path(root) / f
            rel = p.relative_to(base).as_posix()
            if rel == "map.json" or f.endswith((".tmp", ".sqlite")):
                continue
            (photos if rel.startswith("media/") else loose).append((rel, p))
    size = 0
    batch = []
    for rel, p in loose:
        data = p.read_bytes()
        size += len(data)
        batch.append((rel, data))
        if len(batch) >= 2000:
            db.executemany("INSERT INTO files VALUES (?, ?)", batch)
            batch = []
    for (rel, _p), data in zip(photos, pool.map(shrink, [str(p) for _r, p in photos], chunksize=16)):
        size += len(data)
        batch.append((rel, data))
        if len(batch) >= 500:
            db.executemany("INSERT INTO files VALUES (?, ?)", batch)
            batch = []
    if batch:
        db.executemany("INSERT INTO files VALUES (?, ?)", batch)
    db.commit()
    db.execute("VACUUM")
    db.close()
    os.replace(tmp, dest_dir / "pack.sqlite")
    print(f"  {name}: {len(loose)} archivos + {len(photos)} fotos -> {(dest_dir / 'pack.sqlite').stat().st_size / 1048576:.0f} MB"
          f" ({size / 1048576:.0f} MB de datos, {time.time() - t0:.0f} s)", flush=True)


def main():
    args = sys.argv[1:]
    if args[:1] in (["-h"], ["--help"]):
        sys.exit(__doc__)
    src = OUT
    if args[:1] == ["--src"]:
        src, args = Path(args[1]).resolve(), args[2:]
    names = args or sorted(d.name for d in src.iterdir() if d.is_dir() and any(d.glob("*/*")))
    with ProcessPoolExecutor() as pool:
        for name in names:
            pack(src, name, pool)


if __name__ == "__main__":
    main()
