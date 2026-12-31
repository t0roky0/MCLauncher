import {h} from './dom.js';
import {button,toast} from './ui.js';
import {getLang} from './i18n.js';
import {emojiPicker} from './emoji-picker.js';
import {voiceRecorder} from './voice-note.js';
import {countText} from './chat-actions.js';
import {replySnippet} from './chat-reply.js';
import {gifPicker} from './gif-picker.js';
import {limitText,textLength,cleanImage} from '../../main/chat-content.js';
const tr=(a,b)=>getLang()==='en'?b:a;
// a photo too big to send is made smaller; a GIF can't be without losing its motion
async function readImage(file){
 const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(file);});
 if(cleanImage(data))return data;
 if(file.type==='image/gif')throw new Error(tr('GIF слишком большой. Максимум 500 КБ.','GIF too large. 500 KB at most.'));
 const bmp=await createImageBitmap(file);
 try{
  for(const side of [1280,960,720,480]){
   const k=Math.min(1,side/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');
   c.width=Math.max(1,Math.round(bmp.width*k));c.height=Math.max(1,Math.round(bmp.height*k));
   c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
   const out=c.toDataURL('image/webp',0.82);if(cleanImage(out))return out;
  }
 }finally{bmp.close();}
 throw new Error(tr('Картинка слишком большая.','Picture too large.'));
}
export function chatComposer({send,edit,lastOwn,images=false,scope='dm'}){
 const input=h('textarea.chat-input',{rows:1,wrap:'soft',spellcheck:false,placeholder:tr('Сообщение…','Message…'),'aria-label':tr('Сообщение','Message')});
 const counter=h('span.chat-counter',{'aria-live':'off'},'0 / 500');
 let target=null,busy=false,disposed=false,draft='',composing=false;
 const editLabel=h('span'),editBar=h('div.chat-edit-bar',{hidden:true},editLabel,button(null,{icon:'x',cls:'btn-icon btn-sm',title:tr('Отменить редактирование','Cancel edit'),onClick:()=>cancelEdit()}));
 const replyName=h('strong'),replyText=h('span');
 const replyBar=h('div.chat-reply-bar',{hidden:true},h('div.chat-reply-info',replyName,replyText),button(null,{icon:'x',cls:'btn-icon btn-sm',title:tr('Отменить ответ','Cancel reply'),onClick:()=>{cancelReply();input.focus();}}));
 let replying=null;
 function cancelReply(){replying=null;replyBar.hidden=true;}
 function replyTo(m,ref,name){cancelEdit();replying=ref;replyName.textContent=name;replyText.textContent=replySnippet(m);replyBar.hidden=false;input.focus();}
 const emoji=emojiPicker(input);
 const file=h('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/gif',hidden:true});
 file.addEventListener('change',async()=>{
  const picked=file.files[0];file.value='';if(!picked)return;
  try{await submit({image:await readImage(picked)});}catch(e){toast(e.message,{kind:'warn'});}
 });
 const emojisBtn=button(null,{icon:'smile',cls:'btn-icon pp-stk-btn',title:tr('Эмоджи','Emoji'),onClick:()=>{gifs.hide();fit();emoji.hidden=!emoji.hidden;}});
 const photoBtn=button(null,{icon:'image',cls:'btn-icon',title:tr('Фото или GIF','Photo or GIF'),onClick:()=>file.click()});
 photoBtn.hidden=!images;
 const gifs=gifPicker({scope,send:message=>submit(message),upload:()=>file.click(),onClose:focus=>{gifBtn.setAttribute('aria-expanded','false');if(focus)gifBtn.focus();}});
 const gifBtn=button('GIF',{cls:'btn-icon chat-gif-button',title:tr('Библиотека GIF','GIF library'),onClick:()=>{emoji.hidden=true;fit();gifs.toggle();gifBtn.setAttribute('aria-expanded',String(!gifs.el.hidden));}});
 gifBtn.hidden=!images;gifBtn.setAttribute('aria-expanded','false');gifBtn.setAttribute('aria-label',tr('Библиотека GIF','GIF library'));
 const record=voiceRecorder(msg=>submit(msg));
 const sendBtn=button(null,{icon:'send',cls:'btn-icon chat-send',title:tr('Отправить','Send'),onClick:()=>submitText()});
 const el=h('div.chat-compose',editBar,replyBar,emoji,gifs.el,file,record.info,h('div.chat-compose-row',emojisBtn,photoBtn,gifBtn,h('div.chat-input-wrap',input,counter),record.mic,sendBtn));
 // the pop-ups must stay inside the chat window: tell the CSS how much room there is above
 function fit(){const host=el.closest('.party-panel, .dm');if(host)el.style.setProperty('--pop-room',`${Math.max(160,el.getBoundingClientRect().top-host.getBoundingClientRect().top-14)}px`);}
 const watcher=new ResizeObserver(fit);watcher.observe(el);addEventListener('resize',fit);
 function grow(){
  if(!composing)input.value=limitText(input.value);
  counter.textContent=`${textLength(input.value)} / 500`;counter.classList.toggle('full',textLength(input.value)>=500);
  input.style.height='auto';input.style.height=`${Math.min(input.scrollHeight,112)}px`;input.style.overflowY=input.scrollHeight>112?'auto':'hidden';
  sendBtn.disabled=busy||!input.value.trim();record.mic.disabled=busy||!!target;photoBtn.disabled=busy||!!target;gifBtn.disabled=busy||!!target;
 }
 async function submit(message){
  if(busy||disposed||target)throw new Error(tr('Отправка сейчас недоступна.','Sending is currently unavailable.'));busy=true;grow();
  const ref=replying;
  try{await send(ref?{...message,reply:ref}:message);if(replying===ref)cancelReply();emoji.hidden=true;gifs.hide();}finally{busy=false;if(!disposed)grow();}
 }
 async function submitText(){
  const text=limitText(input.value).trim();if(!text||busy)return;const original=input.value,ref=replying;busy=true;grow();
  try{
   if(target)await edit(target,text);else{await send(ref?{text,reply:ref}:{text});countText(text);if(replying===ref)cancelReply();}
   if(target){target=null;editBar.hidden=true;input.value=draft;draft='';}else if(input.value===original)input.value='';
   emoji.hidden=true;
  }catch(e){toast(e.message,{kind:'warn'});}finally{busy=false;if(!disposed)grow();}
 }
 function cancelEdit(){if(!target)return;target=null;editBar.hidden=true;input.value=draft;draft='';grow();input.focus();}
 function editMessage(m){if(!m?.self||!m.text||m.sticker||m.voiceNote)return;cancelReply();if(!target)draft=input.value;target=m;input.value=m.text;editBar.hidden=false;editLabel.textContent=tr('Редактирование сообщения','Editing message');grow();input.focus();input.setSelectionRange(input.value.length,input.value.length);}
 input.addEventListener('input',grow);input.addEventListener('compositionstart',()=>{composing=true;});input.addEventListener('compositionend',()=>{composing=false;grow();});
 input.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submitText();}
  else if(e.key==='Escape'){cancelEdit();cancelReply();emoji.hidden=true;gifs.hide();}
  else if(e.key==='ArrowUp'&&!input.value&&!target){const m=lastOwn?.();if(m){e.preventDefault();editMessage(m);}}
 });
 requestAnimationFrame(grow);
 return {el,input,editMessage,replyTo,dispose(){disposed=true;watcher.disconnect();removeEventListener('resize',fit);record.dispose();gifs.dispose();}};
}
