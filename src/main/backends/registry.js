import fs from 'node:fs';
import { FakeBackend } from './fake.js';
import { OllamaBackend } from './ollama.js';
import { ClaudeBackend } from './claude.js';
import { FMBackend } from './fm.js';
import { LocalBackend, MODEL_CATALOG, findModel, isModelSupportInstalled } from './local.js';

// Resolve the configured backend, or an { error } describing what is missing so
// the UI can point the user at the right Settings control.
export function pickBackend(store) {
  const s = store.all();

  if (s.backend === 'fake') return { backend: new FakeBackend() };

  if (s.backend === 'fm') return { backend: new FMBackend(s.fmModel) };

  if (s.backend === 'ollama') return { backend: new OllamaBackend(s.ollamaModel) };

  if (s.backend === 'claude') {
    if (!s.claudeApiKey) {
      return { error: { code: 'NOT_CONFIGURED', message: 'Claude is selected but no API key is set. Add it in Settings.' } };
    }
    return { backend: new ClaudeBackend(s.claudeModel, s.claudeApiKey) };
  }

  if (s.backend === 'local') {
    const model = s.localModelId && findModel(s.localModelId);
    if (!model) {
      return { error: { code: 'NOT_CONFIGURED', message: 'No local model selected. Open Settings → Local model and download one.' } };
    }
    const p = s.installedModels[s.localModelId];
    if (!p || !fs.existsSync(p)) {
      return { error: { code: 'MODEL_MISSING', message: `The model "${model.label}" is not downloaded. Download it in Settings.` } };
    }
    return { backend: new LocalBackend({ modelId: model.id, modelPath: p, contextSize: model.contextSize }) };
  }

  return { error: { code: 'NOT_CONFIGURED', message: 'No backend is selected. Open Settings.' } };
}

// A snapshot for the Settings panel: current config plus backend availability.
export async function statusReport(store) {
  const s = store.all();

  const ollamaBackend = new OllamaBackend(s.ollamaModel);
  const ollama = await ollamaBackend.health();
  if (ollama.ok) ollama.models = await ollamaBackend.listModels().catch(() => []);

  const localModels = MODEL_CATALOG.map((m) => ({
    id: m.id,
    label: m.label,
    approxSizeMB: m.approxSizeMB,
    note: m.note,
    installed: !!(s.installedModels[m.id] && fs.existsSync(s.installedModels[m.id])),
  }));

  const fm = { available: await new FMBackend(s.fmModel).available().catch(() => false) };

  return {
    settings: s,
    localSupport: isModelSupportInstalled(),
    localModels,
    fm,
    ollama,
    claude: { hasKey: !!s.claudeApiKey },
  };
}
