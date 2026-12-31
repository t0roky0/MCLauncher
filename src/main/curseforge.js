'use strict';
const m = require('./modrinth');
const LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const SORT = { downloads: 6, relevance: 2, updated: 3, newest: 11 };
const isId = id => /^cf-\d+$/.test(String(id));
const number = id => { if (!isId(id)) throw new Error('Bad CurseForge ID'); return String(id).slice(3); };
const configured = () => !!require('./catalog-keys').keys().curseforge;
async function get(route) {
  const key = require('./catalog-keys').keys().curseforge;
  if (!key) throw new Error('CurseForge ещё не подключён: нужен ключ API.');
  return require('./net').getJson(`https://api.curseforge.com/v1${route}`, { headers: { 'x-api-key': key }, retries: 1, timeout: 15000 });
}
function searchParams(q) {
  const p = new URLSearchParams({ gameId: '432', classId: '6', searchFilter: String(q.query || '').slice(0, 200), sortField: String(SORT[q.index] || 6), sortOrder: 'desc', index: String(Math.max(0, Math.min(9950, Number(q.offset) || 0))), pageSize: String(Math.max(1, Math.min(50, Number(q.limit) || 24))) });
  if (LOADER[q.loader]) p.set('modLoaderType', LOADER[q.loader]);
  if (q.gameVersion) p.set('gameVersion', q.gameVersion);
  return p;
}
function slimHit(p) {
  const files = p.latestFilesIndexes || [];
  return { id: `cf-${p.id}`, source: 'curseforge', slug: p.slug, type: 'mod', title: p.name, author: (p.authors || []).map(x => x.name).join(', '), authors: (p.authors || []).map(x => x.name), description: p.summary || '', icon: p.logo?.thumbnailUrl || '', downloads: p.downloadCount || 0, follows: p.thumbsUpCount || 0, created: p.dateReleased || p.dateCreated || '', updated: p.dateModified || '', categories: (p.categories || []).map(x => x.slug), loaders: Object.keys(LOADER).filter(l => files.some(f => f.modLoader === LOADER[l])), sourceUrl: p.links?.sourceUrl || '', url: `https://www.curseforge.com/minecraft/mc-mods/${encodeURIComponent(p.slug)}`, gameVersions: [...new Set(files.map(x => x.gameVersion))] };
}
const categoryAliases = { technology: 'technology', magic: 'magic', adventure: 'adventure-rpg', decoration: 'cosmetic', worldgen: 'world-gen', mobs: 'mobs', storage: 'storage', equipment: 'armor-weapons-tools', library: 'library-api', utility: 'utility-qol', optimization: 'performance' };
let categories;
async function search(q) {
  const p = searchParams(q);
  if (q.categories?.length) {
    categories ||= get('/categories?gameId=432&classId=6').then(r => r.data).catch(e => { categories = null; throw e; });
    const list = await categories;
    const c = list.find(x => x.slug === categoryAliases[q.categories[0]] || x.slug === q.categories[0]);
    if (!c) return { hits: [], total: 0, warning: 'curseforge-category' };
    p.set('categoryId', c.id);
  }
  const r = await get(`/mods/search?${p}`);
  return { hits: (r.data || []).map(slimHit), total: Math.min(10000, r.pagination?.totalCount || 0) };
}
async function project(id) {
  const p = (await get(`/mods/${number(id)}`)).data;
  if (p.gameId !== 432 || p.classId !== 6) throw new Error('Это не мод Minecraft.');
  return { ...slimHit(p), body: p.summary || '', gallery: (p.screenshots || []).slice(0, 10).map(x => ({ url: x.url, title: x.title || '' })), distribution: p.allowModDistribution !== false };
}
function allowedDownload(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && !u.port && ['edge.forgecdn.net', 'mediafilez.forgecdn.net'].includes(u.hostname); } catch { return false; }
}
function toVersion(f) {
  const sha1 = (f.hashes || []).find(x => x.algo === 1)?.value || '';
  return { id: `cf-${f.id}`, project_id: `cf-${f.modId}`, name: f.displayName, version_number: f.displayName, version_type: ({ 1: 'release', 2: 'beta', 3: 'alpha' })[f.releaseType] || 'alpha', date_published: f.fileDate, game_versions: (f.gameVersions || []).filter(x => /^\d/.test(x)), loaders: Object.keys(LOADER).filter(l => (f.gameVersions || []).some(x => x.toLowerCase() === l)), dependencies: (f.dependencies || []).map(d => ({ project_id: `cf-${d.modId}`, dependency_type: d.relationType === 3 ? 'required' : d.relationType === 5 ? 'incompatible' : 'optional' })), files: f.isAvailable !== false && allowedDownload(f.downloadUrl) && /^[a-f0-9]{40}$/i.test(sha1) && m.safeFileName(f.fileName) === f.fileName ? [{ primary: true, filename: f.fileName, url: f.downloadUrl, hashes: { sha1 }, size: f.fileLength }] : [] };
}
async function versionsFor(id, entry) {
  const p = new URLSearchParams({ pageSize: '50' });
  if (entry) { p.set('gameVersion', entry.mcVersion); if (LOADER[entry.loader] && entry.loader !== 'quilt') p.set('modLoaderType', LOADER[entry.loader]); }
  const result = [];
  // Compatible files first; enough history for a release behind beta/alpha builds.
  for (let offset = 0; offset < 200; offset += 50) {
    p.set('index', offset);
    const r = await get(`/mods/${number(id)}/files?${p}`);
    result.push(...(r.data || []).map(toVersion).filter(v => m.primaryFile(v) && (!entry || m.pickVersion([v], entry))));
    if ((r.data || []).length < 50 || result.some(v => v.version_type === 'release')) break;
  }
  return result;
}
async function version(id, fileId) { return toVersion((await get(`/mods/${number(id)}/files/${number(fileId)}`)).data); }
async function readMeta(dir) {
  try {
    const data = JSON.parse(await require('fs').promises.readFile(require('path').join(dir, '.mcl-curseforge.json'), 'utf8'));
    return Object.fromEntries(Object.entries(data || {}).filter(([sha,v]) => /^[a-f0-9]{40}$/i.test(sha) && isId(v?.project?.id) && isId(v?.version?.id)));
  } catch { return {}; }
}
async function writeMeta(dir, data) {
  const file = require('path').join(dir, '.mcl-curseforge.json');
  await require('fs').promises.writeFile(file + '.tmp', JSON.stringify(data));
  await require('fs').promises.rename(file + '.tmp', file);
}
const updateCache = new Map();
async function updates(meta, entry) {
  if (!configured()) return {};
  const out = {};
  await require('./net').pool(Object.entries(meta), 3, async ([sha, saved]) => {
    if (!isId(saved?.project?.id)) return;
    const key = `${saved.project.id}:${entry.mcVersion}:${entry.loader}`;
    let cached = updateCache.get(key);
    if (!cached || Date.now() - cached.at > 300000) {
      const v = m.pickVersion(await versionsFor(saved.project.id, entry).catch(() => []), entry);
      cached = { at: Date.now(), v };
      if (updateCache.size > 500) updateCache.clear();
      updateCache.set(key, cached);
    }
    if (cached.v && cached.v.id !== saved.version?.id && (!saved.version.date || Date.parse(cached.v.date_published) > Date.parse(saved.version.date))) out[sha] = { id: cached.v.id, number: cached.v.version_number };
  });
  return out;
}
module.exports = { LOADER, isId, configured, searchParams, slimHit, search, project, versionsFor, version, allowedDownload, toVersion, readMeta, writeMeta, updates };
