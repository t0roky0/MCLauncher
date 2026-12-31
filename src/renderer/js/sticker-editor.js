import { h, swap } from './dom.js';
import { api } from './core.js';
import { getLang } from './i18n.js';
import { button, modal, toast, confirmDialog } from './ui.js';
import { EMOJI, stickerUrl } from './stickers.js';

const ru = () => getLang() !== 'en';
const text = (a,b) => ru() ? a : b;

export function stickerPicker(send, {onlyMine=false}={}) {
  const grid=h('div.sticker-grid'), tabs=h('div.sticker-tabs');
  const el=h('div.pp-stickers.sticker-picker',{hidden:true},tabs,grid);
  let mine=onlyMine, managing=false, generation=0;
  const emojiBtn=button(text('Эмоджи','Emoji'),{cls:'btn-sm',onClick:()=>{mine=false;render();}});
  const mineBtn=button(text('Мои стикеры','My stickers'),{cls:'btn-sm',onClick:()=>{mine=true;render();}});
  const create=button(text('Создать','Create'),{icon:'plus',cls:'btn-sm',onClick:()=>stickerEditor(()=>{mine=true;render();})});
  const manage=button(null,{icon:'trash',cls:'btn-sm btn-icon',title:text('Удалить стикеры','Remove stickers'),onClick:()=>{managing=!managing;render();}});
  tabs.append(emojiBtn,mineBtn,create,manage);
  if(onlyMine)emojiBtn.hidden=true;
  async function render() {
    const g=++generation;
    emojiBtn.classList.toggle('active',!mine);mineBtn.classList.toggle('active',mine);manage.hidden=!mine;
    manage.classList.toggle('active',managing);
    if(!mine) {
      swap(grid,EMOJI.map(e=>h('button.pp-sticker',{type:'button',title:ru()?e.label:e.name,'aria-label':ru()?e.label:e.name,onclick:()=>send({sticker:e.id})},h('img',{src:stickerUrl(e.id),alt:'',loading:'lazy',decoding:'async'}))));return;
    }
    try {
      const list=await api('stickers:list');if(g!==generation)return;
      swap(grid,list.length?list.map(e=>h('button.pp-sticker'+(managing?'.sticker-delete':''),{type:'button',title:managing?text('Удалить','Delete'):text('Отправить стикер','Send sticker'),onclick:async()=>{
        if(managing){if(await confirmDialog(text('Удалить стикер?','Delete sticker?'),text('Он исчезнет из вашей коллекции. Отправленные сообщения останутся.','It will leave your collection. Sent messages will stay.'))){await api('stickers:remove',e.id);render();}}
        else send({sticker:e.id,stickerImage:e.image});
      }},h('img',{src:e.image,alt:''}))):h('div.sticker-empty',text('Добавь свою картинку — получится стикер.','Turn your own picture into a sticker.')));
    } catch(e) {toast(e.message,{kind:'warn'});}
  }
  render();
  return el;
}

export function stickerEditor(onSaved) {
  const SIZE=192;
  const canvas=h('canvas.sticker-canvas',{width:SIZE,height:SIZE,'aria-label':text('Область стикера','Sticker canvas')});
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const mask=document.createElement('canvas');mask.width=mask.height=SIZE;
  const mc=mask.getContext('2d');
  const empty=h('div.sticker-canvas-empty',text('Выбери картинку','Choose a picture'));
  const stage=h('div.sticker-stage',canvas,empty);
  const file=h('input',{type:'file',accept:'image/png,image/jpeg,image/webp',hidden:true});
  const hint=h('div.hint',text('Перетаскивай картинку. Ластиком можно убрать фон по краям.','Drag to position. Use the eraser to clear the edges.'));
  const zoom=h('input',{type:'range',min:0.4,max:3,step:0.01,value:1,'aria-label':text('Масштаб','Zoom')});
  const brush=h('input',{type:'range',min:2,max:40,step:1,value:14,'aria-label':text('Размер ластика','Eraser size')});
  let img=null,url='',x=0,y=0,scale=1,angle=0,erase=false,drag=null,undo=[],closed=false,busy=false,loadGeneration=0;
  const eraseBtn=button(text('Ластик','Eraser'),{cls:'btn-sm',onClick:()=>{erase=!erase;eraseBtn.classList.toggle('active',erase);canvas.classList.toggle('erasing',erase);}});
  const undoBtn=button(text('Отменить штрих','Undo stroke'),{cls:'btn-sm',onClick:()=>{const state=undo.pop();if(state)mc.putImageData(state,0,0);paint();controls();}});
  function controls(){undoBtn.disabled=!undo.length;save.disabled=!img||busy;}
  function paint(){
    ctx.clearRect(0,0,SIZE,SIZE);if(!img)return;
    const fit=Math.min(SIZE/img.naturalWidth,SIZE/img.naturalHeight)*0.9;
    ctx.save();ctx.translate(SIZE/2+x,SIZE/2+y);ctx.rotate(angle);ctx.scale(fit*scale,fit*scale);
    ctx.drawImage(img,-img.naturalWidth/2,-img.naturalHeight/2);ctx.restore();
    ctx.save();ctx.globalCompositeOperation='destination-out';ctx.drawImage(mask,0,0);ctx.restore();
  }
  function clearMask(){mc.clearRect(0,0,SIZE,SIZE);undo=[];controls();}
  function reset(){x=y=angle=0;scale=1;zoom.value=1;clearMask();paint();}
  const pick=button(text('Выбрать картинку','Choose picture'),{icon:'folder',cls:'btn-sm',onClick:()=>file.click()});
  file.addEventListener('change',async()=>{
    const selected=file.files[0];if(!selected)return;
    if(!['image/png','image/jpeg','image/webp'].includes(selected.type)||selected.size>8*1024*1024){toast(text('Выбери PNG, JPG или WebP до 8 МБ.','Choose a PNG, JPG or WebP under 8 MB.'),{kind:'warn'});return;}
    const gen=++loadGeneration,nextURL=URL.createObjectURL(selected),next=new Image();
    try {
      next.src=nextURL;await next.decode();
      if(closed||gen!==loadGeneration){URL.revokeObjectURL(nextURL);return;}
      if(next.naturalWidth*next.naturalHeight>16000000)throw new Error(text('Картинка слишком большая. Максимум 16 мегапикселей.','Image too large. Maximum 16 megapixels.'));
      if(url)URL.revokeObjectURL(url);url=nextURL;img=next;empty.hidden=true;reset();controls();
    }catch(e){URL.revokeObjectURL(nextURL);toast(e.message||text('Не удалось открыть картинку.','Cannot open image.'),{kind:'warn'});}
  });
  zoom.addEventListener('input',()=>{scale=Number(zoom.value);clearMask();paint();});
  const rotate=button(text('Повернуть','Rotate'),{cls:'btn-sm',onClick:()=>{angle+=Math.PI/2;clearMask();paint();}});
  const point=e=>{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*SIZE/r.width,y:(e.clientY-r.top)*SIZE/r.height};};
  function stroke(a,b){mc.lineCap='round';mc.lineJoin='round';mc.lineWidth=Number(brush.value);mc.strokeStyle='#000';mc.beginPath();mc.moveTo(a.x,a.y);mc.lineTo(b.x+.01,b.y+.01);mc.stroke();paint();}
  canvas.addEventListener('pointerdown',e=>{
    if(!img||e.button!==0)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);
    const p=point(e);drag={p,x,y,erase};
    if(erase){undo.push(mc.getImageData(0,0,SIZE,SIZE));if(undo.length>15)undo.shift();stroke(p,p);controls();}else clearMask();
  });
  canvas.addEventListener('pointermove',e=>{if(!drag)return;const p=point(e);if(drag.erase){stroke(drag.p,p);drag.p=p;}else{x=drag.x+p.x-drag.p.x;y=drag.y+p.y-drag.p.y;paint();}});
  const end=()=>{drag=null;};canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',end);canvas.addEventListener('lostpointercapture',end);
  const save=button(text('Сохранить стикер','Save sticker'),{variant:'primary',onClick:async()=>{
    if(!img||busy)return;busy=true;controls();
    try {
      const pixels=ctx.getImageData(0,0,SIZE,SIZE).data;
      if(!pixels.some((v,i)=>i%4===3&&v>0))throw new Error(text('Стикер пустой. Верни картинку в рамку.','Sticker is empty. Move the picture back into the frame.'));
      let data='';
      for(const size of [192,160,128,96,64]){
        const out=document.createElement('canvas');out.width=out.height=size;out.getContext('2d').drawImage(canvas,0,0,size,size);data=out.toDataURL('image/png');
        if(data.length<=43714)break;
      }
      await api('stickers:save',data);dialog.close();onSaved?.();
    }catch(e){toast(e.message,{kind:'warn'});}finally{busy=false;controls();}
  }});
  const body=h('div.sticker-editor',file,stage,hint,h('div.sticker-tools',pick,rotate,eraseBtn,undoBtn),h('label.sticker-slider',text('Масштаб','Zoom'),zoom),h('label.sticker-slider',text('Ластик','Eraser'),brush),h('div.sticker-editor-actions',button(text('Сбросить','Reset'),{onClick:reset}),save));
  const dialog=modal({title:text('Свой стикер','Create a sticker'),body,width:480,cls:'sticker-dialog',onClose:()=>{closed=true;loadGeneration++;if(url)URL.revokeObjectURL(url);}});
  controls();
  return dialog;
}
