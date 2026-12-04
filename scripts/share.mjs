// KobaNet: copia shared/ (el código del correo que usan la extensión y la app K-Mail) a donde cada una lo carga:
// una extensión solo puede abrir archivos de su propia carpeta, y la app los empaqueta desde app/src (esbuild).
//   node scripts/share.mjs     (la app lo hace sola antes de compilar: npm run build en app/)
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'shared')
const targets = [join(root, 'extension', 'KobaNet', 'shared'), join(root, 'app', 'src', 'shared')]

for (const to of targets) {
	if (!existsSync(dirname(to))) continue // la app aún no existe en esta copia del repo
	rmSync(to, { recursive: true, force: true })
	mkdirSync(to, { recursive: true })
	for (const name of readdirSync(from)) cpSync(join(from, name), join(to, name))
	console.log('shared →', to.slice(root.length + 1))
}
