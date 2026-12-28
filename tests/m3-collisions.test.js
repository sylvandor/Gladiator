import {describe, expect, it} from 'vitest';
import {
  acknowledgeHandoff,
  advancePhase,
  applyStationaryStops,
  lockCombatAllocation,
  resolveCombatPhase,
  buildMovementTrace,
  computeImpactFactor,
  createMatch,
  cube,
  cubeEquals,
  deserializeGameState,
  detectCollisions,
  executeMovementStep,
  lockGladiatorPlot,
  neighborInDirection,
  plotPhaseOrder,
  plotTurnPhaseOrder,
  resolveNextPhase,
  serializeGameState,
  setPlayMode,
  validateOrder,
} from '../src/engine/index.js';

const startedMatch = (types = ['medium', 'heavy']) => createMatch({
  seed: 1981,
  gladiators: types.map((type, index) => ({
    type,
    name: `G${index + 1}`,
    overrides: {
      armorRoll: 4,
      characteristicRolls: [6, 1],
      characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14},
    },
  })),
});

const withGladiator = (state, id, patch) => ({
  ...state,
  gladiators: state.gladiators.map((gladiator) => (
    gladiator.id === id ? {...gladiator, ...patch} : gladiator
  )),
});

const placeFacing = (state, id, position, facing, extra = {}) =>
  withGladiator(state, id, {position, facing, ...extra});

const plotAndMove = (state, plots, options) => {
  let next = state;
  Object.entries(plots).forEach(([gladiatorId, notation]) => {
    next = plotPhaseOrder(next, gladiatorId, notation);
  });
  return executeMovementStep(next, options);
};

const origin = cube(0, 0, 0);
const south = neighborInDirection(origin, 3);
const north = neighborInDirection(origin, 0);
const southeast = neighborInDirection(origin, 2);
const southwest = neighborInDirection(origin, 4);

describe('collision detection', () => {
  it('detects two gladiators ending in the same hex (7.2)', () => {
    let state = startedMatch(['medium', 'medium']);
    state = placeFacing(state, 'g1', southwest, 1);
    state = placeFacing(state, 'g2', southeast, 5);
    const traces = [
      buildMovementTrace(state.gladiators[0], 'F', state.gladiators[0]),
      buildMovementTrace(state.gladiators[1], 'F', state.gladiators[1]),
    ];
    const collisions = detectCollisions(applyStationaryStops(traces));
    expect(collisions.some((entry) => entry.kind === 'sameHex')).toBe(true);
    expect(cubeEquals(traces[0].end, origin)).toBe(true);
    expect(cubeEquals(traces[1].end, origin)).toBe(true);
  });

  it('detects a mover entering a stationary occupant and stops in that hex (7.3)', () => {
    let state = startedMatch(['medium', 'heavy']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0);
    const traces = applyStationaryStops([
      buildMovementTrace(state.gladiators[0], 'C', state.gladiators[0]),
      buildMovementTrace(state.gladiators[1], 'X', state.gladiators[1]),
    ]);
    expect(cubeEquals(traces[0].end, south)).toBe(true);
    expect(detectCollisions(traces).some((entry) => entry.kind === 'stationary')).toBe(true);
  });

  it('detects a head-on hex swap (7.2)', () => {
    let state = startedMatch(['light', 'light']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0);
    const traces = [
      buildMovementTrace(state.gladiators[0], 'F', state.gladiators[0]),
      buildMovementTrace(state.gladiators[1], 'F', state.gladiators[1]),
    ];
    expect(detectCollisions(traces).some((entry) => entry.kind === 'swap')).toBe(true);
  });

  it('does not collide when a gladiator stops in a vacated hex (7.2)', () => {
    let state = startedMatch(['medium', 'medium']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 3);
    state = plotAndMove(state, {g1: 'F', g2: 'F'});
    expect(state.log.some((entry) => entry.type === 'noCollision')).toBe(true);
    expect(cubeEquals(state.gladiators[0].position, south)).toBe(true);
  });
});

describe('Impact Factor DRMs', () => {
  const collision = {kind: 'stationary', hex: south};

  it('applies armor class, shield, Quick Move, charge, and posture modifiers', () => {
    const heavy = {
      id: 'g1',
      type: 'heavy',
      shield: {size: 'large', present: true, dropped: false},
      characteristics: {st: 2, ag: 1},
      posture: 'standing',
      stun: 0,
    };
    const light = {
      id: 'g2',
      type: 'light',
      shield: {size: null, present: false, dropped: false},
      characteristics: {st: -1, ag: 0},
      posture: 'kneeling',
      stun: 2,
      ensnared: true,
    };
    const chargeTrace = {
      hexesForward: 3,
      hexesSidestepForward: 0,
      hexesBackward: 0,
      rolling: false,
      recovering: false,
      stumbling: false,
      leftHex: true,
      changedFacing: false,
      end: south,
    };
    const kneelTrace = {
      hexesForward: 0,
      hexesSidestepForward: 0,
      hexesBackward: 0,
      rolling: false,
      recovering: false,
      stumbling: true,
      leftHex: false,
      changedFacing: false,
      end: south,
    };

    const heavyIf = computeImpactFactor(heavy, chargeTrace, light, kneelTrace, collision, 4);
    const lightIf = computeImpactFactor(light, kneelTrace, heavy, chargeTrace, collision, 4);

    expect(heavyIf.modifiers.find((entry) => entry.id === 'heavy').drm).toBe(2);
    expect(heavyIf.modifiers.find((entry) => entry.id === 'largeShield').drm).toBe(2);
    expect(heavyIf.modifiers.find((entry) => entry.id === 'hexForward').drm).toBe(6);
    expect(heavyIf.modifiers.find((entry) => entry.id === 'positionalAdvantage').drm).toBe(6);
    expect(heavyIf.impactFactor).toBe(4 + 2 + 2 + 6 + 2 + 1 + 6);

    expect(lightIf.modifiers.find((entry) => entry.id === 'noShield').drm).toBe(-2);
    expect(lightIf.modifiers.find((entry) => entry.id === 'kneeling').drm).toBe(-2);
    expect(lightIf.modifiers.find((entry) => entry.id === 'stumbling').drm).toBe(-2);
    expect(lightIf.modifiers.find((entry) => entry.id === 'stun').drm).toBe(-2);
    expect(lightIf.modifiers.find((entry) => entry.id === 'ensnared').drm).toBe(-3);
  });

  it('counts Quick Move as two forward hexes and sidestep/back modifiers from the printed chart', () => {
    const medium = {
      id: 'g1',
      type: 'medium',
      shield: {size: 'small', present: true},
      characteristics: {st: 0, ag: 0},
      posture: 'standing',
      stun: 0,
    };
    const quick = computeImpactFactor(medium, {
      hexesForward: 2,
      hexesSidestepForward: 0,
      hexesBackward: 0,
      leftHex: true,
      changedFacing: false,
      end: south,
    }, medium, {leftHex: false, changedFacing: false, end: south, stumbling: false}, collision, 3);
    const sidestep = computeImpactFactor(medium, {
      hexesForward: 0,
      hexesSidestepForward: 2,
      hexesBackward: 0,
      leftHex: true,
      changedFacing: false,
      end: south,
    }, medium, {leftHex: false, changedFacing: false, end: south}, collision, 3);
    const backward = computeImpactFactor(medium, {
      hexesForward: 0,
      hexesSidestepForward: 0,
      hexesBackward: 1,
      leftHex: true,
      changedFacing: false,
      end: south,
    }, medium, {leftHex: false, changedFacing: false, end: south}, collision, 3);

    expect(quick.modifiers.find((entry) => entry.id === 'hexForward').drm).toBe(4);
    expect(sidestep.modifiers.find((entry) => entry.id === 'hexSidestepForward').drm).toBe(2);
    expect(backward.modifiers.find((entry) => entry.id === 'hexBackward').drm).toBe(-1);
  });
});

describe('collision resolution', () => {
  const adjacentReady = (types = ['heavy', 'light']) => {
    let state = startedMatch(types);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0);
    return state;
  };

  it('resolves a stationary collision with IF, stun, pushback, and a structured log', () => {
    const state = plotAndMove(adjacentReady(), {g1: 'F', g2: 'X'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved).toBeTruthy();
    expect(resolved.impactFactors[resolved.attackerId].impactFactor)
      .toBeGreaterThan(resolved.impactFactors[resolved.defenderId].impactFactor);
    expect(resolved.stun.rolls).toHaveLength(2);
    expect(resolved.stun.stun).toBeGreaterThanOrEqual(1);
    expect(state.gladiators.find((gladiator) => gladiator.id === resolved.defenderId).stun)
      .toBeGreaterThanOrEqual(1);
    expect(cubeEquals(
      state.gladiators.find((gladiator) => gladiator.id === resolved.attackerId).position,
      resolved.hex,
    ) || resolved.choice === 'vacate').toBe(true);
    expect(state.pending.collisions).toHaveLength(1);
  });

  it('lets the attacker vacate and leave the defender in the contested hex (7.51)', () => {
    const occupied = plotAndMove(adjacentReady(), {g1: 'F', g2: 'X'});
    const collisionId = occupied.log.find((entry) => entry.type === 'collisionsDetected').collisions[0].id;
    const vacated = plotAndMove(adjacentReady(), {g1: 'F', g2: 'X'}, {
      collisionChoices: {[collisionId]: 'vacate'},
    });
    const resolved = vacated.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved.choice).toBe('vacate');
    const defender = vacated.gladiators.find((gladiator) => gladiator.id === resolved.defenderId);
    expect(cubeEquals(defender.position, resolved.hex)).toBe(true);
  });

  it('returns a losing charge to the last hex occupied before the collision (7.51)', () => {
    const twoSouth = neighborInDirection(south, 3);
    let state = startedMatch(['light', 'heavy']);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {
            ...gladiator,
            characteristics: {tr: 4, st: -2, ag: -2, con: 4, w: 10},
            stun: 8,
          }
          : {
            ...gladiator,
            characteristics: {tr: 14, st: 4, ag: 4, con: 4, w: 16},
            stun: 0,
          }
      )),
    };
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', twoSouth, 0);
    state = plotAndMove(state, {g1: 'C', g2: 'X'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved).toBeTruthy();
    expect(resolved.defenderId).toBe('g1');
    const charger = state.gladiators.find((gladiator) => gladiator.id === 'g1');
    expect(charger.position).toEqual(south);
    expect(cubeEquals(charger.position, origin)).toBe(false);
  });

  it('does not apply the forced-backward object check when the defender stays put on vacate (14.2)', () => {
    let state = adjacentReady();
    state = {
      ...state,
      droppedItems: [{id: 'item-1', kind: 'weapon', position: south}],
    };
    const occupied = plotAndMove(state, {g1: 'F', g2: 'X'});
    const collisionId = occupied.log.find((entry) => entry.type === 'collisionsDetected').collisions[0].id;
    const vacated = plotAndMove(state, {g1: 'F', g2: 'X'}, {
      collisionChoices: {[collisionId]: 'vacate'},
    });
    const resolved = vacated.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved.choice).toBe('vacate');
    const defender = vacated.gladiators.find((gladiator) => gladiator.id === resolved.defenderId);
    expect(cubeEquals(defender.position, resolved.hex)).toBe(true);
    expect(vacated.log.some((entry) =>
      entry.type === 'backwardObjectStumbleCheck' && entry.gladiatorId === resolved.defenderId,
    )).toBe(false);
  });

  it('rerolls Impact Factor ties until one attacker remains', () => {
    let state = adjacentReady(['medium', 'medium']);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => ({
        ...gladiator,
        type: 'medium',
        shield: {size: 'small', present: true, dropped: false},
        characteristics: {tr: 10, st: 0, ag: 0, con: 4, w: 12},
        stun: 0,
      })),
    };
    const moved = plotAndMove(state, {g1: 'F', g2: 'F'});
    const resolved = moved.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved.impactFactors[resolved.attackerId].impactFactor)
      .not.toBe(resolved.impactFactors[resolved.defenderId].impactFactor);
  });

  it('resolves a hex-swap collision and leaves the two gladiators in different hexes', () => {
    const state = plotAndMove(adjacentReady(['medium', 'medium']), {g1: 'F', g2: 'F'});
    expect(state.log.some((entry) => entry.type === 'collisionsDetected'
      && entry.collisions.some((collision) => collision.kind === 'swap'))).toBe(true);
    expect(cubeEquals(state.gladiators[0].position, state.gladiators[1].position)).toBe(false);
  });

  it('creates a secondary collision when pushback lands in an occupied hex', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'medium', name: 'G1', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 10, st: 1, ag: 0, con: 4, w: 12}}},
        {type: 'medium', name: 'G2', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 10, st: 0, ag: 0, con: 4, w: 12}}},
        {type: 'medium', name: 'G3', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 10, st: 0, ag: 0, con: 4, w: 12}}},
      ],
    });
    const contested = south;
    const pushHex = neighborInDirection(contested, 3);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', contested, 0);
    state = placeFacing(state, 'g3', pushHex, 0);
    state = plotAndMove(state, {g1: 'F', g2: 'X', g3: 'X'});
    expect(state.log.some((entry) => entry.type === 'collisionResolved')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'secondaryCollision')).toBe(true);
    const occupants = {};
    state.gladiators.forEach((gladiator) => {
      const key = `${gladiator.position.q},${gladiator.position.r}`;
      occupants[key] = (occupants[key] ?? 0) + 1;
    });
    expect(Object.values(occupants).every((count) => count === 1)).toBe(true);
  });
});

describe('errata 7.5 and 7.53', () => {
  it('suppresses positional advantage when both gladiators moved into the same hex (errata 7.5)', () => {
    let state = startedMatch(['medium', 'medium']);
    state = placeFacing(state, 'g1', southwest, 1);
    state = placeFacing(state, 'g2', southeast, 5);
    state = plotAndMove(state, {g1: 'F', g2: 'F'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    Object.values(resolved.impactFactors).forEach((impact) => {
      expect(impact.positionalAdvantage.suppressedByErrata75).toBe(true);
    });
  });

  it('still allows positional modifiers when one gladiator neither left the hex nor changed facing (errata 7.5)', () => {
    let state = startedMatch(['medium', 'heavy']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0, {posture: 'kneeling'});
    state = plotAndMove(state, {g1: 'F', g2: 'X'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    Object.values(resolved.impactFactors).forEach((impact) => {
      expect(impact.positionalAdvantage.suppressedByErrata75).toBe(false);
    });
  });

  it('checks stumble immediately after stun but delays the stumble to the next phase (errata 7.53)', () => {
    let state = startedMatch(['heavy', 'light']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0, {stun: 6});
    state = plotAndMove(state, {g1: 'C', g2: 'X'});
    const stumble = state.log.find((entry) => entry.type === 'collisionStumbleCheck');
    const stunIndex = state.log.findIndex((entry) => entry.type === 'collisionResolved');
    const stumbleIndex = state.log.findIndex((entry) => entry.type === 'collisionStumbleCheck');
    expect(stumble).toBeTruthy();
    expect(stumbleIndex).toBeGreaterThan(stunIndex);
    const defender = state.gladiators.find((gladiator) => gladiator.id === stumble.gladiatorId);
    if (stumble.stumbled) {
      expect(defender.mustStumble).toBe(true);
      expect(state.executed[defender.id][1].notation).not.toBe('S');
    }
    expect(state.phaseStep).toBe('stunRecovery');
  });
});

describe('full phase resolution and serialization', () => {
  it('resolves a simultaneous turn phase with collisions and round-trips JSON', () => {
    let state = startedMatch(['medium', 'heavy']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0);
    state = plotPhaseOrder(state, 'g1', 'F');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    expect(state.log.some((entry) => entry.type === 'collisionResolved')).toBe(true);
    if (state.phaseStep === 'combat') {
      state = lockCombatAllocation(state, 'g1', {attacks: [], defense: {}});
      state = lockCombatAllocation(state, 'g2', {attacks: [], defense: {}});
      state = resolveCombatPhase(state);
      state = advancePhase(state);
    }
    expect(state.phase).toBe(2);
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.gladiators[0].position).toEqual(state.gladiators[0].position);
    expect(restored.gladiators[1].stun).toBe(state.gladiators[1].stun);
    expect(restored.pending.collisions).toEqual(state.pending.collisions);
  });

  it('ends the match when a standing gladiator collides with a prone non-rolling opponent (7.4)', () => {
    let state = startedMatch(['medium', 'medium']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0, {posture: 'prone', phasesMovedThisTurn: 6});
    state = plotAndMove(state, {g1: 'F', g2: ''});
    expect(state.status).toBe('ended');
    expect(state.victory?.winnerId).toBe('g1');
    expect(state.log.some((entry) => entry.type === 'proneCollisionSurrender')).toBe(true);
  });

  it('leaves hotseat resolution when a prone collision ends the match', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: ['medium', 'medium'].map((type, index) => ({
        type,
        name: `G${index + 1}`,
        overrides: {
          armorRoll: 4,
          characteristicRolls: [6, 1],
          characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14},
        },
      })),
    });
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0, {posture: 'prone', conscious: false});
    state = setPlayMode(state, 'hotseat');
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 1, 'F');
    state = lockGladiatorPlot(state, 'g1');
    expect(state.plotting.stage).toBe('resolution');

    state = resolveNextPhase(state);
    expect(state.status).toBe('ended');
    expect(state.plotting.stage).not.toBe('resolution');

    const revealed = state.log.filter((entry) => entry.type === 'phaseOrdersRevealed').length;
    const again = resolveNextPhase(state);
    expect(again.status).toBe('ended');
    expect(again.log.filter((entry) => entry.type === 'phaseOrdersRevealed')).toHaveLength(revealed);
  });
});

describe('Codex collision follow-up', () => {
  const twoSouth = neighborInDirection(south, 3);
  const northWest = neighborInDirection(origin, 5);

  it('checks intermediate hexes during a backward Quick Move (14.2)', () => {
    let state = startedMatch(['medium', 'medium']);
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', northWest, 0);
    state = {
      ...state,
      droppedItems: [{id: 'item-1', kind: 'weapon', position: south}],
    };
    state = plotAndMove(state, {g1: '(Q)B', g2: 'X'});
    expect(cubeEquals(state.gladiators[0].position, twoSouth)).toBe(true);
    expect(state.log.some((entry) =>
      entry.type === 'backwardObjectStumbleCheck'
      && entry.gladiatorId === 'g1'
      && cubeEquals(entry.hex, south),
    )).toBe(true);
  });

  it('checks a collision winner who moved backward into an object hex (14.2)', () => {
    let state = startedMatch(['heavy', 'light']);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {
            ...gladiator,
            characteristics: {tr: 14, st: 4, ag: 4, con: 4, w: 16},
            stun: 0,
          }
          : {
            ...gladiator,
            characteristics: {tr: 4, st: -2, ag: -2, con: 4, w: 10},
            stun: 8,
          }
      )),
      droppedItems: [{id: 'item-1', kind: 'weapon', position: south}],
    };
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', south, 0);
    state = plotAndMove(state, {g1: 'B', g2: 'X'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved).toBeTruthy();
    expect(resolved.attackerId).toBe('g1');
    expect(cubeEquals(state.gladiators[0].position, south)).toBe(true);
    expect(state.log.some((entry) =>
      entry.type === 'backwardObjectStumbleCheck' && entry.gladiatorId === 'g1',
    )).toBe(true);
  });

  it('keeps original hex-swap geometry after an earlier displacement', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'light', name: 'G1', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 4, st: -2, ag: -2, con: 4, w: 10}}},
        {type: 'medium', name: 'G2', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 10, st: 1, ag: 1, con: 4, w: 12}}},
        {type: 'heavy', name: 'G3', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 16, st: 5, ag: 4, con: 4, w: 18}}},
      ],
    });
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0);
    state = placeFacing(state, 'g3', north, 3);
    state = plotAndMove(state, {g1: 'F', g2: 'F', g3: 'F'});
    const first = state.log.find((entry) => entry.type === 'collisionResolved');
    const swap = state.log.find((entry) =>
      entry.type === 'collisionResolved' && entry.kind === 'swap',
    );
    expect(first.kind).toBe('sameHex');
    expect(first.defenderId).toBe('g2');
    expect(swap).toBeTruthy();
    expect(swap.attackerId).toBe('g2');
    expect(cubeEquals(swap.hex, origin)).toBe(true);
    expect(cubeEquals(swap.attackerEntry, south)).toBe(true);
  });

  it('limits prone surrender to the pair being resolved (7.4)', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'medium', name: 'G1', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 12, st: 3, ag: 2, con: 4, w: 14}}},
        {type: 'light', name: 'G2', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 4, st: -2, ag: -2, con: 4, w: 10}}},
        {type: 'heavy', name: 'G3', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 16, st: 5, ag: 4, con: 4, w: 18}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g2'
          ? {...gladiator, cf: {...gladiator.cf, current: 1}, stun: 0}
          : gladiator
      )),
    };
    state = placeFacing(state, 'g1', southwest, 1);
    state = placeFacing(state, 'g2', southeast, 5);
    state = placeFacing(state, 'g3', north, 3);
    state = plotAndMove(state, {g1: 'F', g2: 'F', g3: 'F'});
    const first = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(first).toBeTruthy();
    expect(first.defenderId).toBe('g2');
    expect(state.gladiators.find((gladiator) => gladiator.id === 'g2').posture).toBe('prone');
    const standingPair = state.log.find((entry) =>
      entry.type === 'collisionResolved'
      && [entry.attackerId, entry.defenderId].includes('g1')
      && [entry.attackerId, entry.defenderId].includes('g3'),
    );
    expect(standingPair).toBeTruthy();
    const surrender = state.log.find((entry) => entry.type === 'proneCollisionSurrender');
    if (state.status === 'ended') {
      expect(surrender?.loserId).toBe('g2');
    } else {
      expect(surrender).toBeUndefined();
    }
  });

  it('lets a conscious prone collision loser plot KN or RO instead of a pending stumble', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'heavy', name: 'G1', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 16, st: 5, ag: 4, con: 4, w: 18}}},
        {type: 'light', name: 'G2', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 8, st: -1, ag: 0, con: 3, w: 10}}},
      ],
    });
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0, {stun: 0, cf: {current: 10, max: 10}});
    state = plotAndMove(state, {g1: 'C', g2: 'X'});
    const defender = state.gladiators.find((gladiator) => gladiator.id === 'g2');
    expect(defender.posture).toBe('prone');
    expect(defender.conscious).not.toBe(false);
    expect(defender.stun).toBe(9);
    expect(defender.mustStumble).toBe(false);
    expect(validateOrder(state, defender, 'KN').ok).toBe(true);
    expect(validateOrder(state, defender, 'RO-FL').ok).toBe(true);
    expect(validateOrder(state, defender, 'S').ok).toBe(false);
  });

  it('uses the forced-movement entry hex when a secondary collision winner pushes the occupant', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'heavy', name: 'G1', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 18, st: 6, ag: 4, con: 4, w: 18}}},
        {type: 'medium', name: 'G2', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 14, st: 3, ag: 3, con: 4, w: 14}}},
        {type: 'light', name: 'G3', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 4, st: -2, ag: -2, con: 3, w: 10}}},
      ],
    });
    const g1Start = cube(-1, 1, 0);
    const g2Start = cube(1, 0, -1);
    const contested = origin;
    const secondaryHex = cube(1, -1, 0);
    state = placeFacing(state, 'g1', g1Start, 1);
    state = placeFacing(state, 'g2', g2Start, 5);
    state = placeFacing(state, 'g3', secondaryHex, 4);
    state = plotAndMove(state, {g1: 'F', g2: 'F', g3: 'X'});
    const secondary = state.log.find((entry) =>
      entry.type === 'collisionResolved' && entry.kind === 'secondary',
    );
    expect(secondary).toBeTruthy();
    expect(secondary.attackerId).toBe('g2');
    expect(cubeEquals(secondary.hex, secondaryHex)).toBe(true);
    expect(cubeEquals(secondary.attackerEntry, contested)).toBe(true);
    expect(cubeEquals(state.gladiators.find((gladiator) => gladiator.id === 'g3').position, cube(2, -2, 0))).toBe(true);
  });

  it('uses pre-contact hexes for collision diagram positional advantage', () => {
    let state = startedMatch(['medium', 'medium']);
    state = placeFacing(state, 'g1', south, 0);
    state = placeFacing(state, 'g2', origin, 0);
    state = plotAndMove(state, {g1: 'F', g2: 'X'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved).toBeTruthy();
    expect(resolved.impactFactors.g1.positionalAdvantage.diagram).toBe(6);
    expect(resolved.impactFactors.g1.positionalAdvantage.suppressedByErrata75).toBe(false);
  });

  it('still checks 14.2 when a backward mover is pushed back to the starting hex', () => {
    let state = startedMatch(['light', 'heavy']);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {
            ...gladiator,
            characteristics: {tr: 4, st: -2, ag: -2, con: 4, w: 10},
            stun: 8,
          }
          : {
            ...gladiator,
            characteristics: {tr: 14, st: 4, ag: 4, con: 4, w: 16},
            stun: 0,
          }
      )),
      droppedItems: [{id: 'item-1', kind: 'weapon', position: south}],
    };
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', south, 0);
    state = plotAndMove(state, {g1: 'B', g2: 'X'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved).toBeTruthy();
    expect(resolved.defenderId).toBe('g1');
    expect(resolved.defenderDisplaced).toBe(true);
    expect(cubeEquals(state.gladiators[0].position, origin)).toBe(true);
    expect(state.log.some((entry) =>
      entry.type === 'backwardObjectStumbleCheck'
      && entry.gladiatorId === 'g1'
      && cubeEquals(entry.hex, south),
    )).toBe(true);
  });

  it('counts the whole phase backward distance when an object is crossed early (14.2)', () => {
    let state = startedMatch(['medium', 'medium']);
    state = placeFacing(state, 'g1', origin, 0, {stun: 2});
    state = placeFacing(state, 'g2', northWest, 0);
    state = {
      ...state,
      droppedItems: [{id: 'item-1', kind: 'weapon', position: south}],
    };
    state = plotAndMove(state, {g1: '(Q)B', g2: 'X'});
    expect(cubeEquals(state.gladiators[0].position, twoSouth)).toBe(true);
    const check = state.log.find((entry) =>
      entry.type === 'backwardObjectStumbleCheck'
      && entry.gladiatorId === 'g1'
      && cubeEquals(entry.hex, south),
    );
    expect(check).toBeTruthy();
    expect(check.backwardHexes).toBe(2);
    expect(check.sidestepHexes).toBe(0);
    const expectedTotal = check.rolls[0] + check.rolls[1] - check.stun - 4;
    expect(check.total).toBe(expectedTotal);
    expect(check.stumbled).toBe(expectedTotal <= 1);
  });

  it('counts earlier backward Quick Move hexes in a forced-object stumble check (14.2)', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    let state = startedMatch(['heavy', 'light']);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {
            ...gladiator,
            characteristics: {tr: 16, st: 5, ag: 4, con: 4, w: 18},
            stun: 0,
          }
          : {
            ...gladiator,
            characteristics: {tr: 4, st: -2, ag: -2, con: 4, w: 10},
            stun: 2,
          }
      )),
      droppedItems: [{id: 'item-1', kind: 'weapon', position: threeSouth}],
    };
    state = placeFacing(state, 'g1', south, 3);
    state = placeFacing(state, 'g2', origin, 0);
    state = plotAndMove(state, {g1: 'F', g2: '(Q)B'});
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved).toBeTruthy();
    expect(resolved.defenderId).toBe('g2');
    expect(resolved.defenderDisplaced).toBe(true);
    const defender = state.gladiators.find((gladiator) => gladiator.id === 'g2');
    expect(cubeEquals(defender.position, threeSouth)).toBe(true);
    const check = state.log.find((entry) =>
      entry.type === 'backwardObjectStumbleCheck' && entry.gladiatorId === 'g2',
    );
    expect(check).toBeTruthy();
    expect(check.backwardHexes).toBe(3);
    expect(check.sidestepHexes).toBe(0);
    const expectedTotal = check.rolls[0] + check.rolls[1] - check.stun - 6;
    expect(check.total).toBe(expectedTotal);
    expect(check.stumbled).toBe(expectedTotal <= 1);
  });

  it('suppresses positional advantage when the stationary opponent changes facing (errata 7.5)', () => {
    let state = startedMatch(['medium', 'heavy']);
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0, {
      mustStumble: true,
      characteristics: {tr: 12, st: 2, ag: 6, con: 4, w: 14},
    });
    state = plotAndMove(state, {g1: 'F', g2: 'S(R)'});
    const defender = state.gladiators.find((gladiator) => gladiator.id === 'g2');
    expect(defender.posture).not.toBe('prone');
    const resolved = state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved).toBeTruthy();
    Object.values(resolved.impactFactors).forEach((impact) => {
      expect(impact.positionalAdvantage.suppressedByErrata75).toBe(true);
    });
  });
});
