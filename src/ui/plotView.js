import {
  getRedactedStateForPlayer,
  remainingTurnPlotAllowance,
  turnPlotAllowanceLabel,
  validateTurnPlot,
} from '../engine/index.js';
import {combatResolutionActorId} from './format.js';
import {formatOrderPlain, plainNetActionLabel, plainOrderHint} from './actionCatalog.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const playerNumber = (state, gladiatorId) =>
  (state.gladiators ?? []).findIndex((gladiator) => gladiator.id === gladiatorId) + 1;

export const isSecretPlay = (state) =>
  state.playMode === 'hotseat' || state.playMode === 'solo' || state.playMode === 'online';

export const isOnlinePlay = (state) => state.playMode === 'online';

let onlineViewerId = null;

export const setOnlineViewerId = (gladiatorId) => {
  onlineViewerId = gladiatorId ?? null;
};

export const getOnlineViewerId = () => onlineViewerId;

const combatAllocationActive = (state) =>
  state.plotting?.stage === 'combatHandoff' || state.plotting?.stage === 'combatAllocating';

const currentActorId = (state) => (
  state.netEscape?.currentGladiatorId
  ?? (combatAllocationActive(state)
    ? (state.combat?.currentGladiatorId ?? state.plotting?.currentGladiatorId)
    : (state.plotting?.currentGladiatorId ?? state.combat?.currentGladiatorId))
);

const livingHumans = (state) =>
  (state.gladiators ?? []).filter((gladiator) =>
    gladiator.controller !== 'ai' && gladiator.alive !== false,
  );

export const soloViewerId = (state) => {
  const humans = livingHumans(state);
  const currentId = state.combat?.currentGladiatorId ?? state.plotting?.currentGladiatorId ?? null;
  const current = (state.gladiators ?? []).find((gladiator) => gladiator.id === currentId);
  const secretWindow = state.plotting?.stage === 'handoff'
    || state.plotting?.stage === 'plotting'
    || state.plotting?.stage === 'combatHandoff'
    || state.combat?.stage === 'handoff'
    || state.combat?.stage === 'allocating';
  if (secretWindow && current && current.controller !== 'ai') {
    return current.id;
  }
  return humans[0]?.id ?? state.gladiators?.[0]?.id ?? null;
};

export const soloActorId = (state) => soloViewerId(state);

export const matchActionActorId = (state, selectedId) => {
  if (state?.playMode === 'solo') {
    return soloActorId(state);
  }
  return combatResolutionActorId(state, selectedId);
};

const hideFutureOpponentOrders = (state, viewerId) => {
  const next = JSON.parse(JSON.stringify(state));
  const revealedThrough = next.plotting?.revealed ? (next.phase ?? 0) : 0;
  Object.keys(next.plots ?? {}).forEach((id) => {
    if (id === viewerId) {
      return;
    }
    next.plots[id] = next.plots[id] ?? {};
    for (let phase = 1; phase <= 8; phase += 1) {
      if (phase > revealedThrough) {
        next.plots[id][phase] = {hidden: true};
      }
    }
  });
  const combatRevealed = Boolean(next.combat?.revealed);
  next.log = (next.log ?? []).map((entry) => {
    if (entry.gladiatorId && entry.gladiatorId !== viewerId) {
      if (entry.type === 'turnPhasePlotted' && (entry.phase ?? 0) > revealedThrough) {
        return {...entry, notation: null, hidden: true};
      }
      if (entry.type === 'aiTurnPlotted') {
        return {...entry, phases: null, hidden: true};
      }
      if (!combatRevealed && (entry.type === 'aiCombatAllocated' || entry.type === 'combatAllocated')) {
        return {...entry, allocation: null, hidden: true};
      }
    }
    return entry;
  });
  return next;
};

export const viewerState = (state) => {
  const combatHidden = Boolean(state.combat) && !state.combat.revealed;
  const viewerId = state.playMode === 'online'
    ? (onlineViewerId ?? state.gladiators[0]?.id)
    : (state.playMode === 'solo'
      ? soloViewerId(state)
      : (currentActorId(state) ?? state.gladiators[0]?.id));
  if (!isSecretPlay(state)) {
    return state;
  }
  const redacted = viewerId ? getRedactedStateForPlayer(state, viewerId) : state;
  if (state.playMode === 'solo') {
    return hideFutureOpponentOrders(redacted, viewerId);
  }
  const netEscapeHidden = Boolean(state.netEscape) && (
    !state.netEscape.revealed
    || (state.netEscape.stage === 'drag' && !state.netEscape.dragRevealed)
  );
  if (state.playMode !== 'online' && state.plotting?.revealed && !combatHidden && !netEscapeHidden) {
    return state;
  }
  return redacted;
};

export const currentPlotter = (state) => {
  if (state.playMode === 'online') {
    return state.gladiators.find((gladiator) => gladiator.id === onlineViewerId) ?? null;
  }
  return state.gladiators.find((gladiator) => gladiator.id === currentActorId(state)) ?? null;
};

export const renderPrivacyCurtain = (root, state) => {
  const plotHandoff = isSecretPlay(state) && state.playMode !== 'online' && state.plotting?.stage === 'handoff';
  const combatHandoff = isSecretPlay(state) && state.playMode !== 'online' && (
    state.plotting?.stage === 'combatHandoff' || state.combat?.stage === 'handoff'
  );
  const netEscapeHandoff = isSecretPlay(state) && state.playMode !== 'online' && (
    state.plotting?.stage === 'netEscapeHandoff' || Boolean(state.netEscape?.handoff)
  );
  const hotseatHandoff = plotHandoff || combatHandoff || netEscapeHandoff;
  root.hidden = !hotseatHandoff;
  if (!hotseatHandoff) {
    root.innerHTML = '';
    return;
  }

  const gladiator = currentPlotter(state);
  const number = playerNumber(state, gladiator?.id);
  const replot = Boolean(state.plotting?.replot);
  if (combatHandoff) {
    root.innerHTML = `
      <div class="privacy-curtain__card" data-testid="privacy-curtain">
        <p class="eyebrow">Pass the device</p>
        <h2>Pass device to Player ${number} (${escapeHtml(gladiator?.name ?? 'Gladiator')})</h2>
        <p>Tap Ready to allocate combat factors for Turn ${state.turn} Phase ${state.phase}. Opponent allocations stay hidden until both sides lock in.</p>
        <button type="button" class="primary-btn" id="combat-handoff-ready" data-testid="combat-handoff-ready">
          Ready to allocate combat
        </button>
      </div>
    `;
    return;
  }
  if (netEscapeHandoff) {
    const drag = state.netEscape?.stage === 'drag';
    root.innerHTML = `
      <div class="privacy-curtain__card" data-testid="privacy-curtain">
        <p class="eyebrow">Pass the device</p>
        <h2>Pass device to Player ${number} (${escapeHtml(gladiator?.name ?? 'Gladiator')})</h2>
        <p>Tap Ready to ${drag ? 'choose drag CFs' : 'allocate Net Free CFs'} for Turn ${state.turn} Phase ${state.phase}. Opponent net-escape choices stay hidden until they lock in.</p>
        <button type="button" class="primary-btn" id="net-escape-handoff-ready" data-testid="net-escape-handoff-ready">
          Ready for net escape
        </button>
      </div>
    `;
    return;
  }
  root.innerHTML = `
    <div class="privacy-curtain__card" data-testid="privacy-curtain">
      <p class="eyebrow">Pass the device</p>
      <h2>Pass device to Player ${number} (${escapeHtml(gladiator?.name ?? 'Gladiator')})</h2>
      <p>${replot
        ? `Tap Ready to rewrite Phase ${state.phase} as kneel or roll after falling prone (15.7).`
        : `Tap Ready to plot Turn ${state.turn}. Previous orders stay hidden until every living gladiator has locked in.`}</p>
      <button type="button" class="primary-btn" id="handoff-ready" data-testid="handoff-ready">
        ${replot ? `Ready to rewrite Phase ${state.phase}` : `Ready to plot Turn ${state.turn}`}
      </button>
    </div>
  `;
};

const recoverItemLabel = (item) => {
  if (item?.kind === 'shield') {
    return `${item.shieldSize === 'small' ? 'Small' : 'Large'} shield`;
  }
  if (item?.kind === 'net') {
    return 'Net';
  }
  if (item?.weaponKind === 'trident') {
    return 'Trident';
  }
  return 'Sword';
};

export const renderPlotStrip = (root, state, selectedPhase, recoverChecked = false, recoverChoice = {}) => {
  const plotting = isSecretPlay(state) && state.plotting?.stage === 'plotting' && state.phaseStep !== 'missus';
  const gladiator = currentPlotter(state);
  const onlineLocked = state.playMode === 'online' && Boolean(state.plotting?.locked?.[gladiator?.id]);
  root.hidden = !plotting || !gladiator || onlineLocked;
  if (root.hidden) {
    root.innerHTML = '';
    return;
  }
  const replot = Boolean(state.plotting?.replot);
  const allowance = remainingTurnPlotAllowance(state, gladiator.id);
  const validation = validateTurnPlot(state, gladiator.id);
  const phaseNumbers = replot ? [state.phase] : [1, 2, 3, 4, 5, 6, 7, 8];
  const phases = phaseNumbers.map((phase) => {
    const notation = state.plots?.[gladiator.id]?.[phase]?.notation ?? '';
    const hidden = Boolean(state.plots?.[gladiator.id]?.[phase]?.hidden);
    const label = hidden ? 'Hidden' : formatOrderPlain(notation);
    return `
      <button type="button" class="plot-cell${phase === selectedPhase ? ' is-selected' : ''}${notation ? ' is-filled' : ''}"
        data-plot-phase="${phase}" data-testid="plot-phase-${phase}">
        <span>Phase ${phase}</span>
        <strong>${escapeHtml(label)}</strong>
      </button>
    `;
  }).join('');

  root.innerHTML = `
    <section class="plot-strip" data-testid="plot-strip" aria-label="${replot ? 'Prone replot' : 'Secret turn plot'}">
      <header class="plot-strip__header">
        <div>
          <p class="eyebrow">${replot ? `Phase ${state.phase} prone rewrite · 15.7` : `Turn ${state.turn} secret plot · 4.2`}</p>
          <h2>${escapeHtml(gladiator.name)}</h2>
        </div>
        <p class="allowance-chip" data-testid="plot-allowance">${escapeHtml(turnPlotAllowanceLabel(state, gladiator.id))}</p>
      </header>
      <p class="plot-strip__hint">${replot
        ? `You fell prone and survived the fall phase. Rewrite Phase ${state.phase} as kneel or roll with a direction, then lock in. The earlier order for this phase is replaced.`
        : 'Write phases 1–8 up to the movement allowance. Blank phases are Wait and do not spend a move (errata 6.1). Recovery is optional: check Attempt recovery before assigning a phase, or choose Recover.'}</p>
      ${replot ? '' : `<label class="recover-toggle">
        <input type="checkbox" id="attempt-recovery-plot" data-testid="attempt-recovery-plot"${recoverChecked ? ' checked' : ''} />
        Attempt recovery this phase (12.61)
      </label>`}
      ${!replot && recoverChoice.show ? `<label class="recover-item-choice">
        Pick up
        <select id="recover-item-plot" data-testid="recover-item-plot">
          ${(recoverChoice.items ?? []).map((item) => `
            <option value="${escapeHtml(item.id)}"${item.id === recoverChoice.selectedId ? ' selected' : ''}>${escapeHtml(recoverItemLabel(item))}</option>
          `).join('')}
        </select>
      </label>` : ''}
      <div class="plot-strip__grid">${phases}</div>
      <p class="plot-strip__status">${allowance.remaining} of ${allowance.allowance} movement phases left. Selected phase ${selectedPhase}.</p>
      ${validation.ok ? '' : `<p class="order-hint">${escapeHtml(plainOrderHint(validation.errors[0]))}</p>`}
      <div class="phase-actions">
        <button type="button" id="assign-phase" data-testid="assign-phase">Assign to Phase ${selectedPhase}</button>
        ${replot ? '' : '<button type="button" id="rest-phase" data-testid="rest-phase">Rest / Wait</button>'}
        <button type="button" id="clear-phase" data-testid="clear-phase">Clear Phase</button>
        <button type="button" id="undo-plot" data-testid="undo-plot">Undo</button>
        ${replot ? '' : '<button type="button" id="clear-plot" data-testid="clear-plot">Clear Plot</button>'}
        <button type="button" class="primary-btn" id="lock-plot" data-testid="lock-plot">${replot ? 'Lock in kneel or roll' : 'Lock In Plot'}</button>
      </div>
    </section>
  `;
};

export const renderResolutionBar = (root, state) => {
  const resolving = isSecretPlay(state)
    && state.status !== 'ended'
    && state.plotting?.stage === 'resolution'
    && state.phaseStep !== 'combat'
    && state.phaseStep !== 'netEscape'
    && state.phaseStep !== 'missus';
  root.hidden = !resolving;
  if (!resolving) {
    root.innerHTML = '';
    return;
  }

  const revealed = state.gladiators
    .filter((gladiator) => gladiator.alive !== false && !gladiator.leftArena)
    .map((gladiator) => {
      const plot = state.plots?.[gladiator.id]?.[state.phase];
      const notation = plot?.hidden ? 'Hidden' : formatOrderPlain(plot?.notation || '');
      return `<li><strong>${escapeHtml(gladiator.name)}</strong> plotted ${escapeHtml(notation)}</li>`;
    }).join('');

  root.innerHTML = `
    <section class="resolution-bar" data-testid="resolution-bar" aria-label="Phase reveal">
      <div>
        <p class="eyebrow">Simultaneous reveal · 6.2</p>
        <h2>Turn ${state.turn} · Phase ${state.phase} / 8</h2>
      </div>
      <ul class="reveal-list">${revealed}</ul>
      <div class="phase-actions">
        <button type="button" class="primary-btn" id="resolve-phase" data-testid="resolve-phase">Resolve Next Phase</button>
        <button type="button" id="auto-play-turn" data-testid="auto-play-turn">Auto-Play Turn</button>
      </div>
      <div class="phase-actions collision-choice" data-testid="collision-choice">
        <span>If a collision attacker wins: </span>
        <button type="button" id="collision-occupy" data-collision-choice="occupy" class="${(state.collisionChoices?.default ?? 'occupy') === 'occupy' ? 'is-selected' : ''}">Occupy &amp; push</button>
        <button type="button" id="collision-vacate" data-collision-choice="vacate" class="${state.collisionChoices?.default === 'vacate' ? 'is-selected' : ''}">Vacate hex</button>
      </div>
    </section>
  `;
};

const formatDrm = (value) => {
  if (!value) {
    return '';
  }
  return value > 0 ? `+${value}` : `${value}`;
};

const logLine = (entry, state) => {
  const name = state.gladiators.find((gladiator) => gladiator.id === entry.gladiatorId)?.name;
  switch (entry.type) {
    case 'hotseatTurnPlotStarted':
      return `Turn ${entry.turn}: secret plotting begins.`;
    case 'handoffAcknowledged':
      return `${name ?? 'Player'} is plotting Turn ${entry.turn}.`;
    case 'turnPhasePlotted':
      return entry.hidden
        ? `${name ?? 'Opponent'} wrote a secret phase order.`
        : `${name ?? 'Gladiator'} plotted phase ${entry.phase}: ${formatOrderPlain(entry.notation || '')}.`;
    case 'turnPlotLocked':
      return `${name ?? 'Gladiator'} locked in a turn plot.`;
    case 'proneReplotStarted':
      return `Phase ${entry.phase}: a prone gladiator must rewrite the phase as kneel or roll (15.7).`;
    case 'proneReplotLocked':
      return entry.hidden
        ? `${name ?? 'Opponent'} locked a secret prone rewrite.`
        : `${name ?? 'Gladiator'} rewrote phase ${entry.phase} as ${formatOrderPlain(entry.notation || '')} (15.7).`;
    case 'proneReplotCompleted':
      return `Phase ${entry.phase}: prone rewrite locked. Orders can be resolved.`;
    case 'turnPlotsRevealed':
      return `Turn ${entry.turn}: all plots locked. Orders will be revealed phase by phase.`;
    case 'phaseOrdersRevealed': {
      const parts = Object.entries(entry.orders ?? {}).map(([id, notation]) => {
        const gladiator = state.gladiators.find((item) => item.id === id);
        return `${gladiator?.name ?? id}: ${formatOrderPlain(notation || '')}`;
      });
      return `Phase ${entry.phase} revealed — ${parts.join(' · ')}`;
    }
    case 'movementExecuted':
      return `${name ?? 'Gladiator'} executed ${entry.notation ? formatOrderPlain(entry.notation) : 'no movement'}.`;
    case 'illegalOrderTreatedAsNoMovement':
      return `${name ?? 'Gladiator'} wrote an illegal order (${formatOrderPlain(entry.notation || '')}); treated as no movement (6.6).`;
    case 'collisionsDetected': {
      const parts = (entry.collisions ?? []).map((collision) => {
        const names = (collision.gladiatorIds ?? []).map((id) =>
          state.gladiators.find((gladiator) => gladiator.id === id)?.name ?? id,
        );
        return `${collision.kind} (${names.join(' vs ')})`;
      });
      return `Collision detected: ${parts.join('; ')} (7.2–7.4).`;
    }
    case 'collisionResolved': {
      const attacker = state.gladiators.find((gladiator) => gladiator.id === entry.attackerId)?.name ?? entry.attackerId;
      const defender = state.gladiators.find((gladiator) => gladiator.id === entry.defenderId)?.name ?? entry.defenderId;
      const attackerIf = entry.impactFactors?.[entry.attackerId];
      const defenderIf = entry.impactFactors?.[entry.defenderId];
      const push = entry.pushbackHex
        ? `(${entry.pushbackHex.q}, ${entry.pushbackHex.r}, ${entry.pushbackHex.s})`
        : 'none';
      const stumble = entry.stumble?.stumbled || entry.objectStumble?.stumbled
        ? 'stumble next phase'
        : 'no stumble';
      return `Collision: ${attacker} IF ${attackerIf?.impactFactor} (d${attackerIf?.dieRoll}${formatDrm(attackerIf?.drmTotal)}) vs ${defender} IF ${defenderIf?.impactFactor} (d${defenderIf?.dieRoll}${formatDrm(defenderIf?.drmTotal)}). ${entry.choice === 'vacate' ? `${attacker} vacated` : `${defender} pushed to ${push}`}. Stun ${entry.stun?.stun ?? 0} on ${entry.stun?.rolls?.join('+')}+${entry.stun?.collisionDrm}=${entry.stun?.total}. ${stumble} (errata 7.53).`;
    }
    case 'collisionStumbleCheck':
      return `${name ?? 'Gladiator'} stumble check: d${entry.roll} − stun ${entry.stun} = ${entry.total}${entry.stumbled ? ', stumble next phase' : ', holds footing'} (14.1, errata 7.53).`;
    case 'backwardObjectStumbleCheck':
      return `${name ?? 'Gladiator'} backward-object stumble check: ${entry.total}${entry.stumbled ? ', stumble next phase' : ', clear'} (14.2).`;
    case 'proneSurrender': {
      const winner = state.gladiators.find((gladiator) => gladiator.id === entry.winnerId)?.name ?? entry.winnerId;
      const loser = state.gladiators.find((gladiator) => gladiator.id === entry.loserId)?.name ?? entry.loserId;
      return `${loser} is prone, cannot move, and must surrender to ${winner} (15.6).`;
    }
    case 'proneCollisionSurrender': {
      const winner = state.gladiators.find((gladiator) => gladiator.id === entry.winnerId)?.name ?? entry.winnerId;
      const loser = state.gladiators.find((gladiator) => gladiator.id === entry.loserId)?.name ?? entry.loserId;
      return `${loser} is prone and must surrender to ${winner} (7.4).`;
    }
    case 'secondaryCollision':
      return 'Pushback caused a secondary collision (7.2).';
    case 'mapRecentered':
      return 'Map edge reached: all gladiators shifted equally toward the center (6.7).';
    case 'phaseAdvanced':
      return `Turn ${entry.turn} · Phase ${entry.phase} begins.`;
    case 'turnAdvanced':
      return `Turn ${entry.turn} begins.`;
    case 'playModeChanged':
      return `Play mode: ${entry.playMode === 'solo' ? 'Solo vs. AI' : entry.playMode === 'hotseat' ? 'Hotseat Match' : entry.playMode === 'online' ? 'Online Match' : 'Sandbox'}.`;
    case 'aiTurnPlotted': {
      const phases = Object.entries(entry.phases ?? {})
        .filter(([, notation]) => notation)
        .map(([phase, notation]) => `Phase ${phase}: ${formatOrderPlain(notation)}`)
        .join(', ');
      return entry.hidden || !phases
        ? `${name ?? 'AI'} (${entry.style ?? 'balanced'} AI) locked a secret turn plot.`
        : `${name ?? 'AI'} (${entry.style ?? 'balanced'} AI) plotted Turn orders: ${phases || 'Wait'}.`;
    }
    case 'aiCombatAllocated': {
      if (entry.hidden) {
        return `${name ?? 'AI'} (${entry.style ?? 'balanced'} AI) locked a secret combat allocation.`;
      }
      const attacks = (entry.allocation?.attacks ?? [])
        .map((attack) => `${attack.cf} CF on area ${attack.area}`)
        .join(', ');
      return `${name ?? 'AI'} (${entry.style ?? 'balanced'} AI) locked combat factors${attacks ? `: ${attacks}` : ' for defense'}.`;
    }
    case 'aiCombatAction':
      return entry.action === 'surrender'
        ? `${name ?? 'AI'} surrendered (hopeless position).`
        : `${name ?? 'AI'} threw a ${entry.kind ?? 'item'} (12.5).`;
    case 'combatStarted':
      return `Combat begins for ${entry.engagements?.length ?? 0} engagement(s) (8.1).`;
    case 'combatRotated':
      return `${name ?? 'Gladiator'} rotated to face the attacker and receives no positional bonus (8.12).`;
    case 'combatHandoffAcknowledged':
      return `${name ?? 'Player'} is allocating combat factors.`;
    case 'combatAllocated':
      return entry.hidden
        ? `${name ?? 'Opponent'} wrote a secret combat allocation.`
        : `${name ?? 'Gladiator'} drafted a combat allocation.`;
    case 'combatAllocationLocked':
      return `${name ?? 'Gladiator'} locked a combat allocation (8.3).`;
    case 'combatAllocationsRevealed':
      return 'Combat allocations revealed (8.41).';
    case 'combatAttackResolved': {
      const attacker = state.gladiators.find((gladiator) => gladiator.id === entry.attackerId)?.name ?? entry.attackerId;
      const defender = state.gladiators.find((gladiator) => gladiator.id === entry.defenderId)?.name ?? entry.defenderId;
      const area = {1: 'Head', 2: 'Chest', 3: 'Groin', 4: 'Arms', 5: 'Legs'}[entry.area] ?? entry.area;
      const result = entry.result === '-' ? 'Miss' : entry.result;
      const damage = entry.damage;
      const bits = [];
      if (damage?.armor) {
        bits.push(`armor ${damage.armor.armor ?? 'none'} ${damage.armor.protected ? `DRM ${damage.armor.drm}` : 'bypassed'}`);
      }
      if (damage?.wounds != null) {
        bits.push(`${damage.wounds} wound(s)`);
      }
      if (damage?.critical) {
        bits.push(`critical ${damage.critical.total} → ${damage.critical.code}`);
      }
      if (damage?.boxesChecked) {
        bits.push(`shield checked ${damage.boxesChecked}`);
      }
      const extra = bits.length ? ` ${bits.join('; ')}.` : '';
      const positional = entry.positionalDrm ? `, positional DRM +${entry.positionalDrm}` : '';
      return `${attacker} attacks ${defender} ${area} with ${entry.attackCf} CF vs ${entry.defenseCf} defense: dice ${entry.rolls?.join('+')}=${entry.dice}, column ${entry.column}${positional}, modified ${entry.modifiedRoll} → ${result}.${extra}`;
    }
    case 'woundCheckResolved':
      return `Wound check on area ${entry.area}: dice ${entry.rolls?.join('+')}=${entry.dice}, armor DRM ${entry.armor?.drm ?? 0}, total ${entry.total} → ${entry.wounds} wound(s).`;
    case 'criticalHitResolved':
      return `Critical hit ${entry.total} on area ${entry.area}: ${entry.code}${entry.effect?.note ? ` (${entry.effect.note})` : ''}.`;
    case 'shieldDamageResolved':
      return entry.damaged
        ? `Shield damage ${entry.total} vs ${entry.threshold}: ${entry.boxesChecked} box(es) checked.`
        : `Shield holds: ${entry.total} is below ${entry.threshold}.`;
    case 'shieldDropChecked':
      return `Shield drop check ${entry.total}: ${entry.dropped ? 'shield dropped' : 'shield held'} (12.1).`;
    case 'weaponDropChecked':
      return `Weapon drop check ${entry.total}: ${entry.dropped ? 'weapon dropped' : 'weapon held'} (12.2).`;
    case 'itemDropped': {
      const owner = state.gladiators.find((gladiator) => gladiator.id === entry.ownerId)?.name ?? 'Gladiator';
      return `${owner} drops ${entry.kind} (12.4).`;
    }
    case 'combatFactorLost':
      return `${name ?? 'Gladiator'} loses ${entry.amount} CF (${entry.reason}); CF now ${entry.cf}.`;
    case 'gladiatorKilled':
      return `${name ?? 'Gladiator'} is killed (${entry.reason}).`;
    case 'gladiatorUnconscious':
      return `${name ?? 'Gladiator'} falls unconscious (9.36).`;
    case 'stunRecovered':
      return `${name ?? 'Gladiator'} recovers ${entry.removed} stun (11.5); ${entry.stun} remain.`;
    case 'severedArteryWound':
      return `${name ?? 'Gladiator'} bleeds 1 wound in area ${entry.area} (SA).`;
    case 'itemRecoveryAttempted':
      return `${name ?? 'Gladiator'} recovery d${entry.die}${entry.drmTotal >= 0 ? '+' : ''}${entry.drmTotal}=${entry.total}: ${entry.recovered ? `recovered ${entry.kind}` : 'failed'} (12.61).`;
    case 'itemKickResolved':
      return entry.succeeded
        ? `${name ?? 'Gladiator'} kicked ${entry.kind} ${entry.total} hex(es) (12.71).`
        : `${name ?? 'Gladiator'} missed the kick; the item stays (12.72).`;
    case 'itemThrown':
      return `${name ?? 'Gladiator'} threw ${entry.kind} ${entry.distanceRoll} hex(es) (12.5).`;
    case 'thrownWeaponHit':
      return `Thrown weapon hit: CRT ${entry.result} (12.52).`;
    case 'thrownShieldHit':
      return `Thrown shield struck the head for ${entry.stun} stun (12.51).`;
    case 'enduranceChecked':
      return `${name ?? 'Gladiator'} endurance ${entry.total}: ${entry.lost ? 'lost 1 CF' : 'held'} (16.3).`;
    case 'voluntarySurrender': {
      const loser = state.gladiators.find((gladiator) => gladiator.id === entry.loserId)?.name ?? entry.loserId;
      return `${loser} surrendered.`;
    }
    case 'momentOfTruth': {
      const loser = state.gladiators.find((gladiator) => gladiator.id === entry.loserId)?.name ?? entry.loserId;
      const winner = state.gladiators.find((gladiator) => gladiator.id === entry.winnerId)?.name ?? entry.winnerId;
      return `Moment of Truth: ${loser} appeals to the crowd before ${winner} (${entry.rule ?? '19.1'}).`;
    }
    case 'missusResolved': {
      const loser = state.gladiators.find((gladiator) => gladiator.id === entry.loserId)?.name ?? entry.loserId;
      return `${loser} Missus chart: attack ${entry.attackCf} − defense ${entry.defenseCf} = ${entry.netCf}${entry.dieRoll != null ? `, die ${entry.dieRoll}` : ', automatic Down'} → ${entry.verdict} (19.2).`;
    }
    case 'missusDispatched': {
      const loser = state.gladiators.find((gladiator) => gladiator.id === entry.loserId)?.name ?? entry.loserId;
      return `${loser} was dispatched without a crowd appeal (19.24).`;
    }
    case 'matchEnded':
      return entry.draw ? 'Match over: no remaining side holds the arena.' : `Match over: ${entry.winnerName} wins.`;
    case 'stumbleCritical':
      return `${name ?? 'Gladiator'} stumbles from a critical hit (STU).`;
    case 'combatAttackCancelled':
      return `${name ?? 'Gladiator'} attack on area ${entry.area} cancelled (8.461).`;
    case 'combatMissOffBalance':
      return `${name ?? 'Gladiator'} missed badly and is off balance (8.6 M).`;
    case 'combatResolved':
      return 'Combat resolved.';
    case 'combatSkipped':
      return 'No combat this phase (8.1 / 8.11).';
    case 'netAttackResolved': {
      const attacker = state.gladiators.find((gladiator) => gladiator.id === entry.attackerId)?.name ?? entry.attackerId;
      const target = state.gladiators.find((gladiator) => gladiator.id === entry.targetId)?.name ?? entry.targetId;
      return `${attacker} ${plainNetActionLabel(entry.kind)} vs ${target}: dice ${entry.rolls?.join('+')}=${entry.dice}, DRM ${entry.drmTotal}, modified ${entry.modifiedRoll} → ${entry.result} (CRT 0).`;
    }
    case 'netAttackMissed':
      return `${name ?? 'Retiarius'} missed the ${plainNetActionLabel(entry.kind)} attack.`;
    case 'netAttackCancelled':
      return `${name ?? 'Retiarius'} net attack cancelled (${entry.reason ?? 'illegal'}).`;
    case 'gladiatorEnsnared':
      return `${name ?? 'Gladiator'} is ensnared (17.35).`;
    case 'netEscapeResolved':
      return `${name ?? 'Gladiator'} escape 3d6 ${entry.dice} − NF ${entry.netFree} = ${entry.total}: ${entry.escaped ? 'escaped' : 'still ensnared'} (17.351).`;
    case 'netDragResolved':
      return `${name ?? 'Retiarius'} drag ${entry.total}: ${entry.dragged ? 'opponent prone' : 'failed'} (17.352).`;
    case 'tridentBreakChecked':
      return `Trident break check ${entry.total}: ${entry.broken ? 'broken' : 'held'} (18.5).`;
    case 'tridentFragmentResolved':
      return `Broken trident die ${entry.die}: ${entry.useless ? 'useless' : 'usable at 1 hex'} (18.6).`;
    case 'netAbandoned':
      return `${name ?? 'Retiarius'} abandoned the net (17.36 / 18.7).`;
    case 'netEscapeHandoffAcknowledged':
      return `${name ?? 'Player'} is choosing a secret net-escape allocation.`;
    case 'grabbedNetDropped':
      return `${name ?? 'Gladiator'} dropped the grabbed net (17.6).`;
    case 'netStumble':
      return `${name ?? 'Gladiator'} stumbles from the net attack and must Stumble next movement phase (14.3).`;
    case 'netStumbleCheck':
      return `${name ?? 'Gladiator'} stumble check ${entry.total}: ${entry.stumbled ? 'stumble next phase' : 'kept footing'} (14.1).`;
    default:
      return null;
  }
};

export const renderActionLog = (root, state) => {
  const view = viewerState(state);
  const lines = (view.log ?? [])
    .map((entry) => logLine(entry, view))
    .filter(Boolean)
    .slice(-24);
  root.innerHTML = `
    <section class="action-log" data-testid="action-log" aria-label="Turn and phase action log">
      <h2>Turn / Phase Action Log</h2>
      ${lines.length === 0
        ? '<p>No actions yet.</p>'
        : `<ol>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ol>`}
    </section>
  `;
};

export const renderModeBar = (root, state) => {
  const hotseat = state.playMode === 'hotseat';
  const solo = state.playMode === 'solo';
  const online = state.playMode === 'online';
  if (online) {
    root.innerHTML = `
      <div class="mode-bar" data-testid="mode-bar">
        <p class="eyebrow">Online invite match</p>
        <span id="reaction-clock" class="reaction-clock" hidden></span>
      </div>
    `;
    return;
  }
  root.innerHTML = `
    <div class="mode-bar" data-testid="mode-bar">
      <div class="count-toggle" role="group" aria-label="Play mode">
        <button type="button" class="count-btn${hotseat ? ' is-selected' : ''}" data-play-mode="hotseat" data-testid="mode-hotseat">Hotseat Match</button>
        <button type="button" class="count-btn${solo ? ' is-selected' : ''}" data-play-mode="solo" data-testid="mode-solo">Solo vs. AI</button>
        <button type="button" class="count-btn${!hotseat && !solo ? ' is-selected' : ''}" data-play-mode="sandbox" data-testid="mode-sandbox">Sandbox</button>
      </div>
      <label class="reaction-toggle">
        <input type="checkbox" id="reaction-time" data-testid="reaction-time" ${state.plotting?.reactionTimeSeconds ? 'checked' : ''} />
        Optional 10s reaction time (6.5)
      </label>
      <span id="reaction-clock" class="reaction-clock" hidden></span>
    </div>
  `;
};
