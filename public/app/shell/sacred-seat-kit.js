/* Second kit: Sacred Seats. Own storage key, own envelope, own bottom bar.
   The view module (preview-seats.js) is reused as-is; this file only supplies
   the data session and the kit contract. */
(function () {
  'use strict';
  const registry = window.CvpKitRegistry;
  const Seats = window.CvpSeats;
  const envelope = window.CvpMasterEnvelope;
  const KEY = 'policy-tree:sacred-seat:v1';

  let container = null, nav = null, root = null, store = null, seats = [], toastTimer = null;

  function codec() {
    return envelope.codecFor({ id: 'sacred_seat', format: Seats.FORMAT, version: Seats.VERSION, localFormat: 'cvp-kit-local' });
  }

  function ensureStore() {
    if (store) return store;
    store = window.PreviewStore.create({
      storage: { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) },
      key: KEY,
      format: 'cvp-kit-local',
      codec: codec(),
      initial: () => ({ format: Seats.FORMAT, version: Seats.VERSION, seats: [] }),
      validate: Seats.state,
      settle: state => state,
      now: () => new Date().toISOString(),
      canWrite: () => window.CvpWriter.canWrite(),
    });
    return store;
  }

  // Import can arrive from the Hub before this kit ever mounted, so the store
  // has to be readable without a view. Loading also seeds an empty record.
  function ensureLoaded() {
    const session = ensureStore();
    if (session.snapshot()) return session;
    // peek never writes: an import into an empty workspace must save exactly once.
    const result = session.peek();
    if (!result.ok) throw result.error;
    if (result.state) { seats = result.state.seats; return session; }
    // Nothing on disk yet: hold an empty record so the first import saves once.
    session.prime({ format: Seats.FORMAT, version: Seats.VERSION, seats: [] });
    seats = [];
    return session;
  }

  function current() {
    if (root) return seats;
    const result = ensureStore().peek();
    return result.ok && result.state ? result.state.seats : [];
  }

  function toast(message) {
    const node = document.querySelector('.ps-toast') || document.body.appendChild(Object.assign(document.createElement('p'), { className: 'toast ps-toast' }));
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 3200);
  }

  function onChange(next, before) {
    const result = ensureStore().transact(state => {
      if (JSON.stringify(state.seats) !== JSON.stringify(before)) throw new Error('座位记录已在其他窗口变化，请保留草稿并重新读取。');
      return { ...state, seats: next };
    });
    if (!result.ok) { toast(result.error.message); return false; }
    seats = result.state.seats;
    return true;
  }

  function mount(target) {
    container = document.createElement('div');
    container.className = 'app';
    root = document.createElement('section');
    root.className = 'ps-root';
    root.setAttribute('aria-label', '神圣座位');
    nav = document.createElement('nav');
    nav.className = 'bottom-nav';
    nav.setAttribute('aria-label', '主导航');
    const hub = document.createElement('a');
    hub.href = '#/';
    hub.className = 'hub-link';
    hub.textContent = '[← HUB]';
    hub.setAttribute('aria-label', '返回 CVP Kits 启动台');
    nav.append(hub);
    container.append(root);
    target.append(container, nav);

    const result = window.CvpWriter.canWrite() ? ensureStore().load() : ensureStore().peek();
    if (!result.ok) {
      root.innerHTML = '<header class="page-heading"><h1>神圣座位</h1></header><p class="quiet-card ps-empty">' +
        window.CvpText.escape(result.error.message) + '</p>';
      seats = [];
      return;
    }
    seats = result.state.seats;
    window.PreviewSeats.init({ root, toast, now: () => new Date().toISOString(), seats, onChange });
  }

  function unmount() {
    container?.remove();
    nav?.remove();
    container = null; nav = null; root = null; seats = [];
    window.PreviewSeats.replace([], { preserveDrafts: false });
  }

  const SacredSeatKit = {
    id: 'sacred_seat',
    name: '神圣座位',
    version: 'v1',
    mount,
    unmount,
    reload({ afterRollback = false } = {}) {
      if (!root && !afterRollback) return;
      const session = ensureStore();
      const result = afterRollback ? session.peek({ afterRollback }) :
        window.CvpWriter.canWrite() ? session.load() : session.peek();
      if (!result.ok) return;
      seats = result.state?.seats || [];
      if (root) window.PreviewSeats.replace(seats);
    },
    storageKey: () => KEY,
    getStatusSummary() {
      const list = current();
      return { seats: list.length, violatedChains: list.reduce((total, seat) => total + Seats.violatedChains(seat), 0) };
    },
    statusLine() {
      try {
        const list = current();
        if (!list.length) return { alert: false, parts: [{ text: '还没有座位' }] };
        const highest = Math.max(...list.map(seat => seat.main.count));
        const violated = list.reduce((total, seat) => total + Seats.violatedChains(seat), 0);
        const parts = [{ count: list.length, text: '个座位' }];
        // A top count of zero is not a record worth reporting; say nothing about
        // it and keep the row to the seat count plus any cleared chain.
        if (highest > 0) parts.push({ label: '主链', count: highest, text: '次' });
        if (violated) parts.push({ text: `${violated} 条链已清零` });
        return { alert: violated > 0, parts };
      } catch (_) { return { alert: false, parts: [] }; }
    },
    statusLabel() {
      return this.statusLine().parts.map(part => [part.label, part.count, part.text].filter(value => value !== undefined && value !== '').join(' ')).join(' · ');
    },
    exportData() {
      return { format: Seats.FORMAT, version: Seats.VERSION, seats: window.CvpValues.clone(current()) };
    },
    validateAndImportData(data, { dryRun = false } = {}) {
      const incoming = Seats.payload(data);
      if (dryRun) return { seats: incoming.seats.length, total: Seats.merge(current(), incoming.seats).length };
      const session = ensureLoaded();
      const merged = Seats.merge(current(), incoming.seats);
      const result = session.transact(state => ({ ...state, seats: merged }));
      if (!result.ok) throw result.error;
      seats = result.state.seats;
      if (root) window.PreviewSeats.replace(seats);
      return undefined;
    },
  };

  window.SacredSeatStore = Object.freeze({ key: KEY, codec });
  window.SacredSeatKit = registry.register(Object.freeze(SacredSeatKit));
}());
