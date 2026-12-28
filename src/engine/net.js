import {netAttacks} from '../data/index.js';
import {armCfLoss, legCfLoss} from './damage.js';
import {
  combatFrontHexes,
  holdsNet,
  isInCombatFront,
  layNetHex,
  netSwingHexesLeftToRight,
} from './frontage.js';
import {cubeDistance, cubeEquals, neighborInDirection} from './hex.js';
import {parseOrder} from './orders.js';
import {positionalAdvantageForAttack} from './positional.js';
import {createSeededRng, rollDice, rolld6} from './rng.js';
import {lookupCrt} from './tables.js';
import {allocateDroppedItemId, removeDroppedItem} from './droppedItems.js';
import {handsInUse} from './equipment.js';
import {assertMomentOfTruthResolved, beginMomentOfTruth} from './missus.js';
import {holdsShield, holdsWeapon} from './possessions.js';
import {executedOrderIsStumble} from './allocation.js';
import {areEnemies} from './teams.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

const isPassTheDevicePlayMode = (state) =>
  state?.playMode === 'hotseat' || state?.playMode === 'solo';

const rngFromState = (state) => {
  const rng = createSeededRng(state.seed ?? 0);
  if (state.rngState != null) {
    rng.setState(state.rngState);
  }
  return rng;
};

const findGladiator = (state, id) => state.gladiators.find((gladiator) => gladiator.id === id);

export const NET_COSTS = {TN: 6, SN: 4, LN: 2, '(TN)': 6, '(SN)': 4};

export const phaseIndex = (turn, phase) => ((Number(turn) || 1) - 1) * 8 + (Number(phase) || 1);

export const holdsUsableNet = (gladiator) => holdsNet(gladiator);

export const netActionKind = (token) => {
  if (!token) {
    return null;
  }
  if (token === '(TN)' || token === 'TN') {
    return 'TN';
  }
  if (token === '(SN)' || token === 'SN') {
    return 'SN';
  }
  if (token === '(RN)' || token === 'RN') {
    return 'RN';
  }
  if (String(token).startsWith('(LN') || token === 'LN') {
    return 'LN';
  }
  return null;
};

export const netCostFor = (kind) => {
  if (kind === 'TN') {
    return 6;
  }
  if (kind === 'SN') {
    return 4;
  }
  if (kind === 'LN') {
    return 2;
  }
  return 0;
};

const executedFor = (state, gladiatorId) =>
  state.executed?.[gladiatorId]?.[state.phase]
  ?? state.executed?.[gladiatorId]?.[String(state.phase)]
  ?? null;

const orderFor = (state, gladiatorId) => parseOrder(executedFor(state, gladiatorId)?.notation ?? '');

export const wroteRepelNet = (state, gladiatorId) => orderFor(state, gladiatorId).net === '(RN)';

const hexesMoved = (order) => {
  if (!order || order.empty) {
    return 0;
  }
  if (order.family === 'C') {
    return 3;
  }
  if (['F', 'B', 'SFL', 'SFR', 'SBL', 'SBR'].includes(order.family)) {
    return order.quick ? 2 : 1;
  }
  if (order.family === 'RO') {
    return order.quick ? 2 : 1;
  }
  return 0;
};

const resolvedHexesMoved = (order, executed) => {
  if (Array.isArray(executed?.path) && executed.path.length > 0) {
    return Math.max(0, executed.path.length - 1);
  }
  return hexesMoved(order);
};

const movedBackwardHexes = (order, executed) => {
  if (['B', 'SBL', 'SBR'].includes(order.family)) {
    return resolvedHexesMoved(order, executed);
  }
  return 0;
};

const movedDirectBackwardHexes = (order, executed) =>
  (order.family === 'B' ? resolvedHexesMoved(order, executed) : 0);

const sidesteppedHexes = (order, executed) =>
  (['SFL', 'SFR', 'SBL', 'SBR'].includes(order.family) ? resolvedHexesMoved(order, executed) : 0);

const sidesteppedBackwardHexes = (order, executed) =>
  (['SBL', 'SBR'].includes(order.family) ? resolvedHexesMoved(order, executed) : 0);

const sidesteppedForwardHexes = (order, executed) =>
  (['SFL', 'SFR'].includes(order.family) ? resolvedHexesMoved(order, executed) : 0);

const movedForwardHexes = (order, executed) => {
  if (order.family === 'F' || order.family === 'C') {
    return resolvedHexesMoved(order, executed);
  }
  return 0;
};

const facingChanges = (order, executed) => {
  const tokens = order.tokens ?? [];
  const standardIndex = tokens.findIndex((token) => token === order.standard);
  const turnsAfter = tokens.filter((token, index) =>
    (token === '(L)' || token === '(R)') && (standardIndex < 0 || index > standardIndex),
  ).length;
  if (!leftStartingHex(executed)) {
    return (order.turns ?? []).length || turnsAfter;
  }
  return turnsAfter;
};

const leftStartingHex = (executed) => {
  if (!executed?.startPosition || !executed?.position) {
    return Boolean(executed?.notation);
  }
  return !cubeEquals(executed.startPosition, executed.position);
};

const pathEnteredHex = (executed, hex) => {
  const path = executed?.path ?? [];
  return path.some((entry) => cubeEquals(entry, hex));
};

export const netLockActive = (gladiator, turn, phase) => {
  const until = gladiator?.netLockUntilIndex ?? 0;
  return until > 0 && phaseIndex(turn, phase) < until;
};

export const canPlotNetAttack = (state, gladiator, kind) => {
  const errors = [];
  if (!holdsUsableNet(gladiator) && gladiator.type !== 'retiarius') {
    errors.push('A net attack requires a held net (17.1, 17.9).');
  }
  if (!holdsUsableNet(gladiator)) {
    errors.push('The net must be held to make a net attack (17.1).');
  }
  if (gladiator.ensnared) {
    errors.push('An ensnared gladiator may not plot special actions (17.355).');
  }
  if (netLockActive(gladiator, state.turn, state.phase)) {
    errors.push('A recent toss or swing prohibits any net attack this phase (17.31, 17.41, 17.51).');
  }
  const available = Math.max(0, (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0) - (gladiator.netCfSpent ?? 0));
  const cost = netCostFor(kind);
  if (kind !== 'RN' && available < cost) {
    errors.push(`A ${kind} net attack requires ${cost} remaining CFs (17.2, 17.7).`);
  }
  if (gladiator.type !== 'retiarius' && holdsUsableNet(gladiator)) {
    const bothHands = holdsWeapon(gladiator) && holdsShield(gladiator);
    if (bothHands) {
      errors.push('A non-Retiarius may use a net only without both a shield and another weapon (17.9).');
    }
  }
  return {ok: errors.length === 0, errors, cost};
};

const pushModifier = (modifiers, drm, reason) => {
  if (drm) {
    modifiers.push({drm, reason});
  }
};

export const netAttackModifiers = (state, attacker, target, kind) => {
  const modifiers = [];
  const executed = executedFor(state, target.id);
  const order = parseOrder(executed?.notation ?? '');
  const distance = cubeDistance(attacker.position, target.position);
  const engagement = (state.combat?.engagements ?? []).find((entry) =>
    entry.gladiatorIds?.includes(attacker.id) && entry.gladiatorIds?.includes(target.id),
  );
  const pa = positionalAdvantageForAttack(attacker, target, {
    attackerRotated: Boolean(engagement?.rotated?.[attacker.id] ?? state.combat?.rotated?.[attacker.id]),
    defenderFacing: engagement?.preRotationFacing?.[target.id] ?? target.facing,
    stumbling: executedOrderIsStumble(executed),
    rolling: Boolean(executed?.notation?.startsWith('RO')),
  });
  pushModifier(modifiers, pa.total, 'positional advantage 8.2');
  pushModifier(modifiers, -2 * armCfLoss(attacker), 'Retiarius arm CF loss');
  pushModifier(modifiers, (kind === 'TN' ? 1 : 2) * legCfLoss(target), 'target leg CF loss');
  if (kind === 'TN') {
    if (distance === 1) {
      pushModifier(modifiers, 2, 'target adjacent');
    } else if (distance === 2) {
      pushModifier(modifiers, 1, 'target two hexes away');
    }
    if (target.posture === 'kneeling') {
      pushModifier(modifiers, 4, 'target kneeling');
    }
    pushModifier(modifiers, movedBackwardHexes(order, executed), 'target moved backwards');
    if (!leftStartingHex(executed)) {
      pushModifier(modifiers, 2, 'target did not leave hex');
    }
  }
  if (kind === 'SN') {
    if (distance === 1) {
      pushModifier(modifiers, -2, 'target adjacent');
    }
    pushModifier(modifiers, 3 * movedBackwardHexes(order, executed), 'target moved backwards');
    pushModifier(modifiers, 2 * sidesteppedHexes(order, executed), 'target sidestepped');
    pushModifier(modifiers, 2 * facingChanges(order, executed), 'target changed facing');
    pushModifier(modifiers, movedForwardHexes(order, executed), 'target moved forwards');
  }
  if (kind === 'LN') {
    pushModifier(modifiers, 5 * movedDirectBackwardHexes(order, executed), 'moved directly backward');
    pushModifier(modifiers, 4 * sidesteppedBackwardHexes(order, executed), 'sidestepped backward');
    pushModifier(modifiers, 2 * sidesteppedForwardHexes(order, executed), 'sidestepped forward');
    pushModifier(modifiers, movedForwardHexes(order, executed), 'moved directly forward');
  }
  if (wroteRepelNet(state, target.id)) {
    pushModifier(modifiers, -6, 'written PN / (RN) Repel Net');
  }
  if (target.type === 'heavy') {
    pushModifier(modifiers, 1, 'target heavy');
  }
  if (target.type === 'light') {
    pushModifier(modifiers, -1, 'target light');
  }
  pushModifier(modifiers, (attacker.nf ?? 0) - (target.nf ?? 0), 'net defense difference');
  if (attacker.type !== 'retiarius') {
    pushModifier(modifiers, -2, 'non-Retiarius net use 17.9');
  }
  return modifiers;
};

const tossOpponentsInFront = (state, attacker, range) => {
  const opponents = (state.gladiators ?? []).filter((gladiator) =>
    gladiator.id !== attacker.id
    && areEnemies(state, attacker, gladiator)
    && gladiator.alive !== false
    && !gladiator.leftArena
    && !gladiator.appealSitOut
    && gladiator.position,
  );
  const inFront = opponents.filter((target) => isInCombatFront(attacker, target, range));
  inFront.sort((left, right) =>
    cubeDistance(attacker.position, left.position) - cubeDistance(attacker.position, right.position),
  );
  return inFront;
};

const firstOpponentInFront = (state, attacker, range) =>
  tossOpponentsInFront(state, attacker, range)[0] ?? null;

const chosenTossTarget = (state, attacker, targetId) => {
  if (!targetId) {
    return firstOpponentInFront(state, attacker, 3);
  }
  return tossOpponentsInFront(state, attacker, 3).find((target) => target.id === targetId) ?? null;
};

const swingTarget = (state, attacker) => {
  const hexes = netSwingHexesLeftToRight(attacker);
  for (const hex of hexes) {
    const occupant = (state.gladiators ?? []).find((gladiator) =>
      gladiator.alive !== false
      && !gladiator.leftArena
      && !gladiator.appealSitOut
      && gladiator.position
      && cubeEquals(gladiator.position, hex),
    );
    if (occupant) {
      return occupant;
    }
  }
  return null;
};

const layOrigin = (state, attacker) => {
  const executed = executedFor(state, attacker.id);
  const position = executed?.startPosition ?? attacker.position;
  let facing = executed?.startFacing ?? attacker.facing ?? 0;
  const order = parseOrder(executed?.notation ?? '');
  const standardIndex = order.tokens.findIndex((token) => token === order.standard);
  order.tokens.forEach((token, index) => {
    if (standardIndex >= 0 && index >= standardIndex) {
      return;
    }
    if (token === '(L)') {
      facing = (facing + 5) % 6;
    }
    if (token === '(R)') {
      facing = (facing + 1) % 6;
    }
  });
  return {position, facing};
};

const layTarget = (state, attacker, layNumber) => {
  const origin = layOrigin(state, attacker);
  const hex = layNetHex(origin, layNumber);
  const candidates = (state.gladiators ?? []).filter((gladiator) =>
    gladiator.id !== attacker.id
    && areEnemies(state, attacker, gladiator)
    && gladiator.alive !== false
    && !gladiator.leftArena
    && !gladiator.appealSitOut,
  );
  return candidates.find((target) => {
    const executed = executedFor(state, target.id);
    const start = executed?.startPosition;
    const path = executed?.path ?? [];
    const entered = path.some((entry, index) =>
      cubeEquals(entry, hex) && !(index === 0 && start && cubeEquals(start, hex)),
    );
    if (entered) {
      return true;
    }
    return Boolean(
      start
      && cubeEquals(target.position, hex)
      && !cubeEquals(start, hex),
    );
  }) ?? null;
};

const applyStumbleCheck = (state, gladiator, rng, rule) => {
  const die = rolld6(rng);
  const total = die - (gladiator.stun ?? 0);
  const stumbled = total <= 0;
  if (stumbled) {
    gladiator.mustStumble = true;
  }
  state.log.push({
    type: 'netStumbleCheck',
    gladiatorId: gladiator.id,
    die,
    total,
    stumbled,
    rule,
  });
  return stumbled;
};

const applyAutomaticStumble = (state, gladiator, rule) => {
  gladiator.mustStumble = true;
  state.log.push({
    type: 'netStumble',
    gladiatorId: gladiator.id,
    stumbled: true,
    fell: false,
    rule,
  });
  return {fell: false, stumbled: true};
};

const dropNetAt = (state, owner, position, extra = {}) => {
  state.droppedItems = state.droppedItems ?? [];
  const item = {
    id: allocateDroppedItemId(state),
    kind: 'net',
    position: {q: position.q, r: position.r, s: position.s},
    ownerId: extra.ownerId ?? owner?.id ?? null,
    grabbed: Boolean(extra.grabbed),
    noKick: Boolean(extra.noKick),
  };
  state.droppedItems.push(item);
  if (owner?.net) {
    owner.net = {...owner.net, held: false, dropped: true};
  }
  return item;
};

const netProvenance = (net, ownerId) => ({
  grabbed: Boolean(net?.grabbed),
  ownerId: net?.ownerId ?? ownerId ?? null,
});

const retrieveNet = (attacker) => {
  attacker.net = {
    held: true,
    dropped: false,
    ...netProvenance(attacker.net, attacker.id),
  };
};

const lockNet = (attacker, state, kind) => {
  const index = phaseIndex(state.turn, state.phase);
  if (kind === 'TN') {
    attacker.netLockUntilIndex = index + 3;
    attacker.lastNetToss = {turn: state.turn, phase: state.phase};
  } else if (kind === 'SN') {
    attacker.netLockUntilIndex = Math.max(attacker.netLockUntilIndex ?? 0, index + 2);
    attacker.lastNetSwing = {turn: state.turn, phase: state.phase};
  }
};

const resolveGrabbedNet = (state, attacker, target, rng) => {
  const attackerDie = rolld6(rng);
  const targetDie = rolld6(rng);
  const attackerTotal = attackerDie + (attacker.characteristics?.st ?? 0);
  const targetTotal = targetDie + (target.characteristics?.st ?? 0);
  const targetWins = targetTotal > attackerTotal;
  state.log.push({
    type: 'netGrabbed',
    attackerId: attacker.id,
    targetId: target.id,
    attackerDie,
    targetDie,
    attackerTotal,
    targetTotal,
    controllerId: targetWins ? target.id : attacker.id,
    rule: '17.6',
  });
  if (!targetWins) {
    retrieveNet(attacker);
    return {controllerId: attacker.id};
  }
  attacker.net = {held: false, dropped: true};
  if (handsInUse(target) < 2) {
    target.net = {held: true, dropped: false, grabbed: true, ownerId: attacker.id};
    state.pending = state.pending ?? {};
    state.pending.grabbedNet = {
      holderId: target.id,
      ownerId: attacker.id,
    };
  } else {
    dropNetAt(state, attacker, target.position, {grabbed: true, noKick: true, ownerId: attacker.id});
  }
  return {controllerId: target.id};
};

const resolveNetCrt = (state, attacker, target, kind, rng) => {
  const modifiers = netAttackModifiers(state, attacker, target, kind);
  const drmTotal = modifiers.reduce((sum, entry) => sum + entry.drm, 0);
  const defenderCf = target?.cf?.current ?? 0;
  const negativeCfBonus = defenderCf < 0 ? Math.abs(defenderCf) : 0;
  const rolls = rollDice(3, rng);
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const modifiedRoll = dice + drmTotal + negativeCfBonus;
  const result = lookupCrt(Math.floor(modifiedRoll), 0);
  const engagement = (state.combat?.engagements ?? []).find((entry) =>
    entry.gladiatorIds?.includes(attacker.id) && entry.gladiatorIds?.includes(target?.id),
  );
  const event = {
    type: 'netAttackResolved',
    attackerId: attacker.id,
    targetId: target?.id ?? null,
    kind,
    rolls,
    dice,
    modifiers,
    drmTotal,
    negativeCfBonus,
    attackerRotated: Boolean(engagement?.rotated?.[attacker.id] ?? state.combat?.rotated?.[attacker.id]),
    modifiedRoll,
    column: 0,
    result,
    pnApplied: modifiers.some((entry) => entry.reason.includes('PN')),
    rule: kind === 'TN' ? '17.33 / 17.34' : kind === 'SN' ? '17.44 / 17.45' : '17.54 / 17.55',
  };
  state.log.push(event);
  return event;
};

const applyTossResult = (state, attacker, target, event, rng) => {
  if (!target) {
    return;
  }
  if (String(event.result).startsWith('H')) {
    target.ensnared = true;
    target.ensnaredBy = attacker.id;
    target.cannotAttackThisPhase = true;
    target.netLoss = 0;
    target.netFree = 0;
    state.log.push({
      type: 'gladiatorEnsnared',
      gladiatorId: target.id,
      attackerId: attacker.id,
      rule: '17.35',
    });
    return;
  }
  if (event.result === 'P' || event.result === 'P*') {
    applyStumbleCheck(state, target, rng, '17.33 / 14.1');
  }
};

const applySwingOrLayResult = (state, target, event, rng, kind) => {
  if (!target) {
    return;
  }
  if (kind === 'SN' && (target.posture === 'kneeling' || target.posture === 'prone')) {
    state.log.push({
      type: 'netSwingIneffective',
      targetId: target.id,
      rule: '17.43',
    });
    return;
  }
  if (String(event.result).startsWith('H')) {
    applyAutomaticStumble(state, target, kind === 'SN' ? '17.44 / 14.3' : '17.54 / 14.3');
    return;
  }
  if (event.result === 'P' || event.result === 'P*') {
    applyStumbleCheck(state, target, rng, `${kind === 'SN' ? '17.44' : '17.54'} / 14.1`);
  }
};

const collidedThisPhase = (state, gladiatorId) =>
  Boolean(state.gladiators.find((gladiator) => gladiator.id === gladiatorId)?.collidedThisPhase)
  || (state.pending?.collisions ?? []).some((entry) =>
    entry.attackerId === gladiatorId || entry.defenderId === gladiatorId,
  );

export const resolvePendingNetAttacks = (state, rng) => {
  const results = [];
  (state.pending?.netActions ?? []).forEach((pending) => {
    const attacker = findGladiator(state, pending.gladiatorId);
    if (!attacker || attacker.alive === false) {
      return;
    }
    const kind = netActionKind(pending.action);
    if (kind === 'RN' || !kind) {
      return;
    }
    if (collidedThisPhase(state, attacker.id)) {
      state.log.push({
        type: 'netAttackCancelled',
        gladiatorId: attacker.id,
        kind,
        reason: 'collision',
        rule: '17.8',
      });
      return;
    }
    const legality = canPlotNetAttack(state, attacker, kind);
    if (!legality.ok) {
      state.log.push({
        type: 'netAttackCancelled',
        gladiatorId: attacker.id,
        kind,
        errors: legality.errors,
        rule: '17.2 / 17.7',
      });
      return;
    }
    attacker.netCfSpent = (attacker.netCfSpent ?? 0) + legality.cost;
    attacker.netCfSpentMatch = (attacker.netCfSpentMatch ?? 0) + legality.cost;
    attacker.net = {held: false, dropped: false, ...netProvenance(attacker.net, attacker.id)};
    lockNet(attacker, state, kind);

    let target = null;
    if (kind === 'TN') {
      target = chosenTossTarget(state, attacker, pending.targetId);
    } else if (kind === 'SN') {
      target = swingTarget(state, attacker);
    } else if (kind === 'LN') {
      target = layTarget(state, attacker, pending.layHex);
    }

    if (!target) {
      state.log.push({
        type: 'netAttackMissed',
        gladiatorId: attacker.id,
        kind,
        layHex: pending.layHex ?? null,
        rule: kind === 'TN' ? '17.32' : kind === 'SN' ? '17.42' : '17.52',
      });
      retrieveNet(attacker);
      results.push({kind, missed: true});
      return;
    }

    if (kind === 'SN' && (target.posture === 'kneeling' || target.posture === 'prone')) {
      state.log.push({
        type: 'netSwingIneffective',
        targetId: target.id,
        rule: '17.43',
      });
      retrieveNet(attacker);
      results.push({kind, ineffective: true, targetId: target.id});
      return;
    }

    const event = resolveNetCrt(state, attacker, target, kind, rng);
    if (event.result === 'M') {
      resolveGrabbedNet(state, attacker, target, rng);
    } else {
      if (kind === 'TN') {
        applyTossResult(state, attacker, target, event, rng);
      } else {
        applySwingOrLayResult(state, target, event, rng, kind);
      }
      retrieveNet(attacker);
    }
    results.push(event);
  });
  return results;
};

const ensnaredGladiators = (state) =>
  (state.gladiators ?? []).filter((gladiator) =>
    gladiator.ensnared && gladiator.alive !== false && !gladiator.leftArena && !gladiator.appealSitOut,
  );

export const needsNetEscapeWindow = (state) => ensnaredGladiators(state).length > 0;

const pendingNetEscapeActorIds = (state) => {
  if (state.netEscape?.stage === 'drag') {
    return Object.keys(state.netEscape.drag ?? {}).filter((id) => !state.netEscape.drag[id]?.locked);
  }
  return ensnaredGladiators(state)
    .filter((gladiator) => !state.netEscape?.locked?.[gladiator.id])
    .map((gladiator) => gladiator.id);
};

const startNetEscapeAllocationTurn = (state) => {
  const actorId = pendingNetEscapeActorIds(state)[0] ?? null;
  state.netEscape.currentGladiatorId = actorId;
  state.plotting = {
    ...(state.plotting ?? {}),
    currentGladiatorId: actorId,
  };
  if (isPassTheDevicePlayMode(state) && actorId) {
    state.netEscape.handoff = true;
    state.plotting.stage = 'netEscapeHandoff';
  } else {
    state.netEscape.handoff = false;
    state.plotting.stage = state.playMode === 'online' ? 'netEscapeAllocating' : (state.plotting.stage ?? 'netEscapeAllocating');
  }
  return state;
};

export const acknowledgeNetEscapeHandoff = (state) => {
  const next = clone(state);
  if (!isPassTheDevicePlayMode(next) || next.phaseStep !== 'netEscape' || !next.netEscape?.handoff) {
    throw new Error('There is no pending net-escape pass-the-device handoff.');
  }
  next.netEscape.handoff = false;
  next.plotting = {
    ...(next.plotting ?? {}),
    stage: 'netEscapeAllocating',
    currentGladiatorId: next.netEscape.currentGladiatorId,
  };
  next.log = [
    ...(next.log ?? []),
    {
      type: 'netEscapeHandoffAcknowledged',
      gladiatorId: next.netEscape.currentGladiatorId,
      turn: next.turn,
      phase: next.phase,
    },
  ];
  return next;
};

const assertNetEscapeAllocationTurn = (state, gladiatorId) => {
  if (isPassTheDevicePlayMode(state) && state.netEscape?.handoff) {
    throw new Error('The current player must acknowledge the pass-the-device handoff first.');
  }
  if (
    isPassTheDevicePlayMode(state)
    && state.netEscape?.currentGladiatorId
    && state.netEscape.currentGladiatorId !== gladiatorId
  ) {
    throw new Error('Only the current net-escape gladiator may lock this choice.');
  }
};

export const beginNetEscapeWindow = (state) => {
  const next = state;
  const trapped = ensnaredGladiators(next);
  if (trapped.length === 0) {
    next.netEscape = null;
    return next;
  }
  next.phaseStep = 'netEscape';
  next.netEscape = {
    stage: 'freeing',
    allocations: {},
    locked: {},
    drag: {},
    revealed: false,
    dragRevealed: false,
    handoff: false,
    currentGladiatorId: null,
  };
  trapped.forEach((gladiator) => {
    next.netEscape.allocations[gladiator.id] = {netFree: 0, locked: false};
    next.netEscape.locked[gladiator.id] = false;
  });
  next.log.push({
    type: 'netEscapeStarted',
    gladiatorIds: trapped.map((gladiator) => gladiator.id),
    rule: '17.351',
  });
  return startNetEscapeAllocationTurn(next);
};

export const allocateNetFree = (state, gladiatorId, netFree) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  if (next.phaseStep !== 'netEscape' || !next.netEscape) {
    throw new Error('Net Free CFs are allocated after net attacks and before combat (17.351).');
  }
  const gladiator = findGladiator(next, gladiatorId);
  if (!gladiator?.ensnared) {
    throw new Error('Only an ensnared gladiator allocates Net Free CFs (17.351).');
  }
  assertNetEscapeAllocationTurn(next, gladiatorId);
  if (next.netEscape.stage !== 'freeing') {
    throw new Error('Net Free CFs may be locked only during the freeing stage (17.351).');
  }
  if (next.netEscape.locked?.[gladiatorId]) {
    throw new Error('This gladiator has already locked a Net Free allocation.');
  }
  const amount = Math.max(0, Math.floor(Number(netFree) || 0));
  const available = Math.max(
    0,
    (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0) - (gladiator.netCfSpent ?? 0),
  );
  if (amount > available) {
    throw new Error(`Net Free CFs ${amount} exceed available CFs ${available} (17.351).`);
  }
  next.netEscape.allocations[gladiatorId] = {netFree: amount, locked: false};
  next.log = [
    ...(next.log ?? []),
    {type: 'netFreeAllocated', gladiatorId, netFree: amount, rule: '17.351'},
  ];
  return next;
};

const adjacentArmedOpponent = (state, gladiator) =>
  (state.gladiators ?? []).find((other) =>
    other.id !== gladiator.id
    && areEnemies(state, gladiator, other)
    && other.alive !== false
    && !other.leftArena
    && !other.appealSitOut
    && other.conscious !== false
    && holdsWeapon(other)
    && other.position
    && gladiator.position
    && cubeDistance(other.position, gladiator.position) === 1
    && isInCombatFront(other, gladiator, 1),
  ) ?? null;

const resolveOneEscape = (state, gladiator, rng) => {
  if (gladiator.posture === 'prone' && adjacentArmedOpponent(state, gladiator)) {
    state.log.push({
      type: 'netEscapeBlocked',
      gladiatorId: gladiator.id,
      rule: '17.354',
    });
    return {escaped: false, blocked: true};
  }
  const netFree = nextNetFree(state, gladiator.id);
  const rolls = rollDice(3, rng);
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const total = dice - netFree;
  const escaped = total <= 6;
  gladiator.netFree = netFree;
  if (escaped) {
    gladiator.ensnared = false;
    gladiator.cannotAttackThisPhase = true;
    gladiator.netLoss = total > 0 ? total : 0;
  } else {
    gladiator.netLoss = 0;
  }
  state.log.push({
    type: 'netEscapeResolved',
    gladiatorId: gladiator.id,
    rolls,
    dice,
    netFree,
    total,
    escaped,
    netLoss: gladiator.netLoss,
    rule: '17.351',
  });
  return {escaped, total, netFree};
};

const nextNetFree = (state, gladiatorId) =>
  Math.max(0, Number(state.netEscape?.allocations?.[gladiatorId]?.netFree) || 0);

export const lockNetFree = (state, gladiatorId, netFree = null) => {
  let next = clone(state);
  assertMomentOfTruthResolved(next);
  if (netFree != null) {
    next = allocateNetFree(next, gladiatorId, netFree);
  }
  if (next.phaseStep !== 'netEscape' || !next.netEscape) {
    throw new Error('There is no net-escape step.');
  }
  if (next.netEscape.stage !== 'freeing') {
    throw new Error('Net Free CFs may be locked only during the freeing stage (17.351).');
  }
  if (next.netEscape.locked?.[gladiatorId]) {
    throw new Error('This gladiator has already locked a Net Free allocation.');
  }
  assertNetEscapeAllocationTurn(next, gladiatorId);
  next.netEscape.locked[gladiatorId] = true;
  next.netEscape.allocations[gladiatorId] = {
    ...(next.netEscape.allocations[gladiatorId] ?? {netFree: 0}),
    locked: true,
  };
  next.log = [
    ...(next.log ?? []),
    {type: 'netFreeLocked', gladiatorId, rule: '17.351'},
  ];
  const pending = ensnaredGladiators(next).filter((gladiator) => !next.netEscape.locked[gladiator.id]);
  if (pending.length > 0) {
    return startNetEscapeAllocationTurn(next);
  }
  const resolved = resolveNetEscapes(next);
  if (resolved.phaseStep === 'netEscape' && resolved.netEscape?.stage === 'drag') {
    return startNetEscapeAllocationTurn(resolved);
  }
  return resolved;
};

export const resolveNetEscapes = (state) => {
  const next = clone(state);
  const rng = rngFromState(next);
  const failed = [];
  ensnaredGladiators(next).forEach((gladiator) => {
    const result = resolveOneEscape(next, gladiator, rng);
    if (!result.escaped) {
      failed.push(gladiator.id);
    }
  });
  next.rngState = rng.getState();
  if (failed.length === 0) {
    return leaveNetEscapeWindow(next);
  }
  next.netEscape.revealed = true;
  next.netEscape.dragRevealed = false;
  next.netEscape.stage = 'drag';
  next.netEscape.failed = failed;
  next.netEscape.drag = {};
  failed.forEach((id) => {
    const victim = findGladiator(next, id);
    const retiarius = findGladiator(next, victim.ensnaredBy);
    if (retiarius && retiarius.alive !== false && !retiarius.leftArena && !retiarius.appealSitOut) {
      next.netEscape.drag[retiarius.id] = {cf: 0, targetId: id, locked: false};
    }
  });
  next.log.push({
    type: 'netDragWindow',
    failed,
    rule: '17.352',
  });
  if (Object.keys(next.netEscape.drag).length === 0) {
    return leaveNetEscapeWindow(next);
  }
  return next;
};

export const resumeNetEscapeAfterMissus = (state) => {
  if (!needsNetEscapeWindow(state)) {
    return leaveNetEscapeWindow(state);
  }
  state.phaseStep = 'netEscape';
  if (!state.netEscape) {
    return beginNetEscapeWindow(state);
  }
  const trappedIds = new Set(ensnaredGladiators(state).map((gladiator) => gladiator.id));
  Object.keys(state.netEscape.allocations ?? {}).forEach((id) => {
    if (!trappedIds.has(id)) {
      delete state.netEscape.allocations[id];
      delete state.netEscape.locked[id];
    }
  });
  trappedIds.forEach((id) => {
    state.netEscape.allocations[id] = state.netEscape.allocations[id] ?? {netFree: 0, locked: false};
    state.netEscape.locked[id] = Boolean(state.netEscape.locked[id]);
  });
  if (state.netEscape.stage === 'drag') {
    Object.keys(state.netEscape.drag ?? {}).forEach((id) => {
      const retiarius = findGladiator(state, id);
      const targetId = state.netEscape.drag[id]?.targetId;
      if (
        !retiarius
        || retiarius.alive === false
        || retiarius.leftArena
        || retiarius.appealSitOut
        || !trappedIds.has(targetId)
      ) {
        delete state.netEscape.drag[id];
      }
    });
    if (Object.keys(state.netEscape.drag).length === 0) {
      return leaveNetEscapeWindow(state);
    }
    const pendingDrag = Object.values(state.netEscape.drag).filter((entry) => !entry.locked);
    if (pendingDrag.length === 0) {
      state.netEscape.dragRevealed = true;
      return resolveNetDrags(state);
    }
    return startNetEscapeAllocationTurn(state);
  }
  if (pendingNetEscapeActorIds(state).length === 0) {
    const resolved = resolveNetEscapes(state);
    if (resolved.phaseStep === 'netEscape' && resolved.netEscape?.stage === 'drag') {
      return startNetEscapeAllocationTurn(resolved);
    }
    return resolved;
  }
  return startNetEscapeAllocationTurn(state);
};

const momentOfTruthOpen = (state) =>
  Boolean(state.missus) || (state.pending?.momentOfTruthQueue ?? []).length > 0;

const leaveNetEscapeWindow = (state) => {
  state.netEscape = null;
  if (state.phaseStep !== 'missus' || !momentOfTruthOpen(state)) {
    state.phaseStep = 'combat';
  }
  if (state.plotting && state.phaseStep !== 'missus') {
    state.plotting = {
      ...state.plotting,
      stage: 'resolution',
      currentGladiatorId: null,
      revealed: true,
    };
  }
  return state;
};

export const allocateDragCf = (state, gladiatorId, cf) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  if (next.phaseStep !== 'netEscape' || next.netEscape?.stage !== 'drag') {
    throw new Error('Drag CFs are chosen only after a failed net escape (17.352).');
  }
  const retiarius = findGladiator(next, gladiatorId);
  if (!retiarius) {
    throw new Error('Unknown gladiator for drag attempt.');
  }
  if (retiarius.appealSitOut) {
    throw new Error('A sitting-out victor may not drag during the appeal phase (19.24).');
  }
  assertNetEscapeAllocationTurn(next, gladiatorId);
  const available = Math.max(
    0,
    (retiarius.cf?.current ?? 0)
      - (retiarius.stun ?? 0)
      - (retiarius.netCfSpent ?? 0)
      - (retiarius.netFree ?? 0),
  );
  const amount = Math.max(0, Math.floor(Number(cf) || 0));
  if (amount > available) {
    throw new Error(`Drag CFs ${amount} exceed remaining CFs ${available} (17.352).`);
  }
  next.netEscape.drag[gladiatorId] = {
    ...(next.netEscape.drag[gladiatorId] ?? {}),
    cf: amount,
    locked: false,
  };
  next.log = [
    ...(next.log ?? []),
    {type: 'dragCfAllocated', gladiatorId, cf: amount, rule: '17.352'},
  ];
  return next;
};

export const lockDragCf = (state, gladiatorId, cf = null) => {
  let next = cf == null ? clone(state) : allocateDragCf(state, gladiatorId, cf);
  assertMomentOfTruthResolved(next);
  if (next.phaseStep !== 'netEscape' || next.netEscape?.stage !== 'drag') {
    throw new Error('There is no drag step.');
  }
  const retiarius = findGladiator(next, gladiatorId);
  if (retiarius?.appealSitOut) {
    throw new Error('A sitting-out victor may not drag during the appeal phase (19.24).');
  }
  assertNetEscapeAllocationTurn(next, gladiatorId);
  if (next.netEscape.drag[gladiatorId]) {
    next.netEscape.drag[gladiatorId].locked = true;
  }
  next.log = [
    ...(next.log ?? []),
    {type: 'dragCfLocked', gladiatorId, rule: '17.352'},
  ];
  const pending = Object.values(next.netEscape.drag).filter((entry) => !entry.locked);
  if (pending.length > 0) {
    return startNetEscapeAllocationTurn(next);
  }
  if (next.netEscape) {
    next.netEscape.dragRevealed = true;
  }
  return resolveNetDrags(next);
};

export const resolveNetDrags = (state) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  const rng = rngFromState(next);
  Object.entries(next.netEscape?.drag ?? {}).forEach(([retiariusId, entry]) => {
    const retiarius = findGladiator(next, retiariusId);
    const target = findGladiator(next, entry.targetId);
    if (!retiarius || !target || !target.ensnared) {
      return;
    }
    const cf = Math.max(0, Number(entry.cf) || 0);
    retiarius.netCfSpent = (retiarius.netCfSpent ?? 0) + cf;
    const rolls = rollDice(3, rng);
    const dice = rolls.reduce((sum, value) => sum + value, 0);
    const total = dice + (retiarius.characteristics?.st ?? 0) + cf;
    const dragged = total >= 19;
    if (dragged) {
      target.posture = 'prone';
    }
    next.log.push({
      type: 'netDragResolved',
      gladiatorId: retiarius.id,
      targetId: target.id,
      rolls,
      dice,
      cf,
      total,
      dragged,
      rule: '17.352',
    });
    const unusedCf = Math.max(0, (retiarius.cf?.current ?? 0) - (retiarius.stun ?? 0) - (retiarius.netCfSpent ?? 0) - (retiarius.netFree ?? 0));
    next.rngState = rng.getState();
    if (
      dragged
      && cubeDistance(retiarius.position, target.position) === 1
      && isInCombatFront(retiarius, target, 1)
      && holdsWeapon(retiarius)
      && unusedCf > 0
    ) {
      next.log.push({
        type: 'momentOfTruthPending',
        gladiatorId: target.id,
        attackerId: retiarius.id,
        rule: '17.353 / 19',
      });
      beginMomentOfTruth(next, {
        loserId: target.id,
        winnerId: retiarius.id,
        rule: '17.353 / 19.1',
        reason: 'ensnared',
        resume: 'combat',
      });
    }
  });
  if (next.phaseStep !== 'missus') {
    next.rngState = rng.getState();
  }
  return leaveNetEscapeWindow(next);
};

export const abandonNet = (state, gladiatorId) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  const gladiator = findGladiator(next, gladiatorId);
  if (!gladiator || !holdsUsableNet(gladiator)) {
    throw new Error('Only a gladiator holding a net may abandon it (17.36, 18.7).');
  }
  if (gladiator.net?.grabbed) {
    throw new Error('A grabbed net must be dropped in an adjacent hex (17.6).');
  }
  if (next.combat?.stage !== 'resolved') {
    throw new Error('A net may be abandoned only at the end of combat (18.7).');
  }
  dropNetAt(next, gladiator, gladiator.position);
  gladiator.abandonedNet = true;
  next.log.push({
    type: 'netAbandoned',
    gladiatorId,
    rule: '17.36 / 18.7',
  });
  return next;
};

export const dropGrabbedNet = (state, payload = {}) => {
  const next = clone(state);
  assertMomentOfTruthResolved(next);
  const holder = findGladiator(next, payload.gladiatorId);
  if (!holder?.net?.held || !holder.net?.grabbed) {
    throw new Error('Only a grabbed net may be dropped this way (17.6).');
  }
  const direction = Number(payload.direction);
  if (!Number.isInteger(direction) || direction < 1 || direction > 6) {
    throw new Error('A grabbed net must be dropped in an adjacent hex (17.6).');
  }
  const position = neighborInDirection(holder.position, ((holder.facing + (direction - 1)) % 6 + 6) % 6, 1);
  const ownerId = holder.net?.ownerId ?? next.pending?.grabbedNet?.ownerId ?? holder.id;
  holder.net = {held: false, dropped: false, grabbed: false};
  dropNetAt(next, null, position, {grabbed: true, noKick: true, ownerId});
  if (next.pending) {
    next.pending.grabbedNet = null;
  }
  next.log.push({
    type: 'grabbedNetDropped',
    gladiatorId: holder.id,
    position,
    rule: '17.6',
  });
  return next;
};

export const defaultResolveNetEscape = (state) => {
  let next = state;
  if (next.phaseStep !== 'netEscape' || !next.netEscape) {
    return next;
  }
  if (next.netEscape.handoff) {
    next = acknowledgeNetEscapeHandoff(next);
  }
  if (next.netEscape.stage === 'freeing') {
    ensnaredGladiators(next).forEach((gladiator) => {
      if (!next.netEscape.locked[gladiator.id]) {
        next = lockNetFree(next, gladiator.id, next.netEscape.allocations[gladiator.id]?.netFree ?? 0);
      }
    });
  }
  if (next.phaseStep === 'netEscape' && next.netEscape?.stage === 'drag') {
    if (next.netEscape.handoff) {
      next = acknowledgeNetEscapeHandoff(next);
    }
    Object.keys(next.netEscape.drag ?? {}).forEach((id) => {
      if (!next.netEscape.drag[id].locked) {
        if (next.netEscape.handoff) {
          next = acknowledgeNetEscapeHandoff(next);
        }
        next = lockDragCf(next, id, next.netEscape.drag[id].cf ?? 0);
      }
    });
  }
  return next;
};

export const clearPhaseNetFlags = (state) => {
  (state.gladiators ?? []).forEach((gladiator) => {
    gladiator.netCfSpent = 0;
    gladiator.netLoss = 0;
    gladiator.netFree = 0;
    gladiator.collidedThisPhase = false;
    gladiator.abandonedNet = false;
    gladiator.cannotAttackThisPhase = false;
  });
};

export {combatFrontHexes, netAttacks, removeDroppedItem};
