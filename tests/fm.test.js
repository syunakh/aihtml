import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { FMBackend, stripAnsi } from '../src/main/backends/fm.js';

// A fake child process whose behavior is scripted per test.
function fakeSpawn(script) {
  let captured;
  const spawn = (bin, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = { data: '', write(d) { this.data += d; }, end() {} };
    child.kill = () => { child.killed = true; };
    captured = { bin, args, child };
    queueMicrotask(() => script(child));
    return child;
  };
  return { spawn, get captured() { return captured; } };
}

describe('stripAnsi', () => {
  it('removes CSI color codes', () => {
    expect(stripAnsi('\x1b[32m<b>x</b>\x1b[0m')).toBe('<b>x</b>');
  });
});

describe('FMBackend.generateHTML', () => {
  it('pipes the user message to stdin, passes the system prompt, returns { html, truncatedOutput }', async () => {
    const f = fakeSpawn((c) => { c.stdout.emit('data', '\x1b[32m<button>Buy</button>\x1b[0m\n'); c.emit('close', 0); });
    const out = await new FMBackend('system', { spawn: f.spawn }).generateHTML({ system: 'SYS', user: 'USER-MSG' });

    expect(out).toEqual({ html: '<button>Buy</button>', truncatedOutput: false });
    expect(f.captured.bin).toBe('fm');
    expect(f.captured.args.slice(0, 2)).toEqual(['respond', '--no-stream']);
    const i = f.captured.args.indexOf('--instructions');
    expect(f.captured.args[i + 1]).toBe('SYS');
    expect(f.captured.args).toContain('--guardrails');           // system model relaxes guardrails
    expect(f.captured.child.stdin.data).toBe('USER-MSG');         // page HTML goes over stdin
  });

  it('uses --model pcc without the system-only guardrails flag', async () => {
    const f = fakeSpawn((c) => { c.stdout.emit('data', '<p>x</p>'); c.emit('close', 0); });
    await new FMBackend('pcc', { spawn: f.spawn }).generateHTML({ system: 's', user: 'u' });
    const i = f.captured.args.indexOf('--model');
    expect(f.captured.args[i + 1]).toBe('pcc');
    expect(f.captured.args).not.toContain('--guardrails');
  });

  it('rejects with FM_ERROR and the stderr message on a non-zero exit', async () => {
    const f = fakeSpawn((c) => { c.stderr.emit('data', 'model refused'); c.emit('close', 1); });
    await expect(new FMBackend('system', { spawn: f.spawn }).generateHTML({ system: 's', user: 'u' }))
      .rejects.toMatchObject({ code: 'FM_ERROR', message: expect.stringContaining('model refused') });
  });

  it('rejects with FM_NOT_FOUND when the binary is missing', async () => {
    const f = fakeSpawn((c) => { const e = new Error('spawn fm ENOENT'); e.code = 'ENOENT'; c.emit('error', e); });
    await expect(new FMBackend('system', { spawn: f.spawn }).generateHTML({ system: 's', user: 'u' }))
      .rejects.toMatchObject({ code: 'FM_NOT_FOUND' });
  });
});

describe('FMBackend.available', () => {
  it('is true when `fm available` reports availability', async () => {
    const f = fakeSpawn((c) => { c.stdout.emit('data', 'System model available'); c.emit('close', 0); });
    expect(await new FMBackend('system', { spawn: f.spawn }).available()).toBe(true);
  });
  it('is false when the command fails', async () => {
    const f = fakeSpawn((c) => { const e = new Error('nope'); e.code = 'ENOENT'; c.emit('error', e); });
    expect(await new FMBackend('system', { spawn: f.spawn }).available()).toBe(false);
  });
});
