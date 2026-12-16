# Fitness share

El punto de encuentro de [K-Fitness](https://github.com/Kobayashi82/K-Fitness) y
[Weight Tracker](https://github.com/yogeshdasa-droid/weight-tracker), en `https://fitness.share.tudominio.net`. Cada
programa deja aquí la tarjeta de su persona y recoge las de los demás de su familia. Nunca se conectan entre ellos.

- El programa está en [`share/`](../share); se instala en `/opt/fitness-share` y sus datos van en `/var/lib/fitness-share`.
- Va sin Authelia, porque los programas no pueden pasar su login. Se entra con el **código de familia**, que es como una
  contraseña. Aquí solo se guarda su huella. Tras 10 códigos que no valen, esa dirección espera 10 minutos.
- Solo valen las familias creadas en el servidor: nadie de fuera puede usarlo de almacén.
- De cada persona se guarda solo la última tarjeta. Lo que deja de compartir desaparece en el siguiente envío, y si se
  va de la familia, se borra entera. El peso y la tensión, si alguien los comparte, llegan sin cifrar, como lo demás.

## Montarlo

1. Un CNAME `fitness.share` → `tudominio.net`.
2. `FITNESS_SHARE=yes` en `/etc/projectai/projectai.conf` y ejecutar `install.sh`.

## Familias

En el VPS, con `s="doas -u fitshare env SHARE_DATA=/var/lib/fitness-share node /opt/fitness-share/server.mjs"`:

| Orden | Qué hace |
|---|---|
| `$s family "Casa"` | Crea una familia y enseña su código, una sola vez |
| `$s families` | Las que hay, con cuántas personas |
| `$s delete <id>` | Borra una, con todas sus tarjetas |

En Weight Tracker, en Settings → Walk together → Join, se pone `<código>@fitness.share.tudominio.net`.

## API

La de `server/coop-worker.js` de Weight Tracker, con dos añadidos:

- Las respuestas llevan `rev`, que sube con cada cambio de la familia.
- `GET /v1/<código>?since=<rev>&wait=50` espera hasta 50 segundos a que haya algo más nuevo. Sirve para ver al otro
  avanzar casi al momento.

Una tarjeta, 300 KB como mucho; una familia, 12 personas y 240 envíos por minuto. Una tarjeta sin cambios en 180 días
deja de salir.

## Mantenimiento

| | |
|---|---|
| Estado | `rc-service fitness-share status` |
| Reiniciar | `doas rc-service fitness-share restart` |
| Registro | `doas tail -f /var/log/fitness-share.log` (sin códigos de familia) |
| Pruebas | `node --test share/test.mjs` |

No va en la copia diaria: si se pierde, se crea otra familia y cada programa vuelve a dejar su tarjeta.
