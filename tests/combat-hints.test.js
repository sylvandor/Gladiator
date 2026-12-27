import {describe, expect, it} from 'vitest';
import {
  availableCombatFactors,
  beginCombatPhase,
  createMatch,
  cube,
  neighborInDirection,
} from '../src/engine/index.js';
import {renderCombatPanel} from '../src/ui/combatView.js';
import {guidedStepModel} from '../src/ui/guideView.js';

const origin = cube(0, 0, 0);
const north = neighborInDirection(origin, 0);

const engagedCombat = (attackerPatch = {}) => {
  let state = createMatch({
    seed: 1981,
    playMode: 'sandbox',
    gladiators: [
      {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14}}},
      {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14}}},
    ],
  });
  state = {
    ...state,
    gladiators: state.gladiators.map((gladiator) => {
      if (gladiator.id === 'g1') {
        return {...gladiator, position: origin, facing: 0, ...attackerPatch};
      }
      return {...gladiator, position: north, facing: 0, posture: 'prone'};
    }),
  };
  return beginCombatPhase(state).state;
};

describe('9.33 attack-only positional hints', () => {
  it('shows the attack-only positional hint only when pool.zeroCfAttackOnly', () => {
    const positive = engagedCombat();
    const positivePool = availableCombatFactors(positive, 'g1');
    expect(positivePool.base).toBeGreaterThan(0);
    expect(positivePool.positional).toBeGreaterThan(0);
    expect(positivePool.zeroCfAttackOnly).toBe(false);

    const positiveGuide = guidedStepModel(positive);
    expect(positiveGuide.prompt).not.toMatch(/must go to Attack/);
    const positiveRoot = {hidden: false, innerHTML: ''};
    renderCombatPanel(positiveRoot, positive);
    expect(positiveRoot.innerHTML).not.toMatch(/must go to Attack/);

    const zero = engagedCombat({cf: {current: 0, max: 15}, stun: 0});
    const zeroPool = availableCombatFactors(zero, 'g1');
    expect(zeroPool.zeroCfAttackOnly).toBe(true);
    expect(zeroPool.positional).toBeGreaterThan(0);

    const zeroGuide = guidedStepModel(zero);
    expect(zeroGuide.prompt).toMatch(/must go to Attack/);
    const zeroRoot = {hidden: false, innerHTML: ''};
    renderCombatPanel(zeroRoot, zero);
    expect(zeroRoot.innerHTML).toMatch(/must go to Attack/);
  });
});
