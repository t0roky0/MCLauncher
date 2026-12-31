const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path'),{spawnSync}=require('child_process');
const root=path.resolve(__dirname,'../..');
const homes=[process.env.JAVA_HOME,'C:/Program Files/Java/jdk-23'].filter(Boolean);
const home=homes.find(h=>fs.existsSync(path.join(h,'bin','javac.exe')));
test('Java cosmetic texture registration supports old and 26.4 APIs with resource cleanup',{skip:!home&&'JDK required'},t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mcl-java-texture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const sources=fs.readdirSync(path.join(root,'agent/src/mclauncher/agent')).filter(f=>f.endsWith('.java')).map(f=>path.join(root,'agent/src/mclauncher/agent',f));
 const build=spawnSync(path.join(home,'bin/javac.exe'),['--release','8','-encoding','UTF-8','-Xlint:-options','-d',dir,...sources,path.join(root,'agent/test/mclauncher/agent/CosmeticTextureTest.java')],{encoding:'utf8',timeout:60000});
 assert.equal(build.status,0,build.stdout+build.stderr);
 const run=spawnSync(path.join(home,'bin/java.exe'),['-cp',dir,'mclauncher.agent.CosmeticTextureTest'],{encoding:'utf8',timeout:15000});
 assert.equal(run.status,0,run.stdout+run.stderr);assert.match(run.stdout,/PASS:/);
});
