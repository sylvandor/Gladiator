import {describe, expect, it} from 'vitest';
import {
  applyStandardMove,
  applyTurn,
  createMatch,
  deserializeGameState,
  reduce,
  serializeGameState,
} from '../src/engine/index.js';

const startedMatch = () => createMatch({
  seed: 1981,
  gladiators: [
    {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 1, characteristicRolls: [1, 1]}},
    {type: 'heavy', name: 'Crixus', overrides: {armorRoll: 2, characteristicRolls: [2, 2]}},
  ],
});

describe('sandbox movement', () => {
  it('moves forward along the current facing', () => {
    const gladiator = {
      position: {q: 0, r: -2, s: 2},
      facing: 3,
    };

    applyStandardMove(gladiator, 'forward');
    expect(gladiator.position).toEqual({q: 0, r: -1, s: 1});
  });

  it('charges three hexes forward', () => {
    const gladiator = {
      position: {q: 0, r: 0, s: 0},
      facing: 0,
    };

    applyStandardMove(gladiator, 'charge');
    expect(gladiator.position).toEqual({q: 0, r: -3, s: 3});
  });

  it('turns left and right without changing hex', () => {
    const gladiator = {facing: 0, position: {q: 0, r: 0, s: 0}};

    applyTurn(gladiator, 'left');
    expect(gladiator.facing).toBe(5);
    applyTurn(gladiator, 'right');
    expect(gladiator.facing).toBe(0);
  });

  it('updates live game state through the reducer', () => {
    const state = startedMatch();
    const moved = reduce(state, {
      type: 'MOVE_GLADIATOR',
      payload: {gladiatorId: 'g1', action: 'forward'},
    });
    const turned = reduce(moved, {
      type: 'TURN_GLADIATOR',
      payload: {gladiatorId: 'g1', direction: 'left'},
    });

    expect(moved.gladiators[0].position).toEqual({q: 0, r: -1, s: 1});
    expect(state.gladiators[0].position).toEqual({q: 0, r: -2, s: 2});
    expect(turned.gladiators[0].facing).toBe(2);
    expect(deserializeGameState(serializeGameState(turned)).gladiators[0].facing).toBe(2);
  });
});
