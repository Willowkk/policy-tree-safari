(function () {
  'use strict';

  /**
   * @typedef {object} CvpKitModule
   * @property {string} id Stable backup key, using snake_case.
   * @property {string} name
   * @property {string} [icon] Icon URL for the Hub entry.
   * @property {string} version
   * @property {(container: HTMLElement, context: {navigate: Function, notifyStatusChange: Function}) => void} mount
   * @property {() => void} unmount Release view resources. The local data session may outlive the view.
   * @property {() => string} [storageKey] The localStorage key this kit owns, for atomic multi-kit commits.
   * @property {() => object} getStatusSummary Read the kit's latest status.
   * @property {() => string} [statusLabel] One short line for the Hub row. Read-only; omit when there is nothing useful to say.
   * @property {() => {primary: string, secondary?: string, alert?: boolean}} [statusLines] Two-line row summary; preferred over statusLabel.
   * @property {() => object} exportData Return the complete kit payload.
   * @property {(data: object, options?: {dryRun?: boolean}) => object|void} validateAndImportData
   * Validate or commit one payload. A dry run returns a summary without committing imported data.
   */

  const kits = new Map();
  const route = id => `#/kit/${id.replaceAll('_', '-')}`;
  function register(kit) {
    const methods = ['mount', 'unmount', 'getStatusSummary', 'exportData', 'validateAndImportData'];
    if (!kit || typeof kit.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(kit.id) ||
        !kit.name || !kit.version || methods.some(method => typeof kit[method] !== 'function')) {
      throw new TypeError('CVP Kit 模块契约无效。');
    }
    if (kits.has(kit.id)) throw new Error(`CVP Kit 重复注册：${kit.id}`);
    kits.set(kit.id, kit);
    return kit;
  }

  window.CvpKitRegistry = Object.freeze({
    register, route,
    get: id => kits.get(id),
    atRoute: hash => [...kits.values()].find(kit => route(kit.id) === hash),
    list: () => [...kits.values()],
  });
})();
