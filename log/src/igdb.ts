// IGDB (la base de datos de juegos de Twitch): buscar y traer fichas. Las claves nunca salen hacia el navegador.
export interface GameData {
    igdb: number; name: string; slug: string | null; releaseDate: string | null; year: number | null; summary: string | null
    genres: string[]; platforms: number[]; companies: string[]; cover: string | null; art: string | null; igdbRating: number | null
}
// -- Para las pruebas se pueden apuntar a otro sitio.
const TOKEN = process.env.KLOG_TWITCH_URL ?? 'https://id.twitch.tv/oauth2/token'
const API = process.env.KLOG_IGDB_URL ?? 'https://api.igdb.com/v4'
const FIELDS = 'fields name,slug,first_release_date,summary,genres.name,platforms,involved_companies.developer,involved_companies.company.name,cover.image_id,artworks.image_id,screenshots.image_id,total_rating;'

export class IgdbError extends Error {}

export class Igdb {
    id = ''
    secret = ''
    #token = ''
    #until = 0
    #queue: Promise<unknown> = Promise.resolve()
    constructor(id: string, secret: string) { this.set(id, secret) }
    set(id: string, secret: string) { this.id = id; this.secret = secret; this.#token = ''; this.#until = 0 }
    get ready() { return !!this.id && !!this.secret }
    async login(): Promise<string> {
        if (!this.ready) throw new IgdbError('Twitch key missing: add it in Settings')
        if (this.#token && Date.now() < this.#until) return this.#token
        const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: this.id, client_secret: this.secret, grant_type: 'client_credentials' }), signal: AbortSignal.timeout(15000) })
        if (r.status === 400 || r.status === 401 || r.status === 403) throw new IgdbError('Twitch rejected that key')
        if (!r.ok) throw new IgdbError(`Twitch answered ${r.status}`)
        const v = await r.json() as { access_token: string; expires_in: number }
        this.#token = v.access_token
        this.#until = Date.now() + (v.expires_in - 300) * 1000
        return this.#token
    }
    // -- De una en una y como mucho unas 3 por segundo (IGDB deja 4).
    query(path: string, body: string): Promise<any[]> {
        const run = async () => {
            for (let i = 0; ; i++) {
                const token = await this.login()
                const r = await fetch(`${API}/${path}`, { method: 'POST', headers: { 'client-id': this.id, authorization: `Bearer ${token}`, accept: 'application/json' }, body, signal: AbortSignal.timeout(20000) })
                await new Promise((ok) => setTimeout(ok, 300))
                if (r.ok) return await r.json() as any[]
                if (r.status === 401) this.#token = ''
                if (i >= 2 || (r.status !== 401 && r.status !== 429)) throw new IgdbError(`IGDB answered ${r.status}`)
            }
        }
        const p = this.#queue.then(run, run)
        this.#queue = p.catch(() => {})
        return p
    }
    static parse(g: any): GameData {
        const date = g.first_release_date ? new Date(g.first_release_date * 1000).toISOString().slice(0, 10) : null
        return {
            igdb: g.id, name: g.name, slug: g.slug ?? null, releaseDate: date, year: date ? Number(date.slice(0, 4)) : null, summary: g.summary ?? null,
            genres: (g.genres ?? []).map((x: any) => x.name), platforms: g.platforms ?? [],
            companies: (g.involved_companies ?? []).filter((c: any) => c.developer && c.company?.name).map((c: any) => c.company.name),
            cover: g.cover?.image_id ?? null, art: g.artworks?.[0]?.image_id ?? g.screenshots?.[0]?.image_id ?? null, igdbRating: g.total_rating ?? null,
        }
    }
    // -- También un enlace de IGDB. Con año, si no sale nada, otra vez sin él; y si la búsqueda no encuentra nada, por trozo del nombre.
    // -- Primero lo que se llama exactamente así y lo que empieza así; dentro de eso, el orden de IGDB.
    async search(q: string, year: number | null = null): Promise<GameData[]> {
        const slug = q.match(/igdb\.com\/games\/([a-z0-9-]+)/i)?.[1]
        if (slug) return (await this.query('games', `${FIELDS} where slug = "${slug.toLowerCase()}"; limit 1;`)).map(Igdb.parse)
        const text = q.replace(/[\\"]/g, ' ').replace(/\s+/g, ' ').trim()
        if (!text) return []
        const find = (w: string) => this.query('games', `${FIELDS} search "${text}"; where version_parent = null${w}; limit 30;`)
        let r = year ? await find(` & first_release_date >= ${Date.UTC(year, 0, 1) / 1000} & first_release_date < ${Date.UTC(year + 1, 0, 1) / 1000}`) : []
        if (!r.length) r = await find('')
        if (!r.length) r = await this.query('games', `${FIELDS} where name ~ *"${text}"* & version_parent = null; sort total_rating_count desc; limit 30;`)
        const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
        const want = fold(text), rank = (g: any) => { const n = fold(g.name ?? ''); return n === want ? 0 : n.startsWith(want) ? 1 : 2 }
        return r.map((g, i) => [rank(g), i, g] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , g]) => Igdb.parse(g))
    }
    async games(ids: number[]): Promise<GameData[]> {
        const out: GameData[] = []
        for (let i = 0; i < ids.length; i += 200) out.push(...(await this.query('games', `${FIELDS} where id = (${ids.slice(i, i + 200).join(',')}); limit 200;`)).map(Igdb.parse))
        return out
    }
    async platforms(): Promise<{ id: number; name: string }[]> {
        return (await this.query('platforms', 'fields name,abbreviation; limit 500;')).map((p) => ({ id: p.id, name: p.name }))
    }
}
