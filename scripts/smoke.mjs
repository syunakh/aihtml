// Headless end-to-end smoke test of the real Electron app: boots a hidden window,
// drives the <webview> to the inline demo with the Fake backend, and asserts the
// <aihtml> tag was replaced and the generated JS ran in the page's main world
// (the executeJavaScript CSP-bypass path). Run: npm run smoke
import { app, BrowserWindow, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeBackend } from '../src/main/backends/fake.js';
import { generate } from '../src/main/generation.js';
import { GenerationCache } from '../src/main/cache.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const HOST_PRELOAD = path.join(dir, '..', 'src', 'preload', 'host.cjs');
const CONTENT_PRELOAD = path.join(dir, '..', 'src', 'preload', 'content.cjs');
const UI_INDEX = path.join(dir, '..', 'src', 'ui', 'index.html');

function memoryStorage() {
  const data = {};
  return { async get(k) { return { [k]: data[k] }; }, async set(o) { Object.assign(data, o); }, async remove(ks) { for (const k of ks) delete data[k]; } };
}
const cache = new GenerationCache(memoryStorage());

ipcMain.handle('paths:contentPreload', () => CONTENT_PRELOAD);
ipcMain.on('aihtml:abort', () => {});
ipcMain.handle('nav:state', () => ({ back: false, forward: false }));
ipcMain.handle('page:source', async (_e, { url }) => {
  const u = url.startsWith('view-source:') ? url.slice('view-source:'.length) : url;
  return { ok: true, url: u, source: await fs.promises.readFile(fileURLToPath(u), 'utf8') };
});
ipcMain.handle('aihtml:generate', async (_e, { requestId, ...payload }) => {
  const res = await generate({ payload, backend: new FakeBackend(), cache });
  console.log('[main] generate ->', JSON.stringify({ ok: res.ok, isFullPage: payload.isFullPage, err: res.error, len: res.html?.length }));
  return res;
});

function fail(msg) { console.log('SMOKE FAIL: ' + msg); app.exit(1); }
function pass(msg) { console.log('SMOKE PASS: ' + msg); app.exit(0); }

let win = null;
let phase = 'wait-home';   // wait-home -> wait-inline -> wait-fullpage -> view-source

app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() !== 'webview') return;

  wc.on('did-fail-load', (_e2, code, desc, validatedURL) => {
    // -3 (ERR_ABORTED) fires on our intentional src swaps; only real failures matter.
    if (code !== -3) console.log('[guest did-fail-load]', code, desc, validatedURL);
  });

  wc.on('did-stop-loading', async () => {
    const url = wc.getURL();
    if (phase === 'wait-home' && url.endsWith('newtab.html')) {
      // Home loaded => boot() ran and the content preload is attached (it persists
      // on the element across navigations). Drive the guest to the inline demo.
      phase = 'wait-inline';
      await nav('demo/inline.html');
    } else if (phase === 'wait-inline' && url.endsWith('inline.html')) {
      phase = 'checking-inline';
      await checkInline(wc);
      phase = 'wait-fullpage';
      await nav('demo/fullpage.html');
    } else if (phase === 'wait-fullpage' && url.endsWith('fullpage.html')) {
      phase = 'checking-fullpage';
      await checkFullpage(wc);
    } else if (phase === 'wait-viewsource' && url.startsWith('data:text/html')) {
      phase = 'checking-viewsource';
      await checkViewSource(wc);
    }
  });
});

function nav(rel) {
  return win.webContents.executeJavaScript(`document.querySelector('.tabview:not(.hidden)').setAttribute('src','${rel}')`);
}

async function pollFor(wc, expr, ms = 15000) {
  const started = Date.now();
  while (Date.now() - started < ms) {
    try { if (await wc.executeJavaScript(expr)) return true; } catch { /* mid-nav */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

// Inline block: fragment replaces the tag, generated JS runs in the page.
async function checkInline(wc) {
  await pollFor(wc, `!!document.querySelector('#fk2')`);
  const rawGone = await wc.executeJavaScript(`!document.body.innerText.includes('Generate a product feature section')`);
  const hasFragment = await wc.executeJavaScript(`document.body.innerText.includes('aihtml · fake fragment')`);
  const jsRan = await wc.executeJavaScript(`(() => { const b = document.getElementById('fk2'); if (!b) return false; b.click(); return document.getElementById('out2').textContent === ' · ok'; })()`);
  if (!hasFragment) return fail('[inline] generated fragment not inserted');
  if (!rawGone) return fail('[inline] raw <aihtml> prompt text still visible');
  if (!jsRan) return fail('[inline] generated JS did not run in the page main world');
  console.log('SMOKE OK: inline — tag replaced, fragment inserted, generated JS executed (CSP-bypass path)');
}

// Full page: documentElement is swapped, the loop-guard marker added, script runs.
async function checkFullpage(wc) {
  await pollFor(wc, `!!document.querySelector('meta[name="aihtml-generated"]')`);
  const hasMarker = await wc.executeJavaScript(`!!document.querySelector('meta[name="aihtml-generated"]')`);
  const swapped = await wc.executeJavaScript(`document.body.innerText.includes('aihtml · fake backend')`);
  const jsRan = await wc.executeJavaScript(`(() => { const b = document.getElementById('fk'); if (!b) return false; b.click(); return document.getElementById('out').textContent === 'Generated JS ran in the page.'; })()`);
  if (!swapped) return fail('[full-page] document was not swapped');
  if (!hasMarker) return fail('[full-page] aihtml-generated marker missing');
  if (!jsRan) return fail('[full-page] generated JS did not run after swap');
  console.log('SMOKE OK: full-page — document swapped, marker added, generated JS ran');

  // DevTools: verify the button + the webview DevTools API are wired (without
  // actually opening a DevTools window during the automated run).
  const devWiring = await win.webContents.executeJavaScript(
    `(() => { const wv = document.querySelector('.tabview:not(.hidden)');
      return !!document.getElementById('devtools')
        && typeof wv.openDevTools === 'function'
        && typeof wv.closeDevTools === 'function'
        && typeof wv.isDevToolsOpened === 'function'; })()`);
  if (!devWiring) return fail('[devtools] button or webview DevTools API missing');
  console.log('SMOKE OK: DevTools button + webview DevTools API present');

  // View Source: click the button; it navigates the guest to our own dark source
  // viewer (a data: page), which we then inspect.
  phase = 'wait-viewsource';
  await win.webContents.executeJavaScript(`document.getElementById('viewsource').click()`);
}

async function checkViewSource(wc) {
  // Our source viewer is a normal (data:) page — executeJavaScript works here.
  await pollFor(wc, `!!document.querySelector('ol li')`);
  const bg = await wc.executeJavaScript(`getComputedStyle(document.body).backgroundColor`);
  const color = await wc.executeJavaScript(`getComputedStyle(document.body).color`);
  const hasPrompt = await wc.executeJavaScript(`document.body.innerText.includes('Generate a complete, self-contained landing page')`);
  const hasTag = await wc.executeJavaScript(`document.body.innerText.includes('aihtml')`);
  const lineCount = await wc.executeJavaScript(`document.querySelectorAll('ol li').length`);
  const tagSpans = await wc.executeJavaScript(`document.querySelectorAll('.c-tag').length`);
  const valSpans = await wc.executeJavaScript(`document.querySelectorAll('.c-val').length`);
  const tagColor = await wc.executeJavaScript(`(() => { const s=document.querySelector('.c-tag'); return s?getComputedStyle(s).color:null; })()`);
  if (bg !== 'rgb(15, 23, 42)') return fail('[view-source] background is not the dark theme: ' + bg);
  if (color !== 'rgb(226, 232, 240)') return fail('[view-source] text color is not the light-on-dark theme: ' + color);
  if (!hasPrompt || !hasTag) return fail('[view-source] original source (with the raw <aihtml> prompt) not shown');
  if (lineCount < 10) return fail('[view-source] line-numbered source not rendered (' + lineCount + ' lines)');
  if (tagSpans < 5) return fail('[view-source] tag highlighting missing (' + tagSpans + ' tag spans)');
  if (valSpans < 1) return fail('[view-source] attribute-value highlighting missing');
  if (tagColor !== 'rgb(125, 211, 252)') return fail('[view-source] tag color is not the highlight color: ' + tagColor);
  // Source must have opened in a NEW tab (the full-page tab plus the source tab).
  const tabCount = await win.webContents.executeJavaScript(`document.querySelectorAll('#tabs .tab').length`);
  const activeIsSource = await win.webContents.executeJavaScript(`document.querySelector('#tabs .tab.active .tab-title').textContent.includes('Source')`);
  if (tabCount !== 2) return fail('[tabs] Source did not open in a new tab (tab count = ' + tabCount + ')');
  if (!activeIsSource) return fail('[tabs] the new source tab is not active');
  console.log(`SMOKE OK: view-source in a NEW tab — ${tabCount} tabs, dark theme, ${lineCount} lines, ${tagSpans} highlighted tags, raw prompt shown`);
  pass('tabs + inline + full-page + dark highlighted view-source (new tab) + DevTools all verified in the Chromium engine');
}

app.whenReady().then(async () => {
  win = new BrowserWindow({
    show: false,
    webPreferences: { preload: HOST_PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true },
  });
  win.webContents.on('console-message', (_e, _level, message) => {
    if (/error/i.test(message)) console.log('[renderer]', message);
  });
  await win.loadFile(UI_INDEX);
  setTimeout(() => fail('timed out in phase ' + phase), 35000);
});

app.on('window-all-closed', () => {});
