// Replies: the quote inside a message, and the jump to the original.
import {h} from './dom.js';
import {getLang} from './i18n.js';
const tr=(a,b)=>getLang()==='en'?b:a;
export function replySnippet(m){
 if(m.voiceNote)return tr('🎤 Голосовое сообщение','🎤 Voice message');
 if(m.image)return m.image.startsWith('data:image/gif')?'GIF':tr('Фото','Photo');
 if(m.sticker)return tr('Стикер','Sticker');
 return m.text||'';
}
export function replyQuote(log){
 const name=h('span.chat-quote-name'),text=h('span.chat-quote-text');
 let id='';
 const el=h('button.chat-quote',{type:'button',hidden:true,onclick:()=>{
  const row=id&&log.querySelector(`[data-message-id="${id}"]`);if(!row)return;
  const a=row.getBoundingClientRect(),b=log.getBoundingClientRect();
  log.scrollBy({top:a.top-b.top-(log.clientHeight-a.height)/2,behavior:'smooth'});
  delete row.dataset.flash;void row.offsetWidth;row.dataset.flash='1';setTimeout(()=>delete row.dataset.flash,1200);
 }},name,text);
 // original: the message from this side's history, if it is still there
 function update(ref,original,author){
  el.hidden=!ref;if(!ref)return;
  id=original?original.id:'';el.disabled=!original;
  name.textContent=original?author:'';name.hidden=!original;
  text.textContent=original?replySnippet(original):tr('Сообщение удалено или недоступно','Message deleted or unavailable');
 }
 return {el,update};
}
