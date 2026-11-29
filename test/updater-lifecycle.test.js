import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { installExact, isNewerVersion } from '../lib/updater.js';

test('compares arbitrarily large SemVer core components without Number precision loss', () => {
  assert.equal(
    isNewerVersion('9007199254740992.0.0', '9007199254740993.0.0'),
    true,
  );
  assert.equal(
    isNewerVersion('9007199254740993.0.0', '9007199254740992.0.0'),
    false,
  );
  assert.equal(
    isNewerVersion('1.9007199254740992.0', '1.9007199254740993.0'),
    true,
  );
  assert.equal(
    isNewerVersion('1.0.9007199254740992', '1.0.9007199254740993'),
    true,
  );
});

test('keeps a timed-out install pending until the child process closes', async () => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-updater-'));
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const signals = [];
  child.kill = signal => {
    signals.push(signal);
    return true;
  };

  try {
    const pending = installExact(
      { cliEntry: '/tmp/dsh-cli.js', profileDir, profileName: 'web' },
      '@example/plugin@1.0.0',
      { timeoutMs: 10, killGraceMs: 1000 },
      { spawnFn: () => child },
    );
    let settled = false;
    pending.finally(() => { settled = true; }).catch(() => {});

    await new Promise(resolve => setTimeout(resolve, 30));
    assert.deepEqual(signals, ['SIGTERM']);
    assert.equal(settled, false, 'the updater lock must remain held while the process is alive');

    child.emit('close', null, 'SIGTERM');
    await assert.rejects(pending, /Update timed out/);
    assert.equal(settled, true);
  } finally {
    await rm(profileDir, { recursive: true, force: true });
  }
});

test('force-kills a child that does not close after the timeout grace period', async () => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-updater-'));
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const signals = [];
  child.kill = signal => {
    signals.push(signal);
    return true;
  };

  try {
    const pending = installExact(
      { cliEntry: '/tmp/dsh-cli.js', profileDir, profileName: 'web' },
      '@example/plugin@1.0.0',
      { timeoutMs: 5, killGraceMs: 15 },
      { spawnFn: () => child },
    );
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
    child.emit('close', null, 'SIGKILL');
    await assert.rejects(pending, /Update timed out/);
  } finally {
    await rm(profileDir, { recursive: true, force: true });
  }
});
