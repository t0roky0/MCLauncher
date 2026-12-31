'use strict';
// Gameplay samples, wallet and claims are local; no Xbox session or relay needed.
const economy = require('./local-economy');
const cosmetics = () => require('./cosmetics');
const key = () => cosmetics().account();
const listeners = new Set();
let timer = null, lastWeek = null, lastKey = null;
const emit = (type, payload) => { for (const fn of listeners) { try { fn(type, payload); } catch {} } };
const view = () => economy.quests(key());
function refresh() {
  const v = view(); lastWeek = v.week; lastKey = key(); emit('changed', v);
  return Promise.resolve(v);
}
function add(kind, amount) {
  const before = view();
  const got = economy.add(key(), kind, amount);
  if (!Number.isFinite(amount) || amount <= 0 || !['minutes', 'blocks'].includes(kind)) return;
  const v = view();
  if (JSON.stringify(before) === JSON.stringify(v)) return;
  for (const q of got) emit('claimed', { id: q.id, title: q.title, coins: q.coins,
    count: v.quests.filter(q => q.claimed).length, ready: v.reward.state === 'ready' });
  emit('changed', v);
}
function seen(week) { const v = economy.seen(key(), Number(week)); emit('changed', v); return v; }
async function pickReward(week, pick) {
  const have = cosmetics().view().items.filter(i => i.owned).map(i => i.id);
  const res = economy.pickReward(key(), Number(week), Number(pick), have);
  if (res.ok) {
    if (!res.again && res.cards[res.pick].type === 'item') cosmetics().localChanged(res.cards[res.pick].items);
    emit('changed', view());
  }
  return res;
}
function start() {
  refresh(); clearInterval(timer);
  timer = setInterval(() => { const v = view(); if (v.week !== lastWeek || key() !== lastKey) refresh(); }, 60000);
  timer.unref?.();
}
module.exports = { start, refresh, add, view, seen, pickReward, flush: economy.flush,
  onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
