import {h,swap} from './dom.js';
import {toast} from './ui.js';
import {REACTIONS,reaction} from '../../main/chat-content.js';
import {getLang} from './i18n.js';
const tr=(a,b)=>getLang()==='en'?b:a;
const KEY='chat-reaction-uses',QUICK=6;
let closeMenu=null;
const uses=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{};}catch{return {};}};
const frequent=()=>{const u=uses();return [...new Set([...Object.keys(u),...REACTIONS])].filter(e=>reaction(e)).sort((a,b)=>(u[b]||0)-(u[a]||0));};
function count(emoji){try{const u=uses();u[emoji]=(u[emoji]||0)+1;localStorage.setItem(KEY,JSON.stringify(u));}catch{}}
// emoji typed into messages count towards the favourites too
export function countText(text){for(const x of new Intl.Segmenter().segment(text))if(reaction(x.segment))count(x.segment);}
export function messageActions(m,{me,react,edit,remove,reply}){
 const chips=h('div.chat-reactions'),root=h('div.chat-message-actions',chips);
 const toggle=async emoji=>{const off=m.reactions?.[me]===emoji;try{await react(m,off?'':emoji);if(!off)count(emoji);}catch(e){toast(e.message,{kind:'warn'});}};
 function open(e,row){
  e.preventDefault();closeMenu?.();
  const menu=h('div.chat-menu',{role:'menu'}),bar=h('div.chat-menu-reactions');
  const cell=emoji=>h('button.emoji-cell'+(m.reactions?.[me]===emoji?'.mine':''),{type:'button','aria-label':emoji,onclick:()=>{close();toggle(emoji);}},emoji);
  const item=(label,run,cls='')=>h('button.chat-menu-item'+cls,{type:'button',onclick:()=>{close();run();}},label);
  const list=frequent();
  bar.append(...list.slice(0,QUICK).map(cell));
  // two separate boxes: reactions, then actions
  const actions=h('div.chat-menu-list');
  menu.append(bar,actions);
  if(reply)actions.append(item(tr('Ответить','Reply'),()=>reply(m)));
  if(m.self&&m.text&&!m.sticker&&!m.voiceNote)actions.append(item(tr('Изменить','Edit'),()=>edit(m)));
  if(m.text)actions.append(item(tr('Копировать текст','Copy text'),()=>navigator.clipboard.writeText(m.text).catch(err=>toast(err.message,{kind:'warn'}))));
  if(remove&&m.self){
   const del=everyone=>Promise.resolve(remove(m,everyone)).catch(err=>toast(err.message,{kind:'warn'}));
   // not delivered yet (private chats only): the only thing to do is call it back
   const pending=!m.reached&&(m.state==='waiting'||m.state==='sent');
   if(pending)actions.append(item(tr('Отменить отправку','Cancel sending'),()=>del(true),'.danger'));
   else actions.append(item(tr('Удалить у всех','Delete for everyone'),()=>del(true),'.danger'),item(tr('Удалить у меня','Delete for me'),()=>del(false),'.danger'));
  }
  const rect=row.getBoundingClientRect(),x=e.clientX||rect.left+20,y=e.clientY||rect.top+20;
  function place(){menu.style.left=`${Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))}px`;menu.style.top=`${Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))}px`;}
  const outside=ev=>{if(!menu.contains(ev.target))close();};
  const key=ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();close();}};
  const scrolled=ev=>{if(!menu.contains(ev.target))close();};
  function close(){menu.remove();delete row.dataset.ctx;document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true);document.removeEventListener('wheel',scrolled,true);removeEventListener('blur',close);removeEventListener('resize',close);closeMenu=null;}
  menu.addEventListener('pointerdown',ev=>ev.stopPropagation());
  menu.addEventListener('contextmenu',ev=>ev.preventDefault());
  document.body.append(menu);row.dataset.ctx='1';place();
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true);document.addEventListener('wheel',scrolled,true);addEventListener('blur',close);addEventListener('resize',close);
  closeMenu=close;if(!actions.childElementCount)actions.remove();
  menu.querySelector('button')?.focus({preventScroll:true});
 }
 // the message row exists right after this call returns
 queueMicrotask(()=>{const row=root.closest('[data-message-id]');if(row){row.tabIndex=0;row.addEventListener('contextmenu',e=>open(e,row));}});
 function update(next){m=next;const counts=new Map();for(const emoji of Object.values(m.reactions||{}))if(reaction(emoji))counts.set(emoji,(counts.get(emoji)||0)+1);swap(chips,[...counts].map(([emoji,n])=>h('button.chat-reaction'+(m.reactions?.[me]===emoji?'.mine':''),{type:'button',onclick:()=>toggle(emoji)},h('span.emoji',emoji),String(n))));}
 update(m);return {el:root,update};
}
