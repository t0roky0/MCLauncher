'use strict';
// Static RGBA PNGs only; bounded dimensions and decompression before decoding.
const zlib = require('zlib');
const crypto = require('crypto');
const MAX_BYTES = 32768;
function imageData(value) {
  if (typeof value !== 'string' || value.length > 22 + Math.ceil(MAX_BYTES / 3) * 4 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return '';
  try {
    const b = Buffer.from(value.slice(22), 'base64');
    if (b.length > MAX_BYTES || b.length < 57 || b.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') return '';
    let w=0,h=0,bpp=4,ended=false; const chunks=[];
    for(let p=8;p<b.length;) {
      if(p+12>b.length) return '';
      const n=b.readUInt32BE(p), type=b.toString('ascii',p+4,p+8);
      if(n>b.length-p-12) return '';
      const body=b.subarray(p+8,p+8+n);
      if(p===8) {
        if(type!=='IHDR'||n!==13) return '';
        w=body.readUInt32BE(0);h=body.readUInt32BE(4);
        if(!w||!h||w>256||h>256||body[8]!==8||![2,6].includes(body[9])||body[10]||body[11]||body[12]) return '';
        bpp=body[9]===2?3:4;
      } else if(type==='IHDR'||type==='acTL') return '';
      if(type==='IDAT') chunks.push(body);
      if(type==='IEND') { if(n||p+12!==b.length) return ''; ended=true; }
      p+=n+12;
    }
    if(!ended||!chunks.length) return '';
    const size=(w*bpp+1)*h, raw=zlib.inflateSync(Buffer.concat(chunks),{maxOutputLength:size});
    if(raw.length!==size) return '';
    for(let y=0;y<h;y++) if(raw[y*(w*bpp+1)]>4) return '';
    return 'data:image/png;base64,'+b.toString('base64');
  } catch { return ''; }
}
function customId(image) { return 'custom_'+crypto.createHash('sha256').update(image).digest('hex').slice(0,16); }
function cleanSticker(id,image) {
  if(typeof id!=='string'||!/^[a-z0-9_]{1,24}$/.test(id)) return {};
  if(!id.startsWith('custom_')) return {sticker:id};
  const data=imageData(image);
  return data&&customId(data)===id ? {sticker:id,stickerImage:data} : {};
}
module.exports={MAX_BYTES,imageData,customId,cleanSticker};
