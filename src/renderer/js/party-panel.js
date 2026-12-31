// Lobby conversation. Voice notes are independent of the in-game proximity call.
import {h,swap} from './dom.js';
import {t,getLang} from './i18n.js';
import {icon} from './icons.js';
import {api,store} from './core.js';
import {button} from './ui.js';
import {skinFace,STEVE} from './skin3d.js';
import {stickerUrl} from './stickers.js';
import {kickMember,xboxFriendButton} from './party-ui.js';
import {chatComposer} from './chat-compose.js';
import {messageActions} from './chat-actions.js';
import {voiceMessage} from './voice-note.js';
import {replyQuote} from './chat-reply.js';
import {isBigEmoji} from '../../main/chat-content.js';
export {openVoiceSettings} from './voice-settings.js';
const faces=new Map();
function faceImg(m){const img=h('img.pp-face',{alt:'',width:24,height:24});const key=m.skin||STEVE;if(faces.has(key))img.src=faces.get(key);else skinFace(key,32).then(url=>{if(faces.size>80)faces.clear();faces.set(key,url);img.src=url;}).catch(()=>{});return img;}
const clock=at=>new Date(at).toLocaleTimeString(getLang()==='en'?'en-GB':'ru-RU',{hour:'2-digit',minute:'2-digit'});
export function partyPanel({onClose}){
 const el=h('div.party-panel'),head=h('div.pp-head'),members=h('div.pp-members'),log=h('div.pp-log');
 const cache=new Map();let lastId='',disposed=false;
 const list=()=>store.get('partyChat')||[];
 const composer=chatComposer({images:true,scope:'lobby',send:msg=>api('party:say',msg),edit:(m,text)=>api('party:edit',m.id,text),lastOwn:()=>list().findLast(m=>m.self&&m.text&&!m.voiceNote&&!m.sticker)});
 const jump=button('',{cls:'btn-sm chat-jump',onClick:()=>{log.scrollTop=log.scrollHeight;read();}});
 el.append(head,members,h('div.pp-chat',log,jump,composer.el));
 function read(){const bottom=log.scrollHeight-log.scrollTop-log.clientHeight<45;store.set({partyAtBottom:bottom});if(bottom&&document.hasFocus())store.set({partyUnread:0});}
 function unread(){const n=store.get('partyUnread')||0;jump.hidden=!n;jump.textContent=getLang()==='en'?`${n} unread ↓`:`Непрочитанных: ${n} ↓`;}
 function renderHead(){const p=store.get('party')||{};swap(head,icon('friends'),h('div.pp-title',t('party.short'),h('span.pp-code',p.code||'')),h('span.pp-count',`${p.members?.length||0}/5`),button(null,{icon:'x',cls:'btn-icon pp-close',title:t('chat.close'),onClick:onClose}));swap(members,(p.members||[]).map(m=>h('div.pp-member',faceImg(m),h('div.pp-name',m.name,m.leader?h('span.pp-lead',icon('star')):null),xboxFriendButton(m),p.leader&&!m.self?button(null,{icon:'userMinus',cls:'btn-icon btn-sm',title:t('party.kick'),onClick:()=>kickMember(m)}):null)));}
 function renderLog(){
  const rows=list(),p=store.get('party')||{},me=p.members?.find(m=>m.self)?.id||'',bottom=log.scrollHeight-log.scrollTop-log.clientHeight<45;
  const visible=new Set();
  if(!rows.length){for(const c of cache.values())c.note?.dispose();cache.clear();lastId='';swap(log,h('div.pp-empty',icon('chat',{scale:3}),t('chat.empty')));return;}
  for(const m of rows){const key=m.from+':'+m.id;visible.add(key);let item=cache.get(key);
   if(!item){
    const who=p.members?.find(x=>x.id===m.from)||m,body=h('div.pp-msg-text'),meta=h('span.pp-time');
    const note=m.voiceNote?voiceMessage(m.voiceNote):null;
    const actions=messageActions(m,{me,react:(msg,emoji)=>api('party:react',msg.from,msg.id,emoji),edit:composer.editMessage,reply:msg=>composer.replyTo(msg,{id:msg.id,author:msg.from},msg.name),remove:(msg,everyone)=>api('party:delete',msg.from,msg.id,everyone)});
    const content=note?note.el:m.image?h('img.chat-image',{src:m.image,alt:'',onload:()=>{if(log.scrollHeight-log.scrollTop-log.clientHeight<260)log.scrollTop=log.scrollHeight;}}):m.sticker?h('img.pp-sticker-msg',{src:stickerUrl(m.sticker,false,m.stickerImage),alt:t('chat.stickers')}):body;
    const quote=replyQuote(log);
    const row=h('div.pp-msg'+(m.self?'.self':''),{'data-message-id':m.id},faceImg(who),h('div.pp-bubble',h('div.pp-who',h('span.pp-who-name',m.name),meta),quote.el,content,actions.el));
    item={row,body,meta,actions,note,quote};cache.set(key,item);
   }
   item.body.textContent=m.text||'';item.body.classList.toggle('big-emoji',isBigEmoji(m.text));item.meta.textContent=clock(m.at)+(m.edited?(getLang()==='en'?' · edited':' · изм.'):'');item.actions.update(m);
   const source=m.reply&&rows.find(x=>x.id===m.reply.id&&x.from===m.reply.author);item.quote.update(m.reply,source,source?.name);
  }
  const wanted=rows.map(m=>cache.get(m.from+':'+m.id).row);
  for(const node of [...log.children])if(!wanted.includes(node))node.remove();
  wanted.forEach((node,i)=>{if(log.children[i]!==node)log.insertBefore(node,log.children[i]||null);});
  for(const [key,item] of cache)if(!visible.has(key)){item.note?.dispose();cache.delete(key);}
  const tail=rows.at(-1),fresh=tail?.id!==lastId;lastId=tail?.id||'';
  if(bottom||(fresh&&tail.self))log.scrollTop=log.scrollHeight;
  read();unread();
 }
 log.addEventListener('scroll',read);window.addEventListener('focus',read);
 const offs=[store.on('party',renderHead),store.on('friends',renderHead),store.on('partyChat',renderLog),store.on('partyUnread',unread)];
 renderHead();renderLog();unread();
 const timer=setTimeout(()=>{if(!disposed){log.scrollTop=log.scrollHeight;read();composer.input.focus();}},30);
 return {el,dispose(){disposed=true;clearTimeout(timer);offs.forEach(off=>off());composer.dispose();for(const c of cache.values())c.note?.dispose();window.removeEventListener('focus',read);store.set({partyAtBottom:false});}};
}
