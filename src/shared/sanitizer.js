// Pure, backend-agnostic. Shared with the aihtml Chrome extension.
export function stripFences(text) {
  const t = text.trim();
  const m = t.match(/^```[a-zA-Z]*\r?\n([\s\S]*?)\r?\n?```$/);
  return m ? m[1].trim() : t;
}

export function isFullDocument(html) {
  return /<!doctype\s+html/i.test(html) || /<html[\s>]/i.test(html) || /<body[\s>]/i.test(html);
}

function pickHeadAssets(headHTML) {
  const out = [];
  const re = /<style[\s\S]*?<\/style>|<link[^>]*rel=["']?stylesheet["']?[^>]*>|<script[\s\S]*?<\/script>/gi;
  let m;
  while ((m = re.exec(headHTML))) out.push(m[0]);
  return out.join('\n');
}

export function extractFragmentFromDocument(html) {
  const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const assets = headMatch ? pickHeadAssets(headMatch[1]) : '';
  const body = bodyMatch ? bodyMatch[1] : html;
  return [assets, body].filter(Boolean).join('\n').trim();
}

export function adaptResult(raw, isFullPage) {
  const html = stripFences(raw);
  const fullDoc = isFullDocument(html);
  if (isFullPage) {
    return fullDoc ? html : `<!DOCTYPE html><html><head></head><body>${html}</body></html>`;
  }
  return fullDoc ? extractFragmentFromDocument(html) : html;
}
