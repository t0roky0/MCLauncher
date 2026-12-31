'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeHits, sameProject } = require('../../src/main/catalog-data');
const cf = require('../../src/main/curseforge');
const gif = require('../../src/main/gif-data');
const { download } = require('../../src/main/gifs');
test('one project has two sources, including when its second source arrives on another page', () => {
  const a = { id:'abc', source:'modrinth', slug:'just-enough-items', title:'Just Enough Items', author:'mezz' };
  const b = { id:'cf-238222', source:'curseforge', slug:'just-enough-items', title:'Just Enough Items', authors:['mezz'] };
  const list = mergeHits([...mergeHits([a]), b, a]);
  assert.equal(list.length, 1); assert.equal(list[0].variants.length, 2);
  assert.equal(sameProject(a,{...b,authors:['someoneElse']}),false);
  assert.equal(sameProject(a,{...b,slug:'unofficial-port'}),false);
});
test('CurseForge search filters and sort match the selected loader and newest releases', () => {
  const p = cf.searchParams({query:'magic',loader:'neoforge',gameVersion:'1.21.1',index:'newest',offset:24,limit:24});
  assert.equal(p.get('modLoaderType'),'6'); assert.equal(p.get('sortField'),'11');
  assert.equal(p.get('gameVersion'),'1.21.1'); assert.equal(p.get('classId'),'6'); assert.equal(p.get('index'),'24');
});
const file = { id:1,modId:2,displayName:'Example',fileName:'example.jar',gameVersions:['1.21.1','Forge'],releaseType:1,isAvailable:true,downloadUrl:'https://edge.forgecdn.net/files/1/1/example.jar',hashes:[{algo:1,value:'a'.repeat(40)}],dependencies:[{modId:3,relationType:3}] };
test('CurseForge file validation rejects blocked distribution, bad hashes and unsafe filenames', () => {
  const v = cf.toVersion(file);
  assert.deepEqual(v.loaders,['forge']); assert.deepEqual(v.game_versions,['1.21.1']);
  assert.equal(v.dependencies[0].dependency_type,'required'); assert.equal(v.files.length,1);
  for (const patch of [{downloadUrl:null},{downloadUrl:'https://evil.test/mod.jar'},{hashes:[]},{fileName:'../mod.jar'},{isAvailable:false}]) assert.equal(cf.toVersion({...file,...patch}).files.length,0);
});
test('GIF selection uses an animated rendition under chat limit and never arbitrary URLs', () => {
  const url = 'https://media2.giphy.com/media/abc/200.gif';
  assert.equal(gif.mediaUrl(url),url);
  for (const bad of ['http://media.giphy.com/a.gif','https://media.giphy.com.evil.test/a.gif','https://user@media.giphy.com/a.gif','https://media.giphy.com/a.mp4']) assert.equal(gif.mediaUrl(bad),'');
  const item = gif.slimGif({id:'abc',images:{fixed_width:{url,size:999999},fixed_width_small:{url,size:1000,width:'100',height:'80'}}});
  assert.equal(item.width,100); assert.equal(gif.slimGif({id:'abc',images:{}}),null);
});
const bytes = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
test('GIF download checks signature, streamed size and every redirect target', async () => {
  assert.ok((await download('https://media.giphy.com/test.gif',async()=>new Response(bytes))).startsWith('data:image/gif;base64,'));
  await assert.rejects(download('https://media.giphy.com/test.gif',async()=>new Response('not a gif')),/GIF_INVALID/);
  await assert.rejects(download('https://media.giphy.com/test.gif',async()=>new Response(Buffer.alloc(gif.MAX_BYTES+1))),/GIF_TOO_LARGE/);
  await assert.rejects(download('https://media.giphy.com/test.gif',async()=>new Response(null,{status:302,headers:{location:'https://localhost/private.gif'}})),/GIF_INVALID/);
});
