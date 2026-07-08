# aihtml browser (Chromium / Electron)

A minimal but real Chromium-engine browser (Electron = Chromium + Node) that
understands a new `<aihtml>` tag: a **prompt written inside the tag** that a language
model turns into HTML/JS on the fly. Put an `<aihtml>` block on a page — inline, or as
the whole page — and the browser finds it, sends the prompt **plus the full page HTML**
to a model, and renders the generated markup in place, running any generated `<script>`
in the page.

It runs the model **however you like**, with a bias toward fully local/offline:

- **Apple on-device (`fm`)** — the Foundation Models LLM built into recent macOS.
- **Downloadable local model** — pick a GGUF in Settings, it downloads in-browser and
  runs natively (Metal on Apple Silicon) via `node-llama-cpp`. No server, no key.
- **Ollama**, **Claude API**, and a **Fake** pipeline-test backend are also available.

The generation pipeline (scan → serialize page → generate → sanitize → insert / full-page
swap → cache) is the same, ported onto Electron's main/renderer/preload/IPC model.

## Features

- **`<aihtml>` tag** — a prompt inside any HTML page. The model receives the prompt
  **and the entire page HTML** as context, so it can also wire up existing page
  elements. Two modes, chosen purely by DOM position:
  - **Inline block** — the tag is one element among others; its output replaces the tag.
  - **Full page** — the tag is the only element in `<body>`; the whole document is
    generated and swapped in.
- **Five backends**, switchable in Settings — Apple on-device `fm`, downloadable local
  GGUF, Ollama, Claude API, Fake.
- **In-browser model download** — choose a GGUF model (Qwen2.5-Coder 1.5B/3B, Llama 3.2
  3B), download it with a live progress bar, select/delete it — all from Settings.
- **Tabs** — open (`+` / ⌘T), close (× / middle-click / ⌘W), switch. Each tab is its own
  `<webview>` with independent history; links that open a new window become new tabs.
- **Navigation** — address bar (URL, `localhost`, `file:`, `view-source:`, or a search
  query), back / forward / reload / home, all per-active-tab.
- **View Source** — opens the page's **original** source **in a new tab**, in a dark
  theme with line numbers and **syntax highlighting**.
- **DevTools** — for the page (button, ⌥⌘I, or right-click → Inspect Element) and for the
  browser UI itself.
- **Native right-click context menu** — back/forward/reload, copy, View Page Source,
  Inspect Element.
- **Regenerate & cache** — results are cached (instant reloads); **⚡ Regenerate** forces
  a fresh generation for the current page.
- **Generated JS runs past the page CSP** — via privileged `executeJavaScript`.

## Run

    npm install        # pulls Electron + node-llama-cpp (native, prebuilt for macOS arm64)
    npm start

On first launch you land on a start page. Open **⚙ Settings**, choose a backend
(Apple on-device works with nothing to install on macOS 26+; or download a local model),
then open one of the demos.

> `node-llama-cpp` is an **optional** dependency (only the downloadable-GGUF backend needs
> it). If it fails to install or you skip it, the browser still runs — that backend is
> disabled and Settings shows a notice; use Apple on-device, Ollama, or Claude instead.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| ⌘T | New tab |
| ⌘W | Close tab |
| ⌘R | Reload page |
| ⌘U | View page source (new tab) |
| ⌥⌘I | Toggle DevTools (page) |
| ⌥⌘J | Toggle DevTools (browser UI) |

## Backends

- **Apple on-device (`fm`)** — the Foundation Models model built into recent macOS
  (macOS 26+ with Apple Intelligence). The browser shells out to Apple's `fm` CLI
  (`fm respond`): the page HTML is piped over stdin and the system prompt passed via
  `--instructions`. Nothing to download or install, no server, no key — it's part of the
  OS. Pick **system** (on-device) or **pcc** (Private Cloud Compute) in Settings. The
  on-device model is small (limited context), best for simpler blocks.
- **Local model** — download & run entirely on this machine via `node-llama-cpp`. Models:
  Qwen2.5-Coder 1.5B / 3B, Llama 3.2 3B (GGUF, Q4_K_M, ≈1–2 GB). Downloaded into the app's
  userData `models/` folder; the path is remembered so it loads instantly next time.
- **Ollama** — `http://localhost:11434`. `ollama pull qwen2.5-coder:7b`, then `ollama
  serve`. (From a real browser origin no `OLLAMA_ORIGINS` tweak is needed — requests come
  from the Electron main process, not a `chrome-extension://` origin.)
- **Claude API** — pick a model (Opus 4.8 / Sonnet 5 / Haiku 4.5) and paste your Anthropic
  key in Settings. Stored locally on this machine, sent only to `api.anthropic.com`.
  Billed to your account.
- **Fake** — a deterministic backend that returns fixed HTML with no model. Exercises the
  whole pipeline (scan → insert / full-page swap → run generated JS) offline.

Truncated model output (ran out of tokens) is **not** cached — an error with Retry is
shown instead.

## The `<aihtml>` tag & demos

Two demos ship in `src/ui/demo/` (reachable from the start page):

- **Inline** — a normal page with one `<aihtml>` block; the prompt also wires an existing
  static button, proving generated JS runs against the real page.
- **Full page** — the `<body>` contains only an `<aihtml>` tag; the whole page is generated
  from one prompt.

Full-page mode is decided purely by DOM position (the tag is the sole element of `<body>`),
never by what the model returns. Any `http(s)`/`file:` page you browse to that contains an
`<aihtml>` tag works the same way.

## Examples

Small, copy-pasteable snippets. Save any of them as an `.html` file and open it in the
browser. The prompt is just plain text inside the tag — escape a literal `<` or `&` as
`&lt;` / `&amp;`.

**Inline widget** — the tag's output replaces the tag:

```html
<aihtml>A "Subscribe" card: an email input and a green button, rounded corners,
soft shadow, centered. Inline all CSS.</aihtml>
```

**Read data already on the page** — the model gets the *whole* page, so it can use
surrounding markup:

```html
<ul id="cart">
  <li data-price="9">Pen</li>
  <li data-price="20">Notebook</li>
</ul>
<aihtml>Read the items in #cart and render a checkout summary with the total price.</aihtml>
```

**Wire up an existing element** — generated `<script>` runs against the real DOM:

```html
<button id="theme">Toggle theme</button>
<aihtml>Make the button with id="theme" switch the page between light and dark on click.</aihtml>
```

**Whole page from one prompt** — full-page mode (the tag is the only thing in `<body>`):

```html
<!DOCTYPE html>
<html>
  <body>
    <aihtml>A minimal portfolio page for "Ann Lee, product designer": a header with the
    name, a short about paragraph, a 2-column project grid, and a contact footer.
    Indigo accents, system fonts, generous spacing. Inline all CSS.</aihtml>
  </body>
</html>
```

**Full page with behavior** — like the bundled `src/ui/demo/fullpage.html`:

```html
<!DOCTYPE html>
<html>
  <body>
    <aihtml>A landing page for a productivity app "Flowline": sticky header, a hero with
    "Plan less. Ship more." and two buttons, a 3-column feature grid, and a footer. Add a
    small script so the first button smooth-scrolls to the footer. Inline all CSS and JS.</aihtml>
  </body>
</html>
```

## Tabs

- New tab: the **+** button or **⌘T**. Close: the tab's **×**, middle-click, or **⌘W**.
  Click a tab to switch. Each tab is its own `<webview>` with independent history; hidden
  tabs keep running.
- Links that open a new window (`target="_blank"`, `window.open`) open in a new tab.
- The toolbar (address bar, back/forward/reload, ⚡ Regenerate, Source, DevTools) always
  acts on the active tab.

## View source & DevTools

- **View Source** — the `</> Source` toolbar button, right-click → **View Page Source**,
  or **⌘U**. Opens the page's **original** source **in a new tab** (so for an `<aihtml>`
  page the raw prompt is still in the tag, before generation), rendered in a **dark theme**
  with line numbers and **syntax highlighting** (tags, attributes, values, comments) that
  matches the browser. (Chromium's native `view-source:` renderer is inert — it can't be
  themed — so the browser fetches the source and renders its own viewer.)
- **DevTools** — the `DevTools` toolbar button, **⌥⌘I**, or right-click → **Inspect
  Element** (opens DevTools focused on that node). Menu → Develop also has *Toggle DevTools
  (Page)* and *Toggle DevTools (Browser UI)* for inspecting the browser chrome itself.

## Regenerate & cache

Results are cached by `SHA256(prompt + normalized pageHTML + backendID + modelID +
templateVersion)`. A normal reload is served from cache (instant). The **⚡ Regenerate**
button clears the cache for the current page and reloads, forcing a fresh generation.

## How it works (Electron mapping)

| aihtml mechanism | Chrome extension | This browser (Electron) |
|---|---|---|
| Isolated logic near the page | content script | `src/preload/content.cjs` (webview preload) |
| Hide the raw `<aihtml>` tag | `hide.css` | `<style>` injected by the content preload at document-start |
| Async bridge to the engine | `chrome.runtime.sendMessage` | guest `ipcRenderer.sendToHost` → host renderer → `ipcRenderer.invoke` → main |
| Run generated JS past the page CSP | `chrome.userScripts` (MAIN world) | `webview.executeJavaScript()` (privileged) |
| Full-page render | replace `documentElement` + marker | same, inside the webview |
| Cache | `chrome.storage.local` | JSON file under the app's userData dir |

- **Main process** (`src/main`) owns the backends, the generation pipeline, the SHA-256
  cache, settings, model downloads, the application/context menus, and per-tab navigation.
- **Renderer** (`src/ui`) is the browser chrome: tab strip, toolbar, address bar, one
  `<webview>` per tab, and the Settings drawer with in-browser model download + progress.
- **Preloads** (`src/preload`): `host.cjs` exposes a tiny typed IPC surface to the trusted
  UI; `content.cjs` is the aihtml runtime injected into every browsed page.

## Project layout

```
src/
  main/                 Electron main process (Node)
    main.js             app/window, IPC, menus, per-tab nav, model download
    generation.js       the pipeline: cache → prompt → backend → sanitize → cache
    cache.js            SHA-256 cache key + eviction (GenerationCache)
    storage.js          JSON file store (chrome.storage.local-shaped)
    store.js            settings persistence (SettingsStore)
    ndjson.js           Ollama NDJSON stream parser
    backends/
      registry.js       pickBackend() + statusReport()
      fm.js             Apple Foundation Models CLI (fm respond)
      local.js          node-llama-cpp: model catalog, download, inference
      ollama.js         Ollama /api/chat streaming
      claude.js         Anthropic Messages API
      fake.js           deterministic no-model backend
  shared/               pure, backend-agnostic (also used by the extension)
    sanitizer.js        stripFences / adaptResult (fragment vs full doc)
    prompt-builder.js   system prompt, page normalize/truncate, user message
  preload/
    host.cjs            contextBridge IPC surface for the UI
    content.cjs         aihtml runtime injected into each <webview>
  ui/
    index.html/browser.css/browser.js   tab manager, toolbar, source viewer, settings
    newtab.html         start page
    demo/               inline.html, fullpage.html
scripts/
  smoke.mjs             headless end-to-end test in the real Electron engine
tests/                  vitest unit tests
```

## Tests

    npm test        # vitest — 54 unit tests over the pure/main-process modules
    npm run smoke   # headless end-to-end test in the real Chromium engine

Unit tests cover: sanitizer, prompt builder, cache key + eviction, file storage, NDJSON
stream parsing, the Claude backend contract, the `fm` backend (args/stdin/ANSI/errors/
availability), the generation pipeline (cache hit/miss, truncation, full-page wrapping),
the local-model catalog + download wiring + backend contract, and backend selection.

`smoke.mjs` boots the real app headless and verifies, in the actual Chromium engine: the
inline pipeline (tag replaced, fragment inserted, generated JS runs past the page CSP),
the full-page swap (documentElement replaced + marker + script), DevTools wiring, and
View Source opening in a new dark, syntax-highlighted tab.

## Known limitations (inherited from the concept)

- Generated markup is inserted with `innerHTML` and generated inline JS runs in the page's
  main world bypassing the page CSP. An `<aihtml>` tag inside untrusted user-generated
  content is therefore an escalation surface — this is a prototype; browse trusted pages /
  the bundled demos.
- External `<script src>` from generated HTML is inserted best-effort and may be blocked by
  a strict page CSP.
- Unescaped `<`/`&` in a prompt break tag parsing — escape as `&lt;` / `&amp;`.
- The full-page swap does not create a browser history entry.
- The Claude API key is stored in plaintext in the app's userData `settings.json` (local
  disk). A production build would use the OS keychain.
