import {writeText} from '../ui.js';
import {createSeededRng, rollDice, rolld6} from '../../src/engine/rng.js';

export {createSeededRng, rollDice, rolld6};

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
