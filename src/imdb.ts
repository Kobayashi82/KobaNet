// Notas de IMDb: del archivo público title.ratings.tsv.gz, leído al vuelo (no se guarda entero).
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import type { Store } from './db.ts'

export async function refreshImdb(store: Store): Promise<number> {
    const ids = new Set((store.db.prepare('SELECT imdb FROM movies WHERE imdb IS NOT NULL').all() as { imdb: string }[]).map((m) => m.imdb))
    if (!ids.size) return 0
    const r = await fetch('https://datasets.imdbws.com/title.ratings.tsv.gz', { signal: AbortSignal.timeout(300000) })
    if (!r.ok || !r.body) throw new Error(`IMDb ha respondido ${r.status}`)
    const src = Readable.fromWeb(r.body as any), gz = createGunzip()
    src.on('error', (e) => gz.destroy(e))
    const found: [number, number, string][] = []
    for await (const line of createInterface({ input: src.pipe(gz), crlfDelay: Infinity })) {
        if (!ids.has(line.slice(0, line.indexOf('\t')))) continue
        const [id, rating, votes] = line.split('\t')
        found.push([Number(rating), Number(votes), id])
    }
    store.tx(() => {
        const up = store.db.prepare('UPDATE movies SET imdb_rating=?, imdb_votes=? WHERE imdb=?')
        for (const f of found) up.run(...f)
        store.db.prepare("INSERT INTO meta VALUES ('imdb_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(new Date().toISOString())
    })
    return found.length
}
