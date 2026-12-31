const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
function harness(request){
 const account={id:'test',type:'xbox',xuid:'1111',gamertag:'Alex'},module={exports:{}},events=[];
 const deps={electron:{Notification:{isSupported:()=>false}},'./net':{request,describe:e=>e.message},'./auth':{activeAccount:()=>account,xboxAuth:async()=>({header:'test'})},'./config':{get:()=>({language:'ru'}),getSecrets:()=>true},'./log':{warn(){},info(){}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../src/main/friends.js'),'utf8'),{module,exports:module.exports,require:id=>deps[id]||require(id),process:{env:{}},URL,setTimeout:(...a)=>{const t=setTimeout(...a);t.unref();return t;},clearTimeout});
 const api=module.exports;api.onChange(s=>events.push(s));return {api,account,events};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('friends and messenger identity appear before slow Xbox profile/requests',async()=>{
 let release;const slow=new Promise(r=>release=r);
 const h=harness(async url=>url.includes('/friends/')?{people:[{xuid:'2222',gamertag:'Steve',presenceState:'Online'}]}:slow);
 const done=h.api.refresh();await tick();await tick();
 assert.equal(h.api.getState().friends.length,1);assert.equal(h.api.getState().me.xuid,'1111');assert.equal(h.api.getState().status,'ok');
 release({people:[],profileUsers:[]});await done;assert.equal(h.api.getState().me.xuid,'1111','missing profile must not disconnect messenger');
});
test('signing in after needsLogin does not reuse a permanently completed request',async()=>{
 const h=harness(async()=>({people:[],profileUsers:[]}));h.account.needsLogin=true;
 await h.api.refresh();assert.equal(h.api.getState().status,'needsLogin');
 h.account.needsLogin=false;await h.api.refresh();assert.equal(h.api.getState().status,'ok');
});
