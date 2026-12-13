/**
 * Dynamic Island host control plane.
 *
 * The island is a projection, not an authority: this module observes the
 * public Session/Agent/Subagent event streams, folds them into a serialisable
 * state document, and serves that document over loopback HTTP.  Approvals and
 * questions are answered by the main Harness UI, so the island never registers
 * a competing waterfall listener; it only mirrors the same session events and
 * lets the presentation layer call the existing pending-interaction objects.
 *
 * Failure isolation: every listener is wrapped, listeners never call next(),
 * and a broken producer can only mark this plane degraded.
 */
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg, platform, release, totalmem, uptime } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { homedir } from 'node:os';

import { jsonResponse } from './wallpaper.js';

export const ISLAND_SCHEMA_VERSION = '1.1.0';
export const ISLAND_STATE_PATH = '/liquid-glass/island/state';
export const ISLAND_HEALTH_PATH = '/liquid-glass/island/health';
export const ISLAND_CAPABILITIES_PATH = '/liquid-glass/island/capabilities';
export const ISLAND_CONFIG_PATH = '/liquid-glass/island/config';
export const ISLAND_JUMP_PATH = '/liquid-glass/island/jump';
export const ISLAND_JUMP_ACK_PATH = '/liquid-glass/island/jump/ack';

/** Status vocabulary shared with the client projection. */
export const ISLAND_STATUSES = Object.freeze([
  'idle',
  'thinking',
  'tool_running',
  'awaiting_approval',
  'awaiting_input',
  'completed',
  'failed',
  'cancelled',
]);

export const DEFAULT_ISLAND_CONFIG = Object.freeze({
  schemaVersion: ISLAND_SCHEMA_VERSION,
  heartbeatIntervalMs: 3000,
  staleTimeoutMs: 30000,
  evictionTimeoutMs: 300000,
  approvalTimeoutMs: 30000,
  recentToolsCapacity: 8,
  questionRefreshIntervalMs: 2500,
  contextWarnRatio: 0.7,
  contextCriticalRatio: 0.9,
  activeWorkspacePath: '',
  autoMode: false,
  strictFocus: false,
  weights: Object.freeze({
    approval: 1000,
    failure: 120,
    recency: 25,
    subagents: 8,
    workspace: 15,
    recencyTauMs: 300000,
  }),
  systemProbe: Object.freeze({ enabled: true, intervalMs: 2000 }),
  // Weather is decor, not a control surface. It is sampled in the background and
  // degrades to "loading"/"error" without touching session state or IPC.
  weather: Object.freeze({ enabled: true, city: '杭州', refreshIntervalMs: 1800000 }),
  pricing: null,
});

function pad2(value) {
  return String(value).padStart(2, '0');
}

function finiteNumber(value, fallback, min = 0, max = Number.POSITIVE_INFINITY) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function dayKey(epochMs) {
  const date = new Date(epochMs);
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

/** DeepSeek's standard pricing day: off-peak 00:30-08:30 Beijing time on
 * weekdays, plus all day Saturday and Sunday; everything else is peak. Used
 * whenever no custom pricing table is configured, so the 峰/谷 split works
 * out of the box instead of dumping every token into one bucket. */
const DEEPSEEK_DEFAULT_PEAK_WINDOWS = Object.freeze([
  { startHour: 8.5, endHour: 24 },
  { startHour: 0, endHour: 0.5 },
]);

/** True when the given instant falls inside a peak window. Beijing weekends
 * are off-peak all day (DeepSeek pricing), overriding any window; custom
 * windows from the pricing table win on weekdays, otherwise the standard
 * DeepSeek window applies. Everything is evaluated in Asia/Shanghai
 * regardless of the machine clock's own timezone. */
export function isPeakNow(pricing, date = new Date()) {
  // DeepSeek's pricing day is Beijing time; the machine clock may be anywhere.
  let hour;
  let beijingWeekday = '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0)
      + Number(parts.find((part) => part.type === 'minute')?.value ?? 0) / 60;
    beijingWeekday = parts.find((part) => part.type === 'weekday')?.value ?? '';
  } catch {
    hour = date.getHours() + date.getMinutes() / 60;
    beijingWeekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()];
  }
  if (beijingWeekday === 'Sat' || beijingWeekday === 'Sun') return false;
  const windows =
    pricing && Array.isArray(pricing.peakWindows) && pricing.peakWindows.length > 0
      ? pricing.peakWindows
      : DEEPSEEK_DEFAULT_PEAK_WINDOWS;
  return windows.some((window) => (
    window.startHour <= window.endHour
      ? hour >= window.startHour && hour < window.endHour
      : hour >= window.startHour || hour < window.endHour
  ));
}

/** Normalise a user-supplied pricing table; absent rates disable cost output. */
export function normalizePricing(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cacheHit = finiteNumber(raw.cacheHitPerMillion, NaN);
  const cacheMiss = finiteNumber(raw.cacheMissPerMillion, NaN);
  const output = finiteNumber(raw.outputPerMillion, NaN);
  if (!Number.isFinite(cacheHit) || !Number.isFinite(cacheMiss) || !Number.isFinite(output)) return null;
  const windows = Array.isArray(raw.peakWindows)
    ? raw.peakWindows
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        startHour: finiteNumber(item.startHour, 0, 0, 24),
        endHour: finiteNumber(item.endHour, 0, 0, 24),
      }))
    : [];
  return {
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim().slice(0, 8) : 'USD',
    cacheHitPerMillion: cacheHit,
    cacheMissPerMillion: cacheMiss,
    outputPerMillion: output,
    peakMultiplier: finiteNumber(raw.peakMultiplier, 1, 0, 100),
    peakWindows: windows,
  };
}

function normalizeWeights(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const base = DEFAULT_ISLAND_CONFIG.weights;
  return {
    approval: finiteNumber(input.approval, base.approval, 0, 1e9),
    failure: finiteNumber(input.failure, base.failure, 0, 1e9),
    recency: finiteNumber(input.recency, base.recency, 0, 1e9),
    subagents: finiteNumber(input.subagents, base.subagents, 0, 1e9),
    workspace: finiteNumber(input.workspace, base.workspace, 0, 1e9),
    recencyTauMs: finiteNumber(input.recencyTauMs, base.recencyTauMs, 1, 86400000),
  };
}

/** Merge a partial config over the defaults, dropping unknown keys. */
export function normalizeIslandConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const probe = input.systemProbe && typeof input.systemProbe === 'object' ? input.systemProbe : {};
  const weather = input.weather && typeof input.weather === 'object' ? input.weather : {};
  return {
    schemaVersion: ISLAND_SCHEMA_VERSION,
    heartbeatIntervalMs: finiteNumber(input.heartbeatIntervalMs, DEFAULT_ISLAND_CONFIG.heartbeatIntervalMs, 250, 60000),
    staleTimeoutMs: finiteNumber(input.staleTimeoutMs, DEFAULT_ISLAND_CONFIG.staleTimeoutMs, 1000, 3600000),
    evictionTimeoutMs: finiteNumber(input.evictionTimeoutMs, DEFAULT_ISLAND_CONFIG.evictionTimeoutMs, 1000, 86400000),
    approvalTimeoutMs: finiteNumber(input.approvalTimeoutMs, DEFAULT_ISLAND_CONFIG.approvalTimeoutMs, 5000, 300000),
    recentToolsCapacity: Math.round(finiteNumber(input.recentToolsCapacity, DEFAULT_ISLAND_CONFIG.recentToolsCapacity, 1, 64)),
    questionRefreshIntervalMs: finiteNumber(input.questionRefreshIntervalMs, DEFAULT_ISLAND_CONFIG.questionRefreshIntervalMs, 500, 60000),
    contextWarnRatio: finiteNumber(input.contextWarnRatio, DEFAULT_ISLAND_CONFIG.contextWarnRatio, 0.05, 0.99),
    contextCriticalRatio: finiteNumber(input.contextCriticalRatio, DEFAULT_ISLAND_CONFIG.contextCriticalRatio, 0.1, 1),
    activeWorkspacePath: typeof input.activeWorkspacePath === 'string' ? input.activeWorkspacePath.slice(0, 4096) : '',
    autoMode: input.autoMode === true,
    strictFocus: input.strictFocus === true,
    weights: normalizeWeights(input.weights),
    systemProbe: {
      enabled: probe.enabled !== false,
      intervalMs: finiteNumber(probe.intervalMs, DEFAULT_ISLAND_CONFIG.systemProbe.intervalMs, 500, 60000),
    },
    weather: {
      enabled: weather.enabled !== false,
      city: typeof weather.city === 'string' ? weather.city.trim().slice(0, 80) : '',
      refreshIntervalMs: finiteNumber(weather.refreshIntervalMs, DEFAULT_ISLAND_CONFIG.weather.refreshIntervalMs, 300000, 21600000),
    },
    pricing: normalizePricing(input.pricing),
  };
}

/** Create the mutable reducer record for one Session. */
export function createSessionRecord(header = {}, now = Date.now()) {
  const sessionId = String(header.id ?? header.sessionId ?? '');
  const cwd = typeof header.cwd === 'string' ? header.cwd : '';
  return {
    sessionId,
    title: cwd ? basename(cwd) : '',
    cwd,
    workspaceId: cwd,
    parentSessionId: header.parentSession ? String(header.parentSession) : null,
    origin: header.origin === 'subagent' ? 'subagent' : null,
    isSubagent: header.origin === 'subagent',
    delegationDepth: Number.isFinite(header.delegationDepth) ? header.delegationDepth : 0,
    status: 'idle',
    startedAt: Number.isFinite(header.createdAt) ? header.createdAt : now,
    lastActivityAt: now,
    completedAt: null,
    turn: 0,
    step: 0,
    label: 'Idle',
    recentTools: [],
    // PTC inner tool calls: approval/asked targets a subCallId whose arguments
    // arrive in tool/ptc-dispatch-start, not in the outer run_code tool/call.
    ptcCalls: [],
    usage: {
      uncachedInputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      toolCallCount: 0,
    },
    subagents: new Map(),
    approval: null,
    questionCount: 0,
    questionCallId: null,
    questionAt: null,
    error: null,
  };
}

function textOfContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join(' ');
}

function titleFromMessage(message) {
  const text = textOfContent(message?.content).replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > 72 ? text.slice(0, 71) + '…' : text;
}

function mapTurnEndReason(reason) {
  if (reason === 'completed') return { status: 'completed', error: null };
  if (reason === 'max-tokens') return { status: 'completed', error: 'max-tokens' };
  if (reason && typeof reason === 'object' && reason.error) {
    const failure = reason.error;
    return {
      status: 'failed',
      error: typeof failure?.message === 'string' ? failure.message : (failure?.name ?? 'model failure'),
    };
  }
  return { status: 'cancelled', error: null };
}

function trimRecentTools(record, capacity) {
  if (record.recentTools.length > capacity) record.recentTools.splice(0, record.recentTools.length - capacity);
}

const APPROVAL_DETAIL_LIMIT = 4000;

function approvalDetailText(kind, text) {
  const normalized = typeof text === 'string' ? text : '';
  if (!normalized.trim()) return null;
  return {
    kind,
    text: normalized.length > APPROVAL_DETAIL_LIMIT ? normalized.slice(0, APPROVAL_DETAIL_LIMIT) : normalized,
    truncated: normalized.length > APPROVAL_DETAIL_LIMIT,
  };
}

function approvalField(args, names) {
  for (const name of names) {
    const value = args?.[name];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

/**
 * Derive the human-visible operation from a tool call's JSON arguments. The
 * main Harness approval card gets this from each tool's own detail slot; the
 * island only has the session event stream, so it reconstructs the useful part
 * (command, path, URL, query or code) here.
 *
 * toolName matters for edit/write: for those the useful operation is the file
 * path plus the old/new text, not just the path.
 */
export function approvalDetailFromArguments(raw, toolName = '') {
  if (raw === undefined || raw === null || raw === '') return null;
  let args = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return null;
    try {
      args = JSON.parse(text);
    } catch {
      return approvalDetailText('arguments', raw);
    }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return typeof raw === 'string' ? approvalDetailText('arguments', raw) : null;
  }
  const tool = typeof toolName === 'string' ? toolName.toLowerCase() : '';
  const path = approvalField(args, ['file_path', 'filePath', 'path', 'filename', 'file']);

  if (tool === 'write') {
    const content = approvalField(args, ['content', 'text', 'data']);
    const parts = [path, content].filter(Boolean);
    if (parts.length) return approvalDetailText('code', parts.join('\n\n'));
  }

  if (tool === 'edit' || tool === 'str_replace' || tool === 'str-replace') {
    const oldText = typeof args.old_string === 'string' ? args.old_string : '';
    const newText = typeof args.new_string === 'string' ? args.new_string : '';
    if (oldText || newText) {
      const parts = [];
      if (path) parts.push(path);
      if (oldText) parts.push('--- old_string\n' + oldText);
      if (newText) parts.push('+++ new_string\n' + newText);
      return approvalDetailText('code', parts.join('\n\n'));
    }
    if (path) return approvalDetailText('path', path);
  }

  const command = approvalField(args, ['command', 'cmd', 'script']);
  if (command) return approvalDetailText('command', command);
  if (path) return approvalDetailText('path', path);
  const url = approvalField(args, ['url', 'uri', 'href']);
  if (url) return approvalDetailText('url', url);
  const query = approvalField(args, ['query', 'pattern', 'glob']);
  if (query) {
    const scope = approvalField(args, ['path', 'file_path', 'filePath']);
    return approvalDetailText('query', scope && scope !== query ? query + '\n' + scope : query);
  }
  const code = approvalField(args, ['patch', 'diff', 'code', 'source']);
  if (code) return approvalDetailText('code', code);
  try {
    return approvalDetailText('arguments', JSON.stringify(args, null, 2));
  } catch {
    return approvalDetailText('arguments', String(raw));
  }
}

function trimPtcCalls(record, limit = 16) {
  if (!Array.isArray(record.ptcCalls)) record.ptcCalls = [];
  if (record.ptcCalls.length > limit) record.ptcCalls.splice(0, record.ptcCalls.length - limit);
}

/**
 * Remember an inner PTC call so its arguments can be attached to the approval
 * whose callId is the subCallId. The event order is tool/call (outer run_code),
 * tool/ptc-dispatch-start (inner tool + arguments), approval/asked (subCallId).
 */
function rememberPtcCall(record, data, now) {
  const callId = data && (data.subCallId || data.callId) ? String(data.subCallId || data.callId) : '';
  if (!callId) return null;
  const name = typeof data.name === 'string' ? data.name : 'tool';
  const detail = approvalDetailFromArguments(data.arguments, name);
  if (!Array.isArray(record.ptcCalls)) record.ptcCalls = [];
  let entry = null;
  for (let index = record.ptcCalls.length - 1; index >= 0; index -= 1) {
    if (record.ptcCalls[index].callId === callId) {
      entry = record.ptcCalls[index];
      break;
    }
  }
  if (!entry) {
    entry = { callId, name, detail: null, at: now };
    record.ptcCalls.push(entry);
  }
  entry.name = name;
  entry.at = now;
  if (detail) entry.detail = detail;
  trimPtcCalls(record);
  if (record.approval && !record.approval.detail && record.approval.callId === callId && detail) {
    record.approval.detail = { ...detail };
  }
  return entry;
}

function approvalDetailForCall(record, callId, toolName) {
  if (callId) {
    for (const pool of [record.ptcCalls, record.recentTools]) {
      if (!Array.isArray(pool)) continue;
      for (let index = pool.length - 1; index >= 0; index -= 1) {
        const entry = pool[index];
        if (entry.callId === callId && entry.detail) return entry.detail;
      }
    }
  }
  // Only use the name-based fallback when the approval has no callId. Matching
  // a different call of the same tool would show the wrong command/path, which
  // is worse than showing only the reason.
  if (!callId && toolName) {
    for (let index = record.recentTools.length - 1; index >= 0; index -= 1) {
      const entry = record.recentTools[index];
      if (entry.name === toolName && entry.status === 'running' && entry.detail) return entry.detail;
    }
  }
  return null;
}

/**
 * Fold one Session event into a record. Exported as the reducer's contract for
 * replay tests; the runtime uses the same function for live events.
 */
export function applySessionEvent(record, event, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const capacity = Math.round(finiteNumber(options.capacity, DEFAULT_ISLAND_CONFIG.recentToolsCapacity, 1, 64));
  const data = event?.data ?? {};
  record.lastActivityAt = Number.isFinite(event?.time) ? event.time : now;
  switch (event?.type) {
    case 'turn/start': {
      record.turn = Number.isFinite(data.turn) ? data.turn : record.turn + 1;
      record.step = 0;
      record.status = 'thinking';
      record.label = 'Turn ' + record.turn;
      record.error = null;
      record.completedAt = null;
      record.approval = null;
      break;
    }
    case 'step/start': {
      if (Number.isFinite(data.step)) record.step = data.step;
      if (record.status !== 'awaiting_approval' && record.status !== 'awaiting_input') {
        record.status = 'thinking';
        record.label = 'Thinking';
      }
      break;
    }
    case 'tool/call': {
      const name = typeof data.name === 'string' ? data.name : 'tool';
      const callId = data.callId ? String(data.callId) : '';
      const detail = approvalDetailFromArguments(data.arguments, name);
      record.status = 'tool_running';
      record.label = name;
      record.usage.toolCallCount += 1;
      record.recentTools.push({
        callId,
        name,
        status: 'running',
        at: record.lastActivityAt,
        endedAt: null,
        ...(detail ? { detail } : {}),
      });
      if (record.approval && !record.approval.detail && record.approval.callId === callId && detail) {
        record.approval.detail = { ...detail };
      }
      trimRecentTools(record, capacity);
      break;
    }
    case 'tool/ptc-dispatch-start':
    case 'tool/ptc-dispatch': {
      // The approval target is an inner PTC tool. Its exact arguments are only
      // on this event; keep them keyed by subCallId so approval/asked can attach
      // the real command/path instead of just the tool name.
      const entry = rememberPtcCall(record, data, record.lastActivityAt);
      if (entry && record.status === 'tool_running') record.label = entry.name;
      break;
    }
    case 'tool/result': {
      const callId = data.message?.toolCallId ? String(data.message.toolCallId) : '';
      const failed = Boolean(data.error) || data.message?.isError === true;
      for (let index = record.recentTools.length - 1; index >= 0; index -= 1) {
        const entry = record.recentTools[index];
        if (entry.callId === callId && entry.status === 'running') {
          entry.status = failed ? 'error' : 'ok';
          entry.endedAt = record.lastActivityAt;
          if (failed) entry.error = data.error?.name ?? 'tool error';
          break;
        }
      }
      if (record.status !== 'awaiting_approval' && record.status !== 'awaiting_input') {
        record.status = 'thinking';
        record.label = 'Thinking';
      }
      break;
    }
    case 'assistant/message': {
      const usage = data.usage;
      if (usage && typeof usage === 'object') {
        record.usage.uncachedInputTokens += finiteNumber(usage.inputTokens, 0);
        record.usage.cacheReadTokens += finiteNumber(usage.cacheReadTokens, 0);
        record.usage.cacheWriteTokens += finiteNumber(usage.cacheWriteTokens, 0);
        record.usage.outputTokens += finiteNumber(usage.outputTokens, 0);
      }
      if (record.status !== 'awaiting_approval' && record.status !== 'awaiting_input') {
        record.status = 'thinking';
        record.label = 'Thinking';
      }
      break;
    }
    case 'approval/asked': {
      const toolName = typeof data.toolName === 'string' ? data.toolName : 'tool';
      const callId = data.callId ? String(data.callId) : null;
      const detail = approvalDetailForCall(record, callId, toolName);
      record.status = 'awaiting_approval';
      record.label = 'Approval: ' + (data.toolName || 'tool');
      record.approval = {
        id: data.id ? String(data.id) : '',
        toolName,
        callId,
        reason: typeof data.reason === 'string' ? data.reason : null,
        askedAt: record.lastActivityAt,
        ...(detail ? { detail: { ...detail } } : {}),
      };
      break;
    }
    case 'approval/decided': {
      const id = data.id ? String(data.id) : '';
      if (!record.approval || !id || record.approval.id === id) record.approval = null;
      if (record.status === 'awaiting_approval') {
        record.status = 'thinking';
        record.label = 'Thinking';
      }
      break;
    }
    case 'turn/end': {
      const mapped = mapTurnEndReason(data.reason);
      record.status = mapped.status;
      record.completedAt = record.lastActivityAt;
      record.error = mapped.error;
      record.approval = null;
      record.label = mapped.status === 'completed'
        ? 'Completed'
        : mapped.status === 'failed' ? 'Failed' : 'Cancelled';
      break;
    }
    case 'user/message': {
      if (!record.title) {
        const title = titleFromMessage(data);
        if (title) record.title = title;
      }
      break;
    }
    default:
      break;
  }
  return record;
}

/** Lower status changes from the independent Agent runtime. */
export function applyAgentStatus(record, status, now = Date.now()) {
  if (status === 'running') {
    if (record.status === 'idle' || record.status === 'completed') {
      record.status = 'thinking';
      record.label = 'Thinking';
    }
  } else if (status === 'idle') {
    if (record.status === 'thinking' || record.status === 'tool_running') {
      record.status = 'idle';
      record.label = 'Idle';
    }
  }
  record.lastActivityAt = Math.max(record.lastActivityAt, now);
  return record;
}

/** Compute the scalar priority used by the arbiter; higher wins. */
export function islandPriority(session, now = Date.now(), weights = DEFAULT_ISLAND_CONFIG.weights) {
  const status = session?.status;
  const lastActivity = Number.isFinite(session?.lastActivityAt) ? session.lastActivityAt : now;
  const age = Math.max(0, now - lastActivity);
  const tau = finiteNumber(weights.recencyTauMs, DEFAULT_ISLAND_CONFIG.weights.recencyTauMs, 1);
  const activeSubagents = Number.isFinite(session?.subagentCount) ? session.subagentCount : 0;
  return (weights.approval * (status === 'awaiting_approval' || status === 'awaiting_input' ? 1 : 0))
    + (weights.failure * (status === 'failed' ? 1 : 0))
    + (weights.recency * Math.exp(-age / tau))
    + (weights.subagents * Math.log1p(activeSubagents))
    + (weights.workspace * (session?.workspaceId && session.workspaceId === weights.activeWorkspacePath ? 1 : 0));
}

function cacheHitRatio(usage) {
  const input = usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return input > 0 ? usage.cacheReadTokens / input : 0;
}

function contextHealth(ratio, config) {
  if (!(ratio > 0)) return 'green';
  if (ratio >= config.contextCriticalRatio) return 'red';
  if (ratio >= config.contextWarnRatio) return 'yellow';
  return 'green';
}

function emptyTokenBucket() {
  return {
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    toolCallCount: 0,
  };
}

function addInto(target, source) {
  target.uncachedInputTokens += source.uncachedInputTokens;
  target.cacheReadTokens += source.cacheReadTokens;
  target.cacheWriteTokens += source.cacheWriteTokens;
  target.outputTokens += source.outputTokens;
  target.toolCallCount += source.toolCallCount;
  return target;
}

function dailyBucket() {
  return { peak: emptyTokenBucket(), offPeak: emptyTokenBucket() };
}

function costOfTokens(tokens, pricing, peak) {
  if (!pricing) return 0;
  const miss = tokens.uncachedInputTokens + tokens.cacheWriteTokens;
  const multiplier = peak ? pricing.peakMultiplier : 1;
  return ((tokens.cacheReadTokens / 1e6) * pricing.cacheHitPerMillion
    + (miss / 1e6) * pricing.cacheMissPerMillion
    + (tokens.outputTokens / 1e6) * pricing.outputPerMillion) * multiplier;
}

/** Create the persisted daily usage store. */
export function createUsageStore(file, getPricing) {
  let days = {};
  let dirty = false;
  let timer = null;
  let loaded = false;

  function prune(now = Date.now()) {
    const keep = new Set();
    for (let index = 0; index < 30; index += 1) keep.add(dayKey(now - index * 86400000));
    for (const key of Object.keys(days)) if (!keep.has(key)) delete days[key];
  }

  async function load() {
    if (loaded) return;
    loaded = true;
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.days && typeof parsed.days === 'object') {
        for (const [key, raw] of Object.entries(parsed.days)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !raw || typeof raw !== 'object') continue;
          const bucket = dailyBucket();
          for (const side of ['peak', 'offPeak']) {
            const input = raw[side];
            if (!input || typeof input !== 'object') continue;
            bucket[side] = {
              uncachedInputTokens: finiteNumber(input.uncachedInputTokens, 0),
              cacheReadTokens: finiteNumber(input.cacheReadTokens, 0),
              cacheWriteTokens: finiteNumber(input.cacheWriteTokens, 0),
              outputTokens: finiteNumber(input.outputTokens, 0),
              toolCallCount: finiteNumber(input.toolCallCount, 0),
            };
          }
          days[key] = bucket;
        }
      }
    } catch {
      days = {};
    }
    prune();
  }

  function writeConfigSync() {
    try {
      mkdirSync(dirname(file), { recursive: true });
      const text = JSON.stringify({ version: 1, days }, null, 2);
      const temp = file + '.tmp-' + process.pid;
      writeFileSync(temp, text, { encoding: 'utf8', mode: 0o600 });
      renameSync(temp, file);
    } catch {
      // Usage history is best effort; losing it must never take the host down.
    }
  }

  async function flush() {
    if (!dirty) return;
    dirty = false;
    try {
      prune();
      await mkdir(dirname(file), { recursive: true });
      const text = JSON.stringify({ version: 1, days }, null, 2);
      const temp = file + '.tmp-' + process.pid;
      await writeFile(temp, text, { encoding: 'utf8', mode: 0o600 });
      await rename(temp, file);
    } catch {
      dirty = true;
    }
  }

  function schedule() {
    dirty = true;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, 1500);
    timer.unref?.();
  }

  function record(usage, now = Date.now()) {
    if (!usage || typeof usage !== 'object') return;
    const key = dayKey(now);
    const bucket = days[key] ?? dailyBucket();
    days[key] = bucket;
    const side = isPeakNow(getPricing(), new Date(now)) ? 'peak' : 'offPeak';
    bucket[side].uncachedInputTokens += finiteNumber(usage.inputTokens, 0);
    bucket[side].cacheReadTokens += finiteNumber(usage.cacheReadTokens, 0);
    bucket[side].cacheWriteTokens += finiteNumber(usage.cacheWriteTokens, 0);
    bucket[side].outputTokens += finiteNumber(usage.outputTokens, 0);
    schedule();
  }

  function recordToolCall(now = Date.now()) {
    const key = dayKey(now);
    const bucket = days[key] ?? dailyBucket();
    days[key] = bucket;
    bucket[isPeakNow(getPricing(), new Date(now)) ? 'peak' : 'offPeak'].toolCallCount += 1;
    schedule();
  }

  function window(daysBack, now = Date.now()) {
    const total = emptyTokenBucket();
    const pricing = getPricing();
    let cost = 0;
    for (let index = 0; index < daysBack; index += 1) {
      const bucket = days[dayKey(now - index * 86400000)];
      if (!bucket) continue;
      addInto(total, bucket.peak);
      addInto(total, bucket.offPeak);
      cost += costOfTokens(bucket.peak, pricing, true) + costOfTokens(bucket.offPeak, pricing, false);
    }
    const input = total.uncachedInputTokens + total.cacheReadTokens + total.cacheWriteTokens;
    return {
      ...total,
      cacheHitRatio: input > 0 ? total.cacheReadTokens / input : 0,
      estimatedCost: pricing ? Math.round(cost * 1e6) / 1e6 : null,
      currency: pricing?.currency ?? null,
    };
  }

  function snapshot(now = Date.now()) {
    return {
      today: window(1, now),
      rolling7d: window(7, now),
      rolling30d: window(30, now),
    };
  }

  return { load, record, recordToolCall, snapshot, flush, flushSync: writeConfigSync, prune };
}

function distanceRatio(memory) {
  return memory.total > 0 ? memory.used / memory.total : 0;
}

/** Sample local system resources. GPU load and temperature need OS-specific APIs. */
export function createSystemProbe(getConfig) {
  let previous = null;
  let cached = null;
  return function probe(now = Date.now(), force = false) {
    const config = getConfig();
    if (!config.systemProbe.enabled) {
      return {
        enabled: false,
        sampledAt: now,
        availability: { cpu: false, gpu: false, temperature: false },
        gpu: null,
        temperatureC: null,
      };
    }
    if (!force && cached && now - cached.sampledAt < config.systemProbe.intervalMs) return cached.value;
    const list = cpus();
    let idle = 0;
    let total = 0;
    for (const cpu of list) {
      const times = cpu.times;
      idle += times.idle;
      total += times.user + times.nice + times.sys + times.idle + times.irq;
    }
    let usagePercent;
    if (previous && total > previous.total) {
      const totalDiff = total - previous.total;
      const idleDiff = idle - previous.idle;
      usagePercent = Math.max(0, Math.min(100, ((totalDiff - idleDiff) / totalDiff) * 100));
    } else {
      usagePercent = total > 0 ? Math.max(0, Math.min(100, ((total - idle) / total) * 100)) : 0;
    }
    previous = { idle, total, at: now };
    const memoryTotal = totalmem();
    const memoryFree = freemem();
    const processMemory = process.memoryUsage();
    const value = {
      enabled: true,
      sampledAt: now,
      platform: platform(),
      release: release(),
      uptimeSec: Math.round(uptime()),
      cpu: {
        usagePercent: Math.round(usagePercent * 10) / 10,
        count: list.length,
        model: list[0]?.model ?? '',
      },
      memory: {
        totalBytes: memoryTotal,
        freeBytes: memoryFree,
        usedBytes: memoryTotal - memoryFree,
        ratio: distanceRatio({ total: memoryTotal, used: memoryTotal - memoryFree }),
      },
      load: {
        one: loadavg()[0] ?? 0,
        five: loadavg()[1] ?? 0,
        fifteen: loadavg()[2] ?? 0,
      },
      process: {
        rssBytes: processMemory.rss,
        heapUsedBytes: processMemory.heapUsed,
        heapTotalBytes: processMemory.heapTotal,
      },
      gpu: null,
      temperatureC: null,
      availability: { cpu: true, gpu: false, temperature: false },
    };
    cached = { sampledAt: now, value };
    return value;
  };
}

/**
 * Lightweight Open-Meteo sampler for the island's date/weather strip.
 * Location is resolved from the configured city, then the public IP, then a
 * default city. Every failure is represented in the returned status; nothing
 * here is allowed to block event projection or throw into mountIsland.
 */
export function createWeatherProbe(getConfig) {
  const places = new Map();
  let value = null;
  let inFlight = null;

  async function httpJson(url, timeoutMs = 7000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { accept: 'application/json', 'user-agent': 'DSH-Island/1.0' },
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function geocode(city) {
    const data = await httpJson(
      'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(city)
      + '&count=1&language=zh&format=json',
      8000,
    );
    const item = Array.isArray(data?.results) ? data.results[0] : null;
    if (!item) return null;
    const latitude = Number(item.latitude);
    const longitude = Number(item.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    return {
      name: String(item.name || city).trim() || city,
      detail: [item.admin1, item.country].filter(Boolean).join(' · '),
      latitude,
      longitude,
      timezone: String(item.timezone || ''),
      source: 'city',
    };
  }

  async function ipPlace() {
    // ipapi.co returns 403 from mainland networks; ipwho.is is reachable and
    // CORS-friendly. Keep ipapi.co as the second opinion.
    const providers = [
      { url: 'https://ipwho.is/', read: (data) => ({ city: data.city, region: data.region, country: data.country, latitude: data.latitude, longitude: data.longitude, timezone: data.timezone?.id }) },
      { url: 'https://ipapi.co/json/', read: (data) => ({ city: data.city, region: data.region, country: data.country_name, latitude: data.latitude, longitude: data.longitude, timezone: data.timezone }) },
    ];
    for (const provider of providers) {
      try {
        const data = await httpJson(provider.url, 6000);
        const place = provider.read(data || {});
        const latitude = Number(place.latitude);
        const longitude = Number(place.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
        return {
          name: String(place.city || place.region || place.country || '').trim() || 'IP',
          detail: [place.region, place.country].filter(Boolean).join(' · '),
          latitude,
          longitude,
          timezone: String(place.timezone || ''),
          source: 'ip',
        };
      } catch {
        // try the next provider
      }
    }
    return null;
  }

  async function resolvePlace(city) {
    const key = city || '';
    const cached = places.get(key);
    if (cached && Date.now() - cached.at < 6 * 60 * 60 * 1000) return cached.place;
    let place = null;
    if (key) {
      try { place = await geocode(key); } catch { place = null; }
    }
    if (!place) {
      try { place = await ipPlace(); } catch { place = null; }
    }
    if (!place) {
      try { place = await geocode('北京'); } catch { place = null; }
    }
    if (place) places.set(key, { at: Date.now(), place });
    return place;
  }

  async function refresh(force = false) {
    const config = getConfig();
    const weather = config.weather;
    if (!weather.enabled) {
      value = { enabled: false, status: 'disabled' };
      return value;
    }
    if (!force && value && value.status !== 'error' && Date.now() - value.fetchedAt < weather.refreshIntervalMs) {
      return value;
    }
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const place = await resolvePlace(weather.city);
        if (!place) throw new Error('location unavailable');
        const data = await httpJson(
          'https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude.toFixed(4)
          + '&longitude=' + place.longitude.toFixed(4)
          + '&current=temperature_2m,apparent_temperature,is_day,weather_code,relative_humidity_2m,wind_speed_10m,precipitation'
          + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max'
          + '&timezone=auto&forecast_days=7',
          8000,
        );
        const current = data?.current && typeof data.current === 'object' ? data.current : {};
        const daily = data?.daily && typeof data.daily === 'object' ? data.daily : {};
        const high = Array.isArray(daily.temperature_2m_max) ? Number(daily.temperature_2m_max[0]) : NaN;
        const low = Array.isArray(daily.temperature_2m_min) ? Number(daily.temperature_2m_min[0]) : NaN;
        const dates = Array.isArray(daily.time) ? daily.time : [];
        const dailyList = dates.slice(0, 7).map((date, index) => ({
          date,
          weatherCode: Number.isFinite(Number(daily.weather_code?.[index])) ? Number(daily.weather_code[index]) : null,
          highC: Number.isFinite(Number(daily.temperature_2m_max?.[index])) ? Number(daily.temperature_2m_max[index]) : null,
          lowC: Number.isFinite(Number(daily.temperature_2m_min?.[index])) ? Number(daily.temperature_2m_min[index]) : null,
          precipProb: Number.isFinite(Number(daily.precipitation_probability_max?.[index])) ? Number(daily.precipitation_probability_max[index]) : null,
          sunrise: typeof daily.sunrise?.[index] === 'string' ? daily.sunrise[index] : '',
          sunset: typeof daily.sunset?.[index] === 'string' ? daily.sunset[index] : '',
          uv: Number.isFinite(Number(daily.uv_index_max?.[index])) ? Number(daily.uv_index_max[index]) : null,
        }));
        value = {
          enabled: true,
          status: 'ready',
          city: place.name,
          region: place.detail,
          source: place.source,
          latitude: place.latitude,
          longitude: place.longitude,
          timezone: String(data?.timezone || place.timezone || ''),
          temperatureC: Number.isFinite(Number(current.temperature_2m)) ? Number(current.temperature_2m) : null,
          apparentC: Number.isFinite(Number(current.apparent_temperature)) ? Number(current.apparent_temperature) : null,
          humidity: Number.isFinite(Number(current.relative_humidity_2m)) ? Number(current.relative_humidity_2m) : null,
          windKph: Number.isFinite(Number(current.wind_speed_10m)) ? Number(current.wind_speed_10m) : null,
          precipitationMm: Number.isFinite(Number(current.precipitation)) ? Number(current.precipitation) : null,
          weatherCode: Number.isFinite(Number(current.weather_code)) ? Number(current.weather_code) : null,
          isDay: current.is_day !== 0,
          highC: Number.isFinite(high) ? high : null,
          lowC: Number.isFinite(low) ? low : null,
          daily: dailyList,
          observedAt: typeof current.time === 'string' ? current.time : null,
          fetchedAt: Date.now(),
          error: null,
        };
      } catch (error) {
        value = {
          enabled: true,
          status: value && value.status === 'ready' ? 'stale' : 'error',
          city: value?.city || '',
          region: value?.region || '',
          temperatureC: value?.temperatureC ?? null,
          weatherCode: value?.weatherCode ?? null,
          isDay: value?.isDay ?? true,
          highC: value?.highC ?? null,
          lowC: value?.lowC ?? null,
          humidity: value?.humidity ?? null,
          windKph: value?.windKph ?? null,
          precipitationMm: value?.precipitationMm ?? null,
          daily: Array.isArray(value?.daily) ? value.daily : [],
          fetchedAt: value?.fetchedAt || Date.now(),
          error: String(error?.message ?? error),
        };
      } finally {
        inFlight = null;
      }
      return value;
    })();
    return inFlight;
  }

  function snapshot() {
    if (value) return value;
    return {
      enabled: getConfig().weather.enabled !== false,
      status: getConfig().weather.enabled === false ? 'disabled' : 'loading',
      city: '',
      temperatureC: null,
      weatherCode: null,
      isDay: true,
      highC: null,
      lowC: null,
      humidity: null,
      windKph: null,
      daily: [],
      fetchedAt: 0,
      error: null,
    };
  }

  return { refresh, snapshot };
}

function nativeCapabilities(degradedReasons, config) {
  const hasSessions = !degradedReasons.has('session-store-unavailable');
  const hasQuestions = !degradedReasons.has('session-projections-unavailable');
  return [
    { id: 'island/core-state', name: 'Island core state', version: ISLAND_SCHEMA_VERSION, status: hasSessions ? 'running' : 'degraded', dependencies: [], interfaces: [{ type: 'http', entry: ISLAND_STATE_PATH }] },
    { id: 'island/arbiter', name: 'Session arbiter', version: ISLAND_SCHEMA_VERSION, status: 'running', dependencies: ['island/core-state'], interfaces: [{ type: 'state-slice', entry: 'sessions[].priority' }] },
    { id: 'island/approval-bridge', name: 'Approval bridge', version: ISLAND_SCHEMA_VERSION, status: hasSessions ? 'running' : 'degraded', dependencies: ['island/core-state'], interfaces: [{ type: 'event', entry: 'approval/asked' }, { type: 'event', entry: 'approval/decided' }] },
    { id: 'island/question-channel', name: 'Question channel', version: ISLAND_SCHEMA_VERSION, status: hasQuestions ? 'running' : 'degraded', dependencies: ['island/core-state', 'sessionProjections'], interfaces: [{ type: 'projection', entry: 'userQuestions' }] },
    { id: 'island/session-jump', name: 'Session jump proxy', version: ISLAND_SCHEMA_VERSION, status: 'running', dependencies: ['island/core-state'], interfaces: [{ type: 'http', entry: ISLAND_JUMP_PATH }] },
    { id: 'island/usage-telemetry', name: 'Usage telemetry', version: ISLAND_SCHEMA_VERSION, status: 'running', dependencies: ['island/core-state'], interfaces: [{ type: 'state-slice', entry: 'usageWindows' }] },
    { id: 'island/system-probe', name: 'System probe', version: ISLAND_SCHEMA_VERSION, status: config.systemProbe.enabled ? 'running' : 'stopped', dependencies: [], interfaces: [{ type: 'state-slice', entry: 'system' }] },
    { id: 'island/weather-calendar', name: 'Weather and calendar', version: ISLAND_SCHEMA_VERSION, status: config.weather.enabled ? 'running' : 'stopped', dependencies: [], interfaces: [{ type: 'state-slice', entry: 'weather' }] },
    { id: 'island/focus-timer', name: 'Focus timer', version: ISLAND_SCHEMA_VERSION, status: 'running', dependencies: [], interfaces: [{ type: 'client-slice', entry: 'focus' }] },
    { id: 'island/capability-aggregator', name: 'Capability aggregator', version: ISLAND_SCHEMA_VERSION, status: degradedReasons.has('plugin-manager-unavailable') ? 'degraded' : 'running', dependencies: ['pluginManager'], interfaces: [{ type: 'http', entry: ISLAND_CAPABILITIES_PATH }] },
    { id: 'island/cross-device-bridge', name: 'Cross-device bridge', version: ISLAND_SCHEMA_VERSION, status: 'running', dependencies: ['island/core-state'], interfaces: [{ type: 'http', entry: ISLAND_STATE_PATH }] },
    { id: 'island/meta-health', name: 'Meta health', version: ISLAND_SCHEMA_VERSION, status: 'running', dependencies: ['island/core-state'], interfaces: [{ type: 'http', entry: ISLAND_HEALTH_PATH }] },
  ];
}

function pluginStatus(entry) {
  if (entry.enabled === false) return 'stopped';
  if (entry.fiberPhase === 'active') return 'running';
  if (entry.fiberPhase === 'failed') return 'stopped';
  return 'degraded';
}

function readBody(request, limit = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        finish(new Error('body too large'));
        request.destroy?.();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return finish(null, {});
      try {
        finish(null, JSON.parse(text));
      } catch {
        finish(new Error('invalid json'));
      }
    });
    request.on('error', (error) => finish(error));
    request.on('aborted', () => finish(new Error('aborted')));
  });
}

function sendJson(response, status, body, headers = {}) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
    ...headers,
  });
  response.end(text);
}

/**
 * Mount the island control plane.
 * @param {any} ctx Cordis context.
 * @param {{configPath?: string, usagePath?: string}} [options]
 * @returns {() => void} disposer
 */
export function mountIsland(ctx, options = {}) {
  const configPath = options.configPath ?? join(homedir(), '.dsh', 'dsh-island-config.json');
  const usagePath = options.usagePath ?? join(homedir(), '.dsh', 'dsh-island-usage.json');
  const hostId = randomUUID();
  const token = randomUUID();
  const startedAt = Date.now();
  let lastEventAt = 0;
  let heartbeatAt = startedAt;
  let rev = 0;
  let stateCache = null;
  let config = normalizeIslandConfig({});
  let configError = null;
  let lastReducerError = null;
  let jump = null;
  let disposed = false;

  const records = new Map();
  const waiters = new Set();
  const degradedReasons = new Set();
  const trace = [];
  const disposers = [];
  const usageStore = createUsageStore(usagePath, () => config);
  const systemProbe = createSystemProbe(() => config);
  const weatherProbe = createWeatherProbe(() => config);

  const ready = (async () => {
    try {
      const parsed = JSON.parse(await readFile(configPath, 'utf8'));
      config = normalizeIslandConfig(parsed);
    } catch (error) {
      if (error?.code !== 'ENOENT') configError = String(error?.message ?? error);
    }
    await usageStore.load();
  })();

  function bump() {
    rev += 1;
    stateCache = null;
    wake();
  }

  function wake() {
    for (const waiter of [...waiters]) {
      if (waiter.since !== rev) waiter.finish();
    }
  }

  function waitForRev(since, timeoutMs, signal) {
    if (since !== rev || disposed) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = {
        since,
        finish() {
          if (waiter.done) return;
          waiter.done = true;
          waiters.delete(waiter);
          clearTimeout(timer);
          signal?.removeEventListener?.('abort', waiter.finish);
          resolve();
        },
        done: false,
      };
      const timer = setTimeout(waiter.finish, timeoutMs);
      timer.unref?.();
      waiters.add(waiter);
      signal?.addEventListener?.('abort', waiter.finish, { once: true });
      if (since !== rev) waiter.finish();
    });
  }

  function traceEvent(sessionId, eventType, beforeStatus, afterStatus, startedNs) {
    const durationUs = Number((process.hrtime.bigint() - startedNs) / 1000n);
    trace.push({
      at: Date.now(),
      sessionId,
      eventType,
      beforeStatus,
      afterStatus,
      durationUs,
    });
    if (trace.length > 200) trace.splice(0, trace.length - 200);
  }

  function ensureRecord(session) {
    const header = session?.header ?? {};
    const id = String(header.id ?? session?.id ?? '');
    if (!id) return null;
    let record = records.get(id);
    if (!record) {
      record = createSessionRecord({ ...header, id }, Date.now());
      records.set(id, record);
    }
    return record;
  }

  function onSessionCreated(session) {
    try {
      const record = ensureRecord(session);
      if (!record) return;
      lastEventAt = Date.now();
      if (record.parentSessionId) {
        const parent = records.get(record.parentSessionId);
        if (parent) {
          parent.subagents.set(record.sessionId, {
            id: record.sessionId,
            runId: null,
            local: true,
            status: 'running',
            label: record.title || 'subagent',
            startedAt: record.startedAt,
            endedAt: null,
            stopReason: null,
          });
        }
      }
      bump();
    } catch (error) {
      lastReducerError = { at: Date.now(), event: 'session/created', message: String(error?.message ?? error) };
    }
  }

  function onSessionDisposed(session) {
    try {
      const id = String(session?.header?.id ?? session?.id ?? '');
      if (!id) return;
      records.delete(id);
      for (const record of records.values()) {
        const ref = record.subagents.get(id);
        if (ref) {
          ref.status = 'stopped';
          ref.endedAt = ref.endedAt ?? Date.now();
        }
      }
      lastEventAt = Date.now();
      bump();
    } catch (error) {
      lastReducerError = { at: Date.now(), event: 'session/disposed', message: String(error?.message ?? error) };
    }
  }

  function onSessionEvent(session, event) {
    if (!event) return;
    let record = null;
    const startedNs = process.hrtime.bigint();
    const before = null;
    try {
      record = ensureRecord(session);
      if (!record) return;
      const beforeStatus = record.status;
      lastEventAt = Date.now();
      applySessionEvent(record, event, { capacity: config.recentToolsCapacity, now: event.time ?? Date.now() });
      if (event.type === 'assistant/message' && event.data?.usage) {
        usageStore.record(event.data.usage, event.time ?? Date.now());
      }
      if (event.type === 'tool/call') usageStore.recordToolCall(event.time ?? Date.now());
      traceEvent(record.sessionId, event.type, beforeStatus, record.status, startedNs);
      bump();
    } catch (error) {
      lastReducerError = {
        at: Date.now(),
        event: String(event?.type ?? 'unknown'),
        message: String(error?.message ?? error),
      };
      if (record) {
        try {
          traceEvent(record.sessionId, String(event?.type ?? 'unknown'), record.status, record.status, startedNs);
        } catch {
          // Tracing is diagnostic only.
        }
      }
    }
  }

  function onAgentStatus(payload) {
    try {
      const id = String(payload?.agent?.id ?? '');
      if (!id) return;
      let record = records.get(id);
      if (!record) record = ensureRecord({ id, createdAt: Date.now() });
      if (!record) return;
      const before = record.status;
      applyAgentStatus(record, payload.status, Date.now());
      lastEventAt = Date.now();
      if (before !== record.status) bump();
    } catch (error) {
      lastReducerError = { at: Date.now(), event: 'agent/status', message: String(error?.message ?? error) };
    }
  }

  function onAgentError(payload) {
    try {
      const id = String(payload?.agent?.id ?? '');
      if (!id) return;
      let record = records.get(id);
      if (!record) record = ensureRecord({ id, createdAt: Date.now() });
      if (!record) return;
      record.status = 'failed';
      record.label = 'Failed';
      record.error = String(payload?.error?.message ?? payload?.error?.name ?? payload?.error ?? 'agent error');
      record.lastActivityAt = Date.now();
      lastEventAt = Date.now();
      bump();
    } catch (error) {
      lastReducerError = { at: Date.now(), event: 'agent/error', message: String(error?.message ?? error) };
    }
  }

  function onSubagentStart(info) {
    try {
      const parentId = String(info?.parentSessionId ?? '');
      const childId = String(info?.id ?? '');
      if (!parentId || !childId) return;
      const parent = records.get(parentId);
      if (parent) {
        parent.subagents.set(childId, {
          id: childId,
          runId: info.runId ? String(info.runId) : null,
          local: info.local === true,
          status: 'running',
          label: info.provider ? String(info.provider) : 'subagent',
          startedAt: Date.now(),
          endedAt: null,
          stopReason: null,
        });
      }
      let child = records.get(childId);
      if (!child) {
        child = createSessionRecord({ id: childId, parentSession: parentId, origin: 'subagent', createdAt: Date.now() }, Date.now());
        records.set(childId, child);
      }
      child.isSubagent = true;
      child.parentSessionId = parentId;
      if (child.status === 'idle' || child.status === 'completed') child.status = 'thinking';
      lastEventAt = Date.now();
      bump();
    } catch (error) {
      lastReducerError = { at: Date.now(), event: 'subagent/start', message: String(error?.message ?? error) };
    }
  }

  function onSubagentEnd(info) {
    try {
      const parentId = String(info?.parentSessionId ?? '');
      const childId = String(info?.id ?? '');
      if (!parentId || !childId) return;
      const parent = records.get(parentId);
      const ref = parent?.subagents.get(childId);
      if (ref) {
        ref.status = 'stopped';
        ref.endedAt = Date.now();
        ref.stopReason = info.stopReason ? String(info.stopReason) : null;
      }
      const child = records.get(childId);
      if (child) {
        const terminal = info.stopReason === 'completed' ? 'completed'
          : info.stopReason === 'cancelled' ? 'cancelled'
            : info.stopReason ? 'failed' : child.status;
        child.status = terminal;
        child.completedAt = child.completedAt ?? Date.now();
        child.label = terminal === 'completed' ? 'Completed' : terminal === 'failed' ? 'Failed' : 'Cancelled';
      }
      lastEventAt = Date.now();
      bump();
    } catch (error) {
      lastReducerError = { at: Date.now(), event: 'subagent/end', message: String(error?.message ?? error) };
    }
  }

  function attach(event, handler) {
    try {
      const result = ctx.on(event, handler);
      if (typeof result === 'function') disposers.push(result);
      else if (result && typeof result.dispose === 'function') disposers.push(() => result.dispose());
    } catch (error) {
      lastReducerError = { at: Date.now(), event, message: String(error?.message ?? error) };
    }
  }

  attach('session/created', onSessionCreated);
  attach('session/disposed', onSessionDisposed);
  attach('session/event', onSessionEvent);
  attach('agent/status', onAgentStatus);
  attach('agent/error', onAgentError);
  attach('subagent/start', onSubagentStart);
  attach('subagent/end', onSubagentEnd);

  let heartbeatTimer = null;
  let questionTimer = null;
  let weatherTimer = null;

  function ensureService(name, reason) {
    const service = typeof ctx.get === 'function' ? ctx.get(name) : undefined;
    if (!service) degradedReasons.add(reason);
    return service;
  }

  async function refreshQuestions() {
    const projections = typeof ctx.get === 'function' ? ctx.get('sessionProjections') : undefined;
    const store = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined;
    if (!projections || typeof projections.snapshot !== 'function') {
      degradedReasons.add('session-projections-unavailable');
      return;
    }
    degradedReasons.delete('session-projections-unavailable');
    let changed = false;
    for (const record of [...records.values()]) {
      if (record.isSubagent) continue;
      const session = store && typeof store.get === 'function' ? store.get(record.sessionId) : undefined;
      if (!session) continue;
      try {
        const snapshot = await projections.snapshot(session, ['userQuestions']);
        const view = snapshot?.values?.userQuestions;
        const active = Array.isArray(view?.active)
          ? view.active.filter((item) => item && item.state === 'open')
          : [];
        const next = active.length;
        const callId = active[0]?.callId ? String(active[0].callId) : null;
        if (next !== record.questionCount || callId !== record.questionCallId) {
          record.questionCount = next;
          record.questionCallId = callId;
          record.questionAt = next > 0 ? Date.now() : null;
          changed = true;
        }
      } catch {
        // A projection can be unavailable for a session that has not committed
        // its first event yet; it is not a host-wide degradation.
      }
    }
    if (changed) bump();
  }

  function refreshWeather() {
    void weatherProbe.refresh().then(() => {
      if (!disposed) bump();
    }).catch(() => {
      // The probe already records the failure in its snapshot.
    });
  }

  function restartTimers() {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (questionTimer) clearInterval(questionTimer);
    heartbeatTimer = setInterval(() => {
      heartbeatAt = Date.now();
      // The heartbeat is part of IslandState, so a revision bump wakes every
      // waiting projection instead of letting them sit until the 10s poll cap.
      bump();
    }, config.heartbeatIntervalMs);
    heartbeatTimer.unref?.();
    questionTimer = setInterval(() => {
      void refreshQuestions();
    }, config.questionRefreshIntervalMs);
    questionTimer.unref?.();
  }

  function startServices() {
    const store = ensureService('sessions', 'session-store-unavailable');
    if (!store) degradedReasons.add('session-store-unavailable');
    else degradedReasons.delete('session-store-unavailable');
    if (!ensureService('sessionProjections', 'session-projections-unavailable')) {
      degradedReasons.add('session-projections-unavailable');
    }
    if (!ensureService('tokenMeter', 'token-meter-unavailable')) {
      degradedReasons.add('token-meter-unavailable');
    }
    if (!ensureService('pluginManager', 'plugin-manager-unavailable')) {
      degradedReasons.add('plugin-manager-unavailable');
    }
    if (store && typeof store.list === 'function') {
      try {
        for (const session of store.list()) {
          const record = ensureRecord(session);
          if (record && record.title === '' && record.cwd) record.title = basename(record.cwd);
        }
      } catch {
        // Listing is an optimisation; live creation events still populate state.
      }
    }
    restartTimers();
    void refreshQuestions();
    if (weatherTimer) clearInterval(weatherTimer);
    refreshWeather();
    weatherTimer = setInterval(refreshWeather, config.weather.refreshIntervalMs);
    weatherTimer.unref?.();
  }

  void ready.then(() => {
    if (!disposed) startServices();
  });

  function projectSubagents(record) {
    const list = [];
    for (const ref of record.subagents.values()) {
      const child = records.get(ref.id);
      list.push({
        id: ref.id,
        runId: ref.runId,
        local: ref.local,
        status: child ? child.status : (ref.status === 'running' ? 'thinking' : 'stopped'),
        label: child?.title || ref.label || 'subagent',
        startedAt: ref.startedAt,
        endedAt: ref.endedAt,
        stopReason: ref.stopReason,
      });
    }
    list.sort((a, b) => {
      const activeA = a.status === 'thinking' || a.status === 'tool_running' || a.status === 'awaiting_approval' || a.status === 'awaiting_input';
      const activeB = b.status === 'thinking' || b.status === 'tool_running' || b.status === 'awaiting_approval' || b.status === 'awaiting_input';
      if (activeA !== activeB) return activeA ? -1 : 1;
      return b.startedAt - a.startedAt;
    });
    return list;
  }

  async function projectSession(record, now) {
    const subagents = projectSubagents(record);
    const activeSubagents = subagents.filter((item) => ['thinking', 'tool_running', 'awaiting_approval', 'awaiting_input'].includes(item.status)).length;
    let status = record.status;
    if (record.questionCount > 0 && status !== 'failed' && status !== 'cancelled') status = 'awaiting_input';
    if (record.approval && status !== 'failed' && status !== 'cancelled') status = 'awaiting_approval';
    const tokenMeter = typeof ctx.get === 'function' ? ctx.get('tokenMeter') : undefined;
    let pressure = null;
    if (tokenMeter && typeof tokenMeter.contextPressure === 'function') {
      try {
        const session = typeof ctx.get === 'function' ? ctx.get('sessions')?.get?.(record.sessionId) : undefined;
        if (session) pressure = tokenMeter.contextPressure(session);
      } catch {
        pressure = null;
      }
    }
    const used = finiteNumber(pressure?.pressureTokens, 0);
    const window = finiteNumber(pressure?.contextWindow, 0);
    const ratio = window > 0 ? used / window : 0;
    const usage = {
      inputTokens: record.usage.uncachedInputTokens + record.usage.cacheReadTokens + record.usage.cacheWriteTokens,
      outputTokens: record.usage.outputTokens,
      uncachedInputTokens: record.usage.uncachedInputTokens,
      cacheReadTokens: record.usage.cacheReadTokens,
      cacheWriteTokens: record.usage.cacheWriteTokens,
      cacheHitRatio: cacheHitRatio(record.usage),
      toolCallCount: record.usage.toolCallCount,
    };
    const displayStatus = status === 'thinking' && activeSubagents > 0
      ? 'thinking + ' + activeSubagents + ' subagents'
      : status;
    return {
      sessionId: record.sessionId,
      title: record.title || (record.cwd ? basename(record.cwd) : record.sessionId.slice(0, 8)),
      workspaceId: record.workspaceId,
      cwd: record.cwd,
      status,
      displayStatus,
      startedAt: record.startedAt,
      lastActivityAt: record.lastActivityAt,
      completedAt: record.completedAt,
      turn: record.turn,
      step: record.step,
      currentStep: { index: record.step, label: record.label },
      recentTools: record.recentTools.map((tool) => ({ ...tool })),
      context: {
        used,
        window,
        ratio,
        health: contextHealth(ratio, config),
      },
      usage,
      subagents,
      subagentCount: activeSubagents,
      approval: record.approval ? { ...record.approval } : null,
      question: record.questionCount > 0
        ? { count: record.questionCount, callId: record.questionCallId, askedAt: record.questionAt }
        : null,
      pendingInteraction: record.approval ? 'approval' : record.questionCount > 0 ? 'question' : null,
      error: record.error,
      origin: record.origin,
      parentSessionId: record.parentSessionId,
      priority: 0,
    };
  }

  async function buildState() {
    await ready;
    const now = Date.now();
    const sessions = [];
    for (const record of records.values()) {
      if (record.isSubagent) continue;
      sessions.push(await projectSession(record, now));
    }
    const weightObject = { ...config.weights, activeWorkspacePath: config.activeWorkspacePath };
    for (const session of sessions) session.priority = islandPriority(session, now, weightObject);
    sessions.sort((a, b) => b.priority - a.priority || b.lastActivityAt - a.lastActivityAt);
    const summary = {
      sessions: sessions.length,
      awaitingApproval: sessions.filter((item) => item.status === 'awaiting_approval').length,
      awaitingInput: sessions.filter((item) => item.status === 'awaiting_input').length,
      running: sessions.filter((item) => item.status === 'thinking' || item.status === 'tool_running').length,
      failed: sessions.filter((item) => item.status === 'failed').length,
      completed: sessions.filter((item) => item.status === 'completed').length,
      subagents: sessions.reduce((total, item) => total + item.subagentCount, 0),
    };
    return {
      schemaVersion: ISLAND_SCHEMA_VERSION,
      hostId,
      token,
      rev,
      serverNow: now,
      heartbeatAt,
      startedAt,
      globalFlags: {
        autoMode: config.autoMode,
        strictFocus: config.strictFocus,
        degraded: degradedReasons.size > 0,
      },
      summary,
      sessions,
      usageWindows: usageStore.snapshot(now),
      system: systemProbe(now),
      weather: weatherProbe.snapshot(),
      jump,
      config: {
        heartbeatIntervalMs: config.heartbeatIntervalMs,
        staleTimeoutMs: config.staleTimeoutMs,
        evictionTimeoutMs: config.evictionTimeoutMs,
        approvalTimeoutMs: config.approvalTimeoutMs,
        recentToolsCapacity: config.recentToolsCapacity,
        contextWarnRatio: config.contextWarnRatio,
        contextCriticalRatio: config.contextCriticalRatio,
        weights: { ...config.weights },
        systemProbe: { ...config.systemProbe },
        weather: { enabled: config.weather.enabled, refreshIntervalMs: config.weather.refreshIntervalMs },
        autoMode: config.autoMode,
        strictFocus: config.strictFocus,
      },
    };
  }

  async function cachedState() {
    const now = Date.now();
    if (stateCache && stateCache.rev === rev && now - stateCache.at < 400) return stateCache.promise;
    const promise = buildState();
    stateCache = { rev, at: now, promise };
    try {
      return await promise;
    } catch (error) {
      stateCache = null;
      throw error;
    }
  }

  async function buildHealth(includeTrace = false) {
    await ready;
    const now = Date.now();
    const list = [...records.values()];
    const health = {
      hostAlive: true,
      hostId,
      rev,
      heartbeatLagMs: Math.max(0, now - heartbeatAt),
      activeProjections: list.filter((record) => !record.isSubagent).length,
      pendingApprovals: list.filter((record) => record.approval).length,
      pendingQuestions: list.reduce((total, record) => total + record.questionCount, 0),
      degradedReasons: [...degradedReasons],
      lastReducerError,
      configError,
      uptimeMs: now - startedAt,
      lastEventAt,
      schemaVersion: ISLAND_SCHEMA_VERSION,
    };
    if (includeTrace) health.trace = trace.slice(-50);
    return health;
  }

  async function buildCapabilities() {
    await ready;
    let plugins = [];
    let pluginError = null;
    const manager = typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined;
    if (manager && typeof manager.listPlugins === 'function') {
      try {
        const entries = await manager.listPlugins();
        plugins = (Array.isArray(entries) ? entries : []).map((entry) => ({
          id: String(entry.entryId ?? ''),
          name: String(entry.moduleName ?? entry.entryId ?? ''),
          version: entry.meta?.version ? String(entry.meta.version) : '',
          enabled: entry.enabled !== false,
          fiberPhase: entry.fiberPhase ?? null,
          status: pluginStatus(entry),
          healthScore: entry.fiberPhase === 'active' ? 100 : entry.fiberPhase === 'failed' ? 20 : 60,
          invocationCount: null,
          memoryFootprint: null,
          interfaces: [],
          diagnostic: entry.diagnostic ? String(entry.diagnostic) : null,
        }));
      } catch (error) {
        pluginError = String(error?.message ?? error);
      }
    } else {
      degradedReasons.add('plugin-manager-unavailable');
    }
    if (pluginError) degradedReasons.add('plugin-manager-error');
    return {
      schemaVersion: ISLAND_SCHEMA_VERSION,
      hostId,
      generatedAt: Date.now(),
      native: nativeCapabilities(degradedReasons, config),
      plugins,
      error: pluginError,
    };
  }

  function requestAuthorized(request) {
    const origin = request.headers.origin;
    if (origin) {
      try {
        const parsed = new URL(origin);
        const own = new URL(ctx.webServer.getOrigin());
        if (parsed.port !== own.port) return false;
        const host = parsed.hostname;
        if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') return false;
      } catch {
        return false;
      }
    }
    const site = request.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'same-site' && site !== 'none') return false;
    const provided = request.headers['x-island-token']
      ?? (typeof request.headers.authorization === 'string' && request.headers.authorization.startsWith('Bearer ')
        ? request.headers.authorization.slice(7)
        : '');
    if (typeof provided !== 'string' || provided.length !== token.length) return false;
    try {
      return timingSafeEqual(Buffer.from(provided), Buffer.from(token));
    } catch {
      return false;
    }
  }

  const routeDisposers = [];
  function registerRoute(route) {
    try {
      const dispose = ctx.webServer.register(route);
      if (typeof dispose === 'function') routeDisposers.push(dispose);
      else if (dispose && typeof dispose.dispose === 'function') routeDisposers.push(() => dispose.dispose());
    } catch (error) {
      degradedReasons.add('route-registration-failed');
      lastReducerError = { at: Date.now(), event: 'route/' + route.path, message: String(error?.message ?? error) };
    }
  }

  registerRoute({
    kind: 'exact',
    path: ISLAND_STATE_PATH,
    resource: async (request) => {
      try {
        await ready;
        const url = new URL(request.url, 'http://127.0.0.1');
        const since = Number(url.searchParams.get('since'));
        if (url.searchParams.get('wait') === '1' && Number.isFinite(since)) {
          await waitForRev(since, 10000, request.signal);
        }
        return jsonResponse(await cachedState());
      } catch (error) {
        return jsonResponse({
          schemaVersion: ISLAND_SCHEMA_VERSION,
          hostId,
          rev,
          serverNow: Date.now(),
          error: String(error?.message ?? error),
          sessions: [],
        }, 200);
      }
    },
  });

  registerRoute({
    kind: 'exact',
    path: ISLAND_HEALTH_PATH,
    resource: async (request) => {
      try {
        const url = new URL(request.url, 'http://127.0.0.1');
        return jsonResponse(await buildHealth(url.searchParams.get('trace') === '1'));
      } catch (error) {
        return jsonResponse({ hostAlive: false, error: String(error?.message ?? error) }, 200);
      }
    },
  });

  registerRoute({
    kind: 'exact',
    path: ISLAND_CAPABILITIES_PATH,
    resource: async () => {
      try {
        return jsonResponse(await buildCapabilities());
      } catch (error) {
        return jsonResponse({ schemaVersion: ISLAND_SCHEMA_VERSION, error: String(error?.message ?? error), native: [], plugins: [] }, 200);
      }
    },
  });

  registerRoute({
    kind: 'exact',
    path: ISLAND_CONFIG_PATH,
    handler: async (request, response) => {
      try {
        await ready;
        if (request.method === 'GET') {
          sendJson(response, 200, { config, path: configPath, defaults: DEFAULT_ISLAND_CONFIG });
          return;
        }
        if (request.method !== 'POST' && request.method !== 'DELETE') {
          sendJson(response, 405, { error: 'method not allowed' }, { allow: 'GET, POST, DELETE' });
          return;
        }
        if (!requestAuthorized(request)) {
          sendJson(response, 403, { error: 'forbidden' });
          return;
        }
        if (request.method === 'DELETE') {
          try {
            await unlink(configPath);
          } catch (error) {
            if (error?.code !== 'ENOENT') throw error;
          }
          config = normalizeIslandConfig({});
          configError = null;
          restartTimers();
          bump();
          sendJson(response, 200, { ok: true, config });
          return;
        }
        const body = await readBody(request);
        const patch = body && typeof body === 'object' && body.patch && typeof body.patch === 'object' ? body.patch : body;
        config = normalizeIslandConfig({ ...config, ...patch, weights: { ...config.weights, ...(patch?.weights ?? {}) }, systemProbe: { ...config.systemProbe, ...(patch?.systemProbe ?? {}) } });
        await mkdir(dirname(configPath), { recursive: true });
        const text = JSON.stringify(config, null, 2);
        const temp = configPath + '.tmp-' + process.pid;
        await writeFile(temp, text, { encoding: 'utf8', mode: 0o600 });
        await rename(temp, configPath);
        configError = null;
        restartTimers();
        bump();
        sendJson(response, 200, { ok: true, config });
      } catch (error) {
        try {
          sendJson(response, 400, { error: String(error?.message ?? error) });
        } catch {
          // The response may already be gone.
        }
      }
    },
  });

  registerRoute({
    kind: 'exact',
    path: ISLAND_JUMP_PATH,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'method not allowed' }, { allow: 'POST' });
          return;
        }
        if (!requestAuthorized(request)) {
          sendJson(response, 403, { error: 'forbidden' });
          return;
        }
        const body = await readBody(request);
        const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
        if (!sessionId || sessionId.length > 256) {
          sendJson(response, 400, { error: 'sessionId required' });
          return;
        }
        const store = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined;
        if (store && typeof store.get === 'function' && !store.get(sessionId)) {
          sendJson(response, 404, { error: 'session not found' });
          return;
        }
        jump = { id: randomUUID(), sessionId, requestedAt: Date.now() };
        bump();
        sendJson(response, 202, { ok: true, jump });
      } catch (error) {
        try {
          sendJson(response, 400, { error: String(error?.message ?? error) });
        } catch {
          // Ignore a response that already closed.
        }
      }
    },
  });

  registerRoute({
    kind: 'exact',
    path: ISLAND_JUMP_ACK_PATH,
    handler: async (request, response) => {
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'method not allowed' }, { allow: 'POST' });
        return;
      }
      if (!requestAuthorized(request)) {
        sendJson(response, 403, { error: 'forbidden' });
        return;
      }
      try {
        const body = await readBody(request);
        if (!jump || !body?.id || body.id === jump.id) {
          jump = null;
          bump();
        }
        sendJson(response, 200, { ok: true });
      } catch (error) {
        sendJson(response, 400, { error: String(error?.message ?? error) });
      }
    },
  });

  return function dispose() {
    if (disposed) return;
    disposed = true;
    for (const disposeRoute of routeDisposers) {
      try {
        disposeRoute();
      } catch {
        // A route may already have been released by the web server.
      }
    }
    for (const disposeListener of disposers) {
      try {
        disposeListener();
      } catch {
        // Listener cleanup must not throw during unload.
      }
    }
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (questionTimer) clearInterval(questionTimer);
    if (weatherTimer) clearInterval(weatherTimer);
    heartbeatTimer = null;
    questionTimer = null;
    weatherTimer = null;
    for (const waiter of [...waiters]) waiter.finish();
    usageStore.flushSync();
  };
}
