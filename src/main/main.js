import { app, BrowserWindow, ipcMain, session, Menu, webContents } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { SettingsStore } from './store.js';
import { FileStorageArea } from './storage.js';
import { GenerationCache } from './cache.js';
import { pickBackend, statusReport } from './backends/registry.js';
import { generate } from './generation.js';
import { findModel, downloadModel } from './backends/local.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_PRELOAD = path.join(dir, '..', 'preload', 'content.cjs');
const HOST_PRELOAD = path.join(dir, '..', 'preload', 'host.cjs');
const UI_INDEX = path.join(dir, '..', 'ui', 'index.html');

let store;
let cache;
let modelsDir;
let mainWindow;

const inflight = new Map();        // requestId -> AbortController (generation)
const downloads = new Map();       // modelId   -> AbortController (download)

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    backgroundColor: '#0f172a',
    title: 'aihtml browser',
    show: false,
    webPreferences: {
      preload: HOST_PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });
  // Show only once the UI is painted (no white flash). Skipped during a headless
  // boot check.
  mainWindow.once('ready-to-show', () => { if (!process.env.AIHTML_BOOT_CHECK) mainWindow.show(); });
  mainWindow.loadFile(UI_INDEX);
  if (process.env.AIHTML_BOOT_CHECK) {
    mainWindow.webContents.once('did-finish-load', () => setTimeout(() => app.exit(0), 400));
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// ---- View source & DevTools ----------------------------------------------

// Ask the renderer to show its own dark-themed source viewer (Chromium's native
// view-source: renderer is inert and can't be themed).
function viewSource() {
  mainWindow?.webContents.send('menu:view-source');
}

// Native right-click menu on the page, like a real browser: navigation, copy,
// View Page Source, and Inspect Element (opens DevTools focused on the node).
function attachContextMenu(wc) {
  wc.on('context-menu', (_e, params) => {
    const nav = wc.navigationHistory;
    const template = [
      { label: 'Back', enabled: nav.canGoBack(), click: () => nav.goBack() },
      { label: 'Forward', enabled: nav.canGoForward(), click: () => nav.goForward() },
      { label: 'Reload', click: () => wc.reload() },
      { type: 'separator' },
    ];
    if (params.selectionText) template.push({ role: 'copy' }, { type: 'separator' });
    template.push(
      { label: 'View Page Source', click: viewSource },
      { label: 'Inspect Element', click: () => wc.inspectElement(params.x, params.y) },
    );
    Menu.buildFromTemplate(template).popup();
  });
}

// Application menu with standard roles plus a Develop submenu (⌘U / ⌥⌘I).
function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => send('menu:new-tab') },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => send('menu:close-tab') },
        { type: 'separator' },
        { role: isMac ? 'close' : 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Reload Page', accelerator: 'CmdOrCtrl+R', click: () => send('menu:reload') },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Develop',
      submenu: [
        { label: 'View Page Source', accelerator: 'CmdOrCtrl+U', click: viewSource },
        { label: 'Toggle DevTools (Page)', accelerator: isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', click: () => send('menu:devtools') },
        { label: 'Toggle DevTools (Browser UI)', accelerator: isMac ? 'Alt+Cmd+J' : 'Ctrl+Shift+J', click: () => mainWindow?.webContents.toggleDevTools() },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() !== 'webview') return;
  attachContextMenu(wc);
  // Links that would open a new window/tab (target=_blank, window.open) become a
  // new browser tab instead of a separate OS window.
  wc.setWindowOpenHandler(({ url }) => {
    send('menu:new-tab-url', url);
    return { action: 'deny' };
  });
});

// ---- Generation -----------------------------------------------------------

ipcMain.handle('aihtml:generate', async (_evt, { requestId, ...payload }) => {
  const chosen = pickBackend(store);
  if (chosen.error) return { ok: false, error: chosen.error };

  const ctrl = new AbortController();
  if (requestId != null) inflight.set(requestId, ctrl);
  try {
    return await generate({ payload, backend: chosen.backend, cache, signal: ctrl.signal });
  } catch (e) {
    if (e.name === 'AbortError') return { ok: false, error: { code: 'ABORTED', message: 'Cancelled by navigation.' } };
    return { ok: false, error: { code: e.code ?? 'GENERATION', message: e.message } };
  } finally {
    if (requestId != null) inflight.delete(requestId);
  }
});

ipcMain.on('aihtml:abort', (_evt, { requestId }) => {
  inflight.get(requestId)?.abort();
  inflight.delete(requestId);
});

// ---- Navigation (per active tab, via navigationHistory — non-deprecated) ----

function guestById(id) { try { return webContents.fromId(id); } catch { return null; } }

ipcMain.handle('nav:state', (_e, id) => {
  const nav = guestById(id)?.navigationHistory;
  return nav ? { back: nav.canGoBack(), forward: nav.canGoForward() } : { back: false, forward: false };
});
ipcMain.on('nav:back', (_e, id) => guestById(id)?.navigationHistory.goBack());
ipcMain.on('nav:forward', (_e, id) => guestById(id)?.navigationHistory.goForward());

// ---- Settings & status ----------------------------------------------------

ipcMain.handle('settings:get', () => store.all());
ipcMain.handle('settings:set', (_evt, partial) => store.patch(partial));
ipcMain.handle('status:get', () => statusReport(store));
ipcMain.handle('paths:contentPreload', () => CONTENT_PRELOAD);

ipcMain.handle('cache:clear', async (_evt, { pageURL }) => {
  const removed = await cache.removeByPageURL(pageURL);
  return { ok: true, removed };
});

// Raw page source for the (dark-themed) source viewer. Chromium's native
// view-source: renderer is inert — neither insertCSS nor executeJavaScript reach
// it — so we fetch the source ourselves and render our own themed view.
ipcMain.handle('page:source', async (_evt, { url }) => {
  try {
    let u = url.startsWith('view-source:') ? url.slice('view-source:'.length) : url;
    if (u.startsWith('file://')) {
      return { ok: true, url: u, source: await fs.promises.readFile(fileURLToPath(u), 'utf8') };
    }
    if (/^https?:\/\//i.test(u)) {
      const resp = await fetch(u);
      return { ok: true, url: u, source: await resp.text() };
    }
    return { ok: false, error: 'Cannot view source of this URL: ' + u };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ---- Local model download / delete ---------------------------------------

ipcMain.handle('local:download', async (_evt, { modelId }) => {
  const model = findModel(modelId);
  if (!model) return { ok: false, error: { code: 'UNKNOWN_MODEL', message: 'Unknown model: ' + modelId } };
  if (downloads.has(modelId)) return { ok: false, error: { code: 'BUSY', message: 'Already downloading.' } };

  const ctrl = new AbortController();
  downloads.set(modelId, ctrl);
  send('local:download:progress', { modelId, received: 0, total: model.approxSizeMB * 1024 * 1024, status: 'downloading' });
  try {
    const modelPath = await downloadModel(
      model,
      modelsDir,
      ({ received, total }) => send('local:download:progress', { modelId, received, total, status: 'downloading' }),
      ctrl.signal,
    );
    store.setInstalledModel(modelId, modelPath);
    if (!store.get('localModelId')) store.patch({ localModelId: modelId });
    send('local:download:progress', { modelId, status: 'done' });
    return { ok: true, modelPath };
  } catch (e) {
    const status = e.name === 'AbortError' ? 'cancelled' : 'error';
    send('local:download:progress', { modelId, status, message: e.message });
    return { ok: false, error: { code: e.code ?? 'DOWNLOAD', message: e.message } };
  } finally {
    downloads.delete(modelId);
  }
});

ipcMain.on('local:download:cancel', (_evt, { modelId }) => {
  downloads.get(modelId)?.abort();
});

ipcMain.handle('local:delete', async (_evt, { modelId }) => {
  const p = store.all().installedModels[modelId];
  if (p) { try { await fs.promises.rm(p, { force: true }); } catch { /* best effort */ } }
  store.removeInstalledModel(modelId);
  return { ok: true };
});

// ---- App lifecycle --------------------------------------------------------

app.whenReady().then(() => {
  const userData = app.getPath('userData');
  modelsDir = path.join(userData, 'models');
  fs.mkdirSync(modelsDir, { recursive: true });
  store = new SettingsStore(path.join(userData, 'settings.json'));
  cache = new GenerationCache(new FileStorageArea(path.join(userData, 'cache.json')));

  // Let the built-in Gatekeeper of the guest sites work normally, but allow the
  // webview to load anything (this is a browser). Deny extra permission prompts
  // by default — the aihtml pipeline never needs camera/mic/geolocation.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  buildAppMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
