import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app/shell/writer.js', import.meta.url), 'utf8');

function harness({ mode = 'grant', locks = true } = {}) {
  const requests = [];
  const held = [];
  const state = { mode };
  const navigator = locks ? {
    locks: {
      request(name, options, callback) {
        requests.push({ name, options });
        return Promise.resolve().then(() => {
          if (state.mode === 'deny') return callback(null);
          if (state.mode === 'security') { const error = new Error('denied'); error.name = 'SecurityError'; throw error; }
          const release = callback({ name });
          held.push(release);
          return release;
        });
      },
    },
  } : {};
  const window = {};
  const context = vm.createContext({ window, navigator, Promise, Set, Object, Error });
  vm.runInContext(source, context);
  return { writer: window.CvpWriter, requests, state, setMode: value => { state.mode = value; } };
}

test('every kit asks for the same workspace lock, never its own storage key', async () => {
  const h = harness();
  assert.equal(h.writer.NAME, 'cvp-kits:writer');
  assert.equal(await h.writer.acquire(), 'acquired');
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].name, 'cvp-kits:writer');
  assert.equal(h.requests[0].options.mode, 'exclusive');
  assert.equal(h.requests[0].options.ifAvailable, true);
  assert.equal(h.writer.canWrite(), true);
  assert.equal(h.writer.status(), 'primary');
});

test('concurrent callers share one request instead of queuing a second lock', async () => {
  const h = harness();
  const first = h.writer.acquire();
  const second = h.writer.acquire();
  assert.equal(first, second);
  assert.deepEqual(await Promise.all([first, second]), ['acquired', 'acquired']);
  assert.equal(h.requests.length, 1);
});

test('releasing hands the workspace back and allows a fresh acquisition', async () => {
  const h = harness();
  await h.writer.acquire();
  h.writer.release();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(h.writer.canWrite(), false);
  assert.equal(await h.writer.acquire(), 'acquired');
  assert.equal(h.requests.length, 2);
});

test('a second window is told it is blocked, and retrying asks again', async () => {
  const h = harness({ mode: 'deny' });
  assert.equal(await h.writer.acquire(), 'blocked');
  assert.equal(h.writer.canWrite(), false);
  assert.equal(h.writer.status(), 'readonly');
  assert.equal(await h.writer.acquire(), 'blocked');
  assert.equal(h.requests.length, 2, 'a blocked attempt must not stay pending forever');
});

test('an environment without the lock API reports unsupported and stays read-only', async () => {
  const h = harness({ locks: false });
  assert.equal(h.writer.supported(), false);
  assert.equal(h.writer.status(), 'unsupported');
  assert.equal(await h.writer.acquire(), 'unsupported');
  assert.equal(h.writer.canWrite(), false);
});

test('a security rejection downgrades the whole session to read-only', async () => {
  const h = harness({ mode: 'security' });
  assert.equal(await h.writer.acquire(), 'failed');
  assert.equal(h.writer.supported(), false);
  assert.equal(h.writer.canWrite(), false);
});

test('freezing stops writes for every kit and releases the held lock', async () => {
  const h = harness();
  const seen = [];
  h.writer.subscribe(state => seen.push({ owned: state.owned, frozen: state.frozen }));
  await h.writer.acquire();
  h.writer.freeze('回滚失败，请立即导出备份');
  assert.equal(h.writer.canWrite(), false);
  assert.equal(h.writer.status(), 'frozen');
  assert.equal(h.writer.frozenReason(), '回滚失败，请立即导出备份');
  assert.equal(await h.writer.acquire(), 'frozen');
  assert.deepEqual(seen, [{ owned: false, frozen: false }, { owned: true, frozen: false }, { owned: false, frozen: true }]);
  assert.equal(h.requests.length, 1, 'a frozen workspace never re-requests the lock');
});

test('unsubscribing stops notifications', async () => {
  const h = harness();
  let calls = 0;
  const off = h.writer.subscribe(() => { calls++; });
  off();
  await h.writer.acquire();
  assert.equal(calls, 0);
});
