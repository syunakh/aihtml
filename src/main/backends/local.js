import path from 'node:path';
import fs from 'node:fs';

// Curated, small GGUF models that download straight into the browser and run
// natively (Metal on Apple Silicon) via node-llama-cpp. No Ollama, no API key.
export const MODEL_CATALOG = [
  {
    id: 'qwen2.5-coder-1.5b',
    label: 'Qwen2.5 Coder 1.5B · Instruct (Q4_K_M)',
    uri: 'hf:Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF:Q4_K_M',
    approxSizeMB: 1120,
    contextSize: 8192,
    note: 'Smallest & fastest. Good for simple layouts.',
  },
  {
    id: 'qwen2.5-coder-3b',
    label: 'Qwen2.5 Coder 3B · Instruct (Q4_K_M)',
    uri: 'hf:Qwen/Qwen2.5-Coder-3B-Instruct-GGUF:Q4_K_M',
    approxSizeMB: 1930,
    contextSize: 8192,
    note: 'Better quality, still fast on Apple Silicon.',
  },
  {
    id: 'llama-3.2-3b',
    label: 'Llama 3.2 3B · Instruct (Q4_K_M)',
    uri: 'hf:bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M',
    approxSizeMB: 2020,
    contextSize: 8192,
    note: 'General-purpose alternative.',
  },
];

export function findModel(id) {
  return MODEL_CATALOG.find((m) => m.id === id) ?? null;
}

// node-llama-cpp is an optional native dependency: import it lazily so the app
// and the unit tests run even when it is absent. The loader is injectable so
// tests can supply a fake without touching the real module.
let _lib = null;
export function _setLib(fnOrModule) { _lib = fnOrModule; }
async function lib() {
  if (_lib) return _lib;
  try {
    _lib = await import('node-llama-cpp');
    return _lib;
  } catch {
    const err = new Error('Local model support is not installed. Run `npm install` inside chromium-browser/ — it pulls node-llama-cpp (native, prebuilt for Apple Silicon).');
    err.code = 'LOCAL_UNAVAILABLE';
    throw err;
  }
}

export function isModelSupportInstalled() {
  try {
    return fs.existsSync(path.join(process.cwd(), 'node_modules', 'node-llama-cpp'));
  } catch {
    return false;
  }
}

// Downloads the GGUF into dirPath. Returns the absolute file path so the caller
// can record it (the on-disk filename is chosen by node-llama-cpp from the URI).
export async function downloadModel(model, dirPath, onProgress, signal) {
  const { createModelDownloader } = await lib();
  const downloader = await createModelDownloader({
    modelUri: model.uri,
    dirPath,
    deleteTempFileOnCancel: true,
    onProgress: ({ totalSize, downloadedSize }) => {
      onProgress?.({
        received: downloadedSize ?? 0,
        total: totalSize ?? model.approxSizeMB * 1024 * 1024,
      });
    },
  });
  if (signal) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    signal.addEventListener('abort', () => downloader.cancel().catch(() => {}), { once: true });
  }
  return downloader.download();
}

// Keep one loaded model in memory across generations (loading is the expensive
// step); swap only when the selected model file changes.
let _llama = null;
let _model = null;
let _modelPath = null;
async function loadedModel(nlc, modelPath) {
  if (!_llama) _llama = await nlc.getLlama();
  if (_modelPath !== modelPath) {
    if (_model) await _model.dispose();
    _model = await _llama.loadModel({ modelPath });
    _modelPath = modelPath;
  }
  return _model;
}

export class LocalBackend {
  id = 'local';
  pageLimit = 8000;

  constructor({ modelId, modelPath, contextSize }) {
    this.modelID = modelId;
    this.modelPath = modelPath;
    this.contextSize = contextSize ?? 8192;
  }

  async generateHTML({ system, user, signal }) {
    const nlc = await lib();
    const model = await loadedModel(nlc, this.modelPath);
    const context = await model.createContext({ contextSize: this.contextSize });
    try {
      const session = new nlc.LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt: system,
      });
      const res = await session.promptWithMeta(user, {
        maxTokens: 4096,
        temperature: 0.4,
        signal,
      });
      return {
        html: res.responseText ?? '',
        truncatedOutput: res.stopReason === 'maxTokens',
      };
    } finally {
      await context.dispose();
    }
  }
}
