/* Production offline assets only. This module never reads or clears policy data. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const source = document.currentScript?.src;
  if (!source) return;
  const base = new URL('../', source);
  let registration, checkRegistration, updating = false, suppressed = null;
  const observed = new WeakSet();
  let notice;
  function hide() { if (notice) { notice.hidden = true; notice.style.display = 'none'; } }
  function showUpdate(worker) {
    if (worker === suppressed || updating) return;
    if (!notice) {
      notice = document.createElement('aside');
      notice.id = 'pwa-update-notice'; notice.setAttribute('role', 'status');
      notice.style.cssText = 'position:fixed;z-index:80;left:50%;bottom:calc(84px + env(safe-area-inset-bottom));transform:translateX(-50%);width:min(560px,calc(100% - 36px));display:flex;align-items:center;gap:18px;flex-wrap:wrap;padding:15px 20px;border-radius:16px;background:#fff;box-shadow:0 3px 22px #00000016;color:#1d1d1f;font-size:14px;line-height:1.7';
      const message = document.createElement('span'); message.textContent = '新版本已准备好'; message.style.flex = '1';
      const apply = document.createElement('button'); apply.type = 'button'; apply.textContent = '更新'; apply.className = 'text';
      const later = document.createElement('button'); later.type = 'button'; later.textContent = '稍后'; later.className = 'text'; later.style.color = '#86868b';
      apply.addEventListener('click', () => {
        if (!registration?.waiting || registration.waiting.state !== 'installed') return;
        updating = true; apply.disabled = true; apply.textContent = '更新中…';
        registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      });
      later.addEventListener('click', () => { suppressed = registration?.waiting; hide(); });
      notice.append(message, apply, later); document.body.appendChild(notice);
    }
    notice.hidden = false;
    // Inline display must still respect the HTML hidden state.
    notice.style.display = 'flex';
  }
  function check() {
    if (!registration) return;
    for (const worker of [registration.active, registration.installing, registration.waiting]) {
      if (!worker || observed.has(worker)) continue;
      observed.add(worker); worker.addEventListener('statechange', check);
    }
    if (registration.active?.state === 'activated') window.dispatchEvent(new Event('policy-tree:offline-ready'));
    if (registration.active && registration.waiting?.state === 'installed') {
      showUpdate(registration.waiting);
      window.dispatchEvent(new Event('policy-tree:update-available'));
    }
  }
  // Also support existing consumers without applying any update automatically.
  window.addEventListener('policy-tree:apply-update', () => {
    if (!registration?.waiting || registration.waiting.state !== 'installed') return;
    updating = true; registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) window.location.reload(); });
  window.addEventListener('policy-tree:check-update', () => checkRegistration?.());
  window.addEventListener('focus', () => { void registration?.update().catch(() => undefined); checkRegistration?.(); });
  void navigator.serviceWorker.register(new URL('sw.js', base).href, { scope: base.pathname, updateViaCache: 'none' })
    .then(reg => {
      registration = reg; checkRegistration = check;
      reg.addEventListener('updatefound', check); check();
      void reg.update().catch(() => undefined);
    }).catch(() => { /* Online use remains available if offline preparation fails. */ });
}());
