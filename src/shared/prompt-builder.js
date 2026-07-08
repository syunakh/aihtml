export const PROMPT_TEMPLATE_VERSION = '2';

export const SYSTEM_PROMPT = [
  'You are a web interface generator running inside a browser.',
  'Input: the full HTML of the current page and a task taken from an <aihtml> tag.',
  'Response rules:',
  '- Output ONLY HTML: a fragment (for an inline block) or a complete document (for a full page).',
  '- Inline CSS and <script> are allowed.',
  '- No markdown fences (```), no explanations, no text outside HTML.',
  '- You may attach behavior to existing page elements (via their ids/classes from the provided HTML).',
  '- The <aihtml data-aihtml-target> tag in the provided HTML marks the insertion point for your fragment.',
].join('\n');

export function normalizePageHTML(html) {
  return html.replace(/\s+/g, ' ').trim();
}

export function truncateMiddle(text, maxLen) {
  if (text.length <= maxLen) return { text, truncated: false };
  const marker = '\n<!-- aihtml:truncated -->\n';
  const half = Math.floor((maxLen - marker.length) / 2);
  return { text: text.slice(0, half) + marker + text.slice(-half), truncated: true };
}

export function buildUserMessage({ prompt, pageHTML, isFullPage }) {
  return [
    isFullPage
      ? 'Mode: full page. Generate a complete HTML document.'
      : 'Mode: inline block. Generate an HTML fragment for the <aihtml data-aihtml-target> slot.',
    'CURRENT PAGE:',
    pageHTML,
    'TASK:',
    prompt,
  ].join('\n\n');
}
