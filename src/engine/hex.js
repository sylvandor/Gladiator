export const DIRECTIONS = [
  [0, -1, 1],
  [1, -1, 0],
  [1, 0, -1],
  [0, 1, -1],
  [-1, 1, 0],
  [-1, 0, 1],
];

export const cube = (q, r, s) => {
  if (q + r + s !== 0) {
    throw new Error(`Invalid cube coordinate (${q}, ${r}, ${s})`);
  }
  return {q, r, s};
};

export const cubeFromArray = ([q, r, s]) => cube(q, r, s);

export const cubeDistance = (a, b) =>
  Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));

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
