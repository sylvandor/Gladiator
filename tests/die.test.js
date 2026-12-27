import {describe, expect, it} from 'vitest';
import {createSeededRng, rollDice, rolld6} from '../js/gladiator/die.js';

describe('dice utilities', () => {
  it('returns a face from 1 to 6', () => {
    const rng = createSeededRng(1981);

    for (let i = 0; i < 200; i += 1) {
      const face = rolld6(rng);
      expect(face).toBeGreaterThanOrEqual(1);
      expect(face).toBeLessThanOrEqual(6);
      expect(Number.isInteger(face)).toBe(true);
    }
  });

  it('rolls the requested number of dice', () => {
    const rng = createSeededRng(7);

    expect(rollDice(1, rng)).toHaveLength(1);
    expect(rollDice(2, rng)).toHaveLength(2);
    expect(rollDice(3, rng)).toHaveLength(3);
  });

  it('replays the same sequence from the same seed', () => {
    const first = rollDice(12, createSeededRng(42));
    const second = rollDice(12, createSeededRng(42));

    expect(first).toEqual(second);
  });

  it('produces a different sequence from a different seed', () => {
    const first = rollDice(12, createSeededRng(1));
    const second = rollDice(12, createSeededRng(2));

    expect(first).not.toEqual(second);
  });
});
