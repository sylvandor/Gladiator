export const ARENA_LOGICAL_SIZE = 710;
export const ARENA_HEX_SIDE = ARENA_LOGICAL_SIZE / 25;
export const ARENA_CENTER = [
  ARENA_LOGICAL_SIZE / 2,
  ARENA_LOGICAL_SIZE / 2,
];

export const cubeToCart = (hex) => {
  const x = 1.5 * ARENA_HEX_SIDE * hex.q + ARENA_CENTER[0];
  const y = Math.sqrt(3) * ARENA_HEX_SIDE * (hex.q / 2 + hex.r) + ARENA_CENTER[1];
  return [x, y];
};

export const cartToCube = (x, y) => {
  const q = (x - ARENA_CENTER[0]) / (1.5 * ARENA_HEX_SIDE);
  const r = (y - ARENA_CENTER[1]) / (Math.sqrt(3) * ARENA_HEX_SIDE) - q / 2;
  return roundCube(q, r, -q - r);
};

const roundCube = (q, r, s) => {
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

  return {
    q: roundedQ === 0 ? 0 : roundedQ,
    r: roundedR === 0 ? 0 : roundedR,
    s: roundedS === 0 ? 0 : roundedS,
  };
};

export const printedMapHexes = (radius = 6) => {
  const hexes = [];
  for (let q = -radius; q <= radius; q += 1) {
    const rMin = Math.max(-radius, -q - radius);
    const rMax = Math.min(radius, -q + radius);
    for (let r = rMin; r <= rMax; r += 1) {
      const s = -q - r;
      hexes.push({
        q: q === 0 ? 0 : q,
        r: r === 0 ? 0 : r,
        s: s === 0 ? 0 : s,
      });
    }
  }
  return hexes;
};

export const hexDistance = (hex, origin = {q: 0, r: 0, s: 0}) =>
  Math.max(Math.abs(hex.q - origin.q), Math.abs(hex.r - origin.r), Math.abs(hex.s - origin.s));

export const canvasLogicalPoint = (canvas, clientX, clientY) => {
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || ARENA_LOGICAL_SIZE;
  const height = rect.height || ARENA_LOGICAL_SIZE;
  return [
    ((clientX - rect.left) / width) * ARENA_LOGICAL_SIZE,
    ((clientY - rect.top) / height) * ARENA_LOGICAL_SIZE,
  ];
};

export const hitRadiusForCanvas = (canvas) => {
  const rect = canvas.getBoundingClientRect();
  const cssPerLogical = (rect.width || ARENA_LOGICAL_SIZE) / ARENA_LOGICAL_SIZE;
  const minCssTap = 22;
  return Math.max(ARENA_HEX_SIDE * 0.92, minCssTap / Math.max(cssPerLogical, 0.01));
};

export const neighborOffset = (direction) => {
  const dirs = [
    [0, -1, 1],
    [1, -1, 0],
    [1, 0, -1],
    [0, 1, -1],
    [-1, 1, 0],
    [-1, 0, 1],
  ];
  return dirs[((direction % 6) + 6) % 6];
};

export const neighborHex = (hex, direction) => {
  const [dq, dr, ds] = neighborOffset(direction);
  return {q: hex.q + dq, r: hex.r + dr, s: hex.s + ds};
};
