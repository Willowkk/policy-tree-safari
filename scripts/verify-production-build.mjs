import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, relative, join } from 'node:path';

const directory = resolve(process.argv[2] || 'dist');
const html = await readFile(join(directory, 'index.html'), 'utf8');
const worker = await readFile(join(directory, 'sw.js'), 'utf8');
const constant = name => {
  const match = worker.match(new RegExp('^const ' + name + ' = (.+);$', 'm'));
  assert.ok(match, 'Generated worker constant: ' + name);
  return JSON.parse(match[1]);
};
const base = constant('BASE'), precache = constant('PRECACHE'), release = constant('RELEASE'), prefix = constant('CACHE_PREFIX');
assert.ok(base.startsWith('/') && base.endsWith('/'), 'Canonical deployment base');
const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(match => match[1]);
const expected = [
  'shared/text.js', 'shared/values.js', 'shared/ids.js', 'shared/clock.js', 'shared/seats.js', 'shared/weekly-bingo.js',
  'preview-ledger.js', 'production-runtime.js', 'preview-store.js', 'preview-seed.js', 'preview-backup.js',
  'preview-seats.js', 'preview-weekly-bingo.js', 'production-ui.js', 'production-migration.js', 'shell/master-envelope.js', 'shell/writer.js', 'shell/commit.js', 'shell/migrate.js', 'preview-core.js',
  'shell/kit-registry.js', 'shell/policy-tree-kit.js', 'shell/sacred-seat-kit.js', 'shell/weekly-bingo-kit.js', 'shell/dashboard.js', 'shell/shell.js', 'production-pwa.js',
];
const scriptPaths = scripts.map(source => new URL(source, 'https://policy-tree.test' + base).pathname);
const logicalPaths = scriptPaths.map(path=>path.replace(/\.[a-f0-9]{12}\.js$/,'.js'));
for (const path of scriptPaths) assert.match(path, /\.[a-f0-9]{12}\.js$/, 'Executable URL is content fingerprinted');
assert.deepEqual(logicalPaths, expected.map(file => base + 'app/' + file), 'Production scripts run in dependency order');
for (const source of scripts) {
  const url = new URL(source, 'https://policy-tree.test' + base);
  assert.equal(url.origin, 'https://policy-tree.test', 'No external executable dependency');
  assert.ok(url.pathname.startsWith(base), 'Script remains under deployment base: ' + source);
  assert.ok(precache.includes(url.pathname), 'Script is precached: ' + source);
  await readFile(join(directory, url.pathname.slice(base.length)));
}
assert.ok(precache.includes(base), 'Directory application shell is cached');
assert.ok(!precache.includes(base + 'index.html'), 'No redirect alias in cache');
const manifest = JSON.parse(await readFile(join(directory, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.scope, base); assert.equal(manifest.start_url, base); assert.equal(manifest.id, base);
for (const icon of manifest.icons) {
  assert.ok(icon.src.startsWith(base)); assert.ok(precache.includes(icon.src));
  await readFile(join(directory, icon.src.slice(base.length)));
}
let hasDashboardStyles = false, hasWeeklyBingoStyles = false;
for (const match of html.matchAll(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi)) {
  const url = new URL(match[1], 'https://policy-tree.test' + base);
  assert.equal(url.origin, 'https://policy-tree.test');
  assert.ok(url.pathname.startsWith(base), 'Link remains under deployment base');
  assert.ok(precache.includes(url.pathname), 'Link is precached: ' + url.pathname);
  if (/^app\/shell\/dashboard\.[a-f0-9]{12}\.css$/.test(url.pathname.slice(base.length))) hasDashboardStyles = true;
  if (/^app\/weekly-bingo\.[a-f0-9]{12}\.css$/.test(url.pathname.slice(base.length))) hasWeeklyBingoStyles = true;
}
assert.ok(hasDashboardStyles, 'Dashboard stylesheet is fingerprinted and precached');
assert.ok(hasWeeklyBingoStyles, 'Weekly Bingo stylesheet is fingerprinted and precached');
const files = [];
async function visit(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) await visit(path);
    else if (item.name !== 'sw.js') files.push(path);
  }
}
await visit(directory); files.sort();
const digest = createHash('sha256').update(base).update(await readFile(new URL('../config/service-worker.template.js', import.meta.url), 'utf8'));
for (const file of files) digest.update(relative(directory, file)).update(await readFile(file));
assert.equal(release, prefix + digest.digest('hex').slice(0, 16), 'Release fingerprints every deployed file, including classic scripts');
console.log(`Production build verified: ${base}, ${scripts.length} script dependencies, ${precache.length} offline assets, ${release}`);
