import { describe, it, expect } from 'vitest';
import { makeCacheKey, GenerationCache } from '../src/main/cache.js';
import { memoryStorage } from './helpers.js';

describe('makeCacheKey', () => {
  it('is deterministic and 64 hex chars', async () => {
    const args = { prompt: 'p', pageHTML: '<a>  x </a>', backendID: 'fake', modelID: 'm' };
    const a = await makeCacheKey(args);
    const b = await makeCacheKey(args);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it('changes with the backend/model', async () => {
    const base = { prompt: 'p', pageHTML: 'x' };
    const a = await makeCacheKey({ ...base, backendID: 'ollama', modelID: 'm1' });
    const b = await makeCacheKey({ ...base, backendID: 'local', modelID: 'm1' });
    expect(a).not.toBe(b);
  });
  it('ignores whitespace-run/edge differences in pageHTML (normalized)', async () => {
    const a = await makeCacheKey({ prompt: 'p', pageHTML: '  <a>   x </a>  ', backendID: 'f', modelID: 'm' });
    const b = await makeCacheKey({ prompt: 'p', pageHTML: '<a> x </a>', backendID: 'f', modelID: 'm' });
    expect(a).toBe(b);
  });
});

describe('GenerationCache', () => {
  it('put then get round-trips', async () => {
    const c = new GenerationCache(memoryStorage());
    await c.put('k1', '<p>x</p>', 'http://a');
    expect(await c.get('k1')).toBe('<p>x</p>');
    expect(await c.get('missing')).toBe(null);
  });

  it('removeByPageURL keeps entries still referenced by another page', async () => {
    const store = memoryStorage();
    const c = new GenerationCache(store);
    await c.put('shared', 'H', 'http://a');
    await c.put('shared', 'H', 'http://b'); // same key referenced by two pages
    await c.put('onlyA', 'A', 'http://a');

    const removed = await c.removeByPageURL('http://a');
    expect(removed).toBe(2);
    expect(await c.get('onlyA')).toBe(null);    // dropped: only page a referenced it
    expect(await c.get('shared')).toBe('H');     // kept: page b still references it
  });
});
