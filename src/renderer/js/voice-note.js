import {h} from './dom.js';
import {button,toast} from './ui.js';
import {getLang} from './i18n.js';
import {store} from './core.js';
import {icon} from './icons.js';
import {holdMic} from './voice.js';
const tr=(a,b)=>getLang()==='en'?b:a;
export function voiceRecorder(send) {
  let held=false,pending=false,rec=null,stream=null,timer=null,started=0,disposed=false,cancelled=false,bytes=0;
  const state=h('span.voice-record-state'),cancel=button(tr('Отмена','Cancel'),{cls:'btn-sm',onClick:()=>finish(true)});
  const info=h('div.voice-record-info',{hidden:true},state,cancel);
  const mic=button(null,{icon:'mic',cls:'btn-icon chat-record',title:tr('Зажми и говори · отпусти, чтобы отправить · Esc — отмена','Hold to record · release to send · Esc cancels')});
  const owner={};
  const stopTracks=()=>{holdMic(owner,false);stream?.getTracks().forEach(t=>t.stop());stream=null;};
  function finish(abort=false){held=false;cancelled=cancelled||abort;clearInterval(timer);timer=null;if(rec?.state==='recording')rec.stop();else if(!pending){stopTracks();info.hidden=true;mic.classList.remove('recording');}}
  async function start(){
    if(disposed||held||pending||rec)return;
    held=true;pending=true;cancelled=false;holdMic(owner,true);state.textContent=tr('Подключение микрофона…','Opening microphone…');info.hidden=false;
    try {
      const device=store.get('config')?.voice?.input;
      const base={echoCancellation:true,noiseSuppression:true,channelCount:1};
      try{stream=await navigator.mediaDevices.getUserMedia({audio:device?{...base,deviceId:{exact:device}}:base,video:false});}
      catch(e){if(!device||e.name==='NotAllowedError')throw e;stream=await navigator.mediaDevices.getUserMedia({audio:base,video:false});}
      if(!held||disposed){stopTracks();info.hidden=true;return;}
      const type='audio/webm;codecs=opus';if(!MediaRecorder.isTypeSupported(type))throw new Error(tr('Запись Opus недоступна.','Opus recording unavailable.'));
      const chunks=[];bytes=0;rec=new MediaRecorder(stream,{mimeType:type,audioBitsPerSecond:12000});started=performance.now();mic.classList.add('recording');
      rec.addEventListener('dataavailable',e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>60000)finish();}});
      rec.addEventListener('error',()=>{finish(true);toast(tr('Не удалось записать звук.','Recording failed.'),{kind:'warn'});});
      rec.addEventListener('stop',async()=>{
        const durationMs=Math.min(30000,Math.round(performance.now()-started));rec=null;stopTracks();info.hidden=true;mic.classList.remove('recording');clearInterval(timer);
        if(cancelled||disposed||durationMs<300||!bytes)return;
        try{
          const blob=new Blob(chunks,{type:'audio/webm'});if(blob.size>65536)throw new Error(tr('Запись слишком большая. Запиши короче.','Recording too large. Try a shorter one.'));
          const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
          if(!disposed)await send({voiceNote:{data,durationMs}});
        }catch(e){toast(e.message||tr('Не удалось отправить запись.','Unable to send recording.'),{kind:'warn'});}
      });
      rec.start(200);
      const tick=()=>{const ms=performance.now()-started;state.textContent=tr('Запись ','Recording ')+Math.floor(ms/1000)+' / 30 c · '+tr('отпусти, чтобы отправить','release to send');if(ms>=30000)finish();};
      timer=setInterval(tick,100);tick();
    }catch(e){stopTracks();held=false;info.hidden=true;if(!disposed)toast(e.name==='NotAllowedError'?tr('Разреши доступ к микрофону для голосовых сообщений.','Allow microphone access to record voice messages.'):e.message,{kind:'warn'});}
    finally{pending=false;}
  }
  mic.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();mic.setPointerCapture(e.pointerId);start();});
  mic.addEventListener('pointerup',()=>finish());mic.addEventListener('pointercancel',()=>finish(true));
  mic.addEventListener('keydown',e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat){e.preventDefault();start();}});
  mic.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();finish();}});
  const key=e=>{if(e.key==='Escape'&&(held||rec)){e.preventDefault();finish(true);}};
  const blur=()=>finish(true);window.addEventListener('blur',blur);document.addEventListener('keydown',key);
  return {mic,info,dispose(){disposed=true;finish(true);stopTracks();window.removeEventListener('blur',blur);document.removeEventListener('keydown',key);}};
}

export function voiceMessage(note){
  const audio=h('audio',{preload:'none',hidden:true});
  let url='';
  // Decode only on demand; opening a history must not decode every recording.
  const start=()=>{if(url)return;const raw=atob(note.data.slice(note.data.indexOf(',')+1)),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));url=URL.createObjectURL(new Blob([bytes],{type:'audio/webm'}));audio.src=url;};
  const stamp=seconds=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
  const progress=h('progress.voice-progress',{max:note.durationMs,value:0,'aria-label':tr('Воспроизведение голосового','Voice playback')});
  const time=h('span.voice-time',stamp(Math.ceil(note.durationMs/1000)));
  const play=button(null,{icon:'play',cls:'btn-sm btn-icon chat-voice-play',title:tr('Воспроизвести','Play'),onClick:()=>{start();if(!audio.paused)audio.pause();else audio.play().catch(()=>toast(tr('Не удалось воспроизвести голосовое.','Unable to play voice note.'),{kind:'warn'}));}});
  const paint=()=>{play.replaceChildren(icon(audio.paused?'play':'pause'));play.title=audio.paused?tr('Воспроизвести','Play'):tr('Пауза','Pause');play.setAttribute('aria-label',play.title);progress.value=audio.currentTime*1000;time.textContent=audio.currentTime>0?`${stamp(audio.currentTime)} / ${stamp(Math.ceil(note.durationMs/1000))}`:stamp(Math.ceil(note.durationMs/1000));};
  for(const event of ['play','pause','timeupdate'])audio.addEventListener(event,paint);
  audio.addEventListener('ended',()=>{audio.currentTime=0;paint();});
  const el=h('div.chat-voice',play,progress,time,audio);
  return {el,dispose(){audio.pause();audio.removeAttribute('src');if(url)URL.revokeObjectURL(url);}};
}
