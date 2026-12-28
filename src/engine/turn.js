import {movement} from '../data/index.js';
import {
  MAP_RADIUS,
  ORIGIN,
  cube,
  cubeAdd,
  cubeDistance,
  cubeRound,
  isOnPrintedMap,
} from './hex.js';
import {validateOrder, remainingAllowance} from './legality.js';
import {resolveKicks, resolveRecoveries, clearRecoveredWeaponFlags} from './equipment.js';
import {applyEnduranceAtTurnStart, markAllowanceExceeded, maxPhasesThisTurn} from './endurance.js';
import {executeOrderOnGladiator, findGladiator, poseAtKick, previewOrderGeometry} from './movement.js';
import {parseOrder} from './orders.js';
import {createSeededRng, rollDice} from './rng.js';
import {
  applyStationaryStops,
  buildMovementTrace,
  checkVoluntaryBackwardStumble,
  resolveCollisions,
} from './collision.js';
import {beginCombatPhase, finishCombatAndAdvance, resumeExistingCombat} from './combat.js';
import {
  applyLimpAtTurnStart,
  applySeveredArteries,
  evaluateMatchEnd,
  markStunAtMovementStart,
  recoverStun,
  stumbleCriticalForcesStumble,
} from './damage.js';
import {cubeEquals} from './hex.js';
import {isActiveFighter} from './teams.js';
import {
  acknowledgeMissusVerdict,
  assertMomentOfTruthResolved,
  beginMomentOfTruth,
  isAdvancedGame,
  maybeBeginMomentOfTruth,
  takeNextProneCollision,
} from './missus.js';
import {allocateDroppedItemId} from './droppedItems.js';
import {
  beginNetEscapeWindow,
  clearPhaseNetFlags,
  defaultResolveNetEscape,
  needsNetEscapeWindow,
  resolvePendingNetAttacks,
} from './net.js';
import {
  consumeHeldShield,
  consumeHeldWeapon,
  heldShieldItem,
  heldWeaponItem,
  holdsShield,
  holdsWeapon,
} from './possessions.js';

export const PHASES_PER_TURN = movement.phasesPerTurn;
export const PHASE_STEPS = ['plot', 'movement', 'stunRecovery', 'netAttacks', 'netEscape', 'combat'];

const clone = (state) => JSON.parse(JSON.stringify(state));

const rngFromState = (state) => {
  const rng = createSeededRng(state.seed ?? 0);
  if (state.rngState != null) {
    rng.setState(state.rngState);
  }
  return rng;
};

export const emptyTurnPlots = () => ({
  1: null,
  2: null,
  3: null,
  4: null,
  5: null,
  6: null,
  7: null,
  8: null,
});

export const initializeMatchProgress = (state) => {
  const next = state;
  next.turn = next.turn || 1;
  next.phase = next.phase || 1;
  next.phaseStep = next.phaseStep ?? 'plot';
  next.droppedItems = next.droppedItems ?? [];
  next.nextDroppedItemSeq = next.nextDroppedItemSeq ?? 0;
  next.plots = next.plots ?? {};
  next.executed = next.executed ?? {};
  next.pending = next.pending ?? {recoveries: [], kicks: [], netActions: [], collisions: []};
  next.map = next.map ?? {radius: MAP_RADIUS, origin: ORIGIN};
  next.playMode = next.playMode ?? 'sandbox';
  const consciousPlotter = (next.gladiators ?? []).find((gladiator) => (
    gladiator.alive !== false && gladiator.conscious !== false
  ));
  const secretPlay = next.playMode === 'hotseat' || next.playMode === 'solo' || next.playMode === 'online';
  const emptySecretTurn = secretPlay && !consciousPlotter;
  next.plotting = next.plotting ?? {
    stage: emptySecretTurn
      ? 'resolution'
      : next.playMode === 'online'
        ? 'plotting'
        : (secretPlay ? 'handoff' : 'sandbox'),
    currentGladiatorId: (next.playMode === 'hotseat' || next.playMode === 'solo')
      ? (consciousPlotter?.id ?? null)
      : null,
    locked: {},
    revealed: !secretPlay || emptySecretTurn,
    reactionTimeSeconds: null,
  };
  next.gladiators.forEach((gladiator) => {
    gladiator.phasesMovedThisTurn = gladiator.phasesMovedThisTurn ?? 0;
    gladiator.mustStumble = gladiator.mustStumble ?? false;
    gladiator.ensnared = gladiator.ensnared ?? false;
    gladiator.lostMovementPhases = gladiator.lostMovementPhases ?? 0;
    next.plots[gladiator.id] = next.plots[gladiator.id] ?? emptyTurnPlots();
    next.executed[gladiator.id] = next.executed[gladiator.id] ?? emptyTurnPlots();
    if (next.plotting.locked[gladiator.id] == null) {
      next.plotting.locked[gladiator.id] = gladiator.alive === false || gladiator.conscious === false;
    }
  });
  return next;
};

const plottedOrder = (state, gladiatorId) => {
  const phasePlots = state.plots?.[gladiatorId] ?? {};
  return phasePlots[state.phase] ?? phasePlots[String(state.phase)] ?? null;
};

const normalizePlotInput = (orderInput) => {
  if (orderInput == null || orderInput === '') {
    return {notation: '', recover: false};
  }
  if (typeof orderInput === 'string') {
    const order = parseOrder(orderInput);
    return {notation: order.notation, recover: order.family === 'R'};
  }
  const raw = orderInput.notation ?? orderInput.order;
  const notation = raw == null || raw === ''
    ? (orderInput.family || orderInput.standard ? parseOrder(orderInput).notation : '')
    : (typeof raw === 'string' ? raw : parseOrder(raw).notation);
  const order = parseOrder(notation);
  return {
    notation: order.notation,
    recover: Boolean(orderInput.recover) || order.family === 'R',
    recoverItemId: orderInput.recoverItemId ?? null,
    targetId: orderInput.targetId ?? null,
  };
};

const assertHotseatLegacyPlotLocked = (state) => {
  if (state.playMode === 'hotseat' || state.playMode === 'solo' || state.playMode === 'online') {
    throw new Error('Secret turn plots are locked; use the secret plotting actions.');
  }
};

export const plotPhaseOrder = (state, gladiatorId, orderInput) => {
  const next = initializeMatchProgress(clone(state));
  assertHotseatLegacyPlotLocked(next);
  if (next.phaseStep !== 'plot') {
    throw new Error('Phase orders can only be plotted during the plot step.');
  }

  const gladiator = findGladiator(next, gladiatorId);
  const input = normalizePlotInput(orderInput);
  const notation = input.notation;
  const validation = validateOrder(next, gladiator, notation);
  if (!validation.ok) {
    const error = new Error(validation.errors.join(' '));
    error.validation = validation;
    throw error;
  }

  next.plots[gladiatorId][next.phase] = {
    notation: validation.order.notation,
    recover: input.recover || validation.order.family === 'R',
    recoverItemId: (input.recover || validation.order.family === 'R') ? (input.recoverItemId ?? null) : null,
    targetId: validation.order.net === '(TN)' ? (input.targetId ?? null) : null,
    plottedAt: {turn: next.turn, phase: next.phase},
  };
  next.log = [
    ...(next.log ?? []),
    {
      type: 'phaseOrderPlotted',
      gladiatorId,
      turn: next.turn,
      phase: next.phase,
      notation: validation.order.notation,
    },
  ];
  return next;
};

export const clearPhaseOrder = (state, gladiatorId) => {
  const next = initializeMatchProgress(clone(state));
  assertHotseatLegacyPlotLocked(next);
  next.plots[gladiatorId][next.phase] = null;
  return next;
};

const centroidOf = (hexes) => {
  if (hexes.length === 0) {
    return ORIGIN;
  }
  const sum = hexes.reduce(
    (acc, hex) => ({q: acc.q + hex.q, r: acc.r + hex.r, s: acc.s + hex.s}),
    {q: 0, r: 0, s: 0},
  );
  return cubeRound(sum.q / hexes.length, sum.r / hexes.length, sum.s / hexes.length);
};

const collidedIdsAfterMovement = (state, traces) => {
  const ids = new Set();
  const ends = new Map();
  (traces ?? []).forEach((trace) => {
    if (trace?.gladiatorId && trace.end) {
      ends.set(trace.gladiatorId, trace.end);
    }
    if (trace?.stoppedByStationary) {
      ids.add(trace.gladiatorId);
      ids.add(trace.stoppedByStationary);
    }
  });
  const living = (state.gladiators ?? []).filter((gladiator) =>
    isActiveFighter(gladiator) && gladiator.position,
  );
  living.forEach((left, index) => {
    living.slice(index + 1).forEach((right) => {
      const leftHex = ends.get(left.id) ?? left.position;
      const rightHex = ends.get(right.id) ?? right.position;
      if (leftHex && rightHex && cubeEquals(leftHex, rightHex)) {
        ids.add(left.id);
        ids.add(right.id);
      }
    });
  });
  (traces ?? []).forEach((left, index) => {
    (traces ?? []).slice(index + 1).forEach((right) => {
      if (
        left.start && right.start && left.end && right.end
        && cubeEquals(left.end, right.start)
        && cubeEquals(right.end, left.start)
        && !cubeEquals(left.start, right.start)
      ) {
        ids.add(left.gladiatorId);
        ids.add(right.gladiatorId);
      }
    });
  });
  return ids;
};

const translateGladiators = (gladiators, delta) => {
  gladiators.forEach((gladiator) => {
    if (gladiator.position) {
      gladiator.position = cubeAdd(gladiator.position, delta);
    }
  });
};

const translationFitsMap = (positions, delta, radius) =>
  positions.every((hex) => isOnPrintedMap(cubeAdd(hex, delta), radius));

const findFittingTranslation = (positions, radius) => {
  let best = null;
  const search = Math.max(24, radius * 4);

  for (let q = -search; q <= search; q += 1) {
    for (let r = -search; r <= search; r += 1) {
      const delta = {q, r, s: -q - r};
      if (!translationFitsMap(positions, delta, radius)) {
        continue;
      }
      const shift = cubeDistance(delta, ORIGIN);
      const shiftedCentroid = centroidOf(positions.map((hex) => cubeAdd(hex, delta)));
      const centerDistance = cubeDistance(shiftedCentroid, ORIGIN);
      if (
        !best
        || shift < best.shift
        || (shift === best.shift && centerDistance < best.centerDistance)
      ) {
        best = {delta: cube(delta.q, delta.r, delta.s), shift, centerDistance};
      }
    }
  }

  return best?.delta ?? null;
};

export const recenterIfNeeded = (state) => {
  const radius = state.map?.radius ?? MAP_RADIUS;
  const positions = state.gladiators.map((gladiator) => gladiator.position).filter(Boolean);
  if (positions.every((hex) => isOnPrintedMap(hex, radius))) {
    return {shifted: false, delta: ORIGIN};
  }

  const delta = findFittingTranslation(positions, radius);
  if (!delta || (delta.q === 0 && delta.r === 0 && delta.s === 0)) {
    return {shifted: false, delta: ORIGIN};
  }

  translateGladiators(state.gladiators, delta);
  return {shifted: true, delta};
};

const applyStumbleFallCheck = (state, gladiator, rng) => {
  const rolls = rollDice(2, rng);
  const total = rolls[0] + rolls[1] + (gladiator.characteristics?.ag ?? 0);
  const fell = total <= 7;
  state.log.push({
    type: 'stumbleFallCheck',
    gladiatorId: gladiator.id,
    rolls,
    agility: gladiator.characteristics?.ag ?? 0,
    total,
    fell,
    rule: '14.3 / errata 6.3',
  });
  if (fell) {
    gladiator.posture = 'prone';
    gladiator.mustStumble = false;
  }
  return fell;
};

const recordDeferredSpecials = (state, gladiator, order, preview, start) => {
  if (order.family === 'R') {
    state.pending.recoveries.push({
      gladiatorId: gladiator.id,
      rule: '4.321 / 12.6',
    });
  }
  if (order.kick) {
    const kickPose = poseAtKick(
      {position: start?.position ?? gladiator.position, facing: start?.facing ?? gladiator.facing},
      order,
    );
    state.pending.kicks.push({
      gladiatorId: gladiator.id,
      direction: order.kick,
      rule: '4.322 / 12.7',
      writtenActions: order.tokens.length,
      hex: kickPose.position,
      facing: kickPose.facing,
    });
  }
  if (order.net) {
    const plotted = plottedOrder(state, gladiator.id);
    state.pending.netActions.push({
      gladiatorId: gladiator.id,
      action: order.net,
      layHex: order.layHex,
      targetId: order.net === '(TN)' ? (plotted?.targetId ?? null) : null,
      hook: 'M8',
      rule: '4.35 / 17',
    });
  }
  void preview;
};

const assertHotseatPlotsRevealed = (state) => {
  if ((state.playMode === 'hotseat' || state.playMode === 'solo' || state.playMode === 'online') && !state.plotting?.revealed) {
    throw new Error('All living gladiators must lock in secret plots before resolution (4.2, 6.2).');
  }
};

export const executeMovementStep = (state, options = {}) => {
  const next = initializeMatchProgress(clone(state));
  assertMomentOfTruthResolved(next);
  assertHotseatPlotsRevealed(next);
  const rng = rngFromState(next);
  const leftoverProne = [...(next.pending?.proneCollisions ?? [])];
  next.pending = {
    recoveries: [],
    kicks: [],
    netActions: [],
    collisions: [],
    proneCollisions: leftoverProne,
  };
  next.phaseStep = 'movement';
  markStunAtMovementStart(next);
  next.gladiators.forEach((gladiator) => {
    gladiator.startedPhasePosture = gladiator.posture ?? 'standing';
    gladiator.allowedToWriteOrdersThisPhase = gladiator.alive !== false
      && gladiator.conscious !== false
      && !gladiator.leftArena
      && (
        Boolean(gladiator.mustStumble)
        || (gladiator.phasesMovedThisTurn ?? 0) < maxPhasesThisTurn(gladiator)
      );
  });
  if (isAdvancedGame(next) && leftoverProne.length) {
    while (next.status !== 'ended' && next.phaseStep !== 'missus') {
      const first = takeNextProneCollision(next);
      if (!first) {
        break;
      }
      beginMomentOfTruth(next, {...first, resume: 'movement'});
    }
    next.rngState = rng.getState();
    if (next.phaseStep === 'missus' || next.status === 'ended') {
      return next;
    }
  }
  if (isAdvancedGame(next) && maybeBeginMomentOfTruth(next)) {
    next.rngState = rng.getState();
    return next;
  }

  const starts = {};
  next.gladiators.forEach((gladiator) => {
    starts[gladiator.id] = {
      position: gladiator.position,
      facing: gladiator.facing,
      posture: gladiator.posture,
      mustStumble: Boolean(gladiator.mustStumble),
    };
    gladiator.startedPhasePosture = gladiator.startedPhasePosture ?? gladiator.posture ?? 'standing';
    gladiator.collidedThisPhase = false;
  });

  const planned = next.gladiators.map((gladiator) => {
    const plotted = plottedOrder(next, gladiator.id);
    let notation = plotted?.notation ?? '';
    if (gladiator.mustStumble && !notation) {
      notation = 'S';
    }
    if (notation && (gladiator.stumbleCriticals ?? 0) > 0) {
      const preview = previewOrderGeometry(gladiator, notation);
      const leavesHex = preview?.position && !cubeEquals(preview.position, gladiator.position);
      const stumble = stumbleCriticalForcesStumble(gladiator, leavesHex, rng);
      if (stumble.forced) {
        notation = 'S';
        gladiator.mustStumble = true;
        next.log.push({
          type: 'stumbleCritical',
          gladiatorId: gladiator.id,
          rolls: stumble.rolls,
          rule: '9.5 STU',
        });
      }
    }
    const validation = validateOrder(next, gladiator, notation, {allowIllegal: true});
    return {gladiator, notation, validation};
  });

  planned.forEach(({gladiator, validation}) => {
    if (gladiator.posture === 'prone' || gladiator.conscious === false) {
      gladiator.mustStumble = false;
    }
    const voluntaryStumble = validation.ok && validation.order?.family === 'S';
    const stumbling = gladiator.posture !== 'prone'
      && gladiator.conscious !== false
      && (gladiator.mustStumble || voluntaryStumble);
    if (stumbling) {
      const fell = applyStumbleFallCheck(next, gladiator, rng);
      gladiator.fellDuringStumble = fell;
    } else {
      gladiator.fellDuringStumble = false;
    }
  });

  planned.forEach(({gladiator, notation, validation}) => {
    const inactive = gladiator.alive === false || Boolean(gladiator.leftArena) || Boolean(gladiator.appealSitOut);
    const illegal = !inactive && !validation.ok;
    const skipped = inactive || gladiator.fellDuringStumble || illegal || !notation;
    let preview = null;

    if (!skipped) {
      preview = executeOrderOnGladiator(gladiator, notation);
      recordDeferredSpecials(next, gladiator, validation.order, preview, starts[gladiator.id]);
      if (validation.consumesAllowance) {
        gladiator.phasesMovedThisTurn = (gladiator.phasesMovedThisTurn ?? 0) + 1;
        markAllowanceExceeded(gladiator);
      }
    } else if (illegal && notation) {
      next.log.push({
        type: 'illegalOrderTreatedAsNoMovement',
        gladiatorId: gladiator.id,
        notation,
        errors: validation.errors,
        rule: '6.6',
      });
    }

    if (validation.order?.family === 'S' || gladiator.mustStumble) {
      gladiator.mustStumble = false;
    }

    const plotted = plottedOrder(next, gladiator.id);
    next.executed[gladiator.id][next.phase] = {
      notation: skipped ? '' : notation,
      recover: Boolean(!skipped && (plotted?.recover || validation.order?.family === 'R')),
      recoverItemId: skipped ? null : (plotted?.recoverItemId ?? null),
      illegal,
      fellProne: Boolean(gladiator.fellDuringStumble),
      startPosition: starts[gladiator.id]?.position ?? gladiator.position,
      startFacing: starts[gladiator.id]?.facing ?? gladiator.facing,
      path: preview?.path ?? [gladiator.position],
      position: gladiator.position,
      facing: gladiator.facing,
      posture: gladiator.posture,
    };

    if (!inactive) {
      next.log.push({
        type: 'movementExecuted',
        gladiatorId: gladiator.id,
        notation: skipped ? '' : notation,
        position: gladiator.position,
        facing: gladiator.facing,
        path: preview?.path ?? [gladiator.position],
      });
    }
  });

  const traces = next.gladiators.map((gladiator) => {
    const executed = next.executed[gladiator.id][next.phase];
    const trace = buildMovementTrace(gladiator, executed?.notation ?? '', starts[gladiator.id]);
    if (gladiator.fellDuringStumble) {
      trace.stumbling = false;
    }
    return trace;
  });

  // 4.321 recovery, then 4.322 kicking, then 4.33 collision resolution.
  // Same-hex, swap, or 7.3 stationary-stop occupancy counts as collided for the 12.61 +4 DRM.
  const stoppedTraces = applyStationaryStops(traces);
  const collidedBeforeRecovery = collidedIdsAfterMovement(next, stoppedTraces);
  next.pending.collisions = [...collidedBeforeRecovery].map((gladiatorId) => ({
    attackerId: gladiatorId,
    defenderId: gladiatorId,
  }));
  (next.pending.kicks ?? []).forEach((kick) => {
    const trace = stoppedTraces.find((entry) => entry.gladiatorId === kick.gladiatorId);
    if (!trace || !kick.hex) {
      return;
    }
    const reached = (trace.path ?? []).some((hex) => cubeEquals(hex, kick.hex));
    if (!reached) {
      kick.hex = {...trace.end};
      kick.facing = trace.endFacing;
    }
  });
  resolveRecoveries(next, rng, stoppedTraces);
  resolveKicks(next, rng);
  next.pending.collisions = [];

  const collisionChoices = options.collisionChoices ?? next.collisionChoices ?? {};
  const collisionResult = resolveCollisions(
    next,
    traces.filter((trace) => isActiveFighter(findGladiator(next, trace.gladiatorId))),
    rng,
    collisionChoices,
  );
  const collidedIds = new Set(
    (collisionResult.collisions ?? []).flatMap((entry) => [entry.attackerId, entry.defenderId]),
  );
  collisionResult.traces.forEach((trace) => {
    checkVoluntaryBackwardStumble(next, trace, rng);
    const executed = next.executed[trace.gladiatorId][next.phase];
    const gladiator = findGladiator(next, trace.gladiatorId);
    if (gladiator.posture === 'prone' || gladiator.conscious === false) {
      gladiator.mustStumble = false;
    }
    executed.position = gladiator.position;
    executed.facing = gladiator.facing;
    executed.posture = gladiator.posture;
    executed.path = trace.path ?? executed.path;
    gladiator.collidedThisPhase = collidedIds.has(gladiator.id)
      || collidedBeforeRecovery.has(gladiator.id);
  });

  const recenter = recenterIfNeeded(next);
  if (recenter.shifted) {
    next.log.push({
      type: 'mapRecentered',
      delta: recenter.delta,
      rule: '6.7',
      note: 'Dropped items stay in their arena hexes and are not shifted with the gladiators.',
    });
  }

  next.rngState = rng.getState();
  evaluateMatchEnd(next);
  const pendingProne = next.pending?.proneCollisions ?? collisionResult.proneCollisions ?? [];
  if (next.status !== 'ended' && isAdvancedGame(next) && pendingProne.length) {
    while (next.status !== 'ended' && next.phaseStep !== 'missus') {
      const first = takeNextProneCollision(next);
      if (!first) {
        break;
      }
      beginMomentOfTruth(next, first);
    }
    next.rngState = rng.getState();
    if (next.phaseStep === 'missus' || next.status === 'ended') {
      return next;
    }
  }
  next.phaseStep = next.status === 'ended' ? 'plot' : 'stunRecovery';
  return next;
};

export const resolveStunRecoveryHook = (state) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  const rng = rngFromState(next);
  recoverStun(next, rng);
  next.rngState = rng.getState();
  evaluateMatchEnd(next);
  next.phaseStep = 'netAttacks';
  next.log = [
    ...(next.log ?? []),
    {type: 'stunRecoveryHook', hook: 'M5', rule: '4.34 / 11.5'},
  ];
  return next;
};

export const resolveNetAttacksHook = (state) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  const rng = rngFromState(next);
  resolvePendingNetAttacks(next, rng);
  next.rngState = rng.getState();
  next.log = [
    ...(next.log ?? []),
    {type: 'netAttacksHook', hook: 'M8', rule: '4.35', pending: next.pending?.netActions ?? []},
  ];
  if (needsNetEscapeWindow(next)) {
    return beginNetEscapeWindow(next);
  }
  next.phaseStep = 'combat';
  return next;
};

export const continueAfterNetEscape = (state) => {
  const next = clone(state);
  if (next.phaseStep !== 'netEscape') {
    return next;
  }
  const resolved = defaultResolveNetEscape(next);
  if (resolved.phaseStep === 'netEscape') {
    return resolved;
  }
  if (resolved.phaseStep === 'combat' && !resolved.combat) {
    return resolveCombatHook(resolved);
  }
  return resolved;
};

export const resolveCombatHook = (state) => {
  const begun = state.combat && (state.combat.allocations || state.combat.attacks)
    ? resumeExistingCombat(state)
    : beginCombatPhase(state);
  if (begun.missus || begun.state.phaseStep === 'missus') {
    return begun.state;
  }
  if (begun.skipped) {
    return advanceAfterCombat(begun.state);
  }
  return begun.state;
};

const resetHotseatPlotting = (state) => {
  if (state.playMode !== 'hotseat' && state.playMode !== 'solo' && state.playMode !== 'online') {
    return state;
  }
  const locked = {};
  let currentGladiatorId = null;
  state.gladiators.forEach((gladiator) => {
    const living = gladiator.alive !== false && gladiator.conscious !== false;
    locked[gladiator.id] = !living;
    if (!living) {
      state.plots[gladiator.id] = emptyTurnPlots();
    }
    if (living && !currentGladiatorId && state.playMode !== 'online') {
      currentGladiatorId = gladiator.id;
    }
  });
  const noConsciousPlotter = !state.gladiators.some((gladiator) => (
    gladiator.alive !== false && gladiator.conscious !== false
  ));
  state.plotting = {
    stage: noConsciousPlotter
      ? 'resolution'
      : (state.playMode === 'online' ? 'plotting' : 'handoff'),
    currentGladiatorId,
    locked,
    revealed: noConsciousPlotter,
    reactionTimeSeconds: state.plotting?.reactionTimeSeconds ?? null,
  };
  state.log.push({
    type: 'hotseatTurnPlotStarted',
    turn: state.turn,
    playMode: state.playMode,
    rule: '4.2 / 6.1',
  });
  if (noConsciousPlotter) {
    state.log.push({
      type: 'turnPlotsRevealed',
      turn: state.turn,
      rule: '4.32 / 6.2',
    });
  }
  return state;
};

const advanceAfterCombat = (state) => {
  const next = state;
  applySeveredArteries(next);
  if (next.status === 'ended') {
    next.combat = null;
    return next;
  }
  clearRecoveredWeaponFlags(next);
  if (next.phase >= PHASES_PER_TURN) {
    next.turn += 1;
    next.phase = 1;
    next.gladiators.forEach((gladiator) => {
      gladiator.phasesMovedThisTurn = 0;
      next.plots[gladiator.id] = emptyTurnPlots();
      next.executed[gladiator.id] = emptyTurnPlots();
    });
    next.log.push({type: 'turnAdvanced', turn: next.turn});
    applyLimpAtTurnStart(next);
    const rng = rngFromState(next);
    applyEnduranceAtTurnStart(next, rng);
    next.rngState = rng.getState();
    resetHotseatPlotting(next);
  } else {
    next.phase += 1;
    next.log.push({type: 'phaseAdvanced', turn: next.turn, phase: next.phase});
  }
  next.phaseStep = 'plot';
  next.pending = {
    recoveries: [],
    kicks: [],
    netActions: [],
    collisions: [],
    proneCollisions: next.pending?.proneCollisions ?? [],
  };
  next.combat = null;
  next.netEscape = null;
  next.gladiators.forEach((gladiator) => {
    gladiator.appealSitOut = false;
  });
  clearPhaseNetFlags(next);
  return next;
};

export const advancePhaseStep = (state) => {
  const current = initializeMatchProgress(clone(state));
  assertMomentOfTruthResolved(current);
  assertHotseatPlotsRevealed(current);
  switch (current.phaseStep) {
    case 'plot':
      return executeMovementStep(current);
    case 'movement':
    case 'stunRecovery':
      return resolveStunRecoveryHook(current);
    case 'netAttacks':
      return resolveNetAttacksHook(current);
    case 'netEscape':
      return continueAfterNetEscape(current);
    case 'combat':
      if (!current.combat) {
        return resolveCombatHook(current);
      }
      if (current.combat.stage !== 'resolved') {
        return current;
      }
      return finishCombatAndAdvance(current, advanceAfterCombat);
    case 'missus': {
      let next = current;
      if (next.missus?.stage === 'choice' || next.missus?.stage === 'appeal') {
        return next;
      }
      if (next.missus?.stage === 'verdict' && !next.missus.resolved) {
        next = acknowledgeMissusVerdict(next);
      }
      if (next.status === 'ended') {
        next.missus = next.missus ? {...next.missus, resolved: true} : null;
        return next;
      }
      next.missus = null;
      if (next.combat && next.combat.stage !== 'resolved') {
        next.phaseStep = 'combat';
        return next;
      }
      return advanceAfterCombat(next);
    }
    default:
      return executeMovementStep(current);
  }
};

export const advancePhase = (state, options = {}) => {
  let next = initializeMatchProgress(clone(state));
  if (next.status === 'ended') {
    return next;
  }
  assertMomentOfTruthResolved(next);
  if (next.phaseStep === 'missus') {
    return advancePhaseStep(next);
  }
  assertHotseatPlotsRevealed(next);
  if (next.phaseStep === 'plot' || !next.phaseStep) {
    next = executeMovementStep(next, options);
  }
  if (next.status === 'ended' || next.phaseStep === 'missus') {
    return next;
  }
  if (next.phaseStep === 'stunRecovery') {
    next = resolveStunRecoveryHook(next);
  }
  if (next.phaseStep === 'netAttacks') {
    next = resolveNetAttacksHook(next);
  }
  if (next.phaseStep === 'netEscape') {
    if (options.autoNetEscape) {
      next = continueAfterNetEscape(next);
    } else {
      return next;
    }
  }
  if (next.phaseStep === 'combat') {
    if (next.combat && next.combat.stage !== 'resolved') {
      return next;
    }
    if (next.combat?.stage === 'resolved') {
      return finishCombatAndAdvance(next, advanceAfterCombat);
    }
    next = resolveCombatHook(next);
  }
  return next;
};

export const dropItem = (state, item) => {
  const next = initializeMatchProgress(clone(state));
  assertMomentOfTruthResolved(next);
  const owner = item.ownerId ? findGladiator(next, item.ownerId) : null;
  const position = item.position ?? owner?.position;
  next.droppedItems.push({
    id: item.id ?? allocateDroppedItemId(next),
    kind: item.kind,
    position,
    ownerId: item.ownerId ?? null,
    weaponKind: item.kind === 'weapon' ? (item.weaponKind ?? heldWeaponItem(owner)?.kind ?? 'sword') : undefined,
    damaged: item.kind === 'weapon' ? Boolean(item.damaged ?? heldWeaponItem(owner)?.damaged) : undefined,
    broken: item.kind === 'weapon' ? Boolean(item.broken ?? heldWeaponItem(owner)?.broken) : undefined,
    ruined: item.kind === 'shield' ? Boolean(item.ruined ?? heldShieldItem(owner)?.ruined) : false,
    shieldSize: item.kind === 'shield' ? (item.shieldSize ?? heldShieldItem(owner)?.size ?? null) : undefined,
    shieldIntegrity: item.kind === 'shield' ? (item.shieldIntegrity ?? heldShieldItem(owner)?.integrity ?? 0) : undefined,
    shieldChecked: item.kind === 'shield' ? (item.shieldChecked ?? heldShieldItem(owner)?.checked ?? 0) : undefined,
  });

  if (owner && item.kind === 'weapon' && holdsWeapon(owner)) {
    consumeHeldWeapon(owner);
  }
  if (owner && item.kind === 'shield' && holdsShield(owner)) {
    consumeHeldShield(owner);
  }
  if (owner && item.kind === 'net') {
    owner.net = {...owner.net, held: false, dropped: true};
  }

  next.log = [
    ...(next.log ?? []),
    {type: 'itemDropped', kind: item.kind, position, ownerId: item.ownerId ?? null},
  ];
  return next;
};

export {remainingAllowance, previewOrderGeometry};
