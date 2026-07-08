import { spawn as nodeSpawn } from 'node:child_process';

function mkErr(code, message) { const e = new Error(message); e.code = code; return e; }

// Strip ANSI/CSI escape sequences a CLI might emit around its output.
export function stripAnsi(s) {
  return s.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '');
}

// Apple Foundation Models CLI (`fm`) — the on-device LLM shipped with recent
// macOS (Apple Intelligence). We pipe the user message to `fm respond` over
// stdin (the page HTML can be large) and pass the system prompt via
// --instructions. The answer comes on stdout; the pipeline's stripFences()
// handles the ```html the model tends to wrap around it. No server, no API key.
export class FMBackend {
  id = 'fm';
  pageLimit = 4000; // the on-device model has a small context window

  constructor(model = 'system', opts = {}) {
    this.modelID = model === 'pcc' ? 'pcc' : 'system';
    this.bin = opts.bin || 'fm';
    this._spawn = opts.spawn || nodeSpawn;
  }

  buildArgs(system) {
    const a = ['respond', '--no-stream', '--greedy', '--model', this.modelID];
    // aihtml is essentially a content transformation; relax guardrails so the
    // on-device model doesn't refuse benign page-generation prompts.
    if (this.modelID === 'system') a.push('--guardrails', 'permissive-content-transformations');
    a.push('--instructions', system);
    return a;
  }

  async generateHTML({ system, user, signal }) {
    const { stdout } = await this.run(this.buildArgs(system), user, signal);
    return { html: stripAnsi(stdout).trim(), truncatedOutput: false };
  }

  async available() {
    try {
      // `fm available` exits non-zero when PCC is unavailable even though the
      // on-device system model is fine — read the output tolerantly.
      const { stdout, stderr } = await this.run(['available'], '', null, { tolerant: true });
      return /system model available/i.test(stripAnsi(stdout + '\n' + stderr));
    } catch {
      return false;
    }
  }

  run(args, input, signal, opts = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }

      let child;
      try {
        child = this._spawn(this.bin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      } catch (e) {
        reject(mkErr('FM_SPAWN', 'Could not start "' + this.bin + '": ' + e.message));
        return;
      }

      let out = '', err = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });

      const onAbort = () => child.kill('SIGTERM');
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      child.on('error', (e) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (e.code === 'ENOENT') {
          reject(mkErr('FM_NOT_FOUND', 'The "' + this.bin + '" command was not found. Apple\'s Foundation Models CLI ships with macOS 26+ (Apple Intelligence must be enabled).'));
        } else {
          reject(mkErr('FM_SPAWN', e.message));
        }
      });

      child.on('close', (code) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
        if (code === 0 || opts.tolerant) resolve({ stdout: out, stderr: err, code });
        else reject(mkErr('FM_ERROR', err.trim() || ('fm exited with code ' + code)));
      });

      if (input) child.stdin.write(input);
      child.stdin.end();
    });
  }
}
