// A conversation with an Xbox friend, launcher to launcher (main/messenger.js):
// sealed between the two launchers; while the friend's launcher is closed a
// message waits on this PC. Lives in the friend card on the Friends page.
import { h, swap } from './dom.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { api, store } from './core.js';
import { button, toast, confirmDialog } from './ui.js';
import { stickerUrl } from './stickers.js';
import {chatComposer} from './chat-compose.js';
import {messageActions} from './chat-actions.js';
import {voiceMessage} from './voice-note.js';
import {replyQuote} from './chat-reply.js';
import {isBigEmoji} from '../../main/chat-content.js';

const clock = (ms) => new Date(ms).toLocaleTimeString(getLang() === 'en' ? 'en-GB' : 'ru-RU', { hour: '2-digit', minute: '2-digit' });

function dayLabel(ms) {
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t('dm.today');
  if (d.toDateString() === yesterday.toDateString()) return t('dm.yesterday');
  return d.toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

const STATE_ICON = { waiting: 'clock', sent: 'check', delivered: 'checks', read: 'checks' };

// f: the friend (friends store), picture(f, size): their gamer pic
export function dmChat(f, { picture, onBack }) {
  let friend = f;
  let conv = { xuid: f.xuid, launcher: false, pending: false, msgs: [] };
  const el = h('div.dm');
  const status = h('div.dm-status');
  const pic = h('div.dm-pic');
  const nameEl = h('div.dm-name');
  const banner = h('div.dm-banners');
  const log = h('div.dm-log');
  let disposed=false,revision=0;
  const cache=new Map();let lastId='';
  const composer=chatComposer({images:true,send:async msg=>{const sent=await api('messages:send',friend.xuid,msg);if(!disposed&&!conv.msgs.some(m=>m.id===sent.id&&m.self)){revision++;conv={...conv,msgs:[...conv.msgs,sent]};renderLog();}},edit:(m,text)=>api('messages:edit',friend.xuid,m.id,text),lastOwn:()=>conv.msgs.findLast(m=>m.self&&m.text&&!m.voiceNote&&!m.sticker)});
  const input=composer.input;
  const head = h(
    'div.dm-head',
    button(null, { icon: 'back', cls: 'btn-sm btn-icon', title: t('dm.profile'), onClick: () => onBack && onBack() }),
    pic,
    h('div.dm-who', nameEl, status),
    button(null, { icon: 'trash', cls: 'btn-sm btn-icon', title: t('dm.clear'), onClick: () => clearChat() }),
  );
  el.append(head,banner,log,composer.el);

  async function clearChat() {
    if (!conv.msgs.length) return;
    if (!(await confirmDialog(t('dm.clearTitle'), t('dm.clearText', { name: friend.gamertag })))) return;
    conv = await api('messages:clear', friend.xuid).catch(() => conv);
    renderLog();
  }

  async function trust() {
    conv = await api('messages:trust', friend.xuid).catch(() => conv);
    renderBanner();
    renderLog();
  }

  function renderHead() {
    swap(pic, picture(friend, 32));
    nameEl.textContent = friend.gamertag;
    const online = friend.minecraft || friend.state !== 'offline';
    swap(
      status,
      h('span', { class: online ? 'on' : '' }, friend.minecraft ? t('friends.minecraft') : t(`friends.state.${friend.state}`)),
      conv.launcher ? h('span.mcl', { 'data-tip': t('dm.hasLauncherTip') }, '· MC Launcher') : null,
    );
    input.placeholder = t('dm.placeholder', { name: friend.gamertag });
  }

  function renderBanner() {
    if (conv.pending) {
      swap(banner, h('div.dm-banner.warn', h('div.dm-banner-ic', icon('warning')), h('div.dm-banner-title', t('dm.newKeyTitle')), h('div.dm-banner-text', t('dm.newKey', { name: friend.gamertag })), h('div.dm-banner-act', button(t('dm.trust'), { variant: 'primary', cls: 'btn-sm', icon: 'check', onClick: () => trust() }))));
    } else if (!conv.launcher) {
      swap(banner, h('div.dm-banner', h('div.dm-banner-ic', icon('info')), h('div.dm-banner-title', t('dm.noLauncherTitle')), h('div.dm-banner-text', t('dm.noLauncher', { name: friend.gamertag }))));
    } else swap(banner);
  }

  function stateMark(m) {
    if (!m.self || !STATE_ICON[m.state]) return null;
    return h(`span.dm-state.${m.state}`, { 'data-tip': t(`dm.state.${m.state}`) }, icon(STATE_ICON[m.state], { scale: 1 }));
  }

  function renderLog() {
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    if (!conv.msgs.length) {
      for(const item of cache.values())item.note?.dispose();cache.clear();lastId='';
      swap(log, h('div.dm-empty', icon('chat', { scale: 3 }), h('div', t('dm.empty', { name: friend.gamertag }))));
      return;
    }
    const rows = [], visible=new Set();
    let day = '';
    let prev = null;
    for (const m of conv.msgs) {
      const d = new Date(m.at).toDateString();
      if (d !== day) {
        day = d;
        prev = null;
        const dayKey='day:'+day;visible.add(dayKey);
        if(!cache.has(dayKey))cache.set(dayKey,{row:h('div.dm-day',dayLabel(m.at))});
        rows.push(cache.get(dayKey).row);
      }
      if (m.sys) {
        const key='sys:'+m.id+':'+m.sys;visible.add(key);
        if(!cache.has(key))cache.set(key,{row:h(`div.dm-sys.${m.sys === 'newKey' ? 'warn' : 'good'}`, h('span.dm-sys-ic', icon(m.sys === 'newKey' ? 'warning' : 'check', { scale: 1 })), t(m.sys === 'newKey' ? 'dm.sysNewKey' : 'dm.sysTrusted', { name: friend.gamertag }))});
        rows.push(cache.get(key).row);
        prev = null;
        continue;
      }
      const grouped = prev && !!prev.self === !!m.self && m.at - prev.at < 120000;
      prev = m;
      const key=(m.self?'self:':'peer:')+m.id;visible.add(key);let item=cache.get(key);
      if(!item){
        const note=m.voiceNote?voiceMessage(m.voiceNote):null;
        const body=note?note.el:m.image?h('img.chat-image',{src:m.image,alt:'',onload:()=>{if(log.scrollHeight-log.scrollTop-log.clientHeight<260)log.scrollTop=log.scrollHeight;}}):m.sticker?h('img.dm-sticker',{src:stickerUrl(m.sticker,false,m.stickerImage),alt:'Стикер'}):h('div.dm-msg-text');
        const meta=h('div.dm-meta'),me=store.get('dm')?.me||store.get('friends')?.me?.xuid||'';
        const actions=messageActions(m,{me,react:(msg,emoji)=>api('messages:react',friend.xuid,msg.id,msg.self?me:friend.xuid,emoji),edit:composer.editMessage,reply:msg=>composer.replyTo(msg,{id:msg.id,author:msg.self?me:friend.xuid},msg.self?(getLang()==='en'?'You':'Вы'):friend.gamertag),remove:(msg,everyone)=>api('messages:delete',friend.xuid,msg.id,everyone)});
        const badge=h('span.dm-unv',{'data-tip':t('dm.unverified')},icon('warning',{scale:1}));
        const quote=replyQuote(log);
        item={row:h('div.dm-msg',{'data-message-id':m.id},h('div.dm-bubble',badge,quote.el,body,actions.el,meta)),body,meta,actions,badge,note,quote};cache.set(key,item);
      }
      item.row.className=`dm-msg${m.self?' self':''}${grouped?' grouped':''}${m.sticker?' stk':''}${m.unverified?' unv':''}`;
      item.badge.hidden=!m.unverified;
      if(!m.voiceNote&&!m.sticker){item.body.textContent=m.text;item.body.classList.toggle('big-emoji',isBigEmoji(m.text));}
      swap(item.meta,clock(m.at),m.edited?h('span',getLang()==='en'?'edited':'изм.'):null,stateMark(m));
      item.actions.update(m);rows.push(item.row);
      const mine=store.get('dm')?.me||store.get('friends')?.me?.xuid||'';
      const source=m.reply&&conv.msgs.find(x=>!x.sys&&x.id===m.reply.id&&(x.self?mine:friend.xuid)===m.reply.author);
      item.quote.update(m.reply,source,source?.self?(getLang()==='en'?'You':'Вы'):friend.gamertag);
    }
    const wanted=new Set(rows);
    for(const node of [...log.children])if(!wanted.has(node))node.remove();
    rows.forEach((node,i)=>{if(log.children[i]!==node)log.insertBefore(node,log.children[i]||null);});
    for(const [key,item]of cache)if(!visible.has(key)){item.note?.dispose();cache.delete(key);}
    const last = conv.msgs[conv.msgs.length - 1];
    if(atBottom||(last?.self&&last.id!==lastId))log.scrollTop=log.scrollHeight;
    lastId=last?.id||'';
  }

  function show(c) {
    if(disposed||c.xuid!==friend.xuid)return;revision++;
    const first = !conv.msgs.length && c.msgs.length;
    conv = c;
    renderHead();
    renderBanner();
    renderLog();
    if (first) log.scrollTop = log.scrollHeight;
  }

  const off = store.on('dmChats', (list) => {
    const c = (list || []).find((x) => x.xuid === friend.xuid);
    if (c) show(c);
  });
  renderHead();
  renderBanner();
  renderLog();
  const requested=revision;api('messages:get',friend.xuid).then(c=>{if(revision===requested)show(c);}).catch(e=>{if(!disposed)toast(e.message,{kind:'warn'});});
  api('messages:open', friend.xuid).catch(() => {});
  setTimeout(() => {
    if(disposed)return;
    log.scrollTop = log.scrollHeight;
    input.focus();
  }, 30);

  return {
    el,
    xuid: f.xuid,
    // fresh presence for the head; the conversation itself stays as it is
    update(next) {
      friend = next;
      renderHead();
    },
    dispose() {
      disposed=true;composer.dispose();for(const item of cache.values())item.note?.dispose();cache.clear();
      off();
      api('messages:close',friend.xuid).catch(()=>{});
    },
  };
}
