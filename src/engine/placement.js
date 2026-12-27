import {cubeFromArray, cubeDistance, facingToward} from './hex.js';

// 1981 rule 4: 1v1 gladiators start in the center, facing each other, four hexes apart.
// Hex distance 4 means three empty hexes between them, matching the printed "four hexes apart".
// The 1981 rules do not print unique 3-4 player starting hexes; those layouts keep every
// nearest pair four hexes apart in the center of the map, with each gladiator facing the nearest opponent.
export const STARTING_HEXES = {
  2: [[0, -2, 2], [0, 2, -2]],
  3: [[1, -2, 1], [1, 2, -3], [-3, 2, 1]],
  4: [[2, -4, 2], [2, 0, -2], [-2, 4, -2], [-2, 0, 2]],
};

export const startingPlacement = (playerCount) => {
  const hexes = STARTING_HEXES[playerCount];
  if (!hexes) {
    throw new Error(`Starting placement supports 2-4 players, got ${playerCount}`);
  }

  const positions = hexes.map(cubeFromArray);

  return positions.map((position, index) => {
    let nearest = null;
    let nearestDistance = Infinity;

    positions.forEach((other, otherIndex) => {
      if (otherIndex === index) {
        return;
      }
      const distance = cubeDistance(position, other);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = other;
      }
    });

    return {
      position,
      facing: facingToward(position, nearest),
    };
  });
};

export const STARTING_POSITIONS = Object.fromEntries(
  Object.entries(STARTING_HEXES).map(([count, hexes]) => [count, hexes]),
);
