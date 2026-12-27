const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const nameOf = (state, id) =>
  state.gladiators.find((gladiator) => gladiator.id === id)?.name ?? id;

export const netEscapeActor = (state, viewerId = null) => {
  if (state.phaseStep !== 'netEscape' || !state.netEscape) {
    return null;
  }
  const currentId = state.netEscape.currentGladiatorId ?? state.plotting?.currentGladiatorId ?? null;
  if (state.netEscape.stage === 'drag') {
    const ids = Object.keys(state.netEscape.drag ?? {});
    if (viewerId && ids.includes(viewerId) && !state.netEscape.drag[viewerId]?.locked) {
      return state.gladiators.find((gladiator) => gladiator.id === viewerId) ?? null;
    }
    if (currentId && ids.includes(currentId) && !state.netEscape.drag[currentId]?.locked) {
      return state.gladiators.find((gladiator) => gladiator.id === currentId) ?? null;
    }
    const pending = ids.find((id) => !state.netEscape.drag[id]?.locked);
    return state.gladiators.find((gladiator) => gladiator.id === pending) ?? null;
  }
  const trapped = (state.gladiators ?? []).filter((gladiator) => gladiator.ensnared);
  if (viewerId) {
    const self = trapped.find((gladiator) => gladiator.id === viewerId);
    if (self && !state.netEscape.locked?.[self.id]) {
      return self;
    }
  }
  if (currentId) {
    const current = trapped.find((gladiator) => gladiator.id === currentId && !state.netEscape.locked?.[gladiator.id]);
    if (current) {
      return current;
    }
  }
  return trapped.find((gladiator) => !state.netEscape.locked?.[gladiator.id]) ?? trapped[0] ?? null;
};

export const renderNetEscapePanel = (root, state, draft = {}) => {
  const pending = state.phaseStep === 'netEscape' && state.netEscape;
  if (!pending) {
    return false;
  }
  const actor = netEscapeActor(state, draft.viewerId);
  if (!actor) {
    root.hidden = false;
    root.innerHTML = `
      <section class="combat-panel" data-testid="net-escape-panel">
        <p class="eyebrow">Net escape · 17.351</p>
        <h2>Waiting for net escape choices…</h2>
      </section>
    `;
    return true;
  }

  if (state.netEscape.stage === 'drag') {
    const cf = Number(draft.cf ?? state.netEscape.drag?.[actor.id]?.cf ?? 0);
    const available = Math.max(
      0,
      (actor.cf?.current ?? 0) - (actor.stun ?? 0) - (actor.netCfSpent ?? 0),
    );
    root.hidden = false;
    root.innerHTML = `
      <section class="combat-panel" data-testid="net-escape-panel" aria-label="Drag prone">
        <p class="eyebrow">Drag prone · 17.352</p>
        <h2>${escapeHtml(actor.name)} may drag the ensnared opponent</h2>
        <p>Roll 3 dice + ST + CF. A total of 19 or more drags the still-ensnared gladiator prone.</p>
        <div class="combat-stepper">
          <button type="button" data-net-adjust="cf" data-delta="-1">−</button>
          <strong data-testid="drag-cf">${cf}</strong>
          <button type="button" data-net-adjust="cf" data-delta="1">+</button>
        </div>
        <p>${available} CF remaining after the net attack.</p>
        <div class="phase-actions">
          <button type="button" class="primary-btn" id="net-escape-lock" data-testid="net-escape-lock">Lock drag CFs</button>
        </div>
      </section>
    `;
    return true;
  }

  const netFree = Number(draft.netFree ?? state.netEscape.allocations?.[actor.id]?.netFree ?? 0);
  const available = Math.max(
    0,
    (actor.cf?.current ?? 0) - (actor.stun ?? 0) - (actor.netCfSpent ?? 0),
  );
  root.hidden = false;
  root.innerHTML = `
    <section class="combat-panel" data-testid="net-escape-panel" aria-label="Escape the net">
      <p class="eyebrow">Escape the net · 17.351</p>
      <h2>${escapeHtml(actor.name)} is ensnared</h2>
      <p>Allocate Net Free CFs, then roll 3 dice − NF. A result of 6 or less escapes. Any freeing roll greater than 0 is Net Loss on attacks against you this phase.</p>
      <div class="combat-stepper">
        <button type="button" data-net-adjust="netFree" data-delta="-1">−</button>
        <strong data-testid="net-free">${netFree}</strong>
        <button type="button" data-net-adjust="netFree" data-delta="1">+</button>
      </div>
      <p>${available} CF available. Spent Net Free CFs cannot attack or defend this phase.</p>
      <p>Holder: ${escapeHtml(nameOf(state, actor.ensnaredBy))}</p>
      <div class="phase-actions">
        <button type="button" class="primary-btn" id="net-escape-lock" data-testid="net-escape-lock">Lock Net Free</button>
      </div>
    </section>
  `;
  return true;
};
