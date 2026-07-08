'use strict';
const $ = (s) => document.querySelector(s);
const api = window.browserAPI;

const urlInput = $('#url');
const HOME = 'newtab.html';

let PRELOAD = '';
let reqSeq = 0;

// ---- tabs -----------------------------------------------------------------
// Each tab owns its own <webview>; only the active one is visible (the rest keep
// running with display:none). The toolbar always acts on the active tab.
let tabs = [];
let activeId = null;
let tabSeq = 0;

const activeTab = () => tabs.find((t) => t.id === activeId) ?? null;
const guestId = (tab) => { try { return tab.wv.getWebContentsId(); } catch { return null; } };

function createTab(url = HOME, opts = {}) {
  const { activate = true, sourceView = null, title = 'New Tab', display = null } = opts;
  const id = ++tabSeq;
  const wv = document.createElement('webview');
  wv.className = 'tabview hidden';
  wv.setAttribute('preload', PRELOAD);
  wv.setAttribute('allowpopups', '');
  const tab = { id, wv, title, url: display ?? url, loading: false, sourceView, activeRequests: new Set() };
  wireTabWebview(tab);
  $('#views').appendChild(wv);
  wv.setAttribute('src', url);
  tabs.push(tab);
  if (activate) activateTab(id); else renderTabs();
  return tab;
}

function activateTab(id) {
  activeId = id;
  for (const t of tabs) t.wv.classList.toggle('hidden', t.id !== id);
  const tab = activeTab();
  if (!tab) return;
  reflectLoading(tab.loading);
  syncAddressBar(tab);
  setWindowTitle(tab.title);
  updateNav();
  renderTabs();
}

function closeTab(id) {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;
  const [tab] = tabs.splice(idx, 1);
  tab.wv.remove();
  if (tabs.length === 0) { createTab(HOME); return; }
  if (activeId === id) activateTab(tabs[Math.min(idx, tabs.length - 1)].id);
  else renderTabs();
}

function renderTabs() {
  const c = $('#tabs');
  c.replaceChildren();
  for (const tab of tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === activeId ? ' active' : '');
    el.title = tab.title;
    el.addEventListener('click', () => activateTab(tab.id));
    el.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); closeTab(tab.id); } });

    const label = document.createElement('span');
    label.className = 'tab-title';
    label.textContent = (tab.loading ? '· ' : '') + (tab.title || 'New Tab');

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.textContent = '×';
    close.title = 'Close tab';
    close.addEventListener('click', (e) => { e.stopPropagation(); closeTab(tab.id); });

    el.append(label, close);
    c.appendChild(el);
  }
}

function setWindowTitle(t) { document.title = t ? t + ' — aihtml browser' : 'aihtml browser'; }
function reflectLoading(loading) {
  $('#reload').textContent = loading ? '✕' : '⟳';
  $('#reload').title = loading ? 'Stop' : 'Reload';
}
function syncAddressBar(tab) {
  if (document.activeElement === urlInput) return;
  const u = tab.url;
  urlInput.value = (!u || u === HOME || u.endsWith('/' + HOME)) ? '' : u;
}

async function updateNav() {
  const tab = activeTab();
  const id = tab ? guestId(tab) : null;
  const s = id ? await api.navState(id) : { back: false, forward: false };
  $('#back').disabled = !s.back;
  $('#forward').disabled = !s.forward;
}

function wireTabWebview(tab) {
  const wv = tab.wv;
  wv.addEventListener('did-start-loading', () => {
    tab.loading = true;
    for (const rid of tab.activeRequests) api.abort(rid); // stale generations for the old page
    tab.activeRequests.clear();
    if (tab.id === activeId) reflectLoading(true);
    renderTabs();
  });
  wv.addEventListener('did-stop-loading', () => {
    tab.loading = false;
    if (tab.id === activeId) { reflectLoading(false); updateNav(); }
    renderTabs();
  });
  wv.addEventListener('did-navigate', (e) => onNavigated(tab, e));
  wv.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame) onNavigated(tab, e); });
  wv.addEventListener('page-title-updated', (e) => {
    tab.title = e.title || tab.title;
    if (tab.id === activeId) setWindowTitle(tab.title);
    renderTabs();
  });
  wv.addEventListener('ipc-message', (e) => onIpcMessage(tab, e));
}

function onNavigated(tab, e) {
  if (!e.url) return;
  if (!e.url.startsWith('data:text/html')) tab.sourceView = null; // navigated off the source view
  tab.url = (tab.sourceView && e.url.startsWith('data:text/html')) ? 'view-source:' + tab.sourceView.target : e.url;
  if (tab.id === activeId) { syncAddressBar(tab); updateNav(); }
  renderTabs();
}

async function onIpcMessage(tab, e) {
  const wv = tab.wv;
  if (e.channel === 'aihtml:generate') {
    const payload = e.args[0];
    const requestId = ++reqSeq;
    tab.activeRequests.add(requestId);
    let res;
    try {
      res = await api.generate({ requestId, prompt: payload.prompt, pageHTML: payload.pageHTML, isFullPage: payload.isFullPage, pageURL: payload.pageURL });
    } catch (err) {
      res = { ok: false, error: { code: 'BRIDGE', message: String(err) } };
    } finally {
      tab.activeRequests.delete(requestId);
    }
    try { wv.send('aihtml:result', { id: payload.id, ...res }); } catch { /* guest gone */ }
  } else if (e.channel === 'aihtml:exec') {
    // Privileged injection into the guest's main world — bypasses the page CSP,
    // the Electron analog of the extension's chrome.userScripts.
    try { await wv.executeJavaScript(e.args[0].js, true); }
    catch (err) { console.warn('[aihtml] exec failed:', err); }
  }
}

// ---- toast ----------------------------------------------------------------
const toast = document.createElement('div');
toast.id = 'toast';
toast.className = 'hidden';
document.body.appendChild(toast);
let toastTimer = null;
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 4000);
}

// ---- boot -----------------------------------------------------------------
async function boot() {
  PRELOAD = 'file://' + await api.contentPreloadPath();
  wireToolbar();
  wireChrome();
  wireDrawer();
  api.onDownloadProgress(onDownloadProgress);
  createTab(HOME);
}

function normalizeInput(value) {
  const v = value.trim();
  if (!v) return HOME;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) || v.startsWith('file:') || v.startsWith('view-source:')) return v;
  // "looks like a domain / localhost[:port]/path" -> https, else web search
  if (/^localhost(:\d+)?(\/|$)/.test(v) || /^[^\s]+\.[^\s]{2,}(\/|$|:)/.test(v)) return 'https://' + v;
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(v);
}

function wireToolbar() {
  $('#urlform').addEventListener('submit', (e) => {
    e.preventDefault();
    const tab = activeTab();
    tab.sourceView = null;
    tab.wv.setAttribute('src', normalizeInput(urlInput.value));
    urlInput.blur();
  });
  // Back/forward run through main (webContents.navigationHistory) — the <webview>
  // element only exposes the deprecated canGoBack()/goBack().
  $('#back').addEventListener('click', () => { const id = guestId(activeTab()); if (id) api.goBack(id); });
  $('#forward').addEventListener('click', () => { const id = guestId(activeTab()); if (id) api.goForward(id); });
  $('#reload').addEventListener('click', () => { const t = activeTab(); t.loading ? t.wv.stop() : t.wv.reload(); });
  $('#home').addEventListener('click', () => { const t = activeTab(); t.sourceView = null; t.wv.setAttribute('src', HOME); });
  $('#regen').addEventListener('click', async () => {
    const wv = activeTab().wv;
    const { removed } = await api.clearCache(wv.getURL());
    showToast(removed ? `Cleared ${removed} cached generation(s) — regenerating…` : 'Nothing cached for this page — reloading…');
    wv.reload();
  });
  $('#viewsource').addEventListener('click', showSource);
  $('#devtools').addEventListener('click', toggleDevtools);
}

function toggleDevtools() {
  const wv = activeTab().wv;
  if (wv.isDevToolsOpened()) wv.closeDevTools();
  else wv.openDevTools();
}

function wireChrome() {
  $('#newtab').addEventListener('click', () => createTab(HOME));
  api.onViewSource(showSource);     // ⌘U / context menu → View Page Source
  api.onDevtools(toggleDevtools);   // ⌥⌘I
  api.onReload(() => activeTab().wv.reload());
  api.onNewTab(() => createTab(HOME));           // ⌘T
  api.onCloseTab(() => closeTab(activeId));       // ⌘W
  api.onNewTabUrl((url) => createTab(url));        // links that open a new window
}

// ---- Source viewer (opens in a NEW tab) -----------------------------------
// Chromium's native view-source: renderer is inert (no injected CSS/JS), so we
// fetch the raw source ourselves and render our own dark, highlighted page.
async function showSource() {
  const tab = activeTab();
  if (tab.sourceView) { showToast('This tab is already a source view.'); return; }
  const real = tab.wv.getURL();
  const target = real.startsWith('view-source:') ? real.slice('view-source:'.length) : real;
  if (!target || target.startsWith('data:')) { showToast('Nothing to view source for.'); return; }
  const res = await api.getSource(target);
  if (!res || !res.ok) { showToast('View source failed: ' + (res?.error ?? 'unknown')); return; }
  const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(buildSourceHTML(res.source, target));
  createTab(dataUrl, {
    activate: true,
    sourceView: { target },
    title: 'Source of ' + target.replace(/[?#].*$/, '').replace(/^.*\//, ''),
    display: 'view-source:' + target,
  });
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Minimal HTML tokenizer for source highlighting. Returns [{t, c}] where c is a
// CSS class or null. Highlighting is cosmetic — every token's text is escaped
// before it reaches the DOM, so a misparse can never inject markup.
function tokenizeTag(tag, push) {
  const name = tag.match(/^<\/?\s*[a-zA-Z][\w:-]*/);
  if (!name) { push(tag, 'c-tag'); return; }
  push(name[0], 'c-tag');
  const rest = tag.slice(name[0].length);
  const partRe = /"[^"]*"|'[^']*'|[a-zA-Z_:][\w:.-]*|\/?>|=|\s+|[^\s]/g;
  let m, afterEq = false;
  while ((m = partRe.exec(rest))) {
    const p = m[0];
    if (p[0] === '"' || p[0] === "'") { push(p, 'c-val'); afterEq = false; }
    else if (p === '>' || p === '/>') { push(p, 'c-tag'); afterEq = false; }
    else if (p === '=') { push(p, null); afterEq = true; }
    else if (/^\s+$/.test(p)) { push(p, null); }               // keep afterEq across spaces
    else if (/^[a-zA-Z_:]/.test(p)) { push(p, afterEq ? 'c-val' : 'c-attr'); afterEq = false; }
    else { push(p, null); afterEq = false; }
  }
}

function tokenizeHTML(src) {
  const tokens = [];
  const push = (t, c) => { if (t) tokens.push({ t, c }); };
  let i = 0;
  const n = src.length;
  while (i < n) {
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      const j = end === -1 ? n : end + 3;
      push(src.slice(i, j), 'c-comment'); i = j;
    } else if (src[i] === '<' && (src[i + 1] === '!' || src[i + 1] === '?')) {
      const end = src.indexOf('>', i);
      const j = end === -1 ? n : end + 1;
      push(src.slice(i, j), 'c-doctype'); i = j;
    } else if (src[i] === '<' && /[a-zA-Z/]/.test(src[i + 1] || '')) {
      const end = src.indexOf('>', i);
      const j = end === -1 ? n : end + 1;
      tokenizeTag(src.slice(i, j), push); i = j;
    } else {
      const next = src.indexOf('<', i + 1);
      const j = next === -1 ? n : next;
      push(src.slice(i, j), null); i = j;
    }
  }
  return tokens;
}

// Render tokens into per-line HTML, splitting tokens on newlines so every <li>
// contains only complete <span>s (a span never straddles a line boundary).
function highlightToLines(source) {
  const tokens = tokenizeHTML(source.replace(/\r\n?/g, '\n'));
  const lines = [];
  let cur = '';
  for (const tok of tokens) {
    const segs = tok.t.split('\n');
    for (let k = 0; k < segs.length; k++) {
      if (k > 0) { lines.push(cur); cur = ''; }
      const esc = escapeHtml(segs[k]);
      if (esc) cur += tok.c ? `<span class="${tok.c}">${esc}</span>` : esc;
    }
  }
  lines.push(cur);
  return lines;
}

function buildSourceHTML(source, target) {
  const items = highlightToLines(source).map((l) => `<li>${l || '&nbsp;'}</li>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Source of ${escapeHtml(target)}</title><style>
    :root{color-scheme:dark}
    *{box-sizing:border-box}
    body{margin:0;background:#0f172a;color:#e2e8f0;font:13px/1.7 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
    header{position:sticky;top:0;background:#1e293b;border-bottom:1px solid #334155;color:#93c5fd;
      padding:9px 16px;font:12px/1.4 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    ol{margin:0;padding:10px 0;counter-reset:l;min-width:max-content}
    li{list-style:none;counter-increment:l;white-space:pre;padding:0 24px 0 68px;position:relative}
    li::before{content:counter(l);position:absolute;left:0;width:52px;text-align:right;color:#475569;
      user-select:none;-webkit-user-select:none}
    li:hover{background:#172033}
    ::selection{background:#334155}
    .c-tag{color:#7dd3fc}
    .c-attr{color:#c4b5fd}
    .c-val{color:#fca5a5}
    .c-comment{color:#64748b;font-style:italic}
    .c-doctype{color:#64748b}
  </style></head><body><header>view-source: ${escapeHtml(target)}</header><ol>${items}</ol></body></html>`;
}

// ---- settings drawer ------------------------------------------------------
function wireDrawer() {
  $('#settings-btn').addEventListener('click', openDrawer);
  $('#drawer-close').addEventListener('click', closeDrawer);
  $('#drawer').addEventListener('click', (e) => { if (e.target.id === 'drawer') closeDrawer(); });

  for (const r of document.querySelectorAll('input[name=backend]')) {
    r.addEventListener('change', () => api.setSettings({ backend: r.value }));
  }
  $('#fm-model').addEventListener('change', (e) => api.setSettings({ fmModel: e.target.value }));
  $('#ollama-model').addEventListener('change', (e) => api.setSettings({ ollamaModel: e.target.value.trim() || 'qwen2.5-coder:7b' }));
  $('#claude-model').addEventListener('change', (e) => api.setSettings({ claudeModel: e.target.value }));
  $('#claude-key').addEventListener('change', (e) => api.setSettings({ claudeApiKey: e.target.value.trim() || null }));
}

function openDrawer() { $('#drawer').classList.remove('hidden'); refreshSettings(); }
function closeDrawer() { $('#drawer').classList.add('hidden'); }

async function refreshSettings() {
  const st = await api.getStatus();
  const s = st.settings;

  for (const r of document.querySelectorAll('input[name=backend]')) r.checked = r.value === s.backend;

  $('#local-unsupported').classList.toggle('hidden', st.localSupport);
  renderModels(st.localModels, s.localModelId, st.localSupport);

  const fm = st.fm ?? { available: false };
  const fms = $('#fm-status');
  fms.textContent = fm.available ? 'model available' : 'unavailable (needs macOS 26+ / Apple Intelligence)';
  fms.className = 'status ' + (fm.available ? 'ok' : 'bad');
  $('#fm-model').value = s.fmModel ?? 'system';

  const os = $('#ollama-status');
  os.textContent = st.ollama.ok ? 'running' : (st.ollama.message ?? 'unavailable');
  os.className = 'status ' + (st.ollama.ok ? 'ok' : 'bad');
  const dl = $('#ollama-models');
  dl.replaceChildren();
  for (const m of st.ollama.models ?? []) { const o = document.createElement('option'); o.value = m; dl.appendChild(o); }
  $('#ollama-model').value = s.ollamaModel ?? '';

  const cs = $('#claude-status');
  cs.textContent = st.claude.hasKey ? 'API key set' : 'no API key';
  cs.className = 'status ' + (st.claude.hasKey ? 'ok' : 'bad');
  $('#claude-model').value = s.claudeModel ?? 'claude-opus-4-8';
  if (document.activeElement !== $('#claude-key')) $('#claude-key').value = s.claudeApiKey ?? '';
}

function fmtSize(mb) { return mb >= 1000 ? (mb / 1024).toFixed(1) + ' GB' : mb + ' MB'; }

function renderModels(models, localModelId, supported) {
  const list = $('#model-list');
  list.replaceChildren();
  for (const m of models) {
    const row = document.createElement('div');
    row.className = 'model';
    row.dataset.model = m.id;

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'localModel';
    radio.checked = m.id === localModelId;
    radio.disabled = !m.installed;
    radio.title = m.installed ? 'Use this model' : 'Download first';
    radio.addEventListener('change', () => api.setSettings({ localModelId: m.id }));

    const meta = document.createElement('div');
    meta.className = 'meta';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = m.label;
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = `${fmtSize(m.approxSizeMB)} · ${m.note}` + (m.installed ? ' · installed' : '');
    meta.append(name, sub);

    const action = document.createElement('button');
    if (m.installed) {
      action.textContent = 'Delete';
      action.className = 'ghost';
      action.addEventListener('click', async () => { await api.deleteModel(m.id); refreshSettings(); });
    } else {
      action.textContent = 'Download';
      action.disabled = !supported;
      action.addEventListener('click', () => startDownload(m, row, action));
    }

    row.append(radio, meta, action);
    list.appendChild(row);
  }
}

function startDownload(model, row, button) {
  button.disabled = true;
  button.textContent = 'Starting…';
  const wrap = document.createElement('div');
  wrap.className = 'dl-wrap';
  wrap.innerHTML = '<div class="progress"><i></i></div><div class="dl-label">Preparing…</div>';
  row.replaceChild(wrap, button);

  const cancel = document.createElement('button');
  cancel.textContent = 'Cancel';
  cancel.className = 'ghost';
  cancel.addEventListener('click', () => api.cancelDownload(model.id));
  row.appendChild(cancel);

  api.downloadModel(model.id).then((res) => {
    if (res && res.ok) showToast(`${model.label} downloaded.`);
    else if (res && res.error) showToast('Download failed: ' + res.error.message);
    refreshSettings();
  });
}

function onDownloadProgress(p) {
  const row = document.querySelector(`.model[data-model="${cssEscape(p.modelId)}"]`);
  if (!row) return;
  const bar = row.querySelector('.progress > i');
  const label = row.querySelector('.dl-label');
  if (p.status === 'downloading' && bar && p.total) {
    const pct = Math.min(100, Math.round((p.received / p.total) * 100));
    bar.style.width = pct + '%';
    if (label) label.textContent = `${pct}% · ${fmtSize(Math.round(p.received / 1048576))} / ${fmtSize(Math.round(p.total / 1048576))}`;
  } else if (p.status === 'done') {
    if (bar) bar.style.width = '100%';
    if (label) label.textContent = 'Done';
  } else if (p.status === 'cancelled') {
    showToast('Download cancelled.');
  } else if (p.status === 'error') {
    showToast('Download error: ' + (p.message ?? 'unknown'));
  }
}

function cssEscape(s) { return String(s).replace(/["\\]/g, '\\$&'); }

boot();
