import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(match => match[1]);

test('the page loads every runtime script once, from a path that exists', () => {
  assert.ok(scripts.length >= 20);
  assert.equal(new Set(scripts).size, scripts.length, 'no script is inserted twice');
  for (const source of scripts) {
    assert.match(source, /^%BASE_URL%app\//, source);
    const file = new URL('../public/' + source.replace('%BASE_URL%', ''), import.meta.url);
    assert.ok(existsSync(file), 'missing script: ' + source);
  }
});

test('Policy Tree keeps four bottom entries now that seats have their own kit', () => {
  const nav = html.slice(html.indexOf('<nav class="bottom-nav"'), html.indexOf('</nav>', html.indexOf('<nav class="bottom-nav"')));
  assert.equal((nav.match(/data-view="/g) || []).length, 3);
  assert.match(nav, /data-view="today"/);
  assert.match(nav, /data-view="tree"/);
  assert.match(nav, /data-view="settings"/);
  assert.match(nav, /id="cvp-back-to-hub"/);
  assert.ok(!nav.includes('data-view="seat"'));
  assert.ok(!html.includes('id="seat-view"'), 'the seat view belongs to the seat kit now');
});

test('both kits ship an icon the Hub can render', () => {
  for (const source of ['%BASE_URL%cvp-kits-icon-192.png', '%BASE_URL%cvp-kits-apple-touch-icon.png']) {
    assert.ok(html.includes(source), source);
  }
  for (const file of ['icon.svg', 'sacred-seat-icon.svg', 'manifest.webmanifest']) {
    assert.ok(existsSync(new URL('../public/' + file, import.meta.url)), 'missing asset: ' + file);
  }
});
