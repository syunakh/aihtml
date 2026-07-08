// Preload for the browser-chrome window. Exposes a minimal, typed IPC surface to
// the trusted UI (src/ui). No Node is handed to the UI directly.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('browserAPI', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (partial) => ipcRenderer.invoke('settings:set', partial),
  getStatus: () => ipcRenderer.invoke('status:get'),
  contentPreloadPath: () => ipcRenderer.invoke('paths:contentPreload'),
  clearCache: (pageURL) => ipcRenderer.invoke('cache:clear', { pageURL }),
  getSource: (url) => ipcRenderer.invoke('page:source', { url }),

  generate: (payload) => ipcRenderer.invoke('aihtml:generate', payload),
  abort: (requestId) => ipcRenderer.send('aihtml:abort', { requestId }),

  navState: (webContentsId) => ipcRenderer.invoke('nav:state', webContentsId),
  goBack: (webContentsId) => ipcRenderer.send('nav:back', webContentsId),
  goForward: (webContentsId) => ipcRenderer.send('nav:forward', webContentsId),

  onViewSource: (cb) => ipcRenderer.on('menu:view-source', () => cb()),
  onDevtools: (cb) => ipcRenderer.on('menu:devtools', () => cb()),
  onReload: (cb) => ipcRenderer.on('menu:reload', () => cb()),
  onNewTab: (cb) => ipcRenderer.on('menu:new-tab', () => cb()),
  onCloseTab: (cb) => ipcRenderer.on('menu:close-tab', () => cb()),
  onNewTabUrl: (cb) => ipcRenderer.on('menu:new-tab-url', (_e, url) => cb(url)),

  downloadModel: (modelId) => ipcRenderer.invoke('local:download', { modelId }),
  cancelDownload: (modelId) => ipcRenderer.send('local:download:cancel', { modelId }),
  deleteModel: (modelId) => ipcRenderer.invoke('local:delete', { modelId }),
  onDownloadProgress: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('local:download:progress', listener);
    return () => ipcRenderer.removeListener('local:download:progress', listener);
  },
});
