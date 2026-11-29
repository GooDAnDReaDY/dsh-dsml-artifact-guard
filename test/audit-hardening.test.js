import assert from 'node:assert/strict';
import test from 'node:test';

import { salvageReasoningChannel, sanitizeDsmlArtifacts, sanitizeStandaloneText } from '../lib/index.js';
import { isLoopback, isPrivateLan, isTrustedRequest } from '../lib/request-trust.js';
import { isNewerVersion, runtime } from '../lib/updater.js';

async function collect(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

test('rejects DNS names that only resemble private IP prefixes', () => {
  assert.equal(isLoopback('127.attacker.example'), false);
  assert.equal(isPrivateLan('10.attacker.example'), false);
  assert.equal(isPrivateLan('192.168.attacker.example'), false);
  assert.equal(isPrivateLan('172.16.attacker.example'), false);

  const request = {
    method: 'GET',
    headers: {
      host: '127.attacker.example',
      origin: 'http://127.attacker.example',
      'sec-fetch-site': 'same-origin',
    },
    socket: { remoteAddress: '127.0.0.1' },
  };
  assert.equal(isTrustedRequest(request), false);
});

test('accepts bracketed IPv6 loopback Host headers with ports', () => {
  const request = {
    method: 'GET',
    headers: { host: '[::1]:3080', 'sec-fetch-site': 'none' },
    socket: { remoteAddress: '::1' },
  };
  assert.equal(isLoopback('[::1]'), true);
  assert.equal(isLoopback('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateLan('::ffff:10.1.2.3'), true);
  assert.equal(isTrustedRequest(request), true);
});

test('leaves think examples inside multiline inline code untouched', () => {
  const input = 'Literal example: `open\n<think>\nclose` stays literal.';
  assert.equal(sanitizeStandaloneText(input, { cleanThinkArtifacts: true }), input);
});

test('leaves reasoning markers and incomplete DSML tags inside open code fences untouched', () => {
  const reasoningMarker = ' ```text\n<｜thought｜>';
  const incompleteDsml = ' ```xml\n</｜DSML｜';
  assert.equal(sanitizeStandaloneText(reasoningMarker, { cleanThinkArtifacts: true }), reasoningMarker);
  assert.equal(sanitizeStandaloneText(incompleteDsml), incompleteDsml);
});

test('removes extra DSML closing tags after satisfying the open-tag balance', () => {
  const open = '<｜DSML｜invoke>';
  const close = '</｜DSML｜invoke>';
  const input = `${open}payload${close}${close}`;
  assert.equal(sanitizeStandaloneText(input), `${open}payload${close}`);
});

test('preserves multiline inline-code samples in DSML and custom-token sanitizers', () => {
  const dsml = 'Literal: `snippet\n</｜DSML｜invoke>\nend`';
  assert.equal(sanitizeStandaloneText(dsml), dsml);

  const token = '[TOOL_CALLS]';
  const input = 'Outside ' + token + '; inside `example\n' + token + '\nend`; outside ' + token + '.';
  const expected = 'Outside ; inside `example\n[TOOL_CALLS]\nend`; outside .';
  assert.equal(sanitizeStandaloneText(input, { customTokens: [token] }), expected);
});

test('does not count a cancelled stream as a completed guarded session', async () => {
  let guarded = 0;
  async function* source() {
    yield { type: 'text-delta', index: 0, text: 'x'.repeat(200) };
    await new Promise(() => {});
  }
  const iterator = sanitizeDsmlArtifacts(source(), {
    onSessionGuarded: () => { guarded += 1; },
  })[Symbol.asyncIterator]();

  const first = await iterator.next();
  assert.equal(first.done, false);
  await iterator.return();
  assert.equal(guarded, 0);
});

test('counts a normally completed stream exactly once', async () => {
  let guarded = 0;
  await collect(sanitizeDsmlArtifacts((async function* () {
    yield { type: 'text-delta', index: 0, text: 'complete' };
  })(), { onSessionGuarded: () => { guarded += 1; } }));
  assert.equal(guarded, 1);
});

test('recognizes the Desktop profile subcommand', () => {
  const target = runtime({
    env: {},
    argv: ['node', '/not-installed/dsh', 'desktop'],
    cwd: '/tmp',
  });
  assert.equal(target.profileName, 'desktop');
  assert.match(target.profileDir, /profiles[\\/]desktop$/);
});

test('compares very large numeric SemVer prerelease identifiers exactly', () => {
  assert.equal(
    isNewerVersion('1.0.0-alpha.9999999999999999999', '1.0.0-alpha.10000000000000000000'),
    true,
  );
  assert.equal(
    isNewerVersion('1.0.0-alpha.10000000000000000000', '1.0.0-alpha.9999999999999999999'),
    false,
  );
});

test('does not split long inline-code spans before stream sanitization', async () => {
  const input = '`' + 'x'.repeat(120) + '<think>literal</think>' + 'y'.repeat(30) + '`';
  const chunks = await collect(sanitizeDsmlArtifacts((async function* () {
    yield { type: 'text-delta', index: 0, text: input };
  })(), { cleanThinkArtifacts: true }));
  const output = chunks
    .filter((chunk) => chunk.type === 'text-delta')
    .map((chunk) => chunk.text)
    .join('');
  assert.equal(output, input);
});

test('reasoning salvage preserves inline-code spans across line breaks', async () => {
  const input = 'literal `first line\n<think>not reasoning</think>\nlast line` stays text';
  const chunks = await collect(salvageReasoningChannel((async function* () {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: input };
    yield { type: 'block-end', index: 0, block: { type: 'text', text: input } };
    yield { type: 'finish' };
  })(), { mode: 'sanitize' }));
  assert.equal(chunks.some((chunk) => chunk.type === 'reasoning-delta'), false);
  assert.equal(
    chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join(''),
    input,
  );
});

test('preserves artifacts inside fenced code blocks that use six backticks', () => {
  const dsml = '``````xml\n</｜DSML｜invoke>\n``````';
  const think = '``````text\n<think>\n``````';
  const custom = '``````text\n[TOOL_CALLS]\n``````';
  assert.equal(sanitizeStandaloneText(dsml), dsml);
  assert.equal(sanitizeStandaloneText(think, { cleanThinkArtifacts: true }), think);
  assert.equal(sanitizeStandaloneText(custom, { customTokens: ['[TOOL_CALLS]'] }), custom);
});
