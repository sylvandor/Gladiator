const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const nameOf = (state, id) =>
  state.gladiators.find((gladiator) => gladiator.id === id)?.name ?? id ?? 'Gladiator';

export const renderMissusPanel = (root, state) => {
  if (!root) {
    return false;
  }
  if (state.phaseStep !== 'missus' || !state.missus) {
    return false;
  }

  const pending = state.missus;
  const loser = nameOf(state, pending.loserId);
  const winner = nameOf(state, pending.winnerId);

  if (pending.stage === 'choice') {
    root.hidden = false;
    root.innerHTML = `
      <section class="combat-panel missus-panel" data-testid="missus-panel" aria-label="Moment of Truth">
        <p class="eyebrow">Moment of Truth · 19.24</p>
        <h2>${escapeHtml(loser)} is helpless before ${escapeHtml(winner)}</h2>
        <p>Another enemy remains active. ${escapeHtml(winner)} may dispatch the prone foe now, or allow an appeal to the crowd.</p>
        <div class="phase-actions">
          <button type="button" class="primary-btn" id="missus-appeal" data-testid="missus-appeal">Allow Missus appeal</button>
          <button type="button" id="missus-dispatch" data-testid="missus-dispatch">Dispatch without appeal</button>
        </div>
      </section>
    `;
    return true;
  }

  const verdict = pending.spared ? 'Missus — spared' : 'Pollice Verso — death';
  root.hidden = false;
  root.innerHTML = `
    <section class="combat-panel missus-panel" data-testid="missus-panel" aria-label="Moment of Truth verdict">
      <p class="eyebrow">Moment of Truth · 19.2</p>
      <h2>${escapeHtml(verdict)}</h2>
      <p>${escapeHtml(loser)} appealed to the crowd against ${escapeHtml(winner)}.</p>
      <ul class="combat-meta">
        <li>Attack CF ${pending.attackCf ?? 0} − Defense CF ${pending.defenseCf ?? 0} = net ${pending.netCf ?? 0}</li>
        <li>${pending.dieRoll == null ? 'Net CF 0 or less: automatic Down (19.21).' : `Die ${pending.dieRoll} · column ${escapeHtml(pending.columnLabel ?? '')}`}</li>
        <li>Chart result: <strong>${escapeHtml(pending.result ?? '')}</strong></li>
      </ul>
      <div class="phase-actions">
        ${state.status === 'ended'
          ? '<p>The match is over. Use New Match to start another bout.</p>'
          : '<button type="button" class="primary-btn" id="missus-continue" data-testid="missus-continue">Continue</button>'}
      </div>
    </section>
  `;
  return true;
};
