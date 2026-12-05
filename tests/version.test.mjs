import test from 'node:test';
import assert from 'node:assert/strict';

import { parseVersion, compareVersions, canonicalVersion } from '../host/update-check.js';

test('parseVersion folds both spellings into the same tuple', () => {
  assert.deepEqual(parseVersion('26.12.5-162000'), [26, 12, 5, 162000]);
  assert.deepEqual(parseVersion('v.26.12.05.162000'), [26, 12, 5, 162000]);
});

test('parseVersion rejects non-versions', () => {
  assert.equal(parseVersion(''), null);
  assert.equal(parseVersion('main'), null);
});

test('compareVersions orders dates and build numbers', () => {
  assert.ok(compareVersions('26.12.5-162000', '26.12.5-161800') > 0);
  assert.ok(compareVersions('26.12.6-000000', '26.12.5-235959') > 0);
  assert.equal(compareVersions('v.26.12.05.162000', '26.12.5-162000'), 0);
});

test('canonicalVersion normalizes a tag for package.json', () => {
  assert.equal(canonicalVersion('v.26.12.05.162000'), '26.12.5-162000');
  assert.equal(canonicalVersion('26.12.5-162000'), '26.12.5-162000');
  assert.equal(canonicalVersion('nope'), 'nope');
});
