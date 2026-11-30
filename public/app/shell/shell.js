(function () {
  'use strict';

  const registry = window.CvpKitRegistry;
  const envelope = window.CvpMasterEnvelope;
  const runtime = window.PreviewRuntime;
  const core = window.PreviewCore;
  const home = document.getElementById('cvp-dashboard');
  const host = document.getElementById('cvp-kit-host');
  const content = document.getElementById('cvp-kit-content');
  const back = document.getElementById('cvp-back-to-hub');
  const theme = document.querySelector('meta[name=theme-color]');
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
    const ids = Object.keys(backup.payload);
    for (const id of ids) {
      if (!registry.get(id)) throw new Error(`此版本无法导入套件 ${id}。`);
    }
    if (ids.length !== 1) throw new Error('当前版本每次只能原子恢复一个套件。');
    return backup;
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

  function storageBytes() {
    try {
      const stored = localStorage.getItem(runtime.storageKey);
      return new TextEncoder().encode(stored ?? '').byteLength;
    } catch (_) {
      return null;
    }
  }

  function renderStatus() {
    if (home.hidden) return;
    const kits = registry.list().map(kit => ({
      id: kit.id, name: kit.name, version: kit.version, href: registry.route(kit.id), summary: kit.getStatusSummary(),
    }));
    const writer = core.writerStatus();
    dashboard.render({
      summary: writer === 'loading' ? null : kits.find(kit => kit.id === 'policy_tree')?.summary,
      writer, storageBytes: storageBytes(), kits,
    });
  }

  function cancelImport() {
    importRequest++;
    pendingImport = null;
    dashboard.clearImportReview();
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
      const [id, data] = Object.entries(payload)[0];
      const kit = registry.get(id);
      const review = kit.validateAndImportData(data, { dryRun: true });
      const details = id === 'policy_tree'
        ? [`当前节点 ${review.nodes} · 过往轮次 ${review.archives} · 成长观察 ${review.observations} · 神圣座位 ${review.seats}`, review.notice].filter(Boolean)
        : [];
      pendingImport = { kit, data, migrated };
      dashboard.showMessage('');
      dashboard.showImportReview({
        message: migrated ? '已校验旧版备份。确认后将合并并升级为 Kits 格式。' : `${kit.name} 备份已校验。`,
        details,
      });
    } catch (error) {
      if (request === importRequest) dashboard.showMessage(error.message, { error: true });
    }
  }

  function confirmImport() {
    if (!pendingImport) return;
    const { kit, data, migrated } = pendingImport;
    try {
      kit.validateAndImportData(data);
      cancelImport();
      dashboard.showMessage(migrated ? '已将旧版单体备份迁移至 CVP Kits，并保存到本机。' : '备份已合并并保存到本机。');
    } catch (error) {
      dashboard.showMessage(error.message, { error: true });
    }
  }

  const dashboard = window.CvpDashboard.create(home, {
    async onExport() {
      try {
        const result = await saveBackup(exportBackup());
        if (result === 'shared') dashboard.showMessage('请在分享菜单中存储 JSON。');
        if (result === 'downloaded') dashboard.showMessage('已发起完整 JSON 下载。');
      } catch (error) {
        dashboard.showMessage(error.message, { error: true });
      }
    },
    onImportFile: inspectFile,
    onConfirmImport: confirmImport,
    onCancelImport() { cancelImport(); dashboard.showMessage(''); },
    onRetryWriter() { core.retryStorage(); },
  });

  const kitContext = Object.freeze({
    navigate: hash => { window.location.hash = hash; },
    notifyStatusChange: renderStatus,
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
      kit.mount(content, kitContext);
    }
    home.hidden = !!kit;
    host.hidden = !kit;
    document.documentElement.dataset.cvpView = kit ? 'kit' : 'hub';
    theme.content = kit ? '#f5f5f7' : '#101310';
    document.title = kit ? `${kit.name} · CVP Kits` : 'CVP Kits';
    if (initialized && core.writerStatus() === 'primary') core.beforeInteraction();
    if (!kit) renderStatus();
    if (initialized) {
      (kit ? back : home.querySelector('h1')).focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    initialized = true;
  }

  window.CvpShell = Object.freeze({ exportBackup, parseBackup, saveBackup });
  core.subscribe(renderStatus);
  window.addEventListener('hashchange', showRoute);
  showRoute();
})();
