// The party dialog: make a party or join one by its code; in a party — the
// code to send and members. The destination comes from the leader’s game.
import { h, swap } from './dom.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { api, store } from './core.js';
import { button, input, modal, toast, spinner, field, confirmDialog, toggleRow } from './ui.js';
import { skinFace, STEVE } from './skin3d.js';
import { currentAppearance } from './appearance.js';

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
}

// Others can't load our files: the skin travels as a small PNG data URL.
async function skinDataUrl(url) {
  const img = await loadImage(url);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  const d = c.toDataURL('image/png');
  return d.length < 40000 ? d : '';
}

export function selectedEntry() {
  const cfg = store.get('config') || {};
  const all = store.get('installs') || [];
  return all.find((e) => e.id === cfg.selectedInstall) || all[0] || null;
}

// What a member's launcher needs to start the same thing: onto a server,
// or (world = {folder, name}) into the leader's own world.
export function planFor(entry, server, world) {
  if (!entry) return null;
  const own = !!(world && world.folder) && !entry.isBedrock;
  return {
    edition: entry.isBedrock ? 'bedrock' : 'java',
    installName: entry.name,
    mcVersion: entry.mcVersion,
    loader: entry.isBedrock ? 'bedrock' : entry.loader,
    loaderVersion: entry.loaderVersion || '',
    server: own ? '' : server || '',
    mode: own ? 'world' : '',
    world: own ? world.folder : '',
    worldName: own ? world.name || world.folder : '',
  };
}

// The world of a plan, when it's the leader's own.
export function planWorld(plan) {
  return plan && plan.mode === 'world' && plan.world ? { folder: plan.world, name: plan.worldName } : null;
}

// What friends see of us: the very skin our lobby shows (Microsoft profile,
// local skin, or what Bedrock wears for an Xbox account).
export async function partyMe() {
  const cfg = store.get('config') || {};
  const acc = (cfg.accounts || []).find((a) => a.id === cfg.activeAccount) || (cfg.accounts || [])[0];
  let url = STEVE;
  let model = 'classic';
  let cape = '';
  try {
    const look = await currentAppearance();
    if (look && look.url) {
      url = look.url;
      model = look.model;
    }
    cape = (look && look.cape) || '';
  } catch {
    /* Steve */
  }
  const entry = selectedEntry();
  return {
    name: acc ? acc.name : 'Player',
    skin: await skinDataUrl(url).catch(() => ''),
    cape: cape ? await skinDataUrl(cape).catch(() => '') : '',
    model,
    edition: entry && entry.isBedrock ? 'bedrock' : 'java',
  };
}

export function partyLink(code) {
  return `mclauncher://party/${code}`;
}

// A lobby member as an Xbox friend: 'add', 'accept' (they asked first), 'sent',
// or null — no button: ourselves, already friends, or either side has no Xbox.
export function xboxFriendState(m) {
  const f = store.get('friends');
  if (m.self || !m.xuid || f?.status !== 'ok' || f.me?.xuid === m.xuid) return null;
  if (f.friends.some((x) => x.xuid === m.xuid)) return null;
  if (f.sent.some((x) => x.xuid === m.xuid)) return 'sent';
  return f.received.some((x) => x.xuid === m.xuid) ? 'accept' : 'add';
}

export async function addXboxFriend(m) {
  try {
    await api('friends:add', m.xuid);
    toast(t('toast.friendRequestSent', { name: m.name }), { kind: 'ok', icon: 'userPlus' });
  } catch (e) {
    toast(e.message, { kind: 'error' });
  }
}

const xboxLabel = (state) => {
  const ru = getLang() !== 'en';
  if (state === 'sent') return ru ? 'Заявка в Xbox отправлена' : 'Xbox request sent';
  if (state === 'accept') return ru ? 'Принять в друзья Xbox' : 'Accept Xbox request';
  return ru ? 'Добавить в друзья Xbox' : 'Add Xbox friend';
};

// the same entry for a menu, and the same button for a row
export function xboxFriendItem(m) {
  const state = xboxFriendState(m);
  return state && { label: xboxLabel(state), icon: state === 'sent' ? 'check' : 'userPlus', disabled: state === 'sent', onClick: () => addXboxFriend(m) };
}

export function xboxFriendButton(m) {
  const state = xboxFriendState(m);
  if (!state) return null;
  return button(null, { icon: state === 'sent' ? 'check' : 'userPlus', variant: 'ghost', cls: 'btn-icon btn-sm', title: xboxLabel(state), disabled: state === 'sent', onClick: () => addXboxFriend(m) });
}

// The leader shows someone out (they can't come back until the party ends).
export async function kickMember(m) {
  if (!(await confirmDialog(t('party.kickTitle'), t('party.kickText', { name: m.name }), { ok: t('party.kick') }))) return;
  try {
    await api('party:kick', m.id);
    toast(t('party.kickedOk', { name: m.name }), { kind: 'ok', icon: 'userMinus' });
  } catch (e) {
    toast(e.message, { kind: 'error' });
  }
}

// An Xbox friend's open lobby (friend-lobbies.js): in, with a click — after
// asking, if that means leaving the party we're in.
// "Join" pressed in Discord: that press is the consent, so straight in —
// unless we'd be leaving a party of our own for it.
export async function joinByCode(code, { after } = {}) {
  const same = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const p = store.get('party') || {};
  if (p.active && same(p.code) === same(code)) {
    if (after) after();
    return;
  }
  if (p.active && !(await confirmDialog(t('party.switchTitle'), t(p.leader ? 'party.switchDiscordLeader' : 'party.switchDiscord'), { ok: t('party.switch'), danger: !!p.leader }))) return;
  try {
    await api('party:join', code, await partyMe());
    toast(t('party.joinedDiscord'), { kind: 'party', icon: 'friends' });
    if (after) after();
  } catch (e) {
    toast(e.message, { kind: 'error' });
  }
}

export async function joinFriendLobby(item, { after } = {}) {
  if (item.joined) {
    if (after) after();
    return;
  }
  const p = store.get('party') || {};
  if (p.active) {
    const text = t(p.leader ? 'party.switchTextLeader' : 'party.switchText', { name: item.gamertag });
    if (!(await confirmDialog(t('party.switchTitle'), text, { ok: t('party.switch'), danger: !!p.leader }))) return;
  }
  try {
    await api('party:joinFriend', item.xuid, await partyMe());
    if (after) after();
  } catch (e) {
    toast(e.message, { kind: 'error' });
  }
}

export function lobbyLine(item) {
  const full = item.count >= item.capacity;
  const parts = [t(full ? 'friends.lobbyFull' : 'friends.lobbyOpen', { n: item.count, cap: item.capacity })];
  if (item.installName) parts.push(item.installName);
  return parts.join(' · ');
}

const hasXbox = () => {
  const cfg = store.get('config') || {};
  const acc = (cfg.accounts || []).find((a) => a.id === cfg.activeAccount);
  return !!acc && (acc.type === 'msa' || acc.type === 'xbox');
};

let openDialog = null;

export function openPartyDialog({ code = '' } = {}) {
  if (openDialog) openDialog.close();
  const body = h('div.party-dialog');
  let busy = false;

  async function create() {
    if (busy) return;
    busy = true;
    render();
    try {
      await api('party:create', await partyMe());
      const entry = selectedEntry();
      api('party:setPlan', planFor(entry, '')).catch(() => {});
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
    busy = false;
    render();
  }

  async function join(c) {
    if (busy) return;
    busy = true;
    render();
    try {
      await api('party:join', c, await partyMe());
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
    busy = false;
    render();
  }

  function copy(text, what) {
    navigator.clipboard.writeText(text).then(() => toast(what, { kind: 'ok', icon: 'copy' })).catch(() => {});
  }

  function memberRow(m, p) {
    const face = h('img.pm-face', { alt: '' });
    skinFace(m.skin || STEVE, 32).then((d) => (face.src = d)).catch(() => skinFace(STEVE, 32).then((d) => (face.src = d)));
    return h(
      'div.pm-row',
      face,
      h('div.pm-name', m.name),
      m.leader ? h('span.chip.acc', icon('star'), t('party.leader')) : null,
      m.self ? h('span.chip', t('party.you')) : null,
      h('span.pm-ed', m.edition === 'bedrock' ? 'Bedrock' : 'Java'),
      xboxFriendButton(m),
      p.leader && !m.self ? button(null, { icon: 'userMinus', variant: 'ghost', cls: 'btn-icon btn-sm pm-kick', title: t('party.kick'), onClick: () => kickMember(m) }) : null,
    );
  }

  function render() {
    const p = store.get('party') || { active: false };
    if (!p.active) {
      const codeInput = input({ value: code, placeholder: 'ABCD-EF23', maxLength: 12, onEnter: () => join(codeInput.value) });
      codeInput.classList.add('party-code-input');
      const open = (store.get('friendLobbies') || []).filter((l) => !l.joined);
      swap(
        body,
        open.length
          ? h(
              'div.party-friends',
              h('div.label', t('party.friendLobbies')),
              open.map((l) =>
                h(
                  'div.pf-row',
                  icon('friends'),
                  h('div.pf-text', h('div.pf-name', l.gamertag), h('div.pf-sub', lobbyLine(l))),
                  button(t('friends.join'), { variant: 'primary', icon: 'right', cls: 'btn-sm', disabled: busy || l.count >= l.capacity, onClick: () => joinFriendLobby(l) }),
                ),
              ),
            )
          : h('div.party-hero', icon('friends', { scale: 4 }), h('div.hint', t('party.about'))),
        button(t('party.create'), { variant: 'primary', icon: 'plus', cls: 'party-create', disabled: busy, onClick: create }),
        h('div.or', t('party.or')),
        field(t('party.joinCode'), h('div.row', h('div.grow', codeInput), button(t('party.join'), { icon: 'right', disabled: busy, onClick: () => join(codeInput.value) }))),
        busy ? h('div.party-busy', spinner('sm'), t('party.connecting')) : null,
        h('div.hint.party-relay', t('party.relayNote')),
      );
      if (code) setTimeout(() => codeInput.focus(), 50);
      return;
    }
    const rows = [
      h(
        'div.party-code-row',
        h('div', h('div.label', { style: { margin: 0 } }, t('party.code')), h('div.party-code', p.code)),
        h('div.grow'),
        button(t('party.copyCode'), { icon: 'copy', cls: 'btn-sm', onClick: () => copy(p.code, t('party.copied')) }),
        button(t('party.copyLink'), { icon: 'external', cls: 'btn-sm', onClick: () => copy(partyLink(p.code), t('party.linkCopied')) }),
      ),
      h('div.hint', { style: { marginTop: '-4px' } }, t('party.share')),
      h('div.label', t('party.members', { n: p.members.length })),
      h('div.pm-list', p.members.map((m) => memberRow(m, p))),
    ];
    if (p.waiting) rows.push(h('div.party-busy', spinner('sm'), t('party.waitingLeader')));
    rows.push(h('div.hint.party-follow-hint', getLang() === 'en'
      ? 'Players follow the leader into a server. World invitations appear in the overlay.'
      : 'Игроки переходят на сервер за создателем. Приглашение в мир появится в оверлее.'));
    if (p.leader && hasXbox()) {
      const cfg = store.get('config') || {};
      rows.push(toggleRow(t('party.friendsVisible'), t('party.friendsVisibleHint'), cfg.partyFriends !== false, (on) => {
        api('config:set', { partyFriends: on }).then((c) => store.set({ config: c })).catch(() => {});
      }));
    }
    rows.push(
      h('div.party-status', h(`span.dot${p.connected && !p.reconnecting ? '' : '.idle'}`, icon('lamp')), p.connected && !p.reconnecting ? t('party.online') : t('party.reconnecting')),
      h('div.row', { style: { justifyContent: 'flex-end', marginTop: '6px' } }, button(p.leader ? t('party.disband') : t('party.leave'), { variant: 'ghost', icon: 'x', onClick: () => api('party:leave') })),
    );
    swap(body, rows);
  }

  const off = store.on(['party', 'friendLobbies', 'friends'], render);
  render();
  const dlg = modal({ title: t('party.title'), body, width: 500, onClose: () => {
    off();
    openDialog = null;
  } });
  openDialog = dlg;
  return dlg;
}
