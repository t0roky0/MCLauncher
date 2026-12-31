'use strict';
const fs=require('fs'),path=require('path');
const {appDir}=require('./paths');
const {imageData,customId}=require('./sticker-data');
const file=path.join(appDir,'stickers.json');
const LIMIT=80;
let items=null;
function list() {
  if(!items) {
    items=[];
    try {
      if(fs.statSync(file).size>5*1024*1024) return [];
      const rows=JSON.parse(fs.readFileSync(file,'utf8'));
      if(Array.isArray(rows)) for(const row of rows.slice(0,LIMIT)) {
        const image=imageData(row.image);
        if(image) items.push({id:customId(image),image});
      }
    } catch { /* first launch */ }
  }
  return items.map(row=>({...row}));
}
function flush(next) {
  fs.mkdirSync(appDir,{recursive:true});
  fs.writeFileSync(file+'.tmp',JSON.stringify(next));
  fs.renameSync(file+'.tmp',file);items=next;
}
function save(value) {
  const image=imageData(value);
  if(!image) throw new Error('Не удалось сохранить стикер. Попробуйте уменьшить картинку.');
  const id=customId(image),old=list().filter(row=>row.id!==id);
  if(old.length>=LIMIT) throw new Error('В коллекции уже 80 стикеров. Удалите ненужный.');
  const item={id,image};flush([item,...old]);return item;
}
function remove(id) {const next=list().filter(row=>row.id!==id);flush(next);return next;}
module.exports={list,save,remove};
