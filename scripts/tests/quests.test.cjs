const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

function launcher(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-offline-integration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const modules = {}, deps = {
    './paths': { appDir: dir, asset: (...p) => path.join(__dirname, '../../assets', ...p) },
    './log': { info() {}, warn() {} }, './receipts': { check: () => null },
  };
  function load(name) {
    if (deps[name]) return deps[name];
    if (!name.startsWith('./')) return require(name);
    if (!['./local-economy', './holiday', './cosmetics', './shop', './quests'].includes(name)) throw new Error('Unexpected dependency: ' + name);
    if (modules[name]) return modules[name].exports;
    const mod = modules[name] = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/main', name + '.js'), 'utf8'), {
      module: mod, exports: mod.exports, require: load, Date, console,
      setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    });
    return mod.exports;
  }
  const economy = load('./local-economy');
  economy._test.setNow('2026-12-22T12:00:00');
  const cosmetics = load('./cosmetics'); cosmetics.init();
  return { economy, cosmetics, quests: load('./quests'), shop: load('./shop') };
}

test('offline launcher: quests and purchases work without account sessions or relay dependencies', async t => {
  const { quests, shop, economy, cosmetics } = launcher(t);
  const events = []; quests.onEvent((kind, value) => events.push([kind, value]));
  assert.equal((await quests.refresh()).account, true);
  quests.add('minutes', 30); quests.add('blocks', 500);
  economy._test.setNow('2026-12-23T12:00:00'); quests.add('minutes', 1);
  assert.equal(shop.state().coins, 150);
  assert.equal(events.filter(([kind]) => kind === 'claimed').length, 3);
  assert.equal((await shop.buy('cone_pack')).ok, true);
  assert.equal(shop.state().coins, 0);
  assert.ok(cosmetics.worn().includes('traffic_cone'));
  cosmetics._test.reset(); economy._test.reset(); cosmetics.init();
  assert.ok(cosmetics.worn().includes('traffic_cone'));
  assert.equal(cosmetics.view().items.find(i => i.id === 'traffic_cone').owned, true);
});

test('offline gift: one item, no auto-equip, survives reload and can be worn', async t => {
  const { shop, cosmetics, economy } = launcher(t);
  const before = cosmetics.worn().join();
  const first = await shop.gift();
  assert.equal(first.ok, true);
  assert.equal(cosmetics.worn().join(), before);
  const second = await shop.gift();
  assert.equal(second.item, first.item); assert.equal(second.again, true);
  const item = cosmetics.view().items.find(i => i.id === first.item);
  assert.equal(item.owned, true);
  cosmetics.wear(item.slot, item.id);
  cosmetics._test.reset(); economy._test.reset(); cosmetics.init();
  assert.ok(cosmetics.worn().includes(item.id));
  assert.equal(shop.state().gift.item.id, item.id);
});

test('offline wallet remains separate between accounts and legacy receipt validation stays active', async t => {
  const { shop, cosmetics, quests } = launcher(t);
  cosmetics.setAccount('x:123'); quests.add('minutes', 30);
  assert.equal(shop.state().coins, 50);
  cosmetics.setAccount('x:456'); assert.equal(shop.state().coins, 0);
  cosmetics.setReceipts([{ pack: 'angel_pack', items: ['angel_wings'], sig: 'invalid' }]);
  assert.equal(cosmetics.view().items.find(i => i.id === 'angel_wings').owned, false);
  cosmetics.setAccount('x:123'); assert.equal(shop.state().coins, 50);
});
