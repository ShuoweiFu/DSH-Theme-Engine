/**
 * One-file diagnostic export.
 *
 * A user testing the engine on another machine cannot open DevTools and cannot
 * read the host's memory, so the plugin writes everything that matters about
 * one run into a single plain-text file: versions, platform, the live capture
 * engine, both halves of the client report (the ready line, the `hw:` probes
 * and the last perf frame), the audio/loopback status and the client snapshot
 * the panel just collected. The same payload is returned as JSON so the panel
 * can offer "copy".
 */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { cpus, homedir, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';

import { BUNDLE_ROOT } from './paths.js';

/** Local time with an explicit offset, so two machines' logs line up. */
function stamp(date = new Date()) {
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return (
    date.getFullYear() +
    '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds()) +
    ' ' + sign + pad(Math.floor(Math.abs(offset) / 60)) + pad(Math.abs(offset) % 60)
  );
}

/** The package.json version, e.g. `26.12.5-184625` — the number npm publishes. */
async function engineVersion() {
  try {
    const raw = await readFile(join(BUNDLE_ROOT, 'package.json'), 'utf8');
    return String(JSON.parse(raw).version ?? '');
  } catch {
    return '';
  }
}

/** Environment variables that describe where this run lives. */
function environment() {
  const keep = [
    'DSH_PROFILE',
    'DSH_PROFILE_DIR',
    'DSH_HOME',
    'DSH_INSTALL_DIR',
    'DSH_WEB_URL',
    'DSH_SESSION_ID',
    'DSH_SHELL',
    'DSH_SERVICE',
    'DSH_LOG_LEVEL',
    'APPDATA',
    'LOCALAPPDATA',
    'USERPROFILE',
    'USERNAME'
  ];
  const out = {};
  for (const key of keep) {
    const value = process.env[key];
    if (value) out[key] = value;
  }
  return out;
}

function platformText() {
  const cpu = cpus()[0];
  return {
    os: process.platform + ' ' + release(),
    arch: process.arch,
    cpu: cpu ? cpu.model : '',
    threads: cpus().length,
    ramGB: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
    electron: process.versions.electron || null,
    node: process.versions.node,
    chrome: process.versions.chrome || null
  };
}

/** Where a tester will actually look: Downloads first, then home, then temp. */
async function outputDirectory() {
  const candidates = [join(homedir(), 'Downloads'), homedir(), tmpdir()];
  for (const candidate of candidates) {
    try {
      const info = await stat(candidate);
      if (info.isDirectory()) return candidate;
    } catch {
      // Try the next one.
    }
  }
  return tmpdir();
}

function line(label, value) {
  if (value === null || value === undefined || value === '') return '';
  return label + ': ' + value + '\n';
}

/**
 * Keep the report finite: a live capture object holds typed arrays and a
 * library can hold thousands of entries. Deep-copy, dropping functions and
 * capping depth, arrays and strings.
 */
function shrink(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value ?? null;
  const type = typeof value;
  if (type === 'number' || type === 'boolean') return value;
  if (type === 'string') return value.length > 2000 ? value.slice(0, 2000) + '…' : value;
  if (type === 'function' || type === 'symbol') return undefined;
  if (type !== 'object') return String(value);
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (depth > 5) return '[deep]';
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const list = Array.from(value);
    const capped = list.length > 64 ? list.slice(0, 64).concat('[+' + (list.length - 64) + ' more]') : list;
    return capped.map((entry) => shrink(entry, depth + 1, seen));
  }
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    const next = shrink(entry, depth + 1, seen);
    if (next !== undefined) out[key] = next;
  }
  return out;
}

/**
 * Windows in the capture, as text. The old join() printed "[object Object]",
 * which said nothing about what the glass was compositing.
 * @param {unknown} apps
 * @returns {string}
 */
function describeApps(apps) {
  if (!Array.isArray(apps) || !apps.length) return '';
  return apps
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return String(entry);
      const title = String(entry.title ?? '').slice(0, 60);
      const cls = String(entry.cls ?? '');
      const box = entry.w && entry.h ? ' ' + entry.w + 'x' + entry.h + ' @' + entry.x + ',' + entry.y : '';
      return [cls, title].filter(Boolean).join(' ') + box;
    })
    .join(' | ');
}

/** The human half: sections a person and a search engine can both read. */
function formatReport(payload) {
  const { version, clientBuild, server, client, saved } = payload;
  const we = server.wallpaperEngine;
  const audio = server.audio || {};
  const spectrum = audio.status || {};
  const loopback = audio.loopback || {};
  const capture = server.capture || {};
  const clients = server.clients || {};
  const facts = server.facts || {};

  let text = '';
  text += 'DSH Theme Engine — diagnostic log\n';
  text += 'format: 2\n';
  text += line('generated', saved);
  text += '\n';

  text += '== versions ==\n';
  text += line('plugin', version);
  text += line('client build', clientBuild || '(unknown)');
  text += line('node', process.versions.node);
  text += line('electron', process.versions.electron || '(not electron)');
  text += line('process type', facts.type || '(none)');
  text += '\n';

  text += '== machine ==\n';
  for (const [key, value] of Object.entries(platformText())) text += line(key, value);
  text += '\n';

  text += '== paths ==\n';
  text += line('bundle', BUNDLE_ROOT);
  text += line('execPath', process.execPath);
  text += line('argv0', process.argv0);
  text += line('cwd', process.cwd());
  for (const [key, value] of Object.entries(environment())) text += line(key, value);
  text += '\n';

  text += '== capture ==\n';
  text += line('engine', capture.engine);
  text += line('streaming', capture.streaming);
  text += line('fps', capture.fps);
  text += line('frames', capture.frames);
  text += line('ms', capture.ms);
  text += line('error', capture.error);
  text += line('borderless', capture.borderless);
  text += line('appsBehind', capture.info && capture.info.appsBehind);
  text += line('apps', describeApps(capture.info && capture.info.apps));
  text += line('size', capture.info ? capture.info.width + 'x' + capture.info.height : '');
  text += line('live', server.stream && server.stream.live);
  text += line('dropped', server.stream && server.stream.dropped);
  text += line('helper alive', server.helperAlive);
  // Empty "error" used to hide a resident helper that died on every capture and
  // left the slow PowerShell path doing the work.
  text += line('helper', capture.helper);
  text += line('fallback', capture.fallback);
  text += line('last fallback', capture.lastFallback);
  text += line('last fallback at', capture.lastFallbackAt ? new Date(capture.lastFallbackAt).toISOString() : '');
  text += line('stream failures', capture.streamFailures);
  text += line(
    'stream cooldown ms',
    capture.streamCooldownUntil ? Math.max(0, capture.streamCooldownUntil - Date.now()) : ''
  );
  text += '\n';

  text += '== wallpaper engine ==\n';
  text += line('installed', we && we.installed);
  text += line('install root', we && we.installRoot);
  text += line('running', we && we.running);
  text += line('steam running', we && we.steamRunning);
  text += line('library items', we && typeof we.items === 'number' ? we.items : Array.isArray(we.items) ? we.items.length : '');
  text += line('active id', we && we.current && we.current.id);
  text += line('active name', we && we.current && we.current.name);
  text += line('active kind', we && we.current && we.current.kind);
  text += line('note', we && we.note);
  text += '\n';

  text += '== elysia ==\n';
  const elysia = server.elysia;
  if (elysia) {
    for (const key of ['installed', 'via', 'name', 'profile', 'version', 'error']) text += line(key, elysia[key]);
  }
  text += '\n';

  text += '== audio ==\n';
  text += line('loopback installed', loopback.installed);
  text += line('loopback error', loopback.error);
  text += line('spectrum running', spectrum.running);
  text += line('spectrum ageMs', spectrum.ageMs);
  text += line('spectrum frames', spectrum.frames);
  text += line('spectrum error', spectrum.error);
  text += line('spectrum bins', spectrum.bins);
  text += '\n';

  text += '== client report ==\n';
  text += line('ready', clients.ready);
  text += line('hw', clients.hardware);
  text += line('perf', clients.error);
  text += line('overlay', clients.overlay);
  text += line('bench', clients.bench);
  text += '\n';

  text += '== client snapshot ==\n';
  text += line('received', payload.clientMeta && payload.clientMeta.received);
  const clientEmpty = !client || Object.keys(client).length === 0;
  if (clientEmpty) {
    text += '(the page sent no snapshot — the report has the host half only)\n';
  }
  text += JSON.stringify(client, null, 2) + '\n\n';

  text += '== raw json ==\n';
  text += JSON.stringify(payload.raw, null, 2) + '\n';
  return text;
}

/**
 * Write one report and hand back both the path and the bytes, so the panel can
 * say where the file went and offer the text for copying.
 */
export async function exportDiagnostics(server, client, clientMeta = null) {
  const version = await engineVersion();
  const build = String(client && client.build ? client.build : '');
  const saved = stamp();
  const safeClient = shrink(client && typeof client === 'object' ? client : {});
  const safeServer = shrink(server);
  const payload = {
    version,
    clientBuild: build,
    saved,
    server: safeServer,
    client: safeClient,
    clientMeta
  };
  payload.raw = {
    version,
    clientBuild: build,
    saved,
    server: safeServer,
    client: safeClient,
    clientMeta
  };
  const text = formatReport(payload);
  const dir = await outputDirectory();
  const name =
    'dsh-theme-engine-log-' +
    saved.slice(0, 10).replace(/-/g, '') +
    '-' +
    saved.slice(11, 19).replace(/:/g, '') +
    '.txt';
  const path = join(dir, name);
  await writeFile(path, text, 'utf8');
  return { path, name, bytes: Buffer.byteLength(text, 'utf8'), text };
}
