import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { allowedOnDemand, render } from '../src/caddy.ts'
import { validate, ValidationError, type Service } from '../src/services.ts'

const base = readFileSync(new URL('../../config/caddy/Caddyfile', import.meta.url), 'utf8')

const svc = (over: Record<string, unknown>, others: Service[] = []) =>
    validate({ name: 'X', target: 'pc', port: 80, mode: 'subdomain', slug: 'x', ...over }, others)

test('subdomain service with Authelia and an open path', () => {
    const s = svc({ name: 'Navidrome', port: 4533, slug: 'navidrome', open: '/rest/*' })
    const out = render(base, [s])
    assert.match(out, /^navidrome\.\{\$DOMAIN\} \{$/m)
    assert.match(out, new RegExp(`@hub_${s.id}_open path /rest/\\*`))
    assert.match(out, /reverse_proxy 10\.0\.0\.2:4533/)
    assert.ok(!out.includes('# @hub:sites\n'), 'marker replaced')
})

test('a subdomain can have several parts (gitea.pc)', () => {
    const s = svc({ name: 'Gitea del PC', port: 3000, slug: 'gitea.pc' })
    assert.match(render(base, [s]), /^gitea\.pc\.\{\$DOMAIN\} \{$/m)
})

test('path service keeps the prefix and tells the app (X-Forwarded-Prefix)', () => {
    const s = svc({ name: 'K-Desktop', kind: 'kdesktop', port: 2502, mode: 'path', slug: 'kd', auth: false })
    const out = render(base, [s])
    assert.match(out, /\tredir \/kd \/kd\/ 308/)
    assert.match(out, new RegExp(`\\t@hub_${s.id} path /kd/\\*`))
    assert.match(out, /header_up X-Forwarded-Prefix \/kd$/m)
    assert.ok(!/import authelia\n\t\treverse_proxy 10\.0\.0\.2:2502/.test(out), 'no Authelia')
    // -- the paths go inside the main domain block, before the hub's catch-all
    assert.ok(out.indexOf("# The hub's page and API") > 0, 'the marker comment exists')
    assert.ok(out.indexOf('/kd/*') < out.indexOf("# The hub's page and API"))
})

test('path service with strip and HTTPS upstream', () => {
    const s = svc({ name: 'Sunshine', port: 47990, mode: 'path', slug: 'sunshine', strip: true, tls: true, open: '/api/*' })
    const out = render(base, [s])
    assert.match(out, /uri strip_prefix \/sunshine/)
    assert.match(out, /reverse_proxy https:\/\/10\.0\.0\.2:47990 \{/)
    assert.match(out, /tls_insecure_skip_verify/)
    assert.match(out, new RegExp(`@hub_${s.id}_open path /api/\\*`), 'open paths relative after strip')
})

test('open paths under the prefix without strip', () => {
    const s = svc({ mode: 'path', slug: 'music', open: ['/rest/*'] })
    assert.match(render(base, [s]), new RegExp(`@hub_${s.id}_open path /music/rest/\\*`))
})

test('braces, spaces and newlines never get through', () => {
    const bad: [Record<string, unknown>, string][] = [
        [{ slug: 'a}b' }, 'slug'],
        [{ slug: 'a b' }, 'slug'],
        [{ slug: 'a..b' }, 'slug'],
        [{ slug: '.a' }, 'slug'],
        [{ slug: 'a.' }, 'slug'],
        [{ slug: 'a.-b' }, 'slug'],
        [{ mode: 'path', slug: 'a.b' }, 'slug'],
        [{ target: 'host', host: 'x {\n}' }, 'host'],
        [{ open: '/a {' }, 'open'],
        [{ open: '/a\nimport x' }, 'open'],
        [{ port: '80; x' }, 'port'],
        [{ port: 70000 }, 'port'],
        [{ mode: 'path', slug: 'api' }, 'slug'],
        [{ slug: 'auth' }, 'slug'],
        [{ name: '' }, 'name'],
    ]
    for (const [over, field] of bad) {
        assert.throws(() => svc(over), (e: unknown) => e instanceof ValidationError && e.field === field, JSON.stringify(over))
    }
})

test('the name never reaches Caddy', () => {
    const s = svc({ name: 'Evil }\nimport x {', slug: 'evil' })
    const out = render(base, [s])
    assert.ok(!out.includes('Evil'))
})

test('ids from a tampered services.json are replaced', () => {
    const s = validate({ name: 'X', target: 'pc', port: 80, mode: 'subdomain', slug: 'x' }, [], 'x {')
    assert.match(s.id, /^[a-f0-9]{8}$/)
})

test('two services cannot share a route', () => {
    const a = svc({ slug: 'same' })
    assert.throws(() => svc({ slug: 'same' }, [a]), /Ya lo usa/)
    assert.doesNotThrow(() => svc({ slug: 'same', mode: 'path' }, [a]))
})

test('without services the markers stay as comments', () => {
    const out = render(base, [])
    assert.match(out, /# @hub:paths \(sin servicios\)/)
    assert.match(out, /# @hub:sites \(sin servicios\)/)
})

test('K-Desktop commands: only ids, and never in the Caddyfile', () => {
    assert.throws(() => svc({ openCmd: 'a b' }), (e: unknown) => e instanceof ValidationError && e.field === 'openCmd')
    assert.throws(() => svc({ closeCmd: 'x}\n{' }), (e: unknown) => e instanceof ValidationError && e.field === 'closeCmd')
    const s = svc({ openCmd: '3f2a9c1b7d4e', closeCmd: '' })
    assert.equal(s.openCmd, '3f2a9c1b7d4e')
    assert.ok(!render(base, [s]).includes('3f2a9c1b7d4e'))
})

test('ComfyUI like the old Caddyfile: WebSockets and /assets without Authelia, no buffering, compressed', () => {
    const s = svc({ name: 'ComfyUI', port: 8188, slug: 'comfyui', open: '/assets/*', openWs: true, stream: true, compress: true })
    const out = render(base, [s])
    const block = out.slice(out.indexOf('comfyui.{$DOMAIN} {'))
    assert.match(block, /encode zstd gzip/)
    assert.match(block, new RegExp(`@hub_${s.id}_open path /assets/\\*`))
    assert.match(block, new RegExp(`@hub_${s.id}_ws header Upgrade websocket\\n\\thandle @hub_${s.id}_ws \\{`))
    assert.equal(block.match(/flush_interval -1/g)?.length, 3, 'open paths, websockets and the rest')
    assert.ok(block.indexOf('import authelia') > block.indexOf(`handle @hub_${s.id}_ws`), 'Authelia only in the catch-all')
})

test('start path: the root redirects there (subdomain and path)', () => {
    const a = svc({ name: 'llama-swap', port: 8080, slug: 'llama-swap', startPath: 'ui/' })
    assert.equal(a.startPath, '/ui/')
    assert.match(render(base, [a]), /\tredir \/ \/ui\/ 302/)
    const b = svc({ name: 'mcpo', port: 8200, mode: 'path', slug: 'mcpo', startPath: '/docs/' }, [a])
    assert.match(render(base, [b]), /\tredir \/mcpo\/ \/mcpo\/docs\/ 302/)
    assert.equal(svc({ startPath: '/' }).startPath, '')
    assert.throws(() => svc({ startPath: '/a b' }), (e: unknown) => e instanceof ValidationError && e.field === 'startPath')
    assert.throws(() => svc({ startPath: '/x}' }), (e: unknown) => e instanceof ValidationError && e.field === 'startPath')
})

test('WebSockets without Authelia only matter with Authelia on', () => {
    assert.equal(svc({ auth: false, openWs: true }).openWs, false)
})

test('«Caddy a mano»: what was written goes inside its block, as it is', () => {
    const raw = 'import security_headers\n@ws header Upgrade websocket\nhandle @ws {\n\treverse_proxy 10.0.0.2:8188\n}\nhandle {\n\timport authelia\n\treverse_proxy 10.0.0.2:8188 # comentario }\n}'
    const s = svc({ name: 'Raro', slug: 'raro', manual: true, caddy: raw })
    const out = render(base, [s])
    // -- «no responde» first (the hub puts it in every site block), then what was written
    assert.match(out, /^raro\.\{\$DOMAIN\} \{\n\timport service_down\n\timport security_headers\n\t@ws header Upgrade websocket\n\thandle @ws \{\n\t\treverse_proxy/m)
    const p = svc({ name: 'Ruta', mode: 'path', slug: 'ruta', manual: true, caddy: 'reverse_proxy 10.0.0.2:9000' })
    assert.match(render(base, [p]), new RegExp(`\thandle @hub_${p.id} \{\n\t\treverse_proxy 10\.0\.0\.2:9000\n\t\}`))
})

test('«Caddy a mano»: braces have to close inside it', () => {
    const bad: [string, RegExp][] = [
        ['}\nexample.com {\n\trespond hola', /de más/],
        ['handle {\n\treverse_proxy x:1', /Falta una/],
        ['respond "sin cerrar', /comillas/],
        ['# @hub:sites', /@hub:/],
        ['', /Escribe/],
    ]
    for (const [caddy, why] of bad) {
        assert.throws(() => svc({ manual: true, caddy }), (e: unknown) => e instanceof ValidationError && e.field === 'caddy' && why.test(e.message), caddy)
    }
    // -- Braces inside quotes, placeholders and comments are fine.
    assert.doesNotThrow(() => svc({ manual: true, caddy: 'respond "{ no cuenta" 200\nheader X-A {http.request.uri} # }}}' }))
    // -- Without «a mano», whatever is in the field is dropped.
    assert.equal(svc({ manual: false, caddy: 'x {' }).caddy, '')
})

test('links: only a tile, nothing for Caddy, and their address has to be http(s)', () => {
    const gitea = svc({ name: 'Gitea', kind: 'link', url: 'https://gitea.example.net', slug: 'gitea', port: 'x' })
    assert.equal(gitea.kind, 'link')
    assert.equal(gitea.url, 'https://gitea.example.net/')
    const web = svc({ slug: 'music' }, [gitea])
    const out = render(base, [gitea, web])
    assert.ok(!out.includes(gitea.id), 'no block for the link')
    assert.match(out, /^music\.\{\$DOMAIN\} \{$/m)
    for (const url of ['', 'gitea.example.net', 'javascript:alert(1)', 'ftp://x.net', 'https://a b.net']) {
        assert.throws(() => svc({ kind: 'link', url }), (e: unknown) => e instanceof ValidationError && e.field === 'url', url)
    }
})

test('subdomains of the base Caddyfile are reserved (a second block would break Caddy)', () => {
    for (const slug of ['mail', 'gitea', 'vault', 'drive']) {
        assert.throws(() => svc({ slug }), (e: unknown) => e instanceof ValidationError && e.field === 'slug', slug)
    }
})

test('paths of the base Caddyfile are reserved (they would hide K-Desktop updates or the extension download)', () => {
    for (const slug of ['api', 'wake', 'kdesktop', 'extension']) {
        assert.throws(() => svc({ slug, mode: 'path' }), (e: unknown) => e instanceof ValidationError && e.field === 'slug', slug)
    }
})

test('icon and category: only a saved icon name, categories cleaned, never in the Caddyfile', async () => {
    const s = svc({ icon: 'icons/0123456789abcdef.png', category: '  Juegos   y  más  ' })
    assert.equal(s.icon, 'icons/0123456789abcdef.png')
    assert.equal(s.category, 'Juegos y más')
    assert.ok(!render(base, [s]).includes('Juegos'))
    for (const icon of ['../etc/passwd', 'icons/x.png', 'http://a/b.png', 'icons/0123456789abcdef.exe']) {
        assert.throws(() => svc({ icon }), (e: unknown) => e instanceof ValidationError && e.field === 'icon', icon)
    }
    const { sniff } = await import('../src/icons.ts')
    assert.equal(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'png')
    assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'svg')
    assert.equal(sniff(Buffer.from('<html><script>alert(1)</script></html>')), null)
})

test('opened inside KobaNet: its X-Frame-Options goes and frame-ancestors lets the domain in', () => {
    const inside = render(base, [svc({ name: 'Gitea PC', port: 3000, slug: 'gitea.pc', embed: true })])
    assert.match(inside, /^\t\t-X-Frame-Options$/m)
    assert.match(inside, /^\t\t>Content-Security-Policy "frame-ancestors \[\^;\]\*" "frame-ancestors 'self' https:\/\/\{\$DOMAIN\}"$/m)
    const outside = render(base, [svc({ name: 'Gitea PC', port: 3000, slug: 'gitea.pc' })])
    const block = outside.slice(outside.indexOf('gitea.pc.{$DOMAIN} {'))
    assert.ok(!block.slice(0, block.indexOf('\n}')).includes('-X-Frame-Options'))
})

test('what skips Authelia never carries a Remote-User of its own', () => {
    const count = (t: string) => t.match(/request_header -Remote-User/g)?.length ?? 0
    const open = svc({ name: 'Buzón', port: 4050, mode: 'path', slug: 'buzon', strip: true, auth: false })
    const part = svc({ name: 'Parte', port: 4051, slug: 'parte', open: '/api/*', openWs: true })
    const closed = svc({ name: 'Cerrado', port: 4052, slug: 'cerrado' })
    const out = render(base, [open, part, closed])
    assert.match(out, /request_header -Remote-User\n(\t*request_header -Remote-[A-Za-z]+\n){3}\t*reverse_proxy \S+:4050/, 'no login: stripped')
    assert.equal(count(out) - count(render(base, [])), 3, 'the open service, the open path and the websockets; not what goes through Authelia')
})

test('own subdomains: *.slug in the same block, certificates on demand, and the hub decides which names', () => {
    const lab = svc({ name: 'K-Lab', port: 7120, slug: 'lab', subdomains: true })
    const out = render(base, [lab])
    assert.match(out, /^lab\.\{\$DOMAIN\}, \*\.lab\.\{\$DOMAIN\} \{$/m)
    assert.match(out, /\ttls \{\n\t\ton_demand\n\t\}/)
    assert.match(out, /ask http:\/\/127\.0\.0\.1:4000\/tls-ask/)
    assert.ok(allowedOnDemand('comfyui.lab.example.net', [lab], 'example.net'))
    assert.ok(allowedOnDemand('ComfyUI.Lab.Example.net.', [lab], 'example.net'))
    assert.ok(!allowedOnDemand('a.b.lab.example.net', [lab], 'example.net'), 'one label only')
    // -- its programs open inside K-Lab's tabs: the own subdomains may frame them
    assert.match(out, /"frame-ancestors 'self' https:\/\/\{\$DOMAIN\} https:\/\/\*\.\{\$DOMAIN\}"/)
    assert.ok(!allowedOnDemand('lab.example.net', [lab], 'example.net'))
    assert.ok(!allowedOnDemand('x.otro.example.net', [lab], 'example.net'))
    const plain = svc({ name: 'Otro', port: 1, slug: 'otro' })
    assert.ok(!plain.subdomains)
    assert.ok(!allowedOnDemand('x.otro.example.net', [plain], 'example.net'), 'only with the option')
    assert.doesNotMatch(render(base, [plain]), /on_demand\n/)
    // -- path mode can't have them
    assert.ok(!svc({ name: 'P', port: 2, mode: 'path', slug: 'p', subdomains: true }).subdomains)
})
