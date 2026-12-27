import {
  BODY_AREAS,
  availableCombatFactors,
  canAttackTarget,
  emptyAllocation,
  opponentOf,
  opponentsOf,
  swordCombatFront,
  validateAllocation,
} from '../engine/index.js';
import {currentPlotter, getOnlineViewerId, viewerState} from './plotView.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const AREA_NAMES = Object.fromEntries(BODY_AREAS.map((area) => [area.id, area.name]));

const formatBonus = (value) => (value > 0 ? `+${value}` : `${value ?? 0}`);

export const combatActor = (state) => {
  if (state.playMode === 'online') {
    const viewerId = getOnlineViewerId();
    return state.gladiators.find((gladiator) => gladiator.id === viewerId) ?? currentPlotter(state);
  }
  if (state.playMode === 'hotseat' || state.playMode === 'solo') {
    return currentPlotter(state);
  }
  const currentId = state.combat?.currentGladiatorId ?? state.gladiators[0]?.id;
  return state.gladiators.find((gladiator) => gladiator.id === currentId) ?? state.gladiators[0] ?? null;
};

export const defaultCombatDraft = (state, gladiatorId) => {
  const existing = state.combat?.allocations?.[gladiatorId];
  if (existing && !existing.hidden) {
    return {
      attacks: (existing.attacks ?? []).map((attack) => ({...attack})),
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0, ...(existing.defense ?? {})},
      twentyFiveDrmOrder: existing.twentyFiveDrmOrder ?? null,
    };
  }
  return emptyAllocation();
};

const stepper = (kind, area, value, targetId = '') => `
  <div class="combat-stepper">
    <button type="button" data-combat-adjust="${kind}" data-area="${area}" data-target="${targetId ?? ''}" data-delta="-1">−</button>
    <strong>${value}</strong>
    <button type="button" data-combat-adjust="${kind}" data-area="${area}" data-target="${targetId ?? ''}" data-delta="1">+</button>
  </div>
`;

export const renderCombatPanel = (root, state, draft) => {
  const pending = state.phaseStep === 'combat' && state.combat;
  root.hidden = !pending;
  if (!pending) {
    root.innerHTML = '';
    return;
  }

  const view = viewerState(state);
  const resolved = state.combat.stage === 'resolved';
  const readyToResolve = state.combat.revealed && !resolved;
  if (readyToResolve) {
    root.innerHTML = `
      <section class="combat-panel" data-testid="combat-panel" aria-label="Combat resolution">
        <p class="eyebrow">Combat resolution · 8.4 / 8.5</p>
        <h2>Turn ${state.turn} · Phase ${state.phase} allocations revealed</h2>
        <p>Both sides locked their CF allocations. Resolve attacks in Attack Sequence Chart order.</p>
        <div class="phase-actions">
          <button type="button" class="primary-btn" id="combat-resolve" data-testid="combat-resolve">Resolve attacks</button>
        </div>
      </section>
    `;
    return;
  }
  if (resolved) {
    const rows = (state.combat.results ?? []).map((entry) => {
      const attacker = state.gladiators.find((gladiator) => gladiator.id === entry.attackerId)?.name ?? entry.attackerId;
      const defender = state.gladiators.find((gladiator) => gladiator.id === entry.defenderId)?.name ?? entry.defenderId;
      const result = entry.result === '-' ? 'Miss' : entry.result;
      const positional = entry.positionalDrm ? `, positional DRM +${entry.positionalDrm}` : '';
      return `<li>${escapeHtml(attacker)} → ${escapeHtml(defender)} ${escapeHtml(AREA_NAMES[entry.area])}:
        dice ${entry.rolls.join('+')} = ${entry.dice}, column ${entry.column}${positional},
        modified ${entry.modifiedRoll} → <strong>${escapeHtml(result)}</strong></li>`;
    }).join('');
    root.innerHTML = `
      <section class="combat-panel" data-testid="combat-panel" aria-label="Combat resolution">
        <p class="eyebrow">Combat resolution · 8.5</p>
        <h2>Turn ${state.turn} · Phase ${state.phase} CRT results</h2>
        ${rows ? `<ol class="combat-results">${rows}</ol>` : '<p>No attacks were resolved this phase.</p>'}
        <div class="phase-actions">
          <button type="button" class="primary-btn" id="combat-continue" data-testid="combat-continue">Continue to next phase</button>
        </div>
      </section>
    `;
    return;
  }

  const actor = combatActor(state);
  if (!actor) {
    root.innerHTML = '';
    return;
  }
  if (state.playMode === 'online' && state.combat.locked?.[actor.id] && !state.combat.revealed) {
    root.innerHTML = `
      <section class="combat-panel online-waiting" data-testid="combat-panel" aria-label="Waiting for opponent">
        <p class="eyebrow">Combat allocation · 8.3</p>
        <h2>Waiting for Opponent to lock their combat factors…</h2>
        <p>Your allocation is locked and stays hidden until both sides submit.</p>
      </section>
    `;
    return;
  }
  const pool = availableCombatFactors(state, actor.id);
  const opponents = opponentsOf(state, actor.id);
  const opponent = opponents[0] ?? opponentOf(state, actor.id);
  const allocation = draft ?? defaultCombatDraft(view, actor.id);
  const attackByArea = Object.fromEntries((allocation.attacks ?? []).map((attack) => [
    `${attack.targetId ?? opponent?.id ?? 'none'}:${attack.area}`,
    attack,
  ]));
  const validation = validateAllocation(state, actor.id, allocation);
  const spent = (allocation.attacks ?? []).reduce((sum, attack) => sum + (attack.cf ?? 0), 0)
    + Object.values(allocation.defense ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const remaining = Math.max(0, pool.available - spent);
  const front = swordCombatFront(actor).map((hex) => `(${hex.q},${hex.r},${hex.s})`).join(' · ');
  const canAttack = opponents.some((entry) => canAttackTarget(actor, entry)) || canAttackTarget(actor, opponent);
  const attackTargets = opponents.length ? opponents : (opponent ? [opponent] : []);

  const attackRows = (attackTargets.length ? attackTargets : [null]).map((target) => `
    <div class="combat-target-block">
      ${target ? `<h4>vs ${escapeHtml(target.name)}</h4>` : ''}
      ${BODY_AREAS.map((area) => {
        const attack = attackByArea[`${target?.id ?? opponent?.id ?? 'none'}:${area.id}`]
          ?? (allocation.attacks ?? []).find((entry) => entry.area === area.id && !entry.targetId);
        return `
          <div class="combat-row" data-combat-area="${area.id}" data-combat-kind="attack" data-target="${target?.id ?? ''}">
            <span>${area.id} ${escapeHtml(area.name)}</span>
            ${stepper('attack', area.id, attack?.cf ?? 0, target?.id)}
            <label>Order
              <input type="number" min="1" max="5" data-combat-order="${area.id}" data-target="${target?.id ?? ''}" value="${attack?.order ?? ''}" ${attack ? '' : 'disabled'} />
            </label>
            ${(pool.twentyFiveDrmByTarget?.[target?.id] ?? 0) > 0
              ? `<button type="button" data-combat-drm="${attack?.order ?? ''}" data-testid="combat-drm-${area.id}" ${attack ? '' : 'disabled'}>${allocation.twentyFiveDrmOrder === attack?.order ? '20.5 DRM' : 'Use 20.5 DRM'}</button>`
              : ''}
          </div>
        `;
      }).join('')}
    </div>
  `).join('');

  const defenseRows = BODY_AREAS.map((area) => `
    <div class="combat-row" data-combat-area="${area.id}" data-combat-kind="defense">
      <span>${area.id} ${escapeHtml(area.name)}</span>
      ${stepper('defense', area.id, allocation.defense?.[area.id] ?? 0)}
    </div>
  `).join('');

  root.innerHTML = `
    <section class="combat-panel" data-testid="combat-panel" aria-label="Combat allocation">
      <header class="combat-panel__header">
        <div>
          <p class="eyebrow">Combat allocation · 8.3</p>
          <h2>${escapeHtml(actor.name)} vs ${escapeHtml(attackTargets.map((entry) => entry.name).join(', ') || opponent?.name || 'opponent')}</h2>
        </div>
        <p class="allowance-chip" data-testid="combat-pool">${remaining} of ${pool.available} CF left</p>
      </header>
      <ul class="combat-meta">
        <li>Combat front: ${escapeHtml(front || '—')}</li>
        <li>Current CF ${actor.cf?.current ?? 0} − stun ${actor.stun ?? 0}${pool.stumbleLoss ? ` − stumble ${pool.stumbleLoss}` : ''} = ${pool.base}</li>
        <li>Positional advantage ${
          attackTargets.length > 1
            ? attackTargets.map((target) => `vs ${escapeHtml(target.name)} ${formatBonus(pool.positionalByTarget?.[target.id] ?? 0)}`).join(' · ')
            : `${formatBonus(pool.positional)}${pool.positionalDetail?.eligible === false ? ' (rotated, 8.12)' : ''}`
        }</li>
        ${attackTargets.some((target) => (pool.twentyFiveDrmByTarget?.[target.id] ?? 0) > 0)
          ? `<li>PA is 8.2 CF unless two or more opponents attack; then 20.5 makes it a DRM on the attack you mark. Half CF still applies (8.31). ${
            attackTargets
              .filter((target) => (pool.twentyFiveDrmByTarget?.[target.id] ?? 0) > 0)
              .map((target) => `vs ${escapeHtml(target.name)} +${pool.twentyFiveDrmByTarget[target.id]}`)
              .join(' · ')
          }</li>`
          : ''}
        <li>${canAttack ? `May attack ${attackTargets.length > 1 ? 'each engaged opponent' : 'the engaged opponent'} (8.1 / 20.1).` : 'Cannot attack this phase.'}</li>
        ${pool.zeroCfAttackOnly ? '<li>9.33: positional CFs are attack-only and cannot defend.</li>' : ''}
        ${pool.zeroCfAttackOnly && pool.positional > 0 ? `<li>Helper: your +${pool.positional} positional bonus must go to Attack.</li>` : ''}
        ${actor.weapon?.recoveredThisPhase ? '<li>Recovered weapon attacks are halved this phase (12.63).</li>' : ''}
        ${actor.posture === 'kneeling' ? '<li>Kneeling attacks are halved (13.3).</li>' : ''}
        ${actor.posture === 'prone' ? '<li>Prone: you cannot attack; defense is halved (15.3, 15.4).</li>' : ''}
        ${actor.ensnared ? '<li>Ensnared: you cannot attack this phase (17.35).</li>' : ''}
        ${actor.netLoss ? `<li>Net Loss +${actor.netLoss} on attacks against you this phase (17.351).</li>` : ''}
        ${pool.netSpent ? `<li>Net attack spent ${pool.netSpent} CF (17.2).</li>` : ''}
        ${pool.netFree ? `<li>Net Free spent ${pool.netFree} CF (17.351).</li>` : ''}
        ${actor.weapon?.kind === 'trident' && actor.net?.held ? '<li>Trident attacks are halved while holding the net; defense CFs are not halved (18.3, errata 18.3).</li>' : ''}
        ${actor.weapon?.kind === 'trident' && (actor.weapon?.broken || actor.weapon?.damaged) ? '<li>Broken trident: attack range is 1 hex (18.6).</li>' : ''}
        ${actor.weapon?.useless ? '<li>The broken trident fragment is useless (18.6).</li>' : ''}
        ${(!actor.weapon?.held || actor.weapon?.dropped) ? '<li>Unarmed: you cannot attack until you recover a weapon (12.2).</li>' : ''}
        ${(!actor.shield?.present || actor.shield?.dropped) ? '<li>No shield: S results are treated as P (8.6).</li>' : ''}
      </ul>
      <div class="combat-columns">
        <div>
          <h3>Attack</h3>
          ${attackRows}
        </div>
        <div>
          <h3>Defense</h3>
          ${defenseRows}
        </div>
      </div>
      ${validation.ok ? '' : `<p class="order-hint">${escapeHtml(validation.errors[0])}</p>`}
      <div class="phase-actions">
        <button type="button" id="combat-clear" data-testid="combat-clear">Clear allocation</button>
        <button type="button" class="primary-btn" id="combat-lock" data-testid="combat-lock">Lock allocation</button>
      </div>
    </section>
  `;
};

export const applyCombatDraftAdjust = (draft, kind, area, delta, targetId = null) => {
  const next = {
    attacks: (draft.attacks ?? []).map((attack) => ({...attack})),
    defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0, ...(draft.defense ?? {})},
    twentyFiveDrmOrder: draft.twentyFiveDrmOrder ?? null,
  };
  const areaId = Number(area);
  if (kind === 'defense') {
    next.defense[areaId] = Math.max(0, (next.defense[areaId] ?? 0) + delta);
    return next;
  }

  const existing = next.attacks.find((attack) =>
    attack.area === areaId && (targetId ? attack.targetId === targetId : !attack.targetId),
  );
  if (!existing && delta > 0) {
    next.attacks.push({
      area: areaId,
      cf: 1,
      order: next.attacks.length + 1,
      targetId: targetId || null,
    });
    return next;
  }
  if (!existing) {
    return next;
  }
  existing.cf = Math.max(0, existing.cf + delta);
  if (targetId) {
    existing.targetId = targetId;
  }
  next.attacks = next.attacks.filter((attack) => attack.cf > 0)
    .map((attack, index) => ({...attack, order: attack.order || index + 1}));
  return next;
};

export const applyCombatDraftOrder = (draft, area, order, targetId = null) => {
  const next = {
    attacks: (draft.attacks ?? []).map((attack) => ({...attack})),
    defense: {...draft.defense},
    twentyFiveDrmOrder: draft.twentyFiveDrmOrder ?? null,
  };
  const attack = next.attacks.find((entry) =>
    entry.area === Number(area) && (targetId ? entry.targetId === targetId : !entry.targetId),
  );
  if (attack) {
    const previousOrder = attack.order;
    attack.order = Number(order) || attack.order;
    if (next.twentyFiveDrmOrder === previousOrder) {
      next.twentyFiveDrmOrder = attack.order;
    }
  }
  next.attacks.sort((a, b) => a.order - b.order);
  return next;
};

export const applyCombatDraftDrm = (draft, order) => ({
  attacks: (draft.attacks ?? []).map((attack) => ({...attack})),
  defense: {...draft.defense},
  twentyFiveDrmOrder: Number(order) || null,
});
