import {
  cubeEquals,
  neighborInDirection,
} from './hex.js';
import {
  MOVE_DIRECTION_OFFSET,
  parseOrder,
  standardFamily,
} from './orders.js';

export const STANDARD_MOVE_DELTAS = {
  forward: 0,
  backward: 3,
  charge: 0,
  fsl: 5,
  fsr: 1,
  bsl: 4,
  bsr: 2,
  F: 0,
  B: 3,
  C: 0,
  SFL: 5,
  SFR: 1,
  SBL: 4,
  SBR: 2,
};

export const STANDARD_MOVE_DISTANCE = {
  charge: 3,
  C: 3,
};

const LEGACY_STANDARD = {
  forward: 'F',
  backward: 'B',
  charge: 'C',
  fsl: 'SFL',
  fsr: 'SFR',
  bsl: 'SBL',
  bsr: 'SBR',
};

export const canonicalStandard = (action) => LEGACY_STANDARD[action] ?? action;

export const applyStandardMove = (gladiator, action) => {
  const standard = canonicalStandard(action);
  if (!(standard in STANDARD_MOVE_DELTAS) && standard !== 'F' && standard !== 'B') {
    if (!(action in STANDARD_MOVE_DELTAS)) {
      throw new Error(`Unknown standard move: ${action}`);
    }
  }
  if (!gladiator.position) {
    throw new Error('Gladiator has no position');
  }

  const delta = STANDARD_MOVE_DELTAS[action] ?? STANDARD_MOVE_DELTAS[standard];
  if (delta === undefined) {
    throw new Error(`Unknown standard move: ${action}`);
  }

  const facing = (gladiator.facing + delta) % 6;
  const distance = STANDARD_MOVE_DISTANCE[action] ?? STANDARD_MOVE_DISTANCE[standard] ?? 1;
  gladiator.position = neighborInDirection(gladiator.position, facing, distance);
  return gladiator;
};

export const applyTurn = (gladiator, direction) => {
  if (direction === 'left' || direction === 'L' || direction === '(L)') {
    gladiator.facing = (gladiator.facing + 5) % 6;
    return gladiator;
  }
  if (direction === 'right' || direction === 'R' || direction === '(R)') {
    gladiator.facing = (gladiator.facing + 1) % 6;
    return gladiator;
  }
  throw new Error(`Unknown turn direction: ${direction}`);
};

export const findGladiator = (state, gladiatorId) => {
  const gladiator = state.gladiators.find((entry) => entry.id === gladiatorId);
  if (!gladiator) {
    throw new Error(`Unknown gladiator: ${gladiatorId}`);
  }
  return gladiator;
};

export const movementDistance = (order) => {
  const parsed = typeof order === 'string' || order?.tokens ? parseOrder(order) : order;
  if (!parsed.standard) {
    return 0;
  }
  const family = standardFamily(parsed.standard);
  if (family === 'C') {
    return 3;
  }
  if (['X', 'S', 'R', 'KN'].includes(family)) {
    return 0;
  }
  if (MOVE_DIRECTION_OFFSET[parsed.standard] === undefined && family !== 'RO') {
    return 0;
  }
  return parsed.quick ? 2 : 1;
};

export const previewOrderGeometry = (gladiator, orderInput) => {
  const order = parseOrder(orderInput);
  let facing = gladiator.facing;
  let position = gladiator.position;
  const path = [position];
  let standardResolved = false;
  let movedBackward = false;

  const applyStandard = () => {
    if (!order.standard || standardResolved) {
      return;
    }
    standardResolved = true;
    const family = standardFamily(order.standard);
    if (['X', 'S', 'R', 'KN'].includes(family)) {
      return;
    }
    const offset = MOVE_DIRECTION_OFFSET[order.standard];
    if (offset === undefined) {
      return;
    }
    const direction = (facing + offset) % 6;
    const distance = movementDistance(order);
    for (let step = 0; step < distance; step += 1) {
      position = neighborInDirection(position, direction, 1);
      path.push(position);
    }
    movedBackward = ['B', 'SBL', 'SBR', 'RO-BL', 'RO-BR'].includes(order.standard);
  };

  order.tokens.forEach((token) => {
    if (token === '(L)') {
      facing = (facing + 5) % 6;
      return;
    }
    if (token === '(R)') {
      facing = (facing + 1) % 6;
      return;
    }
    if (token === order.standard) {
      applyStandard();
    }
  });

  if (order.standard && !standardResolved) {
    applyStandard();
  }

  return {
    order,
    position,
    facing,
    path,
    moved: !cubeEquals(position, gladiator.position),
    movedBackward,
    distance: movementDistance(order),
  };
};

export const poseAfterEarlierPlots = (gladiator, plots, selectedPhase) => {
  let position = gladiator?.position ?? null;
  let facing = gladiator?.facing ?? 0;
  const phaseLimit = Number(selectedPhase) || 1;
  for (let phase = 1; phase < phaseLimit; phase += 1) {
    const plot = plots?.[phase] ?? plots?.[String(phase)];
    if (!plot || plot.hidden) {
      continue;
    }
    const notation = plot.notation ?? '';
    if (!notation || !position) {
      continue;
    }
    try {
      const preview = previewOrderGeometry({position, facing}, notation);
      position = preview.position;
      facing = preview.facing;
    } catch {
      // Keep the last legal pose when an earlier draft cannot be previewed.
    }
  }
  return {position, facing};
};

export const poseAtKick = (gladiator, orderInput) => {
  const order = parseOrder(orderInput);
  let facing = gladiator.facing;
  let position = gladiator.position;
  let standardResolved = false;

  const applyStandard = () => {
    if (!order.standard || standardResolved) {
      return;
    }
    standardResolved = true;
    const family = standardFamily(order.standard);
    if (['X', 'S', 'R', 'KN'].includes(family)) {
      return;
    }
    const offset = MOVE_DIRECTION_OFFSET[order.standard];
    if (offset === undefined) {
      return;
    }
    const direction = (facing + offset) % 6;
    const distance = movementDistance(order);
    for (let step = 0; step < distance; step += 1) {
      position = neighborInDirection(position, direction, 1);
    }
  };

  for (const token of order.tokens) {
    if (/^\(K[1-6]\)$/.test(token)) {
      return {facing, position, order};
    }
    if (token === '(L)') {
      facing = (facing + 5) % 6;
      continue;
    }
    if (token === '(R)') {
      facing = (facing + 1) % 6;
      continue;
    }
    if (token === order.standard) {
      applyStandard();
    }
  }

  return {facing, position, order};
};

export const executeOrderOnGladiator = (gladiator, orderInput) => {
  const preview = previewOrderGeometry(gladiator, orderInput);
  gladiator.position = preview.position;
  gladiator.facing = preview.facing;

  const family = preview.order.family;
  if (family === 'KN') {
    gladiator.posture = gladiator.posture === 'kneeling' ? 'standing' : 'kneeling';
  }
  if (family === 'RO') {
    gladiator.posture = 'prone';
  }

  return preview;
};
