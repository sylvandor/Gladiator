import {neighborInDirection} from './hex.js';

export const STANDARD_MOVE_DELTAS = {
  forward: 0,
  backward: 3,
  charge: 0,
  fsl: 5,
  fsr: 1,
  bsl: 4,
  bsr: 2,
};

export const STANDARD_MOVE_DISTANCE = {
  charge: 3,
};

export const applyStandardMove = (gladiator, action) => {
  if (!(action in STANDARD_MOVE_DELTAS)) {
    throw new Error(`Unknown standard move: ${action}`);
  }
  if (!gladiator.position) {
    throw new Error('Gladiator has no position');
  }

  const facing = (gladiator.facing + STANDARD_MOVE_DELTAS[action]) % 6;
  const distance = STANDARD_MOVE_DISTANCE[action] ?? 1;
  gladiator.position = neighborInDirection(gladiator.position, facing, distance);
  return gladiator;
};

export const applyTurn = (gladiator, direction) => {
  if (direction === 'left') {
    gladiator.facing = (gladiator.facing + 5) % 6;
    return gladiator;
  }
  if (direction === 'right') {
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
