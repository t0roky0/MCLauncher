const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/emotes.js'), 'utf8').replaceAll('export ', '');
const { EMOTES, EMOTE_IDS, envelope } = vm.runInNewContext(code + '\n({EMOTES, EMOTE_IDS, envelope})');
const added = ['sixseven','salute','facepalm','bow','floss','shy','think'];
const vector = () => ({ x:0, y:0, z:0, set(x,y,z) { Object.assign(this,{x,y,z}); } });
const joint = () => ({ position:vector(), rotation:vector() });
const player = () => {
 const p={...joint(), cape:joint(), skin:Object.fromEntries(['head','body','leftArm','rightArm','leftLeg','rightLeg'].map(k=>[k,joint()]))};
 p.skin.body.position.y=-6;
 p.skin.leftArm.position.set(5,-2,0);p.skin.rightArm.position.set(-5,-2,0);
 p.skin.leftLeg.position.set(1.9,-12,0);p.skin.rightLeg.position.set(-1.9,-12,0);
 return p;
};
test('only the seven selected emotes are available, in the requested order',()=>assert.deepEqual(Array.from(EMOTE_IDS),added));
const numbers = o => Object.values(o).flatMap(v => typeof v==='number' ? [v] : v && typeof v==='object' ? numbers(v) : []);
for (const id of added) test(id + ': finite, continuous motion and complete blend to rest', () => {
 const def=EMOTES[id];assert.ok(def.still>0 && def.still<def.duration);
 let prev;
 for (let t=0;t<def.duration;t+=1/120) {
  const p=player(), bends=def.pose(p,t), values=numbers({p,bends});
  assert.ok(values.every(Number.isFinite), id+' at '+t);
  if(prev)assert.ok(values.every((v,i)=>Math.abs(v-prev[i])<.4),id+' jumps at '+t);
  prev=values;
 }
 assert.equal(envelope(0,def.duration),0);assert.equal(envelope(def.duration,def.duration),0);
 const lang=fs.readFileSync(path.join(__dirname,'../../src/renderer/js/i18n.js'),'utf8');
 assert.equal(lang.split("'pose."+id+"':").length-1,2);
});

// Forward kinematics independently checks where the deformed hand ends up.
const {Vector3,Euler}=require('three');
function hand(p,bends,side) {
 const arm=p.skin[side+'Arm'], b=bends[side], offset=(side==='left'?1:-1)*(p.skin.slim?.5:1);
 return new Vector3(0,-6*Math.cos(b.x),-6*Math.sin(b.x)).applyEuler(new Euler(0,0,b.z))
  .add(new Vector3(offset,-4,0)).applyEuler(new Euler(arm.rotation.x,arm.rotation.y,arm.rotation.z))
  .add(new Vector3(arm.position.x,arm.position.y,arm.position.z));
}
test('facepalm and thinking hands stay in front of the face on both skin models',()=>{
 for(const slim of [false,true])for(const id of ['facepalm','think']) {
  const p=player();p.skin.slim=slim;
  const b=EMOTES[id].pose(p,EMOTES[id].still), h=hand(p,b,'right');
  assert.ok(Math.abs(h.x)<(id==='think'?2:1.5),id+' hand near chin/forehead');
  assert.ok(h.z>5.5&&h.z<8,id+' hand outside face');
  assert.ok(id==='facepalm'?h.y>2.5&&h.y<4.5:h.y>-.7&&h.y<.2,id+' hand height');
 }
});
test('bow keeps the neck attached and leaves both feet planted',()=>{
 const p=player();EMOTES.bow.pose(p,EMOTES.bow.still);
 const s=p.skin, neck=new Vector3(0,6,0).applyEuler(new Euler(s.body.rotation.x,0,0)).add(new Vector3(s.body.position.x,s.body.position.y,s.body.position.z));
 assert.ok(neck.distanceTo(new Vector3(s.head.position.x,s.head.position.y,s.head.position.z))<1e-6);
 for(const leg of [s.leftLeg,s.rightLeg])assert.deepEqual([leg.position.y,leg.rotation.x,leg.rotation.z],[-12,0,0]);
});
test('reset clears head displacement between bow frames and before the next emote',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../../src/renderer/js/skin3d.js'),'utf8');
 const reset=vm.runInNewContext('('+source.match(/function resetPlayer\(p\) \{[\s\S]*?\n\}/)[0]+')');
 const p=player();
 p.resetJoints=()=>{const rest=player();for(const k of Object.keys(p.skin)){
  p.skin[k].rotation.set(0,0,0);
  if(k==='head')p.skin[k].position.y=0;
  else Object.assign(p.skin[k].position,rest.skin[k].position);
 }};
 for(let i=0;i<300;i++){
  reset(p);EMOTES.bow.pose(p,1.7);
  assert.ok(Math.abs(p.skin.head.position.z-12*Math.sin(.6))<1e-6);
 }
 reset(p);EMOTES.sixseven.pose(p,.75);
 assert.equal(p.skin.head.position.z,0);
});
