'use strict';
// Modrinth, the pure part: which version of a mod fits an installation, what
// a search asks for, what a .mrpack says and where its files may go. No
// network and no Electron here (mods.js does the work), so the tests can load it.

const path = require('path');

const API = 'https://api.modrinth.com/v2';

// The loaders an installation runs and the Modrinth loaders whose builds it
// takes, best first: Quilt loads Fabric mods too.
const LOADERS = {
  fabric: ['fabric'],
  quilt: ['quilt', 'fabric'],
  forge: ['forge'],
  neoforge: ['neoforge'],
};

const loadersFor = (loader) => LOADERS[loader] || [];
const moddable = (entry) => !!entry && !entry.isBedrock && !!LOADERS[entry.loader];

const TYPE_RANK = { release: 0, beta: 1, alpha: 2 };

function primaryFile(version) {
  const files = (version && version.files) || [];
  return files.find((f) => f.primary) || files[0] || null;
}

// The version to put into an installation: made for its Minecraft version and
// one of its loaders; a release before a beta before an alpha, its own loader
// before a borrowed one (a Quilt build before a Fabric one), the newest of those.
function pickVersion(versions, { mcVersion, loader }) {
  const accepted = loadersFor(loader);
  const fits = (versions || []).filter(
    (v) => v && (v.game_versions || []).includes(mcVersion) && (v.loaders || []).some((l) => accepted.includes(l)) && primaryFile(v),
  );
  const loaderRank = (v) => Math.min(...(v.loaders || []).map((l) => (accepted.includes(l) ? accepted.indexOf(l) : 99)));
  const time = (v) => Date.parse(v.date_published) || 0;
  fits.sort((a, b) => (TYPE_RANK[a.version_type] ?? 3) - (TYPE_RANK[b.version_type] ?? 3) || loaderRank(a) - loaderRank(b) || time(b) - time(a));
  return fits[0] || null;
}

// A modpack's version for a loader and a Minecraft version picked in the Mods
// tab (either may be left open): a release first, the newest; a pack carries
// its own loader, so here it's the pack's own, not a borrowed one.
function pickPackVersion(versions, { loader = '', gameVersion = '' } = {}) {
  const fits = (versions || []).filter(
    (v) => v && (!loader || (v.loaders || []).includes(loader)) && (!gameVersion || (v.game_versions || []).includes(gameVersion)) && primaryFile(v),
  );
  const time = (v) => Date.parse(v.date_published) || 0;
  fits.sort((a, b) => (TYPE_RANK[a.version_type] ?? 3) - (TYPE_RANK[b.version_type] ?? 3) || time(b) - time(a));
  return fits[0] || null;
}

// What has to come with a version: the projects (or pinned versions) it requires.
function requiredDeps(version) {
  return ((version && version.dependencies) || [])
    .filter((d) => d.dependency_type === 'required' && (d.project_id || d.version_id))
    .map((d) => ({ projectId: d.project_id || '', versionId: d.version_id || '' }));
}

const incompatibleWith = (version) =>
  ((version && version.dependencies) || []).filter((d) => d.dependency_type === 'incompatible' && d.project_id).map((d) => d.project_id);

// What the tab searches: mods, modpacks, shader packs, resource packs
const TYPES = ['mod', 'modpack', 'shader', 'resourcepack'];

// A pack that's one .zip (a shader pack, a resource pack): its version for
// this game, made for it, else the newest (they mostly work across versions),
// a release first; those for the given loaders before the rest.
function pickZipVersion(versions, mcVersion, loaders = []) {
  const usable = (versions || []).filter((v) => v && primaryFile(v) && /\.zip$/i.test(primaryFile(v).filename || ''));
  const theirs = usable.filter((v) => (v.loaders || []).some((l) => loaders.includes(l)));
  const pool = theirs.length ? theirs : usable;
  const rank = (v) => ((v.game_versions || []).includes(mcVersion) ? 0 : 1) * 10 + (TYPE_RANK[v.version_type] ?? 3);
  const time = (v) => Date.parse(v.date_published) || 0;
  return [...pool].sort((a, b) => rank(a) - rank(b) || time(b) - time(a))[0] || null;
}

// A shader pack's: one for Iris/OptiFine first.
const SHADER_LOADERS = ['iris', 'optifine'];
const pickShaderVersion = (versions, mcVersion) => pickZipVersion(versions, mcVersion, SHADER_LOADERS);
// A resource pack's: the game's own (Modrinth's "minecraft" loader) first.
const pickResourcePackVersion = (versions, mcVersion) => pickZipVersion(versions, mcVersion, ['minecraft']);

// /search's facets: AND between the inner lists, OR inside one.
function searchFacets({ type = 'mod', loader = '', gameVersion = '', categories = [] } = {}) {
  const facets = [[`project_type:${TYPES.includes(type) ? type : 'mod'}`]];
  if (loader) facets.push([`categories:${loader}`]);
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  for (const c of categories || []) if (c) facets.push([`categories:${c}`]);
  return JSON.stringify(facets);
}

const SORTS = ['relevance', 'downloads', 'follows', 'newest', 'updated'];

function searchUrl(q = {}) {
  const p = new URLSearchParams();
  if (q.query) p.set('query', String(q.query).slice(0, 200));
  p.set('facets', searchFacets(q));
  p.set('index', SORTS.includes(q.index) ? q.index : 'relevance');
  p.set('offset', String(Math.max(0, Math.floor(Number(q.offset) || 0))));
  p.set('limit', String(Math.min(50, Math.max(1, Math.floor(Number(q.limit) || 20)))));
  return `${API}/search?${p}`;
}

// Where a file named in a pack, or in a mod's version, may come from (the
// .mrpack format's own list) — nothing else is downloaded.
const DOWNLOAD_HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com'];

function allowedDownload(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && DOWNLOAD_HOSTS.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

// A path inside the installation's folder, written the pack's way (forward
// slashes, relative): normalized, or null when it would land outside it.
function safeRelPath(p) {
  const s = String(p || '');
  if (!s || s.length > 400 || /[\0:*?"<>|]/.test(s) || /^[\\/]/.test(s)) return null;
  const parts = s.split(/[\\/]+/).filter((x) => x && x !== '.');
  if (!parts.length || parts.some((x) => x === '..' || /[. ]$/.test(x))) return null;
  const rel = parts.join('/');
  return path.posix.normalize(rel) === rel ? rel : null;
}

// A mod file's own name: one segment, a .jar.
function safeFileName(name) {
  const s = path.basename(String(name || ''));
  return /^[^\\/:*?"<>|\0]{1,200}\.jar$/i.test(s) && !/^\.+$/.test(s) ? s : null;
}

// A shader pack's: one segment, a .zip.
function safeShaderName(name) {
  const s = path.basename(String(name || ''));
  return /^[^\\/:*?"<>|\0]{1,200}\.zip$/i.test(s) && !/^\.+$/.test(s) ? s : null;
}

// ---- a pack of one's own, as a .mrpack (Modrinth's format, any launcher reads it) ----
const PACK_LOADER_KEYS = { fabric: 'fabric-loader', quilt: 'quilt-loader', forge: 'forge', neoforge: 'neoforge' };

// files: [{ path, sha1, sha512, size, url }] — what Modrinth has (the rest goes in overrides/)
function buildMrpackIndex({ name, versionId = '1.0.0', summary = '', mcVersion, loader, loaderVersion, files }) {
  const dependencies = { minecraft: String(mcVersion) };
  if (PACK_LOADER_KEYS[loader] && loaderVersion) dependencies[PACK_LOADER_KEYS[loader]] = String(loaderVersion).split(' ')[0];
  return {
    formatVersion: 1,
    game: 'minecraft',
    versionId: String(versionId),
    name: String(name || 'Modpack').slice(0, 60),
    summary: String(summary || ''),
    files: (files || []).filter((f) => safeRelPath(f.path) && allowedDownload(f.url)).map((f) => ({
      path: safeRelPath(f.path),
      hashes: { sha1: f.sha1, sha512: f.sha512 },
      env: { client: 'required', server: f.path.startsWith('mods/') ? 'required' : 'unsupported' },
      downloads: [f.url],
      fileSize: f.size || 0,
    })),
    dependencies,
  };
}

const PACK_LOADERS = { 'fabric-loader': 'fabric', 'quilt-loader': 'quilt', forge: 'forge', neoforge: 'neoforge' };

// modrinth.index.json → what to make: the Minecraft version, the loader, the
// files the client needs. Throws on a pack this can't install.
function parseMrpackIndex(index) {
  if (!index || typeof index !== 'object') throw new Error('В сборке нет modrinth.index.json.');
  if (index.formatVersion !== 1) throw new Error(`Неизвестный формат сборки (${index.formatVersion}).`);
  if (index.game !== 'minecraft') throw new Error('Сборка не для Minecraft.');
  const deps = index.dependencies || {};
  const mcVersion = String(deps.minecraft || '');
  if (!mcVersion) throw new Error('В сборке не указана версия Minecraft.');
  let loader = 'vanilla';
  let loaderVersion = '';
  for (const [key, name] of Object.entries(PACK_LOADERS)) {
    if (deps[key]) {
      loader = name;
      loaderVersion = String(deps[key]);
      break;
    }
  }
  const files = [];
  for (const f of Array.isArray(index.files) ? index.files : []) {
    if (!f || (f.env && f.env.client === 'unsupported')) continue;
    const rel = safeRelPath(f.path);
    if (!rel) throw new Error(`Недопустимый путь в сборке: ${String(f.path).slice(0, 120)}`);
    const hashes = f.hashes || {};
    if (!/^[0-9a-f]{40}$/i.test(hashes.sha1 || '')) throw new Error(`Нет SHA-1 для ${rel}.`);
    const urls = (Array.isArray(f.downloads) ? f.downloads : []).filter(allowedDownload);
    if (!urls.length) throw new Error(`Нет разрешённой ссылки для ${rel}.`);
    files.push({
      path: rel,
      sha1: hashes.sha1.toLowerCase(),
      sha512: /^[0-9a-f]{128}$/i.test(hashes.sha512 || '') ? hashes.sha512.toLowerCase() : '',
      urls,
      size: Number(f.fileSize) || 0,
      optional: !!(f.env && f.env.client === 'optional'),
    });
  }
  return {
    name: String(index.name || '').trim().slice(0, 40) || 'Modpack',
    versionId: String(index.versionId || ''),
    summary: String(index.summary || ''),
    mcVersion,
    loader,
    loaderVersion,
    files,
  };
}

// An entry of the pack's zip → where it goes in the installation folder:
// overrides/ first, then client-overrides/ over them; anything else, nowhere.
function overrideTarget(entryName) {
  const m = /^(client-overrides|overrides)\/(.+)$/.exec(String(entryName || '').replace(/\\/g, '/'));
  if (!m) return null;
  const rel = safeRelPath(m[2]);
  return rel ? { rel, client: m[1] === 'client-overrides' } : null;
}

// What the UI needs of a search hit (the hit's own lists of every version are long).
const isRelease = (v) => /^\d+\.\d+(\.\d+)?$/.test(String(v));

function slimHit(h) {
  return {
    id: h.project_id,
    source: 'modrinth',
    created: h.date_created || '',
    gameVersions: h.versions || [],
    slug: h.slug,
    type: h.project_type,
    title: h.title,
    author: h.author,
    description: h.description,
    icon: h.icon_url || '',
    downloads: h.downloads || 0,
    follows: h.follows || 0,
    categories: h.display_categories || h.categories || [],
    updated: h.date_modified || '',
    clientSide: h.client_side || '',
    serverSide: h.server_side || '',
    color: h.color ?? null,
    gallery: (h.gallery || []).slice(0, 1),
    featured: h.featured_gallery || '',
    latestMc: (h.versions || []).slice(-1)[0] || '',
    // a card's line: the loaders it's made for, its Minecraft from — to (releases, as Modrinth lists them: oldest first)
    loaders: (h.categories || []).filter((c) => LOADERS[c]),
    mcFrom: (h.versions || []).find(isRelease) || '',
    mcTo: (h.versions || []).filter(isRelease).slice(-1)[0] || '',
  };
}

function slimVersion(v) {
  const f = primaryFile(v);
  return {
    id: v.id,
    projectId: v.project_id,
    name: v.name,
    number: v.version_number,
    type: v.version_type,
    date: v.date_published,
    downloads: v.downloads || 0,
    loaders: v.loaders || [],
    gameVersions: v.game_versions || [],
    file: f ? { name: f.filename, size: f.size || 0 } : null,
    deps: requiredDeps(v).length,
  };
}

module.exports = {
  API,
  SORTS,
  DOWNLOAD_HOSTS,
  loadersFor,
  moddable,
  primaryFile,
  pickVersion,
  pickPackVersion,
  requiredDeps,
  incompatibleWith,
  searchFacets,
  searchUrl,
  allowedDownload,
  safeRelPath,
  safeFileName,
  safeShaderName,
  pickShaderVersion,
  pickResourcePackVersion,
  buildMrpackIndex,
  parseMrpackIndex,
  overrideTarget,
  slimHit,
  slimVersion,
};
