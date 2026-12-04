# KobaWeb (las guías de juegos)

Las **guías y mapas de juegos** de KobaWeb, con **tu progreso**, en `https://kobaweb.tudominio.net`. Funcionan aunque
el PC esté apagado: el progreso y lo que ya has visto de los mapas están en el VPS.

- Detrás de **Authelia**, como la página. En la página, cada guía es una tarjeta que se abre **dentro de KobaNet**
  (ver [PAGINA](PAGINA.md)); dentro, la guía esconde su propio «← Inicio».
- El programa es una copia del repo de KobaWeb (`KOBAWEB_REPO`; por defecto el de tu Gitea), en `/opt/kobaweb`. Sus
  datos van en `/var/lib/kobaweb`: el progreso (`store/`), sus enlaces e iconos y los mapas (`mapdata/`).
- Gasta unos 30 MB de RAM.

## Los mapas

Las imágenes de los mapas (unos 1,8 GB en total) **no se copian al VPS de golpe**. La primera vez que se ve una
tesela, KobaWeb la pide al KobaWeb del PC (`http://PC_IP:8080`, por el túnel) y se la queda. A partir de ahí sale del
VPS, y además el navegador la guarda un año (no cambian).

- Tope: `KOBAWEB_CACHE_MB` en `/etc/projectai/projectai.conf` (1024 por defecto). Al pasarlo, se borran las que más
  tiempo llevan sin verse. Los marcadores (`map.json`) no se borran nunca.
- Con el PC apagado, lo ya visto se ve; lo nuevo sale en blanco hasta que el PC esté encendido.
- Para eso, el KobaWeb del PC tiene que seguir en marcha (`KobaWeb.vbs`), aunque ya no se use su página.

## 1. Antes de instalar

**DNS:** en Namecheap, un `CNAME` `kobaweb` → `tudominio.net` (si no tienes el comodín `*`).

## 2. El instalador

Pregunta **11**: «¿Montar las guías de KobaWeb aquí?». Cada vez que se ejecuta, vuelve a copiar el programa del repo
(así se actualiza) y los `map.json`; el progreso no se toca.

## 3. Traer el progreso del PC (una vez)

Si ya tenías progreso en el KobaWeb del PC (`data\store` de KobaWeb), cópialo al VPS **antes de usar las guías allí**:

```sh
scp -r "data/store/." VPS:/tmp/store/        # desde la carpeta de KobaWeb en el PC
doas cp /tmp/store/*.json /var/lib/kobaweb/store/ && doas chown -R kobaweb:kobaweb /var/lib/kobaweb/store
```

Desde entonces el progreso bueno es el del VPS: las guías del KobaWeb del PC (`localhost:8080`) se quedan con el de
antes.

## Copias

En la copia diaria van el progreso, los enlaces y los iconos (`/var/lib/kobaweb/store`, `links.json`, `icons`). Los
mapas no: se vuelven a traer del PC.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| La guía no carga | `doas rc-service kobaweb status` y `/var/log/kobaweb.log`. |
| El mapa sale en blanco | El PC está apagado o su KobaWeb parado, y esa zona aún no se había visto. Desde el VPS: `curl -I http://10.0.0.2:8080/`. |
| El disco se llena | Baja `KOBAWEB_CACHE_MB` y `doas rc-service kobaweb restart` (recorta al arrancar). |
