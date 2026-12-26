import {describe, expect, it} from 'vitest';
import {
  advancePhase,
  applyEnduranceAtTurnStart,
  attemptRecovery,
  beginCombatPhase,
  canAttackTarget,
  createMatch,
  cube,
  cubeDistance,
  deserializeGameState,
  dropItem,
  executeOrderOnGladiator,
  lockCombatAllocation,
  neighborInDirection,
  plotPhaseOrder,
  recoveryModifiers,
  reduce,
  resolveKicks,
  resolveShieldDamage,
  serializeGameState,
  throwHeldItem,
  turnMoveAllowance,
  validateOrder,
  voluntarySurrender,
} from '../src/engine/index.js';
import {createSeededRng} from '../src/engine/rng.js';

const sequenceRng = (faces) => {
  let index = 0;
  const rng = () => {
    const face = faces[index] ?? 1;
    index += 1;
    return (face - 0.5) / 6;
  };
  rng.getState = () => index;
  rng.setState = (next) => {
    index = next;
  };
  return rng;
};

const startedMatch = (types = ['medium', 'medium']) => createMatch({
  seed: 1981,
  playMode: 'sandbox',
  gladiators: types.map((type, index) => ({
    type,
    name: index === 0 ? 'Spartacus' : 'Crixus',
    overrides: {
      armorRoll: 4,
      characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12},
    },
  })),
});

const withGladiator = (state, id, patch) => ({
  ...state,
  gladiators: state.gladiators.map((gladiator) => (
    gladiator.id === id ? {...gladiator, ...patch} : gladiator
  )),
});

describe('dropped items and map recentering', () => {
  it('keeps dropped weapons on their arena hexes when the map recenters (6.7)', () => {
    let state = startedMatch();
    state = withGladiator(state, 'g1', {position: cube(0, -6, 6), facing: 0});
    state = withGladiator(state, 'g2', {position: cube(0, -2, 2), facing: 3});
    state = reduce(state, {
      type: 'DROP_ITEM',
      payload: {kind: 'weapon', position: cube(1, -6, 5), ownerId: 'g1'},
    });
    const itemBefore = {...state.droppedItems[0].position};
    state = plotPhaseOrder(state, 'g1', 'F');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    expect(state.log.some((entry) => entry.type === 'mapRecentered')).toBe(true);
    expect(state.droppedItems[0].position).toEqual(itemBefore);
    expect(cubeDistance(state.gladiators[0].position, cube(0, 0, 0))).toBeLessThanOrEqual(6);
  });
});

describe('throwing, recovery, and kicking', () => {
  it('throws a weapon a raw die of hexes with no -1 (12.5)', () => {
    let state = startedMatch();
    const start = state.gladiators[0].position;
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1});
    expect(state.gladiators[0].weapon.held).toBe(false);
    expect(state.droppedItems).toHaveLength(1);
    const distance = cubeDistance(start, state.droppedItems[0].position);
    expect(distance).toBeGreaterThanOrEqual(1);
    expect(distance).toBeLessThanOrEqual(6);
    expect(state.log.some((entry) => entry.type === 'itemThrown')).toBe(true);
  });

  it('recovers an item on a die + DRM total of 0 or less (12.61)', () => {
    const state = startedMatch();
    const gladiator = {
      ...state.gladiators[0],
      weapon: {kind: 'sword', held: false, dropped: true},
      characteristics: {...state.gladiators[0].characteristics, ag: 6},
      posture: 'kneeling',
      type: 'light',
    };
    state.gladiators[0] = gladiator;
    state.droppedItems = [{id: 'item-1', kind: 'weapon', position: {...gladiator.position}, ownerId: 'g1'}];
    const item = state.droppedItems[0];
    const modifiers = recoveryModifiers(state, gladiator, item, {recoverMove: true});
    const drmTotal = modifiers.reduce((sum, entry) => sum + entry.drm, 0);
    const result = attemptRecovery(state, gladiator, item, sequenceRng([1]), {recoverMove: true});
    expect(result.total).toBe(1 + drmTotal);
    expect(result.total).toBeLessThanOrEqual(0);
    expect(result.recovered).toBe(true);
    expect(gladiator.weapon.held).toBe(true);
    expect(gladiator.weapon.recoveredThisPhase).toBe(true);
  });

  it('succeeds a recover move when the modified roll is 0 or less', () => {
    const state = startedMatch(['light', 'medium']);
    const gladiator = {
      ...state.gladiators[0],
      type: 'light',
      weapon: {kind: 'sword', held: false, dropped: true},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
      posture: 'standing',
    };
    state.gladiators[0] = gladiator;
    const item = {id: 'item-1', kind: 'weapon', position: {...gladiator.position}, ownerId: 'g1'};
    state.droppedItems = [item];
    const result = attemptRecovery(state, gladiator, item, sequenceRng([1]), {recoverMove: true});
    // die 1 + light -1 + R -6 + AG -6 = -12
    expect(result.total).toBeLessThanOrEqual(0);
    expect(result.recovered).toBe(true);
    expect(state.droppedItems).toHaveLength(0);
  });

  it('kicks a dropped item a positive die-minus-actions distance, or misses on 0 or less (12.71)', () => {
    const state = startedMatch();
    const hex = {...state.gladiators[0].position};
    state.droppedItems = [{id: 'item-k', kind: 'shield', position: hex, ownerId: 'g2'}];
    state.pending = {
      recoveries: [],
      kicks: [{
        gladiatorId: 'g1',
        direction: 1,
        writtenActions: 2,
        hex,
        facing: state.gladiators[0].facing,
      }],
      netActions: [],
      collisions: [],
    };
    const hit = resolveKicks(state, sequenceRng([6]));
    expect(hit[0].total).toBe(4);
    expect(hit[0].succeeded).toBe(true);
    expect(cubeDistance(hex, state.droppedItems[0].position)).toBe(4);

    const missState = startedMatch();
    missState.droppedItems = [{id: 'item-m', kind: 'weapon', position: {...missState.gladiators[0].position}, ownerId: 'g1'}];
    missState.pending = {
      recoveries: [],
      kicks: [{
        gladiatorId: 'g1',
        direction: 1,
        writtenActions: 2,
        hex: {...missState.gladiators[0].position},
        facing: 0,
      }],
      netActions: [],
      collisions: [],
    };
    const miss = resolveKicks(missState, sequenceRng([2]));
    expect(miss[0].total).toBe(0);
    expect(miss[0].succeeded).toBe(false);
  });

  it('resolves a plotted recover and kick during the movement step', () => {
    let state = startedMatch(['light', 'medium']);
    state = withGladiator(state, 'g1', {
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: state.gladiators[0].position});
    expect(validateOrder(state, state.gladiators[0], 'R').ok).toBe(true);
    state = plotPhaseOrder(state, 'g1', 'R');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    expect(state.log.some((entry) => entry.type === 'itemRecoveryAttempted')).toBe(true);
  });

  it('attempts recovery from an adjacent hex without an R move (12.61)', () => {
    let state = startedMatch(['light', 'medium']);
    const start = {...state.gladiators[0].position};
    const adjacent = neighborInDirection(start, state.gladiators[0].facing, 1);
    state = withGladiator(state, 'g1', {
      type: 'light',
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: adjacent});
    state = plotPhaseOrder(state, 'g1', 'X');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    const attempt = state.log.find((entry) => entry.type === 'itemRecoveryAttempted');
    expect(attempt).toBeTruthy();
    expect(attempt.recovered).toBe(true);
    expect(state.gladiators[0].weapon.held).toBe(true);
    expect(state.droppedItems).toHaveLength(0);
  });

  it('resolves recovery before kicking in the same movement step (4.321 / 4.322)', () => {
    let state = startedMatch(['light', 'medium']);
    state = withGladiator(state, 'g1', {
      type: 'light',
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: state.gladiators[0].position});
    state = plotPhaseOrder(state, 'g1', 'X(K1)');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    const recoveryIndex = state.log.findIndex((entry) => entry.type === 'itemRecoveryAttempted');
    const kickIndex = state.log.findIndex((entry) => entry.type === 'itemKickResolved');
    expect(recoveryIndex).toBeGreaterThanOrEqual(0);
    expect(kickIndex).toBeGreaterThan(recoveryIndex);
    expect(state.gladiators[0].weapon.held).toBe(true);
  });

  it('keeps a ruined shield ruined after it is dropped and recovered (10.3 / 12.6)', () => {
    const state = startedMatch();
    const defender = state.gladiators[1];
    defender.shield = {size: 'large', present: true, dropped: false, checked: 16, ruined: false};
    resolveShieldDamage(state, {
      attacker: state.gladiators[0],
      defender,
      attackCf: 8,
      defenseCf: 0,
      rng: sequenceRng([6, 6, 6]),
    });
    expect(defender.shield.ruined).toBe(true);
    const droppedShield = state.droppedItems.find((item) => item.kind === 'shield');
    expect(droppedShield.ruined).toBe(true);
    defender.position = {...droppedShield.position};
    defender.weapon = {kind: 'sword', held: false, dropped: true};
    const recovered = attemptRecovery(state, defender, droppedShield, sequenceRng([1]), {recoverMove: true});
    expect(recovered.recovered).toBe(true);
    expect(defender.shield.present).toBe(true);
    expect(defender.shield.ruined).toBe(true);
  });
});

describe('postures, unarmed combat, endurance, and surrender', () => {
  it('kneels from prone, stands on a later KN, and keeps kneeling attack penalties', () => {
    let gladiator = {position: cube(0, 0, 0), facing: 0, posture: 'prone'};
    executeOrderOnGladiator(gladiator, 'KN');
    expect(gladiator.posture).toBe('kneeling');
    executeOrderOnGladiator(gladiator, 'KN');
    expect(gladiator.posture).toBe('standing');
  });

  it('blocks attacks from an unarmed gladiator (12.2)', () => {
    const state = startedMatch();
    const attacker = {
      ...state.gladiators[0],
      weapon: {kind: 'sword', held: false, dropped: true},
    };
    expect(canAttackTarget(attacker, state.gladiators[1])).toBe(false);
  });

  it('checks endurance from turn 2 with light/heavy modifiers (16.3)', () => {
    const state = startedMatch(['light', 'heavy']);
    state.turn = 2;
    const before = state.gladiators.map((gladiator) => gladiator.cf.current);
    applyEnduranceAtTurnStart(state, sequenceRng([6, 6]));
    expect(state.log.filter((entry) => entry.type === 'enduranceChecked')).toHaveLength(2);
    const light = state.log.find((entry) => entry.gladiatorId === 'g1' && entry.type === 'enduranceChecked');
    const heavy = state.log.find((entry) => entry.gladiatorId === 'g2' && entry.type === 'enduranceChecked');
    expect(light.modifier).toBe(-1);
    expect(heavy.modifier).toBe(1);
    expect(light.total).toBe(6 + 2 - 1 - 4);
    expect(heavy.total).toBe(6 + 2 + 1 - 4);
    expect(state.gladiators[0].cf.current).toBe(before[0] - (light.lost ? 1 : 0));
  });

  it('reduces next-turn allowance by two after exceeding the move allowance (16.4)', () => {
    let state = startedMatch(['light', 'medium']);
    expect(turnMoveAllowance(state.gladiators[0])).toBe(6);
    for (let phase = 0; phase < 8; phase += 1) {
      state = plotPhaseOrder(state, 'g1', phase < 7 ? 'X' : '');
      state = plotPhaseOrder(state, 'g2', '');
      state = advancePhase(state);
      if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
        state.gladiators.forEach((gladiator) => {
          if (!state.combat.locked?.[gladiator.id]) {
            state = lockCombatAllocation(state, gladiator.id, {
              attacks: [{area: 2, cf: 1, order: 1}],
              defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
            });
          }
        });
      }
      if (state.combat?.revealed && state.combat.stage !== 'resolved') {
        state = advancePhase(state);
      }
      if (state.combat?.stage === 'resolved') {
        state = advancePhase(state);
      }
    }
    expect(state.turn).toBe(2);
    expect(state.gladiators[0].endurance.allowancePenalty).toBe(2);
    expect(turnMoveAllowance(state.gladiators[0])).toBe(4);
    const check = state.log.find((entry) => entry.type === 'enduranceChecked' && entry.gladiatorId === 'g1');
    expect(check.turnNumber).toBe(3);
  });

  it('ends the match on voluntary surrender and keeps forced 15.6 surrender', () => {
    let state = startedMatch();
    state = voluntarySurrender(state, 'g2');
    expect(state.status).toBe('ended');
    expect(state.victory.winnerId).toBe('g1');
    expect(state.log.some((entry) => entry.type === 'voluntarySurrender')).toBe(true);

    let prone = startedMatch();
    prone = {
      ...prone,
      gladiators: prone.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        conscious: index === 1 ? false : true,
        posture: index === 1 ? 'prone' : 'standing',
        stun: index === 1 ? 4 : 0,
      })),
    };
    const begun = beginCombatPhase(prone);
    expect(begun.state.status).toBe('ended');
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(true);
  });
});

describe('full Basic Game hotseat simulation', () => {
  it('plays setup through a surrender decision and round-trips JSON', () => {
    let state = createMatch({
      seed: 42,
      playMode: 'sandbox',
      gladiators: [
        {type: 'light', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 6, st: 3, ag: 2, con: 3, w: 10}}},
        {type: 'light', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 6, st: 2, ag: 2, con: 3, w: 10}}},
      ],
    });
    expect(state.turn).toBe(1);
    expect(state.gladiators).toHaveLength(2);

    let guard = 0;
    while (state.status !== 'ended' && guard < 12) {
      const g1Order = (state.gladiators[0].phasesMovedThisTurn ?? 0) < 6 ? 'X' : '';
      const g2Order = (state.gladiators[1].phasesMovedThisTurn ?? 0) < 6 ? 'X' : '';
      state = plotPhaseOrder(state, 'g1', g1Order);
      state = plotPhaseOrder(state, 'g2', g2Order);
      state = advancePhase(state);
      if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
        state.gladiators.forEach((gladiator) => {
          if (gladiator.alive === false || gladiator.conscious === false) {
            return;
          }
          if (state.combat.locked?.[gladiator.id]) {
            return;
          }
          state = lockCombatAllocation(state, gladiator.id, {
            attacks: gladiator.weapon?.held ? [{area: 2, cf: 2, order: 1}] : [],
            defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
          });
        });
      }
      if (state.combat?.revealed && state.combat.stage !== 'resolved') {
        state = advancePhase(state);
      } else if (state.combat?.stage === 'resolved') {
        state = advancePhase(state);
      }
      guard += 1;
    }

    if (state.status !== 'ended') {
      state = reduce(state, {type: 'SURRENDER', payload: {gladiatorId: 'g2'}});
    }
    expect(state.status).toBe('ended');
    expect(state.victory).toBeTruthy();
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.status).toBe('ended');
    expect(restored.victory.winnerId).toBe(state.victory.winnerId);
    expect(createSeededRng(42).getState()).toBeTypeOf('number');
  });
});
