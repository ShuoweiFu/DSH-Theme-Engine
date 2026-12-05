import test from 'node:test';
import assert from 'node:assert/strict';

import { captureStats, markStreamFailure, noteFallback } from '../host/helper.js';

test('stream failures back off exponentially and cap at ten minutes', () => {
  captureStats.streamFailures = 0;
  captureStats.streamCooldownUntil = 0;
  captureStats.error = '';

  const delays = [1, 2, 3, 4, 5, 6, 7].map(() => markStreamFailure());
  assert.deepEqual(delays, [30_000, 60_000, 120_000, 240_000, 480_000, 600_000, 600_000]);
  assert.equal(captureStats.streamFailures, 7);
  assert.ok(captureStats.streamCooldownUntil > Date.now());
});

test('a failure with a reason records that reason', () => {
  captureStats.streamFailures = 0;
  captureStats.error = '';
  markStreamFailure('stream start failed');
  assert.equal(captureStats.error, 'stream start failed');
});

test('lastFallback survives the current fallback being cleared', () => {
  noteFallback('engine failed, on-demand capture resumed');
  const at = captureStats.lastFallbackAt;
  assert.equal(captureStats.fallback, 'engine failed, on-demand capture resumed');
  assert.equal(captureStats.lastFallback, 'engine failed, on-demand capture resumed');
  assert.ok(at > 0);

  captureStats.fallback = '';
  assert.equal(captureStats.lastFallback, 'engine failed, on-demand capture resumed');
  assert.equal(captureStats.lastFallbackAt, at);
});
