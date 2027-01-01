// Glowcut desktop shell (Windows, macOS, Linux). It opens the same editor that runs in the browser and on phones,
// served from the app's own files over a private app:// address so it behaves like a secure web origin.
const { app, BrowserWindow, protocol, net, shell, session, ipcMain, desktopCapturer } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, 'app');
const HOME = 'app://glowcut/index.html';
const SMOKE = process.argv.includes('--smoke'); // start-up self check used by the build pipeline
const external = (url) => typeof url === 'string' && (/^https:\/\//.test(url) || url.startsWith('mailto:'));

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true, corsEnabled: true } }]);
if (SMOKE) { app.commandLine.appendSwitch('enable-unsafe-swiftshader'); app.commandLine.appendSwitch('ignore-gpu-blocklist'); }

let win = null;
if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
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
    width: 1360, height: 860, minWidth: 940, minHeight: 600, show: !SMOKE, backgroundColor: '#e9ecef', autoHideMenuBar: true, title: 'Glowcut',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  win.loadURL(HOME);
  // Links to the website, terms and checkout open in the person's own browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (external(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://glowcut/')) { e.preventDefault(); if (external(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
  if (SMOKE) smoke(win);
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
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
