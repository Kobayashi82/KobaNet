// Push mirrors from the Gitea at home to the Gitea on the VPS: one per repo, synced on every commit (and every 8 h).
// Run it on the PC (Node 18 or newer), whenever there are new repos; the ones that already have it are left alone.
//
//   PowerShell:  $env:VPS_TOKEN = "<token del Gitea del VPS>"; $env:HOME_TOKEN = "<token del Gitea de casa>"
//                node scripts/gitea-mirrors.mjs
//
// VPS_TOKEN (Gitea on the VPS → Configuración → Aplicaciones): write:repository, write:organization, write:user.
//   It is stored in each mirror: keep it (delete it there and every mirror stops).
// HOME_TOKEN (Gitea at home): write:repository and read:user. Optional: without it, git's stored credential for
//   HOME_URL is used.
// HOME_URL (default http://localhost:3000), VPS_URL (default https://gitea.<DOMAIN>, from DOMAIN), VPS_USER (default
//   the user of VPS_TOKEN). --replace: deletes the existing mirrors to the VPS and creates them again (new token).
import { execFileSync } from 'node:child_process';

const HOME = (process.env.HOME_URL || 'http://localhost:3000').replace(/\/$/, '');
const VPS = (process.env.VPS_URL || (process.env.DOMAIN ? `https://gitea.${process.env.DOMAIN}` : '')).replace(/\/$/, '');
const vpsToken = process.env.VPS_TOKEN;
const replace = process.argv.includes('--replace');
if (!VPS || !vpsToken) {
  console.error('Faltan VPS_URL (o DOMAIN) y VPS_TOKEN. Mira el principio de este archivo.');
  process.exit(1);
}

let homeAuth;
if (process.env.HOME_TOKEN) {
  homeAuth = `token ${process.env.HOME_TOKEN}`;
} else {
  const u = new URL(HOME);
  const out = execFileSync('git', ['credential', 'fill'], {
    input: `protocol=${u.protocol.slice(0, -1)}\nhost=${u.host}\n\n`, encoding: 'utf8',
  });
  const get = (k) => (out.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1];
  homeAuth = 'Basic ' + Buffer.from(`${get('username')}:${get('password')}`).toString('base64');
}

async function api(base, auth, method, path, body) {
  const r = await fetch(`${base}/api/v1${path}`, {
    method, headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}
const home = (m, p, b) => api(HOME, homeAuth, m, p, b);
const vps = (m, p, b) => api(VPS, `token ${vpsToken}`, m, p, b);
const fail = (what, r) => `${what}: ${r.status} ${typeof r.body === 'string' ? r.body : r.body.message}`;

const me = await vps('GET', '/user');
if (me.status !== 200) { console.error(fail('El token del VPS no vale', me)); process.exit(1); }
const vpsUser = process.env.VPS_USER || me.body.login;

const repos = [];
for (let page = 1; ; page++) {
  const r = await home('GET', `/repos/search?private=true&limit=50&page=${page}`);
  if (r.status !== 200) { console.error(fail('No puedo listar los repos de casa', r)); process.exit(1); }
  repos.push(...r.body.data);
  if (r.body.data.length < 50) break;
}

// -- The organizations of those repos, created on the VPS (private) if they aren't there.
for (const org of new Set(repos.map((r) => r.owner.login).filter((o) => o !== vpsUser))) {
  if ((await vps('GET', `/orgs/${org}`)).status === 200) continue;
  const r = await vps('POST', '/orgs', { username: org, visibility: 'private' });
  console.log(r.status === 201 ? `organización ${org}: creada` : fail(`organización ${org}`, r));
}

for (const repo of repos) {
  const name = repo.full_name;
  if (repo.mirror) { console.log(`${name}: es un espejo de otro sitio, lo salto`); continue; }
  // .profile repos (profile README) keep different links in each Gitea, so they aren't mirrored.
  if (repo.name === '.profile') { console.log(`${name}: perfil, cada Gitea tiene el suyo, lo salto`); continue; }
  const target = `${VPS}/${name}.git`;
  const mine = ((await home('GET', `/repos/${name}/push_mirrors`)).body || []).filter((m) => m.remote_address === target);
  if (mine.length && !replace) { console.log(`${name}: ya tiene espejo`); continue; }
  for (const m of mine) await home('DELETE', `/repos/${name}/push_mirrors/${m.remote_name}`);

  if ((await vps('GET', `/repos/${name}`)).status !== 200) {
    const path = repo.owner.login === vpsUser ? '/user/repos' : `/orgs/${repo.owner.login}/repos`;
    const r = await vps('POST', path, { name: repo.name, description: repo.description, private: true });
    if (r.status !== 201) { console.log(fail(`${name}: no se pudo crear en el VPS`, r)); continue; }
  }
  const r = await home('POST', `/repos/${name}/push_mirrors`, {
    remote_address: target, remote_username: vpsUser, remote_password: vpsToken,
    interval: '8h0m0s', sync_on_commit: true,
  });
  if (r.status !== 200 && r.status !== 201) { console.log(fail(`${name}: no se pudo añadir el espejo`, r)); continue; }
  await home('POST', `/repos/${name}/push_mirrors-sync`);
  console.log(`${name}: espejo añadido y sincronizando`);
}
console.log(`\nEstado de cada uno: en el Gitea de casa, el repo → Configuración → Repositorio → Espejos.`);
