import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('production URL parameters never select a preview store or a simulated clock', () => {
  const at = '2026-10-26T05:10:00.000Z';
  class DeviceDate extends Date { constructor(...args) { super(...(args.length ? args : [at])); } }
  const context = vm.createContext({ window: { PreviewLedger: { today: value => value.slice(0, 10) } }, Date: DeviceDate, location: { search: '?audit=change-clock&clock=2000-01-01' } });
  vm.runInContext(readFileSync(new URL('../public/app/production-runtime.js', import.meta.url), 'utf8'), context);
  const runtime = context.window.PreviewRuntime;
  assert.equal(runtime.storageKey, 'policy-tree:local:v1'); assert.equal(runtime.audit, false); assert.equal(runtime.production, true);
  assert.equal(runtime.now(), at); assert.equal(runtime.day(), '2026-10-26');
  assert.doesNotThrow(() => runtime.mountAuditTools());
});

test('production JSON has the stable app format and restores every persisted collection', () => {
  const context = vm.createContext({ window: {}, Date, Intl, JSON, TextEncoder, Map, Set, Error });
  vm.runInContext(readFileSync(new URL('../public/app/preview-backup.js', import.meta.url), 'utf8'), context);
  const B = context.window.PreviewBackup;
  const legacy = B.parse(readFileSync(new URL('./fixtures/growth-audit/after-missed-maintenance.json', import.meta.url), 'utf8'));
  const content = B.serialize(legacy), raw = JSON.parse(content), restored = B.parse(content);
  assert.equal(raw.format, 'policy-tree-backup'); assert.equal(raw.version, 3); assert.equal(raw.example, undefined);
  for (const field of ['nodes','archived','observations','seats','library','treeHistory','closedRounds','maintenance']) assert.deepEqual(JSON.parse(JSON.stringify(restored[field])), JSON.parse(JSON.stringify(legacy[field])), field);
});
