import { h, swap } from './dom.js';
import { api } from './core.js';
import { getLang } from './i18n.js';
import { button, spinner, toast } from './ui.js';
import { mediaUrl } from '../../main/gif-data.js';
const tr = (ru, en) => getLang() === 'en' ? en : ru;
const STORAGE = 'mcl.gif-library.v1';
function readLibrary() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || '{}');
    const clean = list => (Array.isArray(list) ? list : []).filter(x => x && mediaUrl(x.url) && mediaUrl(x.preview)).slice(0, 48);
    return { recent: clean(saved.recent), favorites: clean(saved.favorites) };
  } catch { return { recent: [], favorites: [] }; }
}
export function gifPicker({ send, scope = 'dm', upload, onClose }) {
  let mode = 'online', seq = 0, timer = 0, disposed = false, sending = false, next = null, items = [];
  const search = h('input.input.gif-search', { type: 'search', placeholder: tr('Поиск GIF…', 'Search GIFs…'), 'aria-label': tr('Поиск GIF', 'Search GIFs'), maxLength: 120 });
  const tabs = h('div.gif-tabs.segmented');
  const grid = h('div.gif-grid');
  const status = h('div.gif-status', { role: 'status' });
  const more = button(tr('Показать ещё', 'Show more'), { cls: 'btn-sm', onClick: () => load(true) });
  const categories = h('div.gif-categories');
  const SUGGESTIONS = [['GG','gg'],['Minecraft','minecraft'],['Крипер','minecraft creeper'],['Ору','lol'],['Привет','hello'],['Пока','bye'],['F','press f'],['Фейспалм','facepalm'],['Танцы','dance'],['Спасибо','thank you'],['Победа','victory'],['Котики','funny cat']];
  const SEARCHES = 'mcl.gif-searches.v1';
  function readSearches() {
    try { const list = JSON.parse(localStorage.getItem(SEARCHES) || '[]'); return (Array.isArray(list) ? list : []).filter(x => x && typeof x.q === 'string' && x.n > 0); } catch { return []; }
  }
  function remember() {
    const q = search.value.trim().toLocaleLowerCase();
    if (q.length < 2 || mode !== 'online') return;
    const list = readSearches(), old = list.find(x => x.q === q);
    const fresh = [{ q, n: (old?.n || 0) + 1 }, ...list.filter(x => x.q !== q)].slice(0, 40);
    try { localStorage.setItem(SEARCHES, JSON.stringify(fresh)); } catch {}
    renderChips();
  }
  function renderChips() {
    // частые запросы идут первыми, потом готовые подсказки без повторов
    const own = readSearches().sort((a, b) => b.n - a.n).slice(0, 6).map(x => x.q);
    const chip = (label, query, mine) => button(label, { cls: `btn-sm ${mine ? 'mine' : ''}`, onClick: () => { search.value = query; mode = 'online'; renderTabs(); load(); } });
    swap(categories, [...own.map(q => chip(q, q, true)), ...SUGGESTIONS.filter(([, en]) => !own.includes(en)).map(([ru, en]) => chip(tr(ru, en === 'press f' ? 'F' : en), en))]);
  }
  categories.addEventListener('wheel', e => {
    e.preventDefault();
    categories.scrollLeft += (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 24 : 1);
  }, { passive: false });
  const close = button(null, { icon: 'x', cls: 'btn-icon btn-sm', title: tr('Закрыть GIF', 'Close GIFs'), onClick: () => hide(true) });
  close.setAttribute('aria-label', tr('Закрыть GIF', 'Close GIFs'));
  const el = h('section.gif-picker', { hidden: true, role: 'dialog', 'aria-label': tr('Библиотека GIF', 'GIF library') },
    h('div.gif-head', search, close), tabs, categories,
    h('div.gif-scroll', grid, status, more), h('div.gif-footer', button(tr('Загрузить GIF', 'Upload GIF'), { cls: 'btn-sm', icon: 'upload', onClick: upload }),
      h('a.gif-credit', { href: '#', onclick: e => { e.preventDefault(); api('app:openExternal', 'https://giphy.com/'); } }, 'Powered by GIPHY')));
  function renderTabs() {
    swap(tabs, [['online', tr('Популярные','Trending')], ['favorites', tr('Избранное','Favorites')], ['recent', tr('Недавние','Recent')]].map(([id,label]) => {
      const b = h(mode === id ? 'button.seg.active' : 'button.seg', { type: 'button', onclick: () => { mode = id; search.value = ''; renderTabs(); load(); } }, label);
      b.setAttribute('aria-pressed', String(mode === id)); return b;
    }));
    categories.hidden = mode !== 'online';
  }
  function save(data) { try { localStorage.setItem(STORAGE, JSON.stringify(data)); } catch { toast(tr('Не удалось сохранить список GIF.', 'Could not save your GIF list.'), { kind: 'warn' }); } }
  function render() {
    const saved = readLibrary();
    swap(grid, items.map(item => {
      const favorite = saved.favorites.some(x => x.id === item.id);
      const pick = h('button.gif-pick', { type: 'button', title: tr('Отправить: ', 'Send: ') + item.title, 'aria-label': tr('Отправить GIF: ', 'Send GIF: ') + item.title, onclick: () => choose(item), disabled: sending },
        h('img', { src: item.preview, alt: item.title, loading: 'lazy', referrerPolicy: 'no-referrer', onerror: e => { e.target.hidden = true; } }), h('span.gif-caption', item.title));
      const star = h('button.gif-star', { type: 'button', 'aria-pressed': String(favorite), 'aria-label': favorite ? tr('Убрать из избранного','Remove favorite') : tr('В избранное','Add favorite'), onclick: () => {
        const data = readLibrary(); data.favorites = favorite ? data.favorites.filter(x => x.id !== item.id) : [item, ...data.favorites].slice(0, 48); save(data);
        if (!favorite) remember();
        if (mode === 'favorites') load(); else render();
      } }, favorite ? '★' : '☆');
      return h('div.gif-tile', pick, star);
    }));
  }
  async function choose(item) {
    if (sending || disposed) return;
    sending = true; render(); status.textContent = tr('Отправка GIF…','Sending GIF…');
    try {
      const image = await api('gifs:download', item.url);
      if (disposed || el.hidden) return;
      await send({ image });
      remember();
      const data = readLibrary(); data.recent = [item, ...data.recent.filter(x => x.id !== item.id)].slice(0, 32); save(data); hide(true);
    } catch { if (!disposed) toast(tr('Не удалось отправить GIF. Попробуй другую или повтори позже.', 'Could not send this GIF. Try another or retry later.'), { kind: 'warn' }); }
    finally { sending = false; if (!disposed) { render(); status.textContent = ''; } }
  }
  async function load(append = false) {
    clearTimeout(timer);
    const request = ++seq;
    more.hidden = true;
    if (!append) { items = []; render(); }
    if (mode !== 'online') {
      items = readLibrary()[mode].filter(x => x.title.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()));
      render(); status.textContent = items.length ? '' : tr('Здесь появятся твои GIF.', 'Your GIFs will appear here.'); return;
    }
    swap(status, spinner('sm'));
    try {
      const result = await api('gifs:search', { scope, query: search.value.trim(), offset: append ? next : 0, lang: getLang() });
      if (request !== seq || disposed || el.hidden) return;
      if (!result.configured) { status.textContent = tr('Онлайн-библиотека ещё не подключена. Пока можно загрузить GIF с компьютера.', 'The online library is not connected yet. You can upload a GIF from your computer.'); return; }
      items = append ? [...items, ...result.items.filter(x => !items.some(y => x.id === y.id))] : result.items;
      next = result.next; more.hidden = next == null; render();
      status.textContent = items.length ? '' : tr('Ничего не найдено. Попробуй другой запрос.', 'No results. Try another search.');
    } catch (e) {
      if (request !== seq || disposed) return;
      swap(status, h('span', e.message.includes('RATE_LIMIT') ? tr('Слишком много запросов. Попробуй чуть позже.', 'Too many requests. Try again shortly.') : tr('GIF пока недоступны.', 'GIFs are currently unavailable.')),
        button(tr('Повторить','Retry'), { cls: 'btn-sm', onClick: () => load() }));
    }
  }
  function hide(focus = false) { el.hidden = true; seq++; clearTimeout(timer); onClose?.(focus); }
  function outside(e) { if (!el.hidden && !el.contains(e.target) && !e.target.closest('.chat-gif-button')) hide(); }
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); hide(true); } });
  search.addEventListener('input', () => { clearTimeout(timer); seq++; timer = setTimeout(() => load(), 350); });
  search.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); remember(); load(); } });
  document.addEventListener('pointerdown', outside);
  renderTabs();
  renderChips();
  return { el, hide, toggle() { if (!el.hidden) return hide(true); el.hidden = false; search.focus(); load(); }, dispose() { disposed = true; hide(); document.removeEventListener('pointerdown', outside); } };
}
