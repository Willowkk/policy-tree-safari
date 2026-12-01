(function () {
  'use strict';

  const core = window.PreviewCore;
  const workspace = document.getElementById('policy-tree-workspace');

  /** @type {CvpKitModule} */
  const PolicyTreeKit = {
    id: 'policy_tree',
    name: 'Policy Tree',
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
    // Two lines for the Hub row: what needs attention now, then the ledger.
    statusLines() {
      const summary = core.getStatusSummary();
      if (!summary.activeNodesCount) return { primary: '还没有国策', secondary: '今日可点亮', alert: false };
      const primary = summary.needsNightlyConfirm ? '昨晚待确认' : summary.dailyAllowanceLeft ? '今日可点亮' : '今日已点亮';
      return { primary, secondary: `进行中 ${summary.activeNodesCount} 条 · 最长 ${summary.maxMaintainedRound} 天`, alert: summary.needsNightlyConfirm };
    },
    statusLabel() {
      const lines = this.statusLines();
      return [lines.primary, lines.secondary].filter(Boolean).join(' · ');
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
