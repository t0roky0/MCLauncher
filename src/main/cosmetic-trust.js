'use strict';
// Cosmetics are earned locally. Remote appearance is declarative and limited
// to the shipped catalogue; it never grants ownership or changes our balance.
const fs=require('fs');
const {asset}=require('./paths');
let catalogue;
function trusted(list) {
  if(!Array.isArray(list))return [];
  if(!catalogue)catalogue=new Map(JSON.parse(fs.readFileSync(asset('cosmetics','index.json'),'utf8')).map(item=>[item.id,item.slot]));
  const slots=new Set(),result=[];
  for(const id of list.slice(0,32)){
    if(typeof id!=='string'||!catalogue.has(id))continue;
    const slot=catalogue.get(id);if(slots.has(slot))continue;
    slots.add(slot);result.push(id);if(result.length===4)break;
  }
  return result;
}
module.exports={trusted,onChange:()=>()=>{},_test:{reset:()=>{catalogue=null;}}};
