export function parseOllamaLines(buffer) {
  const lines = buffer.split('\n');
  const rest = lines.pop();
  const events = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    let obj;
    try { obj = JSON.parse(t); } catch { continue; }
    if (obj.error) {
      const e = new Error(obj.error);
      e.code = 'OLLAMA_ERROR';
      throw e;
    }
    events.push({
      content: obj.message?.content ?? '',
      doneReason: obj.done ? (obj.done_reason ?? 'stop') : null,
    });
  }
  return { events, rest };
}
