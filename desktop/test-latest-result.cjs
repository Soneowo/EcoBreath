const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const hash='a1f3be8fde8497146e7ba0cee6f214ffc52fb40a1b1a0dd90945041fd8184856';
const result={schema:'ecobreath-destformer-result/1.0',model:{checkpoint_sha256:hash}};
async function fixture(names, files){
  const handlers=new Map(),reads=[];let window;
  const app={setName(){},setAppUserModelId(){},setPath(){},getPath(){return'D:/EcoBreath-test-profile';},requestSingleInstanceLock(){return true;},on(){},whenReady(){return Promise.resolve();},quit(){}};
  class BrowserWindow{constructor(){window=this;this.webContents={mainFrame:{url:''},on(){},setWindowOpenHandler(){}};}once(){}on(){}loadFile(file){this.webContents.mainFrame.url=pathToFileURL(file).href;return Promise.resolve();}}
  const electron={app,BrowserWindow,ipcMain:{handle(name,fn){handlers.set(name,fn);}},Menu:{setApplicationMenu(){},buildFromTemplate(){return[];}},dialog:{showErrorBox(){throw Error('Unexpected startup error');}},session:{defaultSession:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}}};
  const disk={async readdir(){return names;},async stat(file){const name=path.basename(file);if(!files[name])throw Error('missing');return{isFile:()=>true,size:files[name].size??100};},async readFile(file){reads.push(file);const item=files[path.basename(file)];if(!item)throw Error('missing');return item.text??JSON.stringify(item.value);}};
  const sandbox={__dirname:__dirname,require(name){if(name==='electron')return electron;if(name==='node:fs/promises')return disk;if(name==='./prediction-process.cjs')return{PredictionProcess:class{cancel(){}}};return require(name);}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'main.cjs'),'utf8'),sandbox);
  await Promise.resolve();await Promise.resolve();
  const event={sender:window.webContents,senderFrame:window.webContents.mainFrame};
  return{load:()=>handlers.get('eco-model-latest')(event),handler:handlers.get('eco-model-latest'),event,reads};
}
test('restore selects a valid recent local result and ignores path-like filenames',async()=>{
  const f=await fixture(['../outside.json','2026-10-20T04-10-00-000Z.json','2026-10-20T04-20-00-000Z.json'],{
    '2026-10-20T04-20-00-000Z.json':{text:'bad JSON'},'2026-10-20T04-10-00-000Z.json':{value:result}});
  const loaded=await f.load();assert.equal(loaded.source,'saved');assert.equal(loaded.result.model.checkpoint_sha256,hash);assert.equal(f.reads.length,2);assert(f.reads.every(file=>path.basename(path.dirname(file))==='predictions'));
});
test('oversized or foreign-model results fall back to the bundled actual replay',async()=>{
  const f=await fixture(['2026-10-20T04-20-00-000Z.json','2026-10-20T04-10-00-000Z.json'],{
    '2026-10-20T04-20-00-000Z.json':{size:9*1024*1024,value:result},'2026-10-20T04-10-00-000Z.json':{value:{...result,model:{checkpoint_sha256:'wrong'}}},'bundled-replay.json':{value:result}});
  assert.equal((await f.load()).source,'bundled');assert.equal(f.reads.length,2);assert(!f.reads.some(file=>file.endsWith('04-20-00-000Z.json')));
});
test('missing local and bundled results return an explicit empty state',async()=>{
  const f=await fixture([],{});const loaded=await f.load();assert.equal(loaded.result,null);assert.equal(loaded.source,'none');
});
test('restore rejects foreign senders or a navigated frame before reading files',async()=>{
  const f=await fixture([],{});await assert.rejects(f.handler({...f.event,sender:{}}),/页面验证/);f.event.senderFrame.url='https://example.com';await assert.rejects(f.handler(f.event),/页面验证/);assert.equal(f.reads.length,0);
});
