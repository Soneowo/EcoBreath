const {app, BrowserWindow, ipcMain, Menu, dialog, session} = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');
const {PredictionProcess} = require('./prediction-process.cjs');

app.setName('EcoBreath未来空气场');
app.setAppUserModelId('ecobreath.destformer.local');
app.setPath('userData', path.join(app.getPath('appData'), 'EcoBreath-Community'));
const root = path.resolve(__dirname, '..');
const entry = path.join(root, 'output', 'EcoBreath未来空气场.html');
const entryUrl = pathToFileURL(entry).href;
const runner = new PredictionProcess(path.join(root, 'model_runtime'));
let mainWindow;
const ownPage = event => {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || event.senderFrame.url.split('#')[0] !== entryUrl) throw new Error('本地页面验证未通过。');
};
ipcMain.handle('eco-model-status', async event => { ownPage(event); return runner.execute('status'); });
ipcMain.handle('eco-model-predict', async (event, request) => {
  ownPage(event);
  const result = await runner.execute('predict', request);
  const folder = path.join(app.getPath('userData'), 'predictions');
  await fs.mkdir(folder, {recursive:true});
  const filename = new Date().toISOString().replace(/[:.]/g, '-') + '.json';
  await fs.writeFile(path.join(folder, filename), JSON.stringify(result, null, 2), 'utf8');
  return result;
});
ipcMain.handle('eco-model-cancel', event => { ownPage(event); runner.cancel(); });
ipcMain.handle('eco-model-latest', async event => {
  ownPage(event);
  const folder = path.join(app.getPath('userData'), 'predictions');
  const names = await fs.readdir(folder).catch(() => []);
  const candidates = names.filter(name=>/^\d{4}-\d{2}-\d{2}T[\d-]+Z\.json$/.test(name)).sort().reverse().slice(0,20).map(name=>({file:path.join(folder,name),source:'saved'}));
  candidates.push({file:path.join(root,'web','src','model-prediction','bundled-replay.json'),source:'bundled'});
  for(const candidate of candidates){
    try {
      const stat = await fs.stat(candidate.file); if(!stat.isFile()||stat.size>8*1024*1024)continue;
      const result = JSON.parse(await fs.readFile(candidate.file,'utf8'));
      if(result?.schema==='ecobreath-destformer-result/1.0'&&result.model?.checkpoint_sha256==='a1f3be8fde8497146e7ba0cee6f214ffc52fb40a1b1a0dd90945041fd8184856')return{result,source:candidate.source};
    } catch { /* Try another local result; the renderer validates its full numerical contract. */ }
  }
  return {result:null,source:'none'};
});

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else {
  app.on('second-instance', () => {if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();}});
  app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {label:'作品', submenu:[{label:'退出', role:'quit'}]},
      {label:'显示', submenu:[{label:'全屏', accelerator:'F11', click:()=>mainWindow?.setFullScreen(!mainWindow.isFullScreen())}, {label:'重新载入', role:'reload'}]},
      {label:'编辑', submenu:[{role:'copy', label:'复制'}, {role:'paste', label:'粘贴'}, {role:'selectAll', label:'全选'}]},
    ]));
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    mainWindow = new BrowserWindow({width:1480,height:980,minWidth:1000,minHeight:680,backgroundColor:'#f5f6f2',title:'EcoBreath未来空气场 · DeST-Former',icon:path.join(root,'assets','brand','ecobreath.ico'),show:false,autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
    mainWindow.webContents.on('will-navigate', (event, url) => {if(url.split('#')[0] !== entryUrl)event.preventDefault();});
    mainWindow.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    mainWindow.once('ready-to-show', () => mainWindow.show());
    mainWindow.on('closed', () => {runner.cancel();mainWindow=null;});
    mainWindow.loadFile(entry).catch(error => dialog.showErrorBox('作品打开失败', error.message));
  }).catch(error => {dialog.showErrorBox('本地预测程序启动失败',error.message);app.quit();});
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => runner.cancel());
}
