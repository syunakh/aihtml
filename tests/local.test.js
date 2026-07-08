import { describe, it, expect, beforeEach } from 'vitest';
import { MODEL_CATALOG, findModel, downloadModel, LocalBackend, _setLib } from '../src/main/backends/local.js';

describe('MODEL_CATALOG / findModel', () => {
  it('every entry has an id, an hf: uri and a size', () => {
    expect(MODEL_CATALOG.length).toBeGreaterThan(0);
    for (const m of MODEL_CATALOG) {
      expect(m.id).toBeTruthy();
      expect(m.uri).toMatch(/^hf:/);
      expect(m.approxSizeMB).toBeGreaterThan(0);
    }
  });
  it('findModel resolves by id, null otherwise', () => {
    expect(findModel(MODEL_CATALOG[0].id).id).toBe(MODEL_CATALOG[0].id);
    expect(findModel('nope')).toBe(null);
  });
});

describe('downloadModel wiring', () => {
  it('passes the model uri + dir to createModelDownloader and maps progress', async () => {
    let captured;
    const progress = [];
    _setLib({
      createModelDownloader: async (opts) => {
        captured = opts;
        opts.onProgress({ totalSize: 100, downloadedSize: 50 });
        return { download: async () => '/models/file.gguf', cancel: async () => {} };
      },
    });
    const p = await downloadModel(MODEL_CATALOG[0], '/models', (x) => progress.push(x));
    expect(p).toBe('/models/file.gguf');
    expect(captured.modelUri).toBe(MODEL_CATALOG[0].uri);
    expect(captured.dirPath).toBe('/models');
    expect(progress).toEqual([{ received: 50, total: 100 }]);
    _setLib(null);
  });
});

describe('LocalBackend.generateHTML', () => {
  let nextMeta;
  beforeEach(() => {
    nextMeta = { responseText: '<p>ok</p>', stopReason: 'stop' };
    _setLib({
      getLlama: async () => ({
        loadModel: async () => ({
          createContext: async () => ({ getSequence: () => ({}), dispose: async () => {} }),
          dispose: async () => {},
        }),
      }),
      LlamaChatSession: class {
        constructor() {}
        async promptWithMeta() { return nextMeta; }
      },
    });
  });

  it('returns { html, truncatedOutput } per the backend contract', async () => {
    const b = new LocalBackend({ modelId: 'x', modelPath: '/m/a.gguf', contextSize: 4096 });
    const out = await b.generateHTML({ system: 's', user: 'u' });
    expect(out).toEqual({ html: '<p>ok</p>', truncatedOutput: false });
    expect('html' in out).toBe(true);
  });

  it('flags truncatedOutput when the model stops on maxTokens', async () => {
    nextMeta = { responseText: 'partial', stopReason: 'maxTokens' };
    const b = new LocalBackend({ modelId: 'y', modelPath: '/m/b.gguf' });
    const out = await b.generateHTML({ system: 's', user: 'u' });
    expect(out.truncatedOutput).toBe(true);
  });
});
