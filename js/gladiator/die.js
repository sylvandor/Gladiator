import {writeText} from '../ui.js';

export const rolld6 = (rng = Math.random) => Math.floor(rng() * 6) + 1;

export const rollDice = (count, rng = Math.random) =>
  [...Array(count)].map(() => rolld6(rng));

// Mulberry32: compact seeded PRNG for deterministic unit tests.
export const createSeededRng = (seed) => {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const writeRoll = (dieNumber, count) => {
  const die = document.getElementById(`die-${dieNumber}`);

  if (count) {
    die.textContent = count;
    die.style.display = 'inline-block';
  } else {
    die.style.display = 'none';
  }
};

const writeRolls = (rolls) => {
  writeRoll(1, rolls[0]);
  writeRoll(2, rolls[1]);
  writeRoll(3, rolls[2]);

  writeText('total-dice', rolls.reduce((a, b) => a + b));
};

export const bindDiceUi = () => {
  document.getElementById('roll-1').onclick = () =>
    writeRolls(rollDice(1));

  document.getElementById('roll-2').onclick = () =>
    writeRolls(rollDice(2));

  document.getElementById('roll-3').onclick = () =>
    writeRolls(rollDice(3));
};

export const roll = (count, rng = Math.random) => {
  const rolls = rollDice(count, rng);
  writeRolls(rolls);
  return rolls;
};
