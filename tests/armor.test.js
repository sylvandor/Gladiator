import {describe, expect, it} from 'vitest';
import {HEAVY, LIGHT, MEDIUM} from '../js/gladiator/setup/armor.js';

const display = (piece) => piece?.display ?? null;

const areas = (set) => [
  display(set.head),
  display(set.chest),
  display(set.groin),
  display(set.arms),
  display(set.legs),
];

describe('armor tables', () => {
  const smallShield = LIGHT[1].shield;
  const largeShield = LIGHT[3].shield;

  it('uses distinct small and large shield markers', () => {
    expect(smallShield).not.toBe(largeShield);
  });

  it.each([
    [1, ['A5', null, null, null, null], 'small'],
    [2, ['C6', null, null, null, null], 'small'],
    [3, [null, null, 'C', null, null], 'large'],
    [4, [null, null, null, null, null], 'small'],
    [5, [null, null, null, null, null], 'small'],
    [6, ['A7', null, 'C', null, null], 'small'],
  ])('maps light roll %i to the 1981 armor row', (roll, expectedAreas, shield) => {
    expect(areas(LIGHT[roll])).toEqual(expectedAreas);
    expect(LIGHT[roll].shield).toBe(shield === 'large' ? largeShield : smallShield);
  });

  it.each([
    [1, ['A7', 'C', 'C', 'C8', 'C8']],
    [2, ['A8', 'B7', null, 'B7', 'A6']],
    [3, ['A', null, 'C', 'C8', 'A7']],
    [4, ['A', null, 'C', 'C', 'C8']],
    [5, ['A', 'C6', null, 'C7', 'B7']],
    [6, ['A', 'B8', null, 'B7', 'A7']],
  ])('maps medium roll %i to the 1981 armor row and a large shield', (roll, expectedAreas) => {
    expect(areas(MEDIUM[roll])).toEqual(expectedAreas);
    expect(MEDIUM[roll].shield).toBe(MEDIUM[1].shield);
  });

  it.each([
    [1, ['A7', 'B8', 'C', 'B7', 'B7']],
    [2, ['A', 'B8', 'C', 'B7', 'B7']],
    [3, ['A', 'B7', 'C', 'B7', 'A8']],
    [4, ['A', 'B7', 'A5', 'B7', 'A7']],
    [5, ['A', 'B7', 'C', 'B7', 'A7']],
    [6, ['A', 'C7', 'C', 'B7', 'A7']],
  ])('maps heavy roll %i to the 1981 armor row and a large shield', (roll, expectedAreas) => {
    expect(areas(HEAVY[roll])).toEqual(expectedAreas);
    expect(HEAVY[roll].shield).toBe(HEAVY[1].shield);
  });

  it('covers every d6 face for each gladiator type', () => {
    expect(Object.keys(LIGHT).map(Number).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(Object.keys(MEDIUM).map(Number).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(Object.keys(HEAVY).map(Number).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
