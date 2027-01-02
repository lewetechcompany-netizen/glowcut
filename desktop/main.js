// Glowcut desktop shell (Windows, macOS, Linux). It opens the same editor that runs in the browser and on phones,
// served from the app's own files over a private app:// address so it behaves like a secure web origin.
const { app, BrowserWindow, protocol, net, shell, session, ipcMain, desktopCapturer } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, 'app');
const HOME = 'app://glowcut/index.html';
const SMOKE = process.argv.includes('--smoke'); // start-up self check used by the build pipeline
const SMOKE_CLOSE = process.argv.includes('--smoke-close'); // self check of "save before you leave?" when the window is closed
const TEST = SMOKE || SMOKE_CLOSE;
const external = (url) => typeof url === 'string' && (/^https:\/\//.test(url) || url.startsWith('mailto:'));

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true, corsEnabled: true } }]);
if (TEST) { app.commandLine.appendSwitch('enable-unsafe-swiftshader'); app.commandLine.appendSwitch('ignore-gpu-blocklist'); }

let win = null;
// Closing the window: once the editor has said it wants to be asked (guard), the window waits for its answer, so a
// video with changes can be saved first. agreed = the editor said yes, or it could not answer in time.
let guard = false, agreed = false, closeTimer = null;
if (!TEST && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function serve(request) {
  let rel = decodeURIComponent(new URL(request.url).pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 940, minHeight: 600, show: !TEST, backgroundColor: '#0c0d0f', autoHideMenuBar: true, title: 'Glowcut',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  win.loadURL(HOME);
  // Links to the website, terms and checkout open in the person's own browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (external(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://glowcut/')) { e.preventDefault(); if (external(url)) shell.openExternal(url); } });
  win.on('close', (e) => {
    if (agreed || !guard) return;
    e.preventDefault();
    win.webContents.send('close-request');
    // A page that cannot answer (frozen or crashed) must not keep the window open.
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { agreed = true; if (win) win.close(); }, 4000);
  });
  // The editor's own "leave page?" guard is for browser tabs; here the flow above has already asked.
  win.webContents.on('will-prevent-unload', (e) => e.preventDefault());
  win.on('closed', () => { win = null; guard = false; agreed = false; clearTimeout(closeTimer); });
  if (SMOKE) smoke(win);
  if (SMOKE_CLOSE) smokeClose(win);
}

// Self check: edit a video, close the window, expect the question; "Keep editing" keeps the window, "Save and close"
// closes it.
function smokeClose(w) {
  const fs = require('node:fs');
  const done = (r, code) => {
    console.log('SMOKE-CLOSE ' + JSON.stringify(r));
    if (process.env.GLOWCUT_SMOKE_OUT) { try { fs.writeFileSync(process.env.GLOWCUT_SMOKE_OUT, JSON.stringify(r)); } catch (e) {} }
    app.exit(code);
  };
  const js = (code) => w.webContents.executeJavaScript(code);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await js(expr)) return true; } catch (e) {} await wait(200); } return false; };
  const timer = setTimeout(() => done({ ok: false, error: 'timeout' }, 2), 150000);
  let closed = false;
  w.on('closed', () => { closed = true; });
  w.webContents.once('did-finish-load', async () => {
    const r = {};
    try {
      r.home = await until(`!!document.querySelector('.home')`, 40000);
      await js(`document.querySelector('[data-t="fmt-16:9"]').click()`);
      r.editor = await until(`!!document.querySelector('[data-t="timeline"]')`);
      await js(`document.querySelector('[data-t="tab-text"]').click()`);
      r.titles = await until(`!!document.querySelector('[data-t="title-headline"] .plus')`);
      await js(`document.querySelector('[data-t="title-headline"] .plus').click()`);
      await wait(800);
      w.close();
      r.asked = await until(`!!document.querySelector('[data-t="leave"]')`, 6000);
      await js(`document.querySelector('[data-t="leave-stay"]').click()`);
      await wait(5000); // longer than the shell's own fallback, so a missed answer would close the window here
      r.stayedOpen = !closed && (await js(`!document.querySelector('[data-t="leave"]') && !!document.querySelector('[data-t="timeline"]')`));
      w.close();
      r.askedAgain = await until(`!!document.querySelector('[data-t="leave"]')`, 6000);
      await js(`document.querySelector('[data-t="leave-save"]').click()`);
      const t0 = Date.now();
      while (!closed && Date.now() - t0 < 10000) await wait(100);
      r.closedAfterSave = closed;
    } catch (e) { r.error = String(e); }
    clearTimeout(timer);
    const ok = !!(r.home && r.editor && r.titles && r.asked && r.stayedOpen && r.askedAgain && r.closedAfterSave);
    done({ ok, platform: process.platform, ...r }, ok ? 0 : 1);
  });
}

function smoke(w) {
  const done = (r, code) => {
    console.log('SMOKE ' + JSON.stringify(r));
    if (process.env.GLOWCUT_SMOKE_OUT) { try { require('node:fs').writeFileSync(process.env.GLOWCUT_SMOKE_OUT, JSON.stringify(r)); } catch (e) {} }
    app.exit(code);
  };
  const timer = setTimeout(() => done({ ok: false, error: 'timeout' }, 2), 90000);
  w.webContents.on('did-fail-load', (e, code, text) => { clearTimeout(timer); done({ ok: false, error: 'load ' + code + ' ' + text }, 1); });
  w.webContents.on('did-finish-load', async () => {
    try {
      const r = await w.webContents.executeJavaScript(`(async () => {
        const t0 = Date.now();
        while (!document.querySelector('.home') && Date.now() - t0 < 40000) await new Promise((r) => setTimeout(r, 250));
        const sup = async (f) => { try { return (await f()).supported === true; } catch (e) { return false; } };
        return {
          home: !!document.querySelector('.home'), text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 90),
          webgl2: !!document.createElement('canvas').getContext('webgl2'), desktop: !!window.glowDesktop, lang: navigator.language,
          h264enc: await sup(() => VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, bitrate: 4e6, framerate: 30 })),
          vp9enc: await sup(() => VideoEncoder.isConfigSupported({ codec: 'vp09.00.31.08', width: 1280, height: 720, bitrate: 4e6, framerate: 30 })),
          aacenc: await sup(() => AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })),
          opusenc: await sup(() => AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })),
          h264dec: await sup(() => VideoDecoder.isConfigSupported({ codec: 'avc1.640028' })), savePicker: typeof window.showSaveFilePicker
        };
      })()`);
      clearTimeout(timer);
      const ok = r.home && r.webgl2 && r.desktop && (r.h264enc || r.vp9enc);
      done({ ok, platform: process.platform, arch: process.arch, electron: process.versions.electron, ...r }, ok ? 0 : 1);
    } catch (e) { clearTimeout(timer); done({ ok: false, error: String(e) }, 1); }
  });
}

app.whenReady().then(() => {
  protocol.handle('app', serve);
  const ses = session.defaultSession;
  const allowed = ['media', 'fullscreen', 'clipboard-sanitized-write', 'display-capture', 'fileSystem', 'persistent-storage'];
  ses.setPermissionRequestHandler((wc, permission, callback) => callback(allowed.includes(permission)));
  ses.setPermissionCheckHandler((wc, permission) => allowed.includes(permission));
  // Screen recording: the system picker where the OS has one, otherwise the main screen.
  ses.setDisplayMediaRequestHandler((request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      if (!sources.length) return callback({});
      const streams = { video: sources[0] };
      if (process.platform === 'win32' && request.audioRequested) streams.audio = 'loopback';
      callback(streams);
    }).catch(() => callback({}));
  }, { useSystemPicker: true });
  ipcMain.on('open-external', (e, url) => { if (external(url)) shell.openExternal(url); });
  ipcMain.on('close-guard', () => { guard = true; });
  ipcMain.on('close-ack', () => { clearTimeout(closeTimer); });
  ipcMain.on('close-cancel', () => { clearTimeout(closeTimer); });
  ipcMain.on('close-now', () => { agreed = true; clearTimeout(closeTimer); if (win) win.close(); });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (TEST) return; if (process.platform !== 'darwin') app.quit(); });
