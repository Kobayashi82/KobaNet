// Push mirrors from the Gitea at home to the Gitea on the VPS and, optionally, to GitLab.com and GitHub: one per repo
// and destination, synced on every commit (and every 8 h). Run it on the PC (Node 18 or newer) whenever there are new
// repos; the ones that already have their mirrors are left alone.
//
//   PowerShell:  $env:DOMAIN = "tudominio.net"; $env:VPS_TOKEN = "<token del Gitea del VPS>"
//                $env:GITLAB_TOKEN = "<token de GitLab>"; $env:GITLAB_GROUPS = "42-School=42-School-tuusuario"
//                node scripts/gitea-mirrors.mjs
//
// VPS_TOKEN (Gitea on the VPS → Configuración → Aplicaciones): write:repository, write:organization, write:user.
//   It is stored in each mirror: keep it (delete it there and every mirror stops). Without it, git's stored
//   credential for VPS_URL is used.
// GITLAB_TOKEN (GitLab → Preferences → Access tokens, legacy): scopes api and write_repository. Also stored in each
//   mirror. Without it, git's stored credential for gitlab.com is used; with neither, GitLab is skipped.
// GITLAB_GROUPS: "org=group,org2=group2", the GitLab group for each organization at home (group paths are unique on
//   all of gitlab.com, so the same name is often taken). Organizations not listed keep their name.
// GITHUB_TOKEN (GitHub → Settings → Developer settings → Tokens (classic)): scopes repo and workflow (workflow lets the
//   mirror push .github/workflows files), plus admin:org to switch off Actions for a whole organization. Also stored
//   in each mirror. Without it, git's stored credential for github.com is used; with neither, GitHub is skipped.
// GITHUB_ORGS: "org=org2", the GitHub organization for each one at home. GitHub can't create organizations through
//   the API: make them on the web (github.com/organizations/plan) first, or their repos are skipped.
// GITHUB_DELAY: minimum seconds between new GitHub repos (default 0). Set it (120, say) to mirror dozens of new repos
//   in one go, so the account doesn't create them in a burst. Repos that already have their GitHub mirror don't wait.
// HOME_TOKEN (Gitea at home): write:repository and read:user. Optional: without it, git's stored credential for
//   HOME_URL is used.
// HOME_URL (default http://localhost:3000), VPS_URL (default https://gitea.<DOMAIN>, from DOMAIN), VPS_USER (default
//   the user of VPS_TOKEN), GITLAB_URL (default https://gitlab.com).
// ONLY: "owner/repo,owner/repo2", work only on those repos (to try a new destination with one first).
// --replace: deletes the existing mirrors (to the VPS, GitLab and GitHub) and creates them again (new token).
// --no-vps / --no-gitlab / --no-github: skip that destination.
//
// New repos and organizations get the same visibility as at home. The .profile repos (Gitea's profile README) go to
// GitLab's equivalents: <user>/<user> for the user and <group>/gitlab-profile for a group. On GitHub only the user's
// goes as a mirror (<user>/<user>); an organization's has to be profile/README.md in its .github repo, which a mirror
// can't make, so its README.md and README.en.md are copied there on every run instead (only when they changed), with
// the links between the two languages made absolute.
// On GitHub, Actions are switched off (per repo for the user, for the whole organization otherwise) before the first
// push, so mirrored workflows never run; the default branch is set to the one at home once the first push is there.
// On GitLab, branch protection is removed (a mirror must accept force-pushes) and the default branch is set to the
// one at home, once the first sync has arrived.
import { execFileSync } from 'node:child_process';

const arg = (a) => process.argv.includes(a);
const replace = arg('--replace');
const trim = (u) => (u || '').replace(/\/$/, '');
const HOME = trim(process.env.HOME_URL || 'http://localhost:3000');
const VPS = trim(process.env.VPS_URL || (process.env.DOMAIN ? `https://gitea.${process.env.DOMAIN}` : ''));
const GITLAB = trim(process.env.GITLAB_URL || 'https://gitlab.com');
const pairs = (v) => Object.fromEntries((v || '').split(',').filter(Boolean).map((p) => p.split('=').map((s) => s.trim())));
const groupMap = pairs(process.env.GITLAB_GROUPS);
const ghOrgMap = pairs(process.env.GITHUB_ORGS);
const GITHUB = 'https://github.com';
const GH_API = 'https://api.github.com';
const ghDelay = Number(process.env.GITHUB_DELAY ?? 0) * 1000;

function stored(url) {
  const u = new URL(url);
  try {
    const out = execFileSync('git', ['credential', 'fill'], {
      input: `protocol=${u.protocol.slice(0, -1)}\nhost=${u.host}\n\n`, encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, stdio: ['pipe', 'pipe', 'ignore'],
    });
    const get = (k) => (out.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1];
    return { username: get('username'), password: get('password') };
  } catch { return {}; }
}

let homeAuth;
if (process.env.HOME_TOKEN) {
  homeAuth = `token ${process.env.HOME_TOKEN}`;
} else {
  const c = stored(HOME);
  homeAuth = 'Basic ' + Buffer.from(`${c.username}:${c.password}`).toString('base64');
}
const vpsToken = arg('--no-vps') || !VPS ? null : process.env.VPS_TOKEN || stored(VPS).password;
const glToken = arg('--no-gitlab') ? null : process.env.GITLAB_TOKEN || stored(GITLAB).password;
const ghToken = arg('--no-github') ? null : process.env.GITHUB_TOKEN || stored(GITHUB).password;
if (!vpsToken && !glToken && !ghToken) {
  console.error('No hay a dónde copiar: faltan VPS_URL (o DOMAIN) y VPS_TOKEN, GITLAB_TOKEN o GITHUB_TOKEN. Mira el principio de este archivo.');
  process.exit(1);
}

// Too many requests (429, gitlab.com): wait what the server says (or 10 s) and try again, up to 5 times.
async function call(url, headers, method, body) {
  let r;
  for (let i = 0; ; i++) {
    r = await fetch(url, {
      method, headers: { ...headers, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status !== 429 || i === 5) break;
    await new Promise((ok) => setTimeout(ok, (Number(r.headers.get('retry-after')) || 10) * 1000));
  }
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}
const home = (m, p, b) => call(`${HOME}/api/v1${p}`, { Authorization: homeAuth }, m, b);
const vps = (m, p, b) => call(`${VPS}/api/v1${p}`, { Authorization: `token ${vpsToken}` }, m, b);
const gl = (m, p, b) => call(`${GITLAB}/api/v4${p}`, { 'PRIVATE-TOKEN': glToken }, m, b);
const gh = (m, p, b) => call(`${GH_API}${p}`, {
  Authorization: `Bearer ${ghToken}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'gitea-mirrors',
}, m, b);
const ok = (r) => r.status >= 200 && r.status < 300;
const msg = (r) => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body.message ?? r.body.error ?? r.body));
const fail = (what, r) => `${what}: ${r.status} ${msg(r)}`;
const visibility = (priv) => (priv ? 'private' : 'public');
const norm = (u) => u.toLowerCase().replace(/\/$/, '').replace(/\.git$/, '');
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// -- Who we are on each side.
let vpsUser, glUser, ghUser;
if (vpsToken) {
  const me = await vps('GET', '/user');
  if (me.status !== 200) { console.error(fail('El token del VPS no vale', me)); process.exit(1); }
  vpsUser = process.env.VPS_USER || me.body.login;
}
if (glToken) {
  const me = await gl('GET', '/user');
  if (me.status !== 200) { console.error(fail('El token de GitLab no vale', me)); process.exit(1); }
  glUser = me.body.username;
}
if (ghToken) {
  const me = await gh('GET', '/user');
  if (me.status !== 200) { console.error(fail('El token de GitHub no vale', me)); process.exit(1); }
  ghUser = me.body.login;
}

const repos = [];
for (let page = 1; ; page++) {
  const r = await home('GET', `/repos/search?private=true&limit=50&page=${page}`);
  if (r.status !== 200) { console.error(fail('No puedo listar los repos de casa', r)); process.exit(1); }
  repos.push(...r.body.data);
  if (r.body.data.length < 50) break;
}
const only = (process.env.ONLY || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
if (only.length) repos.splice(0, repos.length, ...repos.filter((r) => only.includes(r.full_name.toLowerCase())));
const homeUser = (await home('GET', '/user')).body.login;
const orgs = [...new Set(repos.map((r) => r.owner.login).filter((o) => o !== homeUser))];
const orgVisibility = {};
for (const org of orgs) orgVisibility[org] = (await home('GET', `/orgs/${org}`)).body.visibility || 'private';

// -- The organizations, created on the VPS and as GitLab groups if they aren't there.
if (vpsToken) {
  for (const org of orgs) {
    if ((await vps('GET', `/orgs/${org}`)).status === 200) continue;
    const r = await vps('POST', '/orgs', { username: org, visibility: orgVisibility[org] });
    console.log(r.status === 201 ? `VPS, organización ${org}: creada` : fail(`VPS, organización ${org}`, r));
  }
}
const glNamespace = {}; // home owner → { path, id }
if (glToken) {
  const u = await gl('GET', `/namespaces/${enc(glUser)}`);
  glNamespace[homeUser] = { path: glUser, id: u.body.id };
  for (const org of orgs) {
    const path = groupMap[org] || org;
    let g = await gl('GET', `/groups/${enc(path)}`);
    if (g.status !== 200) {
      g = await gl('POST', '/groups', { name: path, path, visibility: orgVisibility[org] === 'public' ? 'public' : 'private' });
      // gitlab.com doesn't let the API create top-level groups (403): it has to be made on the web.
      console.log(ok(g) ? `GitLab, grupo ${path}: creado` : g.status === 403
        ? `GitLab, grupo ${path}: créalo en la web (${GITLAB}/groups/new, ruta «${path}», visibilidad ${orgVisibility[org]}) y vuelve a ejecutar el script; sus repos se saltan`
        : fail(`GitLab, grupo ${path}`, g));
      if (!ok(g)) continue;
    }
    glNamespace[org] = { path, id: g.body.id };
  }
}

const ghOwner = {}; // home owner → GitHub owner
if (ghToken) {
  ghOwner[homeUser] = ghUser;
  for (const org of orgs) {
    const name = ghOrgMap[org] || org;
    const o = await gh('GET', `/orgs/${name}`);
    if (o.status !== 200) {
      console.log(`GitHub, organización ${name}: no existe; créala en la web (${GITHUB}/organizations/plan) y vuelve a ejecutar el script; sus repos se saltan`);
      continue;
    }
    ghOwner[org] = name;
    const a = await gh('PUT', `/orgs/${name}/actions/permissions`, { enabled_repositories: 'none' });
    console.log(ok(a) ? `GitHub, organización ${name}: Actions desactivadas` : fail(`GitHub, organización ${name}: desactivar Actions`, a));
  }
}

// -- One mirror per repo and destination.
async function mirror(name, target, user, token, label) {
  const mirrors = (await home('GET', `/repos/${name}/push_mirrors`)).body || [];
  const mine = mirrors.filter((m) => norm(m.remote_address) === norm(target));
  if (mine.length && !replace) { console.log(`${name} → ${label}: ya tiene espejo`); return false; }
  for (const m of mine) await home('DELETE', `/repos/${name}/push_mirrors/${m.remote_name}`);
  const r = await home('POST', `/repos/${name}/push_mirrors`, {
    remote_address: target, remote_username: user, remote_password: token, interval: '8h0m0s', sync_on_commit: true,
  });
  if (!ok(r)) { console.log(fail(`${name} → ${label}: no se pudo añadir el espejo`, r)); return false; }
  console.log(`${name} → ${label}: espejo añadido`);
  return true;
}

const toSync = new Set();
const ghProfiles = [];
const glFixups = [];
for (const repo of repos) {
  const name = repo.full_name;
  if (repo.mirror) { console.log(`${name}: es un espejo de otro sitio, lo salto`); continue; }

  if (vpsToken) {
    let ready = (await vps('GET', `/repos/${name}`)).status === 200;
    if (!ready) {
      const path = repo.owner.login === homeUser ? '/user/repos' : `/orgs/${repo.owner.login}/repos`;
      const r = await vps('POST', path, { name: repo.name, description: repo.description, private: repo.private });
      ready = r.status === 201;
      if (!ready) console.log(fail(`${name}: no se pudo crear en el VPS`, r));
    }
    if (ready && await mirror(name, `${VPS}/${name}.git`, vpsUser, vpsToken, 'VPS')) toSync.add(name);
  }

  if (glToken && glNamespace[repo.owner.login]) {
    const ns = glNamespace[repo.owner.login];
    const project = repo.name !== '.profile' ? repo.name : repo.owner.login === homeUser ? glUser : 'gitlab-profile';
    const full = `${ns.path}/${project}`;
    let p = await gl('GET', `/projects/${enc(full)}`);
    if (p.status !== 200) {
      p = await gl('POST', '/projects', {
        name: project, path: project, namespace_id: ns.id, description: repo.description || undefined,
        visibility: visibility(repo.private),
      });
      if (!ok(p)) { console.log(fail(`${name}: no se pudo crear en GitLab`, p)); continue; }
    }
    // The address GitLab knows the project by (its own capitalization), so an existing mirror is recognized.
    const target = `${GITLAB}/${p.body.path_with_namespace}.git`;
    if (await mirror(name, target, glUser, glToken, 'GitLab')) toSync.add(name);
    glFixups.push({ repo, id: p.body.id, full: p.body.path_with_namespace });
  }

  if (ghToken && ghOwner[repo.owner.login]) {
    const owner = ghOwner[repo.owner.login];
    if (repo.name === '.profile' && owner !== ghUser) {
      ghProfiles.push({ repo, owner });
      continue;
    }
    const project = repo.name === '.profile' ? ghUser : repo.name;
    const full = `${owner}/${project}`;
    let p = await gh('GET', `/repos/${full}`);
    const isNew = p.status !== 200;
    if (isNew) {
      p = await gh('POST', owner === ghUser ? '/user/repos' : `/orgs/${owner}/repos`, {
        name: project, description: repo.description || undefined, private: repo.private,
      });
      if (!ok(p)) { console.log(fail(`${name}: no se pudo crear en GitHub`, p)); continue; }
      console.log(`${name} → GitHub: creado ${p.body.full_name} (${visibility(repo.private)})`);
    }
    if (owner === ghUser) {
      const a = await gh('PUT', `/repos/${p.body.full_name}/actions/permissions`, { enabled: false });
      if (!ok(a)) console.log(fail(`${name} → GitHub: desactivar Actions`, a));
    }
    const added = await mirror(name, `${GITHUB}/${p.body.full_name}.git`, ghUser, ghToken, 'GitHub');
    if (added || isNew) {
      // Wait for the first push to arrive (up to 20 s, and 60 s more after asking for a sync), to fix the default
      // branch. A new mirror doesn't always start on its own (it stays at "1970"): then ask for a sync.
      console.log(`${name} → GitHub: esperando a que llegue la primera copia…`);
      const start = Date.now();
      const arrived = async (ms) => {
        for (const end = Date.now() + ms; Date.now() < end;) {
          await sleep(4000);
          if ((await gh('GET', `/repos/${p.body.full_name}/branches/${enc(repo.default_branch)}`)).status === 200) return true;
        }
        return false;
      };
      const there = await arrived(20000);
      // (only if the mirror really hasn't started: a sync on top of a running push collides, "reference already exists")
      const mine = !there && ((await home('GET', `/repos/${name}/push_mirrors`)).body || [])
        .find((m) => norm(m.remote_address) === norm(`${GITHUB}/${p.body.full_name}`));
      if (mine && mine.last_update?.startsWith('1970')) {
        const r = await home('POST', `/repos/${name}/push_mirrors-sync`);
        console.log(ok(r) ? `${name} → GitHub: no había empezado; sincronización pedida` : fail(`${name}: sincronizar`, r));
      }
      if (!there) await arrived(60000);
      await sleep(Math.max(0, ghDelay - (Date.now() - start)));
    }
    const now = (await gh('GET', `/repos/${p.body.full_name}`)).body;
    if (now.default_branch === repo.default_branch) continue;
    const b = await gh('GET', `/repos/${p.body.full_name}/branches/${enc(repo.default_branch)}`);
    if (b.status !== 200) { console.log(`GitHub ${p.body.full_name}: aún no tiene la rama ${repo.default_branch}; vuelve a ejecutar el script luego`); continue; }
    const r = await gh('PATCH', `/repos/${p.body.full_name}`, { default_branch: repo.default_branch });
    console.log(ok(r) ? `GitHub ${p.body.full_name}: rama por defecto ${repo.default_branch}` : fail(`GitHub ${p.body.full_name}: rama por defecto`, r));
  }
}

// Adding a mirror already starts its first sync; asking for another one too makes them collide ("reference already
// exists", "incorrect old value"), so there is no explicit sync here.

// -- GitLab: visibility as at home, no branch protection, and the same default branch (once the branches are there).
if (glFixups.length) {
  if (toSync.size) { console.log('\nEsperando a que llegue la primera copia a GitLab…'); await sleep(30000); }
  for (const { repo, id, full } of glFixups) {
    let branches = [];
    for (let i = 0; i < 12; i++) {
      branches = (await gl('GET', `/projects/${id}/repository/branches?per_page=100`)).body;
      if (Array.isArray(branches) && branches.some((b) => b.name === repo.default_branch)) break;
      await sleep(5000);
    }
    if (!Array.isArray(branches) || !branches.some((b) => b.name === repo.default_branch)) {
      console.log(`GitLab ${full}: aún no tiene la rama ${repo.default_branch}; vuelve a ejecutar el script luego`);
      continue;
    }
    const prot = await gl('GET', `/projects/${id}/protected_branches`);
    if (!Array.isArray(prot.body)) { console.log(fail(`GitLab ${full}: ramas protegidas`, prot)); continue; }
    for (const b of prot.body) {
      const r = await gl('DELETE', `/projects/${id}/protected_branches/${enc(b.name)}`);
      console.log(ok(r) ? `GitLab ${full}: rama ${b.name} desprotegida` : fail(`GitLab ${full}: desproteger ${b.name}`, r));
    }
    const p = (await gl('GET', `/projects/${id}`)).body;
    const want = { visibility: visibility(repo.private), default_branch: repo.default_branch };
    const change = Object.fromEntries(Object.entries(want).filter(([k, v]) => p[k] !== v));
    if (Object.keys(change).length) {
      const r = await gl('PUT', `/projects/${id}`, change);
      console.log(ok(r) ? `GitLab ${full}: ${Object.entries(change).map(([k, v]) => `${k}=${v}`).join(', ')}` : fail(`GitLab ${full}`, r));
    }
  }
}
// -- GitHub: an organization's profile README, copied from its .profile at home to .github/profile/.
for (const { repo, owner } of ghProfiles) {
  const full = `${owner}/.github`;
  if ((await gh('GET', `/repos/${full}`)).status !== 200) {
    const r = await gh('POST', `/orgs/${owner}/repos`, { name: '.github', description: 'Perfil de la organización', private: false });
    if (!ok(r)) { console.log(fail(`GitHub ${full}: no se pudo crear`, r)); continue; }
    console.log(`GitHub ${full}: creado (perfil de la organización)`);
  }
  for (const file of ['README.md', 'README.en.md']) {
    const src = await home('GET', `/repos/${repo.full_name}/contents/${enc(file)}`);
    if (src.status !== 200) continue;
    const text = Buffer.from(src.body.content, 'base64').toString('utf8')
      .replaceAll('](README.en.md)', `](${GITHUB}/${full}/blob/HEAD/profile/README.en.md)`)
      .replaceAll('](README.md)', `](${GITHUB}/${owner})`);
    const dest = `/repos/${full}/contents/profile/${enc(file)}`;
    const cur = await gh('GET', dest);
    if (cur.status === 200 && Buffer.from(cur.body.content, 'base64').toString('utf8') === text) continue;
    const r = await gh('PUT', dest, {
      message: `Perfil: ${file} desde ${repo.full_name} (Gitea)`, content: Buffer.from(text).toString('base64'),
      sha: cur.status === 200 ? cur.body.sha : undefined,
    });
    console.log(ok(r) ? `GitHub ${full}: profile/${file} actualizado` : fail(`GitHub ${full}: profile/${file}`, r));
  }
}

console.log(`\nEstado de cada uno: en el Gitea de casa, el repo → Configuración → Repositorio → Espejos.`);
