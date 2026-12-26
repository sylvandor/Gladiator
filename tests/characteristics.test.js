import {describe, expect, it} from 'vitest';
import {TRAITS, combatFactor, netFactor} from '../js/gladiator/setup/characteristics.js';

const CHART = {
  1: {
    1: [8, -2, 4, 4, 11],
    2: [7, 1, 3, 3, 12],
    3: [9, 0, 1, 3, 9],
    4: [8, 0, 1, 4, 11],
    5: [8, 1, 0, 4, 10],
    6: [7, -1, 4, 3, 12],
  },
  2: {
    1: [9, 0, 2, 3, 9],
    2: [9, 2, -1, 2, 10],
    3: [10, 1, -1, 2, 13],
    4: [8, 3, 0, 5, 11],
    5: [9, 2, 0, 6, 9],
    6: [11, 0, 0, 4, 9],
  },
  3: {
    1: [8, 1, 2, 3, 10],
    2: [9, 3, -1, 4, 14],
    3: [11, -2, 1, 3, 12],
    4: [7, 0, 3, 3, 11],
    5: [11, 1, 0, 4, 10],
    6: [8, 4, -1, 2, 9],
  },
  4: {
    1: [10, 3, -1, 4, 11],
    2: [12, -2, 1, 1, 13],
    3: [10, 3, -2, 4, 12],
    4: [7, 2, 1, 3, 11],
    5: [10, -1, 1, 4, 10],
    6: [13, 1, 0, 2, 13],
  },
  5: {
    1: [10, 2, -2, 5, 10],
    2: [13, 0, 0, 3, 10],
    3: [12, 1, 0, 3, 9],
    4: [9, 3, -1, 4, 9],
    5: [11, 0, 1, 3, 12],
    6: [10, 0, 3, 2, 15],
  },
  6: {
    1: [12, -1, 1, 2, 14],
    2: [12, 1, 0, 3, 9],
    3: [8, 5, -2, 5, 10],
    4: [10, -1, 2, 4, 14],
    5: [12, 2, -3, 3, 13],
    6: [7, 5, 1, 4, 13],
  },
};

describe('Physical Characteristics table', () => {
  it('contains a result for every pair of d6 rolls', () => {
    for (let first = 1; first <= 6; first += 1) {
      expect(Object.keys(TRAITS[first]).map(Number).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  it.each(
    Object.entries(CHART).flatMap(([first, row]) =>
      Object.entries(row).map(([second, values]) => [Number(first), Number(second), values]),
    ),
  )('matches the chart for rolls %i then %i', (first, second, [tr, st, ag, con, w]) => {
    expect(TRAITS[first][second]).toMatchObject({tr, st, ag, con, w});
  });
});

describe('CF and NF calculations', () => {
  it('computes CF as TR + ST + AG and NF as TR + AG', () => {
    expect(combatFactor({tr: 8, st: -2, ag: 4})).toBe(10);
    expect(netFactor({tr: 8, ag: 4})).toBe(12);
  });

  it('applies CF and NF to every Physical Characteristics cell', () => {
    for (let first = 1; first <= 6; first += 1) {
      for (let second = 1; second <= 6; second += 1) {
        const traits = TRAITS[first][second];
        expect(combatFactor(traits)).toBe(traits.tr + traits.st + traits.ag);
        expect(netFactor(traits)).toBe(traits.tr + traits.ag);
      }
    }
  });

  it('allows negative combat factors when ratings are negative', () => {
    const traits = TRAITS[5][1];
    expect(combatFactor(traits)).toBe(10);
    expect(TRAITS[4][3].ag).toBe(-2);
    expect(combatFactor(TRAITS[4][3])).toBe(11);
  });
});
