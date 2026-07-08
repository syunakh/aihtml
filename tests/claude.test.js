import { describe, it, expect, vi, afterEach } from 'vitest';
import { extractClaudeText, classifyClaudeError, retryDelaySeconds, ClaudeBackend } from '../src/main/backends/claude.js';

describe('extractClaudeText', () => {
  it('joins only text blocks', () => {
    const json = { content: [{ type: 'text', text: '<div>' }, { type: 'tool_use', input: {} }, { type: 'text', text: 'x</div>' }], stop_reason: 'end_turn' };
    expect(extractClaudeText(json)).toEqual({ text: '<div>x</div>', truncatedOutput: false });
  });
  it('flags truncation on stop_reason max_tokens', () => {
    expect(extractClaudeText({ content: [{ type: 'text', text: 'p' }], stop_reason: 'max_tokens' })).toEqual({ text: 'p', truncatedOutput: true });
  });
  it('missing content yields empty text', () => {
    expect(extractClaudeText({ stop_reason: 'end_turn' })).toEqual({ text: '', truncatedOutput: false });
  });
});

describe('classifyClaudeError', () => {
  it('401 is terminal auth error', () => {
    expect(classifyClaudeError(401, {})).toMatchObject({ retryable: false, code: 'CLAUDE_AUTH' });
  });
  it('429/529/500 are retryable', () => {
    expect(classifyClaudeError(429, {}).retryable).toBe(true);
    expect(classifyClaudeError(529, {}).retryable).toBe(true);
    expect(classifyClaudeError(500, {}).retryable).toBe(true);
  });
  it('400 is terminal', () => {
    expect(classifyClaudeError(400, {}).retryable).toBe(false);
  });
});

describe('retryDelaySeconds', () => {
  it('honors Retry-After, else exponential backoff capped at 8s', () => {
    expect(retryDelaySeconds('12', 0)).toBe(12);
    expect(retryDelaySeconds(null, 0)).toBe(1);
    expect(retryDelaySeconds(null, 5)).toBe(8);
  });
});

describe('ClaudeBackend.generateHTML return shape', () => {
  afterEach(() => vi.unstubAllGlobals());
  function stubFetch(body) {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => body })));
  }
  it('returns { html, truncatedOutput } (contract), not { text }', async () => {
    stubFetch({ content: [{ type: 'text', text: '<p>x</p>' }], stop_reason: 'end_turn' });
    const out = await new ClaudeBackend('claude-opus-4-8', 'sk-test').generateHTML({ system: 's', user: 'u' });
    expect(out).toEqual({ html: '<p>x</p>', truncatedOutput: false });
    expect('html' in out).toBe(true);
    expect('text' in out).toBe(false);
  });
});
