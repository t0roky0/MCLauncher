'use strict';
// The local shop never contacts the former relay or a payment provider.
const fs = require('fs');
const paths = require('./paths');
const cosmetics = require('./cosmetics');
const economy = require('./local-economy');
function catalogue() { return JSON.parse(fs.readFileSync(paths.asset('cosmetics', 'shop.json'), 'utf8')); }
const key = () => cosmetics.account();
const existing = () => cosmetics.view().items.filter(i => i.owned).map(i => i.id);
function state() {
  const all = cosmetics.view().items, items = new Map(all.map(i => [i.id, i]));
  const wallet = economy.wallet(key());
  const item = wallet.gift.item && items.get(wallet.gift.item);
  return { coins: wallet.coins, online: true, local: true, products: [],
    gift: { ...wallet.gift, item: item ? { id: item.id, name: item.name, nameEn: item.nameEn } : null,
      complete: all.length > 0 && all.every(i => i.owned) },
    packs: catalogue().map(p => ({ ...p, owned: p.items.every(id => items.get(id)?.owned),
      items: p.items.map(id => items.get(id)).filter(Boolean).map(i => ({ id: i.id, name: i.name, nameEn: i.nameEn, slot: i.slot, rarity: i.rarity })) })) };
}
async function refresh() { return state(); }
async function buy(id) {
  const res = economy.buy(key(), id, existing());
  if (res.ok && !res.again) cosmetics.localChanged(res.items);
  return { ...res, state: state() };
}
async function gift() {
  const res = economy.gift(key(), existing());
  if (res.ok && !res.again) cosmetics.localChanged([]);
  return { ...res, state: state() };
}
module.exports = { state, refresh, buy, gift, start() {},
  // Legacy code redemption cannot overwrite a locally earned balance.
  setCoins() {}, pay: async () => ({ ok: false, error: 'unavailable' }), onPaid: () => () => {} };
