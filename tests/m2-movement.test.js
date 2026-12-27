import {describe, expect, it} from 'vitest';
import {
  MAP_RADIUS,
  PHASES_PER_TURN,
  STANDARD_ACTIONS,
  advancePhase,
  createMatch,
  cube,
  cubeDistance,
  cubeEquals,
  cubeSubtract,
  deserializeGameState,
  neighborInDirection,
  parseOrder,
  lockCombatAllocation,
  plotPhaseOrder,
  previewOrderGeometry,
  reduce,
  resolveCombatPhase,
  remainingAllowance,
  serializeGameState,
  specialAllowedWith,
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
      characteristics: {tr: 12, st: -1, ag: 1, con: 2, w: 14},
    },
  })),
});

const withGladiator = (state, id, patch) => ({
  ...state,
  gladiators: state.gladiators.map((gladiator) => (
    gladiator.id === id ? {...gladiator, ...patch} : gladiator
  )),
});

const finishCombatWindow = (state) => {
  let next = state;
  if (next.phaseStep === 'combat' && next.combat && next.combat.stage !== 'resolved') {
    if (!next.combat.revealed) {
      next.gladiators.forEach((gladiator) => {
        if (!next.combat.locked?.[gladiator.id]) {
          next = lockCombatAllocation(next, gladiator.id, {attacks: [], defense: {}});
        }
      });
    }
    next = resolveCombatPhase(next);
  }
  if (next.phaseStep === 'combat') {
    next = advancePhase(next);
  }
  return next;
};

const executeNotation = (state, plots) => {
  let next = state;
  Object.entries(plots).forEach(([gladiatorId, notation]) => {
    next = plotPhaseOrder(next, gladiatorId, notation);
  });
  return finishCombatWindow(advancePhase(next));
};

describe('1981 order notation', () => {
  it('parses turn-before, quick move, and backward movement', () => {
    const order = parseOrder('(L)(Q)B');
    expect(order.tokens).toEqual(['(L)', '(Q)', 'B']);
    expect(order.quick).toBe(true);
    expect(order.family).toBe('B');
  });

  it('parses all twelve standard codes, including roll directions', () => {
    expect(STANDARD_ACTIONS).toHaveLength(12);
    ['F', 'B', 'SFL', 'SFR', 'SBL', 'SBR', 'C', 'X', 'S', 'R', 'KN', 'RO-FL'].forEach((notation) => {
      expect(parseOrder(notation).standard).toBe(notation);
    });
  });
});

describe('standard action geometry across six facings', () => {
  const origin = cube(0, 0, 0);
  const cases = [
    ['F', 0, 1],
    ['B', 3, 1],
    ['SFR', 1, 1],
    ['SFL', 5, 1],
    ['SBR', 2, 1],
    ['SBL', 4, 1],
    ['C', 0, 3],
    ['RO-FR', 1, 1],
    ['RO-FL', 5, 1],
    ['RO-BR', 2, 1],
    ['RO-BL', 4, 1],
  ];

  it.each(cases)('%s moves the printed cube delta from every facing', (standard, offset, distance) => {
    for (let facing = 0; facing < 6; facing += 1) {
      const preview = previewOrderGeometry(
        {position: origin, facing, posture: standard.startsWith('RO') ? 'prone' : 'standing'},
        standard,
      );
      expect(preview.facing).toBe(facing);
      expect(preview.position).toEqual(neighborInDirection(origin, (facing + offset) % 6, distance));
    }
  });

  it.each(['X', 'S', 'R', 'KN'])('%s holds the current hex and facing', (standard) => {
    for (let facing = 0; facing < 6; facing += 1) {
      const preview = previewOrderGeometry({position: origin, facing, posture: 'standing'}, standard);
      expect(preview.position).toEqual(origin);
      expect(preview.facing).toBe(facing);
    }
  });
});

describe('turn-before and turn-after ordering', () => {
  it('uses the new facing when the turn is written first', () => {
    const preview = previewOrderGeometry({position: cube(0, 0, 0), facing: 0}, '(L)F');
    expect(preview.facing).toBe(5);
    expect(preview.position).toEqual(neighborInDirection(cube(0, 0, 0), 5, 1));
  });

  it('moves on the original facing when the turn is written after', () => {
    const preview = previewOrderGeometry({position: cube(0, 0, 0), facing: 0}, 'F(L)');
    expect(preview.facing).toBe(5);
    expect(preview.position).toEqual(neighborInDirection(cube(0, 0, 0), 0, 1));
  });
});

describe('Quick Move', () => {
  it('adds one hex to a legal standard move', () => {
    const preview = previewOrderGeometry({position: cube(0, 0, 0), facing: 0}, '(Q)F');
    expect(preview.position).toEqual(neighborInDirection(cube(0, 0, 0), 0, 2));
  });

  it('executes Quick Move as two hexes and spends one movement phase', () => {
    let state = startedMatch();
    const start = state.gladiators[0].position;
    const facing = state.gladiators[0].facing;
    state = executeNotation(state, {g1: '(Q)F', g2: 'X'});
    expect(state.gladiators[0].position).toEqual(neighborInDirection(start, facing, 2));
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(1);
  });

  it.each(['C', 'KN', 'X'])('rejects (Q) with %s', (standard) => {
    const state = startedMatch();
    const result = validateOrder(state, state.gladiators[0], `(Q)${standard}`);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/Quick Move/);
    expect(result.errors.join(' ')).not.toMatch(/not allowed with standard action/);
  });

  it('rejects Quick Move used more than once (errata 6.4)', () => {
    const state = startedMatch();
    const result = validateOrder(state, state.gladiators[0], '(Q)(Q)F');
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/more than once/);
  });
});

describe('special-actions-allowed matrix', () => {
  const matrix = {
    F: {allowed: ['(Q)', '(L)', '(R)', '(K#)', '(TN)', '(SN)', '(RN)', '(LN#)'], denied: []},
    B: {allowed: ['(Q)', '(L)', '(R)'], denied: ['(K#)']},
    SFL: {allowed: ['(Q)', '(K#)'], denied: []},
    SFR: {allowed: ['(Q)', '(K#)'], denied: []},
    SBL: {allowed: ['(Q)', '(L)'], denied: ['(K#)']},
    SBR: {allowed: ['(Q)', '(R)'], denied: ['(K#)']},
    C: {allowed: [], denied: ['(Q)', '(L)', '(R)', '(K#)']},
    X: {allowed: ['(L)', '(R)', '(K#)'], denied: ['(Q)']},
    S: {allowed: ['(L)', '(R)'], denied: ['(Q)', '(K#)']},
    R: {allowed: ['(L)', '(R)'], denied: ['(Q)', '(K#)']},
    KN: {allowed: ['(L)', '(R)'], denied: ['(Q)', '(K#)']},
    RO: {allowed: ['(Q)'], denied: ['(L)', '(R)', '(K#)']},
  };

  it.each(Object.entries(matrix))('%s matches the tables-card matrix', (standard, row) => {
    row.allowed.forEach((special) => {
      expect(specialAllowedWith(standard, special)).toBe(true);
    });
    row.denied.forEach((special) => {
      expect(specialAllowedWith(standard, special)).toBe(false);
    });
  });

  it('rejects a charge that includes any special action', () => {
    const state = startedMatch();
    expect(validateOrder(state, state.gladiators[0], 'C(L)').ok).toBe(false);
  });

  it('allows only one turn with a stumble', () => {
    const state = withGladiator(startedMatch(), 'g1', {mustStumble: true});
    expect(validateOrder(state, state.gladiators[0], 'S(L)').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[0], 'S(L)(R)').ok).toBe(false);
  });
});

describe('special action legality', () => {
  it('kneels from standing and from prone, then stands on a later KN', () => {
    let state = startedMatch();
    state = executeNotation(state, {g1: 'KN', g2: 'X'});
    expect(state.gladiators[0].posture).toBe('kneeling');

    state = executeNotation(state, {g1: 'KN', g2: 'X'});
    expect(state.gladiators[0].posture).toBe('standing');

    state = withGladiator(state, 'g1', {posture: 'prone'});
    expect(validateOrder(state, state.gladiators[0], 'F').ok).toBe(false);
    state = executeNotation(state, {g1: 'KN', g2: 'X'});
    expect(state.gladiators[0].posture).toBe('kneeling');
  });

  it('rolls only while prone and remains prone', () => {
    let state = startedMatch();
    expect(validateOrder(state, state.gladiators[0], 'RO-FL').ok).toBe(false);
    state = withGladiator(state, 'g1', {posture: 'prone'});
    const start = state.gladiators[0].position;
    const facing = state.gladiators[0].facing;
    state = executeNotation(state, {g1: 'RO-FL', g2: 'X'});
    expect(state.gladiators[0].posture).toBe('prone');
    expect(state.gladiators[0].facing).toBe(facing);
    expect(state.gladiators[0].position).toEqual(
      neighborInDirection(start, (facing + 5) % 6, 1),
    );
  });

  it('requires a free hand and a nearby item for Recover', () => {
    let state = startedMatch();
    expect(validateOrder(state, state.gladiators[0], 'R').ok).toBe(false);

    state = reduce(state, {
      type: 'DROP_ITEM',
      payload: {kind: 'weapon', ownerId: 'g1'},
    });
    expect(validateOrder(state, state.gladiators[0], 'R').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[0], 'R(Q)').ok).toBe(false);
  });

  it('requires a dropped item in the kick hex and rejects backward kicks', () => {
    let state = startedMatch();
    expect(validateOrder(state, state.gladiators[0], 'F(K1)').ok).toBe(false);
    state = reduce(state, {
      type: 'DROP_ITEM',
      payload: {
        kind: 'shield',
        ownerId: 'g2',
        position: state.gladiators[0].position,
      },
    });
    expect(validateOrder(state, state.gladiators[0], 'X(K1)').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[0], 'B(K1)').ok).toBe(false);
  });

  it('parses and defers net specials with a clear M8 hook', () => {
    let state = startedMatch(['retiarius', 'heavy']);
    expect(validateOrder(state, state.gladiators[0], 'F(TN)').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[0], 'F(LN3)').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[0], 'F(SN)').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[1], 'F(RN)').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[1], 'F(TN)').ok).toBe(false);
    expect(validateOrder(state, state.gladiators[0], 'F(RN)(L)').ok).toBe(false);

    state = executeNotation(state, {g1: 'F(TN)', g2: 'X'});
    expect(state.log.some((entry) => entry.type === 'netAttacksHook' && entry.hook === 'M8')).toBe(true);
  });
});

describe('turn and phase sequence', () => {
  it('starts on turn 1 phase 1 and advances through eight phases', () => {
    let state = startedMatch(['light', 'light']);
    expect(state.turn).toBe(1);
    expect(state.phase).toBe(1);
    expect(PHASES_PER_TURN).toBe(8);

    for (let phase = 1; phase <= 8; phase += 1) {
      expect(state.phase).toBe(phase);
      state = finishCombatWindow(advancePhase(state));
    }

    expect(state.turn).toBe(2);
    expect(state.phase).toBe(1);
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(0);
  });

  it('advances ADVANCE_PHASE_STEP through stun, net, and combat without replaying movement', () => {
    let state = plotPhaseOrder(startedMatch(), 'g1', 'F');
    const start = state.gladiators[0].position;
    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    expect(state.phaseStep).toBe('stunRecovery');
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(1);
    const afterMove = state.gladiators[0].position;
    expect(cubeEquals(afterMove, start)).toBe(false);

    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    expect(state.phaseStep).toBe('netAttacks');
    expect(cubeEquals(state.gladiators[0].position, afterMove)).toBe(true);
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(1);

    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    expect(state.phaseStep).toBe('combat');
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(1);

    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    expect(state.phaseStep).toBe('combat');
    expect(state.combat?.revealed).toBe(true);
    state = resolveCombatPhase(state);
    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    expect(state.phase).toBe(2);
    expect(state.phaseStep).toBe('plot');
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(1);
  });

  it('records plot, movement, stun, net, and combat hooks in 4.3x order', () => {
    let state = plotPhaseOrder(startedMatch(), 'g1', 'F');
    state = advancePhase(state);
    const types = state.log.map((entry) => entry.type);
    expect(types.indexOf('movementExecuted')).toBeGreaterThan(types.indexOf('phaseOrderPlotted'));
    expect(types.indexOf('stunRecoveryHook')).toBeGreaterThan(types.indexOf('movementExecuted'));
    expect(types.indexOf('netAttacksHook')).toBeGreaterThan(types.indexOf('stunRecoveryHook'));
    expect(types.indexOf('combatThrowWindow')).toBeGreaterThan(types.indexOf('netAttacksHook'));
  });

  it.each([
    ['light', 6],
    ['medium', 5],
    ['heavy', 4],
    ['retiarius', 5],
  ])('%s may move in %i phases and then must stop', (type, allowance) => {
    let state = startedMatch([type, 'light']);
    expect(state.gladiators[0].moveAllowance).toBe(allowance);

    for (let used = 0; used < allowance; used += 1) {
      expect(remainingAllowance(state.gladiators[0])).toBe(allowance - used);
      state = executeNotation(state, {g1: 'X', g2: ''});
    }

    expect(remainingAllowance(state.gladiators[0])).toBe(0);
    expect(validateOrder(state, state.gladiators[0], 'F').ok).toBe(true);
    state = executeNotation(state, {g1: 'X', g2: ''});
    expect(state.gladiators[0].endurance?.exceededAllowance).toBe(true);
    expect(validateOrder(state, state.gladiators[0], 'F').ok).toBe(false);
    expect(validateOrder(state, state.gladiators[0], 'X').ok).toBe(false);
  });

  it('reduces remaining allowance when lostMovementPhases is present', () => {
    const state = withGladiator(startedMatch(['heavy', 'heavy']), 'g1', {lostMovementPhases: 1});
    expect(remainingAllowance(state.gladiators[0])).toBe(3);
  });

  it('rejects a stumble turn after lostMovementPhases exhausts the allowance', () => {
    const state = withGladiator(startedMatch(['heavy', 'heavy']), 'g1', {
      lostMovementPhases: 1,
      phasesMovedThisTurn: 3,
      mustStumble: true,
    });
    expect(remainingAllowance(state.gladiators[0])).toBe(0);
    expect(validateOrder(state, state.gladiators[0], 'S').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[0], 'S(L)').ok).toBe(false);
  });

  it('rejects movement plots for a prone ensnared gladiator (17.354)', () => {
    const state = withGladiator(startedMatch(), 'g1', {posture: 'prone', ensnared: true});
    expect(validateOrder(state, state.gladiators[0], 'KN').ok).toBe(false);
    expect(validateOrder(state, state.gladiators[0], 'RO-FL').ok).toBe(false);
    expect(validateOrder(state, state.gladiators[0], '').ok).toBe(true);
  });

  it('lets every reachable posture and pending-stumble combination plot a legal next order', () => {
    const cases = [
      {patch: {mustStumble: true}, legal: ['S'], illegal: ['F', 'KN']},
      {patch: {posture: 'prone'}, legal: ['KN', 'RO-FL'], illegal: ['F', 'S']},
      {patch: {posture: 'prone', mustStumble: true}, legal: ['KN', 'RO-FL'], illegal: ['F', 'S']},
      {patch: {posture: 'prone', ensnared: true}, legal: [''], illegal: ['KN', 'RO-FL', 'S']},
      {patch: {posture: 'prone', ensnared: true, mustStumble: true}, legal: [''], illegal: ['KN', 'S']},
      {patch: {ensnared: true, mustStumble: true}, legal: ['S'], illegal: ['S(L)', 'F']},
      {patch: {conscious: false, posture: 'prone', mustStumble: true}, legal: [], illegal: ['KN', 'S', '']},
    ];
    cases.forEach(({patch, legal, illegal}) => {
      const state = withGladiator(startedMatch(), 'g1', patch);
      legal.forEach((notation) => {
        expect(validateOrder(state, state.gladiators[0], notation).ok, `${JSON.stringify(patch)} ${notation}`).toBe(true);
      });
      illegal.forEach((notation) => {
        expect(validateOrder(state, state.gladiators[0], notation).ok, `${JSON.stringify(patch)} ${notation}`).toBe(false);
      });
    });
  });

  it('does not spend allowance on an unplotted phase or a stumble without a turn', () => {
    let state = startedMatch(['heavy', 'heavy']);
    state = finishCombatWindow(advancePhase(state));
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(0);

    state = withGladiator(state, 'g1', {mustStumble: true});
    state = executeNotation(state, {g1: 'S', g2: ''});
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(0);
  });

  it('treats an accepted illegal order as no movement (6.6)', () => {
    let state = startedMatch();
    state = {
      ...state,
      plots: {
        ...state.plots,
        g1: {...state.plots.g1, 1: {notation: 'C(Q)'}},
      },
    };
    const start = state.gladiators[0].position;
    state = advancePhase(state);
    expect(cubeEquals(state.gladiators[0].position, start)).toBe(true);
    expect(state.log.some((entry) => entry.type === 'illegalOrderTreatedAsNoMovement')).toBe(true);
  });

  it('skips the voluntary stumble fall check for an illegal S order (6.6)', () => {
    let state = createMatch({
      seed: 2,
      gladiators: [
        {
          type: 'medium',
          name: 'G1',
          overrides: {
            armorRoll: 4,
            characteristicRolls: [6, 1],
            characteristics: {tr: 12, st: -1, ag: 1, con: 2, w: 14},
          },
        },
        {
          type: 'heavy',
          name: 'G2',
          overrides: {
            armorRoll: 4,
            characteristicRolls: [6, 1],
            characteristics: {tr: 12, st: -1, ag: 1, con: 2, w: 14},
          },
        },
      ],
    });
    state = {
      ...state,
      plots: {
        ...state.plots,
        g1: {...state.plots.g1, 1: {notation: 'S(Q)'}},
        g2: {...state.plots.g2, 1: {notation: 'X'}},
      },
    };
    state = advancePhase(state);
    expect(state.log.some((entry) => (
      entry.type === 'stumbleFallCheck' && entry.gladiatorId === 'g1'
    ))).toBe(false);
    expect(state.gladiators[0].posture).toBe('standing');
    expect(state.log.some((entry) => (
      entry.type === 'illegalOrderTreatedAsNoMovement' && entry.gladiatorId === 'g1'
    ))).toBe(true);
  });

  it('still runs the fall check for a mandatory stumble', () => {
    let state = withGladiator(startedMatch(), 'g1', {mustStumble: true});
    state = executeNotation(state, {g1: 'S', g2: 'X'});
    expect(state.log.some((entry) => (
      entry.type === 'stumbleFallCheck' && entry.gladiatorId === 'g1'
    ))).toBe(true);
  });
});

describe('map-edge recentering', () => {
  it('shifts every gladiator equally and leaves dropped items in place', () => {
    let state = startedMatch();
    const first = cube(0, -6, 6);
    const second = cube(0, -2, 2);
    state = withGladiator(state, 'g1', {position: first, facing: 0});
    state = withGladiator(state, 'g2', {position: second, facing: 3});
    state = reduce(state, {
      type: 'DROP_ITEM',
      payload: {kind: 'weapon', position: cube(1, -6, 5), ownerId: null},
    });

    const movedFirst = neighborInDirection(first, 0, 1);
    const movedDistance = cubeDistance(movedFirst, second);
    const itemBefore = state.droppedItems[0].position;
    state = executeNotation(state, {g1: 'F', g2: 'X'});

    const afterFirst = state.gladiators[0];
    const afterSecond = state.gladiators[1];
    expect(cubeDistance(afterFirst.position, afterSecond.position)).toBe(movedDistance);
    expect(afterFirst.facing).toBe(0);
    expect(afterSecond.facing).toBe(3);
    expect(cubeDistance(afterFirst.position, cube(0, 0, 0))).toBeLessThanOrEqual(MAP_RADIUS);
    expect(cubeDistance(afterSecond.position, cube(0, 0, 0))).toBeLessThanOrEqual(MAP_RADIUS);
    expect(state.droppedItems[0].position).toEqual(itemBefore);
    expect(state.log.some((entry) => entry.type === 'mapRecentered')).toBe(true);

    const shift = cubeSubtract(afterFirst.position, neighborInDirection(first, 0, 1));
    expect(afterSecond.position).toEqual({
      q: second.q + shift.q,
      r: second.r + shift.r,
      s: second.s + shift.s,
    });
  });

  it('recenters a three-player charge so every gladiator stays on the printed map', () => {
    let state = startedMatch(['medium', 'medium', 'medium']);
    state = withGladiator(state, 'g1', {position: cube(3, 3, -6), facing: 3});
    state = withGladiator(state, 'g2', {position: cube(-1, -1, 2)});
    state = withGladiator(state, 'g3', {position: cube(3, -6, 3)});
    state = executeNotation(state, {g1: 'C', g2: 'X', g3: 'X'});

    state.gladiators.forEach((gladiator) => {
      expect(cubeDistance(gladiator.position, cube(0, 0, 0))).toBeLessThanOrEqual(MAP_RADIUS);
    });
    expect(state.log.some((entry) => entry.type === 'mapRecentered')).toBe(true);
  });

  it('round-trips plotted movement through JSON', () => {
    let state = executeNotation(startedMatch(), {g1: '(L)F', g2: 'X'});
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.gladiators[0].position).toEqual(state.gladiators[0].position);
    expect(restored.turn).toBe(state.turn);
    expect(restored.phase).toBe(state.phase);
  });
});
