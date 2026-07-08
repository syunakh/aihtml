import { adaptResult } from '../shared/sanitizer.js';
import { SYSTEM_PROMPT, buildUserMessage, truncateMiddle } from '../shared/prompt-builder.js';
import { makeCacheKey } from './cache.js';

// The pipeline, backend-agnostic: cache lookup -> prompt build (with a soft
// middle-truncate to the backend's page limit) -> generate -> sanitize -> cache.
// Mirrors the extension's service-worker handleGenerate.
export async function generate({ payload, backend, cache, signal }) {
  const key = await makeCacheKey({
    prompt: payload.prompt,
    pageHTML: payload.pageHTML,
    backendID: backend.id,
    modelID: backend.modelID,
  });

  const cached = await cache.get(key);
  if (cached !== null) {
    return { ok: true, html: cached, pageTruncated: false, isFullPage: payload.isFullPage, fromCache: true };
  }

  const { text: limitedHTML, truncated: pageTruncated } = truncateMiddle(payload.pageHTML, backend.pageLimit);
  const user = buildUserMessage({ prompt: payload.prompt, pageHTML: limitedHTML, isFullPage: payload.isFullPage });

  const { html, truncatedOutput } = await backend.generateHTML({
    system: SYSTEM_PROMPT,
    user,
    isFullPage: payload.isFullPage,
    signal,
  });

  if (truncatedOutput) {
    return { ok: false, error: { code: 'TRUNCATED', message: 'The model ran out of output tokens. Retry or simplify the prompt.' } };
  }

  const adapted = adaptResult(html, payload.isFullPage);
  await cache.put(key, adapted, payload.pageURL);
  return { ok: true, html: adapted, pageTruncated, isFullPage: payload.isFullPage, fromCache: false };
}
