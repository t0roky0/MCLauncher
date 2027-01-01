'use strict';
// Mods from Modrinth (the "Mods" tab): the search, a project's page, a mod put
// into an installation's mods folder with the mods it requires, the mods
// already there (Modrinth knows them by their files' SHA-1) with their
// updates, switched off or deleted, and Modrinth's modpacks (.mrpack) made
// into installations of their own. Which version fits and what a pack may
// write where is modrinth.js's (pure, tested); here, the network and the disk.
// Every file is checked against Modrinth's SHA-1 (and SHA-512) as it comes.

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const net = require('./net');
const log = require('./log');
const m = require('./modrinth');
const cf = require('./curseforge');

const LOADER_NAMES = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

const listeners = new Set();
const emit = (type, payload) => {
  // the install under way remembers how far it got (a page opened again shows it: job())
  if (type === 'progress' && running && payload) Object.assign(running.job, { name: payload.name || running.job.name, step: payload.step || 0, of: payload.of || 0, file: payload.file || '', pack: payload.pack || '' });
  for (const fn of listeners) { try { fn(type, payload); } catch { /* a listener's */ } }
};

const get = (p) => net.getJson(`${m.API}${p}`, { retries: 2 });
const post = (p, body) => net.postJson(`${m.API}${p}`, body, { retries: 2 });
const ids = (list) => encodeURIComponent(JSON.stringify(list));

function entryOf(installId) {
  const e = require('./installs').entryById(String(installId || ''));
  if (!e) throw new Error('Установка не найдена.');
  if (!m.moddable(e)) throw new Error('В этой установке нет загрузчика модов — нужна Fabric, Quilt, Forge или NeoForge.');
  return e;
}
const modsDir = (installId) => require('./installs').instanceFolder(installId, 'mods');

// ---- the catalogue -------------------------------------------------------------------------------

async function search(q = {}) {
  return require('./catalog').search(q);
}

async function project(id) {
  if (cf.isId(id)) return cf.project(id);
  const p = await get(`/project/${encodeURIComponent(String(id))}`);
  return {
    id: p.id, slug: p.slug, type: p.project_type, title: p.title, description: p.description,
    body: String(p.body || '').slice(0, 30000), icon: p.icon_url || '', downloads: p.downloads || 0, follows: p.followers || 0,
    categories: p.categories || [], loaders: p.loaders || [], gameVersions: (p.game_versions || []).slice(-40),
    gallery: (p.gallery || []).slice(0, 10).map((g) => ({ url: g.url, title: g.title || '' })),
    clientSide: p.client_side || '', serverSide: p.server_side || '', updated: p.updated || '', license: (p.license && p.license.id) || '',
    url: `https://modrinth.com/${p.project_type === 'modpack' ? 'modpack' : 'mod'}/${p.slug}`,
  };
}

// A project's versions; for an installation: only those made for it
async function versionsFor(id, entry) {
  if (cf.isId(id)) return cf.versionsFor(id, entry);
  const qs = new URLSearchParams();
  if (entry) {
    qs.set('loaders', JSON.stringify(m.loadersFor(entry.loader)));
    qs.set('game_versions', JSON.stringify([entry.mcVersion]));
  }
  return get(`/project/${encodeURIComponent(String(id))}/version${entry ? `?${qs}` : ''}`);
}

async function versions(id, installId) {
  const e = installId ? entryOf(installId) : null;
  return (await versionsFor(id, e)).slice(0, 60).map(m.slimVersion);
}

// ---- what's in an installation's mods folder ------------------------------------------------------

const hashes = new Map(); // file path → { stamp, sha1 }
async function sha1Of(file) {
  const st = await fsp.stat(file);
  const stamp = `${st.size}:${st.mtimeMs}`;
  const known = hashes.get(file);
  if (known && known.stamp === stamp) return known.sha1;
  const sha1 = crypto.createHash('sha1').update(await fsp.readFile(file)).digest('hex');
  hashes.set(file, { stamp, sha1 });
  return sha1;
}

const isModFile = (n) => /\.jar(\.disabled)?$/i.test(n);

async function installed(installId) {
  const e = entryOf(installId);
  const dir = modsDir(installId);
  const names = (await fsp.readdir(dir, { withFileTypes: true })).filter((d) => d.isFile() && isModFile(d.name)).map((d) => d.name);
  const files = [];
  for (const name of names) {
    const full = path.join(dir, name);
    files.push({ file: name, enabled: !/\.disabled$/i.test(name), size: (await fsp.stat(full)).size, sha1: await sha1Of(full) });
  }
  if (!files.length) return [];
  const all = files.map((f) => f.sha1);
  // Modrinth's word on each file, the projects behind them, a newer version for this installation
  const [known, newer] = await Promise.all([
    post('/version_files', { hashes: all, algorithm: 'sha1' }).catch(() => ({})),
    post('/version_files/update', { hashes: all, algorithm: 'sha1', loaders: m.loadersFor(e.loader), game_versions: [e.mcVersion] }).catch(() => ({})),
  ]);
  const projectIds = [...new Set(Object.values(known || {}).map((v) => v.project_id).filter(Boolean))];
  const projects = projectIds.length ? await get(`/projects?ids=${ids(projectIds)}`).catch(() => []) : [];
  const byId = new Map((projects || []).map((p) => [p.id, p]));
  const cfMeta = await cf.readMeta(dir);
  const cfUpdates = await cf.updates(Object.fromEntries(files.filter(f => cfMeta[f.sha1]).map(f => [f.sha1, cfMeta[f.sha1]])), e).catch(() => ({}));
  return files.map((f) => {
    const saved = cfMeta[f.sha1];
    if (saved) return { ...f, project: saved.project, version: saved.version, update: cfUpdates[f.sha1] || null };
    const v = (known || {})[f.sha1];
    const p = v && byId.get(v.project_id);
    const up = (newer || {})[f.sha1];
    return {
      ...f,
      project: v ? { id: v.project_id, slug: p ? p.slug : '', title: p ? p.title : f.file, icon: p ? p.icon_url || '' : '', description: p ? p.description : '' } : null,
      version: v ? { id: v.id, number: v.version_number } : null,
      update: v && up && up.id !== v.id ? { id: up.id, number: up.version_number } : null,
    };
  }).sort((a, b) => String(a.project ? a.project.title : a.file).localeCompare(String(b.project ? b.project.title : b.file)));
}

// ---- putting mods in -------------------------------------------------------------------------------

// One install at a time; the one under way can be called off (cancel): its
// downloads stop, and a modpack's half-made installation goes.
let running = null; // { controller, job: { name, step, of, file, pack } }
async function exclusive(fn) {
  if (running) throw new Error('Уже идёт установка — дождитесь её.');
  running = { controller: new AbortController(), job: { name: '', step: 0, of: 0, file: '', pack: '' } };
  try {
    return await fn();
  } finally {
    running = null;
  }
}
const signal = () => (running ? running.controller.signal : undefined);
const stopped = () => { const s = signal(); if (s && s.aborted) throw net.abortError(); };

// what's being installed now (null: nothing), for a page opened while it runs
const job = () => (running ? { ...running.job } : null);

function cancel() {
  if (!running) return false;
  running.controller.abort();
  log.info('Mods: the install under way was cancelled.');
  return true;
}

function importLocal(installId, files) {
  return exclusive(async () => {
    entryOf(installId);
    const result = await require('./local-mods').importFiles(modsDir(installId), files);
    if (result.added.length) emit('changed', { installId });
    return { ...result, list: await installed(installId) };
  });
}

// A version's primary file onto disk at `dest`, checked; any of its mirrors
async function fetchFile(file, dest, onBytes) {
  const urls = [file.url, ...(file.urls || [])].filter(Boolean).filter(url => m.allowedDownload(url) || file.source === 'curseforge' && cf.allowedDownload(url));
  if (!urls.length) throw new Error(`Нет разрешённой ссылки для ${path.basename(dest)}.`);
  let last;
  for (const url of urls) {
    stopped();
    try {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await net.download(url, dest, { sha1: file.sha1 || (file.hashes || {}).sha1, sha512: file.sha512 || (file.hashes || {}).sha512, size: file.size || undefined, onBytes, signal: signal() });
      return;
    } catch (e) {
      if (e && e.cancelled) throw e;
      last = e;
    }
  }
  throw last;
}

// What installing `projectId` brings: its version and the required mods not
// there yet, each the version that fits the installation.
async function plan(entry, projectId, versionId, have, knownProjects = []) {
  const out = [];
  const seen = new Set(have);
  const titles = new Map();
  async function add(pid, vid, root) {
    if (!root && cf.isId(pid)) {
      const info = await project(pid);
      if (!info.distribution) throw new Error(`Автор «${info.title}» запретил загрузку через сторонние приложения.`);
      if (knownProjects.some(p => p.slug && p.slug === info.slug && p.title.toLowerCase() === info.title.toLowerCase())) return;
    }
    const v = vid ? cf.isId(pid) ? await cf.version(pid, vid) : await get(`/version/${encodeURIComponent(vid)}`) : m.pickVersion(await versionsFor(pid, entry), entry);
    if (!v) {
      if (!titles.has(pid)) titles.set(pid, (await get(`/project/${encodeURIComponent(pid)}`).catch(() => ({}))).title || pid);
      throw new Error(root
        ? `У «${titles.get(pid)}» нет версии для ${entry.mcVersion} ${entry.loader}.`
        : `Нужен мод «${titles.get(pid)}», но для ${entry.mcVersion} ${entry.loader} его нет.`);
    }
    if (v.project_id !== pid || !m.pickVersion([v], entry)) throw new Error('Файл не подходит для выбранной сборки.');
    if (seen.has(v.project_id)) return;
    if (seen.size >= 150) throw new Error('Слишком много зависимостей мода.');
    seen.add(v.project_id);
    out.push(v);
    for (const d of m.requiredDeps(v)) {
      if (d.projectId && seen.has(d.projectId)) continue;
      if (!d.projectId && d.versionId) {
        const pinned = await get(`/version/${encodeURIComponent(d.versionId)}`);
        if (seen.has(pinned.project_id)) continue;
        await add(pinned.project_id, d.versionId, false);
      } else await add(d.projectId, '', false);
    }
  }
  await add(projectId, versionId, true);
  return out;
}

// replace: the file it takes the place of (an update)
function install(installId, projectId, { versionId = '', replace = '' } = {}) {
  return exclusive(async () => {
    const e = entryOf(installId);
    const dir = modsDir(installId);
    const now = await installed(installId);
    const rootProject = await project(projectId);
    const rootInfo = cf.isId(projectId) ? rootProject : null;
    if (rootInfo && !rootInfo.distribution) throw new Error('Автор запретил загрузку этого мода через сторонние приложения.');
    if (!replace && now.some(f => f.project?.slug && f.project.slug === rootProject.slug)) throw new Error('Этот мод уже установлен.');
    const have = now.filter((f) => f.project && f.file !== replace).map((f) => f.project.id);
    if (!replace && have.includes(projectId)) throw new Error('Этот мод уже стоит в установке.');
    const list = await plan(e, String(projectId), String(versionId || ''), have, now.map(f => f.project).filter(Boolean));
    if (rootInfo && list.some(v => m.incompatibleWith(v).some(id => have.includes(id) || list.some(x => x.project_id === id)))) throw new Error('Найдены несовместимые моды. Проверь состав сборки.');
    const metadata = rootInfo ? await cf.readMeta(dir) : null;
    const done = [];
    const undo = () => Promise.all(done.map((d) => fsp.rm(path.join(dir, d.file), { force: true }))).catch(() => {});
    for (const [i, v] of list.entries()) {
      if (signal() && signal().aborted) { await undo(); throw net.abortError(); }
      const f = m.primaryFile(v);
      const name = m.safeFileName(f && f.filename);
      if (!name) throw new Error(`Странное имя файла у «${v.name}».`);
      emit('progress', { installId, step: i + 1, of: list.length, name: v.name, file: name });
      try {
        if (cf.isId(v.project_id)) {
          const dest = path.join(dir, name);
          if (fs.existsSync(dest)) {
            if (await sha1Of(dest) === f.hashes.sha1) {
              if (v.project_id === projectId) throw new Error('Этот файл мода уже установлен.');
              continue;
            }
            throw new Error(`Файл ${name} уже существует. Удали старую версию перед установкой.`);
          }
          if (fs.existsSync(`${dest}.disabled`)) throw new Error(`Мод ${name} уже установлен и выключен.`);
          await fetchFile({ ...f, source: 'curseforge' }, dest);
        } else await fetchFile(f, path.join(dir, name));
      } catch (err) {
        if (rootInfo || err && err.cancelled) await undo();
        throw err;
      }
      done.push({ projectId: v.project_id, name: v.name, number: v.version_number, file: name });
      if (metadata) {
        const info = v.project_id === projectId ? rootInfo : await project(v.project_id).catch(() => ({ id: v.project_id, title: v.name, icon: '', slug: '' }));
        metadata[f.hashes.sha1] = { project: { id: info.id, title: info.title, icon: info.icon, slug: info.slug, source: 'curseforge' }, version: { id: v.id, number: v.version_number, date: v.date_published } };
      }
    }
    if (metadata) {
      try { await cf.writeMeta(dir, metadata); }
      catch (err) { await undo(); throw err; }
    }
    if (replace && m.safeFileName(replace.replace(/\.disabled$/i, '')) && !done.some((d) => d.file === replace)) {
      await fsp.rm(path.join(dir, path.basename(replace)), { force: true });
    }
    log.info(`Mods: ${e.name} ← ${done.map((d) => `${d.name} ${d.number}`).join(', ')}.`);
    emit('changed', { installId });
    return { added: done, list: await installed(installId) };
  });
}

async function update(installId, file) {
  const now = await installed(installId);
  const f = now.find((x) => x.file === file);
  if (!f || !f.update) throw new Error('Для этого мода нет обновления.');
  return install(installId, f.project.id, { versionId: f.update.id, replace: f.file });
}

function modPath(installId, file) {
  const name = path.basename(String(file || ''));
  if (name !== String(file) || !isModFile(name)) throw new Error('Не файл мода.');
  return path.join(modsDir(installId), name);
}

async function remove(installId, file) {
  entryOf(installId);
  await fsp.rm(modPath(installId, file), { force: true });
  emit('changed', { installId });
  return installed(installId);
}

// on/off: Fabric and Forge skip a mod named .jar.disabled
async function toggle(installId, file) {
  entryOf(installId);
  const from = modPath(installId, file);
  const to = /\.disabled$/i.test(from) ? from.replace(/\.disabled$/i, '') : `${from}.disabled`;
  await fsp.rename(from, to);
  emit('changed', { installId });
  return installed(installId);
}

// ---- modpacks: a .mrpack made into an installation of its own ----------------------------------------

// A .mrpack on disk → a new installation: its files from where it names them
// (checked by their hashes), then its own files over them (overrides/, then
// client-overrides/). Half a pack is no installation: on any failure it goes.
async function unpackMrpack(packFile, { title = '', tag = 'file' } = {}) {
  const installs = require('./installs');
  const config = require('./config');
  const AdmZip = require('adm-zip');
  let entry = null;
  try {
    const zip = new AdmZip(packFile);
    const index = zip.getEntry('modrinth.index.json');
    let raw = null;
    try { raw = index ? JSON.parse(zip.readAsText(index)) : null; } catch { raw = null; }
    const pack = m.parseMrpackIndex(raw);
    if (pack.loader !== 'vanilla' && !pack.loaderVersion) throw new Error('В сборке не указана версия загрузчика.');
    const name = (title || pack.name).slice(0, 40);
    entry = installs.create({ name, mcVersion: pack.mcVersion, loader: pack.loader, loaderVersion: pack.loaderVersion, iconId: 'grass' });
    const dir = config.dirs.instance(entry.id);
    const files = pack.files.filter((x) => !x.optional);
    let n = 0;
    await net.pool(files, 4, async (x) => {
      await fetchFile({ urls: x.urls, sha1: x.sha1, sha512: x.sha512, size: x.size }, path.join(dir, ...x.path.split('/')));
      emit('progress', { pack: tag, step: ++n, of: files.length, name, file: path.posix.basename(x.path) });
    }, signal());
    stopped();
    const entries = zip.getEntries().filter((z) => !z.isDirectory).map((z) => ({ z, t: m.overrideTarget(z.entryName) })).filter((x) => x.t);
    for (const { z, t } of entries.sort((a, b) => Number(a.t.client) - Number(b.t.client))) {
      const dest = path.join(dir, ...t.rel.split('/'));
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, z.getData());
    }
    log.info(`Modpack: ${pack.name} ${pack.versionId} → ${entry.name} (${pack.mcVersion} ${pack.loader} ${pack.loaderVersion}, ${files.length} files, ${entries.length} of its own).`);
    emit('changed', { installId: entry.id });
    return entry;
  } catch (e) {
    if (entry) await installs.remove(entry.id).catch(() => {});
    throw e;
  }
}

// One of Modrinth's modpacks
function installPack(projectId, { versionId = '', loader = '', gameVersion = '' } = {}) {
  return exclusive(async () => {
    const info = await project(projectId);
    if (info.type !== 'modpack') throw new Error('Это не сборка.');
    const all = await versionsFor(projectId, null);
    const v = versionId ? all.find((x) => x.id === versionId) : m.pickPackVersion(all, { loader, gameVersion });
    if (!v && (loader || gameVersion)) throw new Error(`У сборки нет версии для ${[loader && (LOADER_NAMES[loader] || loader), gameVersion].filter(Boolean).join(' ')} — выберите другое ядро или версию.`);
    const f = v && m.primaryFile(v);
    if (!f || !/\.mrpack$/i.test(f.filename)) throw new Error('У сборки нет файла .mrpack.');
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'mcl-mrpack-'));
    try {
      emit('progress', { pack: projectId, step: 0, of: 1, name: info.title, file: f.filename });
      const packFile = path.join(tmp, 'pack.mrpack');
      await fetchFile(f, packFile);
      return await unpackMrpack(packFile, { title: info.title, tag: projectId });
    } finally {
      fs.rm(tmp, { recursive: true, force: true }, () => {});
    }
  });
}

// A .mrpack from the disk: a friend's, one made here, one from another launcher or modrinth.com
function installPackFile(file) {
  return exclusive(async () => {
    const f = String(file || '');
    if (!/\.mrpack$/i.test(f) || !fs.existsSync(f)) throw new Error('Это не файл сборки (.mrpack).');
    if ((await fsp.stat(f)).size > 512 * 1024 * 1024) throw new Error('Файл сборки слишком большой.');
    return unpackMrpack(f, { tag: 'file' });
  });
}

// ---- a pack of one's own: an installation into a .mrpack to give a friend ------------------------------
// What Modrinth has (mods, shader and resource packs, known by their files'
// SHA-1) goes in by its download link; the rest — mods from elsewhere, the
// mods' settings (config/) — goes inside, as the pack's own files. Any
// launcher that reads Modrinth's packs installs it, this one too.
const EXPORT_DIRS = ['mods', 'shaderpacks', 'resourcepacks'];
const OWN_DIRS = ['config', 'defaultconfigs', 'kubejs'];

async function exportPack(installId, dest) {
  const e = entryOf(installId);
  const AdmZip = require('adm-zip');
  const config = require('./config');
  const root = config.dirs.instance(installId);
  const candidates = [];
  for (const sub of EXPORT_DIRS) {
    const dir = path.join(root, sub);
    let names = [];
    try { names = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const d of names) {
      if (!d.isFile() || /\.disabled$/i.test(d.name)) continue;
      if (!(sub === 'mods' ? /\.jar$/i : /\.zip$/i).test(d.name)) continue;
      const full = path.join(dir, d.name);
      const buf = await fsp.readFile(full);
      candidates.push({ rel: `${sub}/${d.name}`, full, size: buf.length, sha1: crypto.createHash('sha1').update(buf).digest('hex'), sha512: crypto.createHash('sha512').update(buf).digest('hex') });
    }
  }
  const known = candidates.length ? await post('/version_files', { hashes: candidates.map((c) => c.sha1), algorithm: 'sha1' }).catch(() => ({})) : {};
  const indexed = [];
  const zip = new AdmZip();
  for (const c of candidates) {
    const v = known[c.sha1];
    const file = v && (v.files || []).find((f) => f.hashes && f.hashes.sha1 === c.sha1);
    if (file && m.allowedDownload(file.url)) indexed.push({ path: c.rel, sha1: c.sha1, sha512: c.sha512, size: c.size, url: file.url });
    else zip.addLocalFile(c.full, `overrides/${path.posix.dirname(c.rel)}`);
  }
  for (const sub of OWN_DIRS) {
    const dir = path.join(root, sub);
    if (fs.existsSync(dir)) zip.addLocalFolder(dir, `overrides/${sub}`);
  }
  const index = m.buildMrpackIndex({ name: e.name, summary: 'Сборка из MC Launcher', mcVersion: e.mcVersion, loader: e.loader, loaderVersion: e.loaderVersion, files: indexed });
  zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2), 'utf8'));
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await new Promise((resolve, reject) => zip.writeZip(dest, (err) => (err ? reject(err) : resolve())));
  const own = candidates.length - indexed.length;
  log.info(`Modpack exported: ${e.name} → ${dest} (${indexed.length} from Modrinth, ${own} inside).`);
  return { file: dest, fromModrinth: indexed.length, inside: own, size: (await fsp.stat(dest)).size };
}

// ---- shader packs: shaderpacks/, and Iris to run them ---------------------------------------------
// Iris (Fabric, Quilt, NeoForge) or Oculus (Forge) is put in with the first
// shader pack when the installation hasn't got it — with what it needs (Sodium).
const SHADER_MOD = { fabric: 'YL57xq9U', quilt: 'YL57xq9U', neoforge: 'YL57xq9U', forge: 'GchcoXML' };
const shaderDir = (installId) => require('./installs').instanceFolder(installId, 'shaderpacks');

// A folder of packs (shaderpacks/, resourcepacks/): its .zip files and unpacked folders.
async function packsIn(dir) {
  const out = [];
  for (const d of await fsp.readdir(dir, { withFileTypes: true })) {
    if (d.isFile() && /\.zip$/i.test(d.name)) out.push({ file: d.name, size: (await fsp.stat(path.join(dir, d.name))).size });
    else if (d.isDirectory()) out.push({ file: d.name, size: 0, folder: true });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

async function removePack(dir, file) {
  const name = path.basename(String(file || ''));
  if (name !== String(file) || !name || name.startsWith('.')) throw new Error('Не пак.');
  await fsp.rm(path.join(dir, name), { recursive: true, force: true });
}

async function shaders(installId) {
  entryOf(installId);
  return packsIn(shaderDir(installId));
}

function installShader(installId, projectId, { versionId = '' } = {}) {
  return exclusive(async () => {
    const e = entryOf(installId);
    const all = await versionsFor(projectId, null);
    const v = versionId ? all.find((x) => x.id === versionId) : m.pickShaderVersion(all, e.mcVersion);
    const f = v && m.primaryFile(v);
    const name = m.safeShaderName(f && f.filename);
    if (!name) throw new Error('У этого шейдера нет файла .zip.');
    emit('progress', { installId, step: 1, of: 1, name: v.name, file: name });
    const shaderFile = path.join(shaderDir(installId), name);
    const added = [];
    const undo = () => Promise.all([shaderFile, ...added].map((x) => fsp.rm(x, { force: true }))).catch(() => {});
    try {
      await fetchFile(f, shaderFile);
    } catch (err) {
      if (err && err.cancelled) await undo();
      throw err;
    }
    // the mod that runs shader packs, if the installation hasn't got it
    let mod = null;
    const want = SHADER_MOD[e.loader];
    const have = (await installed(installId)).filter((x) => x.project).map((x) => x.project.id);
    if (want && !have.includes(want)) {
      try {
        const list = await plan(e, want, '', have);
        for (const [i, mv] of list.entries()) {
          const mf = m.primaryFile(mv);
          const mname = m.safeFileName(mf && mf.filename);
          if (!mname) continue;
          emit('progress', { installId, step: i + 1, of: list.length, name: mv.name, file: mname });
          const dest = path.join(modsDir(installId), mname);
          await fetchFile(mf, dest);
          added.push(dest);
        }
        mod = { name: e.loader === 'forge' ? 'Oculus' : 'Iris', with: list.length - 1 };
      } catch (err) {
        if (err && err.cancelled) { await undo(); throw err; }
        mod = { error: err.message };
      }
    }
    log.info(`Shaders: ${e.name} ← ${name}${mod && mod.name ? ` (+ ${mod.name})` : ''}.`);
    emit('changed', { installId });
    return { file: name, mod, list: await shaders(installId) };
  });
}

async function removeShader(installId, file) {
  entryOf(installId);
  await removePack(shaderDir(installId), file);
  return shaders(installId);
}

// ---- resource packs: resourcepacks/, switched on for the next start --------------------------------
const resourceDir = (installId) => require('./installs').instanceFolder(installId, 'resourcepacks');

// A pack on or off in the installation's options.txt (resourcePacks: the last
// one on top). Not while the game runs (it writes its own back when it closes)
// nor before its first start (a new file would lack the game's version and be
// "upgraded"): 'running' / 'new' — switched on in the game then. A pack made
// for another Minecraft goes into incompatibleResourcePacks too, else the game
// drops it from the list as no longer compatible.
async function switchResourcePack(installId, name, on, { incompatible = false } = {}) {
  if (require('./game').isRunning(installId)) return 'running';
  const file = path.join(require('./config').dirs.instance(installId), 'options.txt');
  let text;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch {
    return 'new';
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const id = `file/${name}`;
  const edit = (key, change) => {
    const at = lines.findIndex((l) => l.startsWith(`${key}:`));
    let list = [];
    if (at >= 0) {
      try { list = JSON.parse(lines[at].slice(key.length + 1)); } catch { return false; }
      if (!Array.isArray(list)) return false;
    }
    const next = change(list.filter((x) => x !== id));
    if (at >= 0) lines[at] = `${key}:${JSON.stringify(next)}`;
    else if (next.length) lines.splice(lines[lines.length - 1] === '' ? lines.length - 1 : lines.length, 0, `${key}:${JSON.stringify(next)}`);
    return true;
  };
  if (!edit('resourcePacks', (list) => (on ? [...(list.length ? list : ['vanilla']), id] : list))) return 'unreadable';
  edit('incompatibleResourcePacks', (list) => (on && incompatible ? [...list, id] : list));
  const tmp = `${file}.mcl-tmp`;
  await fsp.writeFile(tmp, lines.join(eol), 'utf8');
  await fsp.rename(tmp, file);
  return on ? 'on' : 'off';
}

async function resourcePacks(installId) {
  entryOf(installId);
  return packsIn(resourceDir(installId));
}

function installResourcePack(installId, projectId, { versionId = '' } = {}) {
  return exclusive(async () => {
    const e = entryOf(installId);
    const all = await versionsFor(projectId, null);
    const v = versionId ? all.find((x) => x.id === versionId) : m.pickResourcePackVersion(all, e.mcVersion);
    const f = v && m.primaryFile(v);
    const name = m.safeShaderName(f && f.filename);
    if (!name) throw new Error('У этого ресурспака нет файла .zip.');
    emit('progress', { installId, step: 1, of: 1, name: v.name, file: name });
    const dest = path.join(resourceDir(installId), name);
    try {
      await fetchFile(f, dest);
    } catch (err) {
      if (err && err.cancelled) await fsp.rm(dest, { force: true }).catch(() => {});
      throw err;
    }
    const enabled = await switchResourcePack(installId, name, true, { incompatible: !(v.game_versions || []).includes(e.mcVersion) })
      .catch((err) => { log.warn(`Resource packs: couldn't switch ${name} on: ${err.message}`); return 'unreadable'; });
    log.info(`Resource packs: ${e.name} ← ${name} (${enabled}).`);
    emit('changed', { installId });
    return { file: name, enabled, list: await resourcePacks(installId) };
  });
}

async function removeResourcePack(installId, file) {
  entryOf(installId);
  await removePack(resourceDir(installId), file);
  // out of the game's list too (a pack it can't find, it would only skip)
  await switchResourcePack(installId, path.basename(String(file)), false).catch(() => {});
  return resourcePacks(installId);
}

module.exports = {
  job,
  search,
  project,
  versions,
  installed,
  importLocal,
  install,
  update,
  remove,
  toggle,
  installPack,
  installPackFile,
  cancel,
  exportPack,
  shaders,
  installShader,
  removeShader,
  resourcePacks,
  installResourcePack,
  removeResourcePack,
  onEvent(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
