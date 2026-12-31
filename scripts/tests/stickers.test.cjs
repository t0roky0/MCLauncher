const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),os=require('os');
const {encode}=require('../../src/main/png-rgba');
const {imageData,customId,cleanSticker}=require('../../src/main/sticker-data');
const png=encode({width:64,height:64,data:Buffer.alloc(64*64*4,127)});
const image='data:image/png;base64,'+png.toString('base64');
test('stickers accept bounded PNGs and bind custom ids to their bytes',()=>{
 assert.equal(imageData(image),image);
 assert.deepEqual(cleanSticker(customId(image),image),{sticker:customId(image),stickerImage:image});
 assert.deepEqual(cleanSticker('custom_1234567890abcdef',image),{});
 for(const bad of ['https://example.com/a.png','data:image/svg+xml;base64,PHN2Zz4=',image+'a','data:image/png;base64,'+Buffer.alloc(32769).toString('base64')])assert.equal(imageData(bad),'');
 const large=encode({width:257,height:1,data:Buffer.alloc(257*4)});
 assert.equal(imageData('data:image/png;base64,'+large.toString('base64')),'');
 const truncated=png.subarray(0,png.length-5);assert.equal(imageData('data:image/png;base64,'+truncated.toString('base64')),'');
});
test('sticker library persists, deduplicates and deletes without changing sent images',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mcl-stickers-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const paths=require.resolve('../../src/main/paths');require.cache[paths]={id:paths,filename:paths,loaded:true,exports:{appDir:dir}};
 const mod=require.resolve('../../src/main/stickers');delete require.cache[mod];let lib=require(mod);
 const saved=lib.save(image);lib.save(image);assert.equal(lib.list().length,1);
 delete require.cache[mod];lib=require(mod);assert.equal(lib.list()[0].image,image);
 lib.remove(saved.id);assert.deepEqual(lib.list(),[]);assert.equal(saved.image,image);
 assert.throws(()=>lib.save('data:image/png;base64,YmFk'));
});
