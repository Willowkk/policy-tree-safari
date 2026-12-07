(function () {
  'use strict';

  // Badges are inline so the Hub adds no files to public/. Unknown kits fall back
  // to a neutral mark instead of borrowing another kit's identity.
  const BADGES = {
    weekly_bingo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18m6-18v18M3 9h18M3 15h18"/><path d="m5.5 18.5 13-13" stroke-width="2.2"/></svg>',
    policy_tree: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.3"/><circle cx="6" cy="18" r="2.3"/><circle cx="18" cy="18" r="2.3"/><path d="M12 7.4v3.1M6 15.7v-2.2a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v2.2"/></svg>',
    sacred_seat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.6 4.6 10 12"/><path d="M6 12h11.6"/><path d="M8.4 12l-1.4 7"/><path d="M16.2 12l1.4 7"/><path d="M7.7 16h8.9"/></svg>',
  };

  function badge(id) {
    const node = document.createElement('span');
    node.className = 'cvpd-badge';
    node.setAttribute('aria-hidden', 'true');
    if (BADGES[id]) node.innerHTML = BADGES[id];
    else node.textContent = '•';
    return node;
  }

  function statusLine({ alert, parts = [] }) {
    const line = document.createElement('span');
    line.className = alert ? 'cvpd-row-status is-alert' : 'cvpd-row-status';
    parts.forEach((part, index) => {
      if (index) line.append(document.createTextNode(' · '));
      if (part.label) line.append(document.createTextNode(part.label + ' '));
      if (part.count !== '' && part.count != null) {
        const number = document.createElement('span');
        number.className = 'cvpd-num';
        number.textContent = part.count;
        line.append(number);
        if (part.text) line.append(document.createTextNode(' '));
      }
      if (part.text) line.append(document.createTextNode(part.text));
    });
    return line;
  }

  function create(root, { onExport, onImportFile, onConfirmImport, onCancelImport, onCheckUpdate }) {
    root.classList.add('cvp-dashboard');
    root.innerHTML = `
      <div class="cvpd-console">
        <header class="cvpd-title">
          <h1 tabindex="-1">CVP Kits</h1>
        </header>

        <p class="cvpd-notice" data-cvp="notice" role="status" hidden></p>

        <nav class="cvpd-list" aria-label="套件" data-cvp="kits"></nav>

        <section class="cvpd-group" aria-labelledby="cvpd-group-title">
          <h2 class="cvpd-group-title" id="cvpd-group-title">数据与更新</h2>
          <div class="cvpd-group-card">
            <button type="button" class="cvpd-set-row" data-cvp="export" disabled><span>导出全局 JSON</span><span class="cvpd-chevron" aria-hidden="true">›</span></button>
            <button type="button" class="cvpd-set-row" data-cvp="import" disabled><span>导入备份</span><span class="cvpd-chevron" aria-hidden="true">›</span></button>
            <button type="button" class="cvpd-set-row" data-cvp="update"><span>检查更新</span><span class="cvpd-chevron" aria-hidden="true">›</span></button>
            <input type="file" accept="application/json,.json" data-cvp="file" hidden>
          </div>
          <p class="cvpd-message" data-cvp="message" role="status" hidden></p>
          <p class="cvpd-update" data-cvp="updateStatus" role="status" hidden></p>
        </section>

        <dialog class="cvpd-dialog" data-cvp="review" aria-labelledby="cvpd-review-heading">
          <h2 id="cvpd-review-heading">确认导入备份</h2>
          <p data-cvp="reviewMessage"></p>
          <p>同 ID 的本机正文优先。已终结的国策轮次保持封存。</p>
          <ul data-cvp="reviewDetails" hidden></ul>
          <p data-cvp="reviewError" data-tone="warning" role="alert" hidden></p>
          <div class="cvpd-actions">
            <button type="button" data-cvp="cancel" autofocus>取消</button>
            <button type="button" data-cvp="confirm">确认导入</button>
          </div>
        </dialog>
      </div>`;

    const field = Object.fromEntries([...root.querySelectorAll('[data-cvp]')].map(node => [node.dataset.cvp, node]));
    let displayedKits;

    function showMessage(message, { error = false } = {}) {
      if (error && field.review.open) {
        field.reviewError.textContent = message;
        field.reviewError.hidden = !message;
        return;
      }
      field.message.textContent = message;
      field.message.dataset.tone = error ? 'warning' : 'good';
      field.message.hidden = !message;
    }

    function showUpdateStatus(message) {
      field.updateStatus.textContent = message || '';
      field.updateStatus.hidden = !message;
    }

    function showNotice(message) {
      field.notice.textContent = message || '';
      field.notice.hidden = !message;
    }

    function render({ writer, kits }) {
      field.export.disabled = writer === 'loading';
      field.import.disabled = field.confirm.disabled = writer !== 'primary';

      const key = JSON.stringify(kits);
      if (displayedKits === key) return;
      displayedKits = key;
      if (!kits.length) {
        const empty = document.createElement('p');
        empty.className = 'cvpd-empty';
        empty.textContent = '暂无可用套件。';
        field.kits.replaceChildren(empty);
        return;
      }
      const rows = kits.map(kit => {
        const row = document.createElement('a');
        row.className = 'cvpd-row';
        row.href = kit.href;
        if (kit.id) row.dataset.kit = kit.id;
        const main = document.createElement('span');
        main.className = 'cvpd-row-main';
        const title = document.createElement('span');
        title.className = 'cvpd-row-title';
        title.textContent = kit.name;
        main.append(title, statusLine(kit));
        const chevron = document.createElement('span');
        chevron.className = 'cvpd-chevron';
        chevron.textContent = '›';
        chevron.setAttribute('aria-hidden', 'true');
        row.append(badge(kit.id), main, chevron);
        return row;
      });
      field.kits.replaceChildren(...rows);
    }

    function showImportReview({ message, details = [] }) {
      showMessage('');
      field.reviewMessage.textContent = message;
      field.reviewError.textContent = '';
      field.reviewError.hidden = true;
      field.reviewDetails.replaceChildren();
      for (const detail of Array.isArray(details) ? details : [details]) {
        if (!detail) continue;
        const row = document.createElement('li');
        row.textContent = detail;
        field.reviewDetails.append(row);
      }
      field.reviewDetails.hidden = !field.reviewDetails.children.length;
      if (!field.review.open) field.review.showModal();
    }

    function clearImportReview() {
      if (field.review.open) field.review.close();
    }

    field.export.addEventListener('click', onExport);
    field.import.addEventListener('click', () => field.file.click());
    field.file.addEventListener('change', () => {
      const file = field.file.files[0];
      field.file.value = '';
      if (file) onImportFile(file);
    });
    field.confirm.addEventListener('click', onConfirmImport);
    field.cancel.addEventListener('click', onCancelImport);
    field.update.addEventListener('click', () => onCheckUpdate(field.update));
    field.review.addEventListener('cancel', event => {
      event.preventDefault();
      onCancelImport();
    });

    return { render, showImportReview, clearImportReview, showMessage, showNotice, showUpdateStatus };
  }

  window.CvpDashboard = { create };
}());
