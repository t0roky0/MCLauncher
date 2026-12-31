import { h } from './dom.js';
import { t, getLang } from './i18n.js';
import { button } from './ui.js';


export function holidayGift(gift, busy, onClaim) {
  if (!gift?.active) return null;
  const got = gift.item;
  const name = got && (getLang() === 'en' ? got.nameEn || got.name : got.name);
  const art = got
    ? h('img', { src: `mcl://app/assets/cosmetics/${got.id}/icon.png`, alt: '', draggable: false })
    : h('img.ny-present', { src: 'mcl://app/assets/images/new-year-gift-user.png', alt: '', draggable: false });
  return h('section.ny-gift', { class: got ? 'claimed' : '', 'aria-label': t('shop.giftTitle') },
    h('i.ny-gift-snow.first', { 'aria-hidden': 'true' }),
    h('i.ny-gift-snow.second', { 'aria-hidden': 'true' }),
    h('div.ny-gift-art', art),
    h('div.ny-gift-copy',
      h('div.ny-gift-kicker', t('shop.giftSeason', { year: gift.season })),
      h('div.ny-gift-title', got ? name : t('shop.giftTitle')),
      h('div.ny-gift-description', t(got ? 'shop.giftReceived' : gift.complete ? 'shop.giftComplete' : 'shop.giftHint'))),
    h('div.ny-gift-action',
      button(t(got ? 'shop.giftClaimed' : gift.complete ? 'shop.giftAll' : busy ? 'shop.giftOpening' : 'shop.giftOpen'),
        { cls: 'ny-gift-button', disabled: busy || !!got || gift.complete, onClick: onClaim }),
      h('div.ny-gift-date', t('shop.giftDates'))));
}
