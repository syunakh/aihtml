// Deterministic backend for exercising the whole pipeline (scan -> generate ->
// insert / full-page swap) without a model. No network, no external assets.
export class FakeBackend {
  id = 'fake';
  modelID = 'fake-1';
  pageLimit = 100000;

  async generateHTML({ isFullPage }) {
    if (isFullPage) {
      const html = [
        '<!DOCTYPE html><html><head><meta charset="utf-8">',
        '<style>body{font:16px system-ui;margin:0;background:#0f172a;color:#e2e8f0}',
        '.wrap{max-width:720px;margin:8vh auto;padding:32px}h1{color:#818cf8}</style></head>',
        '<body><div class="wrap"><h1>aihtml · fake backend</h1>',
        '<p>This full page was produced by the deterministic FakeBackend, proving the pipeline end to end without any model.</p>',
        '<button id="fk">Click me</button><p id="out"></p>',
        '<script>document.getElementById("fk").addEventListener("click",()=>{document.getElementById("out").textContent="Generated JS ran in the page."})</script>',
        '</div></body></html>',
      ].join('');
      return { html, truncatedOutput: false };
    }
    const html = [
      '<div style="border:1px solid #818cf8;border-radius:10px;padding:16px;font:15px system-ui">',
      '<strong>aihtml · fake fragment</strong>',
      '<p>Inline block generated without a model.</p>',
      '<button id="fk2">Toggle</button><span id="out2"></span>',
      '<script>document.getElementById("fk2").addEventListener("click",()=>{document.getElementById("out2").textContent=" · ok"})</script>',
      '</div>',
    ].join('');
    return { html, truncatedOutput: false };
  }
}
