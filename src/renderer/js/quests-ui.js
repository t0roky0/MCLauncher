// The week's quests (src/main/quests.js) in the window: a small card in the
// lobby's corner (the three, how far they've got, the time left), the "drop"
// a new week's quests come in with, and the reward once all three are done —
// three cards face down, one picked: it comes to the middle, shakes, bursts
// and turns over (coins fly out; a rare pack shines gold), then the other two
// show what they held, as in a CS case.
import { h, swap } from './dom.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { api, onEvent } from './core.js';
import { button, toast, modal } from './ui.js';
import { remaining } from './cosmetics-panel.js';

const COIN = 'mcl://app/assets/images/coin.png';
const LOGO = 'mcl://app/assets/icon/app.png';
const local = (o) => (o && typeof o === 'object' ? (getLang() === 'en' ? o.en : o.ru) || o.ru || '' : String(o || ''));
const num = (n) => Math.floor(n).toLocaleString(getLang() === 'en' ? 'en-US' : 'ru-RU');
const stillMotion = () => document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// each kind of quest: its sign and colour
const KIND = {
  minutes: { ic: 'clock', color: '#5fc35a' },
  serverMinutes: { ic: 'server', color: '#9a62ff' },
  blocks: { ic: 'block', color: '#4b8bff' },
  kills: { ic: 'gamepad', color: '#ef5a50' },
  days: { ic: 'refresh', color: '#e4ae39' },
};
const kindOf = (q) => KIND[q.kind] || KIND.minutes;

export function progressText(q) {
  if (q.kind === 'minutes' || q.kind === 'serverMinutes') return t('quests.min', { a: num(q.progress), b: num(q.goal) });
  if (q.kind === 'days') return t('quests.days', { a: num(q.progress), b: num(q.goal) });
  return `${num(q.progress)} / ${num(q.goal)}`;
}

export function leftText(ends) {
  const [d, hh, m] = remaining(ends);
  return d ? t('cos.leftDH', { d, h: hh }) : t('cos.leftHM', { h: hh, m });
}

// A quest: its kind's sign (a tick once done), the name, a bar in its colour and how far
function row(q, { big = false } = {}) {
  const k = kindOf(q);
  const share = q.claimed ? 1 : Math.min(1, q.progress / Math.max(1, q.goal));
  return h(
    `div.q-row${big ? '.big' : ''}`,
    { class: q.claimed ? 'done' : '', style: { '--kc': k.color }, 'data-id': q.id },
    h('span.q-ic', icon(q.claimed ? 'check' : k.ic)),
    h('div.q-body',
      h('div.q-name', local(q.title), q.coins ? h('span.q-coin-reward', ` +${q.coins}`) : null),
      h('div.q-meter',
        h('div.q-bar', h('i', { style: { width: `${Math.round(share * 100)}%` } })),
        h('span.q-num', q.claimed ? t('quests.done') : big ? progressText(q) : `${num(q.progress)}/${num(q.goal)}`))),
  );
}

// The way to the reward: a bar in three parts (one a quest done), the cards face down at its end
function track(n) {
  return h('div.q-track',
    h('span.q-steps', [0, 1, 2].map((i) => h('i', { class: i < n ? 'on' : '' }))),
    h('span.q-deck', h('i'), h('i'), h('i')));
}

// The reward taken: what the card held, as a chip (the coins, or the cosmetic)
function prizeChip(card) {
  const item = card.type === 'item';
  return h('span.q-chip', { class: item ? 'rare' : '' },
    h('img', { src: item ? `mcl://app/assets/cosmetics/${(card.items || [])[0] || ''}/icon.png` : COIN, alt: '', draggable: false }),
    h('b', item ? t('quests.rareShort') : `+${card.coins}`));
}

// The week's quests in a plain window: the three, how far, the time left, the reward's state
export function showList(view, { fresh = false } = {}) {
  if (!view || !view.quests.length || document.querySelector('.dialog.quests-list')) return;
  const n = view.quests.filter((q) => q.claimed).length;
  const r = view.reward || { state: 'locked' };
  let foot;
  // (a reward still waiting may be last week's: this week's track as it is)
  if (view.rewardWeek != null) foot = h('div.ql-foot.ready', track(r.state === 'locked' ? n : 3), h('span', t('quests.rewardReady')));
  else if (r.state === 'taken') foot = h('div.ql-foot.taken', h('span.q-taken-l', icon('check'), t('quests.prizeLabel')), prizeChip(r.cards[r.pick]));
  else foot = h('div.ql-foot', track(n), h('span', t('quests.dropHint')));
  const body = h('div.ql',
    h('div.ql-left', icon('clock'), h('span', t('quests.dropSub', { left: leftText(view.ends) }))),
    ...view.quests.map((q) => row(q, { big: true })),
    foot);
  const buttons = view.rewardWeek != null
    ? [{ label: t('common.close'), value: false }, { label: t('quests.pickNow'), variant: 'primary', onClick: (close) => { close(true); setTimeout(() => showReward(view), 200); } }]
    : [{ label: fresh ? t('quests.dropGo') : t('common.close'), variant: fresh ? 'primary' : 'secondary', value: false }];
  modal({
    title: fresh ? t('quests.newTitle') : t('quests.title'),
    body,
    buttons,
    width: 460,
    cls: 'quests-list',
    onClose: () => { if (fresh) api('quests:seen', view.week).catch(() => {}); },
  });
}

// Home: the card in the lobby's corner (a click: the reward when it waits, else the week's quests)
export function questsPromo() {
  const el = h('button.lobby-event.lobby-quests', { type: 'button', hidden: true });
  let view = null;
  let clock = 0;
  let doneBefore = null; // the quests done as last shown: one done since flashes
  el.addEventListener('click', () => {
    if (view && view.quests.length) showList(view);
  });

  function show(v) {
    view = v;
    clearInterval(clock);
    if (!v || !v.account || !v.quests.length) {
      el.hidden = true;
      doneBefore = null;
      return;
    }
    const left = h('span');
    const tick = () => { left.textContent = leftText(v.ends); };
    tick();
    clock = setInterval(tick, 30000);
    const n = v.quests.filter((q) => q.claimed).length;
    const r = v.reward || { state: 'locked' };
    // the foot: the track and what to do; the reward taken, what it was
    let foot;
    if (v.rewardWeek != null) foot = [track(r.state === 'locked' ? n : 3), h('div.q-claim', icon('sparkle'), h('span', t('quests.pickNow')))];
    else if (r.state === 'taken') foot = [h('div.q-taken', h('span.q-taken-l', icon('check'), t('quests.prizeLabel')), prizeChip(r.cards[r.pick]))];
    else foot = [track(n), h('div.q-cap', t('quests.toOpen'))];
    el.classList.toggle('ready', v.rewardWeek != null);
    const rows = v.quests.map((q) => row(q));
    if (doneBefore) rows.forEach((x, i) => { if (v.quests[i].claimed && !doneBefore.has(v.quests[i].id)) x.classList.add('just'); });
    doneBefore = new Set(v.quests.filter((q) => q.claimed).map((q) => q.id));
    swap(el,
      h('div.lobby-event-head', h('span', t('quests.coinTitle')), h('span.q-left', icon('clock'), left)),
      h('div.q-list', rows),
      h('div.q-foot', foot));
    el.hidden = false;
  }

  api('quests:state').then(show).catch(() => {});
  const off = onEvent('quests:changed', show);
  return { el, dispose: () => { clearInterval(clock); off(); } };
}

// ---- the stage both use: a dark room, rays behind, a title ---------------------------------------
let open = null;
function stage(kicker, title, sub) {
  const el = h('div.qdrop', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div.qd-rays'),
    h('div.qd-head', h('div.qd-kicker', kicker), h('div.qd-title', title), sub ? h('div.qd-sub', sub) : null));
  document.body.append(el);
  open = el;
  return el;
}
function closeStage(el, still) {
  el.classList.add('closing');
  setTimeout(() => el.remove(), still ? 0 : 220);
  if (open === el) open = null;
}

// A card's tilt after the mouse, and the light on it
function tilt(card) {
  const move = (e) => {
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    card.style.setProperty('--rx', `${(0.5 - y) * 16}deg`);
    card.style.setProperty('--ry', `${(x - 0.5) * 18}deg`);
    card.style.setProperty('--mx', `${x * 100}%`);
    card.style.setProperty('--my', `${y * 100}%`);
  };
  const leave = () => { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); };
  card.addEventListener('pointermove', move);
  card.addEventListener('pointerleave', leave);
}

// ---- the drop: a new week's quests -------------------------------------------------------------
export function showDrop(view, { replay = false } = {}) {
  if (open || !view || !view.quests.length) return;
  const still = stillMotion();
  const cards = view.quests.map((q, i) => {
    const k = kindOf(q);
    const face = h('div.qd-face',
      h('div.qd-face-top', h('span.qd-kind-ic', icon(k.ic)), h('span.qd-num', `#${i + 1}`)),
      h('div.qd-name', local(q.title)),
      h('div.qd-progress', h('div.qd-pbar', h('i', { style: { width: `${Math.round(Math.min(1, q.claimed ? 1 : q.progress / Math.max(1, q.goal)) * 100)}%` } })),
        h('span', q.claimed ? t('quests.done') : progressText(q))));
    const back = h('div.qd-back', h('img', { src: LOGO, alt: '', draggable: false }), h('div.qd-back-q', '?'));
    const card = h('div.qd-card', { class: still ? 'shown' : '', style: { '--i': String(i), '--kc': k.color } }, h('div.qd-inner', back, face));
    tilt(card);
    return card;
  });
  const go = button(t('quests.dropGo'), { variant: 'primary', cls: 'qd-go' });
  const el = stage(t('quests.dropKicker'), t('quests.dropTitle'), t('quests.dropSub', { left: leftText(view.ends) }));
  el.append(h('div.qd-cards', cards), h('div.qd-hint', icon('sparkle'), h('span', t('quests.dropHint'))), go);
  const timers = [];
  if (!still) {
    cards.forEach((c, i) => timers.push(setTimeout(() => c.classList.add('shown'), 900 + i * 600)));
    timers.push(setTimeout(() => go.classList.add('ready'), 900 + cards.length * 600));
  } else go.classList.add('ready');
  const close = () => {
    timers.forEach(clearTimeout);
    document.removeEventListener('keydown', onKey, true);
    closeStage(el, still);
    if (!replay) api('quests:seen', view.week).catch(() => {});
  };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  go.addEventListener('click', close);
  requestAnimationFrame(() => go.focus());
}

// ---- the reward: three cards, one picked -------------------------------------------------------
// Dealt from below into a fan, they float there. The one picked comes to the
// middle (the other two fly off) and charges up: it shakes harder and harder,
// sparks are drawn into it, its glow turns the colour of what's inside once the
// server has said. Then it bursts — a flash, a ring, the stage jolts, the card
// spins over onto the prize, coins (a rare one: confetti and stars) fly out —
// and the other two come back and turn over one by one.
const GLOW = { coins: '#ffcf4a', item: '#ff6ad5' };
const CONFETTI = ['#ffd25e', '#ff6ad5', '#7ad7ff', '#8dff9a', '#ff8a4a', '#ffffff'];

function prizeFace(card, { missed = false } = {}) {
  if (card.type === 'item') {
    const id = (card.items || [])[0] || '';
    return h('div.qr-face.rare', missed ? h('div.qr-missed', t('quests.missed')) : null,
      h('div.qr-tag', t('quests.rare')),
      h('div.qr-item', h('img', { src: `mcl://app/assets/cosmetics/${id}/icon.png`, alt: '', draggable: false })),
      missed ? null : h('div.qr-label', t('quests.rareItem')));
  }
  const n = h('b', missed ? `+${card.coins}` : '+0');
  return h('div.qr-face.coins', missed ? h('div.qr-missed', t('quests.missed')) : null,
    h('div.qr-coin', h('img', { src: COIN, alt: '', draggable: false })),
    h('div.qr-amount', n),
    h('div.qr-label', t('quests.coins')));
}

function countUp(el, to, ms = 900, then = () => {}) {
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = `+${Math.round(to * (1 - (1 - k) ** 3))}`;
    if (k < 1) requestAnimationFrame(step);
    else then();
  };
  requestAnimationFrame(step);
}

// the middle of an element in the stage's own coordinates
function centreIn(stageEl, el) {
  const s = stageEl.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
}

// what flies out of a point of the stage, in arcs that fall: coins; a rare one, confetti and stars too
function burst(stageEl, x, y, { rare = false } = {}) {
  const count = rare ? 48 : 28;
  for (let i = 0; i < count; i++) {
    const kind = !rare || i % 3 === 0 ? 'coin' : i % 3 === 1 ? 'confetti' : 'star';
    const p = kind === 'coin' ? h('img.qr-bit', { src: COIN, alt: '', draggable: false }) : h(`i.qr-bit.qr-${kind}`);
    const a = Math.random() * Math.PI * 2;
    const d = 120 + Math.random() * 280;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    p.style.setProperty('--fall', `${200 + Math.sin(a) * d * 0.7 + Math.random() * 160}px`);
    p.style.setProperty('--rot', `${(Math.random() - 0.5) * 1000}deg`);
    if (kind === 'confetti') p.style.setProperty('--c', CONFETTI[i % CONFETTI.length]);
    p.style.animationDelay = `${Math.random() * 90}ms`;
    stageEl.append(p);
    setTimeout(() => p.remove(), 2300);
  }
}

// sparks drawn into the card while it charges, in the stage's glow colour (until the returned stop())
function charge(stageEl, card) {
  const timer = setInterval(() => {
    const c = centreIn(stageEl, card);
    for (let k = 0; k < 2; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = 170 + Math.random() * 170;
      const m = h('i.qr-mote');
      m.style.left = `${c.x}px`;
      m.style.top = `${c.y}px`;
      m.style.setProperty('--dx', `${Math.cos(a) * d}px`);
      m.style.setProperty('--dy', `${Math.sin(a) * d}px`);
      stageEl.append(m);
      setTimeout(() => m.remove(), 700);
    }
  }, 50);
  return () => clearInterval(timer);
}

// the moment it bursts: a flash from the card, a ring, the stage jolts
function pop(stageEl, card) {
  const c = centreIn(stageEl, card);
  const flash = h('div.qr-flash', { style: { '--fx': `${c.x}px`, '--fy': `${c.y}px` } });
  const ring = h('div.qr-wave', { style: { left: `${c.x}px`, top: `${c.y}px` } });
  stageEl.append(flash, ring);
  stageEl.classList.add('jolt');
  setTimeout(() => { flash.remove(); ring.remove(); stageEl.classList.remove('jolt'); }, 900);
}

export function showReward(view) {
  if (open || !view || view.rewardWeek == null) return;
  const week = view.rewardWeek;
  const still = stillMotion();
  const el = stage(t('quests.rewardKicker'), t('quests.rewardTitle'), t('quests.rewardSub'));
  const title = el.querySelector('.qd-title');
  const row_ = h('div.qr-cards', h('div.qr-halo'));
  const cards = [0, 1, 2].map((i) => {
    const back = h('div.qd-back.qr-back', h('img', { src: LOGO, alt: '', draggable: false }), h('div.qd-back-q', '?'));
    const card = h('button.qr-card', { type: 'button', style: { '--i': String(i) }, 'aria-label': t('quests.pickCard', { n: i + 1 }) },
      h('div.qr-bob', h('div.qr-tilt', h('div.qd-inner', back))));
    tilt(card);
    return card;
  });
  row_.append(...cards);
  const note = h('div.qd-hint', icon('sparkle'), h('span', t('quests.rewardHint')));
  const done = button(t('quests.collect'), { variant: 'primary', cls: 'qd-go' });
  el.append(row_, note, done);

  // where a card stands: moved from its own place in the row (x, y), turned, scaled, seen
  const centres = cards.map((c) => c.offsetLeft + c.offsetWidth / 2);
  const place = (card, { x = 0, y = 0, r = 0, s = 1, o = 1 } = {}) => {
    card.style.setProperty('--x', `${x}px`);
    card.style.setProperty('--y', `${y}px`);
    card.style.setProperty('--r', `${r}deg`);
    card.style.setProperty('--s', String(s));
    card.style.setProperty('--o', String(o));
  };
  // card k in the fan's place s (0 left, 1 middle, 2 right)
  const slot = (k, s, more = {}) => ({ x: centres[s] - centres[k], y: s === 1 ? 0 : 18, r: (s - 1) * 7, ...more });
  let dealt = still;
  if (still) {
    cards.forEach((c, k) => { place(c, slot(k, k)); c.classList.add('live'); });
  } else {
    // in from below, all from the middle, one after another
    cards.forEach((c, k) => { c.classList.add('held'); place(c, { x: centres[1] - centres[k], y: 380, r: (1 - k) * 16, s: 0.55, o: 0 }); });
    void row_.offsetWidth; // laid out there first: from there they move
    cards.forEach((c, k) => {
      c.classList.remove('held');
      c.style.transitionDelay = `${k * 0.14}s`;
      place(c, slot(k, k));
    });
    setTimeout(() => {
      cards.forEach((c) => { c.style.transitionDelay = ''; c.classList.add('live'); });
      dealt = true;
    }, 1000);
  }

  let busy = false;
  let closable = false;
  const close = () => {
    if (!closable) return;
    document.removeEventListener('keydown', onKey, true);
    closeStage(el, still);
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && !busy) { e.preventDefault(); closable = true; close(); }
    if (e.key === 'Enter' && closable) { e.preventDefault(); close(); }
  };
  document.addEventListener('keydown', onKey, true);
  done.addEventListener('click', close);

  cards.forEach((card, i) => card.addEventListener('click', async () => {
    if (busy || !dealt || el.classList.contains('picked')) return;
    busy = true;
    el.classList.add('picking', 'charging');
    card.classList.add('chosen');
    // the other two fly off to their side; this one to the middle, bigger
    cards.forEach((c, k) => {
      if (k === i) return;
      const side = k < i ? -1 : 1;
      place(c, { x: side * (640 + Math.abs(k - i) * 120), y: 150, r: side * 34, s: 0.8, o: 0 });
    });
    place(card, { x: centres[1] - centres[i], y: -8, s: 1.2 });
    const stop = still ? () => {} : charge(el, card);
    const res = await Promise.all([api('quests:pick', week, i).catch((e) => ({ ok: false, error: e.message })), wait(still ? 0 : 1000)]).then(([r]) => r);
    if (!res || !res.ok) {
      stop();
      busy = false;
      el.classList.remove('picking', 'charging');
      card.classList.remove('chosen');
      cards.forEach((c, k) => place(c, slot(k, k)));
      toast(t(res && res.error === 'offline' ? 'quests.offline' : 'quests.pickError'), { kind: 'error' });
      return;
    }
    const got = res.cards[res.pick];
    const rare = got.type === 'item';
    // what's inside shows in the glow first, and it shakes hardest
    el.style.setProperty('--glow', rare ? GLOW.item : GLOW.coins);
    el.classList.add('tinted');
    await wait(still ? 0 : 850);
    stop();
    const face = prizeFace(got);
    card.querySelector('.qd-inner').append(face);
    el.classList.remove('charging', 'tinted');
    el.classList.add('picked', rare ? 'got-rare' : 'got-coins');
    card.classList.add('flip', rare ? 'is-rare' : 'is-coins');
    title.textContent = rare ? t('quests.rare') : t('quests.yourPrize');
    title.classList.add('again');
    if (!still) {
      pop(el, card);
      await wait(380); // the face comes round
      const c = centreIn(el, card);
      burst(el, c.x, c.y, { rare });
    }
    const amount = face.querySelector('.qr-amount');
    if (amount) countUp(amount.querySelector('b'), got.coins, still ? 1 : 1000, () => amount.classList.add('counted'));
    // the other two come back beside it and turn over, one by one
    await wait(still ? 0 : 1500);
    place(card, { x: centres[1] - centres[i], y: -8, s: 1.1 });
    const rest = [0, 1, 2].filter((k) => k !== i);
    rest.forEach((k, j) => {
      const c = cards[k];
      c.querySelector('.qd-inner').append(prizeFace(res.cards[k], { missed: true }));
      c.classList.add('other', res.cards[k].type === 'item' ? 'is-rare' : 'is-coins');
      place(c, slot(k, j === 0 ? 0 : 2, { s: 0.9, y: 26 }));
      setTimeout(() => c.classList.add('flip'), still ? 0 : 500 + j * 380);
    });
    await wait(still ? 0 : 500 + 380 + 600);
    note.querySelector('span').textContent = rare ? t('quests.gotRare') : t('quests.gotCoins', { n: got.coins });
    busy = false;
    closable = true;
    done.classList.add('ready');
    done.focus();
  }));
  requestAnimationFrame(() => cards[1].focus({ preventScroll: true }));
}

// A new week's quests: the drop, once; all three done: the reward, once a session
export function watchDrop() {
  let offered = null;
  const maybe = (v) => {
    if (!v || !v.account || !v.quests.length || document.hidden) return;
    if (v.fresh) showList(v, { fresh: true });
    else if (v.rewardWeek != null && offered !== v.rewardWeek) {
      offered = v.rewardWeek;
      showReward(v);
    }
  };
  api('quests:state').then(maybe).catch(() => {});
  onEvent('quests:changed', maybe);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) api('quests:state').then(maybe).catch(() => {}); });
}
