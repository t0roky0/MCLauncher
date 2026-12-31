const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const {Vector3}=require('three');
// Exercise the real skin model and the real deformed triangles, not a
// wrist-only approximation. Bundle the renderer modules for this Node test.
const code=require('esbuild').buildSync({stdin:{contents:`
 export {PlayerObject} from 'skinview3d/libs/model.js';
 export {BendRig} from './src/renderer/js/bend-rig.js';
 export {EMOTES,envelope} from './src/renderer/js/emotes.js';
 `,resolveDir:path.resolve(__dirname,'../..')},bundle:true,write:false,platform:'node',format:'cjs',external:['three']}).outputFiles[0].text;
const mod=new Module(__filename);mod.filename=__filename;mod.paths=module.paths;mod._compile(code,__filename);
const {PlayerObject,BendRig,EMOTES,envelope}=mod.exports;

for(const id of ['think','bow'])for(const slim of [false,true])test(`${id}: actual ${slim?'slim':'classic'} arm surfaces stay outside torso`,()=>{
 const p=new PlayerObject();p.skin.modelType=slim?'slim':'default';
 const rig=new BendRig(p.skin),point=new Vector3();
 const def=EMOTES[id];let worst=0,where='';
 for(let frame=0;frame<=Math.ceil(def.duration*30);frame++){
  const t=Math.min(def.duration,frame/30),w=envelope(t,def.duration);
  p.resetJoints();p.skin.head.position.set(0,0,0);p.position.set(0,0,0);p.rotation.set(0,0,0);
  const parts=[p,...p.skin.getBodyParts(),p.cape];
  const rest=parts.map(x=>({pos:x.position.clone(),rot:x.rotation.clone()}));
  const b=def.pose(p,t);
  parts.forEach((x,i)=>{x.position.lerpVectors(rest[i].pos,x.position,w);x.rotation.set(
   rest[i].rot.x+(x.rotation.x-rest[i].rot.x)*w,
   rest[i].rot.y+(x.rotation.y-rest[i].rot.y)*w,
   rest[i].rot.z+(x.rotation.z-rest[i].rot.z)*w);});
  rig.apply({x:b.left.x*w,z:b.left.z*w},{x:b.right.x*w,z:b.right.z*w});
  p.updateMatrixWorld(true);
  const inverse=p.skin.body.matrixWorld.clone().invert();
  for(const arm of [p.skin.leftArm,p.skin.rightArm])for(const mesh of [arm.innerLayer,arm.outerLayer]){
   const positions=mesh.geometry.attributes.position;
   const transform=inverse.clone().multiply(mesh.matrixWorld);
   for(let i=0;i<positions.count;i+=3){
    const a=new Vector3().fromBufferAttribute(positions,i),b=new Vector3().fromBufferAttribute(positions,i+1),c=new Vector3().fromBufferAttribute(positions,i+2);
    for(let u=0;u<=4;u++)for(let v=0;v<=4-u;v++){
     point.copy(a).multiplyScalar(1-(u+v)/4).addScaledVector(b,u/4).addScaledVector(c,v/4).applyMatrix4(transform);
     // Ignore the natural attachment seam at the shoulder, above the ribs.
     if(point.y>3.5)continue;
     const outer=mesh===arm.outerLayer;
     // Outer sleeves overlap the jacket by 0.5 pixels even in the rest pose.
     const depth=Math.min((outer?4.25:4)-Math.abs(point.x),(outer?6.25:6)-Math.abs(point.y),(outer?2.25:2)-Math.abs(point.z))-(outer?.5:0);
     if(depth>worst){worst=depth;where=`${t.toFixed(2)} ${arm.name} ${outer?'outer':'inner'} ${point.toArray()}`;}
    }
   }
  }
 }
 rig.dispose();
 assert.ok(worst<.15,`${id}: arm penetrates torso by ${worst.toFixed(3)} skin pixels at ${where}`);
});
