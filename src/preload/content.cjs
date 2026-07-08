// Preload injected into every browsed page (the <webview> guest). This is the
// aihtml runtime: it hides <aihtml> tags, scans them, asks the host to generate
// HTML, and inserts the result. Generated inline JS is run via the host's
// executeJavaScript (privileged, bypasses the page CSP) — the Electron analog of
// the extension's chrome.userScripts MAIN world.
const { ipcRenderer } = require('electron');

const AIHTML_CSS = `
aihtml { display: none !important; }
.aihtml-loading {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 14px; min-height: 140px; padding: 28px; box-sizing: border-box;
  font: 14px/1.4 system-ui, -apple-system, sans-serif; color: #555;
}
.aihtml-loading-full { position: fixed; inset: 0; z-index: 2147483647; min-height: 100vh; background: #ffffff; }
.aihtml-spinner {
  width: 42px; height: 42px; border-radius: 50%;
  border: 4px solid #e6e6e6; border-top-color: #4f46e5;
  animation: aihtml-spin 0.8s linear infinite;
}
@keyframes aihtml-spin { to { transform: rotate(360deg); } }
.aihtml-loading-label { letter-spacing: 0.02em; }
.aihtml-error {
  border: 1px solid #e0b4b4; background: #fff6f6; color: #9f3a38;
  padding: 12px; border-radius: 8px; font: 13px/1.4 system-ui, sans-serif;
}
.aihtml-error button { margin-top: 8px; font: inherit; }
.aihtml-note {
  color: #8a6d3b; background: #fcf8e3; border-radius: 6px; padding: 4px 8px;
  font: 12px/1.3 system-ui, sans-serif; margin-bottom: 6px;
}
`;

// The preload runs at document-start, when documentElement/head may not exist
// yet. Append as soon as the root node appears (else appendChild throws null and
// the whole preload aborts — no scan, no bridge).
function whenRoot(cb) {
  if (document.documentElement) return cb();
  const obs = new MutationObserver(() => {
    if (document.documentElement) { obs.disconnect(); cb(); }
  });
  obs.observe(document, { childList: true });
}

function injectStyle() {
  whenRoot(() => {
    const style = document.createElement('style');
    style.setAttribute('data-aihtml', '');
    style.textContent = AIHTML_CSS;
    (document.head || document.documentElement).appendChild(style);
  });
}

// ---- host bridge (request/response over the guest->host channel) -----------

let seq = 0;
const pending = new Map();
ipcRenderer.on('aihtml:result', (_e, msg) => {
  const resolve = pending.get(msg.id);
  if (resolve) { pending.delete(msg.id); resolve(msg); }
});

function requestGenerate(payload) {
  return new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ipcRenderer.sendToHost('aihtml:generate', { id, ...payload });
  });
}

function execInPage(js) {
  if (js) ipcRenderer.sendToHost('aihtml:exec', { js });
}

// ---- scan library (ported from the extension's scan-lib.js) ----------------

function hasGeneratedMarker(doc) {
  return !!doc.querySelector('meta[name="aihtml-generated"]');
}
function findTags(doc) {
  return [...doc.getElementsByTagName('aihtml')];
}
function isFullPageTag(el) {
  const body = el.ownerDocument.body;
  if (el.parentElement !== body) return false;
  if (body.children.length !== 1) return false;
  for (const n of body.childNodes) {
    if (n.nodeType === 3 && n.textContent.trim() !== '') return false;
  }
  return true;
}
function validateTag(el) {
  return el.children.length > 0 ? 'PARSED_CHILDREN' : null;
}
function serializePage(doc, currentTag) {
  currentTag.setAttribute('data-aihtml-target', '');
  const clone = doc.documentElement.cloneNode(true);
  currentTag.removeAttribute('data-aihtml-target');
  for (const t of clone.querySelectorAll('aihtml')) t.textContent = '';
  return '<!DOCTYPE html>\n' + clone.outerHTML;
}
function stripScriptsFromRoot(rootEl) {
  const inline = [];
  const externalSrcs = [];
  for (const s of rootEl.querySelectorAll('script')) {
    const src = s.getAttribute('src');
    if (src) externalSrcs.push(src);
    else inline.push(s.textContent);
    s.remove();
  }
  return { inlineJS: inline.join('\n;\n'), externalSrcs };
}
function extractScripts(html) {
  const container = document.createElement('div');
  container.innerHTML = html;
  const { inlineJS, externalSrcs } = stripScriptsFromRoot(container);
  return { html: container.innerHTML, inlineJS, externalSrcs };
}

// ---- runtime (ported from the extension's runtime.js) ----------------------

function showLoading(ph, isFullPage) {
  ph.className = isFullPage ? 'aihtml-loading aihtml-loading-full' : 'aihtml-loading';
  ph.textContent = '';
  const spinner = document.createElement('div');
  spinner.className = 'aihtml-spinner';
  const label = document.createElement('div');
  label.className = 'aihtml-loading-label';
  label.textContent = isFullPage ? 'Generating page…' : 'Generating…';
  ph.append(spinner, label);
}

function showError(ph, message, onRetry) {
  ph.className = 'aihtml-error';
  ph.textContent = 'aihtml: ' + message;
  if (onRetry) {
    const btn = document.createElement('button');
    btn.textContent = 'Retry';
    btn.addEventListener('click', onRetry);
    ph.appendChild(btn);
  }
}

function addExternalScripts(srcs) {
  for (const src of srcs) {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    document.body.appendChild(s);
  }
}

function insertFragment(ph, html, pageTruncated) {
  const { html: markup, inlineJS, externalSrcs } = extractScripts(html);
  const wrapper = document.createElement('div');
  if (pageTruncated) {
    const note = document.createElement('div');
    note.className = 'aihtml-note';
    note.textContent = 'The page was truncated when passed to the model — context is incomplete.';
    wrapper.appendChild(note);
  }
  const content = document.createElement('div');
  content.innerHTML = markup;
  wrapper.appendChild(content);
  ph.replaceWith(wrapper);
  addExternalScripts(externalSrcs);
  execInPage(inlineJS);
}

function swapFullPage(html) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  if (!parsed.querySelector('meta[name="aihtml-generated"]')) {
    const m = parsed.createElement('meta');
    m.name = 'aihtml-generated';
    m.content = '1';
    parsed.head.prepend(m);
  }
  const { inlineJS, externalSrcs } = stripScriptsFromRoot(parsed.documentElement);
  document.replaceChild(document.importNode(parsed.documentElement, true), document.documentElement);
  addExternalScripts(externalSrcs);
  execInPage(inlineJS);
}

async function generateInto(ph, payload) {
  const res = await requestGenerate(payload);
  if (!res || !res.ok) {
    showError(ph, res?.error?.message ?? 'No response from the browser.', () => {
      showLoading(ph, payload.isFullPage);
      generateInto(ph, payload);
    });
    return;
  }
  if (payload.isFullPage) { swapFullPage(res.html); return; }
  insertFragment(ph, res.html, res.pageTruncated);
}

function run() {
  if (hasGeneratedMarker(document)) return;
  const tags = findTags(document);
  if (tags.length === 0) return;

  for (const tag of tags) {
    const validationError = validateTag(tag);
    const prompt = tag.textContent.trim();
    const isFullPage = isFullPageTag(tag);
    const pageHTML = serializePage(document, tag);

    const ph = document.createElement('div');
    showLoading(ph, isFullPage);
    tag.replaceWith(ph);

    if (validationError) {
      showError(ph, 'The prompt was parsed into HTML tags: escape < and & (&lt; &amp;) or check that the <aihtml> tag is closed.');
      continue;
    }
    generateInto(ph, { prompt, pageHTML, isFullPage, pageURL: location.href });
  }
}

injectStyle();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', run, { once: true });
} else {
  run();
}
