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
    // The Hub row renders parts, not one string: numbers get the kit's accent
    // colour, everything else stays quiet grey.
    statusLine() {
      const summary = core.getStatusSummary();
      if (!summary.activeNodesCount) return { alert: false, parts: [{ text: '还没有国策' }, { text: '今日可点亮' }] };
      const state = summary.needsNightlyConfirm ? '今日待确认' : summary.dailyAllowanceLeft ? '今日可点亮' : '今日已点亮';
      return {
        alert: summary.needsNightlyConfirm,
        parts: [{ count: summary.activeNodesCount, text: '项生效' }, { text: state }],
      };
    },
    statusLabel() {
      return this.statusLine().parts.map(part => [part.label, part.count, part.text].filter(value => value !== undefined && value !== '').join(' ')).join(' · ');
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
