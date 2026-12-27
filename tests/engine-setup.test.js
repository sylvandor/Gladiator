import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {
  combatFactor,
  createMatch,
  cubeDistance,
  deserializeGameState,
  lookupCharacteristics,
  netFactor,
  reduce,
  serializeGameState,
  startingPlacement,
} from '../src/engine/index.js';

const engineDir = join(dirname(fileURLToPath(import.meta.url)), '../src/engine');

describe('pure engine boundaries', () => {
  it('keeps engine modules free of DOM and canvas APIs', () => {
    const files = readdirSync(engineDir).filter((name) => name.endsWith('.js'));
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const source = readFileSync(join(engineDir, file), 'utf8');
      expect(source).not.toMatch(/\b(document|window|canvas|HTMLElement)\b/);
    }
  });
});

describe('gladiator setup', () => {
  it('rolls armor and characteristics from a seed and derives CF/NF', () => {
    const state = createMatch({
      seed: 1981,
      gladiators: [{type: 'light'}, {type: 'heavy'}],
    });

    const [light, heavy] = state.gladiators;
    expect(light.moveAllowance).toBe(6);
    expect(heavy.moveAllowance).toBe(4);
    expect(light.cf.current).toBe(combatFactor(light.characteristics));
    expect(light.nf).toBe(netFactor(light.characteristics));
    expect(light.woundCapacity).toBe(light.characteristics.w);
    expect(Object.keys(light.wounds)).toEqual(['1', '2', '3', '4', '5']);
    expect(light.posture).toBe('standing');
    expect(light.stun).toBe(0);
    expect(light.weapon.held).toBe(true);
    expect(['small', 'large']).toContain(light.shield.size);
    expect(light.shield.integrity).toBe(17);
  });

  it('accepts deterministic overrides for tests and manual entry', () => {
    const traits = lookupCharacteristics(1, 1);
    const state = createMatch({
      seed: 7,
      gladiators: [
        {
          type: 'medium',
          name: 'Spiculus',
          overrides: {
            armorRoll: 2,
            characteristics: traits,
            characteristicRolls: [1, 1],
          },
        },
        {
          type: 'light',
          overrides: {armorRoll: 3, characteristicRolls: [4, 3]},
        },
      ],
    });

    const medium = state.gladiators[0];
    expect(medium.name).toBe('Spiculus');
    expect(medium.armor[1].code).toBe('A8');
    expect(medium.armor[2].code).toBe('B7');
    expect(medium.shield.size).toBe('large');
    expect(medium.characteristics).toEqual(traits);
    expect(medium.cf.max).toBe(10);
    expect(medium.nf).toBe(12);

    const light = state.gladiators[1];
    expect(light.armor[3].code).toBe('C');
    expect(light.shield.size).toBe('large');
    expect(light.characteristics.ag).toBe(-2);
  });

  it('creates Retiarius data with medium armor, no shield, and move 5', () => {
    const state = createMatch({
      seed: 11,
      gladiators: [
        {type: 'retiarius', overrides: {armorRoll: 4, characteristicRolls: [2, 2]}},
        {type: 'heavy', overrides: {armorRoll: 1, characteristicRolls: [3, 3]}},
      ],
    });

    const retiarius = state.gladiators[0];
    const opponent = state.gladiators[1];
    expect(retiarius.moveAllowance).toBe(5);
    expect(retiarius.shield.present).toBe(false);
    expect(retiarius.weapon.kind).toBe('trident');
    expect(retiarius.net.held).toBe(true);
    expect(opponent.shield.size).toBe('small');
  });

  it('replays identical setup from the same seed and choices', () => {
    const options = {
      seed: 42,
      gladiators: [{type: 'light'}, {type: 'medium'}, {type: 'heavy'}],
    };

    expect(createMatch(options)).toEqual(createMatch(options));
  });

  it('creates matches through the reducer', () => {
    const state = reduce(null, {
      type: 'SETUP_MATCH',
      payload: {
        seed: 5,
        gladiators: [{type: 'heavy'}, {type: 'heavy'}],
      },
    });

    expect(state.status).toBe('ready');
    expect(state.gladiators).toHaveLength(2);
  });
});

describe('starting placement', () => {
  it('places two gladiators four hexes apart, facing each other', () => {
    const placement = startingPlacement(2);
    expect(cubeDistance(placement[0].position, placement[1].position)).toBe(4);
    expect(placement[0].facing).toBe(3);
    expect(placement[1].facing).toBe(0);

    const state = createMatch({
      seed: 1,
      gladiators: [{type: 'light'}, {type: 'light'}],
    });
    expect(state.gladiators[0].facing).toBe(3);
    expect(state.gladiators[1].facing).toBe(0);
  });

  it.each([3, 4])('places %i gladiators on valid hexes facing a nearest opponent', (count) => {
    const placement = startingPlacement(count);
    expect(placement).toHaveLength(count);

    placement.forEach((entry, index) => {
      expect(entry.position.q + entry.position.r + entry.position.s).toBe(0);
      const nearest = placement
        .filter((_, other) => other !== index)
        .map((other) => cubeDistance(entry.position, other.position))
        .sort((a, b) => a - b)[0];
      expect(nearest).toBe(4);
      expect(entry.facing).toBeGreaterThanOrEqual(0);
      expect(entry.facing).toBeLessThanOrEqual(5);
    });
  });
});

describe('serialization', () => {
  it('round-trips game state through JSON', () => {
    const state = createMatch({
      seed: 99,
      gladiators: [
        {type: 'medium', overrides: {armorRoll: 5, characteristicRolls: [6, 1]}},
        {type: 'heavy', overrides: {armorRoll: 6, characteristicRolls: [5, 6]}},
      ],
    });

    const restored = deserializeGameState(serializeGameState(state));
    expect(restored).toEqual(state);
  });
});
