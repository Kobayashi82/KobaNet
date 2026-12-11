// The page's layout beyond the services themselves: each section's look (its line, picture and colour) and the
// pinned cards of the home page. Kept in <data>/layout.json; nothing here reaches Caddy.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { config } from './config.ts'
import { cleanCategory, ICON_RE } from './services.ts'

export interface Section {
    /** The section's name, as the services' «category». */
    name: string
    /** A short line under its name. */
    sub: string
    /** '' or its picture (ICON_RE, same store as the icons). */
    image: string
    /** Its colour: one of the page's (ACCENTS). */
    accent: string
    /** Its name and line in English, and its categories' (the Spanish name → the English one). '' = the same. */
    nameEn: string
    subEn: string
    groupsEn: Record<string, string>
}

export interface Layout {
    /** The sections in their order (a category with no entry here goes after these, with the defaults). */
    sections: Section[]
    /** Ids of the services pinned on the home page, in their order. */
    pinned: string[]
    /** The home page's own picture (its top) and how many sections go in a row there (2, 3 or 4; smaller with more). */
    home: { image: string; columns: number }
}

export const ACCENTS = ['cyan', 'violet', 'orange', 'gold', 'green', 'pink', 'blue', 'red']

export class LayoutError extends Error {}

const text = (v: unknown, max: number): string =>
    (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ').slice(0, max)

const norm = (v: string) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/** Checks a layout from the page (or the file) and returns a clean one, or throws a LayoutError. */
export function cleanLayout(input: unknown): Layout {
    const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
    const sections: Section[] = []
    for (const item of Array.isArray(raw.sections) ? raw.sections.slice(0, 40) : []) {
        const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        const name = cleanCategory(s.name)
        if (!name || sections.some((x) => norm(x.name) === norm(name))) continue
        const image = text(s.image, 60)
        if (image && !ICON_RE.test(image)) throw new LayoutError(`Imagen no válida en «${name}»`)
        const accent = ACCENTS.includes(String(s.accent)) ? String(s.accent) : ''
        const groupsEn: Record<string, string> = {}
        const g = (s.groupsEn && typeof s.groupsEn === 'object' ? s.groupsEn : {}) as Record<string, unknown>
        for (const [k, v] of Object.entries(g).slice(0, 40)) {
            const key = cleanCategory(k)
            const value = text(v, 40)
            if (key && value) groupsEn[key] = value
        }
        sections.push({ name, sub: text(s.sub, 80), image, accent, nameEn: text(s.nameEn, 40), subEn: text(s.subEn, 80), groupsEn })
    }
    const pinned = [...new Set((Array.isArray(raw.pinned) ? raw.pinned : []).map(String).filter((id) => /^[a-f0-9]{8}$/.test(id)))].slice(0, 24)
    const home = (raw.home && typeof raw.home === 'object' ? raw.home : {}) as Record<string, unknown>
    const homeImage = text(home.image, 60)
    if (homeImage && !ICON_RE.test(homeImage)) throw new LayoutError('Imagen de portada no válida')
    const columns = [2, 3, 4].includes(Number(home.columns)) ? Number(home.columns) : 2
    return { sections, pinned, home: { image: homeImage, columns } }
}

export const emptyLayout = (): Layout => ({ sections: [], pinned: [], home: { image: '', columns: 2 } })

const file = () => join(config.dataDir, 'layout.json')

export async function loadLayout(): Promise<Layout> {
    try {
        return cleanLayout(JSON.parse(await readFile(file(), 'utf8')))
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyLayout()
        console.warn(`layout.json: ${(err as Error).message}`)
        return emptyLayout()
    }
}

export async function saveLayout(layout: Layout): Promise<void> {
    await mkdir(config.dataDir, { recursive: true })
    const tmp = `${file()}.tmp`
    await writeFile(tmp, JSON.stringify({ version: 1, ...layout }, null, 2) + '\n')
    await rename(tmp, file())
}
