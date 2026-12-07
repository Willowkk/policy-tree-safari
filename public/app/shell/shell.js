(function () {
  'use strict';

  const registry = window.CvpKitRegistry;
  const envelope = window.CvpMasterEnvelope;
  const runtime = window.PreviewRuntime;
  const core = window.PreviewCore;
  const home = document.getElementById('cvp-dashboard');
  const host = document.getElementById('cvp-kit-host');
  const content = document.getElementById('cvp-kit-content');
  let currentKit;
  let initialized = false;
  let pendingImport = null;
  let importRequest = 0;

  function exportBackup() {
    const payload = Object.fromEntries(registry.list().map(kit => [kit.id, kit.exportData()]));
    return envelope.serialize(payload, runtime.now());
  }

  function parseBackup(text) {
    const backup = envelope.parse(text);
    for (const id of Object.keys(backup.payload)) {
      if (!registry.get(id)) throw new Error(`此版本无法导入套件 ${id}。`);
    }
    return backup;
  }

  const storage = {
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: key => localStorage.removeItem(key),
  };

  function isStandalone() {
    if (navigator.standalone === true) return true;
    return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  }

  async function saveBackup(content) {
    const file = new File([content], `cvp-kits-${runtime.day()}.json`, { type: 'application/json' });
    const share = { files: [file], title: 'CVP Kits JSON' };
    try {
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share(share);
        return 'shared';
      }
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelled';
    }
    // A home-screen app has no download shelf, so clicking an <a download>
    // would look like a backup without ever producing a file.
    if (isStandalone()) {
      throw new Error('主屏幕模式下无法直接下载文件。请用 Safari 打开同一网址导出，或改用系统分享。');
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'downloaded';
  }

  // A display-only summary must never take the Hub down with it, and whatever a
  // kit returns is treated as data: only strings and numbers, bounded in size.
  function kitStatus(kit) {
    try {
      if (typeof kit.statusLine === 'function') {
        const line = kit.statusLine() || {};
        const parts = Array.isArray(line.parts) ? line.parts.slice(0, 4).map(part => ({
          label: part?.label === undefined || part?.label === null ? '' : String(part.label).slice(0, 24),
          count: part?.count === undefined || part?.count === null ? '' : String(part.count).slice(0, 12),
          text: part?.text === undefined || part?.text === null ? '' : String(part.text).slice(0, 40),
        })) : [];
        return { alert: !!line.alert, parts };
      }
      const label = kit.statusLabel ? String(kit.statusLabel() || '').slice(0, 80) : '';
      return { alert: false, parts: label ? [{ label: '', count: '', text: label }] : [] };
    } catch (_) {
      return { alert: false, parts: [] };
    }
  }

  function renderStatus() {
    if (home.hidden) return;
    const kits = registry.list().map(kit => ({
      id: kit.id,
      name: kit.id === 'policy_tree' ? '国策树' : kit.name,
      href: registry.route(kit.id),
      ...kitStatus(kit),
    }));
    dashboard.render({ writer: core.writerStatus(), kits });
  }

  function cancelImport() {
    importRequest++;
    pendingImport = null;
    dashboard.clearImportReview();
  }

  function describeReview(kit, review) {
    if (!review) return [];
    if (kit.id === 'weekly_bingo') return [`周盘 ${review.weeks} · 历史事件 ${review.events}`];
    if (kit.id !== 'policy_tree') return [];
    return [
      `当前节点 ${review.nodes} · 过往轮次 ${review.archives} · 成长观察 ${review.observations}`,
      review.notice,
    ].filter(Boolean);
  }

  async function inspectFile(file) {
    cancelImport();
    const request = importRequest;
    if (!file) return;
    dashboard.showMessage('正在校验备份…');
    try {
      if (!/\.json$/i.test(file.name)) throw new Error('请选择 JSON 备份文件。');
      if (file.size > 20 * 1024 * 1024) throw new Error('备份文件需小于 20 MiB。');
      const text = await file.text();
      if (request !== importRequest) return;
      const { payload, migrated } = parseBackup(text);
      const entries = Object.entries(payload).map(([id, data]) => ({ kit: registry.get(id), data }));
      // B2: an older single-kit backup still carries seats inside the tree payload.
      // Split them out explicitly rather than quietly writing them twice.
      const policy = payload.policy_tree;
      const legacySeats = policy && Array.isArray(policy.seats) ? policy.seats.length : 0;
      let split = 0;
      if (legacySeats) {
        const seatKit = registry.get('sacred_seat');
        if (!seatKit) throw new Error(`此备份含 ${legacySeats} 个神圣座位，但当前版本没有神圣座位套件，已整次拒绝。`);
        const tree = entries.find(entry => entry.kit.id === 'policy_tree');
        if (tree) tree.data = { ...tree.data, seats: [] };
        entries.push({ kit: seatKit, data: { format: 'sacred-seat-backup', version: 1, seats: policy.seats } });
        split = legacySeats;
      }
      const details = [];
      for (const { kit, data } of entries) {
        const lines = describeReview(kit, kit.validateAndImportData(data, { dryRun: true }));
        const prefix = entries.length > 1 && lines.length ? `${kit.name}：` : '';
        details.push(...lines.map(line => prefix + line));
      }
      if (split) details.push(`此备份含 ${split} 个神圣座位，确认后将同时导入「神圣座位」套件。`);
      pendingImport = { entries, migrated };
      dashboard.showMessage('');
      dashboard.showImportReview({
        message: migrated
          ? '已校验旧版备份。确认后将合并并升级为 Kits 格式。'
          : entries.length === 1 ? `${entries[0].kit.name} 备份已校验。` : `${entries.length} 个套件的备份已校验。`,
        details,
      });
    } catch (error) {
      if (request === importRequest) dashboard.showMessage(error.message, { error: true });
    }
  }

  // Every participating key is snapshotted first, so a failure leaves the
  // workspace exactly as it was instead of half restored.
  function confirmImport() {
    if (!pendingImport) return;
    if (!window.CvpWriter.canWrite()) {
      dashboard.showMessage('当前窗口只读，本次导入未保存。', { error: true });
      return;
    }
    const { entries, migrated } = pendingImport;
    const keys = entries.map(({ kit }) => kit.storageKey && kit.storageKey()).filter(Boolean);
    const written = [];
    try {
      window.CvpCommit.run(storage, keys, () => {
        for (const { kit, data } of entries) {
          kit.validateAndImportData(data);
          written.push(kit.name);
        }
      });
      cancelImport();
      dashboard.showMessage(migrated
        ? '已将旧版单体备份迁移至 CVP Kits，并保存到本机。'
        : `${written.join('、')} 已合并并保存到本机。`);
    } catch (error) {
      // Refresh synchronously from the restored bytes, without seeding or settling.
      if (core.reloadAfterRollback) core.reloadAfterRollback();
      else core.retryStorage?.();
      for (const kit of registry.list()) kit.reload?.({ afterRollback: true });
      renderStatus();
      dashboard.showMessage(error.message, { error: true });
    }
  }

  const dashboard = window.CvpDashboard.create(home, {
    async onCheckUpdate(button) {
      const pwa = window.CvpPwa;
      if (!pwa) { dashboard.showUpdateStatus('当前环境无法检查更新。'); return; }
      button.disabled = true;
      dashboard.showUpdateStatus('正在检查更新…');
      try {
        const result = await pwa.checkForUpdate();
        dashboard.showUpdateStatus({
          waiting: '新版本已准备好。请在提示中点「更新」。',
          installing: '正在准备应用资源，请稍候。',
          current: '未发现新版本。',
        }[result] || '暂时无法检查更新，请确认联网后重试。');
      } catch (_) {
        dashboard.showUpdateStatus('暂时无法检查更新，请确认联网后重试。');
      } finally {
        button.disabled = false;
      }
    },
    async onExport() {
      try {
        const result = await saveBackup(exportBackup());
        if (result === 'shared') dashboard.showMessage('请在分享菜单中存储 JSON。');
        if (result === 'downloaded') dashboard.showMessage('已请求下载；请确认浏览器下载列表或「文件」App → 下载项中存在该 JSON，且大小不为空。');
      } catch (error) {
        dashboard.showMessage(error.message, { error: true });
      }
    },
    onImportFile: inspectFile,
    onConfirmImport: confirmImport,
    onCancelImport() { cancelImport(); dashboard.showMessage(''); },
  });

  // A1: seats used to live inside the Policy Tree record. Move them once, under
  // the workspace lock, before any kit renders from either key.
  let migrationStarted = false;
  function migrateCombinedSeats() {
    if (migrationStarted || !window.CvpWriter.canWrite()) return;
    migrationStarted = true;
    let result;
    try {
      result = window.CvpMigrate.seats({
        storage,
        now: () => runtime.now(),
        policy: { key: runtime.storageKey, codec: envelope.localCodec },
        sacred: { key: window.SacredSeatStore.key, codec: window.SacredSeatStore.codec() },
      });
    } catch (error) {
      dashboard.showMessage(error.message, { error: true });
      return;
    }
    if (result.error) { dashboard.showMessage(result.error, { error: true }); return; }
    if (!result.moved) return;
    window.PreviewCore?.retryStorage?.();
    registry.get('sacred_seat')?.reload?.();
    renderStatus();
    dashboard.showNotice(`已将 ${result.moved} 个神圣座位拆分迁移至独立套件。`);
  }

  const kitContext = Object.freeze({
    navigate: hash => { window.location.hash = hash; },
    notifyStatusChange: renderStatus,
    canWrite: () => window.CvpWriter.canWrite(),
  });

  function showRoute() {
    const hash = window.location.hash;
    const kit = registry.atRoute(hash);
    if (!kit && hash !== '#/') history.replaceState(history.state, '', '#/');
    if (initialized && kit === currentKit) return;

    currentKit?.unmount();
    currentKit = kit;
    if (kit) {
      cancelImport();
      dashboard.showMessage('');
      host.setAttribute('aria-label', kit.name);
      kit.mount(content, kitContext);
    }
    home.hidden = !!kit;
    host.hidden = !kit;
    document.title = kit ? `${kit.name} · CVP Kits` : 'CVP Kits';
    if (initialized && core.writerStatus() === 'primary') core.beforeInteraction();
    if (!kit) renderStatus();
    if (initialized) {
      (kit ? host : home.querySelector('h1')).focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    initialized = true;
  }

  // iOS raises the keyboard above the layout viewport, so a field focused inside
  // a bottom sheet can end up hidden behind it. Nudge it back into view once the
  // keyboard has settled instead of leaving the caret invisible.
  document.addEventListener('focusin', event => {
    const field = event.target;
    if (!field || typeof field.matches !== 'function' || typeof field.closest !== 'function') return;
    if (!field.matches('input, textarea, select')) return;
    if (!field.closest('dialog[open]')) return;
    setTimeout(() => field.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
  });

  window.CvpShell = Object.freeze({
    exportBackup, parseBackup, saveBackup, isStandalone,
    writer: window.CvpWriter,
    commit: window.CvpCommit.apply,
  });
  core.subscribe(renderStatus);
  window.CvpWriter.subscribe(state => { if (state.owned) migrateCombinedSeats(); });
  if (window.CvpWriter.canWrite()) migrateCombinedSeats();
  window.addEventListener('hashchange', showRoute);
  showRoute();
})();
