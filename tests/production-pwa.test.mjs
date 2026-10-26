import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const code = readFileSync(new URL('../public/app/production-pwa.js', import.meta.url), 'utf8');
class Worker extends EventTarget {
  constructor(state) { super(); this.state = state; this.messages = []; }
  transition(state) { this.state = state; this.dispatchEvent(new Event('statechange')); }
  postMessage(message) { this.messages.push(message); }
}
class Registration extends EventTarget {
  active = null; installing = null; waiting = null; updates = 0;
  update() { this.updates++; return Promise.resolve(); }
}
class Element extends EventTarget {
  style = {}; children = []; hidden = false;
  setAttribute(name, value) { this[name] = value; }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.children.push(child); }
  click() { this.dispatchEvent(new Event('click')); }
}
async function setup({ registration = new Registration(), secure = true, reject = false } = {}) {
  const window = new EventTarget(); let reloads = 0;
  window.isSecureContext = secure; window.location = { reload() { reloads++; } };
  const serviceWorker = new EventTarget(), registrations = [], signals = [];
  serviceWorker.register = (url, options) => { registrations.push({ url, options }); return reject ? Promise.reject(new Error('install failed')) : Promise.resolve(registration); };
  for (const event of ['policy-tree:offline-ready', 'policy-tree:update-available']) window.addEventListener(event, () => signals.push(event));
  const body = new Element();
  const document = { currentScript: { src: 'https://example.test/policy-tree-safari/app/production-pwa.js' }, body, createElement: () => new Element() };
  vm.runInNewContext(code, { navigator: { serviceWorker }, window, document, URL, WeakSet, Event });
  await Promise.resolve(); await Promise.resolve();
  return { window, serviceWorker, registration, registrations, signals, body, reloads: () => reloads, notice: () => body.children[0] };
}

test('production registration uses its own project scope and never claims offline readiness from another scope', async () => {
  const env = await setup();
  assert.deepEqual(env.registrations.map(item => item.url), ['https://example.test/policy-tree-safari/sw.js']);
  assert.equal(env.registrations[0].options.scope, '/policy-tree-safari/');
  assert.equal(env.registrations[0].options.updateViaCache, 'none');
  env.serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.equal(env.signals.length, 0); assert.equal(env.reloads(), 0); assert.equal(env.notice(), undefined);
});

test('the first install only announces readiness once its own worker activates, without an update prompt', async () => {
  const registration = new Registration(), worker = registration.installing = new Worker('installing');
  const env = await setup({ registration });
  registration.installing = null; registration.waiting = worker; worker.transition('installed');
  assert.equal(env.signals.length, 0); assert.equal(env.notice(), undefined);
  registration.waiting = null; registration.active = worker; worker.transition('activated');
  assert.ok(env.signals.includes('policy-tree:offline-ready')); assert.equal(env.notice(), undefined);
});

test('waiting updates do not activate or reload until the user clicks Update', async () => {
  const registration = new Registration(); registration.active = new Worker('activated'); registration.waiting = new Worker('installed');
  const env = await setup({ registration });
  assert.equal(env.notice().hidden, false); assert.equal(registration.waiting.messages.length, 0);
  env.serviceWorker.dispatchEvent(new Event('controllerchange')); assert.equal(env.reloads(), 0);
  env.notice().children[1].click();
  assert.deepEqual(JSON.parse(JSON.stringify(registration.waiting.messages)), [{ type: 'SKIP_WAITING' }]);
  assert.equal(env.notice().children[1].disabled, true);
  env.serviceWorker.dispatchEvent(new Event('controllerchange')); assert.equal(env.reloads(), 1);
});

test('Later suppresses this waiting update through subsequent readiness checks', async () => {
  const registration = new Registration(); registration.active = new Worker('activated'); registration.waiting = new Worker('installed');
  const env = await setup({ registration }); env.notice().children[2].click();
  assert.equal(env.notice().hidden, true); assert.equal(env.notice().style.display, 'none');
  env.window.dispatchEvent(new Event('policy-tree:check-update'));
  assert.equal(env.notice().hidden, true); assert.equal(registration.waiting.messages.length, 0); assert.equal(env.reloads(), 0);
});

test('a failed offline registration or insecure context leaves normal app use running', async () => {
  const failed = await setup({ reject: true }); assert.equal(failed.notice(), undefined); assert.equal(failed.reloads(), 0);
  const insecure = await setup({ secure: false }); assert.equal(insecure.registrations.length, 0); assert.equal(insecure.notice(), undefined);
});
