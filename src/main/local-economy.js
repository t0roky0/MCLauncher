'use strict';
// Offline gameplay currency, purchases and seasonal gifts. All economic
// changes use one atomic file, so a reward and its claim cannot diverge.
const fs = require('fs');
const path = require('path');
const { randomInt } = require('crypto');
const paths = require('./paths');
const log = require('./log');
const { newYear } = require('./holiday');
const FILE = path.join(paths.appDir, 'local-economy.json');
const DAY = 86400000;
let data = null, timer = null, testNow = null;
const now = () => testNow == null ? new Date() : new Date(testNow);
const object = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const copy = (v) => JSON.parse(JSON.stringify(v));
const money = (n) => Number.isSafeInteger(n) && n >= 0 ? n : 0;
const keyOf = (key) => /^x:\d{1,20}$/.test(key) ? key : 'local';
function load() {
  if (data) return data;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw.version !== 1 || !raw.accounts || Array.isArray(raw.accounts)) throw new Error('Invalid local economy file');
    data = raw;
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Error('Не удалось прочитать локальные монеты. Файл сохранён без изменений.');
    data = { version: 1, accounts: {} };
    // Keep saved progress when migrating from the retired server-backed quests.
    // Its wallet was not cached: never guess the remote balance or erase its file.
    try {
      const legacy = JSON.parse(fs.readFileSync(path.join(paths.appDir, 'quests.json'), 'utf8'));
      for (const [key, old] of Object.entries(object(legacy.accounts))) {
        if (!Number.isInteger(old?.week) || !Array.isArray(old.quests)) continue;
        const b = bucket(data, key), entry = weekEntry(b, old.week);
        b.coins = money(old.coins);
        b.seen = old.seen ?? null;
        entry.days = Array.isArray(old.days) ? [...new Set(old.days.filter(d => typeof d === 'string').map(d => d.split('-').map(Number).join('-')))] : [];
        for (const q of specs(old.week)) {
          const previous = old.quests.find(p => p.kind === q.kind);
          if (!previous) continue;
          const progress = Number(object(old.progress)[previous.id]);
          entry.progress[q.kind] = Number.isFinite(progress) ? Math.max(0, Math.min(q.goal, progress)) : 0;
          if (Array.isArray(old.claimed) && old.claimed.includes(previous.id)) entry.claimed.push(q.id);
        }
        if (old.reward?.state === 'taken' && Array.isArray(old.reward.cards) && old.reward.cards.length === 3 && Number.isInteger(old.reward.pick) && old.reward.pick >= 0 && old.reward.pick <= 2) {
          entry.reward = copy(old.reward);
        } else if (old.reward?.state === 'ready') entry.claimed = specs(old.week).map(q => q.id);
        if (Number.isInteger(old.lastWeek?.week)) {
          const last = weekEntry(b, old.lastWeek.week);
          last.claimed = specs(old.lastWeek.week).map(q => q.id);
        }
      }
    } catch (legacyError) {
      if (legacyError.code !== 'ENOENT') log.warn('Local economy: legacy quests could not be imported; original file kept.');
    }
  }
  return data;
}
function write(next) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  if (fs.existsSync(FILE)) fs.copyFileSync(FILE, `${FILE}.bak`);
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(next, null, 1));
  fs.renameSync(`${FILE}.tmp`, FILE);
}
function flush() {
  clearTimeout(timer); timer = null;
  if (data) write(data);
}
function change(fn, immediate = true) {
  const next = copy(load());
  const result = fn(next);
  if (immediate) { write(next); clearTimeout(timer); timer = null; }
  data = next;
  if (!immediate && !timer) {
    timer = setTimeout(() => { timer = null; try { flush(); } catch (e) { log.warn(e.message); } }, 10000);
    timer.unref?.();
  }
  return result;
}
function bucket(s, key) {
  key = keyOf(key);
  if (!s.accounts[key]) s.accounts[key] = { coins: 0, owned: {}, gifts: {}, weeks: {}, seen: null };
  const b = s.accounts[key];
  b.coins = money(b.coins); b.owned = object(b.owned); b.gifts = object(b.gifts); b.weeks = object(b.weeks);
  return b;
}
function catalog() { return JSON.parse(fs.readFileSync(paths.asset('cosmetics', 'index.json'), 'utf8')); }
function packs() { return JSON.parse(fs.readFileSync(paths.asset('cosmetics', 'shop.json'), 'utf8')); }
function calendar(date = now()) {
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const week = Math.floor((day - Date.UTC(1970, 0, 5)) / (7 * DAY));
  const start = new Date(Date.UTC(1970, 0, 5) + week * 7 * DAY);
  return { week, starts: new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()).getTime(),
    ends: new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 7).getTime() };
}
function specs(week) {
  return [
    { kind: 'minutes', goal: 30, title: { ru: 'Сыграй 30 минут в любом мире', en: 'Play 30 minutes in any world' } },
    { kind: 'blocks', goal: 500, title: { ru: 'Пройди 500 блоков', en: 'Travel 500 blocks' } },
    { kind: 'days', goal: 2, title: { ru: 'Поиграй в два разных дня', en: 'Play on two different days' } },
  ].map(q => ({ ...q, id: `local-w${week}-${q.kind}`, coins: 50 }));
}
function weekEntry(b, week) {
  if (!b.weeks[week]) b.weeks[week] = { progress: {}, days: [], claimed: [], reward: null };
  return b.weeks[week];
}
const rewardOf = (e) => e?.reward || { state: (e?.claimed.length || 0) >= 3 ? 'ready' : 'locked' };
function owned(key) { return { ...bucket(load(), key).owned }; }
function wallet(key) {
  const b = bucket(load(), key), season = newYear(now());
  return { coins: b.coins, owned: { ...b.owned }, gift: { ...season, item: b.gifts[season.season]?.item || null } };
}
function buy(key, packId, existing = []) {
  const pack = packs().find(p => p.id === packId);
  if (!pack || !Number.isSafeInteger(pack.price) || pack.price < 0) return { ok: false, error: 'unknown' };
  const b = bucket(load(), key), have = new Set([...existing, ...Object.keys(b.owned)]);
  if (pack.items.every(id => have.has(id))) return { ok: true, again: true, items: [] };
  if (b.coins < pack.price) return { ok: false, error: 'funds' };
  return change(s => {
    const target = bucket(s, key); target.coins -= pack.price;
    for (const id of pack.items) target.owned[id] = { at: now().getTime(), source: 'shop', pack: pack.id };
    return { ok: true, again: false, items: [...pack.items] };
  });
}
function gift(key, existing = []) {
  const season = newYear(now());
  if (!season.active) return { ok: false, error: 'season' };
  const b = bucket(load(), key), old = b.gifts[season.season];
  if (old) return { ok: true, again: true, item: old.item };
  const have = new Set([...existing, ...Object.keys(b.owned)]);
  const options = catalog().filter(it => !have.has(it.id));
  if (!options.length) return { ok: false, error: 'complete' };
  const item = options[randomInt(options.length)].id;
  return change(s => {
    const target = bucket(s, key), at = now().getTime();
    target.owned[item] = { at, source: 'new-year', season: season.season };
    target.gifts[season.season] = { item, at };
    return { ok: true, again: false, item };
  });
}
function quests(key) {
  const { week, ends } = calendar(), b = bucket(load(), key), e = weekEntry(b, week);
  const last = b.weeks[week - 1], reward = rewardOf(e);
  return { account: true, local: true, week, ends, fresh: b.seen !== week,
    quests: specs(week).map(q => ({ ...q, claimed: e.claimed.includes(q.id), progress: Math.min(q.goal, Math.floor(q.kind === 'days' ? e.days.length : e.progress[q.kind] || 0)) })),
    reward: copy(reward), rewardWeek: reward.state === 'ready' ? week : rewardOf(last).state === 'ready' ? week - 1 : null };
}
function add(key, kind, amount) {
  if (!['minutes', 'blocks'].includes(kind) || !Number.isFinite(amount) || amount <= 0) return [];
  const { week } = calendar(), b = bucket(load(), key), e = weekEntry(b, week);
  if (e.claimed.length >= 3) return [];
  const draft = copy(e), list = specs(week), q = list.find(x => x.kind === kind);
  draft.progress[kind] = Math.min(q.goal, (draft.progress[kind] || 0) + amount);
  if (kind === 'minutes') {
    const d = now(), today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (!draft.days.includes(today)) draft.days.push(today);
  }
  const newly = list.filter(q => !draft.claimed.includes(q.id) && (q.kind === 'days' ? draft.days.length : draft.progress[q.kind] || 0) >= q.goal);
  for (const q of newly) draft.claimed.push(q.id);
  change(s => {
    const target = bucket(s, key); target.weeks[week] = draft;
    target.coins += newly.reduce((sum, q) => sum + q.coins, 0);
  }, newly.length > 0);
  return newly;
}
function seen(key, week) {
  if (calendar().week === Number(week)) change(s => { bucket(s, key).seen = Number(week); });
  return quests(key);
}
function pickReward(key, asked, pick, existing = []) {
  const week = calendar().week;
  if (![week, week - 1].includes(asked) || !Number.isInteger(pick) || pick < 0 || pick > 2) return { ok: false, error: 'locked' };
  const b = bucket(load(), key), e = b.weeks[asked];
  if (!e || e.claimed.length < 3) return { ok: false, error: 'locked' };
  if (e.reward) return { ok: true, again: true, ...copy(e.reward), coins: b.coins };
  const have = new Set([...existing, ...Object.keys(b.owned)]);
  const available = packs().filter(p => p.items.some(id => !have.has(id)));
  const cards = Array.from({ length: 3 }, () => {
    if (available.length && randomInt(1000) < 25) {
      const [p] = available.splice(randomInt(available.length), 1);
      return { type: 'item', pack: p.id, items: p.items };
    }
    return { type: 'coins', coins: 75 + randomInt(26) };
  });
  return change(s => {
    const target = bucket(s, key), got = cards[pick];
    if (got.type === 'coins') target.coins += got.coins;
    else for (const id of got.items) target.owned[id] = { at: now().getTime(), source: 'weekly', week: asked };
    target.weeks[asked].reward = { state: 'taken', cards, pick };
    return { ok: true, again: false, cards, pick, coins: target.coins };
  });
}
module.exports = { wallet, owned, buy, gift, quests, add, seen, pickReward, flush,
  _test: { setNow: value => { testNow = value; }, reset: () => { data = null; clearTimeout(timer); timer = null; }, file: FILE } };
