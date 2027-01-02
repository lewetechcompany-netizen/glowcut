// The only bridge between the editor (a web page) and the desktop shell.
const { contextBridge, ipcRenderer } = require('electron');

// The window asks the editor before it closes. The editor answers with closeNow() or cancelClose(); the "ack" tells
// the shell the page is alive, so it waits for the person instead of closing by itself.
let asked = null;
ipcRenderer.on('close-request', () => { ipcRenderer.send('close-ack'); if (asked) asked(); else ipcRenderer.send('close-now'); });

contextBridge.exposeInMainWorld('glowDesktop', {
  platform: process.platform,
  openExternal: (url) => ipcRenderer.send('open-external', String(url)),
  onCloseRequest: (fn) => { asked = typeof fn === 'function' ? fn : null; ipcRenderer.send('close-guard'); },
  closeNow: () => ipcRenderer.send('close-now'),
  cancelClose: () => ipcRenderer.send('close-cancel')
});
