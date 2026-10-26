import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprintProductionAssets } from '../scripts/fingerprint-production-assets.mjs';
async function build(code, base = '/policy-tree-safari/') {
  const directory = await mkdtemp(join(tmpdir(), 'policy-tree-assets-'));
  try {
    await mkdir(join(directory, 'app'));
    await writeFile(join(directory, 'index.html'), '<script src="' + base + 'app/production-pwa.js"></script>');
    await writeFile(join(directory, 'app/production-pwa.js'), code);
    await fingerprintProductionAssets(directory, base);
    const html = await readFile(join(directory, 'index.html'), 'utf8'), files = await readdir(join(directory, 'app'));
    return { html, files, code: await readFile(join(directory, 'app', files[0]), 'utf8') };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
test('production classic script URLs contain their content hash at project and root paths', async () => {
  for (const base of ['/', '/policy-tree-safari/']) {
    const result = await build('const release=1;', base);
    assert.match(result.html, /production-pwa\.[a-f0-9]{12}\.js/); assert.equal(result.files.length, 1); assert.equal(result.code, 'const release=1;');
    const src = result.html.match(/src="([^"]+)"/)[1];
    assert.equal(new URL('../', new URL(src, 'https://example.test')).pathname, base);
  }
});
test('changing a classic module changes its URL while identical builds are stable', async () => {
  const a = await build('const release=1;'), b = await build('const release=1;'), c = await build('const release=2;');
  assert.equal(a.html, b.html); assert.notEqual(a.html, c.html);
});
