// Global Status Bar (shown under the 6-tab bar on every Optimization tab)
// and Rollback / Backups 3-tab modal renderer. Strict CSP: zero inline styles.
import { esc, icon } from '../ui-core.mjs';
import { ready } from '../shared/view-helpers.mjs';

export function optGlobalBar(state, opt) {
  const connected = ready(state);
  const locked = !connected || state.busy || opt.actionBusy;
  const status = opt.configStatus;
  const loadingStatus = !!opt.loading?.configStatus;
  const stale = status ? Boolean(status.continuous_profiles_stale) : null;

  const badge = !connected
    ? '<span class="opt-pill neutral">Profiles: Offline</span>'
    : loadingStatus && !status
      ? '<span class="opt-pill neutral">Profiles: Checking…</span>'
      : stale === true
        ? '<span class="opt-pill warn"><span class="opt-dot warn" aria-hidden="true"></span>Profiles: Out of sync</span>'
        : stale === false
          ? '<span class="opt-pill ok"><span class="opt-dot ok" aria-hidden="true"></span>Profiles: Synced</span>'
          : '<span class="opt-pill neutral">Profiles: Unknown</span>';

  const shortHash = status?.sha256_inputs ? String(status.sha256_inputs).slice(0, 10) : '';
  const rebuildClass = stale === true ? 'button small primary' : 'button small';
  const busyBadge = opt.actionBusy
    ? `<span class="opt-pill info" role="status"><span class="opt-dot info" aria-hidden="true"></span>${esc(opt.busyLabel || 'Robot busy…')}</span>`
    : '';

  const errorBanner = opt.bannerError
    ? `<div class="opt-alert error" role="alert">
        <span class="opt-alert-icon">${icon('warning')}</span>
        <div class="opt-alert-body"><strong>Robot / RPC Error:</strong> ${esc(opt.bannerError)}</div>
        <button class="icon-button small" type="button" data-op="opt-dismiss-error" aria-label="Dismiss error">×</button>
      </div>`
    : '';

  const rec = opt.recoveryRun;
  const recoveryBar = rec
    ? (() => {
      const pct = rec.durationMs > 0 ? Math.max(0, Math.min(100, Math.round(((rec.durationMs - rec.remainingMs) / rec.durationMs) * 100))) : 50;
      return `<div class="opt-alert warn opt-recovery-banner" role="status" aria-live="polite">
        <span class="opt-alert-icon">${icon('warning')}</span>
        <div class="opt-alert-body">
          <strong>Stand-up Recovery Running (${esc(rec.pose)} · ${esc(rec.frames ?? '—')} frames)</strong>
          <span class="mono">${(rec.remainingMs / 1000).toFixed(1)}s / ${(rec.durationMs / 1000).toFixed(1)}s remaining — Press the red <strong>STOP</strong> button at top-right to abort anytime.</span>
          <progress class="opt-progress" max="100" value="${pct}"></progress>
        </div>
      </div>`;
    })()
    : '';

  return `<section class="opt-global-bar" aria-label="Optimization global status">
    <div class="opt-global-row">
      <div class="opt-global-left">
        ${badge}
        ${shortHash ? `<span class="opt-meta-chip mono" title="Continuous profile input hash">sha256: ${esc(shortHash)}</span>` : ''}
        ${busyBadge}
      </div>
      <div class="opt-global-actions">
        <button class="button small" type="button" data-op="opt-refresh-tab" ${!connected ? 'disabled' : ''} title="Refresh read-only data for this tab">${icon('refresh')} Refresh</button>
        <button class="${rebuildClass}" type="button" data-op="opt-rebuild-profiles" ${locked ? 'disabled' : ''}>${icon('bolt')} Rebuild Profiles</button>
        <button class="button small" type="button" data-op="opt-open-rollback" ${!connected ? 'disabled' : ''}>${icon('history')} Rollback / Backups</button>
      </div>
    </div>
    ${recoveryBar}
    ${errorBanner}
  </section>`;
}

export const BACKUP_TABS = [
  { id: 'arm-balance', label: 'Arm Balance' },
  { id: 'robot-geometry', label: 'Robot Geometry' },
  { id: 'calibration', label: 'Calibration' }
];

export function renderBackupRows(list, category, locked) {
  if (list === null) return '<p class="opt-empty">Loading backups…</p>';
  if (!list.length) return '<p class="opt-empty">No backups found for this category yet.</p>';
  return `<div class="opt-table-wrap"><table class="opt-table">
    <thead><tr><th>Backup</th><th>Created</th><th>Tag / Reason</th><th>Files</th><th></th></tr></thead>
    <tbody>
      ${list.map(b => `<tr>
        <td class="mono opt-break">${esc(b.backup_name)}</td>
        <td class="mono opt-nowrap">${esc(b.created_at || '—')}</td>
        <td>
          ${b.tag ? `<span class="opt-pill neutral">${esc(b.tag)}</span> ` : ''}
          <span>${esc(b.reason || (!b.tag ? '—' : ''))}</span>
        </td>
        <td class="mono opt-small">${esc((b.files || []).join(', ') || '—')}</td>
        <td class="opt-cell-right">
          <button class="button small" type="button" data-op="opt-restore-backup" data-backup-cat="${esc(category)}" data-backup-name="${esc(b.backup_name)}" ${locked ? 'disabled' : ''}>Restore</button>
        </td>
      </tr>`).join('')}
    </tbody>
  </table></div>`;
}

export function rollbackModalHtml(opt, locked) {
  const activeTab = opt.backupsModalTab || 'arm-balance';
  const list = opt.backups?.[activeTab] ?? null;
  const err = opt.errors?.[`backups:${activeTab}`];
  return `<div class="opt-modal-body">
    <p class="opt-note info">Restoring a backup automatically creates a <strong>pre-restore backup</strong> of the current configuration on the Raspberry Pi before applying changes.</p>
    <div class="opt-seg-bar" role="tablist" aria-label="Backup categories">
      ${BACKUP_TABS.map(t => `<button type="button" role="tab" aria-selected="${t.id === activeTab}" class="opt-seg-btn${t.id === activeTab ? ' selected' : ''}" data-op="opt-rollback-tab" data-backup-cat="${t.id}">${esc(t.label)}</button>`).join('')}
    </div>
    ${err ? `<p class="opt-note error">${esc(err)}</p>` : ''}
    ${renderBackupRows(list, activeTab, locked)}
    <div class="dialog-footer">
      <button class="button small" type="button" data-op="opt-rollback-refresh" data-backup-cat="${esc(activeTab)}">${icon('refresh')} Reload List</button>
      <button class="button" type="button" data-close-dialog>Close</button>
    </div>
  </div>`;
}
