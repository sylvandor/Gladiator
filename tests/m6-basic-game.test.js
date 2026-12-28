import {describe, expect, it} from 'vitest';
import {
  advancePhase,
  advancePhaseStep,
  applyEnduranceAtTurnStart,
  attemptRecovery,
  beginCombatPhase,
  canAttackTarget,
  createMatch,
  cube,
  cubeDistance,
  cubeEquals,
  deserializeGameState,
  dropItem,
  executeOrderOnGladiator,
  getRedactedStateForPlayer,
  handsInUse,
  impactModifiers,
  acknowledgeCombatHandoff,
  acknowledgeHandoff,
  lockCombatAllocation,
  lockGladiatorPlot,
  logSheetModel,
  lookupWoundStun,
  neighborInDirection,
  plotPhaseOrder,
  plotTurnPhaseOrder,
  prepareCombatSequence,
  resolveNextPhase,
  recoveryModifiers,
  reduce,
  remainingAllowance,
  availableCombatFactors,
  holdsWeapon,
  positionalAdvantageForGladiator,
  resolveCombatPhase,
  resolveKicks,
  resolveShieldDamage,
  serializeGameState,
  throwHeldItem,
  turnMoveAllowance,
  validateOrder,
  voluntarySurrender,
} from '../src/engine/index.js';
import {createSeededRng, rolld6} from '../src/engine/rng.js';
import {combatResolutionActorId, logSheetsForDisplay, recoverImpliedByNotation, restoredPlotAssignment} from '../src/ui/format.js';
import {renderActionLog} from '../src/ui/plotView.js';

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

const inCombat = (state, {revealed = true} = {}) => ({
  ...state,
  phaseStep: 'combat',
  combat: {
    stage: revealed ? 'revealed' : 'allocating',
    allocations: {},
    engagements: [],
    revealed,
  },
});

const plotRecover = (state, gladiatorId, notation) =>
  plotPhaseOrder(state, gladiatorId, {notation, recover: true});

const rngStateForFirstFace = (face) => {
  for (let candidate = 1; candidate < 200000; candidate += 1) {
    const rng = createSeededRng(0);
    rng.setState(candidate);
    if (rolld6(rng) === face) {
      return candidate;
    }
  }
  throw new Error(`No rng state for face ${face}`);
};

const stillTrace = {
  hexesForward: 0,
  hexesSidestepForward: 0,
  hexesBackward: 0,
  rolling: false,
  recovering: false,
  stumbling: false,
};

describe('dropped items and map recentering', () => {
  it('keeps dropped weapons on their arena hexes when the map recenters (6.7)', () => {
    let state = startedMatch();
    state = withGladiator(state, 'g1', {position: cube(0, -6, 6), facing: 0});
    state = withGladiator(state, 'g2', {position: cube(0, -2, 2), facing: 3});
    state = reduce(state, {
      type: 'DROP_ITEM',
      payload: {kind: 'weapon', position: cube(2, -6, 4)},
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
    let state = inCombat(startedMatch());
    const start = state.gladiators[0].position;
    state = {...state, rngState: rngStateForFirstFace(4)};
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    expect(state.gladiators[0].weapon.held).toBe(false);
    expect(state.droppedItems).toHaveLength(1);
    const thrown = state.log.find((entry) => entry.type === 'itemThrown');
    const distance = cubeDistance(start, state.droppedItems[0].position);
    expect(thrown.distanceRoll).toBe(4);
    expect(distance).toBe(4);
    expect(distance).toBe(thrown.distanceRoll);
  });

  it('rejects a throw during plotting, allocation, and a prone throw (12.5 / 15.3)', () => {
    const plotting = startedMatch();
    expect(() => throwHeldItem(plotting, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2}))
      .toThrow(/combat resolution/);
    const allocating = inCombat(startedMatch(), {revealed: false});
    expect(() => throwHeldItem(allocating, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2}))
      .toThrow(/combat resolution/);
    const prone = inCombat(withGladiator(startedMatch(), 'g1', {posture: 'prone'}));
    expect(() => throwHeldItem(prone, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2}))
      .toThrow(/prone/);
  });

  it('resolves a thrown sword on CRT column 0 with PA and defense as dice modifiers (12.52 / 12.53)', () => {
    let state = inCombat(startedMatch());
    const landing = neighborInDirection(state.gladiators[0].position, state.gladiators[0].facing, 1);
    state = withGladiator(state, 'g2', {position: landing, facing: (state.gladiators[0].facing + 3) % 6});
    state.combat.allocations = {
      g2: {defense: {2: 1}, attacks: [], hidden: false},
    };
    state.rngState = rngStateForFirstFace(1);
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const hit = state.log.find((entry) => entry.type === 'thrownWeaponHit');
    expect(hit).toBeTruthy();
    expect(hit.column).toBe(0);
    expect(hit.defenseCf).toBe(1);
    expect(hit.diceModifier).toBe((hit.positional ?? 0) - 1);
  });

  it('adds the 9.34 negative-CF bonus to thrown-weapon CRT rolls (12.52)', () => {
    let state = inCombat(startedMatch());
    const landing = neighborInDirection(state.gladiators[0].position, state.gladiators[0].facing, 1);
    state = withGladiator(state, 'g2', {
      position: landing,
      facing: (state.gladiators[0].facing + 3) % 6,
      cf: {current: -3, max: state.gladiators[1].cf.max},
      stun: 4,
    });
    state.combat.allocations = {
      g2: {defense: {2: 0}, attacks: [], hidden: false},
    };
    state.rngState = rngStateForFirstFace(1);
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const hit = state.log.find((entry) => entry.type === 'thrownWeaponHit');
    expect(hit).toBeTruthy();
    expect(hit.negativeCfBonus).toBe(3);
    expect(hit.modifiedRoll).toBe(hit.dice + hit.diceModifier + 3);
  });

  it('uses 8.12 pre-rotation facing for thrown-weapon positional modifiers (12.52)', () => {
    let state = startedMatch();
    const origin = cube(0, 0, 0);
    const rear = neighborInDirection(origin, 3);
    state = withGladiator(state, 'g1', {position: rear, facing: 0});
    state = withGladiator(state, 'g2', {position: origin, facing: 0});
    state = plotPhaseOrder(state, 'g1', 'X');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhaseStep(state);
    state = advancePhaseStep(state);
    state = advancePhaseStep(state);
    state = advancePhaseStep(state);
    expect(state.phaseStep).toBe('combat');
    expect(state.combat?.engagements?.[0]?.rotated?.g2).toBe(true);
    expect(positionalAdvantageForGladiator(state, 'g1').total).toBe(6);
    state.combat.revealed = true;
    state.combat.allocations = {
      g2: {defense: {2: 0}, attacks: [], hidden: false},
    };
    state.rngState = rngStateForFirstFace(1);
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const hit = state.log.find((entry) => entry.type === 'thrownWeaponHit');
    expect(hit).toBeTruthy();
    expect(hit.positional).toBe(6);
  });

  it('adds the stumble positional modifier from the executed order, not a pending next-phase flag (8.21 / 12.52)', () => {
    let standing = inCombat(startedMatch());
    const landing = neighborInDirection(standing.gladiators[0].position, standing.gladiators[0].facing, 1);
    standing = withGladiator(standing, 'g2', {
      position: landing,
      facing: (standing.gladiators[0].facing + 3) % 6,
      mustStumble: true,
    });
    standing.executed = {
      ...standing.executed,
      g2: {...(standing.executed?.g2 ?? {}), [standing.phase]: {notation: 'X'}},
    };
    standing.rngState = rngStateForFirstFace(1);
    standing = throwHeldItem(standing, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const pendingHit = standing.log.find((entry) => entry.type === 'thrownWeaponHit');

    let stumbling = inCombat(startedMatch());
    stumbling = withGladiator(stumbling, 'g2', {
      position: landing,
      facing: (stumbling.gladiators[0].facing + 3) % 6,
      mustStumble: false,
    });
    stumbling.executed = {
      ...stumbling.executed,
      g2: {...(stumbling.executed?.g2 ?? {}), [stumbling.phase]: {notation: 'S'}},
    };
    stumbling.rngState = rngStateForFirstFace(1);
    stumbling = throwHeldItem(stumbling, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const stumbleHit = stumbling.log.find((entry) => entry.type === 'thrownWeaponHit');
    expect(stumbleHit.positional).toBe((pendingHit.positional ?? 0) + 2);
  });

  it('stuns from a thrown shield only when thrown at the head (12.51)', () => {
    let miss = inCombat(startedMatch());
    const landing = neighborInDirection(miss.gladiators[0].position, miss.gladiators[0].facing, 1);
    miss = withGladiator(miss, 'g2', {position: landing});
    miss.rngState = rngStateForFirstFace(1);
    miss = throwHeldItem(miss, {gladiatorId: 'g1', kind: 'shield', direction: 1, atHead: false});
    expect(miss.log.some((entry) => entry.type === 'thrownShieldNoEffect')).toBe(true);
    expect(miss.gladiators[1].stun ?? 0).toBe(0);

    let hit = inCombat(startedMatch());
    hit = withGladiator(hit, 'g2', {position: landing});
    const rngState = rngStateForFirstFace(1);
    const rng = createSeededRng(0);
    rng.setState(rngState);
    expect(rolld6(rng)).toBe(1);
    const expectedDice = rolld6(rng) + rolld6(rng);
    const expectedTotal = expectedDice - 1;
    const expectedStun = lookupWoundStun(expectedTotal).stun;
    hit.rngState = rngState;
    hit = throwHeldItem(hit, {gladiatorId: 'g1', kind: 'shield', direction: 1, atHead: true});
    const stunHit = hit.log.find((entry) => entry.type === 'thrownShieldHit');
    expect(stunHit).toBeTruthy();
    expect(stunHit.area).toBe(1);
    expect(stunHit.dice).toBe(expectedDice);
    expect(stunHit.total).toBe(expectedTotal);
    expect(stunHit.stun).toBe(expectedStun);
    expect(hit.gladiators[1].stun).toBe(expectedStun);
  });

  it('applies head defense CF to a thrown shield and reduces remaining attacks by the stun (12.53 / 11.2)', () => {
    let state = startedMatch();
    const landing = neighborInDirection(state.gladiators[0].position, state.gladiators[0].facing, 1);
    state = withGladiator(state, 'g2', {
      position: landing,
      facing: (state.gladiators[0].facing + 3) % 6,
    });
    state = beginCombatPhase(state).state;
    state.combat.allocations = {
      g1: {attacks: [], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}, hidden: false},
      g2: {attacks: [{area: 2, cf: 4, order: 1}], defense: {1: 6, 2: 0, 3: 0, 4: 0, 5: 0}, hidden: false},
    };
    state.combat.revealed = true;
    state.combat.stage = 'revealed';
    state.combat.locked = {g1: true, g2: true};
    state = prepareCombatSequence(state);
    let rngState = null;
    for (let candidate = 1; candidate < 200000; candidate += 1) {
      const rng = createSeededRng(0);
      rng.setState(candidate);
      if (rolld6(rng) !== 1) {
        continue;
      }
      const stunDice = rolld6(rng) + rolld6(rng);
      if (stunDice - 1 >= 9) {
        rngState = candidate;
        break;
      }
    }
    expect(rngState).toBeTruthy();
    const rng = createSeededRng(0);
    rng.setState(rngState);
    expect(rolld6(rng)).toBe(1);
    const expectedDice = rolld6(rng) + rolld6(rng);
    const undefendedStun = lookupWoundStun(expectedDice - 1).stun;
    const defendedStun = lookupWoundStun(expectedDice - 1 - 6).stun;
    expect(defendedStun).toBeLessThan(undefendedStun);
    state.rngState = rngState;
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'shield', direction: 1, atHead: true});
    const hit = state.log.find((entry) => entry.type === 'thrownShieldHit');
    expect(hit.defenseCf).toBe(6);
    expect(hit.dice).toBe(expectedDice);
    expect(hit.total).toBe(expectedDice - 1 - 6);
    expect(hit.stun).toBe(defendedStun);
    expect(state.gladiators[1].stun).toBe(defendedStun);
    const remaining = state.combat.attacks.find((attack) => attack.attackerId === 'g2');
    expect(remaining.cfDelta).toBe(-defendedStun);
    expect(remaining.cf + remaining.cfDelta).toBe(4 - defendedStun);
  });

  it('deducts thrown-weapon wound CF loss from the defender remaining attacks (8.46 / 8.461)', () => {
    let state = startedMatch();
    const landing = neighborInDirection(state.gladiators[0].position, state.gladiators[0].facing, 1);
    state = withGladiator(state, 'g2', {position: landing, facing: (state.gladiators[0].facing + 3) % 6});
    state = beginCombatPhase(state).state;
    state.combat.allocations = {
      g1: {attacks: [], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}, hidden: false},
      g2: {attacks: [{area: 2, cf: 4, order: 1}], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}, hidden: false},
    };
    state.combat.revealed = true;
    state.combat.stage = 'revealed';
    state.combat.locked = {g1: true, g2: true};
    state = prepareCombatSequence(state);
    const cfBefore = state.gladiators[1].cf.current;
    let wounded = null;
    for (let candidate = 1; candidate < 200000; candidate += 1) {
      const probe = throwHeldItem({...state, rngState: candidate}, {
        gladiatorId: 'g1',
        kind: 'weapon',
        direction: 1,
        area: 2,
      });
      const hit = probe.log.find((entry) => entry.type === 'thrownWeaponHit');
      if (hit?.damage?.applied?.cfLoss > 0) {
        wounded = probe;
        break;
      }
    }
    expect(wounded).toBeTruthy();
    const hit = wounded.log.find((entry) => entry.type === 'thrownWeaponHit');
    const cfLoss = hit.damage.applied.cfLoss;
    expect(wounded.gladiators[1].cf.current).toBe(cfBefore - cfLoss);
    const remaining = wounded.combat.attacks.find((attack) => attack.attackerId === 'g2');
    expect(remaining.cfDelta).toBe(-cfLoss);
    expect(remaining.cf + remaining.cfDelta).toBe(4 - cfLoss);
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

  it('recovers only when die + DRM is 0 or less, including a non-6 agility (12.61)', () => {
    const state = startedMatch();
    const gladiator = {
      ...state.gladiators[0],
      weapon: {kind: 'sword', held: false, dropped: true},
      characteristics: {...state.gladiators[0].characteristics, ag: 3},
      posture: 'standing',
      type: 'medium',
      stun: 0,
    };
    state.gladiators[0] = gladiator;
    state.droppedItems = [{id: 'item-1', kind: 'weapon', position: {...gladiator.position}, ownerId: 'g1'}];
    const item = state.droppedItems[0];
    const modifiers = recoveryModifiers(state, gladiator, item, {recoverMove: false});
    const drmTotal = modifiers.reduce((sum, entry) => sum + entry.drm, 0);
    expect(drmTotal).toBe(-3);

    const successGladiator = {...gladiator, weapon: {kind: 'sword', held: false, dropped: true}};
    const successState = {
      ...state,
      gladiators: [successGladiator, state.gladiators[1]],
      droppedItems: [{...item}],
    };
    const success = attemptRecovery(successState, successGladiator, successState.droppedItems[0], sequenceRng([3]), {recoverMove: false});
    expect(success.total).toBe(0);
    expect(success.recovered).toBe(true);

    const failGladiator = {...gladiator, weapon: {kind: 'sword', held: false, dropped: true}};
    const failState = {
      ...state,
      gladiators: [failGladiator, state.gladiators[1]],
      droppedItems: [{...item}],
    };
    const failure = attemptRecovery(failState, failGladiator, failState.droppedItems[0], sequenceRng([4]), {recoverMove: false});
    expect(failure.total).toBe(1);
    expect(failure.recovered).toBe(false);
    expect(failGladiator.weapon.held).toBe(false);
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

  it('implies recovery only for a true R order, not a roll (12.61)', () => {
    expect(recoverImpliedByNotation('R')).toBe(true);
    expect(recoverImpliedByNotation('(L)R')).toBe(true);
    expect(recoverImpliedByNotation('R(R)')).toBe(true);
    expect(recoverImpliedByNotation('RO-FL')).toBe(false);
    expect(recoverImpliedByNotation('RO-FR')).toBe(false);
    expect(recoverImpliedByNotation('RO-BL')).toBe(false);
    expect(recoverImpliedByNotation('RO-BR')).toBe(false);
    expect(recoverImpliedByNotation('(Q)RO-FL')).toBe(false);
    expect(recoverImpliedByNotation('X')).toBe(false);
  });

  it('does not recover unless the player elects to try (12.61)', () => {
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
    expect(state.log.some((entry) => entry.type === 'itemRecoveryAttempted')).toBe(false);
    expect(state.gladiators[0].weapon.held).toBe(false);
    expect(state.droppedItems).toHaveLength(1);
  });

  it('attempts recovery from an adjacent hex without an R move when elected (12.61)', () => {
    let state = startedMatch(['light', 'medium']);
    const start = {...state.gladiators[0].position};
    const adjacent = neighborInDirection(start, state.gladiators[0].facing, 1);
    state = withGladiator(state, 'g1', {
      type: 'light',
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: adjacent});
    state = plotRecover(state, 'g1', 'X');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    const attempt = state.log.find((entry) => entry.type === 'itemRecoveryAttempted');
    expect(attempt).toBeTruthy();
    expect(attempt.recovered).toBe(true);
    expect(state.gladiators[0].weapon.held).toBe(true);
    expect(state.droppedItems).toHaveLength(0);
  });

  it('lets a plotted kick proceed when recovery is not elected (12.7 / 12.61)', () => {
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
    expect(state.log.some((entry) => entry.type === 'itemRecoveryAttempted')).toBe(false);
    const kick = state.log.find((entry) => entry.type === 'itemKickResolved');
    expect(kick).toBeTruthy();
    expect(kick.reason).not.toBe('no item in kick hex');
    expect(state.gladiators[0].weapon.held).toBe(false);
    expect(state.droppedItems).toHaveLength(1);
  });

  it('resolves an elected recovery before kicking in the same movement step (4.321 / 4.322)', () => {
    let state = startedMatch(['light', 'medium']);
    state = withGladiator(state, 'g1', {
      type: 'light',
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: state.gladiators[0].position});
    state = plotRecover(state, 'g1', 'X(K1)');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    const recoveryIndex = state.log.findIndex((entry) => entry.type === 'itemRecoveryAttempted');
    const kickIndex = state.log.findIndex((entry) => entry.type === 'itemKickResolved');
    expect(recoveryIndex).toBeGreaterThanOrEqual(0);
    expect(kickIndex).toBeGreaterThan(recoveryIndex);
  });

  it('attempts recovery when a charge passes a dropped weapon and applies the leaving-hex DRM (12.61)', () => {
    let state = startedMatch(['light', 'medium']);
    const start = {...state.gladiators[0].position};
    const mid = neighborInDirection(start, state.gladiators[0].facing, 2);
    state = withGladiator(state, 'g1', {
      type: 'light',
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: mid});
    state = plotRecover(state, 'g1', 'C');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    const attempt = state.log.find((entry) => entry.type === 'itemRecoveryAttempted');
    expect(attempt).toBeTruthy();
    expect(attempt.modifiers.some((entry) => entry.reason === 'moving out of starting hex' && entry.drm === 1)).toBe(true);
    expect(attempt.modifiers.some((entry) => entry.reason === 'Charge' && entry.drm === 2)).toBe(true);
  });

  it('assigns unique dropped-item ids after a recovery and removes only the recovered item', () => {
    let state = startedMatch();
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: state.gladiators[0].position});
    state = dropItem(state, {kind: 'shield', ownerId: 'g2', position: state.gladiators[1].position});
    expect(state.droppedItems.map((item) => item.id)).toEqual(['item-1', 'item-2']);
    const first = state.droppedItems[0];
    state.gladiators[0].weapon = {kind: 'sword', held: false, dropped: true};
    const recovered = attemptRecovery(state, state.gladiators[0], first, sequenceRng([1]), {recoverMove: true});
    expect(recovered.recovered).toBe(true);
    expect(state.droppedItems).toHaveLength(1);
    expect(state.droppedItems[0].id).toBe('item-2');
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: state.gladiators[0].position});
    const ids = state.droppedItems.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('item-2');
    expect(ids).not.toContain('item-1');
  });

  it('cancels unresolved melee attacks after the attacker throws the weapon (12.5 / 12.2)', () => {
    let state = startedMatch();
    const origin = cube(0, 0, 0);
    state = withGladiator(state, 'g1', {position: origin, facing: 0});
    state = withGladiator(state, 'g2', {
      position: neighborInDirection(origin, 0, 1),
      facing: 3,
    });
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 3, order: 1}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    expect(state.combat.revealed).toBe(true);
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 4, area: 2});
    expect(state.gladiators[0].weapon.held).toBe(false);
    state = resolveCombatPhase(state);
    expect(state.log.some((entry) => entry.type === 'combatAttackResolved' && entry.attackerId === 'g1')).toBe(false);
    expect(state.combat.attacks.find((attack) => attack.attackerId === 'g1')?.cancelled).toBe(true);
  });

  it('keeps a recovered weapon or shield\'s own kind, size, and damage (12.6)', () => {
    let state = startedMatch(['medium', 'retiarius']);
    state.gladiators[1].weapon = {kind: 'trident', held: true, dropped: false, recoveredThisPhase: false};
    state = dropItem(state, {
      kind: 'weapon',
      ownerId: 'g2',
      position: state.gladiators[0].position,
    });
    state.gladiators[0].weapon = {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false};
    const recoveredWeapon = attemptRecovery(
      state,
      state.gladiators[0],
      state.droppedItems[0],
      sequenceRng([1]),
      {recoverMove: true},
    );
    expect(recoveredWeapon.recovered).toBe(true);
    expect(state.gladiators[0].weapon.kind).toBe('trident');

    state = startedMatch();
    state.gladiators[1].shield = {
      size: 'large',
      present: true,
      dropped: false,
      integrity: 4,
      checked: 12,
      ruined: false,
    };
    state = dropItem(state, {
      kind: 'shield',
      ownerId: 'g2',
      position: state.gladiators[0].position,
    });
    state.gladiators[0].shield = {
      size: 'small',
      present: false,
      dropped: true,
      integrity: 0,
      checked: 0,
      ruined: false,
    };
    state.gladiators[0].weapon = {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false};
    const recoveredShield = attemptRecovery(
      state,
      state.gladiators[0],
      state.droppedItems.find((item) => item.kind === 'shield'),
      sequenceRng([1]),
      {recoverMove: true},
    );
    expect(recoveredShield.recovered).toBe(true);
    expect(state.gladiators[0].shield.size).toBe('large');
    expect(state.gladiators[0].shield.checked).toBe(12);
    expect(state.gladiators[0].shield.integrity).toBe(4);
  });

  it('kicks using facing at the kick token, not only the start or end facing (12.41 / 12.7)', () => {
    const kickUntilSuccess = (notation, itemHex) => {
      for (let candidate = 1; candidate < 4000; candidate += 1) {
        let state = startedMatch(['light', 'medium']);
        const start = cube(0, 0, 0);
        state = withGladiator(state, 'g1', {position: start, facing: 0});
        state = withGladiator(state, 'g2', {position: cube(0, 4, -4), facing: 3});
        state.droppedItems = [{id: 'item-k', kind: 'weapon', position: itemHex(start), ownerId: 'g2'}];
        state = plotPhaseOrder(state, 'g1', notation);
        state = plotPhaseOrder(state, 'g2', 'X');
        state = {...state, rngState: candidate};
        state = advancePhase(state);
        const kick = state.log.find((entry) => entry.type === 'itemKickResolved');
        if (kick?.succeeded) {
          return {state, kick, start};
        }
      }
      throw new Error(`No successful kick for ${notation}`);
    };

    const turned = kickUntilSuccess('(R)(K1)X', (start) => start);
    const afterRight = neighborInDirection(turned.start, 1, turned.kick.total);
    expect(turned.state.droppedItems[0].position).toEqual(afterRight);

    const laterTurn = kickUntilSuccess('F(K1)(R)', (start) => neighborInDirection(start, 0, 1));
    const afterForwardKick = neighborInDirection(neighborInDirection(laterTurn.start, 0, 1), 0, laterTurn.kick.total);
    expect(laterTurn.state.droppedItems[0].position).toEqual(afterForwardKick);
  });

  it('does not kick from a hex the fighter never reached after a stationary stop (12.7)', () => {
    let state = startedMatch(['light', 'medium']);
    const start = cube(0, 0, 0);
    const stopHex = neighborInDirection(start, 0, 1);
    const farHex = neighborInDirection(start, 0, 2);
    state = withGladiator(state, 'g1', {position: start, facing: 0});
    state = withGladiator(state, 'g2', {position: stopHex, facing: 3});
    state = dropItem(state, {kind: 'weapon', ownerId: 'g2', position: farHex});
    state = plotPhaseOrder(state, 'g1', '(Q)F(K1)');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    expect(cubeEquals(state.gladiators[0].position, stopHex) || cubeDistance(state.gladiators[0].position, stopHex) <= 1).toBe(true);
    expect(state.droppedItems.some((item) => cubeEquals(item.position, farHex))).toBe(true);
  });

  it('consumes the held spare when throwing a second recovered weapon (12.5 / 12.6)', () => {
    let state = startedMatch();
    state = withGladiator(state, 'g1', {
      weapon: {kind: 'sword', held: true, dropped: false, recoveredThisPhase: false},
      shield: {...state.gladiators[0].shield, present: false, dropped: true},
    });
    state = dropItem(state, {
      kind: 'weapon',
      ownerId: 'g2',
      position: state.gladiators[0].position,
      weaponKind: 'trident',
    });
    const recovered = state.droppedItems.find((entry) => entry.weaponKind === 'trident');
    const pickup = attemptRecovery(state, state.gladiators[0], recovered, sequenceRng([1]), {recoverMove: true});
    expect(pickup.recovered).toBe(true);
    expect(state.gladiators[0].spareWeapon?.kind).toBe('trident');

    state = inCombat(state);
    state.rngState = rngStateForFirstFace(1);
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    expect(holdsWeapon(state.gladiators[0])).toBe(true);
    expect(state.droppedItems.filter((item) => item.kind === 'weapon')).toHaveLength(1);

    state.rngState = rngStateForFirstFace(1);
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    expect(holdsWeapon(state.gladiators[0])).toBe(false);
    expect(state.droppedItems.filter((item) => item.kind === 'weapon')).toHaveLength(2);
    expect(() => throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2}))
      .toThrow(/not holding a weapon/);
  });

  it('keeps an already held weapon when recovering another weapon (12.6)', () => {
    let state = startedMatch();
    const gladiator = {
      ...state.gladiators[0],
      weapon: {kind: 'sword', held: true, dropped: false, recoveredThisPhase: false},
      shield: {...state.gladiators[0].shield, present: false, dropped: true},
    };
    state = withGladiator(state, 'g1', gladiator);
    state = dropItem(state, {kind: 'weapon', ownerId: 'g2', position: state.gladiators[0].position, weaponKind: 'trident'});
    const item = state.droppedItems.find((entry) => entry.weaponKind === 'trident' || entry.kind === 'weapon');
    const result = attemptRecovery(state, state.gladiators[0], item, sequenceRng([1]), {recoverMove: true});
    expect(result.recovered).toBe(true);
    expect(state.gladiators[0].weapon.kind).toBe('sword');
    expect(state.gladiators[0].weapon.held).toBe(true);
    expect(state.gladiators[0].spareWeapon?.kind).toBe('trident');
    expect(handsInUse(state.gladiators[0])).toBe(2);
    expect(state.droppedItems.some((entry) => entry.id === item.id)).toBe(false);
  });

  it('counts a 7.3 stationary stop as a collision for the recoverer DRM (12.61)', () => {
    let state = startedMatch(['light', 'medium']);
    const start = cube(0, 0, 0);
    const stopHex = neighborInDirection(start, 0, 1);
    const itemHex = neighborInDirection(stopHex, 1, 1);
    state = withGladiator(state, 'g1', {position: start, facing: 0});
    state = withGladiator(state, 'g2', {
      position: stopHex,
      facing: 3,
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12},
    });
    state = dropItem(state, {kind: 'weapon', ownerId: 'g2', position: itemHex, weaponKind: 'sword'});
    state = plotPhaseOrder(state, 'g1', '(Q)F');
    state = plotPhaseOrder(state, 'g2', 'R');
    state = advancePhase(state);
    const attempt = state.log.find((entry) =>
      entry.type === 'itemRecoveryAttempted' && entry.gladiatorId === 'g2',
    );
    expect(attempt).toBeTruthy();
    expect(attempt.modifiers.some((entry) => entry.reason === 'collided before recovery' && entry.drm === 4)).toBe(true);
    expect(attempt.modifiers.some((entry) => entry.reason === 'R recover move')).toBe(false);
  });

  it('does not recover an item beyond a stationary collision stop (7.3 / 12.61)', () => {
    let state = startedMatch(['light', 'medium']);
    const start = cube(0, 0, 0);
    const stopHex = neighborInDirection(start, 0, 1);
    const farHex = neighborInDirection(start, 0, 3);
    state = withGladiator(state, 'g1', {
      position: start,
      facing: 0,
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = withGladiator(state, 'g2', {position: stopHex, facing: 3});
    state = dropItem(state, {kind: 'weapon', ownerId: 'g1', position: farHex});
    state = plotPhaseOrder(state, 'g1', {notation: 'C', recover: true});
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    expect(cubeEquals(state.gladiators[0].position, stopHex) || cubeDistance(state.gladiators[0].position, stopHex) <= 1).toBe(true);
    expect(state.droppedItems.some((item) => cubeEquals(item.position, farHex))).toBe(true);
    expect(state.gladiators[0].weapon.held).toBe(false);
    expect(state.log.some((entry) => entry.type === 'itemRecoveryAttempted' && entry.recovered)).toBe(false);
  });

  it('opens a throw window during combat resolution even with no adjacent engagement (12.5)', () => {
    let state = startedMatch();
    expect(cubeDistance(state.gladiators[0].position, state.gladiators[1].position)).toBeGreaterThan(1);
    state = plotPhaseOrder(state, 'g1', 'X');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhaseStep(state);
    state = advancePhaseStep(state);
    state = advancePhaseStep(state);
    state = advancePhaseStep(state);
    expect(state.phaseStep).toBe('combat');
    expect(state.combat?.revealed).toBe(true);
    expect(() => throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2})).not.toThrow();
  });

  it('lets either hotseat player be the throwing actor during combat resolution', () => {
    const state = {
      playMode: 'hotseat',
      gladiators: [{id: 'g1'}, {id: 'g2'}],
      plotting: {currentGladiatorId: null, stage: 'resolution'},
      combat: {revealed: true, stage: 'revealed', currentGladiatorId: 'g2'},
    };
    expect(combatResolutionActorId(state, 'g1')).toBe('g1');
    expect(combatResolutionActorId(state, 'g2')).toBe('g2');
  });

  it('shows the picker-selected gladiator first on the log sheet during combat resolution', () => {
    const sheets = [
      {index: 0, name: 'Spartacus'},
      {index: 1, name: 'Crixus'},
    ];
    expect(logSheetsForDisplay(sheets, 1, {pinSelected: true}).map((sheet) => sheet.name)).toEqual([
      'Crixus',
      'Spartacus',
    ]);
    expect(logSheetsForDisplay(sheets, 1).map((sheet) => sheet.name)).toEqual([
      'Spartacus',
      'Crixus',
    ]);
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
    const impact = impactModifiers(
      defender,
      stillTrace,
      state.gladiators[0],
      stillTrace,
      {},
    );
    expect(impact.modifiers.some((entry) => entry.id === 'noShield')).toBe(true);
    expect(impact.modifiers.some((entry) => entry.id === 'largeShield')).toBe(false);
  });

  it('applies collision -3 after a recovery attempt that was not an R move (7.5)', () => {
    const state = startedMatch();
    const recoverer = {
      ...state.gladiators[0],
      attemptedRecoveryThisPhase: true,
    };
    const impact = impactModifiers(
      recoverer,
      stillTrace,
      state.gladiators[1],
      stillTrace,
      {},
    );
    expect(impact.modifiers.some((entry) => entry.id === 'recover' && entry.drm === -3)).toBe(true);
  });
});

describe('postures, unarmed combat, endurance, and surrender', () => {
  it('kneels from prone, stands on a later KN, and halves kneeling attacks (13.3)', () => {
    let gladiator = {position: cube(0, 0, 0), facing: 0, posture: 'prone'};
    executeOrderOnGladiator(gladiator, 'KN');
    expect(gladiator.posture).toBe('kneeling');
    executeOrderOnGladiator(gladiator, 'KN');
    expect(gladiator.posture).toBe('standing');

    let state = startedMatch();
    state = {
      ...state,
      gladiators: state.gladiators.map((entry, index) => ({
        ...entry,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        posture: index === 0 ? 'kneeling' : 'standing',
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.skipped).toBe(false);
    let combat = begun.state;
    combat = lockCombatAllocation(combat, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    combat = lockCombatAllocation(combat, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    combat = resolveCombatPhase(combat);
    const attack = combat.log.find((entry) => entry.type === 'combatAttackResolved' && entry.attackerId === 'g1');
    expect(attack.allocatedCf).toBe(4);
    expect(attack.attackCf).toBe(2);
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
    expect(light.lost).toBe(false);
    expect(heavy.lost).toBe(false);
    expect(state.gladiators[0].cf.current).toBe(before[0]);

    const lossState = startedMatch(['light', 'heavy']);
    lossState.turn = 2;
    lossState.gladiators[0].characteristics = {...lossState.gladiators[0].characteristics, con: 1};
    const lossBefore = lossState.gladiators[0].cf.current;
    applyEnduranceAtTurnStart(lossState, sequenceRng([6, 1]));
    const loss = lossState.log.find((entry) => entry.gladiatorId === 'g1' && entry.type === 'enduranceChecked');
    expect(loss.total).toBe(6 + 2 - 1 - 1);
    expect(loss.lost).toBe(true);
    expect(lossState.gladiators[0].cf.current).toBe(lossBefore - 1);
  });

  it('rechecks consciousness when endurance loss leaves stun at or above current CF (9.36 / 16.3)', () => {
    const state = startedMatch();
    state.turn = 2;
    state.gladiators[0].cf = {current: 2, max: state.gladiators[0].cf.max};
    state.gladiators[0].stun = 1;
    state.gladiators[0].conscious = true;
    state.gladiators[0].posture = 'standing';
    state.gladiators[0].characteristics = {...state.gladiators[0].characteristics, con: 1};
    applyEnduranceAtTurnStart(state, sequenceRng([6, 1]));
    expect(state.gladiators[0].cf.current).toBe(1);
    expect(state.gladiators[0].stun).toBe(1);
    expect(state.gladiators[0].conscious).toBe(false);
    expect(state.gladiators[0].posture).toBe('prone');
    expect(validateOrder(state, state.gladiators[0], 'F').ok).toBe(false);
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
        state = resolveCombatPhase(state);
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
    expect(logSheetModel(state.gladiators[0], 0).remainingAllowance).toBe(remainingAllowance(state.gladiators[0]));
    expect(logSheetModel(state.gladiators[0], 0).remainingAllowance).toBe(4);
  });

  it('requires a conscious prone gladiator to plot KN or RO instead of a blank order (13.1 / 15.7)', () => {
    let state = startedMatch();
    state = withGladiator(state, 'g1', {posture: 'prone'});
    const blank = validateOrder(state, state.gladiators[0], '');
    expect(blank.ok).toBe(false);
    expect(blank.errors.join(' ')).toMatch(/KN or RO/);
    expect(validateOrder(state, state.gladiators[0], 'KN').ok).toBe(true);
  });

  it('forces 15.6 surrender only when the prone gladiator cannot write movement orders', () => {
    let able = startedMatch();
    able = {
      ...able,
      gladiators: able.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        conscious: true,
        posture: index === 1 ? 'prone' : 'standing',
        startedPhasePosture: index === 1 ? 'prone' : 'standing',
        allowedToWriteOrdersThisPhase: true,
        cf: index === 0 ? {current: 12, max: gladiator.cf.max} : {current: 6, max: gladiator.cf.max},
      })),
    };
    const ableCombat = beginCombatPhase(able);
    expect(ableCombat.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);

    let fallen = startedMatch();
    fallen = {
      ...fallen,
      gladiators: fallen.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        conscious: true,
        posture: index === 1 ? 'prone' : 'standing',
        startedPhasePosture: index === 1 ? 'standing' : 'standing',
        allowedToWriteOrdersThisPhase: true,
        cf: index === 0 ? {current: 12, max: gladiator.cf.max} : {current: 6, max: gladiator.cf.max},
      })),
    };
    const fallenCombat = beginCombatPhase(fallen);
    expect(fallenCombat.state.status).not.toBe('ended');
    expect(fallenCombat.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);

    let exhausted = startedMatch();
    exhausted = {
      ...exhausted,
      gladiators: exhausted.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        conscious: true,
        posture: index === 1 ? 'prone' : 'standing',
        startedPhasePosture: index === 1 ? 'prone' : 'standing',
        allowedToWriteOrdersThisPhase: index === 1 ? false : true,
        phasesMovedThisTurn: index === 1 ? 5 : 0,
        cf: index === 0 ? {current: 12, max: gladiator.cf.max} : {current: 6, max: gladiator.cf.max},
      })),
    };
    const exhaustedCombat = beginCombatPhase(exhausted);
    expect(exhaustedCombat.state.status).toBe('ended');
    expect(exhaustedCombat.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(true);
  });

  it('does not surrender on the phase a stumbling gladiator falls prone if he was allowed to write orders (15.6 / 15.7)', () => {
    let state = startedMatch(['medium', 'light']);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        characteristics: index === 1
          ? {...gladiator.characteristics, ag: -3}
          : gladiator.characteristics,
        cf: index === 0 ? {current: 12, max: gladiator.cf.max} : {current: 6, max: gladiator.cf.max},
      })),
    };
    let fell = false;
    for (let candidate = 1; candidate < 200000; candidate += 1) {
      let probe = plotPhaseOrder({...state, rngState: candidate}, 'g1', 'X');
      probe = plotPhaseOrder(probe, 'g2', 'S');
      probe = advancePhase(probe);
      const fall = [...probe.log].reverse().find((entry) => entry.type === 'stumbleFallCheck' && entry.gladiatorId === 'g2');
      if (fall?.fell) {
        state = probe;
        fell = true;
        break;
      }
    }
    expect(fell).toBe(true);
    expect(state.gladiators[1].posture).toBe('prone');
    expect(state.gladiators[1].startedPhasePosture).toBe('standing');
    expect(state.gladiators[1].allowedToWriteOrdersThisPhase).toBe(true);
    while (state.phaseStep && state.phaseStep !== 'combat' && state.status !== 'ended') {
      state = advancePhase(state);
    }
    expect(state.status).not.toBe('ended');
    expect(state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);
    expect(state.combat).toBeTruthy();
  });

  it('ends the match on voluntary surrender and keeps forced 15.6 surrender', () => {
    let state = startedMatch();
    state = voluntarySurrender(state, 'g2');
    expect(state.status).toBe('ended');
    expect(state.victory.winnerId).toBe('g1');
    expect(state.log.some((entry) => entry.type === 'voluntarySurrender' && entry.rule === 'voluntary surrender')).toBe(true);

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

const plotHotseatTurn = (state) => {
  let next = state;
  if (next.plotting?.replot) {
    while (next.plotting?.replot && next.status !== 'ended') {
      if (next.plotting.stage === 'handoff') {
        next = acknowledgeHandoff(next);
      }
      const gladiatorId = next.plotting.currentGladiatorId;
      next = plotTurnPhaseOrder(next, gladiatorId, next.phase, 'KN');
      next = lockGladiatorPlot(next, gladiatorId);
    }
    return next;
  }
  next.gladiators.forEach(() => {
    if (next.plotting.stage === 'handoff') {
      next = acknowledgeHandoff(next);
    }
    const gladiatorId = next.plotting.currentGladiatorId;
    const gladiator = next.gladiators.find((entry) => entry.id === gladiatorId);
    const opponent = next.gladiators.find((entry) => entry.id !== gladiatorId);
    const apart = cubeDistance(gladiator.position, opponent.position) > 1;
    for (let phase = 1; phase <= 6; phase += 1) {
      const order = gladiator?.posture === 'prone'
        ? 'KN'
        : (apart && gladiatorId === next.gladiators[0].id ? 'F' : 'X');
      next = plotTurnPhaseOrder(next, gladiatorId, phase, order);
    }
    next = lockGladiatorPlot(next, gladiatorId);
  });
  return next;
};

const allocateHotseatCombat = (state) => {
  let next = state;
  while (next.combat && !next.combat.revealed && next.status !== 'ended') {
    if (next.plotting?.stage === 'combatHandoff' || next.combat.stage === 'handoff') {
      next = acknowledgeCombatHandoff(next);
    }
    const gladiatorId = next.combat.currentGladiatorId;
    const gladiator = next.gladiators.find((entry) => entry.id === gladiatorId);
    if (!gladiator || next.combat.locked?.[gladiatorId]) {
      break;
    }
    const available = availableCombatFactors(next, gladiatorId).available;
    const attackCf = available <= 1 ? Math.max(0, available) : Math.floor(available / 2);
    next = lockCombatAllocation(next, gladiatorId, {
      attacks: gladiator.weapon?.held && gladiator.posture !== 'prone' && attackCf > 0
        ? [{area: 2, cf: attackCf, order: 1}]
        : [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
  }
  return next;
};

const defendHotseatCombat = (state) => {
  let next = state;
  while (next.combat && !next.combat.revealed && next.status !== 'ended') {
    if (next.plotting?.stage === 'combatHandoff' || next.combat.stage === 'handoff') {
      next = acknowledgeCombatHandoff(next);
    }
    const gladiatorId = next.combat.currentGladiatorId;
    if (!gladiatorId || next.combat.locked?.[gladiatorId]) {
      break;
    }
    next = lockCombatAllocation(next, gladiatorId, {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
  }
  return next;
};

const plotAndFallProneInPhase1 = () => {
  for (let seed = 1; seed < 400; seed += 1) {
    let state = createMatch({
      seed,
      playMode: 'hotseat',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: -3, con: 4, w: 14}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: 3, con: 4, w: 14}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        cf: {current: 12, max: 12},
      })),
    };
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 1, 'S');
    state = plotTurnPhaseOrder(state, 'g1', 2, 'X');
    state = lockGladiatorPlot(state, 'g1');
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g2', 1, 'X');
    state = lockGladiatorPlot(state, 'g2');
    state = resolveNextPhase(state);
    if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
      state = defendHotseatCombat(state);
    }
    if (state.combat?.revealed && state.combat.stage !== 'resolved') {
      state = resolveCombatPhase(state);
    }
    if (state.status !== 'ended' && state.plotting?.stage === 'resolution') {
      state = resolveNextPhase(state);
    }
    const fall = [...state.log].reverse().find((entry) => entry.type === 'stumbleFallCheck' && entry.gladiatorId === 'g1');
    if (fall?.fell && state.gladiators[0].posture === 'prone' && state.status !== 'ended') {
      return state;
    }
  }
  throw new Error('Could not force a Phase 1 stumble fall.');
};

describe('hotseat 15.7 replot after a mid-turn fall', () => {
  it('pauses after a survived fall so the prone player can rewrite Phase 2 as KN', () => {
    let state = plotAndFallProneInPhase1();
    expect(state.gladiators[0].posture).toBe('prone');
    expect(state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);
    expect(state.phase).toBe(2);
    expect(state.plots.g1[2].notation).toBe('X');
    expect(state.plotting.replot).toBeTruthy();
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.currentGladiatorId).toBe('g1');
    expect(() => resolveNextPhase(state)).toThrow(/lock in secret plots/);

    state = acknowledgeHandoff(state);
    expect(() => plotTurnPhaseOrder(state, 'g1', 2, 'X')).toThrow(/KN or RO/);
    state = plotTurnPhaseOrder(state, 'g1', 2, 'KN');
    state = lockGladiatorPlot(state, 'g1');
    expect(state.plots.g1[2].notation).toBe('KN');
    expect(state.plotting.replot).toBeFalsy();
    expect(state.plotting.stage).toBe('resolution');

    state = resolveNextPhase(state);
    expect(state.gladiators[0].posture).toBe('kneeling');
    expect(state.log.some((entry) => entry.type === 'illegalOrderTreatedAsNoMovement' && entry.gladiatorId === 'g1' && entry.notation === 'X')).toBe(false);
  });

  it('requests a 15.7 rewrite when the next locked phase was plotted blank', () => {
    let state = null;
    for (let seed = 1; seed < 400; seed += 1) {
      let probe = createMatch({
        seed,
        playMode: 'hotseat',
        gladiators: [
          {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: -3, con: 4, w: 14}}},
          {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: 3, con: 4, w: 14}}},
        ],
      });
      probe = {
        ...probe,
        gladiators: probe.gladiators.map((gladiator, index) => ({
          ...gladiator,
          position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
          facing: index === 0 ? 0 : 3,
          cf: {current: 12, max: 12},
        })),
      };
      probe = acknowledgeHandoff(probe);
      probe = plotTurnPhaseOrder(probe, 'g1', 1, 'S');
      probe = lockGladiatorPlot(probe, 'g1');
      probe = acknowledgeHandoff(probe);
      probe = plotTurnPhaseOrder(probe, 'g2', 1, 'X');
      probe = lockGladiatorPlot(probe, 'g2');
      probe = resolveNextPhase(probe);
      if (probe.phaseStep === 'combat' && probe.combat && !probe.combat.revealed) {
        probe = defendHotseatCombat(probe);
      }
      if (probe.combat?.revealed && probe.combat.stage !== 'resolved') {
        probe = resolveCombatPhase(probe);
      }
      if (probe.status !== 'ended' && probe.plotting?.stage === 'resolution') {
        probe = resolveNextPhase(probe);
      }
      const fall = [...probe.log].reverse().find((entry) => entry.type === 'stumbleFallCheck' && entry.gladiatorId === 'g1');
      if (fall?.fell && probe.gladiators[0].posture === 'prone' && probe.status !== 'ended') {
        state = probe;
        break;
      }
    }
    expect(state).toBeTruthy();
    expect(state.phase).toBe(2);
    expect(state.plots.g1[2]).toBeNull();
    expect(state.plotting.replot).toBeTruthy();
    expect(state.plotting.stage).toBe('handoff');
    expect(() => resolveNextPhase(state)).toThrow(/lock in secret plots/);
  });

  it('lets the prone player rewrite Phase 2 as RO and roll one hex (15.7)', () => {
    let state = plotAndFallProneInPhase1();
    const start = {...state.gladiators[0].position};
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 2, 'RO-BL');
    state = lockGladiatorPlot(state, 'g1');
    state = resolveNextPhase(state);
    expect(state.gladiators[0].posture).toBe('prone');
    expect(cubeDistance(start, state.gladiators[0].position)).toBe(1);
    expect(state.log.some((entry) => entry.type === 'movementExecuted' && entry.gladiatorId === 'g1' && entry.notation === 'RO-BL')).toBe(true);
  });

  it('keeps full-turn plotting when a prone fighter survives into the next turn', () => {
    let state = plotAndFallProneInPhase1();
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 2, 'RO-BL');
    state = lockGladiatorPlot(state, 'g1');
    for (let phase = 2; phase <= 8; phase += 1) {
      if (state.plotting?.replot) {
        state = acknowledgeHandoff(state);
        state = plotTurnPhaseOrder(state, 'g1', state.phase, 'RO-BL');
        state = lockGladiatorPlot(state, 'g1');
      }
      if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
        state = defendHotseatCombat(state);
      }
      if (state.combat?.revealed && state.combat.stage !== 'resolved') {
        state = resolveCombatPhase(state);
      }
      if (state.status === 'ended') {
        break;
      }
      if (state.plotting?.stage === 'resolution' || state.phaseStep === 'combat') {
        state = resolveNextPhase(state);
      }
      if (state.plotting?.replot) {
        state = acknowledgeHandoff(state);
        state = plotTurnPhaseOrder(state, 'g1', state.phase, 'RO-BL');
        state = lockGladiatorPlot(state, 'g1');
      }
      if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
        state = defendHotseatCombat(state);
      }
      if (state.combat?.revealed && state.combat.stage !== 'resolved') {
        state = resolveCombatPhase(state);
      }
      if (state.status !== 'ended' && state.phaseStep === 'combat') {
        state = resolveNextPhase(state);
      }
    }
    expect(state.status).not.toBe('ended');
    expect(state.turn).toBe(2);
    expect(state.gladiators[0].posture).toBe('prone');
    expect(state.plotting.replot).toBeFalsy();
    expect(state.plotting.stage).toBe('handoff');
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 1, 'KN');
    state = plotTurnPhaseOrder(state, 'g1', 2, 'F');
    state = lockGladiatorPlot(state, 'g1');
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g2', 1, 'X');
    state = lockGladiatorPlot(state, 'g2');
    expect(state.plotting.stage).toBe('resolution');
    expect(state.plots.g1[2].notation).toBe('F');
    expect(state.plots.g2[1].notation).toBe('X');
  });
});

describe('full Basic Game hotseat simulation', () => {
  it('plays hotseat setup through a rules-defined end, then round-trips JSON', () => {
    let state = createMatch({
      seed: 42,
      playMode: 'hotseat',
      gladiators: [
        {type: 'light', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 6, st: 3, ag: 2, con: 3, w: 10}}},
        {type: 'light', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 6, st: 2, ag: 2, con: 3, w: 10}}},
      ],
    });
    expect(state.turn).toBe(1);
    expect(state.playMode).toBe('hotseat');
    expect(state.gladiators).toHaveLength(2);
    expect(state.plotting.stage).toBe('handoff');

    let guard = 0;
    while (state.status !== 'ended' && guard < 400) {
      if (state.plotting?.stage === 'handoff' || state.plotting?.stage === 'plotting') {
        state = plotHotseatTurn(state);
      }
      if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
        state = allocateHotseatCombat(state);
      }
      if (state.combat?.revealed && state.combat.stage !== 'resolved') {
        state = resolveCombatPhase(state);
      }
      if (state.status !== 'ended' && state.plotting?.stage === 'resolution') {
        state = resolveNextPhase(state);
      }
      guard += 1;
    }

    expect(state.log.some((entry) => entry.type === 'turnPlotsRevealed' || entry.type === 'phaseOrdersRevealed')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'combatAllocationsRevealed' || entry.type === 'combatAttackResolved')).toBe(true);
    expect(state.status).toBe('ended');
    expect(state.log.some((entry) => entry.type === 'voluntarySurrender')).toBe(false);
    expect(
      state.log.some((entry) =>
        entry.type === 'gladiatorKilled'
        || entry.type === 'gladiatorUnconscious'
        || entry.type === 'proneSurrender'
        || entry.type === 'proneCollisionSurrender',
      ),
    ).toBe(true);
    expect(state.victory).toBeTruthy();
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.status).toBe('ended');
    expect(restored.victory.winnerId).toBe(state.victory.winnerId);
    expect(createSeededRng(42).getState()).toBeTypeOf('number');
  });
});

describe('fix-pass regressions', () => {
  it('keeps unresolved melee attacks after throwing one of two held weapons (12.5 / 12.6)', () => {
    let state = startedMatch();
    state = withGladiator(state, 'g1', {
      position: cube(0, 0, 0),
      facing: 0,
      weapon: {kind: 'sword', held: true, dropped: false, recoveredThisPhase: false},
      spareWeapon: {kind: 'sword', held: true, dropped: false, recoveredThisPhase: false},
      shield: {...state.gladiators[0].shield, present: false, dropped: true},
    });
    state = withGladiator(state, 'g2', {
      position: neighborInDirection(cube(0, 0, 0), 0, 1),
      facing: 3,
    });
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 3, order: 1}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    expect(state.combat.revealed).toBe(true);
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 4, area: 2});
    expect(holdsWeapon(state.gladiators[0])).toBe(true);
    expect(state.combat.attacks.find((attack) => attack.attackerId === 'g1')?.cancelled).toBeFalsy();
  });

  it('hides a locked prone rewrite from the remaining plotter until orders are revealed (4.31)', () => {
    let state = null;
    for (let seed = 1; seed < 800; seed += 1) {
      let probe = createMatch({
        seed,
        playMode: 'hotseat',
        gladiators: [
          {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: -3, con: 4, w: 14}}},
          {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: -3, con: 4, w: 14}}},
        ],
      });
      probe = {
        ...probe,
        gladiators: probe.gladiators.map((gladiator, index) => ({
          ...gladiator,
          position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
          facing: index === 0 ? 0 : 3,
          cf: {current: 12, max: 12},
        })),
      };
      probe = acknowledgeHandoff(probe);
      probe = plotTurnPhaseOrder(probe, 'g1', 1, 'S');
      probe = plotTurnPhaseOrder(probe, 'g1', 2, 'X');
      probe = lockGladiatorPlot(probe, 'g1');
      probe = acknowledgeHandoff(probe);
      probe = plotTurnPhaseOrder(probe, 'g2', 1, 'S');
      probe = plotTurnPhaseOrder(probe, 'g2', 2, 'X');
      probe = lockGladiatorPlot(probe, 'g2');
      probe = resolveNextPhase(probe);
      if (probe.phaseStep === 'combat' && probe.combat && !probe.combat.revealed) {
        probe = defendHotseatCombat(probe);
      }
      if (probe.combat?.revealed && probe.combat.stage !== 'resolved') {
        probe = resolveCombatPhase(probe);
      }
      if (probe.status !== 'ended' && probe.plotting?.stage === 'resolution') {
        probe = resolveNextPhase(probe);
      }
      const ids = probe.plotting?.replot?.gladiatorIds ?? [];
      if (ids.includes('g1') && ids.includes('g2') && probe.status !== 'ended') {
        state = probe;
        break;
      }
    }
    expect(state).toBeTruthy();
    const firstId = state.plotting.currentGladiatorId;
    const secondId = firstId === 'g1' ? 'g2' : 'g1';
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, firstId, state.phase, 'RO-FL');
    state = lockGladiatorPlot(state, firstId);
    expect(state.plotting.currentGladiatorId).toBe(secondId);
    state = acknowledgeHandoff(state);

    const forSecond = getRedactedStateForPlayer(state, secondId);
    const locked = forSecond.log.find((entry) => entry.type === 'proneReplotLocked' && entry.gladiatorId === firstId);
    expect(locked?.hidden).toBe(true);
    expect(locked?.notation).toBeNull();
    expect(JSON.stringify(forSecond.log)).not.toMatch(/RO-FL/);

    const forFirst = getRedactedStateForPlayer(state, firstId);
    expect(forFirst.log.find((entry) => entry.type === 'proneReplotLocked' && entry.gladiatorId === firstId)?.notation).toBe('RO-FL');

    const logRoot = {innerHTML: ''};
    renderActionLog(logRoot, state);
    expect(logRoot.innerHTML).not.toMatch(/RO-FL/);
  });

  it('restores the optional recovery choice when undoing a plotted order (12.61)', () => {
    let state = createMatch({
      seed: 1981,
      playMode: 'hotseat',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 1, {notation: 'X', recover: true});
    expect(state.plots.g1[1]).toMatchObject({notation: 'X', recover: true});

    const previous = state.plots.g1[1];
    state = plotTurnPhaseOrder(state, 'g1', 1, {notation: 'F', recover: false});
    expect(state.plots.g1[1].recover).toBe(false);

    const restored = restoredPlotAssignment(previous);
    state = plotTurnPhaseOrder(state, 'g1', 1, restored);
    expect(state.plots.g1[1]).toMatchObject({notation: 'X', recover: true});
  });
});
