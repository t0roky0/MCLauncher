'use strict';
const TEXT_MAX=500, VOICE_MS=30000, VOICE_BYTES=65536;
const REACTIONS=['👍','❤️','😂','🔥','😮','😢','👏','🎉','🤔','👎','💀','🥰'];
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
function textLength(value){return [...segmenter.segment(String(value||''))].length;}
function limitText(value){return [...segmenter.segment(String(value||'').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,''))].slice(0,TEXT_MAX).map(x=>x.segment).join('');}
function voiceNote(value){
 if(!value||typeof value!=='object'||!Number.isFinite(value.durationMs)||value.durationMs<250||value.durationMs>VOICE_MS+1000)return null;
 const data=value.data,prefix='data:audio/webm;base64,';
 if(typeof data!=='string'||!data.startsWith(prefix)||data.length>prefix.length+Math.ceil(VOICE_BYTES/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(data.slice(prefix.length)))return null;
 const b=Buffer.from(data.slice(prefix.length),'base64');
 if(b.length<32||b.length>VOICE_BYTES||b.readUInt32BE(0)!==0x1a45dfa3||!b.includes(Buffer.from('OpusHead'))||!b.includes(Buffer.from('A_OPUS'))||b.includes(Buffer.from('V_VP'))||b.includes(Buffer.from('V_AV1')))return null;
 return {data:prefix+b.toString('base64'),durationMs:Math.round(value.durationMs)};
}
const IMAGE_MAX=700000; // data URL, about 500 KB of file
function cleanImage(v){return typeof v==='string'&&v.length<=IMAGE_MAX&&/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)?v:'';}
// only emoji, a few of them: shown large
function isBigEmoji(text){const s=String(text||'').trim();return textLength(s)<=12&&/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s)&&!s.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\s]/gu,'');}
function reaction(value){return value===''||REACTIONS.includes(value)||(typeof value==='string'&&value.length<=16&&textLength(value)===1&&isBigEmoji(value))?value:null;}
// which message is being answered: a reference only, never a copy of its text (a copy could be forged)
function replyRef(v){return v&&typeof v.id==='string'&&typeof v.author==='string'&&/^[A-Za-z0-9_-]{6,24}$/.test(v.id)&&/^[A-Za-z0-9_-]{1,64}$/.test(v.author)?{id:v.id,author:v.author}:null;}
module.exports={replyRef,IMAGE_MAX,cleanImage,isBigEmoji,TEXT_MAX,VOICE_MS,VOICE_BYTES,REACTIONS,textLength,limitText,voiceNote,reaction};
