const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { newYear } = require('../../src/main/holiday');

function load(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-local-economy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mod = { exports: {} };
  let failWrite = false;
  const deps = {
    fs: { ...fs, renameSync(...args) { if (failWrite) throw new Error('Disk full'); return fs.renameSync(...args); } },
    './paths': { appDir: dir, asset: (...p) => path.join(__dirname, '../../assets', ...p) },
    './log': { warn() {} }, './holiday': { newYear },
    crypto: { randomInt: (max) => max === 1000 ? 999 : 0 },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/main/local-economy.js'), 'utf8'), {
    module: mod, exports: mod.exports, require: id => deps[id] || require(id),
    setTimeout: () => 0, clearTimeout() {}, console, Date,
  });
  const e = mod.exports;
  e._test.setNow('2026-12-22T12:00:00');
  return { e, dir, fail: () => { failWrite = true; } };
}

test('holiday boundaries: December 20 through January 10, same season across New Year', () => {
  assert.equal(newYear(new Date(2026, 11, 19, 23, 59)).active, false);
  assert.equal(newYear(new Date(2026, 11, 20)).active, true);
  assert.equal(newYear(new Date(2027, 0, 10, 23, 59)).active, true);
  assert.equal(newYear(new Date(2027, 0, 11)).active, false);
  assert.equal(newYear(new Date(2026, 11, 31)).season, newYear(new Date(2027, 0, 1)).season);
});
test('offline quests: partial progress survives restart; each quest pays once', t => {
  const { e } = load(t);
  e.add('local', 'minutes', 15); e.flush(); e._test.reset();
  assert.equal(e.quests('local').quests[0].progress, 15);
  e.add('local', 'minutes', 15);
  assert.equal(e.wallet('local').coins, 50);
  e.add('local', 'minutes', 50);
  assert.equal(e.wallet('local').coins, 50);
  e.add('local', 'blocks', 500);
  e._test.setNow('2026-12-23T12:00:00'); e.add('local', 'minutes', 1);
  assert.equal(e.wallet('local').coins, 150);
  assert.equal(e.quests('local').reward.state, 'ready');
  const week = e.quests('local').week;
  const first = e.pickReward('local', week, 1);
  const second = e.pickReward('local', week, 2);
  assert.equal(first.coins, 225); assert.equal(second.coins, 225);
  assert.equal(second.pick, 1); assert.equal(second.again, true);
  e._test.reset(); assert.equal(e.wallet('local').coins, 225);
});
test('offline purchase debits once, persists ownership and rejects insufficient funds', t => {
  const { e } = load(t);
  assert.equal(e.buy('local', 'cone_pack').error, 'funds');
  e.add('local', 'minutes', 30); e.add('local', 'blocks', 500);
  e._test.setNow('2026-12-23T12:00:00'); e.add('local', 'minutes', 1);
  assert.equal(e.buy('local', 'cone_pack').ok, true);
  assert.equal(e.wallet('local').coins, 0);
  assert.equal(e.buy('local', 'cone_pack').again, true);
  e._test.reset(); assert.ok(e.owned('local').traffic_cone);
  assert.equal(e.buy('local', 'missing').error, 'unknown');
});
test('gift is unowned, once per season, persistent across restart and January', t => {
  const { e } = load(t);
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../../assets/cosmetics/index.json')));
  const existing = catalog.filter(i => i.id !== 'straw_hat').map(i => i.id);
  const result = e.gift('local', existing);
  assert.equal(result.item, 'straw_hat');
  e._test.reset(); e._test.setNow('2027-01-01T12:00:00');
  assert.equal(e.gift('local').again, true);
  assert.equal(e.gift('local').item, 'straw_hat');
  e._test.setNow('2027-01-11T00:00:00');
  assert.equal(e.gift('local').error, 'season');
  e._test.setNow('2027-12-20T12:00:00');
  assert.equal(e.gift('local').again, false);
});
test('full collection does not consume a gift; accounts do not share balances', t => {
  const { e } = load(t);
  const all = JSON.parse(fs.readFileSync(path.join(__dirname, '../../assets/cosmetics/index.json'))).map(i => i.id);
  assert.equal(e.gift('local', all).error, 'complete');
  assert.equal(e.wallet('local').gift.item, null);
  e.add('x:123', 'minutes', 30);
  assert.equal(e.wallet('x:123').coins, 50);
  assert.equal(e.wallet('x:456').coins, 0);
  assert.equal(e.wallet('local').coins, 0);
});
test('week rollover preserves balance and previous bonus; invalid progress never pays', t => {
  const { e } = load(t);
  for (const n of [NaN, Infinity, -50, 0]) e.add('local', 'minutes', n);
  assert.equal(e.wallet('local').coins, 0);
  e.add('local', 'minutes', 30); e.add('local', 'blocks', 500);
  e._test.setNow('2026-12-23T12:00:00'); e.add('local', 'minutes', 1);
  const week = e.quests('local').week;
  e._test.setNow('2026-12-28T00:01:00');
  assert.equal(e.quests('local').quests[0].progress, 0);
  assert.equal(e.quests('local').rewardWeek, week);
  assert.equal(e.pickReward('local', week, 0).ok, true);
  assert.equal(e.wallet('local').coins, 225);
});
test('write failure cannot grant a gift or spend coins; malformed save is not replaced', t => {
  const { e, fail } = load(t);
  e.flush(); fail();
  assert.throws(() => e.gift('local'), /Disk full/);
  assert.equal(e.wallet('local').gift.item, null);
  e._test.reset();
  fs.writeFileSync(e._test.file, '{broken');
  assert.throws(() => e.wallet('local'), /локальные монеты/);
  assert.equal(fs.readFileSync(e._test.file, 'utf8'), '{broken');
});
test('migration preserves legacy progress and claimed quests without inventing a remote balance', t => {
  const { e, dir } = load(t);
  const week = e.quests('local').week;
  e._test.reset();
  const legacy = { accounts: { 'x:123': { week, quests: [
    { id: 'old-minutes', kind: 'minutes' }, { id: 'old-blocks', kind: 'blocks' }],
    progress: { 'old-minutes': 12, 'old-blocks': 500 }, days: ['2026-12-22'],
    claimed: ['old-blocks'], reward: { state: 'locked' } } } };
  const file = path.join(dir, 'quests.json');
  fs.writeFileSync(file, JSON.stringify(legacy));
  const view = e.quests('x:123');
  assert.equal(view.quests[0].progress, 12);
  assert.equal(view.quests[1].claimed, true);
  assert.equal(e.wallet('x:123').coins, 0);
  e.add('x:123', 'blocks', 100); e.flush(); e._test.reset();
  assert.equal(e.wallet('x:123').coins, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), legacy);
});
