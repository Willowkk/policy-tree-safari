(function () {
  'use strict';

  const core = window.PreviewCore;
  const workspace = document.getElementById('policy-tree-workspace');

  /** @type {CvpKitModule} */
  const PolicyTreeKit = {
    id: 'policy_tree',
    name: 'Policy Tree',
    icon: 'icon.svg',
    version: 'v0.5',
    mount(container) {
      if (workspace.parentNode !== container) container.appendChild(workspace);
      workspace.hidden = false;
    },
    unmount() {
      for (const dialog of workspace.querySelectorAll('dialog[open]')) dialog.close();
      workspace.hidden = true;
    },
    storageKey: () => window.PreviewRuntime.storageKey,
    getStatusSummary: () => core.getStatusSummary(),
    statusLabel() {
      const summary = core.getStatusSummary();
      if (!summary.activeNodesCount) return '还没有国策';
      const nightly = { pending: ' · 昨晚待确认', confirmed: ' · 昨晚已确认' }[summary.nightlyStatus] || '';
      return `${summary.activeNodesCount} 条国策${nightly}`;
    },
    exportData: () => core.exportData(),
    validateAndImportData(data, { dryRun = false } = {}) {
      if (data?.format !== 'policy-tree-backup' || data.version !== 3) {
        throw new Error('Policy Tree 备份需包含完整的 v3 数据。');
      }
      const incoming = window.PreviewBackup.parse(JSON.stringify(data));
      if (dryRun) {
        core.validateImport(incoming);
        return {
          nodes: incoming.nodes.length,
          archives: incoming.archived.length,
          observations: incoming.observations.length,
          seats: incoming.seats.length,
          notice: incoming.importNotice,
        };
      }
      return core.importData(incoming);
    },
  };

  window.PolicyTreeKit = window.CvpKitRegistry.register(Object.freeze(PolicyTreeKit));
})();
