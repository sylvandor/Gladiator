import {collision} from '../data/index.js';
import {positionalAdvantageForAttack} from './positional.js';
import {
  cube,
  cubeDistance,
  cubeEquals,
  cubeKey,
  facingToward,
  neighborInDirection,
  oppositeFacing,
} from './hex.js';
import {previewOrderGeometry} from './movement.js';
import {parseOrder} from './orders.js';
import {rollDice, rolld6} from './rng.js';
import {evaluateMatchEnd, killGladiator} from './damage.js';
import {isAdvancedGame} from './missus.js';
import {isActiveFighter} from './teams.js';
import {lookupWoundStun} from './tables.js';
import {allocateDroppedItemId} from './droppedItems.js';
import {
  consumeHeldShield,
  consumeHeldWeapon,
  heldShieldItem,
  holdsShield,
  holdsWeapon,
} from './possessions.js';

const cloneHex = (hex) => (hex ? {q: hex.q, r: hex.r, s: hex.s} : null);

const leftHexThisPhase = (trace) => {
  if (!trace) {
    return false;
  }
  if (trace.originalLeftHex != null) {
    return Boolean(trace.originalLeftHex);
  }
  if (trace.originalStart && trace.originalEnd) {
    return !cubeEquals(trace.originalStart, trace.originalEnd);
  }
  return Boolean(trace.leftHex);
};

const lastMovementKindForProne = (trace, displaced) => {
  if (displaced) {
    return 'backward';
  }
  if (!leftHexThisPhase(trace)) {
    return null;
  }
  const kind = trace.kind ?? null;
  return kind === 'none' ? null : kind;
};

const drmById = (id) => collision.drms.find((entry) => entry.id === id);

const numericDrm = (id) => {
  const entry = drmById(id);
  return typeof entry?.drm === 'number' ? entry.drm : 0;
};

export const oppositeHex = (contested, entryHex) => {
  if (!contested || !entryHex) {
    return null;
  }
  return cube(
    contested.q + (contested.q - entryHex.q),
    contested.r + (contested.r - entryHex.r),
    contested.s + (contested.s - entryHex.s),
  );
};

export const movementKind = (order) => {
  const family = order?.family;
  const standard = order?.standard;
  if (family === 'C' || family === 'F') {
    return 'forward';
  }
  if (family === 'B') {
    return 'backward';
  }
  if (standard === 'SFL' || standard === 'SFR' || standard === 'RO-FL' || standard === 'RO-FR') {
    return 'sidestepForward';
  }
  if (standard === 'SBL' || standard === 'SBR' || standard === 'RO-BL' || standard === 'RO-BR') {
    return 'sidestepBackward';
  }
  return 'none';
};

const hexesMoved = (path) => Math.max(0, (path?.length ?? 1) - 1);

export const buildMovementTrace = (gladiator, notation, start) => {
  const order = parseOrder(notation || '');
  let preview = {
    path: [cloneHex(start.position)],
    position: cloneHex(start.position),
    facing: start.facing,
    moved: false,
  };

  if (notation) {
    preview = previewOrderGeometry(
      {position: start.position, facing: start.facing},
      notation,
    );
  }

  const path = (preview.path ?? [start.position]).map(cloneHex);
  const kind = movementKind(order);
  const distance = hexesMoved(path);

  return {
    gladiatorId: gladiator.id,
    notation: notation || '',
    order,
    family: order.family,
    start: cloneHex(start.position),
    startFacing: start.facing,
    startPosture: start.posture ?? 'standing',
    end: cloneHex(preview.position),
    endFacing: preview.facing,
    path,
    leftHex: !cubeEquals(preview.position, start.position),
    changedFacing: preview.facing !== start.facing,
    kind,
    hexesForward: kind === 'forward' ? distance : 0,
    hexesSidestepForward: kind === 'sidestepForward' ? distance : 0,
    hexesBackward: kind === 'backward' || kind === 'sidestepBackward' ? distance : 0,
    rolling: order.family === 'RO',
    recovering: order.family === 'R',
    stumbling: order.family === 'S' || Boolean(start.mustStumble),
    lastHexBeforeEnd: path.length > 1 ? cloneHex(path[path.length - 2]) : cloneHex(start.position),
  };
};

const occupantAt = (traces, hex, exceptId = null) =>
  traces.find((trace) => trace.gladiatorId !== exceptId && cubeEquals(trace.end, hex)) ?? null;

const pathIndexOf = (path, hex) => path.findIndex((step) => cubeEquals(step, hex));

export const applyStationaryStops = (traces) => {
  const next = traces.map((trace) => ({
    ...trace,
    path: trace.path.map(cloneHex),
    end: cloneHex(trace.end),
  }));

  next.forEach((mover) => {
    if (!mover.leftHex) {
      return;
    }
    for (let index = 1; index < mover.path.length; index += 1) {
      const hex = mover.path[index];
      const stationary = next.find((other) =>
        other.gladiatorId !== mover.gladiatorId
        && cubeEquals(other.start, other.end)
        && cubeEquals(other.start, hex),
      );
      if (stationary) {
        mover.path = mover.path.slice(0, index + 1);
        mover.end = cloneHex(hex);
        mover.lastHexBeforeEnd = cloneHex(mover.path[mover.path.length - 2] ?? mover.start);
        mover.leftHex = !cubeEquals(mover.end, mover.start);
        const traveled = hexesMoved(mover.path);
        mover.hexesForward = mover.kind === 'forward' ? traveled : 0;
        mover.hexesSidestepForward = mover.kind === 'sidestepForward' ? traveled : 0;
        mover.hexesBackward = mover.kind === 'backward' || mover.kind === 'sidestepBackward' ? traveled : 0;
        mover.stoppedByStationary = stationary.gladiatorId;
        break;
      }
    }
  });

  return next;
};

const collisionId = (kind, hex, ids) =>
  `${kind}:${cubeKey(hex)}:${ids.slice().sort().join('-')}`;

export const detectCollisions = (traces) => {
  const collisions = [];
  const seen = new Set();

  const add = (entry) => {
    if (seen.has(entry.id)) {
      return;
    }
    seen.add(entry.id);
    collisions.push(entry);
  };

  const byEnd = new Map();
  traces.forEach((trace) => {
    const key = cubeKey(trace.end);
    const group = byEnd.get(key) ?? [];
    group.push(trace);
    byEnd.set(key, group);
  });

  byEnd.forEach((group, key) => {
    if (group.length < 2) {
      return;
    }
    const hex = group[0].end;
    const stationary = group.filter((trace) => cubeEquals(trace.start, trace.end));
    const movers = group.filter((trace) => !cubeEquals(trace.start, trace.end));
    add({
      id: collisionId(stationary.length ? 'stationary' : 'sameHex', hex, group.map((trace) => trace.gladiatorId)),
      kind: stationary.length && movers.length ? 'stationary' : 'sameHex',
      hex: cloneHex(hex),
      gladiatorIds: group.map((trace) => trace.gladiatorId),
      rule: stationary.length && movers.length ? '7.3' : '7.2',
    });
    void key;
  });

  for (let i = 0; i < traces.length; i += 1) {
    for (let j = i + 1; j < traces.length; j += 1) {
      const a = traces[i];
      const b = traces[j];
      if (
        a.leftHex
        && b.leftHex
        && cubeEquals(a.end, b.start)
        && cubeEquals(b.end, a.start)
        && !cubeEquals(a.start, b.start)
      ) {
        add({
          id: collisionId('swap', a.start, [a.gladiatorId, b.gladiatorId]),
          kind: 'swap',
          hex: cloneHex(a.end),
          gladiatorIds: [a.gladiatorId, b.gladiatorId],
          rule: '7.2',
        });
      }
    }
  }

  traces.forEach((mover) => {
    if (!mover.leftHex) {
      return;
    }
    traces.forEach((other) => {
      if (other.gladiatorId === mover.gladiatorId) {
        return;
      }
      if (!cubeEquals(other.start, other.end)) {
        return;
      }
      const index = pathIndexOf(mover.path, other.start);
      if (index > 0) {
        add({
          id: collisionId('stationary', other.start, [mover.gladiatorId, other.gladiatorId]),
          kind: 'stationary',
          hex: cloneHex(other.start),
          gladiatorIds: [mover.gladiatorId, other.gladiatorId],
          rule: '7.3',
        });
      }
    });
  });

  return collisions;
};

const movedForCollision = (trace) => Boolean(trace?.leftHex || trace?.changedFacing);

export const positionalAdvantageAllowed = (traceA, traceB, collision) => {
  const endedSame = collision.kind !== 'swap' && cubeEquals(traceA.end, traceB.end);
  const bothMoved = movedForCollision(traceA) && movedForCollision(traceB);
  if (bothMoved && endedSame) {
    const exception = (!traceA.leftHex && !traceA.changedFacing)
      || (!traceB.leftHex && !traceB.changedFacing);
    return exception;
  }
  return true;
};

export const positionalAdvantageBonus = (attacker, defender, allowed) => {
  if (!allowed) {
    return {total: 0, diagram: 0, cumulative: 0, suppressedByErrata75: true};
  }

  const pa = positionalAdvantageForAttack(attacker, defender, {
    stumbling: Boolean(defender.stumbling),
    rolling: Boolean(defender.rolling),
  });

  return {
    total: pa.total,
    diagram: pa.diagram,
    diagramVerified: true,
    cumulative: pa.cumulative,
    suppressedByErrata75: false,
  };
};

const preContactHex = (trace) => {
  if (!trace) {
    return null;
  }
  if (leftHexThisPhase(trace)) {
    return cloneHex(trace.originalLastHexBeforeEnd ?? trace.lastHexBeforeEnd ?? trace.start);
  }
  return cloneHex(trace.originalStart ?? trace.start ?? null);
};

const shieldDrm = (gladiator) => {
  const shield = heldShieldItem(gladiator);
  if (!shield || shield.ruined) {
    return {drm: numericDrm('noShield'), id: 'noShield'};
  }
  if (shield.size === 'large') {
    return {drm: numericDrm('largeShield'), id: 'largeShield'};
  }
  return {drm: 0, id: null};
};

export const impactModifiers = (gladiator, trace, opponent, opponentTrace, collision) => {
  const modifiers = [];
  const push = (id, drm, condition, count = 1) => {
    if (!drm) {
      return;
    }
    modifiers.push({id, drm: drm * count, condition, count});
  };

  if (gladiator.type === 'heavy') {
    push('heavy', numericDrm('heavy'), drmById('heavy').condition);
  }
  if (gladiator.type === 'medium' || gladiator.type === 'retiarius') {
    push('medium', numericDrm('medium'), drmById('medium').condition);
  }

  const shield = shieldDrm(gladiator);
  if (shield.id) {
    push(shield.id, shield.drm, drmById(shield.id).condition);
  }

  push('hexForward', numericDrm('hexForward'), drmById('hexForward').condition, trace.hexesForward);
  push(
    'hexSidestepForward',
    numericDrm('hexSidestepForward'),
    drmById('hexSidestepForward').condition,
    trace.hexesSidestepForward,
  );
  push('hexBackward', numericDrm('hexBackward'), drmById('hexBackward').condition, trace.hexesBackward);

  if (trace.rolling) {
    push('rolling', numericDrm('rolling'), drmById('rolling').condition);
  }
  if (gladiator.ensnared) {
    push('ensnared', numericDrm('ensnared'), drmById('ensnared').condition);
  }
  if ((gladiator.posture ?? 'standing') === 'kneeling') {
    push('kneeling', numericDrm('kneeling'), drmById('kneeling').condition);
  }
  if (trace.recovering || gladiator.attemptedRecoveryThisPhase) {
    push('recover', numericDrm('recover'), drmById('recover').condition);
  }
  if (trace.stumbling) {
    push('stumbling', numericDrm('stumbling'), drmById('stumbling').condition);
  }
  if ((gladiator.stun ?? 0) > 0) {
    push('stun', numericDrm('stun'), drmById('stun').condition, gladiator.stun);
  }

  const strength = gladiator.characteristics?.st ?? 0;
  const agility = gladiator.characteristics?.ag ?? 0;
  if (strength) {
    modifiers.push({id: 'strength', drm: strength, condition: drmById('strength').condition});
  }
  if (agility) {
    modifiers.push({id: 'agility', drm: agility, condition: drmById('agility').condition});
  }

  const allowed = positionalAdvantageAllowed(trace, opponentTrace, collision);
  const pa = positionalAdvantageBonus(
    {
      ...gladiator,
      position: preContactHex(trace) ?? gladiator.position,
      facing: trace.startFacing ?? gladiator.facing,
      stumbling: trace.stumbling,
      rolling: trace.rolling,
    },
    {
      ...opponent,
      position: preContactHex(opponentTrace) ?? opponent.position,
      facing: opponentTrace.startFacing ?? opponent.facing,
      stumbling: opponentTrace.stumbling,
      rolling: opponentTrace.rolling,
      posture: opponent.posture,
    },
    allowed,
  );
  if (pa.total) {
    modifiers.push({
      id: 'positionalAdvantage',
      drm: pa.total,
      condition: drmById('positionalAdvantage').condition,
      detail: pa,
    });
  }

  const total = modifiers.reduce((sum, entry) => sum + entry.drm, 0);
  return {modifiers, total, positionalAdvantage: pa};
};

export const computeImpactFactor = (gladiator, trace, opponent, opponentTrace, collision, dieRoll) => {
  const mods = impactModifiers(gladiator, trace, opponent, opponentTrace, collision);
  return {
    gladiatorId: gladiator.id,
    dieRoll,
    drmTotal: mods.total,
    impactFactor: dieRoll + mods.total,
    modifiers: mods.modifiers,
    positionalAdvantage: mods.positionalAdvantage,
  };
};

const findTrace = (traces, id) => traces.find((trace) => trace.gladiatorId === id);

const findGladiator = (state, id) => state.gladiators.find((gladiator) => gladiator.id === id);

const availableCf = (gladiator) => (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0);

const dropCollisionItem = (state, gladiator, kind, rng) => {
  const directionRoll = rolld6(rng);
  const distanceRoll = rolld6(rng);
  const distance = distanceRoll - 1;
  const facing = ((gladiator.facing + (directionRoll - 1)) % 6 + 6) % 6;
  const position = distance <= 0
    ? cloneHex(gladiator.position)
    : neighborInDirection(gladiator.position, facing, distance);

  const heldShield = heldShieldItem(gladiator);
  state.droppedItems.push({
    id: allocateDroppedItemId(state),
    kind,
    position,
    ownerId: gladiator.id,
    ruined: kind === 'shield' ? Boolean(heldShield?.ruined) : false,
  });

  if (kind === 'weapon') {
    consumeHeldWeapon(gladiator);
  }
  if (kind === 'shield') {
    consumeHeldShield(gladiator);
  }

  state.log.push({
    type: 'itemDropped',
    kind,
    position,
    ownerId: gladiator.id,
    directionRoll,
    distanceRoll,
    rule: '12.4 / 7.52',
  });
};

const clearPendingStumbleWhenProne = (gladiator) => {
  if (gladiator.posture === 'prone' || gladiator.conscious === false) {
    gladiator.mustStumble = false;
  }
};

const applyProne = (gladiator, lastKind, movementFacing = null) => {
  gladiator.posture = 'prone';
  clearPendingStumbleWhenProne(gladiator);
  const baseFacing = movementFacing ?? gladiator.facing;
  if (lastKind === 'backward' || lastKind === 'sidestepBackward') {
    gladiator.facing = baseFacing;
    return;
  }
  if (lastKind === 'forward' || lastKind === 'sidestepForward') {
    gladiator.facing = oppositeFacing(baseFacing);
  }
};

const applyStunResult = (state, defender, collisionDrm, rng, lastKind = null, movementFacing = null) => {
  const rolls = rollDice(2, rng);
  const total = rolls[0] + rolls[1] + collisionDrm;
  const row = lookupWoundStun(total);
  defender.stun = (defender.stun ?? 0) + row.stun;

  const result = {
    rolls,
    collisionDrm,
    total,
    stun: row.stun,
    extra: row.extra,
    key: row.key,
  };

  if (row.extra === 'weaponDrop' && holdsWeapon(defender)) {
    dropCollisionItem(state, defender, 'weapon', rng);
  }
  if (row.extra === 'shieldDrop' && holdsShield(defender)) {
    dropCollisionItem(state, defender, 'shield', rng);
  }
  if (row.extra === 'prone' || availableCf(defender) <= 0) {
    applyProne(defender, lastKind, movementFacing);
    if (availableCf(defender) <= 0) {
      defender.conscious = false;
    }
  }

  return result;
};

const hexHasStumbleObject = (state, hex, ignoreId) => {
  const item = (state.droppedItems ?? []).some((entry) => cubeEquals(entry.position, hex));
  const proneBody = state.gladiators.some((gladiator) =>
    gladiator.id !== ignoreId
    && !gladiator.leftArena
    && cubeEquals(gladiator.position, hex)
    && gladiator.posture === 'prone',
  );
  return item || proneBody;
};

const checkCollisionStumble = (state, gladiator, rng) => {
  const roll = rolld6(rng);
  const stun = gladiator.stun ?? 0;
  const total = roll - stun;
  const stumbled = total <= 0;
  state.log.push({
    type: 'collisionStumbleCheck',
    gladiatorId: gladiator.id,
    roll,
    stun,
    total,
    stumbled,
    rule: '7.53 / 14.1 / errata 7.53',
    note: 'Stumble results and attacker benefits take effect next phase (errata 7.53).',
  });
  return {roll, stun, total, stumbled};
};

const phaseBackwardMovement = (trace, forcedHexes = 0) => {
  const voluntaryDistance = hexesMoved(trace?.originalPath ?? trace?.path);
  const sidestepHexes = trace?.kind === 'sidestepBackward' ? voluntaryDistance : 0;
  const voluntaryBackward = trace?.kind === 'backward' ? voluntaryDistance : 0;
  return {
    sidestepHexes,
    backwardHexes: voluntaryBackward + (trace?.forcedBackwardHexes ?? 0) + forcedHexes,
  };
};

const checkBackwardObjectStumble = (state, gladiator, hex, rng, {sidestepHexes = 0, backwardHexes = 1} = {}) => {
  if (!hexHasStumbleObject(state, hex, gladiator.id)) {
    return null;
  }
  const rolls = rollDice(2, rng);
  const stun = gladiator.stun ?? 0;
  const total = rolls[0] + rolls[1] - stun - sidestepHexes - (2 * backwardHexes);
  const stumbled = total <= 1;
  state.log.push({
    type: 'backwardObjectStumbleCheck',
    gladiatorId: gladiator.id,
    hex,
    rolls,
    stun,
    sidestepHexes,
    backwardHexes,
    total,
    stumbled,
    rule: '14.2',
  });
  return {rolls, total, stumbled};
};

export const checkVoluntaryBackwardStumble = (state, trace, rng) => {
  if (trace?.kind !== 'backward' && trace?.kind !== 'sidestepBackward') {
    return null;
  }
  const gladiator = findGladiator(state, trace.gladiatorId);
  if (!gladiator) {
    return null;
  }
  const path = trace.originalPath ?? trace.path ?? [gladiator.position];
  const start = trace.originalStart ?? trace.start ?? path[0];
  const leftVoluntarily = Boolean(
    start && path.some((hex, index) => index > 0 && !cubeEquals(hex, start)),
  );
  if (!leftVoluntarily) {
    return null;
  }
  const movement = phaseBackwardMovement(trace);
  let last = null;
  for (let index = 1; index < path.length; index += 1) {
    const hex = path[index];
    const result = checkBackwardObjectStumble(state, gladiator, hex, rng, movement);
    if (result) {
      last = result;
    }
    if (result?.stumbled) {
      gladiator.mustStumble = true;
      clearPendingStumbleWhenProne(gladiator);
    }
  }
  return last;
};

const entryHexFor = (trace, contested, collision = null) => {
  const forced = collision?.forcedEntry?.[trace.gladiatorId];
  if (forced) {
    return cloneHex(forced);
  }
  const path = trace.originalPath ?? trace.path;
  const start = trace.originalStart ?? trace.start;
  const lastHexBeforeEnd = trace.originalLastHexBeforeEnd ?? trace.lastHexBeforeEnd;
  const index = pathIndexOf(path, contested);
  if (index > 0) {
    return cloneHex(path[index - 1]);
  }
  if (cubeEquals(start, contested)) {
    return cloneHex(start);
  }
  return cloneHex(lastHexBeforeEnd ?? start);
};

const occupiedHexes = (state, exceptId = null) =>
  state.gladiators
    .filter((gladiator) => gladiator.id !== exceptId && isActiveFighter(gladiator) && gladiator.position)
    .map((gladiator) => gladiator.position);

const isOccupied = (state, hex, exceptId = null) =>
  occupiedHexes(state, exceptId).some((position) => cubeEquals(position, hex));

const firstEmptyHex = (state, preferred, fallbacks, exceptId) => {
  const candidates = [preferred, ...fallbacks].filter(Boolean);
  const empty = candidates.find((hex) => !isOccupied(state, hex, exceptId));
  if (empty) {
    return cloneHex(empty);
  }
  if (preferred) {
    for (let facing = 0; facing < 6; facing += 1) {
      const neighbor = neighborInDirection(preferred, facing);
      if (!isOccupied(state, neighbor, exceptId)) {
        return neighbor;
      }
    }
  }
  return cloneHex(preferred);
};

const occupyHex = (state, traces, gladiatorId, hex) => {
  const gladiator = findGladiator(state, gladiatorId);
  const trace = findTrace(traces, gladiatorId);
  gladiator.position = cloneHex(hex);
  if (trace) {
    trace.end = cloneHex(hex);
    if (!trace.path.some((step) => cubeEquals(step, hex))) {
      trace.path = [...trace.path, cloneHex(hex)];
    }
    trace.lastHexBeforeEnd = cloneHex(trace.path[trace.path.length - 2] ?? trace.start);
  }
};

const faceEachOther = (state, idA, idB) => {
  const a = findGladiator(state, idA);
  const b = findGladiator(state, idB);
  if (a?.position && b?.position && !cubeEquals(a.position, b.position)) {
    a.facing = facingToward(a.position, b.position);
    b.facing = facingToward(b.position, a.position);
  }
};

const livingIds = (state, ids) =>
  ids.filter((id) => isActiveFighter(findGladiator(state, id)));

const activeTraces = (state, traces) =>
  (traces ?? []).filter((trace) => isActiveFighter(findGladiator(state, trace.gladiatorId)));

const rollImpactPair = (state, traces, collision, ids, rng) => {
  const [idA, idB] = ids;
  const gladiatorA = findGladiator(state, idA);
  const gladiatorB = findGladiator(state, idB);
  const traceA = findTrace(traces, idA);
  const traceB = findTrace(traces, idB);
  const rerolls = [];

  let impactA;
  let impactB;
  let guard = 0;
  do {
    guard += 1;
    impactA = computeImpactFactor(gladiatorA, traceA, gladiatorB, traceB, collision, rolld6(rng));
    impactB = computeImpactFactor(gladiatorB, traceB, gladiatorA, traceA, collision, rolld6(rng));
    if (impactA.impactFactor === impactB.impactFactor) {
      rerolls.push({
        [idA]: impactA,
        [idB]: impactB,
      });
    }
  } while (impactA.impactFactor === impactB.impactFactor && guard < 32);

  return {impactA, impactB, rerolls};
};

const separateProneCollisionPair = (state, traces, collision, proneEntry, otherEntry) => {
  const prone = proneEntry.gladiator;
  const other = otherEntry.gladiator;
  if (!prone?.position || !other?.position || !cubeEquals(prone.position, other.position)) {
    return;
  }
  const contested = cloneHex(prone.position);
  const otherMoved = leftHexThisPhase(otherEntry.trace) && !cubeEquals(otherEntry.trace.originalStart ?? otherEntry.trace.start, contested);
  const proneMoved = leftHexThisPhase(proneEntry.trace) && !cubeEquals(proneEntry.trace.originalStart ?? proneEntry.trace.start, contested);
  if (otherMoved) {
    const dest = firstEmptyHex(
      state,
      entryHexFor(otherEntry.trace, contested),
      [otherEntry.trace.start],
      other.id,
    );
    occupyHex(state, traces, prone.id, contested);
    occupyHex(state, traces, other.id, dest);
    return;
  }
  if (proneMoved) {
    const dest = firstEmptyHex(
      state,
      entryHexFor(proneEntry.trace, contested),
      [proneEntry.trace.start],
      prone.id,
    );
    occupyHex(state, traces, other.id, contested);
    occupyHex(state, traces, prone.id, dest);
    return;
  }
  const dest = firstEmptyHex(state, otherEntry.trace?.start, [], other.id);
  occupyHex(state, traces, prone.id, contested);
  occupyHex(state, traces, other.id, dest);
};

const proneSurrender = (state, traces, collisionEvent, pairIds) => {
  const participants = pairIds.map((id) => ({
    gladiator: findGladiator(state, id),
    trace: findTrace(traces, id),
  })).filter((entry) => isActiveFighter(entry.gladiator) && entry.trace);
  const prone = participants.find((entry) =>
    entry.gladiator.posture === 'prone' && !entry.trace.rolling,
  );
  const other = participants.find((entry) => entry.gladiator.id !== prone?.gladiator.id);
  if (!prone || !other) {
    return false;
  }
  // 19.1: Advanced Moment of Truth requires a standing collider. 7.4 Basic
  // surrender still applies to any gladiator who collides with a prone opponent.
  if (isAdvancedGame(state) && (other.gladiator.posture ?? 'standing') !== 'standing') {
    return false;
  }

  state.log.push({
    type: 'proneCollisionSurrender',
    collisionId: collisionEvent.id,
    winnerId: other.gladiator.id,
    loserId: prone.gladiator.id,
    hex: collisionEvent.hex,
    rule: '7.4 / 19.1',
    note: isAdvancedGame(state)
      ? 'Advanced Game: Moment of Truth follows the prone collision (7.4 / 19.1).'
      : 'Basic Game: the prone gladiator surrenders and the match ends.',
  });
  if (isAdvancedGame(state)) {
    state.pending = state.pending ?? {};
    state.pending.proneCollisions = [
      ...(state.pending.proneCollisions ?? []),
      {
        loserId: prone.gladiator.id,
        winnerId: other.gladiator.id,
        rule: '7.4 / 19.1',
        reason: 'proneCollision',
        resume: 'stunRecovery',
      },
    ];
    separateProneCollisionPair(state, traces, collision, prone, other);
    return true;
  }
  killGladiator(state, prone.gladiator, 'Prone gladiator surrendered after a collision', '7.4');
  evaluateMatchEnd(state);
  return true;
};

const resolvePair = (state, traces, collision, ids, rng, choices) => {
  if (proneSurrender(state, traces, collision, ids)) {
    return {proneSurrender: true};
  }

  const {impactA, impactB, rerolls} = rollImpactPair(state, traces, collision, ids, rng);
  const attackerImpact = impactA.impactFactor > impactB.impactFactor ? impactA : impactB;
  const defenderImpact = attackerImpact === impactA ? impactB : impactA;
  const attacker = findGladiator(state, attackerImpact.gladiatorId);
  const defender = findGladiator(state, defenderImpact.gladiatorId);
  const attackerTrace = findTrace(traces, attacker.id);
  const defenderTrace = findTrace(traces, defender.id);
  const contested = collision.kind === 'swap'
    ? cloneHex(attackerTrace.originalEnd ?? attackerTrace.end)
    : cloneHex(collision.hex);
  const attackerEntry = entryHexFor(attackerTrace, contested, collision);
  const defenderEntry = entryHexFor(
    defenderTrace,
    cubeEquals(defenderTrace.end, contested) ? contested : defenderTrace.start,
    collision,
  );
  const choice = choices?.[collision.id] ?? choices?.[attacker.id] ?? choices?.default ?? 'occupy';
  const attackerMoved = collision.forcedEntry
    ? !cubeEquals(attackerEntry, contested)
    : leftHexThisPhase(attackerTrace) && !cubeEquals(attackerEntry, contested);

  occupyHex(state, traces, attacker.id, contested);
  occupyHex(state, traces, defender.id, contested);

  const resolvedPairs = state.pending.collisionPairs ?? [];
  const divertIfRepeat = (hex, moverId) => {
    const occupant = state.gladiators.find((gladiator) =>
      gladiator.id !== moverId && isActiveFighter(gladiator) && cubeEquals(gladiator.position, hex),
    );
    if (!occupant) {
      return cloneHex(hex);
    }
    const pair = [moverId, occupant.id].sort().join('-');
    if (resolvedPairs.includes(pair)) {
      return firstEmptyHex(state, hex, [defenderTrace.start, attackerTrace.start], moverId);
    }
    return cloneHex(hex);
  };

  let pushbackHex = null;
  if (choice === 'vacate') {
    const vacateHex = divertIfRepeat(
      attackerMoved ? attackerEntry : oppositeHex(contested, defenderEntry),
      attacker.id,
    );
    occupyHex(state, traces, attacker.id, vacateHex);
    occupyHex(state, traces, defender.id, contested);
    pushbackHex = cloneHex(vacateHex);
  } else if (!attackerMoved) {
    pushbackHex = divertIfRepeat(defenderEntry, defender.id);
    occupyHex(state, traces, defender.id, pushbackHex);
    occupyHex(state, traces, attacker.id, contested);
  } else {
    pushbackHex = divertIfRepeat(oppositeHex(contested, attackerEntry), defender.id);
    occupyHex(state, traces, defender.id, pushbackHex);
    occupyHex(state, traces, attacker.id, contested);
  }

  faceEachOther(state, attacker.id, defender.id);

  const collisionDrm = attackerImpact.impactFactor - defenderImpact.impactFactor;
  const defenderDisplaced = !cubeEquals(defender.position, contested);
  const stun = applyStunResult(
    state,
    defender,
    collisionDrm,
    rng,
    lastMovementKindForProne(defenderTrace, defenderDisplaced),
    defenderTrace?.endFacing ?? defender.facing,
  );

  const event = {
    type: 'collisionResolved',
    collisionId: collision.id,
    kind: collision.kind,
    hex: contested,
    attackerId: attacker.id,
    defenderId: defender.id,
    impactFactors: {
      [attacker.id]: attackerImpact,
      [defender.id]: defenderImpact,
    },
    rerolls,
    choice,
    pushbackHex,
    attackerEntry,
    stun,
    stumble: null,
    objectStumble: null,
    rule: '7.5 / 7.51 / 7.52 / 7.53',
    errata: ['7.5', '7.53'],
  };
  state.log.push(event);

  const stumble = checkCollisionStumble(state, defender, rng);
  const forcedHexes = defenderDisplaced
    ? Math.max(1, cubeDistance(contested, defender.position))
    : 0;
  const objectStumble = defenderDisplaced
    ? checkBackwardObjectStumble(
      state,
      defender,
      defender.position,
      rng,
      phaseBackwardMovement(defenderTrace, forcedHexes),
    )
    : null;
  if (defenderDisplaced && defenderTrace) {
    defenderTrace.forcedBackwardHexes = (defenderTrace.forcedBackwardHexes ?? 0) + forcedHexes;
  }
  event.stumble = stumble;
  event.objectStumble = objectStumble;
  event.defenderDisplaced = defenderDisplaced;
  if (stumble.stumbled || objectStumble?.stumbled) {
    defender.mustStumble = true;
  }
  clearPendingStumbleWhenProne(defender);
  clearPendingStumbleWhenProne(attacker);
  state.pending.collisions.push(event);
  state.pending.collisionPairs = [
    ...(state.pending.collisionPairs ?? []),
    [attacker.id, defender.id].sort().join('-'),
  ];

  const occupant = state.gladiators.find((gladiator) =>
    gladiator.id !== defender.id
    && gladiator.id !== attacker.id
    && !gladiator.leftArena
    && cubeEquals(gladiator.position, defender.position),
  );
  if (occupant) {
    return {
      secondary: {
        id: collisionId('secondary', defender.position, [defender.id, occupant.id]),
        kind: 'secondary',
        hex: cloneHex(defender.position),
        gladiatorIds: [defender.id, occupant.id],
        forcedEntry: {
          [defender.id]: cloneHex(contested),
          [occupant.id]: cloneHex(occupant.position),
        },
        rule: '7.2 / 7.51',
      },
    };
  }

  const attackerBlocked = state.gladiators.find((gladiator) =>
    gladiator.id !== attacker.id
    && !gladiator.leftArena
    && cubeEquals(gladiator.position, attacker.position),
  );
  if (attackerBlocked) {
    return {
      secondary: {
        id: collisionId('secondary', attacker.position, [attacker.id, attackerBlocked.id]),
        kind: 'secondary',
        hex: cloneHex(attacker.position),
        gladiatorIds: [attacker.id, attackerBlocked.id],
        forcedEntry: {
          [attacker.id]: cloneHex(contested),
          [attackerBlocked.id]: cloneHex(attackerBlocked.position),
        },
        rule: '7.2 / 7.51',
      },
    };
  }

  return {event};
};

const pairIds = (ids) => {
  if (ids.length <= 2) {
    return [ids];
  }
  const pairs = [];
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      pairs.push([ids[i], ids[j]]);
    }
  }
  return pairs;
};

export const resolveCollisions = (state, traces, rng, choices = {}) => {
  const working = applyStationaryStops(activeTraces(state, traces));
  working.forEach((trace) => {
    trace.originalStart = cloneHex(trace.start);
    trace.originalEnd = cloneHex(trace.end);
    trace.originalPath = trace.path.map(cloneHex);
    trace.originalLastHexBeforeEnd = cloneHex(trace.lastHexBeforeEnd);
    trace.originalLeftHex = Boolean(trace.leftHex) || !cubeEquals(trace.start, trace.end);
    const gladiator = findGladiator(state, trace.gladiatorId);
    if (gladiator) {
      gladiator.position = cloneHex(trace.end);
      gladiator.facing = trace.endFacing;
    }
  });

  const queue = detectCollisions(working).slice().sort((left, right) => left.id.localeCompare(right.id));
  if (queue.length === 0) {
    state.log.push({
      type: 'noCollision',
      rule: '7.2',
    });
    return {traces: working, collisions: []};
  }

  state.log.push({
    type: 'collisionsDetected',
    collisions: queue.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      hex: entry.hex,
      gladiatorIds: entry.gladiatorIds,
      rule: entry.rule,
    })),
    rule: '4.33 / 7.2-7.4',
  });

  const resolved = [];
  let guard = 0;
  while (queue.length && guard < 24) {
    guard += 1;
    const collision = queue.shift();
    const ids = livingIds(state, collision.gladiatorIds).slice().sort();
    if (ids.length < 2) {
      continue;
    }

    const pairs = pairIds(ids);
    for (const pair of pairs) {
      const stillTogether = pair.every((id) => {
        const gladiator = findGladiator(state, id);
        return collision.kind === 'swap' || cubeEquals(gladiator.position, collision.hex)
          || pair.some((otherId) => otherId !== id && cubeEquals(
            findGladiator(state, otherId).position,
            gladiator.position,
          ));
      });
      if (!stillTogether && collision.kind !== 'swap') {
        continue;
      }
      const result = resolvePair(state, working, collision, pair, rng, choices);
      if (result?.event) {
        resolved.push(result.event);
      }
      if (result?.secondary) {
        queue.push(result.secondary);
        state.log.push({
          type: 'secondaryCollision',
          collision: result.secondary,
          rule: '7.2',
        });
      }
    }
  }

  return {
    traces: working,
    collisions: resolved,
    proneCollisions: state.pending?.proneCollisions ?? [],
  };
};

export const tracesFromState = (state, starts) =>
  state.gladiators.map((gladiator) => {
    const start = starts[gladiator.id];
    const executed = state.executed?.[gladiator.id]?.[state.phase]
      ?? state.executed?.[gladiator.id]?.[String(state.phase)];
    return buildMovementTrace(gladiator, executed?.notation ?? '', start);
  });

export {occupantAt};
