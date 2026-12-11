const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('ecoPrediction', Object.freeze({
  status: () => ipcRenderer.invoke('eco-model-status'),
  predict: request => ipcRenderer.invoke('eco-model-predict', request),
  cancel: () => ipcRenderer.invoke('eco-model-cancel'),
  latest: () => ipcRenderer.invoke('eco-model-latest'),
}));
