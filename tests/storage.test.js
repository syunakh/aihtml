import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FileStorageArea } from '../src/main/storage.js';

const tmpFiles = [];
function tmp() {
  const p = path.join(os.tmpdir(), `aihtml-store-${process.pid}-${tmpFiles.length}.json`);
  tmpFiles.push(p);
  return p;
}
afterEach(() => { for (const p of tmpFiles) { try { fs.rmSync(p); } catch {} } tmpFiles.length = 0; });

describe('FileStorageArea', () => {
  it('set/get/remove and persist to disk', async () => {
    const file = tmp();
    const s = new FileStorageArea(file);
    await s.set({ a: 1, b: 2 });
    expect((await s.get('a')).a).toBe(1);
    await s.remove(['a']);
    expect((await s.get('a')).a).toBeUndefined();

    // A fresh instance reads what was persisted.
    const s2 = new FileStorageArea(file);
    expect((await s2.get('b')).b).toBe(2);
  });

  it('returns {} shape for a missing file', async () => {
    const s = new FileStorageArea(tmp());
    expect(await s.get('nope')).toEqual({ nope: undefined });
  });
});
