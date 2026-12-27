import {describe, expect, it} from 'vitest';
import Cube from '../js/gladiator/cube.js';
import {STARTING_POSITIONS, startingPlacement} from '../js/gladiator/setup/starting_positions.js';

const cubeDistance = (a, b) =>
  Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));

describe('Cube', () => {
  it('stores axial cube coordinates from a [q, r, s] triple', () => {
    const cube = new Cube([2, -4, 2]);

    expect(cube.q).toBe(2);
    expect(cube.r).toBe(-4);
    expect(cube.s).toBe(2);
  });

  it('keeps the cube invariant q + r + s = 0', () => {
    const cube = new Cube([-2, 4, -2]);

    expect(cube.q + cube.r + cube.s).toBe(0);
  });
});

describe('starting positions', () => {
  it.each([2, 3, 4])('places %i gladiators on valid cube hexes', (players) => {
    const positions = STARTING_POSITIONS[players];

    expect(positions).toHaveLength(players);
    positions.forEach((position) => {
      const cube = new Cube(position);
      expect(cube.q + cube.r + cube.s).toBe(0);
    });
  });

  it('starts two gladiators four hexes apart', () => {
    const [first, second] = STARTING_POSITIONS[2].map((position) => new Cube(position));

    expect(cubeDistance(first, second)).toBe(4);
  });

  it('faces the two starting gladiators toward each other', () => {
    const [first, second] = startingPlacement(2);

    expect(first.facing).toBe(3);
    expect(second.facing).toBe(0);
  });
});
