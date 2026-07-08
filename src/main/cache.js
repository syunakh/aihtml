import { normalizePageHTML, PROMPT_TEMPLATE_VERSION } from '../shared/prompt-builder.js';

export async function makeCacheKey({ prompt, pageHTML, backendID, modelID }) {
  const data = [prompt, normalizePageHTML(pageHTML), backendID, modelID, PROMPT_TEMPLATE_VERSION].join('\n');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const INDEX_KEY = 'aihtml:index';
const entryKey = (key) => 'aihtml:entry:' + key;

export class GenerationCache {
  constructor(storageArea) {
    this.storage = storageArea;
  }

  async get(key) {
    const k = entryKey(key);
    const o = await this.storage.get(k);
    return o[k] ?? null;
  }

  async put(key, html, pageURL) {
    const idx = await this.#index();
    const keys = (idx[pageURL] ??= []);
    if (!keys.includes(key)) keys.push(key);
    await this.storage.set({ [entryKey(key)]: html, [INDEX_KEY]: idx });
  }

  async removeByPageURL(pageURL) {
    const idx = await this.#index();
    const keys = idx[pageURL] ?? [];
    delete idx[pageURL];
    const stillReferenced = new Set(Object.values(idx).flat());
    const toDelete = keys.filter((k) => !stillReferenced.has(k));
    if (toDelete.length) await this.storage.remove(toDelete.map(entryKey));
    await this.storage.set({ [INDEX_KEY]: idx });
    return keys.length;
  }

  async #index() {
    const o = await this.storage.get(INDEX_KEY);
    return o[INDEX_KEY] ?? {};
  }
}
