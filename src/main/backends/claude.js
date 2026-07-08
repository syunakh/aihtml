const BASE = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

function err(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// Anthropic responses carry a typed content-block array; text is the join of
// the "text" blocks (never content[0].text). stop_reason "max_tokens" means the
// answer was cut off and must not be cached.
export function extractClaudeText(json) {
  const blocks = json.content ?? [];
  const text = blocks
    .filter((b) => b && b.type === 'text')
    .map((b) => b.text)
    .join('');
  return { text, truncatedOutput: json.stop_reason === 'max_tokens' };
}

export function classifyClaudeError(status, body) {
  const apiMsg = body && body.error && body.error.message;
  if (status === 401) return { code: 'CLAUDE_AUTH', message: 'Invalid Claude API key. Check the key in Settings.', retryable: false };
  if (status === 403) return { code: 'CLAUDE_FORBIDDEN', message: apiMsg || 'Your Claude API key lacks access to this model.', retryable: false };
  if (status === 404) return { code: 'CLAUDE_NOT_FOUND', message: apiMsg || 'Claude model not found. Pick a valid model in Settings.', retryable: false };
  if (status === 400) return { code: 'CLAUDE_BAD_REQUEST', message: apiMsg || 'Claude rejected the request (400).', retryable: false };
  if (status === 429) return { code: 'CLAUDE_RATE_LIMIT', message: 'Claude rate limit reached.', retryable: true };
  if (status === 529) return { code: 'CLAUDE_OVERLOADED', message: 'Claude is temporarily overloaded.', retryable: true };
  if (status >= 500) return { code: 'CLAUDE_SERVER', message: 'Claude server error (' + status + ').', retryable: true };
  return { code: 'CLAUDE_HTTP', message: 'Claude HTTP ' + status, retryable: false };
}

export function retryDelaySeconds(header, attempt) {
  const fromHeader = Number(header);
  if (fromHeader > 0) return fromHeader;
  return Math.min(2 ** attempt, 8);
}

export class ClaudeBackend {
  id = 'claude';
  pageLimit = 100000;

  constructor(model, apiKey) {
    this.modelID = model;
    this.apiKey = apiKey;
  }

  async generateHTML({ system, user, signal }) {
    const maxRetries = 3;
    let attempt = 0;
    while (true) {
      if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
      let resp;
      try {
        resp = await fetch(BASE, {
          method: 'POST',
          signal,
          headers: {
            'x-api-key': this.apiKey,
            'anthropic-version': ANTHROPIC_VERSION,
            'anthropic-dangerous-direct-browser-access': 'true',
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: this.modelID,
            max_tokens: 16000,
            system,
            messages: [{ role: 'user', content: user }],
          }),
        });
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        throw err('CLAUDE_NETWORK', 'Could not reach the Claude API (network error).');
      }
      if (resp.ok) {
        const json = await resp.json();
        // Backend contract is { html, truncatedOutput }; extractClaudeText
        // returns { text, truncatedOutput } — map text -> html.
        const { text, truncatedOutput } = extractClaudeText(json);
        return { html: text, truncatedOutput };
      }
      const body = await resp.json().catch(() => ({}));
      const info = classifyClaudeError(resp.status, body);
      if (!info.retryable || attempt >= maxRetries) throw err(info.code, info.message);
      const delay = retryDelaySeconds(resp.headers.get('retry-after'), attempt);
      await sleep(delay * 1000, signal);
      attempt++;
    }
  }
}

// Abortable sleep: a navigation/tab-close that fires `signal` during a retry
// backoff cancels the wait immediately instead of blocking for the full delay.
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => {
        clearTimeout(t);
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
    }
  });
}
