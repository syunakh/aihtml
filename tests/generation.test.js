import { describe, it, expect } from 'vitest';
import { generate } from '../src/main/generation.js';
import { GenerationCache } from '../src/main/cache.js';
import { memoryStorage } from './helpers.js';

function fakeBackend(overrides = {}) {
  return {
    id: 'test',
    modelID: 'm1',
    pageLimit: 100000,
    calls: 0,
    async generateHTML() {
      this.calls++;
      return overrides.result ?? { html: '<div>gen</div>', truncatedOutput: false };
    },
  };
}

const payload = { prompt: 'p', pageHTML: '<html><body>x</body></html>', isFullPage: false, pageURL: 'http://a' };

describe('generate', () => {
  it('generates on a cache miss and serves the cache on a hit', async () => {
    const cache = new GenerationCache(memoryStorage());
    const backend = fakeBackend();

    const first = await generate({ payload, backend, cache });
    expect(first).toMatchObject({ ok: true, fromCache: false, html: '<div>gen</div>' });
    expect(backend.calls).toBe(1);

    const second = await generate({ payload, backend, cache });
    expect(second).toMatchObject({ ok: true, fromCache: true, html: '<div>gen</div>' });
    expect(backend.calls).toBe(1); // not called again
  });

  it('reports TRUNCATED without caching', async () => {
    const cache = new GenerationCache(memoryStorage());
    const backend = fakeBackend({ result: { html: 'partial', truncatedOutput: true } });
    const res = await generate({ payload, backend, cache });
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe('TRUNCATED');

    // A follow-up still calls the backend (nothing was cached).
    await generate({ payload, backend, cache }).catch(() => {});
    expect(backend.calls).toBe(2);
  });

  it('wraps a fragment into a full document in full-page mode', async () => {
    const cache = new GenerationCache(memoryStorage());
    const backend = fakeBackend({ result: { html: '<h1>Hi</h1>', truncatedOutput: false } });
    const res = await generate({ payload: { ...payload, isFullPage: true }, backend, cache });
    expect(res.ok).toBe(true);
    expect(res.html).toContain('<body>');
    expect(res.html).toContain('<h1>Hi</h1>');
  });
});
