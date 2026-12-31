// Cosmetics in the launcher's pages: the avatar editor's (Skins: a slot's
// things, the event's quests), and Home's two corners — the shop's packs and
// the event running now, small.
import { h, swap } from './dom.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { api, onEvent } from './core.js';
import { button, toast, modal, spinner } from './ui.js';
import { Particles } from './particles.js';

const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];
const local = (o) => (o && typeof o === 'object' ? (getLang() === 'en' ? o.en : o.ru) || o.ru || '' : String(o || ''));
const itemName = (it) => (getLang() === 'en' ? it.nameEn || it.name : it.name);
const num = (n) => Math.floor(n).toLocaleString(getLang() === 'en' ? 'en-US' : 'ru-RU');
const iconUrl = (id) => `mcl://app/assets/cosmetics/${id}/icon.png`;
const byRarity = (a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity);
const stillMotion = () => document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

function hours(min) {
  const m = Math.floor(min);
  if (m < 60) return t('cos.min', { n: m });
  return m % 60 ? t('cos.hmin', { h: Math.floor(m / 60), m: m % 60 }) : t('cos.h', { n: m / 60 });
}

// "34 / 100", "1 ч 20 мин / 3 ч"
function progressText(q) {
  if (q.kind === 'minutes' || q.kind === 'serverMinutes') return `${hours(q.progress)} / ${hours(q.goal)}`;
  return `${num(q.progress)} / ${num(q.goal)}`;
}

// What's left until `ends`: [days, hours, minutes, seconds].
export function remaining(ends, now = Date.now()) {
  let s = Math.max(0, Math.floor((ends - now) / 1000));
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const hh = Math.floor(s / 3600);
  s -= hh * 3600;
  const m = Math.floor(s / 60);
  return [d, hh, m, s - m * 60];
}
const pad = (n) => String(n).padStart(2, '0');

// The countdown: days, hours, minutes, seconds in cells, ticking.
function countdown(ends) {
  const cells = ['d', 'h', 'm', 's'].map((u) => {
    const v = h('b');
    return { v, el: h('div.cos-tm-cell', v, h('span', t(`cos.unit.${u}`))) };
  });
  const el = h('div.cos-timer', h('div.cos-tm-label', t('cos.endsIn')), h('div.cos-tm-cells', cells.map((c) => c.el)));
  const tick = () => {
    const r = remaining(ends);
    cells.forEach((c, i) => {
      const text = i ? pad(r[i]) : String(r[i]);
      if (c.v.textContent !== text) c.v.textContent = text;
    });
  };
  tick();
  const timer = setInterval(tick, 1000);
  return { el, stop: () => clearInterval(timer) };
}

// The avatar editor's cosmetics (Skins): a grid for each slot — "nothing",
// what's one's own (a click puts it on or takes it off), then what can still
// be had: the shop's with their price (a click: to it in the shop), the
// event's with their quest (a click: the event's window). Pointing at
// anything tries it on the stage, one's own or not.
// stage: a SkinStage (or anything with setCosmetics(ids)); go: the page router;
// openEvent: shows the event (an event's thing not got yet was clicked).
export const SLOTS = ['head', 'back', 'pet'];
export function cosmeticsController(stage, { go, openEvent } = {}) {
  let view = null;
  let prices = new Map(); // item id → { price, pack } (the shop's, for what isn't one's own)
  const subs = new Set();
  const changed = () => { for (const f of subs) { try { f(); } catch (e) { console.warn(e); } } };
  const worn = () => ({ ...((view && view.worn) || {}) });
  const wornIds = () => Object.values(worn()).filter(Boolean);
  const items = () => (view && view.items) || [];
  const owned = (id) => items().some((i) => i.id === id && i.owned);

  // pointing at an item tries it on in its slot; away, back to what is worn
  // (a moment later: moving across the cards doesn't bounce in between)
  let back = 0;
  const tryOn = (slot, id) => {
    clearTimeout(back);
    const w = worn();
    w[slot] = id;
    stage.setCosmetics(Object.values(w).filter(Boolean)).catch(() => {});
  };
  const restore = () => {
    clearTimeout(back);
    stage.setCosmetics(wornIds()).catch(() => {});
  };
  const restoreSoon = () => {
    clearTimeout(back);
    back = setTimeout(restore, 160);
  };
  const hover = (c, slot, id) => {
    c.addEventListener('mouseenter', () => tryOn(slot, id));
    c.addEventListener('mouseleave', restoreSoon);
    return c;
  };

  // id '' takes the slot's thing off; quiet: no toast (a look, a shuffle say it once themselves)
  async function wear(slot, id, { quiet = false } = {}) {
    const before = items().find((i) => i.id === (id || worn()[slot]));
    view = await api('cosmetics:wear', slot, id || '');
    changed();
    restore();
    if (!quiet && before) toast(id ? t('cos.wornToast', { name: itemName(before) }) : t('cos.offToast', { name: itemName(before) }), { kind: 'ok', icon: 'sparkle' });
  }
  // several slots at once: {head, back, pet} (what isn't one's own is left as it is)
  async function wearMany(want) {
    for (const slot of SLOTS) {
      if (!(slot in want)) continue;
      const id = want[slot] || '';
      if (id && !owned(id)) continue;
      if ((worn()[slot] || '') !== id) await wear(slot, id, { quiet: true });
    }
  }

  async function claim(it, btn) {
    if (btn) btn.disabled = true;
    try {
      view = await api('cosmetics:claim', it.id);
      changed();
      restore();
      toast(t('cos.claimedToast', { name: itemName(it) }), { kind: 'ok', icon: 'sparkle' });
    } catch (e) {
      if (btn) btn.disabled = false;
      toast(e.message, { kind: 'error' });
    }
  }

  // ---- a slot's grid: a tile each, like an avatar editor's ----
  function tile(it) {
    const on = worn()[it.slot] === it.id;
    const el = h(
      'button.av-item',
      { type: 'button', class: [`r-${it.rarity}`, on ? 'on' : ''].join(' '), dataset: { id: it.id }, 'aria-pressed': on ? 'true' : 'false' },
      h('div.av-item-art', h('img', { src: iconUrl(it.id), alt: '', draggable: false, decoding: 'async' })),
      on ? h('span.av-item-on', icon('check')) : null,
      h('div.av-item-name', { title: itemName(it) }, itemName(it)),
      h('div.av-item-sub', t(`cos.rarity.${it.rarity}`)),
    );
    el.addEventListener('click', () => wear(it.slot, on ? '' : it.id).catch((e) => toast(e.message, { kind: 'error' })));
    return hover(el, it.slot, it.id);
  }
  // not one's own: the shop's (its price; a click — to it in the shop) or the event's (its quest)
  function lockedTile(it) {
    const deal = prices.get(it.id);
    const el = h(
      'button.av-item.locked',
      { type: 'button', class: `r-${it.rarity}`, dataset: { id: it.id } },
      h('div.av-item-art', h('img', { src: iconUrl(it.id), alt: '', draggable: false, decoding: 'async' })),
      it.ready ? h('span.av-item-tag.ready', t('cos.readyChip')) : null,
      h('div.av-item-name', { title: itemName(it) }, itemName(it)),
      deal
        ? h('div.av-item-price', h('img.coin', { src: 'mcl://app/assets/images/coin.png', alt: '', draggable: false }), h('b', num(deal.price)))
        : h('div.av-item-sub.quest', it.quest ? local(it.quest.title) : t('cos.eventOver', { event: local(it.event.name) })),
    );
    el.addEventListener('click', () => {
      if (it.ready) claim(it, el);
      else if (deal && go) go('shop', { pick: it.id });
      else if (it.event.active && openEvent) openEvent();
    });
    el.title = deal ? t('cos.tryShop') : t('cos.tryEvent');
    return hover(el, it.slot, it.id);
  }
  // query: the search box's (lower case); nothing typed — all
  function slotGrid(slot, query = '') {
    const match = (it) => !query || [it.name, it.nameEn, t(`cos.rarity.${it.rarity}`)].join(' ').toLocaleLowerCase().includes(query);
    const rank = (a, b) => byRarity(b, a) || itemName(a).localeCompare(itemName(b));
    const mine = items().filter((i) => i.slot === slot && i.owned && match(i)).sort(rank);
    // an item can be in an event and in the shop: shown once, its shop price if it has one
    const seen = new Set(mine.map((i) => i.id));
    const rest = [];
    for (const i of items().filter((x) => x.slot === slot && !x.owned && match(x)).sort(rank)) {
      if (seen.has(i.id)) continue;
      seen.add(i.id);
      rest.push(i);
    }
    const none = h('button.av-item.av-none', { type: 'button', class: worn()[slot] ? '' : 'on' },
      h('div.av-item-art', icon('x', { scale: 3 })), h('div.av-item-name', t(`cos.none.${slot}`)), h('div.av-item-sub', ' '));
    none.addEventListener('click', () => worn()[slot] && wear(slot, '').catch((e) => toast(e.message, { kind: 'error' })));
    hover(none, slot, '');
    return h('div.av-slot-pane',
      h('div.av-grid', query ? null : none, mine.map(tile)),
      !mine.length && !query ? h('div.av-hint', icon('sparkle'), t('cos.slotEmpty')) : null,
      rest.length ? h('div.av-sub', h('span', t('cos.toGet')), h('span.av-sub-n', String(rest.length))) : null,
      rest.length ? h('div.av-grid', rest.map(lockedTile)) : null,
      query && !mine.length && !rest.length ? h('div.av-hint', icon('search'), t('cos.nothing')) : null);
  }

  async function load() {
    try {
      view = await api('cosmetics:state');
      changed();
      restore();
    } catch (e) {
      console.warn(e);
    }
  }
  async function loadPrices(st) {
    const map = new Map();
    for (const p of (st && st.packs) || []) for (const i of p.items || []) if (!p.owned) map.set(i.id, { price: p.price, pack: p.id });
    prices = map;
    changed();
  }
  load();
  api('shop:state').then(loadPrices).catch(() => {});
  const offs = [
    onEvent('cosmetics:changed', (v) => {
      view = v;
      changed();
      restore();
    }),
    onEvent('shop:changed', loadPrices),
  ];

  return {
    slotGrid,
    wear,
    wearMany,
    worn,
    items,
    owned,
    claim,
    tryOn,
    restore,
    restoreSoon,
    ready: () => !!view,
    onChange: (f) => { subs.add(f); return () => subs.delete(f); },
    dispose: () => {
      clearTimeout(back);
      offs.forEach((off) => off());
      subs.clear();
    },
  };
}

// The event in a window of its own (the lobby's corner opens it, as the
// week's quests do): the game's night — its square moon, the lobby's pixel
// particles going by (for Halloween bats, pumpkins, embers) — its name and
// the time left, how many of its things are got, and a card for each: what it
// is, what to do for it and how far along, "Claim" once done. It follows the
// game's progress while it's open.
const MOON = 'moon';
export function showEventWindow(go) {
  if (document.querySelector('.dialog.ev-dialog')) return;
  let view = null;
  let clock = null;
  // the sky stays while the cards are redrawn (its particles keep flying)
  const fxCanvas = h('canvas.evw-particles');
  const sky = h('div.evw-sky', { 'aria-hidden': 'true' }, h('span.evw-moon', icon(MOON, { scale: 8 })), fxCanvas);
  const content = h('div.evw-content', h('div.evw-wait', spinner('lg')));
  const body = h('div.evw', sky, content);
  const fx = new Particles(fxCanvas);
  fx.setPalette({ base: '#a45cff', light: '#d9b8ff', dark: '#2a1640' });
  let theme = '';

  async function claim(it, btn) {
    btn.disabled = true;
    try {
      view = await api('cosmetics:claim', it.id);
      render();
      toast(t('cos.claimedToast', { name: itemName(it) }), { kind: 'ok', icon: 'sparkle' });
    } catch (e) {
      btn.disabled = false;
      toast(e.message, { kind: 'error' });
    }
  }

  function card(it, i) {
    const q = it.quest;
    const pct = Math.max(0, Math.min(1, q.goal ? q.progress / q.goal : 0));
    let foot;
    if (it.owned) foot = h('div.cos-got', icon('check'), t('cos.claimed'));
    else if (it.ready) foot = button(t('cos.claim'), { variant: 'primary', icon: 'download', cls: 'btn-sm cos-btn cos-claim', onClick: (e, b) => claim(it, b || e.currentTarget) });
    else {
      foot = h('div.cos-quest',
        h('div.cos-goal', local(q.title)),
        q.kind === 'visit' ? null : h('div.cos-bar', h('i', { style: { width: `${(pct * 100).toFixed(1)}%` } })),
        q.kind === 'visit' ? null : h('div.cos-count', progressText(q)));
    }
    return h('div.cos-card.evw-card',
      { class: [`r-${it.rarity}`, it.owned ? 'got' : it.ready ? 'ready' : 'locked'].join(' '), style: { '--i': String(i) } },
      it.ready ? h('span.chip.cos-new', t('cos.readyChip')) : null,
      h('div.cos-art', h('img', { src: iconUrl(it.id), alt: '', draggable: false }), !it.owned && !it.ready ? h('span.cos-lock', icon('lock')) : null),
      h('div.cos-name', { title: itemName(it) }, itemName(it)),
      h('div.cos-tags', h('span.cos-rarity', t(`cos.rarity.${it.rarity}`)), h('span.cos-dot', '·'), h('span.cos-slot', t(`cos.slot.${it.slot}`))),
      h('div.cos-foot', foot));
  }

  function render() {
    if (clock) clock.stop();
    clock = null;
    const ev = ((view && view.events) || []).find((e) => e.active);
    if (!ev) {
      swap(content, h('div.evw-none', icon('star', { scale: 3 }), h('div', t('cos.noEvent'))));
      return;
    }
    const want = ev.id === 'halloween' ? 'halloween' : 'stars';
    if (theme !== want) {
      theme = want;
      fx.setTheme(want);
      if (!document.documentElement.classList.contains('reduce-motion')) fx.start();
    }
    const list = view.items.filter((i) => i.event.id === ev.id).sort(byRarity);
    const got = list.filter((i) => i.owned).length;
    const ready = list.filter((i) => i.ready).length;
    clock = countdown(ev.ends);
    body.style.setProperty('--ev', ev.color || 'var(--acc)');
    body.classList.toggle('halloween', ev.id === 'halloween');
    swap(content,
      h('div.evw-head',
        ev.id === 'halloween' ? h('span.evw-lantern', icon('pumpkin', { scale: 4 })) : h('span.evw-badge', icon('star', { scale: 3 })),
        h('div.evw-text', h('div.evw-kicker', t('cos.event')), h('div.evw-title', local(ev.name)), h('div.evw-sub', t('cos.eventSub'))),
        clock.el),
      h('div.evw-progress',
        h('span', t('cos.collected', { n: got, total: list.length })),
        ready ? h('span.cos-ev-ready', t('cos.readyCount', { n: ready })) : null,
        h('div.cos-bar', h('i', { style: { width: `${list.length ? (got / list.length) * 100 : 0}%` } }))),
      h('div.evw-cards', list.map(card)));
  }

  const off = onEvent('cosmetics:changed', (v) => {
    view = v;
    render();
  });
  modal({
    body,
    width: 980,
    cls: 'ev-dialog',
    onClose: () => {
      off();
      if (clock) clock.stop();
      fx.dispose();
    },
    buttons: [
      { label: t('cos.toSkins'), onClick: (close) => { close(false); if (go) go('skins'); } },
      { label: t('common.close'), variant: 'primary', value: false },
    ],
  });
  api('cosmetics:state').then((v) => {
    view = v;
    render();
  }).catch((e) => swap(content, h('div.evw-none', e.message)));
}

// Home, under the event: the shop's packs one after another — the ones not
// bought yet first (its colour, its items' pictures in turn, its price in
// coins; one you have: "yours") — a click opens the shop.
export function shopPromo(go) {
  const el = h('button.lobby-event.lobby-shop', { type: 'button', hidden: true, onclick: () => go('shop') });
  let turn = 0;
  let pics = 0;

  function show(state) {
    clearInterval(turn);
    clearInterval(pics);
    const packs = ((state && state.packs) || []).filter((p) => (p.items || []).length);
    packs.sort((a, b) => Number(!!a.owned) - Number(!!b.owned) || Number(!!b.featured) - Number(!!a.featured));
    if (!packs.length) {
      el.hidden = true;
      return;
    }
    let k = 0;
    const one = () => {
      clearInterval(pics);
      const p = packs[k];
      const imgs = p.items.map((it, n) => h('img', { src: iconUrl(it.id), alt: '', draggable: false, class: n ? '' : 'on' }));
      if (p.color) el.style.setProperty('--ev', p.color);
      swap(
        el,
        h('div.lobby-event-head', h('span', t('nav.shop')), p.featured ? h('span.lobby-event-new', t('shop.featured')) : null),
        h('div.lobby-event-title', getLang() === 'en' ? p.nameEn || p.name : p.name),
        h('div.lobby-event-show', imgs),
        p.owned
          ? h('div.lobby-event-foot', icon('check'), h('span', t('shop.owned')))
          : h('div.lobby-event-foot', h('img.coin', { src: 'mcl://app/assets/images/coin.png', alt: '', draggable: false }), h('b', String(p.price)), h('span.grow'), h('span', t('shop.buy'))),
      );
      el.setAttribute('aria-label', `${t('nav.shop')}: ${p.name}`);
      let n = 0;
      if (imgs.length > 1 && !stillMotion()) {
        pics = setInterval(() => {
          imgs[n].classList.remove('on');
          n = (n + 1) % imgs.length;
          imgs[n].classList.add('on');
        }, 2600);
      }
    };
    one();
    // the next pack every few seconds (a change of picture, not a motion: with fewer animations too)
    if (packs.length > 1) {
      turn = setInterval(() => {
        k = (k + 1) % packs.length;
        one();
      }, 5000);
    }
    el.hidden = false;
  }

  api('shop:state').then(show).catch(() => {});
  const off = onEvent('shop:changed', show);
  return {
    el,
    dispose: () => {
      clearInterval(turn);
      clearInterval(pics);
      off();
    },
  };
}

// Home: the running event, small, in the lobby's corner — its items in turn
// (pictures, no 3D: nothing to slow the lobby), the time left, and whether a
// reward waits; a click opens its window.
export function eventPromo(go) {
  const el = h('button.lobby-event', { type: 'button', hidden: true, onclick: () => showEventWindow(go) });
  let turn = 0;
  let clock = 0;

  function show(view) {
    clearInterval(turn);
    clearInterval(clock);
    const ev = view && (view.events || []).find((e) => e.active);
    if (!ev) {
      el.hidden = true;
      return;
    }
    const items = view.items.filter((i) => i.event.id === ev.id).sort(byRarity);
    const got = items.filter((i) => i.owned).length;
    const ready = items.filter((i) => i.ready).length;
    const pics = items.map((it, k) => h('img', { src: iconUrl(it.id), alt: '', draggable: false, class: k ? '' : 'on' }));
    const left = h('span');
    const tick = () => {
      const [d, hh, m] = remaining(ev.ends);
      left.textContent = d ? t('cos.leftDH', { d, h: hh }) : t('cos.leftHM', { h: hh, m });
    };
    if (ev.color) el.style.setProperty('--ev', ev.color);
    swap(
      el,
      h('div.lobby-event-head', h('span', t('cos.event')), ready ? h('span.lobby-event-ready', t('cos.readyChip')) : null),
      h('div.lobby-event-title', local(ev.name)),
      h('div.lobby-event-show', pics),
      h('div.lobby-event-foot', icon('clock'), left, h('span.grow'), h('b', `${got}/${items.length}`)),
    );
    el.setAttribute('aria-label', `${t('cos.event')} ${local(ev.name)}`);
    tick();
    clock = setInterval(tick, 30000);
    let k = 0;
    if (pics.length > 1 && !stillMotion()) {
      turn = setInterval(() => {
        pics[k].classList.remove('on');
        k = (k + 1) % pics.length;
        pics[k].classList.add('on');
      }, 2600);
    }
    el.hidden = false;
  }

  api('cosmetics:state').then(show).catch(() => {});
  const off = onEvent('cosmetics:changed', show);
  return {
    el,
    dispose: () => {
      clearInterval(turn);
      clearInterval(clock);
      off();
    },
  };
}
