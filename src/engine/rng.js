// Mulberry32: compact seeded PRNG for deterministic tests, replays, and server use.
export const createSeededRng = (seed) => {
  let state = seed >>> 0;

  const rng = () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  rng.getState = () => state >>> 0;
  rng.setState = (next) => {
    state = next >>> 0;
  };

  return rng;
};

export const rolld6 = (rng = Math.random) => Math.floor(rng() * 6) + 1;

export const rollDice = (count, rng = Math.random) =>
  Array.from({length: count}, () => rolld6(rng));
