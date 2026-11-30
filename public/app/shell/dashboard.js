(function () {
  'use strict';

  const nightlyLabels = {
    pending: '待确认',
    confirmed: '已确认',
    none: '无需确认',
  };
  const writerLabels = {
    loading: '正在检查写锁',
    primary: 'Primary Writer',
    readonly: 'Read-Only',
  };

  function formatStorage(bytes) {
    if (bytes == null) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KiB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
  }

  function create(root, { onExport, onImportFile, onConfirmImport, onCancelImport, onRetryWriter }) {
    root.classList.add('cvp-dashboard');
    root.innerHTML = `
      <div class="cvpd-console">
        <header class="cvpd-status" aria-label="系统状态">
          <span class="cvpd-system-label">系统状态</span>
          <ul class="cvpd-status-list">
            <li><span class="cvpd-status-label">基准时区</span><span class="cvpd-mono">Asia/Shanghai</span></li>
            <li data-cvp="writer">
              <span class="cvpd-writer-icon" aria-hidden="true" data-cvp="writerIcon"></span>
              <span data-cvp="writerText">正在检查写锁</span>
              <button class="cvpd-retry" type="button" data-cvp="retryWriter" hidden>重试写锁</button>
            </li>
            <li data-cvp="radar"><span class="cvpd-indicator" aria-hidden="true"></span><span>昨夜维护</span><strong data-cvp="radarText">读取中</strong></li>
          </ul>
        </header>

        <div class="cvpd-title">
          <h1 tabindex="-1">CVP Kits</h1>
          <p>控制中心</p>
        </div>

        <section class="cvpd-section" aria-labelledby="cvpd-pillars-heading">
          <div class="cvpd-section-heading"><h2 id="cvpd-pillars-heading">CVP 三维</h2><span>活跃规则</span></div>
          <dl class="cvpd-pillars">
            <div class="cvpd-pillar"><dt>Capability<span>能力</span></dt><dd data-cvp="ability">—</dd></div>
            <div class="cvpd-pillar"><dt>Vitality<span>体力</span></dt><dd data-cvp="vitality">—</dd></div>
            <div class="cvpd-pillar"><dt>Presence<span>魅力</span></dt><dd data-cvp="presence">—</dd></div>
          </dl>
        </section>

        <section class="cvpd-section" aria-labelledby="cvpd-kits-heading">
          <div class="cvpd-section-heading"><h2 id="cvpd-kits-heading">Kits</h2></div>
          <div class="cvpd-grid">
            <a class="cvpd-kit" href="#/kit/policy-tree" aria-labelledby="cvpd-kit-name cvpd-kit-enter">
              <div class="cvpd-kit-heading">
                <span class="cvpd-kit-icon" aria-hidden="true"><i></i><i></i><i></i></span>
                <div><h3 id="cvpd-kit-name">Policy Tree</h3><span class="cvpd-kit-label">国策树</span></div>
                <span class="cvpd-version cvpd-mono" data-cvp="version">v0.5</span>
              </div>
              <dl class="cvpd-metrics">
                <div><dt>昨夜维护</dt><dd data-cvp="nightly">—</dd></div>
                <div><dt>今日点亮剩余</dt><dd class="cvpd-mono" data-cvp="allowance">—</dd></div>
                <div><dt>生效节点</dt><dd class="cvpd-mono" data-cvp="nodes">—</dd></div>
                <div><dt>最长轮次</dt><dd class="cvpd-mono" data-cvp="round">—</dd></div>
              </dl>
              <div class="cvpd-seats">
                <div class="cvpd-seat-heading"><strong>神圣座位</strong><span data-cvp="seatSummary">—</span></div>
                <ul class="cvpd-seat-list" data-cvp="seats" hidden></ul>
              </div>
              <span class="cvpd-enter" id="cvpd-kit-enter">进入策略树 <span aria-hidden="true">↗</span></span>
            </a>
            <div class="cvpd-extension">
              <div data-cvp="additionalKits" class="cvpd-additional-kits" hidden></div>
              <div class="cvpd-standby"><span class="cvpd-plus" aria-hidden="true">+</span><div><h3>Standby Slot</h3><p>扩展待接入</p></div></div>
              <div class="cvpd-standby"><span class="cvpd-plus" aria-hidden="true">+</span><div><h3>Standby Slot</h3><p>扩展待接入</p></div></div>
            </div>
          </div>
        </section>

        <footer class="cvpd-tray" aria-labelledby="cvpd-tray-heading">
          <div class="cvpd-tray-heading">
            <h2 id="cvpd-tray-heading">系统托盘</h2>
            <p>本机数据占用 <strong class="cvpd-mono" data-cvp="storage">—</strong></p>
          </div>
          <div class="cvpd-actions">
            <button type="button" data-cvp="export" disabled>导出全局 JSON</button>
            <button type="button" data-cvp="import" disabled>导入备份</button>
            <input type="file" accept=".json,application/json" data-cvp="file" hidden>
          </div>
          <p class="cvpd-message" data-cvp="message" role="status" hidden></p>
        </footer>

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
    let displayedKits, displayedSeats;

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

    function renderSeats(seats) {
      if (!seats) return;
      field.seatSummary.textContent = seats.total ? `${seats.total} 席 · ${seats.healthy} 合规 · ${seats.violated} 违规重置` : '暂无座位';
      const recent = (seats.seats || []).slice(0, 3);
      const key = JSON.stringify([recent, seats.total]);
      if (displayedSeats === key) return;
      displayedSeats = key;
      field.seats.replaceChildren();
      field.seats.hidden = !recent.length;
      for (const seat of recent) {
        const row = document.createElement('li');
        const name = document.createElement('span');
        name.className = 'cvpd-seat-name';
        name.textContent = name.title = seat.name;
        row.append(name);
        for (const [label, generation, violated] of [
          ['主链', seat.mainGeneration, seat.mainViolated],
          ['预约链', seat.auxGeneration, seat.auxViolated],
        ]) {
          const chain = document.createElement('span');
          chain.textContent = `${label} G${generation} · ${violated ? '上代违规' : '合规'}`;
          chain.dataset.tone = violated ? 'warning' : 'normal';
          row.append(chain);
        }
        field.seats.append(row);
      }
      if (seats.total > recent.length && recent.length) {
        const row = document.createElement('li');
        row.textContent = `另有 ${seats.total - recent.length} 席`;
        field.seats.append(row);
      }
    }

    function renderKits(kits) {
      const policyTree = kits.find(kit => kit.id === 'policy_tree');
      if (policyTree?.version) field.version.textContent = policyTree.version;
      const otherKits = kits.filter(kit => kit.id !== 'policy_tree');
      const key = JSON.stringify(otherKits.map(({ id, name, version, href }) => [id, name, version, href]));
      if (displayedKits === key) return;
      displayedKits = key;
      field.additionalKits.replaceChildren();
      field.additionalKits.hidden = !otherKits.length;
      for (const kit of otherKits) {
        const card = document.createElement('a');
        card.className = 'cvpd-extension-kit';
        card.href = kit.href;
        const name = document.createElement('strong');
        name.textContent = kit.name;
        const version = document.createElement('span');
        version.className = 'cvpd-mono';
        version.textContent = kit.version;
        card.append(name, version);
        field.additionalKits.append(card);
      }
    }

    function render({ summary, writer, storageBytes, kits = [] }) {
      const nightly = summary?.nightlyStatus || (summary?.needsNightlyConfirm ? 'pending' : 'none');
      field.writer.dataset.tone = writer === 'primary' ? 'good' : 'normal';
      field.writerIcon.dataset.writer = writer;
      field.writerText.textContent = writerLabels[writer] || writerLabels.loading;
      field.retryWriter.hidden = writer !== 'readonly' || !onRetryWriter;
      field.radar.dataset.tone = summary && nightly === 'pending' ? 'warning' : 'normal';
      field.radarText.textContent = summary ? nightlyLabels[nightly] : '读取中';
      field.nightly.textContent = summary ? nightlyLabels[nightly] : '—';
      field.nightly.dataset.tone = summary && nightly === 'pending' ? 'warning' : 'normal';
      field.allowance.textContent = summary ? summary.dailyAllowanceLeft + ' / 1' : '—';
      field.nodes.textContent = summary?.activeNodesCount ?? '—';
      field.round.textContent = summary ? summary.maxMaintainedRound + ' 天' : '—';
      for (const pillar of ['ability', 'vitality', 'presence']) field[pillar].textContent = summary?.pillars?.[pillar] ?? '—';
      field.storage.textContent = formatStorage(storageBytes);
      field.storage.title = storageBytes == null ? '' : storageBytes + ' B';
      field.export.disabled = writer === 'loading' || !summary;
      field.import.disabled = field.confirm.disabled = writer !== 'primary' || !summary;
      renderSeats(summary?.seatsSummary);
      renderKits(kits);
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
    if (onRetryWriter) field.retryWriter.addEventListener('click', onRetryWriter);
    field.import.addEventListener('click', () => field.file.click());
    field.file.addEventListener('change', () => {
      const file = field.file.files[0];
      field.file.value = '';
      if (file) onImportFile(file);
    });
    field.confirm.addEventListener('click', onConfirmImport);
    field.cancel.addEventListener('click', onCancelImport);
    field.review.addEventListener('cancel', event => {
      event.preventDefault();
      onCancelImport();
    });

    return { render, showImportReview, clearImportReview, showMessage };
  }

  window.CvpDashboard = { create };
}());
