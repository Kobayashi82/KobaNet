# Las guías de juegos

Listas para ir marcando lo hecho y mapas interactivos de cada juego, **dentro de la página**: en
`https://tudominio.net/guias/<juego>/`, detrás de Authelia como todo lo demás. En la página, cada guía es una tarjeta
que se abre dentro de KobaNet («Abrir dentro de KobaNet» en su editor).

- **Las páginas** (`guides/pages/<juego>/`, con su lista y su `mapa/`) y su estilo y código (`guides/static/`) están
  en este repo. `install.sh` los copia a `/opt/projectai/guides`.
- **Los marcadores** de cada mapa (`guides/mapdata/<mapa>/map.json`) también están en el repo.
- **Los mapas** (teselas, fotos de los marcadores e iconos) son grandes y no van en git: un archivo por mapa,
  `pack.sqlite`, en `/var/lib/projectai-maps/<mapa>/`. Se suben desde el PC (más abajo). Unos 1,5 GB en total.
- **Tu progreso** va en `/var/lib/projectai/guides/` (un JSON por guía) y entra en la copia diaria.

## Subir los mapas

En el PC, en la carpeta de KobaNet:

```powershell
.\scripts\mapas-al-vps.ps1              # todos (solo sube los que han cambiado)
.\scripts\mapas-al-vps.ps1 gta6 atom    # solo esos
```

Hace falta tener los paquetes en `guides\mapdata\<mapa>\pack.sqlite` (los hace `pack_maps.py`, ver abajo). Al
reinstalar el VPS, es lo único que hay que volver a hacer: el progreso vuelve con la copia.

## Los importadores

Sacan los mapas y sus datos de sus webs a `guides\mapdata\<mapa>\` (las guías vivían antes en KobaWeb, ya retirado;
estas herramientas son las mismas). Están en `guides\tools` y necesitan Python con Pillow (`pip install pillow`, o
`uv run`, que lo instala solo):

| Script | Para qué |
| --- | --- |
| `import_mapgenie.py` | Mapas de Map Genie (teselas, iconos, fotos y marcadores). Los marcadores se exportan antes desde el navegador con `mapgenie-export.user.js` (Tampermonkey), y el script encuentra el archivo en Descargas. Juegos ya preparados: `oot rdr2 ds1 ds2 kcd2 tow2 dkb atom gta6 pbz`; otro, con su URL y `--id`. |
| `import_zeldadungeon.py` | Mapas de Zelda Dungeon (Breath of the Wild y Tears of the Kingdom). Con `--src <clon> --no-tiles`, solo rehace `map.json`. |
| `merge_mapgenie.py` | Completa un mapa de Zelda Dungeon con los datos de Map Genie. |
| `import_acnh.py` | Animal Crossing: New Horizons: `guides/pages/animal-crossing/data.json` y sus imágenes en `img/` (estas sí van en el repo). |
| `mapgenie_es.py` | Los nombres de Map Genie en español. |
| `webp.py` | Pasa a WebP las teselas y fotos que queden en otro formato (y ajusta `map.json`). |
| `pack_maps.py` | Todo lo de un mapa en su `pack.sqlite` (las fotos, a 1024 px como mucho). |

```powershell
uv run guides\tools\import_mapgenie.py oot rdr2 ds1 ds2 kcd2 tow2 dkb atom gta6 pbz
```

Se pueden interrumpir y relanzar: siguen donde lo dejaron. Los datos de los mapas son de sus webs y solo son para uso
personal. Los paquetes de cada mapa se quedan también en el PC (`guides\mapdata\<mapa>\pack.sqlite`, fuera de git):
son la copia de los mapas, porque en el VPS no entran en la copia diaria. Para rehacer uno desde cero, se vuelve a
importar.

## Añadir una guía

1. **El mapa**, si tiene. Con los importadores de `guides/tools` (necesitan Python; `pip install pillow`):
   - Map Genie: `python guides\tools\import_mapgenie.py` (mira su ayuda: juegos predefinidos o una URL con `--id`).
   - Zelda Dungeon: `import_zeldadungeon.py`; para completarlo con Map Genie, `merge_mapgenie.py`.

   Dejan en `guides\mapdata\<mapa>\` su `map.json` y las teselas, fotos e iconos sueltos. Después:

   ```powershell
   python guides\tools\webp.py <mapa>          # a WebP (si el importador no lo ha hecho ya)
   python guides\tools\pack_maps.py <mapa>     # todo en pack.sqlite (las fotos, a 1024 px como mucho)
   .\scripts\mapas-al-vps.ps1 <mapa>
   ```

   Los archivos sueltos no van en git (solo `map.json`): puedes borrarlos cuando esté el paquete.
2. **La página**: una carpeta `guides/pages/<juego>/` con su `index.html` (la lista) y, si tiene mapa,
   `mapa/index.html`. Lo más fácil es copiar una que se parezca (Atomfall es sencilla) y cambiar sus secciones; las
   rutas van siempre bajo `/guias/` (`/guias/static/…`, `/guias/mapdata/<mapa>/`, `/guias/<juego>/mapa/`). Todo lo
   que admite la plantilla (juegos, paneles, contadores, idiomas, vincular el mapa con la lista…) está en
   `.claude/skills/guias/SKILL.md`, con una plantilla vacía al lado; es también lo que usa Claude para hacerlas.
3. **Al VPS**: commit, y en el VPS `cd ~/KobaNet && git pull && doas ./install.sh` (o copiar `guides/` a
   `/opt/projectai/guides`). No hace falta reiniciar nada.
4. **La tarjeta**: en la página, lápiz → «Añadir» en Juegos: tipo **Enlace**, dirección
   `https://tudominio.net/guias/<juego>/`, **Abrir dentro de KobaNet**, y su imagen buscándola en IGDB.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| El mapa sale gris, sin teselas | Falta su paquete en el VPS: `.\scripts\mapas-al-vps.ps1 <mapa>`. |
| «Falta el paquete de este mapa» | Lo mismo: `ls /var/lib/projectai-maps/<mapa>/`. |
| No se guarda el progreso | La sesión de Authelia ha caducado: recarga la página. |
