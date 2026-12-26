const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  getWindowState: () => ipcRenderer.invoke('get-window-state'),
  getGpuInfo: () => ipcRenderer.invoke('get-gpu-info'),
  loadStore: () => ipcRenderer.invoke('store-load'),
  saveStore: (data) => ipcRenderer.invoke('store-save', data),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  scanFolders: (payload) => ipcRenderer.invoke('scan-folders', payload),
  onMaximized: (cb) => {
    const handler = (_e, val) => cb(val);
    ipcRenderer.on('window-maximized', handler);
    return () => ipcRenderer.removeListener('window-maximized', handler);
  },
  onWindowStateChange: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('window-state-change', handler);
    return () => ipcRenderer.removeListener('window-state-change', handler);
  },
  onMediaKey: (cb) => {
    const handler = (_e, action) => cb(action);
    ipcRenderer.on('media-key', handler);
    return () => ipcRenderer.removeListener('media-key', handler);
  },
});
