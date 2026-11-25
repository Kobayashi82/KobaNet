// Push mirrors from the Gitea at home to the Gitea on the VPS and, optionally, to GitLab.com: one per repo and
// destination, synced on every commit (and every 8 h). Run it on the PC (Node 18 or newer) whenever there are new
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
// HOME_TOKEN (Gitea at home): write:repository and read:user. Optional: without it, git's stored credential for
//   HOME_URL is used.
// HOME_URL (default http://localhost:3000), VPS_URL (default https://gitea.<DOMAIN>, from DOMAIN), VPS_USER (default
//   the user of VPS_TOKEN), GITLAB_URL (default https://gitlab.com).
// --replace: deletes the existing mirrors (to the VPS and GitLab) and creates them again (new token).
// --no-vps / --no-gitlab: skip that destination.
//
// New repos and organizations get the same visibility as at home. The .profile repos (Gitea's profile README) go to
// GitLab's equivalents: <user>/<user> for the user and <group>/gitlab-profile for a group.
// On GitLab, branch protection is removed (a mirror must accept force-pushes) and the default branch is set to the
// one at home, once the first sync has arrived.
import { execFileSync } from 'node:child_process';

const arg = (a) => process.argv.includes(a);
const replace = arg('--replace');
const trim = (u) => (u || '').replace(/\/$/, '');
const HOME = trim(process.env.HOME_URL || 'http://localhost:3000');
const VPS = trim(process.env.VPS_URL || (process.env.DOMAIN ? `https://gitea.${process.env.DOMAIN}` : ''));
const GITLAB = trim(process.env.GITLAB_URL || 'https://gitlab.com');
const groupMap = Object.fromEntries((process.env.GITLAB_GROUPS || '').split(',').filter(Boolean)
  .map((p) => p.split('=').map((s) => s.trim())));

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
if (!vpsToken && !glToken) {
  console.error('No hay a dónde copiar: faltan VPS_URL (o DOMAIN) y VPS_TOKEN, o GITLAB_TOKEN. Mira el principio de este archivo.');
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
const ok = (r) => r.status >= 200 && r.status < 300;
const msg = (r) => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body.message ?? r.body.error ?? r.body));
const fail = (what, r) => `${what}: ${r.status} ${msg(r)}`;
const visibility = (priv) => (priv ? 'private' : 'public');
const norm = (u) => u.toLowerCase().replace(/\/$/, '').replace(/\.git$/, '');
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// -- Who we are on each side.
let vpsUser, glUser;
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

const repos = [];
for (let page = 1; ; page++) {
  const r = await home('GET', `/repos/search?private=true&limit=50&page=${page}`);
  if (r.status !== 200) { console.error(fail('No puedo listar los repos de casa', r)); process.exit(1); }
  repos.push(...r.body.data);
  if (r.body.data.length < 50) break;
}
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
console.log(`\nEstado de cada uno: en el Gitea de casa, el repo → Configuración → Repositorio → Espejos.`);
