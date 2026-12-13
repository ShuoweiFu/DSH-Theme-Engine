import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import {
  DEFAULT_ISLAND_CONFIG,
  applySessionEvent,
  createSessionRecord,
  createUsageStore,
  islandPriority,
  isPeakNow,
  mountIsland,
  normalizeIslandConfig,
  normalizePricing,
} from '../host/island.js';

const NOW = 1_800_000_000_000;

function recordFor(id = 's1') {
  return createSessionRecord({ id, cwd: 'C:/work/demo', createdAt: NOW - 10_000 }, NOW - 10_000);
}

test('session reducer follows the turn lifecycle and records usage', () => {
  const record = recordFor();

  applySessionEvent(record, { type: 'turn/start', data: { turn: 1 }, time: NOW }, { now: NOW });
  assert.equal(record.status, 'thinking');
  assert.equal(record.turn, 1);
  assert.equal(record.completedAt, null);

  applySessionEvent(record, { type: 'tool/call', data: { turn: 1, step: 0, callId: 'c1', name: 'bash', arguments: JSON.stringify({ command: 'rm -rf build' }) }, time: NOW + 10 }, { now: NOW + 10 });
  assert.equal(record.status, 'tool_running');
  assert.equal(record.usage.toolCallCount, 1);
  assert.equal(record.recentTools.length, 1);
  assert.equal(record.recentTools[0].status, 'running');
  assert.equal(record.recentTools[0].detail.kind, 'command');
  assert.equal(record.recentTools[0].detail.text, 'rm -rf build');

  applySessionEvent(record, {
    type: 'tool/result',
    data: { turn: 1, step: 0, message: { toolCallId: 'c1', isError: true }, error: { name: 'BashError' } },
    time: NOW + 20,
  }, { now: NOW + 20 });
  assert.equal(record.status, 'thinking');
  assert.equal(record.recentTools[0].status, 'error');
  assert.equal(record.recentTools[0].error, 'BashError');

  applySessionEvent(record, {
    type: 'assistant/message',
    data: { turn: 1, step: 0, usage: { inputTokens: 1000, cacheReadTokens: 4000, cacheWriteTokens: 500, outputTokens: 250 } },
    time: NOW + 30,
  }, { now: NOW + 30 });
  assert.deepEqual(
    { ...record.usage },
    { uncachedInputTokens: 1000, cacheReadTokens: 4000, cacheWriteTokens: 500, outputTokens: 250, toolCallCount: 1 },
  );

  applySessionEvent(record, {
    type: 'approval/asked',
    data: { id: 'a1', toolName: 'bash', callId: 'c1', reason: 'run the tests' },
    time: NOW + 40,
  }, { now: NOW + 40 });
  assert.equal(record.status, 'awaiting_approval');
  assert.equal(record.approval.toolName, 'bash');
  assert.equal(record.approval.detail.kind, 'command');
  assert.equal(record.approval.detail.text, 'rm -rf build');
  assert.equal(record.approval.detail.truncated, false);

  applySessionEvent(record, { type: 'approval/decided', data: { id: 'a1', outcome: 'rejected' }, time: NOW + 50 }, { now: NOW + 50 });
  assert.equal(record.status, 'thinking');
  assert.equal(record.approval, null);

  applySessionEvent(record, { type: 'turn/end', data: { turn: 1, reason: { error: { message: 'boom' } } }, time: NOW + 60 }, { now: NOW + 60 });
  assert.equal(record.status, 'failed');
  assert.equal(record.error, 'boom');
  assert.equal(record.completedAt, NOW + 60);
});

test('PTC approval detail comes from the inner dispatch arguments', () => {
  const record = recordFor('ptc');
  applySessionEvent(record, { type: 'turn/start', data: { turn: 1 }, time: NOW }, { now: NOW });
  applySessionEvent(record, {
    type: 'tool/call',
    data: { callId: 'root-1', name: 'run_code', arguments: JSON.stringify({ code: 'await tools.pwsh({command: "npm test"})' }) },
    time: NOW + 1,
  }, { now: NOW + 1 });
  applySessionEvent(record, {
    type: 'tool/ptc-dispatch-start',
    data: {
      rootCallId: 'root-1',
      parentCallId: 'root-1',
      subCallId: 'root-1:ptc:1',
      name: 'pwsh',
      arguments: { description: 'Run tests', command: 'npm test', sandbox_permissions: 'workspace-write' },
    },
    time: NOW + 2,
  }, { now: NOW + 2 });
  assert.equal(record.label, 'pwsh');
  assert.equal(record.usage.toolCallCount, 1);

  applySessionEvent(record, {
    type: 'approval/asked',
    data: { id: 'a-ptc', toolName: 'pwsh', callId: 'root-1:ptc:1', reason: 'escalate sandbox' },
    time: NOW + 3,
  }, { now: NOW + 3 });
  assert.equal(record.approval.detail.kind, 'command');
  assert.equal(record.approval.detail.text, 'npm test');
});

test('edit approval detail includes the path plus old and new text', () => {
  const record = recordFor('ptc-edit');
  applySessionEvent(record, {
    type: 'tool/ptc-dispatch-start',
    data: {
      subCallId: 'root-2:ptc:1',
      name: 'edit',
      arguments: {
        file_path: 'D:/work/demo/app.js',
        old_string: 'const answer = 1;',
        new_string: 'const answer = 2;',
      },
    },
    time: NOW + 1,
  }, { now: NOW + 1 });
  applySessionEvent(record, {
    type: 'approval/asked',
    data: { id: 'a-edit', toolName: 'edit', callId: 'root-2:ptc:1', reason: 'workspace write' },
    time: NOW + 2,
  }, { now: NOW + 2 });
  assert.equal(record.approval.detail.kind, 'code');
  assert.match(record.approval.detail.text, /D:\/work\/demo\/app\.js/);
  assert.match(record.approval.detail.text, /const answer = 1;/);
  assert.match(record.approval.detail.text, /const answer = 2;/);
});

test('recent tool ring respects the configured capacity', () => {
  const record = recordFor();
  for (let index = 0; index < 4; index += 1) {
    applySessionEvent(record, {
      type: 'tool/call',
      data: { callId: 'c' + index, name: 'tool' + index },
      time: NOW + index,
    }, { capacity: 2, now: NOW + index });
  }
  assert.deepEqual(record.recentTools.map((item) => item.callId), ['c2', 'c3']);
});

test('turn/end maps abort and max-tokens to cancelled and completed', () => {
  const aborted = recordFor('aborted');
  applySessionEvent(aborted, { type: 'turn/end', data: { turn: 1, reason: { aborted: { reason: 'user' } } }, time: NOW }, { now: NOW });
  assert.equal(aborted.status, 'cancelled');

  const maxed = recordFor('maxed');
  applySessionEvent(maxed, { type: 'turn/end', data: { turn: 1, reason: 'max-tokens' }, time: NOW }, { now: NOW });
  assert.equal(maxed.status, 'completed');
  assert.equal(maxed.error, 'max-tokens');
});

test('priority makes pending decisions outrank failures and recency', () => {
  const weights = { ...DEFAULT_ISLAND_CONFIG.weights };
  const approval = islandPriority({ status: 'awaiting_approval', lastActivityAt: NOW }, NOW, weights);
  const question = islandPriority({ status: 'awaiting_input', lastActivityAt: NOW }, NOW, weights);
  const failure = islandPriority({ status: 'failed', lastActivityAt: NOW }, NOW, weights);
  const idle = islandPriority({ status: 'idle', lastActivityAt: NOW }, NOW, weights);
  assert.equal(approval, weights.approval + weights.recency);
  assert.equal(question, weights.approval + weights.recency);
  assert.equal(failure, weights.failure + weights.recency);
  assert.ok(approval > failure);
  assert.ok(failure > idle);
  assert.ok(islandPriority({ status: 'idle', lastActivityAt: NOW }, NOW, weights)
    > islandPriority({ status: 'idle', lastActivityAt: NOW - 600_000 }, NOW, weights));

  const boosted = islandPriority({
    status: 'idle',
    lastActivityAt: NOW,
    subagentCount: 3,
    workspaceId: 'D:/work/demo',
  }, NOW, { ...weights, activeWorkspacePath: 'D:/work/demo' });
  assert.ok(boosted > idle);
  assert.equal(boosted - idle, weights.workspace + weights.subagents * Math.log1p(3));
});

test('config normalization clamps ranges and drops unknown keys', () => {
  const config = normalizeIslandConfig({
    heartbeatIntervalMs: 1,
    approvalTimeoutMs: 1,
    recentToolsCapacity: 100,
    contextWarnRatio: 2,
    contextCriticalRatio: 0,
    weights: { approval: 5000, tau: 123 },
    systemProbe: { enabled: false },
    pricing: { cacheHitPerMillion: 1, cacheMissPerMillion: 2, outputPerMillion: 3, currency: 'CNY' },
    unknown: 'dropped',
  });
  assert.equal(config.heartbeatIntervalMs, 250);
  assert.equal(config.approvalTimeoutMs, 5000);
  assert.equal(config.recentToolsCapacity, 64);
  assert.equal(config.contextWarnRatio, 0.99);
  assert.equal(config.contextCriticalRatio, 0.1);
  assert.equal(config.weights.approval, 5000);
  assert.equal(config.weights.recencyTauMs, DEFAULT_ISLAND_CONFIG.weights.recencyTauMs);
  assert.equal(config.systemProbe.enabled, false);
  assert.equal(config.pricing.currency, 'CNY');
  assert.equal(config.unknown, undefined);
});

test('pricing is disabled unless every rate is present', () => {
  assert.equal(normalizePricing(null), null);
  assert.equal(normalizePricing({ cacheHitPerMillion: 1 }), null);
  assert.deepEqual(normalizePricing({ cacheHitPerMillion: 1, cacheMissPerMillion: 2, outputPerMillion: 3 }), {
    currency: 'USD',
    cacheHitPerMillion: 1,
    cacheMissPerMillion: 2,
    outputPerMillion: 3,
    peakMultiplier: 1,
    peakWindows: [],
  });
});

test('peak windows default to DeepSeek Beijing time without a pricing table', () => {
  // Beijing wall times as UTC instants (Asia/Shanghai = UTC+8).
  // 2026-12-12 Sat / 2026-12-13 Sun / 2026-12-14 Mon (Beijing).
  const at = (day, hour, minute) => new Date(Date.UTC(2026, 11, day, hour - 8, minute));
  // Weekends are off-peak all day, whatever the hour or the configured windows.
  assert.equal(isPeakNow(null, at(12, 12, 0)), false); // Saturday noon → off-peak
  assert.equal(isPeakNow(null, at(13, 3, 0)), false); // Sunday small hours → off-peak
  assert.equal(isPeakNow(null, at(13, 23, 0)), false); // Sunday late night → off-peak
  // Monday follows the 00:30-08:30 off-peak window.
  assert.equal(isPeakNow(null, at(14, 0, 10)), true); // 00:10 → peak (off-peak starts at 00:30)
  assert.equal(isPeakNow(null, at(14, 0, 30)), false); // 00:30 → off-peak starts
  assert.equal(isPeakNow(null, at(14, 8, 29)), false); // 08:29 → still off-peak
  assert.equal(isPeakNow(null, at(14, 8, 30)), true); // boundary → peak
  assert.equal(isPeakNow(null, at(14, 12, 0)), true); // noon → peak
  assert.equal(isPeakNow(null, at(14, 23, 59)), true); // late night → peak
  const pricing = normalizePricing({
    cacheHitPerMillion: 1,
    cacheMissPerMillion: 2,
    outputPerMillion: 3,
    peakWindows: [{ startHour: 9, endHour: 17 }],
  });
  assert.equal(isPeakNow(pricing, at(14, 12, 0)), true); // custom window honoured on weekdays
  assert.equal(isPeakNow(pricing, at(14, 8, 0)), false);
  assert.equal(isPeakNow(pricing, at(13, 12, 0)), false); // weekend overrides custom windows
  assert.equal(isPeakNow(normalizePricing({ cacheHitPerMillion: 1, cacheMissPerMillion: 2, outputPerMillion: 3 }), at(14, 12, 0)), true); // empty windows fall back to the default
});

test('usage store persists daily buckets and computes cost only with pricing', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'island-usage-'));
  t.after(async () => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'usage.json');
  const usageNow = Date.now();
  const store = createUsageStore(file, () => null);
  await store.load();
  store.record({ inputTokens: 100, cacheReadTokens: 50, cacheWriteTokens: 10, outputTokens: 20 }, usageNow);
  store.recordToolCall(usageNow);
  const snapshot = store.snapshot(usageNow);
  assert.equal(snapshot.today.uncachedInputTokens, 100);
  assert.equal(snapshot.today.cacheReadTokens, 50);
  assert.equal(snapshot.today.cacheWriteTokens, 10);
  assert.equal(snapshot.today.outputTokens, 20);
  assert.equal(snapshot.today.toolCallCount, 1);
  assert.equal(snapshot.today.cacheHitRatio, 50 / 160);
  assert.equal(snapshot.today.estimatedCost, null);
  store.flushSync();

  const reloaded = createUsageStore(file, () => null);
  await reloaded.load();
  assert.equal(reloaded.snapshot(usageNow).today.uncachedInputTokens, 100);
  assert.equal(reloaded.snapshot(usageNow).today.toolCallCount, 1);
});

test('usage store prices cache hits, misses and output separately', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'island-cost-'));
  t.after(async () => rm(dir, { recursive: true, force: true }));
  const pricing = { currency: 'USD', cacheHitPerMillion: 0.5, cacheMissPerMillion: 2, outputPerMillion: 8, peakMultiplier: 1, peakWindows: [] };
  const store = createUsageStore(join(dir, 'usage.json'), () => pricing);
  await store.load();
  store.record({ inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 0, outputTokens: 1_000_000 }, NOW);
  const snapshot = store.snapshot(NOW);
  assert.equal(snapshot.today.estimatedCost, 0.5 + 2 + 8);
  assert.equal(snapshot.today.currency, 'USD');
});

test('mountIsland serves state, health, capabilities, config and jump', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'island-mount-'));
  t.after(async () => rm(dir, { recursive: true, force: true }));
  const configPath = join(dir, 'config.json');
  const usagePath = join(dir, 'usage.json');
  const routes = new Map();
  const handlers = new Map();
  const sessions = new Map();
  const ctx = {
    webServer: {
      register(route) { routes.set(route.path, route); return () => routes.delete(route.path); },
      getOrigin() { return 'http://127.0.0.1:28488'; },
    },
    on(name, fn) { handlers.set(name, fn); return () => handlers.delete(name); },
    get(name) {
      if (name === 'sessions') return { list: () => [...sessions.values()], get: (id) => sessions.get(id) };
      if (name === 'sessionProjections') return { async snapshot() { return { values: { userQuestions: { active: [] } } }; } };
      if (name === 'tokenMeter') return { contextPressure: () => ({ pressureTokens: 12000, contextWindow: 128000 }) };
      if (name === 'pluginManager') return { async listPlugins() { return [{ entryId: 'a', moduleName: 'alpha', enabled: true, fiberPhase: 'active' }]; } };
      return undefined;
    },
  };
  const dispose = mountIsland(ctx, { configPath, usagePath });
  t.after(() => dispose());
  await new Promise((resolve) => setTimeout(resolve, 30));

  assert.ok(routes.has('/liquid-glass/island/state'));
  assert.ok(routes.has('/liquid-glass/island/health'));
  assert.ok(handlers.has('session/event'));

  const session = { header: { id: 'sess-1', createdAt: NOW - 5000, cwd: 'D:/work/demo' }, seq: 1 };
  sessions.set('sess-1', session);
  handlers.get('session/created')(session);
  handlers.get('session/event')(session, { type: 'turn/start', data: { turn: 1 }, time: NOW });
  handlers.get('session/event')(session, { type: 'tool/call', data: { turn: 1, step: 0, callId: 'c1', name: 'bash', arguments: JSON.stringify({ command: 'npm test' }) }, time: NOW + 1 });
  handlers.get('session/event')(session, {
    type: 'assistant/message',
    data: { turn: 1, step: 0, usage: { inputTokens: 1000, cacheReadTokens: 4000, cacheWriteTokens: 500, outputTokens: 250 } },
    time: NOW + 2,
  });
  handlers.get('session/event')(session, { type: 'approval/asked', data: { id: 'a1', toolName: 'bash', callId: 'c1', reason: 'run tests' }, time: NOW + 3 });

  const stateUrl = 'http://127.0.0.1:28488/liquid-glass/island/state';
  let response = await routes.get('/liquid-glass/island/state').resource(new Request(stateUrl));
  let state = await response.json();
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].status, 'awaiting_approval');
  assert.equal(state.sessions[0].approval.detail.kind, 'command');
  assert.equal(state.sessions[0].approval.detail.text, 'npm test');
  assert.equal(state.sessions[0].usage.inputTokens, 5500);
  assert.equal(state.sessions[0].context.used, 12000);
  assert.equal(state.sessions[0].context.health, 'green');

  handlers.get('session/event')(session, { type: 'approval/decided', data: { id: 'a1', outcome: 'allowed-once' }, time: NOW + 4 });
  handlers.get('session/event')(session, { type: 'tool/result', data: { turn: 1, step: 0, message: { toolCallId: 'c1', isError: false } }, time: NOW + 5 });
  handlers.get('session/event')(session, { type: 'turn/end', data: { turn: 1, reason: 'completed' }, time: NOW + 6 });
  state = await (await routes.get('/liquid-glass/island/state').resource(new Request(stateUrl))).json();
  assert.equal(state.sessions[0].status, 'completed');

  const token = state.token;
  async function callHandler(route, method, body, headers = {}) {
    const request = Readable.from([Buffer.from(JSON.stringify(body ?? {}))]);
    request.method = method;
    request.headers = headers;
    const reply = {
      status: 0,
      headers: {},
      body: '',
      writeHead(status, headersOut) { this.status = status; this.headers = headersOut; },
      end(text) { this.body = text; },
    };
    await route.handler(request, reply);
    return { status: reply.status, body: JSON.parse(reply.body || '{}') };
  }

  let out = await callHandler(routes.get('/liquid-glass/island/config'), 'POST', { recentToolsCapacity: 3 }, {
    'x-island-token': token,
    origin: 'http://127.0.0.1:28488',
  });
  assert.equal(out.status, 200);
  assert.equal(JSON.parse(await readFile(configPath, 'utf8')).recentToolsCapacity, 3);

  out = await callHandler(routes.get('/liquid-glass/island/config'), 'POST', { recentToolsCapacity: 4 }, {
    origin: 'http://127.0.0.1:28488',
  });
  assert.equal(out.status, 403);

  out = await callHandler(routes.get('/liquid-glass/island/jump'), 'POST', { sessionId: 'sess-1' }, {
    'x-island-token': token,
    origin: 'http://127.0.0.1:28488',
  });
  assert.equal(out.status, 202);
  assert.equal(out.body.jump.sessionId, 'sess-1');

  const health = await (await routes.get('/liquid-glass/island/health').resource(new Request('http://127.0.0.1:28488/liquid-glass/island/health'))).json();
  assert.equal(health.hostAlive, true);
  assert.equal(health.pendingApprovals, 0);

  const capabilities = await (await routes.get('/liquid-glass/island/capabilities').resource(new Request('http://127.0.0.1:28488/liquid-glass/island/capabilities'))).json();
  assert.ok(Array.isArray(capabilities.native));
  assert.equal(capabilities.plugins.length, 1);
  assert.equal(capabilities.plugins[0].status, 'running');
});
