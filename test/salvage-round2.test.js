import assert from 'node:assert/strict';
import test from 'node:test';

import { matchesScope, salvageReasoningChannel, sanitizeStandaloneText } from '../lib/index.js';

async function collect(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

function textFrom(chunks, type) {
  return chunks.filter((chunk) => chunk.type === type).map((chunk) => chunk.text || '').join('');
}

test('holds reasoning tags with attributes longer than the ordinary angle-bracket hold window', async () => {
  const attrs = 'x'.repeat(40);
  const first = '<think data-note="' + attrs;
  const rest = '">hidden reasoning</think>visible answer';
  const chunks = await collect(salvageReasoningChannel((async function* () {
    yield { type: 'text-delta', index: 0, text: first };
    yield { type: 'text-delta', index: 0, text: rest };
  })(), { mode: 'sanitize' }));

  assert.match(textFrom(chunks, 'reasoning-delta'), /hidden reasoning/);
  assert.doesNotMatch(textFrom(chunks, 'text-delta'), /<think/);
  assert.match(textFrom(chunks, 'text-delta'), /visible answer/);
});

test('an empty text delta does not flush an unfinished reasoning tag', async () => {
  const chunks = await collect(salvageReasoningChannel((async function* () {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: '<thi' };
    yield { type: 'text-delta', index: 0, text: '' };
    yield { type: 'text-delta', index: 0, text: 'nk>hidden</think>answer' };
    yield { type: 'block-end', index: 0, block: { type: 'text', text: '<think>hidden</think>answer' } };
    yield { type: 'finish' };
  })(), { mode: 'sanitize' }));

  assert.match(textFrom(chunks, 'reasoning-delta'), /hidden/);
  assert.doesNotMatch(textFrom(chunks, 'text-delta'), /<think/);
  assert.match(textFrom(chunks, 'text-delta'), /answer/);
});

test('a single backtick inside a double-backtick inline span does not close that span', async () => {
  const tick = String.fromCharCode(96);
  const input = 'literal ' + tick + tick + 'code ' + tick + ' inner <think>not reasoning</think> still code' + tick + tick + ' stays text';
  const chunks = await collect(salvageReasoningChannel((async function* () {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: input };
    yield { type: 'block-end', index: 0, block: { type: 'text', text: input } };
    yield { type: 'finish' };
  })(), { mode: 'sanitize' }));

  assert.equal(chunks.some((chunk) => chunk.type === 'reasoning-delta'), false);
  assert.equal(textFrom(chunks, 'text-delta'), input);
});

test('model patterns longer than the safety limit are matched in full, not truncated', () => {
  const prefix = 'x'.repeat(128);
  const pattern = prefix + '-only-at-the-end';
  assert.equal(matchesScope({ modelId: prefix }, { modelPattern: pattern }), false);
  assert.equal(matchesScope({ modelId: pattern }, { modelPattern: pattern }), true);
});

test('a shorter backtick run does not close a longer reasoning-salvage fence', async () => {
  const input = '````text\\n```\\n<think>literal</think>\\n````';
  const chunks = await collect(salvageReasoningChannel((async function* () {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: input };
    yield { type: 'block-end', index: 0, block: { type: 'text', text: input } };
    yield { type: 'finish' };
  })(), { mode: 'sanitize' }));

  assert.equal(chunks.some((chunk) => chunk.type === 'reasoning-delta'), false);
  assert.equal(textFrom(chunks, 'text-delta'), input);
});

test('a shorter backtick run does not close a longer sanitizer fence', () => {
  const input = '````text\\n```\\n</｜DSML｜invoke>\\n````';
  assert.equal(sanitizeStandaloneText(input), input);
});
