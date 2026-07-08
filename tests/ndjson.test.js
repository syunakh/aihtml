import { describe, it, expect } from 'vitest';
import { parseOllamaLines } from '../src/main/ndjson.js';

describe('parseOllamaLines', () => {
  it('accumulates content and returns the incomplete trailing line as rest', () => {
    const buf = '{"message":{"content":"<p>"}}\n{"message":{"content":"x"}}\n{"messa';
    const { events, rest } = parseOllamaLines(buf);
    expect(events.map((e) => e.content)).toEqual(['<p>', 'x']);
    expect(rest).toBe('{"messa');
  });
  it('flags done_reason length', () => {
    const { events } = parseOllamaLines('{"message":{"content":"y"},"done":true,"done_reason":"length"}\n');
    expect(events[0].doneReason).toBe('length');
  });
  it('throws on an error line', () => {
    expect(() => parseOllamaLines('{"error":"boom"}\n')).toThrow('boom');
  });
});
