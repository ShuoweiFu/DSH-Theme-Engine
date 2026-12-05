// Builds bin/lg-audio.exe from tools/audio/lg-audio.cpp.
//
// Like the capture helper, the audio helper ships prebuilt, so it has to be
// self-contained: a dynamic libstdc++/libgcc would fail on any machine without
// MSYS2 on PATH. LG_OUT can redirect the output for a test build.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, 'tools', 'audio', 'lg-audio.cpp');
const output = process.env.LG_OUT || join(root, 'bin', 'lg-audio.exe');
const linkLibraries = ['-lole32', '-luuid'];

function findCompiler() {
  const explicit = process.env.LG_CLANG;
  const candidates = [
    explicit,
    'D:\\msys64\\ucrt64\\bin\\clang++.exe',
    'C:\\msys64\\ucrt64\\bin\\clang++.exe',
    'clang++',
    'g++',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate.includes('\\') || candidate.includes('/')) {
      if (existsSync(candidate)) return candidate;
      continue;
    }
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  return '';
}

if (!existsSync(source)) {
  console.error(`missing source: ${source}`);
  process.exit(1);
}
const compiler = findCompiler();
if (!compiler) {
  console.error('no C++ compiler found; set LG_CLANG to the clang++/g++ binary');
  process.exit(1);
}

mkdirSync(dirname(output), { recursive: true });
const args = [
  '-std=c++20',
  '-O2',
  '-static',
  '-static-libgcc',
  '-static-libstdc++',
  '-s',
  '-o',
  output,
  source,
  ...linkLibraries,
];
console.log(`${compiler} ${args.join(' ')}`);
execFileSync(compiler, args, { stdio: 'inherit' });
const { size } = statSync(output);
console.log(`built ${output} (${size.toLocaleString('en-US')} bytes)`);
