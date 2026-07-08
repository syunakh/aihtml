import { describe, it, expect } from 'vitest';
import { normalizePageHTML, truncateMiddle, buildUserMessage, SYSTEM_PROMPT } from '../src/shared/prompt-builder.js';

describe('normalizePageHTML', () => {
  it('collapses whitespace runs and trims', () => {
    expect(normalizePageHTML('  a\n\t  b   ')).toBe('a b');
  });
});

describe('truncateMiddle', () => {
  it('returns unchanged under the limit', () => {
    expect(truncateMiddle('abc', 10)).toEqual({ text: 'abc', truncated: false });
  });
  it('cuts the middle and flags truncation over the limit', () => {
    const long = 'x'.repeat(1000);
    const { text, truncated } = truncateMiddle(long, 200);
    expect(truncated).toBe(true);
    expect(text).toContain('aihtml:truncated');
    expect(text.length).toBeLessThan(long.length);
  });
});

describe('buildUserMessage', () => {
  it('marks full-page mode and includes prompt + page', () => {
    const msg = buildUserMessage({ prompt: 'make a hero', pageHTML: '<html></html>', isFullPage: true });
    expect(msg).toContain('Mode: full page');
    expect(msg).toContain('make a hero');
    expect(msg).toContain('<html></html>');
  });
  it('marks inline mode', () => {
    expect(buildUserMessage({ prompt: 'p', pageHTML: '', isFullPage: false })).toContain('Mode: inline block');
  });
});

describe('SYSTEM_PROMPT', () => {
  it('forbids markdown fences', () => {
    expect(SYSTEM_PROMPT).toContain('No markdown fences');
  });
});
