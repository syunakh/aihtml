import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickBackend } from '../src/main/backends/registry.js';
import { MODEL_CATALOG } from '../src/main/backends/local.js';

// Minimal SettingsStore stand-in.
function fakeStore(overrides) {
  const s = {
    backend: 'local', localModelId: null, fmModel: 'system',
    ollamaModel: 'qwen2.5-coder:7b', claudeModel: 'claude-opus-4-8',
    claudeApiKey: null, installedModels: {},
    ...overrides,
  };
  return { all: () => ({ ...s }), get: (k) => s[k] };
}

const tmpFiles = [];
function tmpGguf() {
  const p = path.join(os.tmpdir(), `aihtml-model-${process.pid}-${tmpFiles.length}.gguf`);
  fs.writeFileSync(p, 'x');
  tmpFiles.push(p);
  return p;
}
afterEach(() => { for (const p of tmpFiles) { try { fs.rmSync(p); } catch {} } tmpFiles.length = 0; });

describe('pickBackend', () => {
  it('fake -> FakeBackend', () => {
    expect(pickBackend(fakeStore({ backend: 'fake' })).backend.id).toBe('fake');
  });
  it('fm -> FMBackend (Apple Foundation Models)', () => {
    const { backend } = pickBackend(fakeStore({ backend: 'fm', fmModel: 'system' }));
    expect(backend.id).toBe('fm');
    expect(backend.modelID).toBe('system');
  });
  it('ollama -> OllamaBackend with the configured model', () => {
    const { backend } = pickBackend(fakeStore({ backend: 'ollama', ollamaModel: 'llama3' }));
    expect(backend.id).toBe('ollama');
    expect(backend.modelID).toBe('llama3');
  });
  it('claude without a key -> NOT_CONFIGURED', () => {
    expect(pickBackend(fakeStore({ backend: 'claude' })).error.code).toBe('NOT_CONFIGURED');
  });
  it('claude with a key -> ClaudeBackend', () => {
    expect(pickBackend(fakeStore({ backend: 'claude', claudeApiKey: 'sk' })).backend.id).toBe('claude');
  });
  it('local without a selected model -> NOT_CONFIGURED', () => {
    expect(pickBackend(fakeStore({ backend: 'local' })).error.code).toBe('NOT_CONFIGURED');
  });
  it('local with a selected-but-missing file -> MODEL_MISSING', () => {
    const id = MODEL_CATALOG[0].id;
    const res = pickBackend(fakeStore({ backend: 'local', localModelId: id, installedModels: { [id]: '/does/not/exist.gguf' } }));
    expect(res.error.code).toBe('MODEL_MISSING');
  });
  it('local with an installed model -> LocalBackend', () => {
    const id = MODEL_CATALOG[0].id;
    const p = tmpGguf();
    const { backend } = pickBackend(fakeStore({ backend: 'local', localModelId: id, installedModels: { [id]: p } }));
    expect(backend.id).toBe('local');
    expect(backend.modelID).toBe(id);
    expect(backend.modelPath).toBe(p);
  });
});
