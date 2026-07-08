import { parseOllamaLines } from '../ndjson.js';

const BASE = 'http://localhost:11434';

function err(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

export class OllamaBackend {
  id = 'ollama';
  pageLimit = 12000;

  constructor(model) {
    this.modelID = model;
  }

  async generateHTML({ system, user, signal }) {
    let resp;
    try {
      resp = await fetch(BASE + '/api/chat', {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.modelID,
          stream: true,
          keep_alive: '30m',
          options: { num_ctx: 16384, num_predict: 8192 },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw err('OLLAMA_NOT_RUNNING', 'Ollama is not running (localhost:11434). Start it with: ollama serve');
    }
    if (resp.status === 404) {
      const j = await resp.json().catch(() => ({}));
      if (j.error) throw err('OLLAMA_MODEL_MISSING', `Model "${this.modelID}" is not installed. Run: ollama pull ${this.modelID}`);
      throw err('OLLAMA_HTTP', 'HTTP 404');
    }
    if (!resp.ok) throw err('OLLAMA_HTTP', 'Ollama HTTP ' + resp.status);

    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let restBuf = '';
    let content = '';
    let doneReason = null;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const { events, rest } = parseOllamaLines(restBuf + dec.decode(value, { stream: true }));
      restBuf = rest;
      for (const ev of events) {
        content += ev.content;
        if (ev.doneReason) doneReason = ev.doneReason;
      }
    }
    return { html: content, truncatedOutput: doneReason === 'length' };
  }

  async health() {
    try {
      const r = await fetch(BASE + '/api/version', { signal: AbortSignal.timeout(2500) });
      return r.ok ? { ok: true } : { ok: false, message: 'HTTP ' + r.status };
    } catch {
      return { ok: false, message: 'Ollama is not running' };
    }
  }

  async listModels() {
    const r = await fetch(BASE + '/api/tags', { signal: AbortSignal.timeout(2500) });
    const j = await r.json();
    return (j.models ?? []).map((m) => m.name.replace(/:latest$/, ''));
  }
}
