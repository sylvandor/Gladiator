import {getRedactedStateForPlayer} from './plotting.js';

export const COMBAT_LOG_FILTERS = [
  {id: 'all', label: 'All'},
  {id: 'orders', label: 'Orders'},
  {id: 'movement', label: 'Movement'},
  {id: 'dice', label: 'Dice'},
  {id: 'crt', label: 'CRT'},
  {id: 'wounds', label: 'Wounds'},
  {id: 'net', label: 'Net / Trident'},
  {id: 'missus', label: 'Missus'},
  {id: 'end', label: 'End'},
];

const AREA_NAMES = {1: 'Head', 2: 'Chest', 3: 'Groin', 4: 'Arms', 5: 'Legs'};

const NET_ACTION_LABELS = {
  TN: 'Toss net',
  SN: 'Swing net',
  LN: 'Lay net',
  RN: 'Repel net',
};

const plainNetActionLabel = (kind) => NET_ACTION_LABELS[kind] ?? kind ?? 'net';

const nameOf = (state, id) =>
  state?.gladiators?.find((gladiator) => gladiator.id === id)?.name ?? id ?? 'Gladiator';

const formatDrm = (value) => {
  if (!value) {
    return '';
  }
  return value > 0 ? `+${value}` : `${value}`;
};

const negativeCfNote = (entry) => (
  entry.negativeCfBonus ? `, negative CF +${entry.negativeCfBonus} (9.34)` : ''
);

const diceFrom = (entry) => {
  if (Array.isArray(entry.rolls) && entry.rolls.length) {
    return entry.rolls;
  }
  if (Array.isArray(entry.stun?.rolls) && entry.stun.rolls.length) {
    return entry.stun.rolls;
  }
  if (entry.dieRoll != null) {
    return [entry.dieRoll];
  }
  if (entry.die != null) {
    return [entry.die];
  }
  if (entry.roll != null) {
    return [entry.roll];
  }
  if (entry.distanceRoll != null) {
    return [entry.distanceRoll];
  }
  const impactDice = Object.values(entry.impactFactors ?? {})
    .map((factor) => factor?.dieRoll)
    .filter((value) => value != null);
  return impactDice.length ? impactDice : null;
};

const line = (category, text, entry, extra = {}) => ({
  category,
  text,
  dice: diceFrom(entry),
  type: entry.type,
  ...extra,
});

export const formatCombatLogEntry = (entry, state = {}) => {
  if (!entry || typeof entry !== 'object' || !entry.type) {
    return null;
  }

  if (entry.hidden && (entry.type === 'turnPhasePlotted' || entry.type === 'aiTurnPlotted' || entry.type === 'combatAllocated' || entry.type === 'aiCombatAllocated' || entry.type === 'proneReplotLocked')) {
    const who = nameOf(state, entry.gladiatorId);
    return line('orders', `${who} wrote a secret order.`, entry);
  }

  const name = nameOf(state, entry.gladiatorId);
  switch (entry.type) {
    case 'matchCreated':
      return line('orders', `Match created for ${entry.playerCount} gladiators (seed ${entry.seed}).`, entry);
    case 'hotseatTurnPlotStarted':
      return line('orders', `Turn ${entry.turn}: secret plotting begins.`, entry);
    case 'handoffAcknowledged':
      return line('orders', `${name} is plotting Turn ${entry.turn}.`, entry);
    case 'turnPhasePlotted':
      return line(
        'orders',
        entry.hidden
          ? `${name} wrote a secret phase order.`
          : `${name} plotted phase ${entry.phase}: ${entry.notation || 'Wait'}.`,
        entry,
      );
    case 'turnPlotLocked':
      return line('orders', `${name} locked in a turn plot.`, entry);
    case 'proneReplotStarted':
      return line('orders', `Phase ${entry.phase}: a prone gladiator must rewrite KN or RO (15.7).`, entry);
    case 'proneReplotLocked':
      return line(
        'orders',
        entry.hidden
          ? `${name} locked a secret prone rewrite.`
          : `${name} rewrote phase ${entry.phase} as ${entry.notation || 'Wait'} (15.7).`,
        entry,
      );
    case 'proneReplotCompleted':
      return line('orders', `Phase ${entry.phase}: prone rewrite locked. Orders can be resolved.`, entry);
    case 'turnPlotsRevealed':
      return line('orders', `Turn ${entry.turn}: all plots locked. Orders will be revealed phase by phase.`, entry);
    case 'phaseOrdersRevealed': {
      const parts = Object.entries(entry.orders ?? {}).map(([id, notation]) =>
        `${nameOf(state, id)}: ${notation || 'Wait'}`,
      );
      return line('orders', `Phase ${entry.phase} revealed — ${parts.join(' · ')}`, entry);
    }
    case 'phaseOrderPlotted':
      return line('orders', `${name} plotted ${entry.notation || 'no movement'}.`, entry);
    case 'aiTurnPlotted': {
      const phases = Object.entries(entry.phases ?? {})
        .filter(([, notation]) => notation)
        .map(([phase, notation]) => `P${phase} ${notation}`)
        .join(', ');
      return line(
        'orders',
        entry.hidden || !phases
          ? `${name} (${entry.style ?? 'balanced'} AI) locked a secret turn plot.`
          : `${name} (${entry.style ?? 'balanced'} AI) plotted Turn orders: ${phases}.`,
        entry,
      );
    }
    case 'playModeChanged':
      return line('orders', `Play mode: ${entry.playMode}.`, entry);
    case 'movementExecuted':
      return line('movement', `${name} executed ${entry.notation || 'no movement'}.`, entry);
    case 'illegalOrderTreatedAsNoMovement':
      return line('movement', `${name} wrote an illegal order (${entry.notation}); treated as no movement (6.6).`, entry);
    case 'collisionsDetected': {
      const parts = (entry.collisions ?? []).map((collision) => {
        const names = (collision.gladiatorIds ?? []).map((id) => nameOf(state, id));
        return `${collision.kind} (${names.join(' vs ')})`;
      });
      return line('movement', `Collision detected: ${parts.join('; ')} (7.2–7.4).`, entry);
    }
    case 'collisionResolved': {
      const attacker = nameOf(state, entry.attackerId);
      const defender = nameOf(state, entry.defenderId);
      const attackerIf = entry.impactFactors?.[entry.attackerId];
      const defenderIf = entry.impactFactors?.[entry.defenderId];
      const push = entry.pushbackHex
        ? `(${entry.pushbackHex.q}, ${entry.pushbackHex.r}, ${entry.pushbackHex.s})`
        : 'none';
      const stumble = entry.stumble?.stumbled || entry.objectStumble?.stumbled
        ? 'stumble next phase'
        : 'no stumble';
      return line(
        'movement',
        `Collision: ${attacker} IF ${attackerIf?.impactFactor} (d${attackerIf?.dieRoll}${formatDrm(attackerIf?.drmTotal)}) vs ${defender} IF ${defenderIf?.impactFactor} (d${defenderIf?.dieRoll}${formatDrm(defenderIf?.drmTotal)}). ${entry.choice === 'vacate' ? `${attacker} vacated` : `${defender} pushed to ${push}`}. Stun ${entry.stun?.stun ?? 0} on ${entry.stun?.rolls?.join('+')}+${entry.stun?.collisionDrm}=${entry.stun?.total}. ${stumble} (errata 7.53).`,
        entry,
      );
    }
    case 'collisionStumbleCheck':
      return line('dice', `${name} stumble check: d${entry.roll} − stun ${entry.stun} = ${entry.total}${entry.stumbled ? ', stumble next phase' : ', holds footing'} (14.1, errata 7.53).`, entry);
    case 'backwardObjectStumbleCheck':
      return line('dice', `${name} backward-object stumble check: ${entry.total}${entry.stumbled ? ', stumble next phase' : ', clear'} (14.2).`, entry);
    case 'stumbleFallCheck':
      return line('dice', `${name} stumble fall check ${entry.total}: ${entry.fell ? 'falls prone' : 'keeps footing'} (14.3).`, entry);
    case 'secondaryCollision':
      return line('movement', 'Pushback caused a secondary collision (7.2).', entry);
    case 'mapRecentered':
      return line('movement', 'Map edge reached: all gladiators shifted equally toward the center (6.7).', entry);
    case 'phaseAdvanced':
      return line('orders', `Turn ${entry.turn} · Phase ${entry.phase} begins.`, entry);
    case 'turnAdvanced':
      return line('orders', `Turn ${entry.turn} begins.`, entry);
    case 'combatStarted':
      return line('crt', `Combat begins for ${entry.engagements?.length ?? 0} engagement(s) (8.1).`, entry);
    case 'combatRotated':
      return line('crt', `${name} rotated to face the attacker and receives no positional bonus (8.12).`, entry);
    case 'combatHandoffAcknowledged':
      return line('orders', `${name} is allocating combat factors.`, entry);
    case 'combatAllocated':
      return line('orders', entry.hidden ? `${name} wrote a secret combat allocation.` : `${name} drafted a combat allocation.`, entry);
    case 'combatAllocationLocked':
      return line('orders', `${name} locked a combat allocation (8.3).`, entry);
    case 'combatAllocationsRevealed':
      return line('crt', 'Combat allocations revealed (8.41).', entry);
    case 'aiCombatAllocated': {
      if (entry.hidden) {
        return line('orders', `${name} (${entry.style ?? 'balanced'} AI) locked a secret combat allocation.`, entry);
      }
      const attacks = (entry.allocation?.attacks ?? [])
        .map((attack) => `${attack.cf} CF on area ${attack.area}`)
        .join(', ');
      return line('orders', `${name} (${entry.style ?? 'balanced'} AI) locked combat factors${attacks ? `: ${attacks}` : ' for defense'}.`, entry);
    }
    case 'combatAttackResolved': {
      const attacker = nameOf(state, entry.attackerId);
      const defender = nameOf(state, entry.defenderId);
      const area = AREA_NAMES[entry.area] ?? entry.area;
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
      const diceText = entry.rolls?.length ? `${entry.rolls.join('+')}=${entry.dice}` : `${entry.dice}`;
      return line(
        'crt',
        `${attacker} attacks ${defender} ${area} with ${entry.attackCf} CF vs ${entry.defenseCf} defense: dice ${diceText}, column ${entry.column}${positional}${negativeCfNote(entry)}, modified ${entry.modifiedRoll} → ${result}.${extra}`,
        entry,
      );
    }
    case 'woundCheckResolved': {
      const area = AREA_NAMES[entry.area] ?? entry.area;
      return line('wounds', `Wound check on ${area}: dice ${entry.rolls?.join('+')}=${entry.dice}, armor DRM ${entry.armor?.drm ?? 0}, total ${entry.total} → ${entry.wounds} wound(s).`, entry);
    }
    case 'criticalHitResolved': {
      const area = AREA_NAMES[entry.area] ?? entry.area;
      return line('wounds', `Critical hit ${entry.total} on ${area}: ${entry.code}${entry.effect?.note ? ` (${entry.effect.note})` : ''}.`, entry);
    }
    case 'shieldDamageResolved':
      return line(
        'wounds',
        entry.damaged
          ? `Shield damage ${entry.total} vs ${entry.threshold}: ${entry.boxesChecked} box(es) checked.`
          : `Shield holds: ${entry.total} is below ${entry.threshold}.`,
        entry,
      );
    case 'shieldDropChecked':
      return line('dice', `Shield drop check ${entry.total}: ${entry.dropped ? 'shield dropped' : 'shield held'} (12.1).`, entry);
    case 'weaponDropChecked':
      return line('dice', `Weapon drop check ${entry.total}: ${entry.dropped ? 'weapon dropped' : 'weapon held'} (12.2).`, entry);
    case 'itemDropped':
      return line('movement', `${nameOf(state, entry.ownerId)} drops ${entry.kind} (12.4).`, entry);
    case 'combatFactorLost':
      return line('wounds', `${name} loses ${entry.amount} CF (${entry.reason}); CF now ${entry.cf}.`, entry);
    case 'gladiatorKilled':
      return line('end', `${name} is killed (${entry.reason}).`, entry);
    case 'gladiatorUnconscious':
      return line('end', `${name} falls unconscious (9.36).`, entry);
    case 'stunRecovered':
      return line('wounds', `${name} recovers ${entry.removed} stun (11.5); ${entry.stun} remain.`, entry);
    case 'severedArteryWound':
      return line('wounds', `${name} bleeds 1 wound in area ${entry.area} (SA).`, entry);
    case 'itemRecoveryAttempted':
      return line('dice', `${name} recovery d${entry.die}${entry.drmTotal >= 0 ? '+' : ''}${entry.drmTotal}=${entry.total}: ${entry.recovered ? `recovered ${entry.kind}` : 'failed'} (12.61).`, entry);
    case 'itemKickResolved':
      return line(
        'dice',
        entry.succeeded
          ? `${name} kicked ${entry.kind} ${entry.total} hex(es) (12.71).`
          : `${name} missed the kick; the item stays (12.72).`,
        entry,
      );
    case 'itemThrown':
      return line('dice', `${name} threw ${entry.kind} ${entry.distanceRoll} hex(es) (12.5).`, entry);
    case 'thrownWeaponHit': {
      const rotation = entry.attackerRotated ? ', no positional bonus (8.12)' : '';
      return line('crt', `Thrown weapon hit: CRT ${entry.result}${negativeCfNote(entry)}${rotation} (12.52).`, entry);
    }
    case 'thrownShieldHit':
      return line('wounds', `Thrown shield struck the head for ${entry.stun} stun (12.51).`, entry);
    case 'enduranceChecked':
      return line('dice', `${name} endurance ${entry.total}: ${entry.lost ? 'lost 1 CF' : 'held'} (16.3).`, entry);
    case 'voluntarySurrender':
      return line('end', `${nameOf(state, entry.loserId)} surrendered.`, entry);
    case 'proneSurrender':
      return line('end', `${nameOf(state, entry.loserId)} is prone, cannot move, and must surrender to ${nameOf(state, entry.winnerId)} (15.6).`, entry);
    case 'proneCollisionSurrender':
      return line('end', `${nameOf(state, entry.loserId)} is prone and must surrender to ${nameOf(state, entry.winnerId)} (7.4).`, entry);
    case 'aiCombatAction':
      return line(
        entry.action === 'surrender' ? 'end' : 'crt',
        entry.action === 'surrender'
          ? `${name} surrendered (hopeless position).`
          : `${name} threw a ${entry.kind ?? 'item'} (12.5).`,
        entry,
      );
    case 'momentOfTruth':
      return line('missus', `Moment of Truth: ${nameOf(state, entry.loserId)} appeals to the crowd before ${nameOf(state, entry.winnerId)} (${entry.rule ?? '19.1'}).`, entry);
    case 'missusResolved':
      return line(
        'missus',
        `${nameOf(state, entry.loserId)} Missus chart: attack ${entry.attackCf} − defense ${entry.defenseCf} = ${entry.netCf}${entry.dieRoll != null ? `, die ${entry.dieRoll}` : ', automatic Down'} → ${entry.verdict} (19.2).`,
        entry,
      );
    case 'missusDispatched':
      return line('missus', `${nameOf(state, entry.loserId)} was dispatched without a crowd appeal (19.24).`, entry);
    case 'matchEnded':
      return line('end', entry.draw ? 'Match over: no remaining side holds the arena.' : `Match over: ${entry.winnerName} wins.`, entry);
    case 'stumbleCritical':
      return line('wounds', `${name} stumbles from a critical hit (STU).`, entry);
    case 'combatAttackCancelled':
      return line('crt', `${name} attack on area ${entry.area} cancelled (8.461).`, entry);
    case 'combatMissOffBalance':
      return line('crt', `${name} missed badly and is off balance (8.6 M).`, entry);
    case 'combatResolved':
      return line('crt', 'Combat resolved.', entry);
    case 'combatSkipped':
      return line('crt', 'No combat this phase (8.1 / 8.11).', entry);
    case 'netAttackResolved': {
      const attacker = nameOf(state, entry.attackerId);
      const target = nameOf(state, entry.targetId);
      const rotation = entry.attackerRotated ? ', no positional bonus (8.12)' : '';
      return line('net', `${attacker} ${plainNetActionLabel(entry.kind)} vs ${target}: dice ${entry.rolls?.join('+')}=${entry.dice}, DRM ${entry.drmTotal}${negativeCfNote(entry)}${rotation}, modified ${entry.modifiedRoll} → ${entry.result} (CRT 0).`, entry);
    }
    case 'netAttackMissed':
      return line('net', `${name} missed the ${plainNetActionLabel(entry.kind)} attack.`, entry);
    case 'netAttackCancelled':
      return line('net', `${name} net attack cancelled (${entry.reason ?? 'illegal'}).`, entry);
    case 'gladiatorEnsnared':
      return line('net', `${name} is ensnared (17.35).`, entry);
    case 'netEscapeResolved':
      return line('net', `${name} escape 3d6 ${entry.dice} − NF ${entry.netFree} = ${entry.total}: ${entry.escaped ? 'escaped' : 'still ensnared'} (17.351).`, entry);
    case 'netDragResolved':
      return line('net', `${name} drag ${entry.total}: ${entry.dragged ? 'opponent prone' : 'failed'} (17.352).`, entry);
    case 'tridentBreakChecked':
      return line('net', `Trident break check ${entry.total}: ${entry.broken ? 'broken' : 'held'} (18.5).`, entry);
    case 'tridentFragmentResolved':
      return line('net', `Broken trident die ${entry.die}: ${entry.useless ? 'useless' : 'usable at 1 hex'} (18.6).`, entry);
    case 'netAbandoned':
      return line('net', `${name} abandoned the net (17.36 / 18.7).`, entry);
    case 'grabbedNetDropped':
      return line('net', `${name} dropped the grabbed net (17.6).`, entry);
    case 'netStumble':
      return line('net', `${name} stumbles from the net attack and must Stumble next movement phase (14.3).`, entry);
    case 'netStumbleCheck':
      return line('net', `${name} stumble check ${entry.total}: ${entry.stumbled ? 'stumble next phase' : 'kept footing'} (14.1).`, entry);
    case 'netGrabbed':
      return line('net', `${name} grabbed the net (17.6).`, entry);
    case 'combatCfLoss':
      return line('wounds', `${name} loses ${entry.amount} CF (${entry.reason}) (8.46).`, entry);
    default:
      return null;
  }
};

const viewerLogState = (state, viewer, viewerId = null) => {
  if (!viewer || !state) {
    return state;
  }
  const seatedId = viewerId
    ?? state.plotting?.currentGladiatorId
    ?? state.combat?.currentGladiatorId
    ?? state.gladiators?.[0]?.id;
  if (!seatedId || state.playMode === 'sandbox') {
    return state;
  }
  try {
    return getRedactedStateForPlayer(state, seatedId);
  } catch (error) {
    console.error({
      code: 'COMBAT_LOG_REDACTION_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return {...state, plots: {}, combat: state.combat ? {...state.combat, allocations: {}} : state.combat};
  }
};

export const combatLogEntries = (state, {filter = 'all', viewer = false, viewerId = null} = {}) => {
  const view = viewerLogState(state, viewer, viewerId);
  const entries = (view?.log ?? [])
    .map((entry) => formatCombatLogEntry(entry, view))
    .filter(Boolean);
  if (!filter || filter === 'all') {
    return entries;
  }
  if (filter === 'dice') {
    return entries.filter((entry) => Array.isArray(entry.dice) && entry.dice.length > 0);
  }
  return entries.filter((entry) => entry.category === filter);
};
