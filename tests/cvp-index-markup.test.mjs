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

test('Weekly Bingo runs after the shared clock and registers before the Hub; its stylesheet exists', () => {
  const names = ['shared/clock.js', 'shared/weekly-bingo.js', 'preview-weekly-bingo.js', 'shell/kit-registry.js',
    'shell/weekly-bingo-kit.js', 'shell/dashboard.js', 'shell/shell.js'];
  let previous = -1;
  for (const name of names) {
    const index = scripts.indexOf('%BASE_URL%app/' + name);
    assert.ok(index > previous, name); previous = index;
  }
  assert.equal(html.split('href="%BASE_URL%app/weekly-bingo.css"').length, 2);
  assert.ok(existsSync(new URL('../public/app/weekly-bingo.css', import.meta.url)));
});

test('Policy Tree keeps three bottom entries now that settings live in the Hub', () => {
  const nav = html.slice(html.indexOf('<nav class="bottom-nav"'), html.indexOf('</nav>', html.indexOf('<nav class="bottom-nav"')));
  assert.equal((nav.match(/data-view="/g) || []).length, 2);
  assert.match(nav, /data-view="today"/);
  assert.match(nav, /data-view="tree"/);
  assert.match(nav, /id="cvp-back-to-hub"/);
  assert.ok(!nav.includes('data-view="settings"'), 'settings moved to the Hub');
  assert.ok(!nav.includes('data-view="seat"'));
  assert.ok(!html.includes('id="seat-view"'), 'the seat view belongs to the seat kit now');
  assert.ok(!html.includes('id="settings-view"'), 'the kit no longer renders its own settings page');
});

test('the Hub needs no per-kit icon, only the installed-app icons', () => {
  for (const source of ['%BASE_URL%cvp-kits-icon-192.png', '%BASE_URL%cvp-kits-apple-touch-icon.png']) {
    assert.ok(html.includes(source), source);
  }
  for (const file of ['cvp-kits-icon-192.png', 'cvp-kits-icon-512.png', 'cvp-kits-apple-touch-icon.png', 'manifest.webmanifest']) {
    assert.ok(existsSync(new URL('../public/' + file, import.meta.url)), 'missing asset: ' + file);
  }
  for (const gone of ['icon.svg', 'sacred-seat-icon.svg', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
    assert.ok(!existsSync(new URL('../public/' + gone, import.meta.url)), 'unused icon still shipped: ' + gone);
  }
});
