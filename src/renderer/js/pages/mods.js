// Mods (src/main/mods.js, Modrinth): an installation with a mod loader picked
// on top — the catalogue shows what's made for it (its loader, its Minecraft
// version), a click puts a mod in with what it requires; its mods folder as a
// list (Modrinth's names and icons, an update when there is one, on/off,
// delete); shader packs (Iris comes with the first), resource packs; Modrinth's modpacks, each
// made into an installation of its own, or one from a file (a friend's .mrpack).
// A pack of one's own: a new installation with a loader (the form), mods into
// it from here, and out as a .mrpack to give a friend.
import { h, swap, bag } from '../dom.js';
import { t, getLang } from '../i18n.js';
import { icon, blockUrl } from '../icons.js';
import { api, store, onEvent, remote } from '../core.js';
import { button, toast, confirmDialog, spinner, modal, dropdown, toggle } from '../ui.js';
import { mergeHits } from '../../../main/catalog-data.js';
const tr = (ru, en) => getLang() === 'en' ? en : ru;
const sourceName = value => value === 'curseforge' ? 'CurseForge' : 'Modrinth';

const MODDABLE = ['fabric', 'quilt', 'forge', 'neoforge'];
const LOADER_NAME = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };
const SORTS = ['downloads', 'relevance', 'updated', 'newest'];
// Modrinth's categories worth a chip (its own names)
const CATEGORIES = ['optimization', 'utility', 'decoration', 'adventure', 'magic', 'technology', 'storage', 'equipment', 'mobs', 'worldgen', 'library'];
// …and the resource packs' (their look, then their resolution)
const RESOURCE_CATEGORIES = ['vanilla-like', 'simplistic', 'realistic', 'themed', 'combat', 'tweaks', 'utility', '16x', '32x', '64x', '128x'];
const PAGE = 24;
// the modpacks' right column: a loader (Modrinth's colours for them) and a Minecraft version
const PACK_LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'];
const LOADER_COLOR = { fabric: '#dbb69b', quilt: '#c796f9', forge: '#959eef', neoforge: '#f99e6b' };
// what most packs are made for — the newest release goes before these
const POPULAR_MC = ['1.21.1', '1.20.1', '1.19.2', '1.18.2', '1.16.5', '1.12.2'];

const num = (n) => {
  const v = Number(n) || 0;
  const en = getLang() === 'en';
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}${en ? 'M' : ' млн'}`;
  if (v >= 1e3) return `${Math.round(v / 1e3)}${en ? 'K' : ' тыс.'}`;
  return String(v);
};
const moddable = (e) => e && !e.isBedrock && MODDABLE.includes(e.loader);
// Modrinth's pictures come through mcl://remote (the window loads nothing from the web itself)
const modIcon = (url, size = 'md') => h(`div.mod-icon.${size}`, url ? h('img', { src: remote(url), alt: '', draggable: false, loading: 'lazy', decoding: 'async' }) : icon('block'));

// Markdown, as plain paragraphs (no HTML from a page we don't control)
function plainText(md) {
  return String(md || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\s*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*[-_*=]{3,}\s*$/gm, '')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_`>~]/g, '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 1)
    .slice(0, 14);
}

export function mount(root, params = {}, { go }) {
  const life = bag();
  const state = {
    installId: '',
    tab: ['installed', 'packs', 'shaders', 'resources'].includes(params.tab) ? params.tab : 'catalog',
    query: '',
    sort: 'downloads',
    source: 'all',
    allVersions: false,
    browseLoader: '',
    cursor: null,
    hasMore: false,
    warnings: [],
    sourceChoices: new Map(),
    category: '',
    hits: [],
    total: 0,
    loading: false,
    installed: [],
    installing: new Set(), // project ids on their way in
    shaderFiles: [], // the installation's shaderpacks
    shadersIn: new Set(), // shader projects put in this time (the folder doesn't say whose a file is)
    resourceFiles: [], // the installation's resourcepacks
    resourcesIn: new Set(), // resource pack projects put in this time
    packLoader: '', // the modpacks' filter: '' — any
    packVersion: '',
    releases: null, // Minecraft's releases, newest first (asked for once the modpacks open)
  };
  let searchSeq = 0;

  const installs = () => (store.get('installs') || []).filter(moddable);
  const current = () => installs().find((e) => e.id === state.installId) || null;
  function pickInstall() {
    const list = installs();
    if (list.some((e) => e.id === state.installId)) return;
    const selected = (store.get('config') || {}).selectedInstall;
    state.installId = (list.find((e) => e.id === selected) || list[0] || {}).id || '';
  }

  // ---- the head: which installation, a new pack ----------------------------------------------
  const pickerBox = h('div.mods-picker');
  const newPack = button(t('mods.newPack'), { icon: 'plus', cls: 'btn-sm', onClick: () => go('newInstall', { loader: 'fabric' }) });
  root.append(h('div.page-head', h('div.page-title', t('mods.title')), h('div.grow'), pickerBox, newPack));

  // ---- what's downloading: a panel under the tabs — what, how far (a bar), the file now --------------
  const jobTitle = h('span.mods-job-title');
  const jobCount = h('span.mods-job-count');
  const jobFile = h('div.mods-job-file');
  const jobBar = h('i');
  const jobStop = button(t('mods.cancel'), { icon: 'x', cls: 'btn-sm mods-job-stop', onClick: () => { jobStop.disabled = true; api('mods:cancel').catch(() => {}); } });
  const job = h('div.mods-job', { hidden: true, role: 'status' },
    h('div.mods-job-head', spinner('sm'), jobTitle, h('span.grow'), jobCount, jobStop), h('div.mods-job-bar', jobBar), jobFile);
  let jobTimer = 0;
  function jobStart(title) {
    clearTimeout(jobTimer);
    job.hidden = false;
    job.classList.remove('done', 'failed');
    job.classList.add('waiting');
    jobTitle.textContent = title;
    jobStop.disabled = false;
    jobStop.hidden = false;
    jobCount.textContent = '';
    jobFile.textContent = t('mods.jobPreparing');
    jobBar.style.width = '0%';
  }
  // an install's error said — a cancel said as one
  function failed(err) {
    if (/cancel/i.test(String(err && err.message))) {
      jobFile.textContent = t('mods.cancelled');
      toast(t('mods.cancelled'), { kind: 'info' });
    } else {
      toast(err.message, { kind: 'error' });
      // toasts are not drawn inside the window any more: say it here too
      confirmDialog(tr('Не получилось', 'Something went wrong'), err.message, { ok: 'OK', danger: false });
    }
  }
  function jobEnd(ok) {
    if (job.hidden) return;
    job.classList.remove('waiting');
    job.classList.add(ok ? 'done' : 'failed');
    jobStop.hidden = true;
    if (ok) {
      jobBar.style.width = '100%';
      jobFile.textContent = t('mods.jobDone');
    }
    clearTimeout(jobTimer);
    jobTimer = setTimeout(() => { job.hidden = true; }, ok ? 1800 : 3500);
  }

  const tabsEl = h('div.shop-tabs.mods-tabs', { role: 'tablist' });
  const content = h('div.mods-content');
  const body = h('div.page-body.mods-body', tabsEl, job, content);
  root.append(body);

  const dropZone = h('div.mods-drop-zone', { 'aria-hidden': 'true' }, icon('folder', { scale: 8 }));
  let dragDepth = 0;
  let disposed = false;
  const resetDrop = () => { dragDepth = 0; dropZone.classList.remove('show'); };
  const hasFiles = event => Array.from(event.dataTransfer?.types || []).includes('Files');
  const dropTarget = event => event.target.closest?.('.mods-drop-target');
  const canDrop = () => state.tab === 'installed' && current() && !state.installing.size;
  content.addEventListener('dragenter', event => {
    if (!hasFiles(event) || !dropTarget(event) || !canDrop()) return;
    event.preventDefault();
    dragDepth++;
    dropZone.classList.add('show');
  });
  content.addEventListener('dragover', event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    const allowed = !!dropTarget(event) && canDrop();
    event.dataTransfer.dropEffect = allowed ? 'copy' : 'none';
    if (allowed) dropZone.classList.add('show');
    else resetDrop();
  });
  content.addEventListener('dragleave', event => {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) resetDrop();
  });
  content.addEventListener('drop', async event => {
    event.preventDefault();
    const target = dropTarget(event);
    resetDrop();
    if (!target || !canDrop()) return;
    const files = Array.from(event.dataTransfer?.files || []);
    if (!files.length) return;
    const installId = state.installId;
    state.installing.add('local-files');
    target.setAttribute('aria-busy', 'true');
    try {
      const result = await window.mcl.importModFiles(installId, files);
      if (disposed) return;
      if (state.installId === installId) state.installed = result.list;
      const parts = [];
      if (result.added.length) parts.push(tr(`Добавлено модов: ${result.added.length}`, `Mods added: ${result.added.length}`));
      if (result.skipped.length) parts.push(tr(`Уже есть: ${result.skipped.length}`, `Already present: ${result.skipped.length}`));
      if (result.rejected.length) parts.push(tr(`Не удалось добавить: ${result.rejected.map(f => f.file || '?').join(', ')}. Нужны файлы .jar.`, `Could not add: ${result.rejected.map(f => f.file || '?').join(', ')}. Use .jar files.`));
      toast(parts.join(' · '), { kind: result.rejected.length ? 'warn' : result.added.length ? 'ok' : 'info', timeout: 8000 });
    } catch (error) {
      if (!disposed) toast(error.message, { kind: 'error' });
    } finally {
      state.installing.delete('local-files');
      if (!disposed) { renderTabs(); renderContent(); }
    }
  });
  window.addEventListener('blur', resetDrop);
  window.addEventListener('dragend', resetDrop);
  window.addEventListener('drop', resetDrop);
  life.add(() => {
    disposed = true;
    window.removeEventListener('blur', resetDrop);
    window.removeEventListener('dragend', resetDrop);
    window.removeEventListener('drop', resetDrop);
  });

  function renderPicker() {
    const list = installs();
    if (!list.length) {
      swap(pickerBox);
      return;
    }
    const options = list.map((e) => ({ value: e.id, label: `${e.name} · ${e.mcVersion} ${LOADER_NAME[e.loader]}` }));
    const dd = dropdown(options, state.installId, (v) => {
      state.installId = v;
      refresh();
    }, { cls: 'mods-install' });
    const e = current();
    if (e) dd.dataset.tip = `${e.name} · ${e.mcVersion} ${LOADER_NAME[e.loader]}`;
    swap(pickerBox, e ? h('img.mods-block', { src: blockUrl(e.iconId), alt: '' }) : null, dd);
  }

  function renderTabs() {
    const n = state.installed.length;
    // the catalogue and the modpacks search anew (mods for the installation, or packs)
    const tab = (id, ic, label) => h('button.shop-tab', { type: 'button', class: state.tab === id ? 'active' : '', role: 'tab', onclick: () => {
      if (state.tab === id) return;
      // a mod's category isn't a resource pack's
      if (state.tab === 'resources' || id === 'resources') state.category = '';
      state.tab = id;
      searchSeq++;
      renderTabs();
      if (id === 'installed') renderContent();
      else search();
    } }, icon(ic), label);
    swap(tabsEl,
      tab('catalog', 'search', t('mods.catalog')),
      tab('installed', 'check', n ? t('mods.installedN', { n }) : t('mods.installed')),
      tab('shaders', 'sparkle', t('mods.shaders')),
      tab('resources', 'image', t('mods.resources')),
      tab('packs', 'download', t('mods.packs')));
  }

  // ---- the catalogue ---------------------------------------------------------------------------
  const searchInput = h('input.input.mods-search', { type: 'search', placeholder: t('mods.searchPh'), spellcheck: false });
  let typing = 0;
  searchInput.addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => { state.query = searchInput.value.trim(); search(); }, 350);
  });
  life.add(() => clearTimeout(typing));

  function sortDropdown() {
    return dropdown(SORTS.map((s) => ({ value: s, label: t(`mods.sort.${s}`) })), state.sort, (v) => { state.sort = v; shell = null; search(); }, { cls: 'mods-sort' });
  }
  const chipsEl = h('div.mods-chips');
  function renderChips() {
    const chip = (c) => h('button.mods-chip', { type: 'button', class: state.category === c ? 'active' : '', onclick: () => { state.category = state.category === c ? '' : c; renderChips(); search(); } }, c ? t(`mods.cat.${c}`) : t('mods.cat.all'));
    swap(chipsEl, chip(''), ...(state.tab === 'resources' ? RESOURCE_CATEGORIES : CATEGORIES).map(chip));
  }

  const TAB_TYPE = { packs: 'modpack', shaders: 'shader', resources: 'resourcepack' };
  async function search({ more = false } = {}) {
    const type = TAB_TYPE[state.tab] || 'mod';
    const e = current();
    if (type !== 'modpack' && type !== 'mod' && !e) return renderContent();
    const seq = ++searchSeq;
    state.loading = true;
    if (!more) { state.hits = []; state.total = 0; state.cursor = null; state.hasMore = false; state.warnings = []; }
    // "show more" only adds its cards under the ones there
    const draw = () => (more ? renderResults({ append: true }) : renderContent());
    draw();
    try {
      const r = await api('mods:search', {
        query: state.query, type, index: state.sort, offset: more ? state.hits.length : 0, limit: PAGE,
        categories: (type === 'mod' || type === 'resourcepack') && state.category ? [state.category] : [],
        loader: type === 'mod' ? state.allVersions || !e ? state.browseLoader : e.loader : type === 'modpack' ? state.packLoader : '',
        gameVersion: type === 'modpack' ? state.packVersion : type === 'mod' && state.allVersions ? '' : e?.mcVersion || '',
        source: type === 'mod' ? state.source : 'modrinth', cursor: more ? state.cursor : null,
      });
      if (seq !== searchSeq) return;
      state.hits = mergeHits(more ? [...state.hits, ...r.hits] : r.hits);
      state.total = r.total;
      state.cursor = r.cursor; state.hasMore = r.hasMore; state.warnings = r.warnings || [];
    } catch (err) {
      if (seq !== searchSeq) return;
      toast(t('mods.offline'), { kind: 'error' });
    } finally {
      if (seq === searchSeq) {
        state.loading = false;
        draw();
      }
    }
  }

  const installedIds = () => new Set(state.installed.filter((f) => f.project).map((f) => f.project.id));

  function card(hit) {
    const pack = hit.type === 'modpack';
    const shader = hit.type === 'shader';
    const resource = hit.type === 'resourcepack';
    const variants = hit.variants || [hit];
    const have = shader ? state.shadersIn.has(hit.id) : resource ? state.resourcesIn.has(hit.id) : !pack && variants.some(v => installedIds().has(v.id) || state.installed.some(f => f.project?.slug && f.project.slug === v.slug));
    const selected = () => variants.find(v => v.id === state.sourceChoices.get(hit.id)) || hit;
    const sourcePick = variants.length > 1 ? dropdown([{ value: 'auto', label: tr('Авто · лучший релиз','Auto · best release') }, ...variants.map(v => ({ value: v.id, label: sourceName(v.source) }))], state.sourceChoices.get(hit.id) || 'auto', v => state.sourceChoices.set(hit.id, v), { cls: 'mods-source-pick' }) : h('span.mods-source-badge', sourceName(hit.source));
    sourcePick.addEventListener('click', ev => ev.stopPropagation());
    sourcePick.addEventListener('keydown', ev => ev.stopPropagation());
    const going = state.installing.has(hit.id);
    const action = have
      ? h('div.mods-have', icon('check'), t('mods.inInstall'))
      : button(going ? t('mods.installing') : pack ? t('mods.installPack') : t('mods.install'), {
        icon: going ? null : 'download', variant: 'primary', cls: 'btn-sm mods-get', disabled: going || !!state.installing.size || !pack && !current(),
        onClick: (ev) => { ev.stopPropagation(); pack ? installPack(hit) : shader ? installShader(hit) : resource ? installResource(hit) : installBest(hit); },
      });
    const el = h('div.mods-card', { tabindex: '0', role: 'button', onclick: () => details(selected()), onkeydown: (ev) => { if (ev.target === ev.currentTarget && ev.key === 'Enter') details(selected()); } },
      modIcon(hit.icon),
      h('div.mods-card-text',
        h('div.mods-card-title', hit.title),
        h('div.mods-card-by', t('mods.by', { author: hit.author })),
        h('div.mods-card-source', sourcePick, ['newest','updated'].includes(state.sort) ? h('span.mods-date', dateLabel(hit)) : null),
        pack ? packTags(hit) : null,
        h('div.mods-card-desc', hit.description)),
      h('div.mods-card-foot',
        h('span.mods-stat', { 'data-tip': t('mods.downloads') }, icon('download'), num(hit.downloads)),
        h('span.mods-stat', { 'data-tip': t('mods.follows') }, icon('heart'), num(hit.follows)),
        h('span.grow'),
        action));
    return el;
  }
  function dateLabel(hit) {
    const value = state.sort === 'newest' ? hit.created : hit.updated;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  async function installBest(hit) {
    const e = current(); if (!e || state.installing.size) return;
    const choice = state.sourceChoices.get(hit.id);
    const variants = (hit.variants || [hit]).filter(v => !choice || choice === 'auto' || v.id === choice);
    if (variants.length === 1) return install(variants[0].id, hit.title);
    state.installing.add(hit.id); renderContent();
    try {
      const candidates = (await Promise.all(variants.map(async v => {
        const versions = await api('mods:versions', v.id, e.id).catch(() => []);
        return versions.map(version => ({ hit: v, version }));
      }))).flat().sort((a,b) => ({ release:0,beta:1,alpha:2 }[a.version.type] - { release:0,beta:1,alpha:2 }[b.version.type]) || (Date.parse(b.version.date) || 0) - (Date.parse(a.version.date) || 0));
      if (!candidates.length) throw new Error(tr('Нет доступного файла для этой сборки.', 'No compatible file is available for this installation.'));
      state.installing.delete(hit.id);
      const best = candidates[0];
      await install(best.hit.id, hit.title, best.version.id);
    } catch (err) { toast(err.message, { kind: 'warn' }); }
    finally { state.installing.delete(hit.id); renderContent(); }
  }

  // a modpack's loaders and its Minecraft, from — to
  function packTags(hit) {
    const range = hit.mcFrom && hit.mcTo && hit.mcFrom !== hit.mcTo ? `${hit.mcFrom} – ${hit.mcTo}` : hit.mcTo || hit.mcFrom;
    return h('div.mods-tags',
      (hit.loaders || []).map((l) => h('span.mods-tag', { style: { '--lc': LOADER_COLOR[l] } }, LOADER_NAME[l])),
      range ? h('span.mods-tag.mc', range) : null);
  }

  // ---- the modpacks' right column: which loader, which Minecraft --------------------------------------
  const side = h('aside.mods-side');
  function setPackFilter(loader, version) {
    state.packLoader = loader;
    state.packVersion = version;
    renderSide();
    search();
  }
  function renderSide() {
    const releases = state.releases || [];
    const popular = [...new Set([releases[0], ...POPULAR_MC].filter(Boolean))].filter((v) => !releases.length || releases.includes(v));
    if (state.packVersion && !popular.includes(state.packVersion)) popular.push(state.packVersion);
    const core = (l) => h('button.mods-core', {
      type: 'button', class: state.packLoader === l ? 'active' : '', style: l ? { '--lc': LOADER_COLOR[l] } : null,
      onclick: () => state.packLoader !== l && setPackFilter(l, state.packVersion),
    }, h('i.mods-core-dot'), l ? LOADER_NAME[l] : t('mods.coreAny'));
    const ver = (v) => h('button.mods-chip', { type: 'button', class: state.packVersion === v ? 'active' : '', onclick: () => state.packVersion !== v && setPackFilter(state.packLoader, v) }, v || t('mods.mcAny'));
    const other = releases.length
      ? dropdown(releases.slice(0, 120).map((v) => ({ value: v, label: v })), popular.includes(state.packVersion) ? '' : state.packVersion, (v) => setPackFilter(state.packLoader, v), { placeholder: t('mods.mcOther'), cls: 'mods-side-other' })
      : null;
    const what = [state.packLoader && LOADER_NAME[state.packLoader], state.packVersion].filter(Boolean).join(' ');
    swap(side,
      h('div.mods-side-title', t('mods.core')),
      h('div.mods-cores', core(''), PACK_LOADERS.map(core)),
      h('div.mods-side-title', t('mods.mcVersion')),
      h('div.mods-side-vers', ver(''), popular.map(ver)),
      other,
      h('div.mods-side-hint', icon('info'), what ? t('mods.sideHint', { what }) : t('mods.sideHintAny')),
      what ? button(t('mods.resetFilter'), { icon: 'x', cls: 'btn-sm mods-side-reset', onClick: () => setPackFilter('', '') }) : null);
  }
  async function loadReleases() {
    if (state.releases) return;
    state.releases = [];
    try {
      const m = await api('versions:manifest');
      state.releases = (m.versions || []).filter((v) => v.type === 'release').map((v) => v.id);
    } catch { /* the popular ones only */ }
    if (state.tab === 'packs') renderSide();
  }

  // The catalogue's head (the search box, the sort, the chips) is built once
  // for a tab and an installation and stays put: a search redraws only the
  // results under it — the box keeps its focus and what's being typed.
  const results = h('div.mods-results');
  let shell = null; // { key, el }
  function catalog() {
    const e = current();
    const pack = state.tab === 'packs';
    const shader = state.tab === 'shaders';
    const resource = state.tab === 'resources';
    const mod = !pack && !shader && !resource;
    if (!pack && !mod && !e) return noInstall();
    const key = `${state.tab}|${pack ? '' : e?.id || ''}|${state.allVersions}|${state.browseLoader}|${state.source}`;
    if (!shell || shell.key !== key) {
      searchInput.placeholder = pack ? t('mods.searchPacksPh') : shader ? t('mods.searchShadersPh') : resource ? t('mods.searchResourcesPh') : t('mods.searchPh');
      const note = pack
        ? h('div.mods-note', icon('info'), t('mods.packsNote'))
        : shader
          ? h('div.mods-note', icon('info'), t('mods.shadersNote', { name: e.name, mod: e.loader === 'forge' ? 'Oculus' : 'Iris' }))
          : resource
            ? h('div.mods-note', icon('info'), t('mods.resourcesNote', { name: e.name, version: e.mcVersion }))
            : h('div.mods-note', icon('info'), e && !state.allVersions ? t('mods.forInstall', { name: e.name, version: e.mcVersion, loader: LOADER_NAME[e.loader] }) : tr('Все версии Minecraft. Установка проверит совместимость с выбранной сборкой.', 'All Minecraft versions. Compatibility is checked before installation.'));
      if (!pack && !shader) renderChips();
      const extra = pack ? button(t('mods.openPack'), { icon: 'folder', cls: 'mods-open-pack', onClick: importPack }) : null;
      const discover = mod ? h('div.mods-discover',
        h('div.mods-discover-tabs', [['downloads',tr('Популярные','Popular')],['newest',tr('Новые','New')],['updated',tr('Обновлённые','Updated')]].map(([sort,label]) => button(label,{ cls:`btn-sm ${state.sort === sort ? 'active' : ''}`, onClick:()=>{state.sort=sort;shell=null;search();} }))),
        dropdown([{value:'all',label:tr('Все источники','All sources')},{value:'modrinth',label:'Modrinth'},{value:'curseforge',label:'CurseForge'}],state.source,v=>{state.source=v;shell=null;search();},{cls:'mods-source-filter'}),
        button(tr('Обновить','Refresh'),{icon:'refresh',cls:'btn-sm',onClick:()=>search()})) : null;
      const scope = mod ? h('div.mods-scope',
        button(tr('Для сборки','For installation'),{cls:`btn-sm ${!state.allVersions && e ? 'active' : ''}`,disabled:!e,onClick:()=>{state.allVersions=false;shell=null;search();}}),
        button(tr('Все версии','All versions'),{cls:`btn-sm ${state.allVersions || !e ? 'active' : ''}`,onClick:()=>{state.allVersions=true;shell=null;search();}}),
        state.allVersions || !e ? dropdown([{value:'',label:tr('Любой загрузчик','Any loader')},...MODDABLE.map(l=>({value:l,label:LOADER_NAME[l]}))],state.browseLoader,v=>{state.browseLoader=v;shell=null;search();},{cls:'mods-source-filter'}) : null,
        !e ? button(tr('Создать сборку','Create installation'),{icon:'plus',cls:'btn-sm',onClick:()=>go('newInstall',{loader:state.browseLoader||'fabric'})}) : null) : null;
      const main = [discover, h('div.mods-toolbar', h('div.mods-search-wrap', icon('search'), searchInput), sortDropdown(), extra), scope, pack || shader ? null : chipsEl, note, shader ? shaderStrip : resource ? resourceStrip : null, results];
      // the modpacks: the loader and the version on the right of them
      shell = { key, el: pack ? h('div.mods-catalog.with-side', h('div.mods-main', main), side) : h('div.mods-catalog', main) };
      if (pack) {
        renderSide();
        loadReleases();
      }
    }
    if (shader) renderShaderStrip();
    if (resource) renderResourceStrip();
    renderResults();
    return shell.el;
  }

  // the grid as drawn: its hits in order (append: only the ones past them go in —
  // "show more" rebuilt all the cards above too, a long pause with fifty of them)
  const gridEl = h('div.mods-grid');
  const notices = h('div.mods-catalog-notices', {role:'status'});
  const tailEl = h('div.mods-tail');
  results.append(notices, gridEl, tailEl);
  let drawn = [];
  function renderResults({ append = false } = {}) {
    const messages = {
      'curseforge-key': tr('CurseForge ещё не подключён — нужен ключ разработчика. Сейчас доступен Modrinth.', 'CurseForge needs a developer API key. Modrinth is available now.'),
      'curseforge-offline': tr('CurseForge не ответил. Нажми «Обновить», чтобы повторить.', 'CurseForge did not respond. Refresh to retry.'),
      'modrinth-offline': tr('Modrinth не ответил. Нажми «Обновить», чтобы повторить.', 'Modrinth did not respond. Refresh to retry.'),
      'curseforge-category': tr('В CurseForge нет соответствующей категории. Выбери «Все», чтобы увидеть его моды.', 'No matching CurseForge category. Choose All to see its mods.'),
    };
    swap(notices, state.warnings.map(code => h('div.mods-catalog-notice', icon('info'), messages[code] || code)));
    const extends_ = append && drawn.length <= state.hits.length && drawn.every((x, i) => x === state.hits[i]);
    if (extends_) gridEl.append(...state.hits.slice(drawn.length).map(card));
    else swap(gridEl, state.hits.map(card));
    drawn = state.hits.slice();
    const tail = state.loading
      ? h('div.mods-loading', spinner('md'))
      : !state.hits.length
        ? h('div.mods-empty', icon('search', { scale: 3 }), h('div', t('mods.nothing')))
        : state.hasMore ? button(t('mods.more'), { cls: 'mods-more', onClick: () => search({ more: true }) }) : null;
    swap(tailEl, tail);
  }

  function noInstall() {
    return h('div.mods-empty.big',
      h('img', { src: blockUrl('crafting_table'), alt: '', width: 64, height: 72 }),
      h('div.mods-empty-title', t('mods.noInstallTitle')),
      h('div', t('mods.noInstallText')),
      button(t('mods.newPack'), { icon: 'plus', variant: 'primary', onClick: () => go('newInstall', { loader: 'fabric' }) }));
  }

  // ---- a mod's page ------------------------------------------------------------------------------
  async function details(hit) {
    const pack = hit.type === 'modpack';
    // a shader or resource pack: one .zip, not made for a loader — all its versions, its game versions shown
    const zip = hit.type === 'shader' || hit.type === 'resourcepack';
    const e = current();
    const box = h('div.mods-detail', h('div.mods-loading', spinner('md')));
    const dlg = modal({ body: box, width: 760, cls: 'mods-dialog', buttons: [{ label: sourceName(hit.source), variant: 'ghost', onClick: () => api('app:openExternal', hit.url || `https://modrinth.com/${hit.type || 'mod'}/${hit.slug}`) }, { label: t('common.close'), value: null }] });
    let p;
    let versions = [];
    try {
      [p, versions] = await Promise.all([api('mods:project', hit.id), api('mods:versions', hit.id, pack || zip || !e ? '' : e.id)]);
    } catch {
      swap(box, h('div.mods-empty', t('mods.offline')));
      return dlg;
    }
    const big = h('img.mods-shot', { alt: '', src: p.gallery[0] ? remote(p.gallery[0].url) : '' });
    const thumbs = p.gallery.length > 1 ? h('div.mods-thumbs', p.gallery.map((g) => h('img', { src: remote(g.url), alt: '', loading: 'lazy', onclick: () => { big.src = remote(g.url); } }))) : null;
    const have = hit.type === 'shader' ? state.shadersIn.has(p.id) : hit.type === 'resourcepack' ? state.resourcesIn.has(p.id) : !pack && installedIds().has(p.id);
    // a pack: the versions for the loader and Minecraft picked on the right first (all, when none is)
    if (pack && (state.packLoader || state.packVersion)) {
      const fits = (v) => (!state.packLoader || v.loaders.includes(state.packLoader)) && (!state.packVersion || v.gameVersions.includes(state.packVersion));
      if (versions.some(fits)) versions = versions.filter(fits);
    }
    // a zip pack: the ones made for this installation's Minecraft first
    if (zip && e) versions = [...versions.filter((v) => v.gameVersions.includes(e.mcVersion)), ...versions.filter((v) => !v.gameVersions.includes(e.mcVersion))];
    // a release first (the newest), a beta only when there's nothing else
    let chosen = (versions.find((v) => v.type === 'release') || versions[0] || {}).id || '';
    const packLabel = (v) => {
      const mc = v.gameVersions.length ? v.gameVersions[v.gameVersions.length - 1] : '';
      return [v.number, [v.loaders.filter((l) => l !== 'minecraft').map((l) => LOADER_NAME[l] || l).join('/'), mc].filter(Boolean).join(' '), t(`mods.vt.${v.type}`)].filter(Boolean).join(' · ');
    };
    const pick = versions.length
      ? dropdown(versions.slice(0, 40).map((v) => ({ value: v.id, label: pack || zip ? packLabel(v) : `${v.number} · ${t(`mods.vt.${v.type}`)}` })), chosen, (v) => { chosen = v; }, { cls: 'mods-version' })
      : h('div.mods-none', pack || zip ? t('mods.noVersions') : t('mods.noFit', { version: e ? e.mcVersion : '', loader: e ? LOADER_NAME[e.loader] : '' }));
    const put = () => (pack ? installPack(hit, chosen) : hit.type === 'shader' ? installShader(hit, chosen) : hit.type === 'resourcepack' ? installResource(hit, chosen) : install(p.id, p.title, chosen));
    const go_ = have
      ? h('div.mods-have', icon('check'), t('mods.inInstall'))
      : button(pack ? t('mods.installPack') : t('mods.install'), { icon: 'download', variant: 'primary', disabled: !versions.length || (!pack && !e), onClick: () => { dlg.close && dlg.close(); put(); } });
    swap(box,
      h('div.mods-detail-head', modIcon(p.icon, 'lg'),
        h('div.mods-detail-name', h('div.mods-detail-title', p.title), h('div.mods-card-by', t('mods.by', { author: hit.author || '' })), h('div.mods-detail-desc', p.description)),
        h('div.mods-detail-stats', h('span.mods-stat', icon('download'), num(p.downloads)), h('span.mods-stat', icon('heart'), num(p.follows)))),
      p.gallery.length ? h('div.mods-gallery', big, thumbs) : null,
      h('div.mods-detail-get', pick, go_),
      h('div.mods-detail-body', plainText(p.body).map((x) => h('p', x))));
    return dlg;
  }

  // ---- putting mods in ---------------------------------------------------------------------------
  async function install(projectId, title, versionId = '') {
    const e = current();
    if (!e || state.installing.size) return;
    state.installing.add(projectId);
    renderContent();
    jobStart(t('mods.jobMod', { name: title }));
    let ok = false;
    try {
      const r = await api('mods:install', e.id, projectId, versionId);
      ok = true;
      state.installed = r.list;
      const extra = r.added.length - 1;
      toast(extra > 0 ? t('mods.addedWith', { name: title, n: extra }) : t('mods.added', { name: title }), { kind: 'ok' });
    } catch (err) {
      failed(err);
    } finally {
      jobEnd(ok);
      state.installing.delete(projectId);
      renderTabs();
      renderContent();
    }
  }

  async function installPack(hit, versionId = '') {
    if (state.installing.size) return;
    const sure = await confirmDialog(t('mods.packTitle', { name: hit.title }), t('mods.packText'), { ok: t('mods.installPack'), danger: false });
    if (!sure) return;
    state.installing.add(hit.id);
    renderContent();
    jobStart(t('mods.jobPack', { name: hit.title }));
    let ok = false;
    try {
      const entry = await api('mods:installPack', hit.id, versionId, { loader: state.packLoader, gameVersion: state.packVersion });
      ok = true;
      toast(t('mods.packDone', { name: entry.name }), { kind: 'ok', timeout: 9000, action: { label: t('mods.toLobby'), onClick: () => go('home') } });
    } catch (err) {
      failed(err);
    } finally {
      jobEnd(ok);
      state.installing.delete(hit.id);
      renderContent();
    }
  }

  // ---- shader packs and resource packs: what's in the installation's folder, over the results ----------
  function renderPackStrip(el, files, { ic, label, folder, remove }) {
    const e = current();
    if (!e || !files.length) {
      swap(el);
      return;
    }
    swap(el,
      h('span.mods-shaders-label', icon(ic), label),
      ...files.map((f) => h('span.mods-shader', h('span', f.file.replace(/\.zip$/i, '')),
        h('button.mods-shader-x', { type: 'button', 'data-tip': t('common.delete'), onclick: () => remove(f.file) }, icon('x')))),
      button(t('mods.openFolder'), { icon: 'folder', cls: 'btn-sm', onClick: () => api('app:openFolder', 'instance', e.id, folder) }));
  }

  // ---- shader packs -------------------------------------------------------------------------------
  const shaderStrip = h('div.mods-shaders');
  function renderShaderStrip() {
    renderPackStrip(shaderStrip, state.shaderFiles, { ic: 'sparkle', label: t('mods.shadersIn'), folder: 'shaderpacks', remove: removeShader });
  }

  async function loadShaders() {
    const e = current();
    state.shaderFiles = e ? await api('mods:shaders', e.id).catch(() => []) : [];
  }

  async function installShader(hit, versionId = '') {
    const e = current();
    if (!e || state.installing.size) return;
    state.installing.add(hit.id);
    renderContent();
    jobStart(t('mods.jobShader', { name: hit.title }));
    let ok = false;
    try {
      const r = await api('mods:installShader', e.id, hit.id, versionId);
      ok = true;
      state.shaderFiles = r.list;
      state.shadersIn.add(hit.id);
      if (r.mod && r.mod.name) {
        state.installed = await api('mods:installed', e.id).catch(() => state.installed);
        toast(t('mods.shaderAddedWith', { name: hit.title, mod: r.mod.name }), { kind: 'ok', timeout: 8000 });
      } else if (r.mod && r.mod.error) toast(t('mods.shaderNoMod', { name: hit.title, error: r.mod.error }), { kind: 'warn', timeout: 10000 });
      else toast(t('mods.shaderAdded', { name: hit.title }), { kind: 'ok' });
    } catch (err) {
      failed(err);
    } finally {
      jobEnd(ok);
      state.installing.delete(hit.id);
      renderTabs();
      renderContent();
    }
  }

  async function removeShader(file) {
    const e = current();
    if (!e || !(await confirmDialog(t('mods.removeShaderTitle'), t('mods.removeText', { name: file })))) return;
    try {
      state.shaderFiles = await api('mods:removeShader', e.id, file);
    } catch (err) {
      toast(err.message, { kind: 'error' });
    }
    renderShaderStrip();
  }

  // ---- resource packs: into resourcepacks/, switched on in the game -------------------------------------
  const resourceStrip = h('div.mods-shaders');
  function renderResourceStrip() {
    renderPackStrip(resourceStrip, state.resourceFiles, { ic: 'image', label: t('mods.resourcesIn'), folder: 'resourcepacks', remove: removeResource });
  }

  async function loadResources() {
    const e = current();
    state.resourceFiles = e ? await api('mods:resourcePacks', e.id).catch(() => []) : [];
  }

  async function installResource(hit, versionId = '') {
    const e = current();
    if (!e || state.installing.size) return;
    state.installing.add(hit.id);
    renderContent();
    jobStart(t('mods.jobResource', { name: hit.title }));
    let ok = false;
    try {
      const r = await api('mods:installResourcePack', e.id, hit.id, versionId);
      ok = true;
      state.resourceFiles = r.list;
      state.resourcesIn.add(hit.id);
      // on for the next start, or (the game running, never started) switched on in the game
      const say = r.enabled === 'on' ? 'mods.resourceOn' : r.enabled === 'running' ? 'mods.resourceRunning' : 'mods.resourceAdded';
      toast(t(say, { name: hit.title }), { kind: 'ok', timeout: 8000 });
    } catch (err) {
      failed(err);
    } finally {
      jobEnd(ok);
      state.installing.delete(hit.id);
      renderContent();
    }
  }

  async function removeResource(file) {
    const e = current();
    if (!e || !(await confirmDialog(t('mods.removeResourceTitle'), t('mods.removeText', { name: file })))) return;
    try {
      state.resourceFiles = await api('mods:removeResourcePack', e.id, file);
    } catch (err) {
      toast(err.message, { kind: 'error' });
    }
    renderResourceStrip();
  }

  // ---- packs: someone's .mrpack in, one's own out ------------------------------------------------
  async function importPack() {
    if (state.installing.size) return;
    state.installing.add('file');
    let ok = false;
    try {
      const entry = await api('mods:importPack');
      ok = true;
      if (entry) toast(t('mods.packDone', { name: entry.name }), { kind: 'ok', timeout: 9000, action: { label: t('mods.toLobby'), onClick: () => go('home') } });
    } catch (err) {
      failed(err);
    } finally {
      jobEnd(ok);
      state.installing.delete('file');
    }
  }

  async function exportPack() {
    const e = current();
    if (!e) return;
    try {
      const r = await api('mods:exportPack', e.id);
      if (r) toast(t('mods.exported', { name: e.name, n: r.fromModrinth, m: r.inside }), { kind: 'ok', timeout: 10000, action: { label: t('mods.showFile'), onClick: () => api('mods:showFile', r.file) } });
    } catch (err) {
      toast(err.message, { kind: 'error' });
    }
  }

  // ---- the mods folder ---------------------------------------------------------------------------
  function installedView() {
    const e = current();
    if (!e) return noInstall();
    const updates = state.installed.filter((f) => f.update);
    const head = h('div.mods-toolbar',
      h('div.mods-note', icon('folder'), t('mods.folderOf', { name: e.name })),
      h('div.grow'),
      updates.length > 1 ? button(t('mods.updateAll', { n: updates.length }), { icon: 'download', cls: 'btn-sm', onClick: updateAll }) : null,
      button(t('mods.share'), { icon: 'upload', cls: 'btn-sm', title: t('mods.shareTip'), onClick: exportPack }),
      button(t('mods.openFolder'), { icon: 'folder', cls: 'btn-sm', onClick: () => api('app:openFolder', 'instance', e.id, 'mods') }));
    if (!state.installed.length) {
      return h('div.mods-installed', head, h('div.mods-drop-target',
        h('div.mods-empty.big', icon('block', { scale: 4 }), h('div.mods-empty-title', t('mods.emptyTitle')), h('div', t('mods.emptyText')),
          button(t('mods.toCatalog'), { icon: 'search', variant: 'primary', onClick: () => { state.tab = 'catalog'; renderTabs(); search(); } })), dropZone));
    }
    const rows = state.installed.map((f) => {
      const name = f.project ? f.project.title : f.file.replace(/\.jar(\.disabled)?$/i, '');
      const sw = toggle(f.enabled, () => act('mods:toggle', f.file));
      return h('div.mods-row', { class: f.enabled ? '' : 'off' },
        modIcon(f.project ? f.project.icon : ''),
        h('div.mods-row-text',
          h('div.mods-row-title', name, f.version ? h('span.mods-row-ver', f.version.number) : null),
          h('div.mods-row-file', f.project ? f.file : t('mods.notModrinth', { file: f.file }))),
        f.update ? button(t('mods.update', { v: f.update.number }), { icon: 'download', variant: 'primary', cls: 'btn-sm', onClick: () => act('mods:update', f.file, name) }) : null,
        h('label.mods-row-switch', { 'data-tip': f.enabled ? t('mods.on') : t('mods.off') }, sw),
        button(null, { icon: 'trash', cls: 'btn-sm btn-icon', title: t('common.delete'), onClick: () => removeMod(f, name) }));
    });
    return h('div.mods-installed', head, h('div.mods-drop-target', h('div.mods-list', rows), dropZone));
  }

  async function act(channel, file, name) {
    const e = current();
    if (!e) return;
    try {
      const r = await api(channel, e.id, file);
      state.installed = Array.isArray(r) ? r : r.list;
      if (channel === 'mods:update') toast(t('mods.updated', { name }), { kind: 'ok' });
    } catch (err) {
      toast(err.message, { kind: 'error' });
    }
    renderTabs();
    renderContent();
  }

  async function updateAll() {
    for (const f of state.installed.filter((x) => x.update)) await act('mods:update', f.file, f.project ? f.project.title : f.file);
  }

  async function removeMod(f, name) {
    if (!(await confirmDialog(t('mods.removeTitle'), t('mods.removeText', { name })))) return;
    act('mods:remove', f.file);
  }

  async function loadInstalled() {
    const e = current();
    if (!e) { state.installed = []; return; }
    try {
      state.installed = await api('mods:installed', e.id);
    } catch {
      state.installed = [];
    }
  }

  // ---- the page ---------------------------------------------------------------------------------
  function renderContent() {
    resetDrop();
    if (state.tab === 'installed') {
      swap(content, installedView());
      return;
    }
    const el = catalog();
    // the head already there stays (taken out and put back, the search box would lose its focus)
    if (content.firstChild !== el || content.childNodes.length !== 1) swap(content, el);
  }

  async function refresh() {
    pickInstall();
    renderPicker();
    state.shadersIn.clear();
    state.resourcesIn.clear();
    await Promise.all([loadInstalled(), loadShaders(), loadResources()]);
    renderTabs();
    if (state.tab === 'installed') renderContent();
    else search();
  }

  life.add(onEvent('mods:progress', (p) => {
    if (!p) return;
    // (a pack from a file: the panel opens once a file is chosen)
    if (job.hidden || job.classList.contains('done')) jobStart(p.pack === 'file' ? t('mods.jobFile', { name: p.name }) : p.name);
    if (p.of > 1 || p.step > 0) {
      job.classList.remove('waiting');
      jobBar.style.width = `${Math.round((Math.min(p.step, p.of) / Math.max(1, p.of)) * 100)}%`;
      jobCount.textContent = p.of > 1 ? `${p.step} / ${p.of}` : '';
    }
    jobFile.textContent = p.file || '';
  }));
  life.add(store.on('installs', () => {
    const before = state.installId;
    pickInstall();
    renderPicker();
    if (before !== state.installId) refresh();
  }));

  // an install started before this page was opened (left and came back): its
  // panel again — how far, the file, Cancel — watched until it ends
  let jobWatch = 0;
  async function resumeJob() {
    const j = await api('mods:job').catch(() => null);
    if (!j) return;
    jobStart(j.pack === 'file' ? t('mods.jobFile', { name: j.name }) : j.name || t('mods.jobPreparing'));
    if (j.of > 1 || j.step > 0) {
      job.classList.remove('waiting');
      jobBar.style.width = `${Math.round((Math.min(j.step, j.of) / Math.max(1, j.of)) * 100)}%`;
      jobCount.textContent = j.of > 1 ? `${j.step} / ${j.of}` : '';
    }
    if (j.file) jobFile.textContent = j.file;
    state.installing.add('elsewhere');
    renderContent();
    jobWatch = setInterval(async () => {
      if (await api('mods:job').catch(() => null)) return;
      clearInterval(jobWatch);
      state.installing.delete('elsewhere');
      jobEnd(true);
      refresh();
    }, 1000);
  }
  life.add(() => clearInterval(jobWatch));
  refresh();
  resumeJob();
  return () => {
    searchSeq++;
    clearTimeout(jobTimer);
    life.dispose();
  };
}
