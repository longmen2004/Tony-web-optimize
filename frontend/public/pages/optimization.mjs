// Optimization workspace page shell:
// Connection notice -> 6-tab Horizontal Tab Bar -> Global Status Bar -> Active Tab View.
// Strict CSP: zero inline styles.
import { esc, optimizationTabs } from '../ui-core.mjs';
import { connectionNotice } from '../shared/connection-notice.mjs';
import { freshOptimizationState } from '../controls/optimization-state.mjs';
import { optGlobalBar } from '../components/opt-global-bar.mjs';
import { optWalkBalanceTab } from '../components/opt-walk-balance.mjs';
import { optArmBalanceTab } from '../components/opt-arm-balance.mjs';
import { optTurnTuningTab } from '../components/opt-turn-tuning.mjs';
import { optIkRecoveryTab } from '../components/opt-ik-recovery.mjs';
import { optGeometrySafetyTab } from '../components/opt-geometry-safety.mjs';
import { optRunLogsTab } from '../components/opt-run-logs.mjs';

export function optimization(state) {
  const opt = state.optimization || freshOptimizationState();
  const current = optimizationTabs.some(t => t.id === state.optimizationTab) ? state.optimizationTab : 'walk-balance';
  const tabsHtml = `<nav class="settings-tabs opt-tabs" aria-label="Optimization sections">${optimizationTabs.map(tab =>
    `<a href="${tab.path}" data-nav="optimization" data-opt-tab="${tab.id}" class="${tab.id === current ? 'selected' : ''}" ${tab.id === current ? 'aria-current="page"' : ''}>${esc(tab.label)}</a>`
  ).join('')}</nav>`;

  const body = current === 'arm-balance' ? optArmBalanceTab(state, opt)
    : current === 'turn-tuning' ? optTurnTuningTab(state, opt)
      : current === 'ik-recovery' ? optIkRecoveryTab(state, opt)
        : current === 'geometry-safety' ? optGeometrySafetyTab(state, opt)
          : current === 'run-logs' ? optRunLogsTab(state, opt)
            : optWalkBalanceTab(state, opt);

  return `${connectionNotice(state)}<div class="opt-workspace">${tabsHtml}${optGlobalBar(state, opt)}<div class="opt-body">${body}</div></div>`;
}
