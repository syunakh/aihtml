import { describe, it, expect } from 'vitest';
import { stripFences, isFullDocument, extractFragmentFromDocument, adaptResult } from '../src/shared/sanitizer.js';

describe('stripFences', () => {
  it('removes ```html fences', () => {
    expect(stripFences('```html\n<p>x</p>\n```')).toBe('<p>x</p>');
  });
  it('leaves unfenced content', () => {
    expect(stripFences('<p>x</p>')).toBe('<p>x</p>');
  });
});

describe('isFullDocument', () => {
  it('detects doctype/html/body', () => {
    expect(isFullDocument('<!DOCTYPE html><html></html>')).toBe(true);
    expect(isFullDocument('<body>x</body>')).toBe(true);
    expect(isFullDocument('<div>x</div>')).toBe(false);
  });
});

describe('extractFragmentFromDocument', () => {
  it('lifts head styles and body content', () => {
    const out = extractFragmentFromDocument('<html><head><style>.a{}</style></head><body><p>x</p></body></html>');
    expect(out).toContain('<style>.a{}</style>');
    expect(out).toContain('<p>x</p>');
  });
});

describe('adaptResult', () => {
  it('wraps a fragment into a document in full-page mode', () => {
    const out = adaptResult('<h1>Hi</h1>', true);
    expect(isFullDocument(out)).toBe(true);
    expect(out).toContain('<h1>Hi</h1>');
  });
  it('extracts a fragment when a full doc is returned for an inline slot', () => {
    const out = adaptResult('<!DOCTYPE html><html><body><p>x</p></body></html>', false);
    expect(out).toBe('<p>x</p>');
  });
  it('passes a fragment through unchanged for an inline slot', () => {
    expect(adaptResult('<div>x</div>', false)).toBe('<div>x</div>');
  });
});
