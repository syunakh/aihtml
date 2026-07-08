import fs from 'node:fs';
import path from 'node:path';

const DEFAULTS = {
  backend: 'local',            // 'local' | 'fm' | 'ollama' | 'claude' | 'fake'
  localModelId: null,          // id from local.js MODEL_CATALOG
  fmModel: 'system',           // Apple Foundation Models CLI: 'system' | 'pcc'
  ollamaModel: 'qwen2.5-coder:7b',
  claudeModel: 'claude-opus-4-8',
  claudeApiKey: null,          // stored on local disk only (this machine)
  installedModels: {},         // { [modelId]: absolutePathToGguf }
};

// Plain-JSON settings, persisted under the app's userData directory. Mirrors the
// role chrome.storage.sync/local played in the extension, minus device sync.
export class SettingsStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { ...DEFAULTS, ...this.#load() };
  }

  #load() {
    try {
      return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      return {};
    }
  }

  #persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2));
  }

  all() {
    return { ...this.data };
  }

  get(key) {
    return this.data[key];
  }

  patch(partial) {
    Object.assign(this.data, partial);
    this.#persist();
    return this.all();
  }

  setInstalledModel(modelId, absPath) {
    this.data.installedModels = { ...this.data.installedModels, [modelId]: absPath };
    this.#persist();
  }

  removeInstalledModel(modelId) {
    const next = { ...this.data.installedModels };
    delete next[modelId];
    this.data.installedModels = next;
    if (this.data.localModelId === modelId) this.data.localModelId = null;
    this.#persist();
  }
}
