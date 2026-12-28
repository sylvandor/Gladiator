import {
  availableCombatFactors,
  opponentOf,
  opponentsOf,
  validateAllocation,
} from './allocation.js';
import {chooseMissusAppeal, chooseMissusDispatch} from './missus.js';
import {livingEnemiesOf} from './teams.js';
import {canAttackTarget} from './frontage.js';
import {
  cubeDistance,
  cubeEquals,
  facingToward,
  isOnPrintedMap,
} from './hex.js';
import {itemsRecoverableBy, orderConsumesAllowance, validateOrder} from './legality.js';
import {executeOrderOnGladiator, findGladiator, previewOrderGeometry} from './movement.js';
import {parseOrder} from './orders.js';
import {diagramPositionalAdvantage} from './positional.js';
import {
  acknowledgeCombatHandoff,
  lockCombatAllocation,
} from './combat.js';
import {
  acknowledgeHandoff,
  getRedactedStateForPlayer,
  isLivingPlotter,
  isSecretPlayMode,
  lockGladiatorPlot,
  plotTurnPhaseOrder,
} from './plotting.js';
import {createSeededRng} from './rng.js';
import {choosePreferredRecoveryItem, handsInUse, itemsReachableOnPath, throwHeldItem} from './equipment.js';
import {voluntarySurrender} from './surrender.js';
import {maxPhasesThisTurn, turnMoveAllowance} from './endurance.js';
import {PHASES_PER_TURN} from './turn.js';
import {reduce} from './reducer.js';
import {acknowledgeNetEscapeHandoff} from './net.js';
import {holdsShield, holdsWeapon, weaponIsHeld} from './possessions.js';

export const AI_STYLES = ['cautious', 'balanced', 'aggressive'];

const STYLE_PROFILES = {
  cautious: {
    attackShare: 0.34,
    flankWeight: 3,
    chargeWeight: -10,
    collisionWeight: -16,
    closeWeight: 2.2,
    extraPhaseBias: -10,
    recoverWeight: 28,
    throwBias: -4,
    surrenderRatio: 0.42,
    defenseFocus: 1.35,
  },
  balanced: {
    attackShare: 0.5,
    flankWeight: 7,
    chargeWeight: 2,
    collisionWeight: -8,
    closeWeight: 3.4,
    extraPhaseBias: -3,
    recoverWeight: 32,
    throwBias: 0,
    surrenderRatio: 0.28,
    defenseFocus: 1,
  },
  aggressive: {
    attackShare: 0.68,
    flankWeight: 11,
    chargeWeight: 12,
    collisionWeight: -2,
    closeWeight: 4.2,
    extraPhaseBias: 4,
    recoverWeight: 26,
    throwBias: 5,
    surrenderRatio: 0.16,
    defenseFocus: 0.75,
  },
};

const clone = (value) => JSON.parse(JSON.stringify(value));

const hashSeed = (...parts) => {
  let hash = 2166136261;
  parts.forEach((part) => {
    const text = String(part ?? '');
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
  });
  return hash >>> 0;
};

export const resolveAiStyle = (style) => (AI_STYLES.includes(style) ? style : 'balanced');

export const isAiControlled = (gladiator) => gladiator?.controller === 'ai';

export const aiRngFor = (state, gladiatorId, rng) => {
  if (typeof rng === 'function') {
    return rng;
  }
  return createSeededRng(hashSeed(state?.seed ?? 1981, state?.turn, state?.phase, gladiatorId, state?.rngState));
};

const profileFor = (state, gladiatorId, style) => {
  const gladiator = findGladiator(state, gladiatorId);
  return STYLE_PROFILES[resolveAiStyle(style ?? gladiator.aiStyle)];
};

const livingOpponents = (state, gladiatorId) =>
  livingEnemiesOf(state, gladiatorId).filter((gladiator) => gladiator.position);

const nearestOpponent = (state, gladiator) => {
  const opponents = livingOpponents(state, gladiator.id);
  return opponents
    .slice()
    .sort((left, right) =>
      cubeDistance(gladiator.position, left.position) - cubeDistance(gladiator.position, right.position),
    )[0] ?? null;
};

const missingEquipment = (gladiator) => {
  if (gladiator?.type === 'retiarius' && gladiator.net?.held && !gladiator.net?.dropped) {
    return !holdsWeapon(gladiator);
  }
  return !holdsWeapon(gladiator) || !holdsShield(gladiator);
};

const ownDroppedItems = (state, gladiator) =>
  (state.droppedItems ?? []).filter((item) =>
    item.position && (!item.ownerId || item.ownerId === gladiator.id),
  );

const nearestItem = (state, gladiator) => {
  const items = missingEquipment(gladiator)
    ? ownDroppedItems(state, gladiator)
    : [];
  return items
    .slice()
    .sort((left, right) =>
      cubeDistance(gladiator.position, left.position) - cubeDistance(gladiator.position, right.position),
    )[0] ?? null;
};

const notationFromParts = ({turnsBefore = [], quick = false, standard, turnsAfter = []}) => {
  const tokens = [];
  turnsBefore.forEach((turn) => tokens.push(`(${turn})`));
  if (quick) {
    tokens.push('(Q)');
  }
  tokens.push(standard);
  turnsAfter.forEach((turn) => tokens.push(`(${turn})`));
  return tokens.join('');
};

const TURN_OPTIONS = [[], ['L'], ['R']];

const standardsFor = (gladiator) => {
  if (gladiator.mustStumble) {
    return ['S'];
  }
  if ((gladiator.posture ?? 'standing') === 'prone') {
    return ['KN', 'RO-FL', 'RO-FR', 'RO-BL', 'RO-BR'];
  }
  const standards = ['F', 'B', 'SFL', 'SFR', 'SBL', 'SBR', 'C', 'X', 'KN'];
  if (gladiator.posture === 'kneeling') {
    return standards;
  }
  return standards;
};

const generateCandidateNotations = (state, gladiator) => {
  const notations = new Set(['']);
  const standards = standardsFor(gladiator);
  const recoverable = itemsRecoverableBy(state, gladiator).length > 0
    && (!holdsWeapon(gladiator) || !holdsShield(gladiator));

  standards.forEach((standard) => {
    const family = standard.startsWith('RO') ? 'RO' : standard;
    TURN_OPTIONS.forEach((turnsBefore) => {
      TURN_OPTIONS.forEach((turnsAfter) => {
        if (family === 'S' && turnsBefore.length + turnsAfter.length > 1) {
          return;
        }
        if (family === 'C' && (turnsBefore.length || turnsAfter.length)) {
          notations.add(notationFromParts({turnsBefore, standard, turnsAfter}));
          return;
        }
        notations.add(notationFromParts({turnsBefore, standard, turnsAfter}));
        if (!['C', 'KN', 'X', 'S', 'R'].includes(family)) {
          notations.add(notationFromParts({turnsBefore, quick: true, standard, turnsAfter}));
        }
        if (family === 'RO') {
          notations.add(notationFromParts({quick: true, standard}));
        }
      });
    });
  });

  if (recoverable && !gladiator.mustStumble && gladiator.posture !== 'prone') {
    TURN_OPTIONS.forEach((turnsBefore) => {
      TURN_OPTIONS.forEach((turnsAfter) => {
        notations.add(notationFromParts({turnsBefore, standard: 'R', turnsAfter}));
      });
    });
  }

  if (!gladiator.ensnared && (gladiator.net?.held && !gladiator.net?.dropped)) {
    const available = Math.max(0, (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0));
    const extras = [];
    if (available >= 6) {
      extras.push('(TN)');
    }
    if (available >= 4) {
      extras.push('(SN)');
    }
    if (available >= 2) {
      extras.push('(LN1)', '(LN2)', '(LN3)');
    }
    extras.forEach((net) => {
      ['F', 'X', 'B'].forEach((standard) => {
        notations.add(`${standard}${net}`);
      });
    });
  }
  if (!gladiator.ensnared && gladiator.type !== 'retiarius') {
    ['F', 'X', 'B'].forEach((standard) => {
      notations.add(`${standard}(RN)`);
    });
  }

  return [...notations];
};

const remainingPlotBudget = (gladiator, used) => {
  const allowance = turnMoveAllowance(gladiator);
  const maxPhases = maxPhasesThisTurn(gladiator);
  return {
    allowance,
    maxPhases,
    used,
    remaining: Math.max(0, allowance - used),
    extraAvailable: used < maxPhases,
  };
};

const scoreNotation = (state, gladiator, notation, profile, budget, rng) => {
  const opponent = nearestOpponent(state, gladiator);
  const item = nearestItem(state, gladiator);
  let order;
  try {
    order = parseOrder(notation);
  } catch (error) {
    console.error({
      code: 'AI_ORDER_PARSE_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return -Infinity;
  }

  if (!notation) {
    let waitScore = 1;
    if (gladiator.mustStumble) {
      return -Infinity;
    }
    if (opponent && cubeDistance(gladiator.position, opponent.position) === 1) {
      waitScore += 6;
    }
    if (budget.remaining <= 0) {
      waitScore += 8;
    }
    if (profile.attackShare < 0.4) {
      waitScore += 2;
    }
    return waitScore + rng() * 0.01;
  }

  const preview = previewOrderGeometry(gladiator, notation);
  let score = 0;
  const consumes = orderConsumesAllowance(order, gladiator);
  const wouldUse = budget.used + (consumes ? 1 : 0);

  if (wouldUse > budget.allowance) {
    score += profile.extraPhaseBias;
  }

  if (gladiator.ensnared && gladiator.posture === 'prone') {
    return -Infinity;
  }
  if (gladiator.posture === 'prone') {
    score += order.family === 'KN' ? 40 : 8;
  }
  if (order.net && order.net !== '(RN)') {
    const opponentNow = nearestOpponent(state, gladiator);
    const distance = opponentNow ? cubeDistance(preview.position, opponentNow.position) : 99;
    if (order.net === '(TN)' && distance <= 3) {
      score += 18 + profile.attackShare * 10;
    } else if (order.net === '(SN)' && distance <= 2) {
      score += 12;
    } else if (String(order.net).startsWith('(LN') && distance <= 2) {
      score += 8;
    } else {
      score -= 6;
    }
  }
  if (order.net === '(RN)' && opponent && opponent.type === 'retiarius') {
    score += 10;
  }
  if (gladiator.posture === 'kneeling' && order.family === 'KN') {
    score += profile.attackShare >= 0.5 ? 22 : 10;
  }
  if ((gladiator.posture ?? 'standing') === 'standing' && order.family === 'KN') {
    score -= profile.attackShare >= 0.5 ? 24 : 8;
  }
  if (gladiator.posture === 'kneeling' && order.family !== 'KN' && profile.attackShare < 0.4) {
    score += 4;
  }

  if (item) {
    const before = cubeDistance(gladiator.position, item.position);
    const after = cubeDistance(preview.position, item.position);
    if (order.family === 'R' && before <= 1) {
      score += profile.recoverWeight + (holdsWeapon(gladiator) ? 0 : 12);
    } else {
      score += (before - after) * 8;
      if (after <= 1) {
        score += 10;
      }
    }
  }

  if (opponent) {
    const before = cubeDistance(gladiator.position, opponent.position);
    const after = cubeDistance(preview.position, opponent.position);
    const desired = profile.attackShare < 0.4 ? 1 : 1;
    score += (Math.abs(before - desired) - Math.abs(after - desired)) * profile.closeWeight * 4;
    if (after === 1) {
      score += 16;
      const flank = diagramPositionalAdvantage(
        {...gladiator, position: preview.position, facing: preview.facing},
        opponent,
      );
      score += (flank.bonus ?? 0) * profile.flankWeight;
      if (facingToward(preview.position, opponent.position) === preview.facing) {
        score += 5;
      }
    } else if (after > 1) {
      const facing = facingToward(preview.position, opponent.position);
      if (preview.facing === facing) {
        score += 4;
      }
    }
    if (cubeEquals(preview.position, opponent.position)) {
      score += profile.collisionWeight;
    }
    if (order.family === 'C') {
      score += profile.chargeWeight;
      if (after === 1 || cubeEquals(preview.position, opponent.position) || after < before) {
        score += 6;
      }
    }
    if (order.quick && after < before) {
      score += profile.attackShare >= 0.5 ? 5 : 1;
    }
    if (['B', 'SBL', 'SBR'].includes(order.family) && after > before && profile.attackShare >= 0.5) {
      score -= 6;
    }
  }

  if (!isOnPrintedMap(preview.position)) {
    score -= item ? 10 : 5;
  } else {
    score += 1;
  }

  if (order.family === 'X' && opponent && cubeDistance(gladiator.position, opponent.position) > 1) {
    score -= 4;
  }

  return score + rng() * 0.05;
};

const legalNotations = (state, gladiator, notations, budget) =>
  notations.filter((notation) => {
    const validation = validateOrder(state, gladiator, notation);
    if (!validation.ok) {
      return false;
    }
    if (validation.consumesAllowance && budget.used >= budget.maxPhases && parseOrder(notation).family !== 'S') {
      return false;
    }
    return true;
  });

const pickBestNotation = (state, gladiator, profile, budget, rng) => {
  const candidates = legalNotations(
    state,
    gladiator,
    generateCandidateNotations(state, gladiator),
    budget,
  );
  if (candidates.length === 0) {
    if (gladiator.mustStumble) {
      return 'S';
    }
    if (gladiator.ensnared && gladiator.posture === 'prone') {
      return '';
    }
    if (gladiator.posture === 'prone') {
      return 'KN';
    }
    return '';
  }

  let best = candidates[0];
  let bestScore = -Infinity;
  candidates.forEach((notation) => {
    const score = scoreNotation(state, gladiator, notation, profile, budget, rng);
    if (score > bestScore) {
      bestScore = score;
      best = notation;
    }
  });
  return best;
};

const simulateOwnOrder = (gladiator, notation, {turn = 1, phase = 1} = {}) => {
  const next = clone(gladiator);
  if (!notation) {
    return next;
  }
  executeOrderOnGladiator(next, notation);
  const order = parseOrder(notation);
  if (orderConsumesAllowance(order, gladiator)) {
    next.phasesMovedThisTurn = (next.phasesMovedThisTurn ?? 0) + 1;
  }
  const index = ((Number(turn) || 1) - 1) * 8 + (Number(phase) || 1);
  if (order.net === '(TN)') {
    next.netLockUntilIndex = index + 3;
  } else if (order.net === '(SN)') {
    next.netLockUntilIndex = Math.max(next.netLockUntilIndex ?? 0, index + 2);
  }
  return next;
};

const grantSimulatedRecovery = (gladiator, item) => {
  if (item.kind === 'weapon') {
    if (weaponIsHeld(gladiator.weapon)) {
      gladiator.spareWeapon = {
        ...(gladiator.weapon ?? {}),
        held: true,
        dropped: false,
        recoveredThisPhase: true,
      };
    } else {
      gladiator.weapon = {
        ...(gladiator.weapon ?? {}),
        held: true,
        dropped: false,
        recoveredThisPhase: true,
      };
    }
  }
  if (item.kind === 'shield') {
    if (gladiator.shield?.present && !gladiator.shield?.dropped) {
      gladiator.spareShield = {
        ...(gladiator.shield ?? {}),
        present: true,
        dropped: false,
      };
    } else {
      gladiator.shield = {
        ...(gladiator.shield ?? {}),
        present: true,
        dropped: false,
      };
    }
  }
};

const simulateRecoveryIfElected = (state, gladiator, recover, recoverItemId = null) => {
  if (!recover || !missingEquipment(gladiator) || handsInUse(gladiator) >= 2) {
    return gladiator;
  }
  const reachable = itemsRecoverableBy(state, gladiator)
    .filter((entry) => !entry.ownerId || entry.ownerId === gladiator.id);
  const item = (recoverItemId && reachable.find((entry) => entry.id === recoverItemId))
    || choosePreferredRecoveryItem(gladiator, reachable);
  if (!item) {
    return gladiator;
  }
  state.droppedItems = (state.droppedItems ?? []).filter((entry) => entry.id !== item.id);
  grantSimulatedRecovery(gladiator, item);
  return gladiator;
};

const redactedForAi = (state, gladiatorId) => getRedactedStateForPlayer(state, gladiatorId);

const shouldElectRecovery = (state, gladiator, notation) => {
  if (!missingEquipment(gladiator) || handsInUse(gladiator) >= 2) {
    return false;
  }
  const path = notation
    ? (previewOrderGeometry(gladiator, notation).path ?? [gladiator.position])
    : [gladiator.position];
  return path.some((hex) =>
    (state.droppedItems ?? []).some((item) =>
      item.position && hex && cubeDistance(item.position, hex) <= 1,
    ),
  );
};

export const chooseAiPhasePlot = (state, gladiatorId, options = {}) => {
  const redacted = redactedForAi(state, gladiatorId);
  const gladiator = findGladiator(redacted, gladiatorId);
  if (!isLivingPlotter(gladiator)) {
    return {notation: '', recover: false, style: resolveAiStyle(options.style ?? gladiator.aiStyle), redacted: true};
  }
  const rng = aiRngFor(redacted, gladiatorId, options.rng);
  const profile = profileFor(redacted, gladiatorId, options.style);
  const used = options.usedAllowance ?? (gladiator.phasesMovedThisTurn ?? 0);
  const budget = remainingPlotBudget(gladiator, used);
  const notation = pickBestNotation(redacted, gladiator, profile, budget, rng);
  const recover = shouldElectRecovery(redacted, gladiator, notation);
  const path = notation
    ? (previewOrderGeometry(gladiator, notation).path ?? [gladiator.position])
    : [gladiator.position];
  const recoverItem = recover
    ? choosePreferredRecoveryItem(gladiator, itemsReachableOnPath(redacted, path))
    : null;
  return {
    notation,
    recover,
    recoverItemId: recoverItem?.id ?? null,
    style: resolveAiStyle(options.style ?? gladiator.aiStyle),
    redacted: true,
  };
};

export const chooseAiTurnPlot = (state, gladiatorId, options = {}) => {
  const redacted = redactedForAi(state, gladiatorId);
  const rng = aiRngFor(redacted, gladiatorId, options.rng);
  const style = resolveAiStyle(options.style ?? findGladiator(redacted, gladiatorId).aiStyle);
  const phases = {};
  const recovers = {};
  const recoverItems = {};
  let simulatedState = clone(redacted);
  let simulated = findGladiator(simulatedState, gladiatorId);
  let used = simulated.phasesMovedThisTurn ?? 0;

  for (let phase = 1; phase <= PHASES_PER_TURN; phase += 1) {
    simulatedState.phase = phase;
    simulatedState.gladiators = simulatedState.gladiators.map((entry) =>
      entry.id === gladiatorId ? simulated : entry,
    );
    const choice = chooseAiPhasePlot(simulatedState, gladiatorId, {
      rng,
      style,
      usedAllowance: used,
    });
    phases[phase] = choice.notation;
    recovers[phase] = Boolean(choice.recover);
    recoverItems[phase] = choice.recoverItemId ?? null;
    simulated = simulateOwnOrder(simulated, choice.notation, {
      turn: simulatedState.turn,
      phase,
    });
    simulated = simulateRecoveryIfElected(simulatedState, simulated, choice.recover, choice.recoverItemId);
    simulatedState.gladiators = simulatedState.gladiators.map((entry) =>
      entry.id === gladiatorId ? simulated : entry,
    );
    if (choice.notation && orderConsumesAllowance(parseOrder(choice.notation), simulated)) {
      used += 1;
    }
    simulated.mustStumble = false;
  }

  return {
    phases,
    recovers,
    recoverItems,
    style,
    redacted: true,
  };
};

const areaThreat = (gladiator, area) => {
  const piece = gladiator.armor?.[area] ?? gladiator.armor?.[String(area)] ?? null;
  const wounds = gladiator.wounds?.[area] ?? gladiator.wounds?.[String(area)] ?? 0;
  let score = 2 + wounds * 2;
  if (!piece) {
    score += 6;
  } else if (!piece.complete) {
    score += 3;
  }
  if (area === 1) {
    score += 3;
  }
  if (area === 3) {
    score += 1;
  }
  return score;
};

const halfCap = (available) => (available === 1 ? 1 : Math.floor(available / 2));

const emptyCombatAllocation = () => ({attacks: [], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}});

const targetAttackLimit = (pool, targetId) =>
  Math.max(0, (pool.base ?? 0) + Math.max(0, pool.positionalByTarget?.[targetId] ?? 0));

const legalAttackOpponents = (state, gladiatorId) => {
  const gladiator = findGladiator(state, gladiatorId);
  const pool = availableCombatFactors(state, gladiatorId);
  return opponentsOf(state, gladiatorId).filter((opponent) =>
    canAttackTarget(gladiator, opponent) && targetAttackLimit(pool, opponent.id) > 0,
  );
};

const spendAttackOnly = (available, targetId, preferredArea = 2) => {
  const cap = halfCap(available);
  const attacks = [];
  let remaining = available;
  [preferredArea, 1, 2, 3, 4, 5].forEach((area) => {
    if (remaining <= 0 || cap < 1 || attacks.some((attack) => attack.area === area)) {
      return;
    }
    const cf = Math.min(cap, remaining);
    attacks.push({area, cf, order: attacks.length + 1, targetId});
    remaining -= cf;
  });
  return {attacks, defense: emptyCombatAllocation().defense};
};

const validatedAllocation = (state, gladiatorId, allocation) => {
  const checked = validateAllocation(state, gladiatorId, allocation);
  return checked.ok ? checked.allocation : null;
};

const guaranteedLegalAllocation = (state, gladiatorId, preferredArea = 2) => {
  const gladiator = findGladiator(state, gladiatorId);
  const pool = availableCombatFactors(state, gladiatorId);
  const targets = legalAttackOpponents(state, gladiatorId);
  const empty = emptyCombatAllocation();

  if (pool.available > 0) {
    for (const target of targets) {
      const limit = targetAttackLimit(pool, target.id);
      if (pool.zeroCfAttackOnly && limit < pool.available) {
        continue;
      }
      if (pool.zeroCfAttackOnly) {
        const checked = validatedAllocation(
          state,
          gladiatorId,
          spendAttackOnly(pool.available, target.id, preferredArea),
        );
        if (checked) {
          return checked;
        }
        continue;
      }
      const cap = halfCap(Math.min(pool.available, limit));
      const cf = Math.min(cap, Math.max(1, Math.floor(pool.available / 2) || 1));
      if (cf >= 1) {
        const drafted = {
          attacks: [{area: preferredArea, cf, order: 1, targetId: target.id}],
          defense: distributeDefense(Math.max(0, pool.available - cf), gladiator, STYLE_PROFILES.balanced),
        };
        const checked = validatedAllocation(state, gladiatorId, drafted);
        if (checked) {
          return checked;
        }
      }
    }
  }

  const defenseOnly = {
    attacks: [],
    defense: distributeDefense(Math.min(pool.available, pool.defenseMax), gladiator, STYLE_PROFILES.balanced),
  };
  return validatedAllocation(state, gladiatorId, defenseOnly)
    ?? validatedAllocation(state, gladiatorId, empty)
    ?? empty;
};

const legalFallbackAllocation = (state, gladiatorId, preferredArea = 2) =>
  guaranteedLegalAllocation(state, gladiatorId, preferredArea);

const distributeDefense = (amount, gladiator, profile) => {
  const defense = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};
  if (amount <= 0) {
    return defense;
  }
  const weights = [1, 2, 3, 4, 5].map((area) => areaThreat(gladiator, area) * profile.defenseFocus);
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  let remaining = amount;
  [1, 2, 3, 4, 5].forEach((area, index) => {
    const share = index === 4
      ? remaining
      : Math.min(remaining, Math.round((amount * weights[index]) / totalWeight));
    defense[area] = Math.max(0, share);
    remaining -= defense[area];
  });
  if (remaining > 0) {
    defense[1] += remaining;
  }
  return defense;
};

export const chooseAiCombatAllocation = (state, gladiatorId, options = {}) => {
  const redacted = redactedForAi(state, gladiatorId);
  const gladiator = findGladiator(redacted, gladiatorId);
  const engaged = legalAttackOpponents(redacted, gladiatorId);
  const opponent = engaged[0] ?? opponentOf(redacted, gladiatorId) ?? nearestOpponent(redacted, gladiator);
  const pool = availableCombatFactors(redacted, gladiatorId);
  const profile = profileFor(redacted, gladiatorId, options.style);
  const rng = aiRngFor(redacted, gladiatorId, options.rng);
  const canAttack = engaged.length > 0;
  const cap = halfCap(pool.available);
  const allocation = {attacks: [], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}};
  const style = resolveAiStyle(options.style ?? gladiator.aiStyle);

  if (pool.available <= 0) {
    return {
      allocation: validatedAllocation(redacted, gladiatorId, allocation) ?? guaranteedLegalAllocation(redacted, gladiatorId),
      style,
      redacted: true,
    };
  }

  if (!canAttack) {
    allocation.defense = distributeDefense(Math.min(pool.available, pool.defenseMax), gladiator, profile);
    return {
      allocation: validatedAllocation(redacted, gladiatorId, allocation)
        ?? guaranteedLegalAllocation(redacted, gladiatorId),
      style,
      redacted: true,
    };
  }

  if (engaged.length > 1) {
    const ranked = engaged
      .slice()
      .sort((left, right) =>
        ((left.cf?.current ?? 0) - (left.stun ?? 0)) - ((right.cf?.current ?? 0) - (right.stun ?? 0)),
      );
    let remainingAttack = Math.min(pool.available, Math.max(1, Math.round(pool.available * profile.attackShare)));
    ranked.forEach((target) => {
      if (remainingAttack <= 0 || allocation.attacks.length >= 5) {
        return;
      }
      const cf = Math.min(cap, Math.max(1, Math.ceil(remainingAttack / Math.max(1, ranked.length - allocation.attacks.length))));
      allocation.attacks.push({
        area: 2,
        cf,
        order: allocation.attacks.length + 1,
        targetId: target.id,
      });
      remainingAttack -= cf;
    });
    const spentAttack = allocation.attacks.reduce((sum, attack) => sum + attack.cf, 0);
    allocation.defense = distributeDefense(
      Math.min(pool.defenseMax, Math.max(0, pool.available - spentAttack)),
      gladiator,
      {...profile, defenseFocus: profile.defenseFocus * 1.25},
    );
    const strongest = allocation.attacks.slice().sort((left, right) => right.cf - left.cf || left.order - right.order)[0];
    if (strongest && Object.values(pool.twentyFiveDrmByTarget ?? {}).some((value) => value > 0)) {
      allocation.twentyFiveDrmOrder = strongest.order;
    }
    const multiCheck = validateAllocation(redacted, gladiatorId, allocation);
    if (multiCheck.ok) {
      return {
        allocation: multiCheck.allocation,
        style,
        redacted: true,
      };
    }
    allocation.attacks = [];
    allocation.defense = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};
    allocation.twentyFiveDrmOrder = null;
  }

  let attackBudget = pool.zeroCfAttackOnly
    ? pool.available
    : Math.max(pool.positional, Math.round(pool.available * profile.attackShare));
  attackBudget = Math.min(pool.available, Math.max(0, attackBudget));
  if (rng() > 0.82 && profile.attackShare < 0.6 && attackBudget > 1) {
    attackBudget -= 1;
  }

  const rankedAreas = [1, 2, 3, 4, 5]
    .map((area) => ({area, score: areaThreat(opponent ?? gladiator, area) + rng() * 0.2}))
    .sort((left, right) => right.score - left.score);

  let remainingAttack = attackBudget;
  rankedAreas.forEach((entry, index) => {
    if (remainingAttack <= 0 || allocation.attacks.length >= 5) {
      return;
    }
    const later = rankedAreas.length - index - 1;
    const wantSplit = remainingAttack >= 3 && later > 0 && cap >= 2 && profile.attackShare >= 0.45;
    const cf = Math.min(cap, wantSplit ? Math.max(1, Math.ceil(remainingAttack / 2)) : remainingAttack);
    if (cf >= 1) {
      allocation.attacks.push({
        area: entry.area,
        cf,
        order: allocation.attacks.length + 1,
        targetId: opponent?.id ?? null,
      });
      remainingAttack -= cf;
    }
  });

  if (pool.zeroCfAttackOnly) {
    allocation.attacks = allocation.attacks.length
      ? allocation.attacks
      : [{area: rankedAreas[0].area, cf: Math.min(cap, pool.available), order: 1}];
    const spent = allocation.attacks.reduce((sum, attack) => sum + attack.cf, 0);
    if (spent < pool.available && allocation.attacks[0].cf < cap) {
      allocation.attacks[0].cf = Math.min(cap, allocation.attacks[0].cf + (pool.available - spent));
    }
  }

  const spentAttack = allocation.attacks.reduce((sum, attack) => sum + attack.cf, 0);
  const defenseBudget = pool.zeroCfAttackOnly
    ? 0
    : Math.min(pool.defenseMax, Math.max(0, pool.available - spentAttack));
  allocation.defense = distributeDefense(defenseBudget, gladiator, profile);

  const strongest = allocation.attacks.slice().sort((left, right) => right.cf - left.cf || left.order - right.order)[0];
  if (strongest && Object.values(pool.twentyFiveDrmByTarget ?? {}).some((value) => value > 0)) {
    allocation.twentyFiveDrmOrder = strongest.order;
  }

  const validation = validateAllocation(redacted, gladiatorId, allocation);
  if (!validation.ok) {
    return {
      allocation: legalFallbackAllocation(redacted, gladiatorId, rankedAreas[0]?.area ?? 2),
      style,
      redacted: true,
    };
  }

  return {
    allocation: validation.allocation,
    style,
    redacted: true,
  };
};

const hopelesslyOutmatched = (gladiator, opponent, profile) => {
  if (!opponent) {
    return false;
  }
  const ownCf = Math.max(0, (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0));
  const foeCf = Math.max(0, (opponent.cf?.current ?? 0) - (opponent.stun ?? 0));
  const unarmed = !holdsWeapon(gladiator);
  if (unarmed && foeCf >= 6 && holdsWeapon(opponent) && ownCf <= 4) {
    return true;
  }
  if (foeCf <= 0) {
    return false;
  }
  return ownCf / Math.max(1, foeCf) <= profile.surrenderRatio && ownCf <= 3;
};

export const chooseAiCombatAction = (state, gladiatorId, options = {}) => {
  const redacted = redactedForAi(state, gladiatorId);
  const gladiator = findGladiator(redacted, gladiatorId);
  const opponent = nearestOpponent(redacted, gladiator);
  const profile = profileFor(redacted, gladiatorId, options.style);
  const rng = aiRngFor(redacted, gladiatorId, options.rng);
  const style = resolveAiStyle(options.style ?? gladiator.aiStyle);

  if (!gladiator || gladiator.alive === false || gladiator.leftArena || redacted.status === 'ended') {
    return {type: 'none', style, redacted: true};
  }

  if (hopelesslyOutmatched(gladiator, opponent, profile)) {
    return {type: 'surrender', style, redacted: true};
  }

  const combatWindow = Boolean(redacted.combat?.revealed);
  if (!combatWindow || gladiator.posture === 'prone' || gladiator.ensnared || gladiator.cannotAttackThisPhase || !opponent) {
    return {type: 'none', style, redacted: true};
  }

  const distance = cubeDistance(gladiator.position, opponent.position);
  const direction = ((facingToward(gladiator.position, opponent.position) - (gladiator.facing ?? 0) + 6) % 6) + 1;
  const opponentWeak = ((opponent.cf?.current ?? 0) - (opponent.stun ?? 0)) <= 4
    || opponent.posture === 'prone'
    || opponent.conscious === false;

  if (
    holdsShield(gladiator)
    && holdsWeapon(gladiator)
    && distance <= 2
    && opponentWeak
    && rng() < (0.12 + profile.throwBias * 0.03)
  ) {
    return {
      type: 'throw',
      kind: 'shield',
      direction,
      area: 1,
      atHead: true,
      style,
      redacted: true,
    };
  }

  if (
    holdsWeapon(gladiator)
    && !holdsShield(gladiator)
    && distance <= 2
    && opponentWeak
    && profile.attackShare >= 0.65
    && rng() < 0.18
  ) {
    const weakest = [1, 2, 3, 4, 5]
      .map((area) => ({area, score: areaThreat(opponent, area)}))
      .sort((left, right) => right.score - left.score)[0];
    return {
      type: 'throw',
      kind: 'weapon',
      direction,
      area: weakest.area,
      atHead: false,
      style,
      redacted: true,
    };
  }

  return {type: 'none', style, redacted: true};
};

const currentSecretActorId = (state) =>
  state.netEscape?.currentGladiatorId
  ?? state.combat?.currentGladiatorId
  ?? state.plotting?.currentGladiatorId
  ?? null;

const livingHumanCount = (state) =>
  (state.gladiators ?? []).filter((gladiator) =>
    isLivingPlotter(gladiator) && !isAiControlled(gladiator),
  ).length;

export const shouldSkipHandoff = (state) => {
  if (!isSecretPlayMode(state)) {
    return false;
  }
  const actorId = currentSecretActorId(state);
  const actor = actorId ? state.gladiators.find((gladiator) => gladiator.id === actorId) : null;
  if (actor && isAiControlled(actor)) {
    return true;
  }
  return state.playMode === 'solo' && livingHumanCount(state) <= 1;
};

export const commitAiTurnPlot = (state, gladiatorId, options = {}) => {
  let next = state;
  if (next.plotting?.stage === 'handoff') {
    next = acknowledgeHandoff(next);
  }
  if (next.plotting?.replot) {
    const choice = chooseAiPhasePlot(next, gladiatorId, options);
    next = plotTurnPhaseOrder(
      next,
      gladiatorId,
      next.phase,
      choice.recover
        ? {notation: choice.notation, recover: true, recoverItemId: choice.recoverItemId ?? null}
        : choice.notation,
    );
    next = lockGladiatorPlot(next, gladiatorId);
    next.log = [
      ...(next.log ?? []),
      {
        type: 'aiTurnPlotted',
        gladiatorId,
        style: choice.style,
        styleOnly: true,
        rule: 'M7 / 15.7',
      },
    ];
    return next;
  }
  const plot = chooseAiTurnPlot(next, gladiatorId, options);
  Object.entries(plot.phases).forEach(([phase, notation]) => {
    const recover = Boolean(plot.recovers?.[phase] || plot.recovers?.[Number(phase)]);
    const recoverItemId = plot.recoverItems?.[phase] ?? plot.recoverItems?.[Number(phase)] ?? null;
    next = plotTurnPhaseOrder(
      next,
      gladiatorId,
      Number(phase),
      recover ? {notation, recover: true, recoverItemId} : notation,
    );
  });
  next = lockGladiatorPlot(next, gladiatorId);
  next.log = [
    ...(next.log ?? []),
    {
      type: 'aiTurnPlotted',
      gladiatorId,
      style: plot.style,
      styleOnly: true,
      rule: 'M7',
    },
  ];
  return next;
};

export const commitAiCombatAllocation = (state, gladiatorId, options = {}) => {
  let next = state;
  if (next.combat?.stage === 'handoff') {
    next = acknowledgeCombatHandoff(next);
  }
  const choice = chooseAiCombatAllocation(next, gladiatorId, options);
  try {
    next = lockCombatAllocation(next, gladiatorId, choice.allocation);
  } catch (error) {
    console.error({
      code: 'AI_COMBAT_ALLOCATION_REJECTED',
      errorClass: error?.name ?? 'Error',
    });
    next = lockCombatAllocation(
      next,
      gladiatorId,
      guaranteedLegalAllocation(next, gladiatorId),
    );
  }
  next.log = [
    ...(next.log ?? []),
    {
      type: 'aiCombatAllocated',
      gladiatorId,
      style: choice.style,
      allocation: choice.allocation,
      rule: 'M7 / 8.3',
    },
  ];
  return next;
};

export const commitAiCombatAction = (state, gladiatorId, options = {}) => {
  const choice = chooseAiCombatAction(state, gladiatorId, options);
  if (choice.type === 'surrender') {
    let next;
    try {
      next = voluntarySurrender(state, gladiatorId);
    } catch (error) {
      console.error({
        code: 'AI_SURRENDER_FAILED',
        errorClass: error?.name ?? 'Error',
      });
      return state;
    }
    next.log = [
      ...(next.log ?? []),
      {type: 'aiCombatAction', gladiatorId, action: 'surrender', style: choice.style, rule: 'M7 / 15.6'},
    ];
    return next;
  }
  if (choice.type === 'throw') {
    let next;
    try {
      next = throwHeldItem(state, {
        gladiatorId,
        kind: choice.kind,
        direction: choice.direction,
        area: choice.area,
        atHead: choice.atHead,
      });
    } catch (error) {
      console.error({
        code: 'AI_THROW_FAILED',
        errorClass: error?.name ?? 'Error',
      });
      return state;
    }
    next.log = [
      ...(next.log ?? []),
      {
        type: 'aiCombatAction',
        gladiatorId,
        action: 'throw',
        kind: choice.kind,
        style: choice.style,
        rule: 'M7 / 12.5',
      },
    ];
    return next;
  }
  return state;
};

const chooseAiNetFree = (gladiator) => {
  const available = Math.max(
    0,
    (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0) - (gladiator.netCfSpent ?? 0),
  );
  return Math.min(available, Math.max(4, Math.ceil(available / 2)));
};

const chooseAiDragCf = (gladiator) => {
  const available = Math.max(
    0,
    (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0) - (gladiator.netCfSpent ?? 0),
  );
  return Math.min(available, Math.max(0, 8 - (gladiator.characteristics?.st ?? 0)));
};

export const commitAiNetEscape = (state, gladiatorId) => {
  let current = state;
  if (current.netEscape?.handoff || current.plotting?.stage === 'netEscapeHandoff') {
    current = acknowledgeNetEscapeHandoff(current);
  }
  const gladiator = findGladiator(current, gladiatorId);
  if (!gladiator) {
    return current;
  }
  state = current;
  if (state.netEscape?.stage === 'drag' && state.netEscape.drag?.[gladiatorId] && !state.netEscape.drag[gladiatorId].locked) {
    const next = reduce(state, {
      type: 'LOCK_DRAG_CF',
      payload: {gladiatorId, cf: chooseAiDragCf(gladiator)},
    });
    next.log = [
      ...(next.log ?? []),
      {type: 'aiNetEscapeAllocated', gladiatorId, cf: chooseAiDragCf(gladiator), rule: 'M7 / 17.352'},
    ];
    return next;
  }
  if (gladiator.ensnared && state.netEscape?.stage === 'freeing' && !state.netEscape.locked?.[gladiatorId]) {
    const netFree = chooseAiNetFree(gladiator);
    const next = reduce(state, {
      type: 'LOCK_NET_FREE',
      payload: {gladiatorId, netFree},
    });
    next.log = [
      ...(next.log ?? []),
      {type: 'aiNetEscapeAllocated', gladiatorId, netFree, rule: 'M7 / 17.351'},
    ];
    return next;
  }
  return state;
};

export const advanceAiControllers = (state, options = {}) => {
  let next = state;
  let guard = 0;
  while (guard < 24 && next.status !== 'ended') {
    guard += 1;
    if (next.phaseStep === 'missus' && next.missus) {
      const victor = next.gladiators.find((gladiator) => gladiator.id === next.missus.winnerId);
      if (next.missus.stage === 'choice' && victor && isAiControlled(victor)) {
        next = next.missus.mayDispatch ? chooseMissusDispatch(next) : chooseMissusAppeal(next);
        continue;
      }
      if (next.missus.stage === 'appeal' && victor && isAiControlled(victor)) {
        next = chooseMissusAppeal(next);
        continue;
      }
      if ((next.missus.stage === 'verdict' || next.missus.resolved) && victor && isAiControlled(victor)) {
        next = reduce(next, {type: 'CONTINUE_AFTER_MISSUS'});
        continue;
      }
      return next;
    }
    if (next.phaseStep === 'netEscape' && next.netEscape) {
      if (next.netEscape.handoff || next.plotting?.stage === 'netEscapeHandoff') {
        if (!shouldSkipHandoff(next)) {
          return next;
        }
        next = acknowledgeNetEscapeHandoff(next);
        continue;
      }
      const currentId = next.netEscape.currentGladiatorId;
      const currentActor = currentId
        ? next.gladiators.find((gladiator) => gladiator.id === currentId)
        : null;
      const pendingId = (next.playMode === 'hotseat' || next.playMode === 'solo') && currentActor
        ? (isAiControlled(currentActor) ? currentId : null)
        : next.netEscape.stage === 'drag'
          ? Object.keys(next.netEscape.drag ?? {}).find((id) => {
            const actor = next.gladiators.find((gladiator) => gladiator.id === id);
            return actor && isAiControlled(actor) && !next.netEscape.drag[id]?.locked;
          })
          : (next.gladiators ?? []).find((gladiator) =>
            gladiator.ensnared && isAiControlled(gladiator) && !next.netEscape.locked?.[gladiator.id],
          )?.id;
      if (!pendingId) {
        return next;
      }
      next = commitAiNetEscape(next, pendingId);
      continue;
    }
    if (isSecretPlayMode(next) && (next.plotting?.stage === 'handoff' || next.plotting?.stage === 'netEscapeHandoff' || next.combat?.stage === 'handoff' || next.netEscape?.handoff)) {
      if (!shouldSkipHandoff(next)) {
        return next;
      }
      next = next.netEscape?.handoff || next.plotting?.stage === 'netEscapeHandoff'
        ? acknowledgeNetEscapeHandoff(next)
        : next.combat?.stage === 'handoff'
          ? acknowledgeCombatHandoff(next)
          : acknowledgeHandoff(next);
      continue;
    }

    if (isSecretPlayMode(next) && next.plotting?.stage === 'plotting') {
      const actorId = next.plotting.currentGladiatorId;
      const actor = next.gladiators.find((gladiator) => gladiator.id === actorId);
      if (!actor || !isAiControlled(actor)) {
        return next;
      }
      next = commitAiTurnPlot(next, actorId, options);
      continue;
    }

    if (next.phaseStep === 'combat' && next.combat && !next.combat.revealed && next.combat.stage !== 'resolved') {
      const actorId = next.combat.currentGladiatorId;
      const actor = next.gladiators.find((gladiator) => gladiator.id === actorId);
      if (!actor || !isAiControlled(actor)) {
        return next;
      }
      next = commitAiCombatAllocation(next, actorId, options);
      continue;
    }

    if (next.phaseStep === 'combat' && next.combat?.stage === 'resolved') {
      const pendingAi = (next.gladiators ?? []).find((gladiator) =>
        isAiControlled(gladiator)
        && gladiator.alive !== false
        && !gladiator.leftArena
        && !(next.aiActionsTaken?.[gladiator.id]?.turn === next.turn
          && next.aiActionsTaken?.[gladiator.id]?.phase === next.phase),
      );
      if (!pendingAi) {
        return next;
      }
      const acted = commitAiCombatAction(next, pendingAi.id, options);
      next = acted;
      next.aiActionsTaken = {
        ...(next.aiActionsTaken ?? {}),
        [pendingAi.id]: {turn: next.turn, phase: next.phase},
      };
      continue;
    }

    return next;
  }
  return next;
};

export const lastAiSummary = (state) => {
  const entries = [...(state.log ?? [])].reverse();
  const plotted = entries.find((entry) => entry.type === 'aiTurnPlotted');
  const allocated = entries.find((entry) => entry.type === 'aiCombatAllocated');
  const action = entries.find((entry) => entry.type === 'aiCombatAction');
  return {plotted, allocated, action};
};
