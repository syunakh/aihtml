import fs from 'node:fs';
import path from 'node:path';

// A tiny persistent key/value area with the subset of the chrome.storage.local
// contract that GenerationCache relies on: get(key), set(obj), remove(keys).
// Backed by a single JSON file, kept in memory, written after each mutation.
export class FileStorageArea {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = this.#load();
    this.chain = Promise.resolve();
  }

  #load() {
    try {
      return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      return {};
    }
  }

  #persist() {
    // Serialize writes so concurrent set/remove calls never interleave a
    // half-written file. Atomic replace via a temp file.
    const snapshot = JSON.stringify(this.data);
    this.chain = this.chain.then(async () => {
      await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
      const tmp = this.filePath + '.tmp';
      await fs.promises.writeFile(tmp, snapshot);
      await fs.promises.rename(tmp, this.filePath);
    }).catch(() => {});
    return this.chain;
  }

  async get(key) {
    return { [key]: this.data[key] };
  }

  async set(obj) {
    Object.assign(this.data, obj);
    await this.#persist();
  }

  async remove(keys) {
    for (const k of keys) delete this.data[k];
    await this.#persist();
  }
}
