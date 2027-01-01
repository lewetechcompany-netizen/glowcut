// The only bridge between the editor (a web page) and the desktop shell.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('glowDesktop', {
  platform: process.platform,
  openExternal: (url) => ipcRenderer.send('open-external', String(url))
});
