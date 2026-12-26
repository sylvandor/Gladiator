export const DIRECTIONS = [
  [0, -1, 1],
  [1, -1, 0],
  [1, 0, -1],
  [0, 1, -1],
  [-1, 1, 0],
  [-1, 0, 1],
];

const zero = (value) => (value === 0 ? 0 : value);

export const cube = (q, r, s) => {
  if (q + r + s !== 0) {
    throw new Error(`Invalid cube coordinate (${q}, ${r}, ${s})`);
  }
  return {q: zero(q), r: zero(r), s: zero(s)};
};

export const cubeFromArray = ([q, r, s]) => cube(q, r, s);

export const cubeDistance = (a, b) =>
  Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));

export const cubeAdd = (a, b) => cube(a.q + b.q, a.r + b.r, a.s + b.s);

export const cubeSubtract = (a, b) => cube(a.q - b.q, a.r - b.r, a.s - b.s);

export const cubeEquals = (a, b) => Boolean(a && b && a.q === b.q && a.r === b.r && a.s === b.s);

export const cubeKey = (hex) => `${hex.q},${hex.r},${hex.s}`;

export const cubeScale = (hex, factor) => cube(hex.q * factor, hex.r * factor, hex.s * factor);

export const cubeRound = (q, r, s) => {
  let roundedQ = Math.round(q);
  let roundedR = Math.round(r);
  let roundedS = Math.round(s);
  const qDiff = Math.abs(roundedQ - q);
  const rDiff = Math.abs(roundedR - r);
  const sDiff = Math.abs(roundedS - s);

  if (qDiff > rDiff && qDiff > sDiff) {
    roundedQ = -roundedR - roundedS;
  } else if (rDiff > sDiff) {
    roundedR = -roundedQ - roundedS;
  } else {
    roundedS = -roundedQ - roundedR;
  }

  return cube(roundedQ, roundedR, roundedS);
};

export const ORIGIN = cube(0, 0, 0);

// Fully drawn hexes on the printed arena map sit inside radius 6.
export const MAP_RADIUS = 6;

export const isOnPrintedMap = (hex, radius = MAP_RADIUS) =>
  cubeDistance(hex, ORIGIN) <= radius;

export const neighbors = (hex) =>
  DIRECTIONS.map(([dq, dr, ds]) => cube(hex.q + dq, hex.r + dr, hex.s + ds));

export const neighborInDirection = (hex, facing, count = 1) => {
  const [dq, dr, ds] = DIRECTIONS[((facing % 6) + 6) % 6];
  return cube(hex.q + dq * count, hex.r + dr * count, hex.s + ds * count);
};

export const facingToward = (from, to) => {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  const ds = to.s - from.s;
  let best = 0;
  let bestDot = -Infinity;

  DIRECTIONS.forEach((dir, index) => {
    const dot = dir[0] * dq + dir[1] * dr + dir[2] * ds;
    if (dot > bestDot) {
      bestDot = dot;
      best = index;
    }
  });

  return best;
};

export const oppositeFacing = (facing) => (facing + 3) % 6;
