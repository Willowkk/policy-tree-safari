import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { load } from './helpers/scripts.mjs';

test('production URL parameters never select a preview store or a simulated clock', () => {
  const at = '2026-10-26T02:00:00.000Z';
  class DeviceDate extends Date { constructor(...args) { super(...(args.length ? args : [at])); } }
  const context = vm.createContext({ window: {}, Date: DeviceDate, location: { search: '?audit=change-clock&clock=2000-01-01' } });
  vm.runInContext(readFileSync(new URL('../public/app/shared/clock.js', import.meta.url), 'utf8'), context);
  vm.runInContext(readFileSync(new URL('../public/app/production-runtime.js', import.meta.url), 'utf8'), context);
  const runtime = context.window.PreviewRuntime;
  assert.equal(runtime.storageKey, 'policy-tree:local:v1'); assert.equal(runtime.audit, false); assert.equal(runtime.production, true);
  assert.equal(runtime.now(), at);
  // 10:00 CST: the tree's logical day is still the 25th, but a backup filename
  // must carry the calendar date the user sees.
  assert.equal(runtime.day(), '2026-10-26');
  assert.equal(context.window.CvpClock.businessDay(at), '2026-10-25');
  assert.doesNotThrow(() => runtime.mountAuditTools());
});

test('production JSON has the stable app format and restores every persisted collection', () => {
  const context = vm.createContext({ window: {}, Date, Intl, JSON, TextEncoder, Map, Set, Error });
  load(context, ['preview-backup.js']);
  const B = context.window.PreviewBackup;
  const legacy = B.parse(readFileSync(new URL('./fixtures/growth-audit/after-missed-maintenance.json', import.meta.url), 'utf8'));
  const content = B.serialize(legacy), raw = JSON.parse(content), restored = B.parse(content);
  assert.equal(raw.format, 'policy-tree-backup'); assert.equal(raw.version, 3); assert.equal(raw.example, undefined);
  for (const field of ['nodes','archived','observations','seats','library','treeHistory','closedRounds','maintenance']) assert.deepEqual(JSON.parse(JSON.stringify(restored[field])), JSON.parse(JSON.stringify(legacy[field])), field);
});
