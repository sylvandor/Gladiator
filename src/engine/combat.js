import {attackSequence} from '../data/index.js';
import {
  allocationTotals,
  availableCombatFactors,
  convertTwentyFiveAllocations,
  emptyAllocation,
  normalizeAllocation,
  opponentOf,
  opponentsOf,
  positionalAdvantageForGladiator,
  validateAllocation,
  writeAllocation,
} from './allocation.js';
import {
  applyCombatRotations,
  canAttackTarget,
  detectEngagements,
  holdsNet,
  isCombatCapable,
  isInCombatFront,
  swordCombatFront,
  attackRangeFor,
} from './frontage.js';
import {applyCrtDamage, evaluateMatchEnd, finishMatch} from './damage.js';
import {holdsWeapon, weaponRecoveredThisPhase} from './possessions.js';
import {assertMomentOfTruthResolved, beginMomentOfTruth, isAdvancedGame, recordLockedAllocation} from './missus.js';
import {livingFighters} from './teams.js';
import {cubeDistance} from './hex.js';
import {createSeededRng, rollDice} from './rng.js';
import {lookupCrt} from './tables.js';
import {maxPhasesThisTurn} from './endurance.js';
import {tridentAttackCf} from './trident.js';

const isSecretPlayMode = (state) =>
  state?.playMode === 'hotseat' || state?.playMode === 'solo' || state?.playMode === 'online';

const isPassTheDevicePlayMode = (state) =>
  state?.playMode === 'hotseat' || state?.playMode === 'solo';

const clone = (state) => JSON.parse(JSON.stringify(state));

const rngFromState = (state) => {
  const rng = createSeededRng(state.seed ?? 0);
  if (state.rngState != null) {
    rng.setState(state.rngState);
  }
  return rng;
};

const findGladiator = (state, id) => state.gladiators.find((gladiator) => gladiator.id === id);

export const attackSubPhases = (attackCount) => {
  if (attackCount <= 0) {
    return [];
  }
  const chart = attackSequence.chart[String(Math.min(5, attackCount))];
  return chart ? [...chart] : [];
};

export const crtColumnAndModifier = (attackCf, defenseCf) => {
  const comparison = attackCf - defenseCf;
  if (comparison < 0) {
    return {column: 0, diceModifier: comparison, comparison, rule: '8.51'};
  }
  if (comparison > 5) {
    return {column: 5, diceModifier: comparison - 5, comparison, rule: '8.52'};
  }
  const column = Math.floor(comparison);
  return {
    column,
    diceModifier: 0,
    comparison,
    rule: comparison === 0 ? 'equal' : '8.5',
  };
};

export const resolveCrtAttack = ({
  attackCf,
  defenseCf,
  rolls,
  defenderCf = 0,
  netLoss = 0,
  positionalDrm = 0,
}) => {
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const {column, diceModifier, comparison, rule} = crtColumnAndModifier(attackCf, defenseCf);
  const negativeCfBonus = defenderCf < 0 ? Math.abs(defenderCf) : 0;
  const netLossBonus = Math.max(0, Number(netLoss) || 0);
  const positionalBonus = Math.max(0, Number(positionalDrm) || 0);
  const modifiedRoll = dice + diceModifier + negativeCfBonus + netLossBonus + positionalBonus;
  const result = lookupCrt(Math.floor(modifiedRoll), column);
  return {
    rolls,
    dice,
    attackCf,
    defenseCf,
    comparison,
    column,
    diceModifier,
    negativeCfBonus,
    netLossBonus,
    positionalDrm: positionalBonus,
    modifiedRoll,
    result,
    rule,
  };
};

const halfInFavorOfDefender = (cf) => {
  const half = cf / 2;
  return half < 1 ? half : Math.floor(half);
};

const attackCfAgainst = (attacker, defender, area, cf) => {
  let next = cf;
  if (attacker.posture === 'kneeling') {
    next = halfInFavorOfDefender(next);
  }
  if (defender.posture === 'kneeling' && area === 5) {
    next = halfInFavorOfDefender(next);
  }
  if (weaponRecoveredThisPhase(attacker)) {
    next = halfInFavorOfDefender(next);
  }
  next = tridentAttackCf(attacker, next);
  return next;
};

const livingCombatants = (state) =>
  (state.combat?.engagements ?? [])
    .flatMap((engagement) => engagement.gladiatorIds)
    .filter((id, index, all) => all.indexOf(id) === index)
    .map((id) => findGladiator(state, id))
    .filter(isCombatCapable);

export const combatSnapshot = (state) => {
  const engagements = state.combat?.engagements ?? detectEngagements(state);
  return {
    engagements,
    gladiators: livingCombatants({...state, combat: {...(state.combat ?? {}), engagements}}).map((gladiator) => ({
      id: gladiator.id,
      front: swordCombatFront(gladiator),
      pool: state.combat ? availableCombatFactors(state, gladiator.id) : null,
      allocation: state.combat?.allocations?.[gladiator.id] ?? emptyAllocation(),
    })),
  };
};

const beginHotseatCombat = (state) => {
  const combatants = livingCombatants(state);
  const passDevice = isPassTheDevicePlayMode(state);
  state.combat.stage = passDevice ? 'handoff' : 'allocating';
  state.combat.currentGladiatorId = passDevice || state.playMode !== 'online'
    ? (combatants[0]?.id ?? null)
    : null;
  state.combat.locked = {};
  combatants.forEach((gladiator) => {
    state.combat.locked[gladiator.id] = false;
    state.combat.allocations[gladiator.id] = emptyAllocation();
  });
  if (passDevice) {
    state.plotting = {
      ...(state.plotting ?? {}),
      stage: 'combatHandoff',
      currentGladiatorId: state.combat.currentGladiatorId,
    };
  } else if (state.playMode === 'online') {
    state.plotting = {
      ...(state.plotting ?? {}),
      stage: 'combatAllocating',
      currentGladiatorId: null,
    };
  }
};

const legalAttackCf = (available) => (available === 1 ? 1 : Math.floor(available / 2));

const unableToWriteMovementOrders = (defender) => {
  if (defender.conscious === false) {
    return true;
  }
  // 15.6 / 15.7: falling prone this phase does not by itself bar orders.
  // Surrender applies only when this phase is one in which he could not write
  // movement orders, such as unconsciousness or an exhausted allowance.
  if (defender.allowedToWriteOrdersThisPhase === false) {
    return true;
  }
  if (defender.allowedToWriteOrdersThisPhase === true) {
    return false;
  }
  return (defender.phasesMovedThisTurn ?? 0) >= maxPhasesThisTurn(defender);
};

const applyHelplessProneSurrender = (state) => {
  const living = (state.gladiators ?? []).filter((gladiator) =>
    gladiator.alive !== false && !gladiator.leftArena && !gladiator.appealSitOut,
  );
  for (const defender of living) {
    // 15.6: unable to move means this phase is one in which he is not allowed
    // to write movement orders. A conscious prone gladiator who could still
    // plot KN or RO is not forced to surrender.
    if (defender.posture !== 'prone' || !unableToWriteMovementOrders(defender)) {
      continue;
    }
    if (defender.ensnared) {
      continue;
    }
    const opponent = living.find((gladiator) =>
      gladiator.id !== defender.id
      && !(state.combatMode === 'team' && defender.teamId && gladiator.teamId === defender.teamId)
      && isCombatCapable(gladiator)
      && gladiator.posture !== 'prone'
      && holdsWeapon(gladiator)
      && gladiator.position
      && defender.position
      && cubeDistance(gladiator.position, defender.position) === 1
      && isInCombatFront(gladiator, defender));
    if (!opponent) {
      continue;
    }
    let attackCf = legalAttackCf(availableCombatFactors(state, opponent.id).available);
    if (opponent.posture === 'kneeling') {
      attackCf = halfInFavorOfDefender(attackCf);
    }
    const defenseBase = availableCombatFactors(state, defender.id).defenseMax;
    const defenseCf = defender.conscious === false ? 0 : Math.floor(defenseBase / 2);
    if (attackCf > defenseCf) {
      state.log = [
        ...(state.log ?? []),
        {
          type: 'proneSurrender',
          loserId: defender.id,
          winnerId: opponent.id,
          rule: '15.6',
        },
      ];
      if (isAdvancedGame(state)) {
        beginMomentOfTruth(state, {
          loserId: defender.id,
          winnerId: opponent.id,
          rule: '15.6 / 19.1',
          reason: 'unableToMove',
          resume: 'combat',
        });
        return 'missus';
      }
      defender.alive = false;
      defender.conscious = false;
      const remaining = livingFighters(state);
      if (remaining.length <= 1) {
        finishMatch(state, remaining.length === 1 ? opponent.id : null);
        return 'ended';
      }
      evaluateMatchEnd(state);
      return state.status === 'ended' ? 'ended' : false;
    }
  }
  return false;
};

const fighterStillInCombat = (gladiator) =>
  Boolean(gladiator)
  && gladiator.alive !== false
  && !gladiator.leftArena
  && !gladiator.appealSitOut;

export const resumeExistingCombat = (state) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  next.phaseStep = 'combat';
  if (!next.combat) {
    return beginCombatPhase(next);
  }
  const remainingIds = new Set(
    (next.gladiators ?? []).filter(fighterStillInCombat).map((gladiator) => gladiator.id),
  );
  next.combat.engagements = (next.combat.engagements ?? [])
    .map((engagement) => ({
      ...engagement,
      gladiatorIds: (engagement.gladiatorIds ?? []).filter((id) => remainingIds.has(id)),
    }))
    .filter((engagement) => engagement.gladiatorIds.length >= 2);
  Object.keys(next.combat.allocations ?? {}).forEach((id) => {
    if (!remainingIds.has(id)) {
      delete next.combat.allocations[id];
      delete next.combat.locked?.[id];
    }
  });
  if (Array.isArray(next.combat.attacks)) {
    next.combat.attacks = next.combat.attacks.map((attack) => {
      if (!remainingIds.has(attack.attackerId) || !remainingIds.has(attack.defenderId)) {
        return {...attack, cancelled: true, resolved: true};
      }
      return attack;
    });
  }
  if ((next.combat.engagements ?? []).length === 0 && !next.combat.attacks) {
    return beginCombatPhase({...next, combat: null});
  }
  if (!next.combat.revealed) {
    const unlocked = livingCombatants(next).find((gladiator) => !next.combat.locked?.[gladiator.id]);
    if (!unlocked) {
      next.combat.revealed = true;
      next.combat.stage = 'revealed';
      if (next.plotting) {
        next.plotting = {
          ...next.plotting,
          stage: 'resolution',
          currentGladiatorId: null,
        };
      }
      return {state: prepareCombatSequence(next), skipped: false};
    }
    next.combat.stage = isPassTheDevicePlayMode(next) ? 'handoff' : 'allocating';
    next.combat.currentGladiatorId = isPassTheDevicePlayMode(next) || next.playMode !== 'online'
      ? unlocked.id
      : null;
    if (isPassTheDevicePlayMode(next)) {
      next.plotting = {
        ...(next.plotting ?? {}),
        stage: 'combatHandoff',
        currentGladiatorId: unlocked.id,
      };
    }
  } else if (next.plotting && (next.plotting.stage === 'combatHandoff' || next.plotting.stage === 'combatAllocating')) {
    next.plotting = {
      ...next.plotting,
      stage: 'resolution',
      currentGladiatorId: null,
    };
  }
  return {state: next, skipped: false};
};

export const beginCombatPhase = (state) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  next.phaseStep = 'combat';
  const preview = detectEngagements(next);
  if (preview.length === 0) {
    next.combat = {
      stage: 'revealed',
      engagements: [],
      rotations: [],
      allocations: {},
      locked: {},
      revealed: true,
      currentGladiatorId: null,
      results: [],
      attacks: [],
      cfLosses: [],
      cancelledAttacks: {},
      offBalance: {},
      defense: {},
    };
    if (isSecretPlayMode(next)) {
      next.plotting = {
        ...(next.plotting ?? {}),
        stage: 'resolution',
        revealed: true,
        currentGladiatorId: null,
      };
    }
    const netHeld = (next.gladiators ?? []).some((gladiator) =>
      gladiator.alive !== false && holdsNet(gladiator),
    );
    if (!netHeld) {
      next.log = [
        ...(next.log ?? []),
        {type: 'combatThrowWindow', rule: '12.5', reason: 'No melee engagement; throws remain available during combat resolution.'},
      ];
    }
    if (netHeld) {
      // 18.7 abandon is at the end of the combat phase, including a skipped combat.
      next.log = [
        ...(next.log ?? []),
        {type: 'combatSkipped', rule: '8.11 / 8.1', reason: 'No engaged adjacent gladiators.'},
      ];
      next.combat = {
        stage: 'resolved',
        skipped: true,
        engagements: [],
        rotations: [],
        allocations: {},
        locked: {},
        revealed: true,
        currentGladiatorId: null,
        results: [],
        cfLosses: [],
        cancelledAttacks: {},
        offBalance: {},
      };
      return {state: next, skipped: false};
    }
    return {state: next, skipped: false};
  }

  const {engagements, rotations} = applyCombatRotations(next);
  next.combat = {engagements, rotations};
  rotations.forEach((rotation) => {
    next.log = [
      ...(next.log ?? []),
      {
        type: 'combatRotated',
        ...rotation,
      },
    ];
  });
  const helpless = applyHelplessProneSurrender(next);
  if (helpless === 'missus' || next.phaseStep === 'missus') {
    next.combat = null;
    return {state: next, skipped: false, missus: true};
  }
  if (helpless) {
    next.combat = null;
    next.phaseStep = next.status === 'ended' ? 'plot' : 'combat';
    return {state: next, skipped: next.status === 'ended'};
  }
  next.combat = {
    stage: 'allocating',
    engagements,
    rotations,
    allocations: {},
    locked: {},
    revealed: false,
    currentGladiatorId: null,
    results: [],
    cfLosses: [],
    cancelledAttacks: {},
    offBalance: {},
  };
  beginHotseatCombat(next);
  engagements.forEach((engagement) => {
    engagement.gladiatorIds.forEach((gladiatorId) => {
      const gladiator = findGladiator(next, gladiatorId);
      if (gladiator && !isCombatCapable(gladiator)) {
        next.combat.allocations[gladiatorId] = emptyAllocation();
        next.combat.locked[gladiatorId] = true;
      }
    });
  });
  next.log = [
    ...(next.log ?? []),
    {
      type: 'combatStarted',
      rule: '4.36 / 8.1-8.3',
      engagements: engagements.map((entry) => ({
        id: entry.id,
        gladiatorIds: entry.gladiatorIds,
        rule: entry.rule,
      })),
      rotations,
    },
  ];
  return {state: next, skipped: false};
};

const assertCombatAllocationWindow = (state, gladiatorId) => {
  if (!state.combat || state.phaseStep !== 'combat') {
    throw new Error('Combat allocations are only written during the combat step (4.36).');
  }
  if (state.combat.revealed) {
    throw new Error('Combat allocations are already revealed.');
  }
  if (isPassTheDevicePlayMode(state)) {
    if (state.combat.stage === 'handoff' || state.plotting?.stage === 'combatHandoff') {
      throw new Error('The current player must acknowledge the pass-the-device handoff first.');
    }
    if (state.combat.currentGladiatorId !== gladiatorId) {
      throw new Error('Only the current combat gladiator may allocate CFs.');
    }
  } else if (state.playMode === 'online') {
    const engaged = livingCombatants(state).some((gladiator) => gladiator.id === gladiatorId);
    if (!engaged) {
      throw new Error('Only engaged gladiators may allocate CFs.');
    }
  }
  if (state.combat.locked?.[gladiatorId]) {
    throw new Error('This gladiator has already locked a combat allocation.');
  }
};

export const acknowledgeCombatHandoff = (state) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  if (!isSecretPlayMode(next) || next.combat?.stage !== 'handoff') {
    throw new Error('There is no pending combat pass-the-device handoff.');
  }
  next.combat.stage = 'allocating';
  next.plotting = {
    ...(next.plotting ?? {}),
    stage: 'combatAllocating',
    currentGladiatorId: next.combat.currentGladiatorId,
  };
  next.log = [
    ...(next.log ?? []),
    {
      type: 'combatHandoffAcknowledged',
      gladiatorId: next.combat.currentGladiatorId,
      turn: next.turn,
      phase: next.phase,
    },
  ];
  return next;
};

export const allocateCombatFactors = (state, gladiatorId, allocation) => {
  const next = clone(state);
  assertCombatAllocationWindow(next, gladiatorId);
  writeAllocation(next, gladiatorId, allocation);
  next.log = [
    ...(next.log ?? []),
    {
      type: 'combatAllocated',
      gladiatorId,
      allocation: next.combat.allocations[gladiatorId],
      rule: '8.3',
    },
  ];
  return next;
};

const nextUnlockedCombatant = (state, afterId = null) => {
  const ids = livingCombatants(state).map((gladiator) => gladiator.id);
  if (ids.length === 0) {
    return null;
  }
  const start = afterId ? ids.indexOf(afterId) + 1 : 0;
  for (let offset = 0; offset < ids.length; offset += 1) {
    const id = ids[(start + offset) % ids.length];
    if (!state.combat.locked[id]) {
      return id;
    }
  }
  return null;
};

const allCombatLocked = (state) =>
  livingCombatants(state).every((gladiator) => Boolean(state.combat.locked?.[gladiator.id]));

export const lockCombatAllocation = (state, gladiatorId, allocation = null) => {
  const next = clone(state);
  assertCombatAllocationWindow(next, gladiatorId);
  if (allocation) {
    writeAllocation(next, gladiatorId, allocation);
  }
  const current = next.combat.allocations[gladiatorId] ?? emptyAllocation();
  const validation = validateAllocation(next, gladiatorId, current);
  if (!validation.ok) {
    const error = new Error(validation.errors.join(' '));
    error.validation = validation;
    throw error;
  }
  next.combat.allocations[gladiatorId] = {...validation.allocation, locked: true};
  next.combat.locked[gladiatorId] = true;
  recordLockedAllocation(findGladiator(next, gladiatorId), validation.allocation);
  next.log = [
    ...(next.log ?? []),
    {type: 'combatAllocationLocked', gladiatorId, rule: '8.3'},
  ];

  if (allCombatLocked(next)) {
    next.combat.revealed = true;
    next.combat.stage = 'revealed';
    if (isSecretPlayMode(next)) {
      next.plotting = {
        ...(next.plotting ?? {}),
        stage: 'resolution',
        currentGladiatorId: null,
      };
    }
    next.log.push({
      type: 'combatAllocationsRevealed',
      rule: '8.41',
      attacks: Object.fromEntries(
        Object.entries(next.combat.allocations).map(([id, entry]) => [id, entry.attacks.length]),
      ),
    });
    return prepareCombatSequence(next);
  }

  if (isPassTheDevicePlayMode(next)) {
    next.combat.stage = 'handoff';
    next.combat.currentGladiatorId = nextUnlockedCombatant(next, gladiatorId);
    next.plotting = {
      ...(next.plotting ?? {}),
      stage: 'combatHandoff',
      currentGladiatorId: next.combat.currentGladiatorId,
    };
  } else if (next.playMode === 'online') {
    next.combat.stage = 'allocating';
    next.combat.currentGladiatorId = null;
    next.plotting = {
      ...(next.plotting ?? {}),
      stage: 'combatAllocating',
      currentGladiatorId: null,
    };
  } else {
    next.combat.currentGladiatorId = nextUnlockedCombatant(next, gladiatorId);
  }
  return next;
};

const currentAttackCf = (attack) => Math.max(0, attack.cf + (attack.cfDelta ?? 0));

const buildScheduledAttacks = (state) => {
  const scheduled = [];
  livingCombatants(state).forEach((gladiator) => {
    const allocation = normalizeAllocation(state.combat.allocations[gladiator.id] ?? emptyAllocation());
    const opponents = opponentsOf(state, gladiator.id);
    const fallback = opponentOf(state, gladiator.id);
    const subPhases = attackSubPhases(allocation.attacks.length);
    allocation.attacks.forEach((attack, index) => {
      const defender = state.gladiators.find((entry) => entry.id === (attack.targetId ?? fallback?.id))
        ?? opponents[0]
        ?? fallback;
      scheduled.push({
        id: `${gladiator.id}-${attack.order}`,
        attackerId: gladiator.id,
        defenderId: defender?.id ?? null,
        area: attack.area,
        cf: attack.cf,
        cfDelta: 0,
        order: attack.order,
        subPhase: subPhases[index],
        cancelled: !canAttackTarget(gladiator, defender),
        resolved: false,
      });
    });
    state.combat.defense = state.combat.defense ?? {};
    state.combat.defense[gladiator.id] = {...allocation.defense};
  });
  return scheduled;
};

const remainingAttacks = (combatState) =>
  (combatState.attacks ?? []).filter((attack) => !attack.resolved && !attack.cancelled);

export const applyCombatCfLoss = (combatState, gladiatorId, amount, reason = '8.46') => {
  const loss = Math.max(0, Number(amount) || 0);
  if (!loss) {
    return combatState;
  }
  const pending = remainingAttacks(combatState);
  if (pending.length === 0) {
    combatState.cfLosses.push({gladiatorId, amount: loss, unmatched: 0, reason, rule: '8.463'});
    return combatState;
  }

  const attacks = pending.filter((attack) => attack.attackerId === gladiatorId);
  let remaining = loss;
  attacks.forEach((attack) => {
    if (remaining <= 0) {
      return;
    }
    const current = currentAttackCf(attack);
    const applied = Math.min(current, remaining);
    attack.cfDelta -= applied;
    remaining -= applied;
    if (currentAttackCf(attack) <= 0) {
      attack.cancelled = true;
    }
  });

  if (remaining > 0) {
    const nextAttack = remainingAttacks(combatState).find((attack) => attack.defenderId === gladiatorId);
    const defense = combatState.defense[gladiatorId] ?? {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};
    if (nextAttack) {
      defense[nextAttack.area] = (defense[nextAttack.area] ?? 0) - remaining;
      combatState.defense[gladiatorId] = defense;
    }
  }

  combatState.cfLosses.push({gladiatorId, amount: loss, unmatched: remaining, reason});
  return combatState;
};

const combatStateFrom = (state) => ({
  attacks: state.combat.attacks ?? [],
  defense: state.combat.defense ?? {},
  results: state.combat.results ?? [],
  cfLosses: state.combat.cfLosses ?? [],
  offBalance: state.combat.offBalance ?? {},
  twentyFiveDrmUsed: state.combat.twentyFiveDrmUsed ?? {},
});

const writeCombatState = (state, combatState) => {
  state.combat.attacks = combatState.attacks;
  state.combat.defense = combatState.defense;
  state.combat.results = combatState.results;
  state.combat.cfLosses = combatState.cfLosses;
  state.combat.offBalance = combatState.offBalance;
  state.combat.twentyFiveDrmUsed = combatState.twentyFiveDrmUsed ?? {};
};

export const applyCombatCfLossDuringPhase = (state, gladiatorId, amount, reason = '8.46') => {
  const next = clone(state);
  if (!next.combat) {
    throw new Error('There is no combat phase in progress.');
  }
  const combatState = combatStateFrom(next);
  applyCombatCfLoss(combatState, gladiatorId, amount, reason);
  writeCombatState(next, combatState);
  next.log = [
    ...(next.log ?? []),
    {type: 'combatCfLoss', gladiatorId, amount, reason, rule: '8.46'},
  ];
  return next;
};

const defenseAgainst = (state, combatState, defenderId, area, attackerId = null) => {
  let defense = combatState.defense?.[defenderId]?.[area] ?? 0;
  const defender = findGladiator(state, defenderId);
  const attacker = attackerId ? findGladiator(state, attackerId) : null;
  if (attacker && defender && !isInCombatFront(defender, attacker, 1)
    && !isInCombatFront(defender, attacker, 2)
    && !isInCombatFront(defender, attacker, 3)) {
    // 20.3 ignores allocated defense from the rear; unmatched 8.462 CF loss stays.
    defense = Math.min(defense, 0);
  }
  if (defender?.posture === 'prone') {
    defense = Math.floor(defense / 2);
  }
  const offBalance = combatState.offBalance?.[defenderId];
  if (offBalance && offBalance.area === area) {
    return defense - offBalance.amount;
  }
  return defense;
};

const applyMissPenalty = (state, combatState, attackerId, rawCf) => {
  combatState.attacks.forEach((other) => {
    if (other.attackerId === attackerId && !other.resolved) {
      other.cancelled = true;
    }
  });
  const nextIncoming = combatState.attacks.find((other) =>
    other.defenderId === attackerId && !other.resolved && !other.cancelled,
  );
  combatState.offBalance[attackerId] = nextIncoming
    ? {area: nextIncoming.area, amount: rawCf}
    : null;
  state.log.push({
    type: 'combatMissOffBalance',
    gladiatorId: attackerId,
    deductedDefense: rawCf,
    rule: '8.6 M',
  });
};

const applyResolvedAttackDamage = (state, combatState, event, rng) => {
  const damage = applyCrtDamage(state, event, rng, combatState, applyCombatCfLoss);
  if (damage) {
    event.damage = damage;
  }
  if (state.status === 'ended') {
    combatState.attacks.forEach((other) => {
      if (!other.resolved) {
        other.cancelled = true;
        other.resolved = true;
      }
    });
  }
};

const resolveOneAttack = (state, combatState, attack, rng, {deferMissPenalty = false, deferDamage = false} = {}) => {
  const attacker = findGladiator(state, attack.attackerId);
  const defender = findGladiator(state, attack.defenderId);
  const rawCf = currentAttackCf(attack);
  const pa = positionalAdvantageForGladiator(state, attacker.id, defender.id);
  const allocation = state.combat?.allocations?.[attacker.id] ?? {};
  const convertedForThisDefender = convertedTwentyFiveAppliesTo(allocation, combatState, defender.id);
  const singleDefender = convertedForThisDefender || attackersAgainst(combatState, defender.id).size >= 2;
  const outsideSingleFront = singleDefender
    && !isInCombatFront(defender, attacker, attackRangeFor(defender));
  let positionalDrm = 0;
  const attackCf = attackCfAgainst(attacker, defender, attack.area, rawCf);
  if (outsideSingleFront && pa.eligible && pa.total > 0) {
    const drmKey = `${attacker.id}->${defender.id}`;
    combatState.twentyFiveDrmUsed = combatState.twentyFiveDrmUsed ?? {};
    const chosenOrder = state.combat.allocations?.[attacker.id]?.twentyFiveDrmOrder;
    const outsiderAttacks = (combatState.attacks ?? [])
      .filter((entry) => entry.attackerId === attacker.id && entry.defenderId === defender.id && !entry.cancelled);
    const chosen = outsiderAttacks.find((entry) => entry.order === chosenOrder)
      ?? outsiderAttacks.slice().sort((left, right) => currentAttackCf(right) - currentAttackCf(left) || left.order - right.order)[0];
    if (!combatState.twentyFiveDrmUsed[drmKey] && chosen && chosen.order === attack.order) {
      positionalDrm = Math.max(0, pa.total);
      combatState.twentyFiveDrmUsed[drmKey] = true;
    }
  }
  const defenseCf = defenseAgainst(state, combatState, defender.id, attack.area, attacker.id);
  if (combatState.offBalance?.[defender.id]?.area === attack.area) {
    combatState.offBalance[defender.id] = null;
  }
  const rolls = rollDice(3, rng);
  const crt = resolveCrtAttack({
    attackCf,
    defenseCf,
    rolls,
    defenderCf: defender.cf?.current ?? 0,
    netLoss: defender.netLoss ?? 0,
    positionalDrm,
  });

  const event = {
    type: 'combatAttackResolved',
    attackerId: attacker.id,
    defenderId: defender.id,
    area: attack.area,
    order: attack.order,
    subPhase: attack.subPhase,
    allocatedCf: rawCf,
    attackCf,
    defenseCf,
    rolls: crt.rolls,
    dice: crt.dice,
    column: crt.column,
    diceModifier: crt.diceModifier,
    negativeCfBonus: crt.negativeCfBonus,
    netLossBonus: crt.netLossBonus,
    positionalDrm: crt.positionalDrm,
    modifiedRoll: crt.modifiedRoll,
    comparison: crt.comparison,
    result: crt.result,
    simultaneous: Boolean(attack.simultaneous),
    rule: positionalDrm > 0 ? '8.5 / 20.5' : '8.5',
    hook: 'M5',
  };

  attack.resolved = true;
  attack.result = event;
  state.log.push(event);
  combatState.results.push(event);

  if (!deferDamage) {
    applyResolvedAttackDamage(state, combatState, event, rng);
  }

  if (crt.result === 'M' && !deferMissPenalty) {
    applyMissPenalty(state, combatState, attacker.id, rawCf);
  }

  return event;
};

export const prepareCombatSequence = (state) => {
  const next = state.combat?.revealed && state.combat.attacks ? state : clone(state);
  if (!next.combat) {
    throw new Error('There is no combat phase to resolve.');
  }
  if (!next.combat.revealed) {
    throw new Error('All engaged gladiators must lock combat allocations before resolution (8.41).');
  }
  if (next.combat.attacks) {
    return next;
  }

  convertTwentyFiveAllocations(next);
  const attacks = buildScheduledAttacks(next);
  next.combat.attacks = attacks;
  next.combat.defense = next.combat.defense ?? {};
  next.combat.results = [];
  next.combat.cfLosses = next.combat.cfLosses ?? [];
  next.combat.offBalance = next.combat.offBalance ?? {};
  next.combat.twentyFiveDrmUsed = next.combat.twentyFiveDrmUsed ?? {};
  next.combat.stage = 'revealed';
  next.log.push({
    type: 'attackSequenceDetermined',
    rule: '8.42 / 8.44 / 8.45',
    attacks: attacks.map((attack) => ({
      attackerId: attack.attackerId,
      area: attack.area,
      cf: attack.cf,
      order: attack.order,
      subPhase: attack.subPhase,
    })),
  });
  return next;
};

const attackersAgainst = (combatState, defenderId) =>
  new Set(
    (combatState.attacks ?? [])
      .filter((attack) => attack.defenderId === defenderId && !attack.cancelled)
      .map((attack) => attack.attackerId),
  );

const convertedTwentyFiveAppliesTo = (allocation, combatState, defenderId) => {
  if (!allocation?.twentyFiveApplied) {
    return false;
  }
  if (Array.isArray(allocation.twentyFiveDefenderIds)) {
    return allocation.twentyFiveDefenderIds.includes(defenderId);
  }
  const originalAttackers = new Set(
    (combatState.attacks ?? [])
      .filter((attack) => attack.defenderId === defenderId)
      .map((attack) => attack.attackerId),
  );
  return originalAttackers.size >= 2;
};

const isSingleGladiator = (combatState, gladiatorId) =>
  attackersAgainst(combatState, gladiatorId).size >= 2;

const wasUnattackedThisPhase = (combatState, gladiatorId) =>
  !(combatState.attacks ?? []).some((attack) => attack.defenderId === gladiatorId && !attack.cancelled);

const twentyTwoSeparates = (combatState, left, right) => {
  const leftUnattacked = wasUnattackedThisPhase(combatState, left.attackerId);
  const rightUnattacked = wasUnattackedThisPhase(combatState, right.attackerId);
  const leftSingle = isSingleGladiator(combatState, left.attackerId);
  const rightSingle = isSingleGladiator(combatState, right.attackerId);
  return (leftUnattacked && rightSingle) || (rightUnattacked && leftSingle);
};

const orderPendingAttacks = (combatState, pending) => {
  const ordered = pending.slice().sort((a, b) =>
    currentAttackCf(b) - currentAttackCf(a)
    || a.order - b.order,
  );
  const firstSingle = ordered.findIndex((attack) => isSingleGladiator(combatState, attack.attackerId));
  if (firstSingle < 0) {
    return ordered;
  }
  const before = ordered.slice(0, firstSingle);
  const rest = ordered.slice(firstSingle);
  const delayedUnattacked = rest.filter((attack) =>
    wasUnattackedThisPhase(combatState, attack.attackerId)
    && !isSingleGladiator(combatState, attack.attackerId),
  );
  if (!delayedUnattacked.length) {
    return ordered;
  }
  const remaining = rest.filter((attack) => !delayedUnattacked.includes(attack));
  return [...before, ...delayedUnattacked, ...remaining];
};

const nextAttackGroup = (combatState) => {
  for (let subPhase = 1; subPhase <= 5; subPhase += 1) {
    const pending = combatState.attacks
      .filter((attack) => attack.subPhase === subPhase && !attack.resolved && !attack.cancelled);
    if (pending.length === 0) {
      combatState.attacks
        .filter((attack) => attack.subPhase === subPhase && attack.cancelled && !attack.resolved)
        .forEach((attack) => {
          attack.resolved = true;
        });
      continue;
    }
    const ordered = orderPendingAttacks(combatState, pending);
    const lead = ordered[0];
    const leadCf = currentAttackCf(lead);
    const group = [lead];
    for (let index = 1; index < ordered.length; index += 1) {
      const attack = ordered[index];
      if (currentAttackCf(attack) !== leadCf || twentyTwoSeparates(combatState, lead, attack)) {
        break;
      }
      group.push(attack);
    }
    return group;
  }
  return [];
};

export const resolveNextCombatAttack = (state) => {
  assertMomentOfTruthResolved(state);
  let next = state.combat?.attacks ? state : prepareCombatSequence(state);
  if (next === state) {
    next = clone(state);
  }
  if (!next.combat?.revealed) {
    throw new Error('All engaged gladiators must lock combat allocations before resolution (8.41).');
  }
  if (next.combat.stage === 'resolved') {
    return next;
  }

  const rng = rngFromState(next);
  const combatState = combatStateFrom(next);
  const group = nextAttackGroup(combatState);
  if (group.length === 0) {
    next.combat.stage = 'resolved';
    next.rngState = rng.getState();
    next.log.push({
      type: 'combatResolved',
      rule: '8.5 / 8.6',
      results: combatState.results,
    });
    writeCombatState(next, combatState);
    return next;
  }

  const simultaneous = group.length > 1;
  const deferredMisses = [];
  group.forEach((attack) => {
    attack.simultaneous = simultaneous;
    const attacker = findGladiator(next, attack.attackerId);
    const attackerUnable = !attacker
      || attacker.alive === false
      || attacker.conscious === false
      || attacker.posture === 'prone';
    if (attack.cancelled || currentAttackCf(attack) <= 0 || attackerUnable || !holdsWeapon(attacker)) {
      attack.cancelled = true;
      attack.resolved = true;
      next.log.push({
        type: 'combatAttackCancelled',
        attackerId: attack.attackerId,
        area: attack.area,
        subPhase: attack.subPhase,
        rule: attackerUnable ? '9.36 / 15.3' : (holdsWeapon(attacker) ? '8.461' : '12.5 / 12.2'),
      });
      return;
    }
    const defender = findGladiator(next, attack.defenderId);
    if (!defender || !canAttackTarget(attacker, defender)) {
      attack.cancelled = true;
      attack.resolved = true;
      next.log.push({
        type: 'combatAttackCancelled',
        attackerId: attack.attackerId,
        area: attack.area,
        subPhase: attack.subPhase,
        rule: '18.2',
      });
      return;
    }
    const event = resolveOneAttack(next, combatState, attack, rng, {
      deferMissPenalty: simultaneous,
      deferDamage: simultaneous,
    });
    if (simultaneous && event?.result === 'M') {
      deferredMisses.push({attackerId: attack.attackerId, rawCf: event.allocatedCf});
    }
  });
  if (simultaneous) {
    group.forEach((attack) => {
      if (attack.result) {
        applyResolvedAttackDamage(next, combatState, attack.result, rng);
      }
    });
  }
  deferredMisses.forEach(({attackerId, rawCf}) => {
    applyMissPenalty(next, combatState, attackerId, rawCf);
  });

  writeCombatState(next, combatState);
  next.rngState = rng.getState();
  next.combat.stage = remainingAttacks(combatState).length === 0 ? 'resolving' : 'resolving';
  if (remainingAttacks(combatState).length === 0) {
    next.combat.stage = 'resolved';
    next.log.push({
      type: 'combatResolved',
      rule: '8.5 / 8.6',
      results: combatState.results,
    });
  }
  return next;
};

export const resolveCombatPhase = (state) => {
  assertMomentOfTruthResolved(state);
  let next = prepareCombatSequence(state.combat?.revealed ? clone(state) : state);
  if (next.combat.stage === 'resolved') {
    return next;
  }
  let guard = 0;
  while (next.combat.stage !== 'resolved' && guard < 32) {
    next = resolveNextCombatAttack(next);
    guard += 1;
  }
  return next;
};

export const finishCombatAndAdvance = (state, advanceAfterCombat) => {
  let next = state;
  if (next.phaseStep === 'combat' && next.combat && next.combat.stage !== 'resolved') {
    if (!next.combat.revealed) {
      return next;
    }
    next = resolveCombatPhase(next);
  }
  return advanceAfterCombat(next);
};

export {allocationTotals, availableCombatFactors, validateAllocation};
