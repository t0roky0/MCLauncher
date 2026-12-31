'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../src/main');
function loader(overrides){
 const cache=new Map();
 const load=name=>{
  if(overrides[name])return overrides[name];
  if(cache.has(name))return cache.get(name).exports;
  const module={exports:{}};cache.set(name,module);
  const script=new vm.Script('(function(require,module,exports,__dirname,Buffer,URL,URLSearchParams,AbortController){'+fs.readFileSync(path.join(root,name+'.js'),'utf8')+'\n})');
  script.runInThisContext()(id=>id.startsWith('./')?load(id.slice(2)):require(id),module,module.exports,root,Buffer,URL,URLSearchParams,AbortController);
  return module.exports;
 };return load;
}
test('federated pagination keeps unconsumed results and survives an unavailable provider',async()=>{
 const mr=[100,80,30].map((n,i)=>({project_id:'mr'+i,title:'MR '+i,downloads:n,date_created:'2026-12-01'}));
 const cf=[90,70,20].map((n,i)=>({id:'cf-'+i,source:'curseforge',downloads:n}));
 const load=loader({curseforge:{configured:()=>true,search:async q=>({hits:cf.slice(q.offset,q.offset+q.limit),total:cf.length})},net:{getJson:async url=>{const p=new URL(url).searchParams;return {hits:mr.slice(+p.get('offset'),+p.get('offset') + +p.get('limit')),total_hits:mr.length};}}});
 const catalog=load('catalog'),q={type:'mod',source:'all',index:'downloads',limit:2};
 const a=await catalog.search(q),b=await catalog.search({...q,cursor:a.cursor}),c=await catalog.search({...q,cursor:b.cursor});
 assert.deepEqual([...a.hits,...b.hits,...c.hits].map(x=>x.downloads),[100,90,80,70,30,20]);assert.equal(c.hasMore,false);
 const fallback=loader({curseforge:{configured:()=>false},net:{getJson:async()=>({hits:mr,total_hits:3})}})('catalog');
 const r=await fallback.search(q);assert.ok(r.warnings.includes('curseforge-key'));assert.equal(r.hits.length,2);
});
function setup(t,{failDependency=false,badVersion=false}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mcl-catalog-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const entry={id:'test',loader:'forge',mcVersion:'1.21.1',name:'test'};
 const content=id=>Buffer.from('test jar '+id),sha=id=>crypto.createHash('sha1').update(content(id)).digest('hex');
 const file=id=>({id:id*10,modId:id,displayName:'Mod '+id,fileName:'mod'+id+'.jar',gameVersions:[badVersion?'1.20.1':'1.21.1','Forge'],releaseType:1,isAvailable:true,downloadUrl:'https://edge.forgecdn.net/files/1/'+id+'/mod.jar',hashes:[{algo:1,value:sha(id)}],fileDate:'2026-12-28',fileLength:content(id).length,dependencies:id===1?[{modId:2,relationType:3}]:[]});
 const net={
  getJson:async url=>{const u=new URL(url);if(u.hostname!=='api.curseforge.com')throw Error('Unexpected request');const parts=u.pathname.split('/');const id=+parts[3];if(parts[4]==='files')return {data:parts[5]?file(id):[file(id)]};return {data:{id,gameId:432,classId:6,name:'Mod '+id,slug:'mod'+id,allowModDistribution:true,authors:[{name:'test'}]}};},
  postJson:async()=>({}),pool:async(items,n,fn)=>Promise.all(items.map(fn)),
  download:async(url,dest,opts)=>{const id=+new URL(url).pathname.split('/')[3];if(failDependency&&id===2)throw Error('download failed');assert.equal(opts.sha1,sha(id));await fs.promises.writeFile(dest,content(id));},
  abortError:()=>Object.assign(Error('cancelled'),{cancelled:true})
 };
 const load=loader({net,installs:{entryById:()=>entry,instanceFolder:()=>dir},'catalog-keys':{keys:()=>({curseforge:'test-key'})},log:{info(){},warn(){}}});
 return {mods:load('mods'),dir};
}
test('CurseForge installation adds compatible required dependencies and persists source metadata',async t=>{
 const {mods,dir}=setup(t);const result=await mods.install('test','cf-1');
 assert.equal(result.added.length,2);assert.equal(result.list.length,2);assert.ok(result.list.every(x=>x.project.source==='curseforge'));
 assert.ok(fs.existsSync(path.join(dir,'.mcl-curseforge.json')));
 await assert.rejects(mods.install('test','cf-1'),/уже установлен/);
});
test('failed CurseForge dependency rolls back only newly downloaded files',async t=>{
 const {mods,dir}=setup(t,{failDependency:true});fs.writeFileSync(path.join(dir,'personal.jar'),'untouched');
 await assert.rejects(mods.install('test','cf-1'),/download failed/);
 assert.deepEqual(fs.readdirSync(dir),['personal.jar']);
});
test('explicit incompatible CurseForge file is rejected before downloads',async t=>{
 const {mods,dir}=setup(t,{badVersion:true});await assert.rejects(mods.install('test','cf-1',{versionId:'cf-10'}),/не подходит/);assert.deepEqual(fs.readdirSync(dir),[]);
});
