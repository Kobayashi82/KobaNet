// TMDb: buscar y traer la ficha de una película. La clave (v3 o v4) nunca sale hacia el navegador.
import type { MovieData } from './db.ts'

export class Tmdb {
    key: string
    language: string
    constructor(key: string, language: string) { this.key = key; this.language = language }
    async #get(path: string, params: Record<string, string>): Promise<any> {
        if (!this.key) throw new Error('TMDb key missing')
        const bearer = this.key.length > 40, url = new URL('https://api.themoviedb.org/3' + path)
        for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
        if (!bearer) url.searchParams.set('api_key', this.key)
        const r = await fetch(url, { headers: bearer ? { authorization: `Bearer ${this.key}` } : {}, signal: AbortSignal.timeout(15000) })
        if (!r.ok) throw new Error(`TMDb answered ${r.status}`)
        return r.json()
    }
    // -- Como en K-Movies: también un id de IMDb (tt0133093) o un enlace de TMDb o de IMDb. Con año, si no sale nada, otra vez sin él.
    async search(q: string, year: number | null = null) {
        const cand = (m: any) => ({ tmdb: m.id, title: m.title, originalTitle: m.original_title ?? null, year: Number(m.release_date?.slice(0, 4)) || null, poster: m.poster_path, overview: m.overview })
        const imdb = q.match(/\btt\d{7,9}\b/)?.[0]
        if (imdb) return (await this.#get(`/find/${imdb}`, { external_source: 'imdb_id', language: this.language })).movie_results.slice(0, 1).map(cand)
        const id = q.match(/themoviedb\.org\/movie\/(\d+)/)?.[1]
        if (id) { try { return [cand(await this.#get(`/movie/${id}`, { language: this.language }))] } catch { return [] } }
        const base = { query: q, language: this.language, include_adult: 'false' }
        let v = year ? await this.#get('/search/movie', { ...base, year: String(year) }) : null
        if (!v?.results.length) v = await this.#get('/search/movie', base)
        return v.results.slice(0, 20).map(cand)
    }
    async details(id: number): Promise<MovieData> {
        const m = await this.#get(`/movie/${id}`, { language: this.language, append_to_response: 'credits' })
        return {
            tmdb: m.id, imdb: m.imdb_id || null, title: m.title, originalTitle: m.original_title ?? null, year: Number(m.release_date?.slice(0, 4)) || null,
            releaseDate: m.release_date || null, runtime: m.runtime || null, overview: m.overview || null, genres: m.genres.map((g: any) => g.name),
            countries: m.production_countries.map((c: any) => c.iso_3166_1), language: m.original_language ?? null,
            directors: m.credits.crew.filter((c: any) => c.job === 'Director').map((c: any) => c.name),
            cast: m.credits.cast.slice(0, 15).map((c: any) => c.name), poster: m.poster_path, backdrop: m.backdrop_path, tmdbRating: m.vote_average || null,
        }
    }
}
