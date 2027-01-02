#!/usr/bin/env python3
"""End-to-end check of the Android app on an emulator, driven through the WebView's debugging port:
new project -> colour clip + title + effect sample + generated music -> export -> save to the gallery -> save and leave. Writes out/android-e2e.json."""
import json, os, subprocess, sys, time, urllib.request
import websocket

OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT, exist_ok=True)
res = {'steps': [], 'ok': False}

def adb(*a, binary=False):
    r = subprocess.run(['adb', *a], capture_output=True)
    return r.stdout if binary else r.stdout.decode(errors='replace').strip()

def shot(name):
    open(os.path.join(OUT, name), 'wb').write(adb('exec-out', 'screencap', '-p', binary=True))

def finish(code):
    json.dump(res, open(os.path.join(OUT, 'android-e2e.json'), 'w'), indent=1)
    print(json.dumps(res, indent=1)); sys.exit(code)

pid = ''
for _ in range(40):
    pid = adb('shell', 'pidof', 'info.lewetech.glowcut')
    if pid: break
    time.sleep(2)
if not pid: res['error'] = 'app process not found'; finish(1)
adb('forward', 'tcp:9222', f'localabstract:webview_devtools_remote_{pid.split()[0]}')
page = None
for _ in range(40):
    try:
        tabs = json.load(urllib.request.urlopen('http://localhost:9222/json', timeout=5))
        page = next((t for t in tabs if t.get('type') == 'page' and 'webSocketDebuggerUrl' in t), None)
        if page: break
    except Exception as e: res['lastError'] = str(e)
    time.sleep(3)
if not page: res['error'] = 'webview debugging port not reachable'; shot('android-fail.png'); finish(1)
res['url'] = page.get('url')
ws = websocket.create_connection(page['webSocketDebuggerUrl'], suppress_origin=True, timeout=900)
seq = 0
def ev(expr, timeout=120):
    global seq; seq += 1
    ws.send(json.dumps({'id': seq, 'method': 'Runtime.evaluate', 'params': {'expression': expr, 'awaitPromise': True, 'returnByValue': True, 'timeout': timeout * 1000}}))
    while True:
        m = json.loads(ws.recv())
        if m.get('id') == seq:
            r = m.get('result', {})
            if 'exceptionDetails' in r: raise RuntimeError(json.dumps(r['exceptionDetails'])[:400])
            return r.get('result', {}).get('value')

HELP = """
window.__w = (f, ms) => new Promise((res) => { const t0 = Date.now(); (function go() { let v = null; try { v = f(); } catch (e) {} if (v) res(v === true ? true : v); else if (Date.now() - t0 > ms) res(null); else setTimeout(go, 250); })(); });
window.__q = (sel) => document.querySelector(sel);
window.__n = (sel) => document.querySelectorAll(sel).length;
// Opens a library tab from the bottom bar. With a clip selected the bar shows clip actions, so the clip is let go of first.
window.__bar = async (id) => { __q('[data-t="sheet-close"]')?.click(); await new Promise((r) => setTimeout(r, 300));
  if (__q('[data-t="c-back"]')) { __q('[data-t="c-back"]').click(); await new Promise((r) => setTimeout(r, 300)); }
  const b = __q('[data-t="m-' + id + '"]'); if (!b) return false; b.click();
  if (!(await __w(() => __q('[data-t="sheet"]'), 6000))) return false;
  await new Promise((r) => setTimeout(r, 500)); return true; };
window.__close = async () => { __q('[data-t="sheet-close"]')?.click(); await new Promise((r) => setTimeout(r, 400)); return true; };
true
"""
def step(name, expr, timeout=120, need=True):
    try: v = ev(expr, timeout)
    except Exception as e: v = None; res['steps'].append({'step': name, 'ok': False, 'error': str(e)[:300]}); shot('android-fail.png'); finish(1)
    ok = bool(v) if need else True
    res['steps'].append({'step': name, 'ok': ok, 'value': v})
    print(('PASS ' if ok else 'FAIL ') + name, v, flush=True)
    if not ok: shot('android-fail.png'); finish(1)
    return v

ev(HELP)
step('home screen', "__w(() => !!document.querySelector('.home'), 60000)", 90)
res['device'] = ev("""(async () => { const sup = async (f) => { try { return (await f()).supported === true; } catch (e) { return false; } };
  return { ua: navigator.userAgent, lang: navigator.language, native: !!(window.Capacitor && Capacitor.isNativePlatform()), platform: window.Capacitor && Capacitor.getPlatform(),
    webgl2: !!document.createElement('canvas').getContext('webgl2'), size: innerWidth + 'x' + innerHeight,
    safeTop: getComputedStyle(document.documentElement).getPropertyValue('--safe-t'),
    h264enc: await sup(() => VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 854, height: 480, bitrate: 2e6, framerate: 30 })),
    aacenc: await sup(() => AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })),
    opusenc: await sup(() => AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })) }; })()""")
print('device', res['device'], flush=True)
time.sleep(1); shot('android-home.png')
step('new vertical project', "(async () => { __q('[data-t=\"fmt-9:16\"]').click(); return !!(await __w(() => __q('[data-t=\"timeline\"]'), 20000)); })()")
step('colour clip', "(async () => { if (!(await __bar('media'))) return false; __q('[data-t=\"sheet\"] .extras .tile').click(); await __w(() => __n('[data-t=\"clip\"]') >= 1, 8000); await __close(); return __n('[data-t=\"clip\"]'); })()")
step('title', "(async () => { if (!(await __bar('text'))) return false; const b = await __w(() => __q('[data-t=\"title-headline\"] .plus'), 8000); if (!b) return false; b.click(); await __w(() => __n('[data-t=\"clip\"]') >= 2, 8000); await __close(); return __n('[data-t=\"clip\"]'); })()")
step('library stills shipped with the app', "(async () => { if (!(await __bar('effects'))) return false; const ok = await __w(() => { const t = [...document.querySelectorAll('[data-t^=\"effect-\"] img')]; return t.length >= 4 && t.every((i) => i.complete && i.naturalWidth > 0 && i.getAttribute('src').includes('thumbs/')); }, 10000); return ok ? __n('[data-t^=\"effect-\"] img') : false; })()")
step('effect sample and add', "(async () => { __q('[data-t=\"effect-vhs\"]').click(); if (!(await __w(() => __q('[data-t=\"demo\"]'), 15000))) return false; __q('[data-t=\"demo-add\"]').click(); await new Promise((r) => setTimeout(r, 600)); await __close(); return !__q('[data-t=\"demo\"]'); })()")
step('generated music', "(async () => { if (!(await __bar('audio'))) return false; const b = await __w(() => __q('[data-t=\"track-add\"]'), 8000); if (!b) return false; b.click(); const ok = await __w(() => __n('.trow.k-audio [data-t=\"clip\"]') >= 1, 280000); await __close(); return ok ? __n('[data-t=\"clip\"]') : false; })()", 320)
time.sleep(1); shot('android-editor.png')
step('export started', "(async () => { await __close(); __q('[data-t=\"export\"]').click(); if (!(await __w(() => __q('.modal'), 8000))) return false; __q('[data-t=\"res-480\"]')?.click(); await new Promise((r) => setTimeout(r, 300)); __q('[data-t=\"export-go\"]').click(); return !!(await __w(() => __q('.run'), 15000)); })()")
t0 = time.time()
info = step('export finished', "(async () => { const ok = await __w(() => __q('.okc') || __q('.run .warn'), 840000); const done = !!__q('.okc'); return done ? (__q('.run .muted')?.innerText || 'done') : false; })()", 880)
res['exportSeconds'] = round(time.time() - t0)
step('saved to gallery', "(async () => { const b = __q('.run .btn.primary.big'); if (!b) return false; b.click(); const ok = await __w(() => /Saved/.test(__q('.run .muted')?.innerText || ''), 90000); return ok ? __q('.run .muted').innerText : false; })()", 120)
time.sleep(1); shot('android-export.png')
step('save before leaving', "(async () => { [...document.querySelectorAll('.run .btn.big')].pop().click(); await new Promise((r) => setTimeout(r, 500)); __q('[data-t=\"back\"]').click(); if (!(await __w(() => __q('[data-t=\"leave\"]'), 8000))) return false; __q('[data-t=\"leave-save\"]').click(); if (!(await __w(() => __q('.home'), 15000))) return false; await new Promise((r) => setTimeout(r, 600)); return __n('[data-t=\"project\"]'); })()")
time.sleep(1); shot('android-projects.png')
files = adb('shell', 'ls', '-la', '/sdcard/Movies/Glowcut/')
res['gallery'] = files
res['ok'] = '.mp4' in files or '.webm' in files
print('gallery:', files)
finish(0 if res['ok'] else 1)
