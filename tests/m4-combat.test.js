import {describe, expect, it} from 'vitest';
import {tables} from '../src/data/index.js';
import {
  acknowledgeCombatHandoff,
  acknowledgeHandoff,
  advancePhase,
  allocateCombatFactors,
  allDiagramCells,
  applyCombatCfLossDuringPhase,
  attackSubPhases,
  availableCombatFactors,
  beginCombatPhase,
  createMatch,
  crtColumnAndModifier,
  cube,
  detectEngagements,
  diagramPositionalAdvantage,
  engagementBetween,
  executeMovementStep,
  getRedactedStateForPlayer,
  isInCombatFront,
  lockCombatAllocation,
  lockGladiatorPlot,
  lookupCrt,
  neighborInDirection,
  plotPhaseOrder,
  positionalAdvantageForAttack,
  resolveCombatPhase,
  resolveCrtAttack,
  resolveNextCombatAttack,
  rotateCubeTowardFacingZero,
  setPlayMode,
  serializeGameState,
  deserializeGameState,
  reduce,
  swordCombatFront,
  validateAllocation,
} from '../src/engine/index.js';
import {currentPlotter} from '../src/ui/plotView.js';

const startedMatch = (types = ['medium', 'medium'], playMode = 'sandbox') => createMatch({
  seed: 1981,
  playMode,
  gladiators: types.map((type, index) => ({
    type,
    name: index === 0 ? 'Spartacus' : 'Crixus',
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

const origin = cube(0, 0, 0);
const north = neighborInDirection(origin, 0);

const engagedMatch = (playMode = 'sandbox') => {
  let state = startedMatch(['medium', 'medium'], playMode);
  state = placeFacing(state, 'g1', origin, 0);
  state = placeFacing(state, 'g2', north, 3);
  return state;
};

const startCombat = (state) => beginCombatPhase(state).state;

const lockBoth = (state, allocations) => {
  let next = state;
  next.gladiators.forEach((gladiator) => {
    next = lockCombatAllocation(next, gladiator.id, allocations[gladiator.id] ?? {attacks: [], defense: {}});
  });
  return next;
};

describe('8.1 combat frontage and 8.13 rotation', () => {
  it('treats the three hexes ahead as the sword combat front', () => {
    const gladiator = {position: origin, facing: 0};
    const front = swordCombatFront(gladiator).map((hex) => `${hex.q},${hex.r},${hex.s}`);
    expect(front).toEqual(['-1,0,1', '0,-1,1', '1,-1,0']);
    expect(isInCombatFront(gladiator, {position: north})).toBe(true);
    expect(isInCombatFront(gladiator, {position: neighborInDirection(origin, 3)})).toBe(false);
  });

  it('does not engage when neither gladiator is in the other combat front (8.11)', () => {
    const left = {id: 'g1', position: origin, facing: 3, alive: true, conscious: true};
    const right = {id: 'g2', position: north, facing: 0, alive: true, conscious: true};
    expect(engagementBetween(left, right)).toMatchObject({engaged: false, reason: '8.11'});
  });

  it('rotates only the gladiator who does not have the opponent in front (8.12)', () => {
    let state = engagedMatch();
    state = placeFacing(state, 'g2', north, 0);
    const begun = beginCombatPhase(state);
    expect(begun.skipped).toBe(false);
    const rotated = begun.state.gladiators.find((gladiator) => gladiator.id === 'g2');
    const attacker = begun.state.gladiators.find((gladiator) => gladiator.id === 'g1');
    expect(attacker.facing).toBe(0);
    expect(rotated.facing).toBe(3);
    expect(begun.state.combat.engagements[0].rotated.g2).toBe(true);
    expect(begun.state.combat.engagements[0].rotated.g1).toBe(false);
    expect(availableCombatFactors(begun.state, 'g2').positional).toBe(0);
    expect(availableCombatFactors(begun.state, 'g1').positionalDetail.diagram).toBe(6);
  });

  it('leaves both facings unchanged when each is in the other combat front (8.13)', () => {
    const begun = beginCombatPhase(engagedMatch());
    expect(begun.state.gladiators.map((gladiator) => gladiator.facing)).toEqual([0, 3]);
    expect(begun.state.combat.engagements[0].rule).toBe('8.13');
    expect(begun.state.combat.rotations).toEqual([]);
  });
});

describe('8.2 positional advantage', () => {
  it('matches every verified diagram cell for a defender facing north', () => {
    const defender = {position: origin, facing: 0, handedness: 'right'};
    allDiagramCells().forEach((cell) => {
      const attacker = {position: cube(cell.q, cell.r, cell.s), facing: 3};
      expect(diagramPositionalAdvantage(attacker, defender).bonus).toBe(cell.bonus);
    });
    expect(allDiagramCells()).toHaveLength(36);
  });

  it('rotates diagram lookups with defender facing and swaps left-handed flanks', () => {
    const attacker = {position: neighborInDirection(origin, 1), facing: 4};
    const defender = {position: origin, facing: 1};
    expect(diagramPositionalAdvantage(attacker, defender).bonus).toBe(0);

    const leftFront = {position: neighborInDirection(origin, 5), facing: 2};
    const rightFront = {position: neighborInDirection(origin, 1), facing: 4};
    const northDefender = {position: origin, facing: 0, handedness: 'left'};
    expect(diagramPositionalAdvantage(leftFront, northDefender).bonus).toBe(2);
    expect(diagramPositionalAdvantage(rightFront, northDefender).bonus).toBe(1);
  });

  it('adds cumulative +2/+4 bonuses and denies them after an 8.12 rotation', () => {
    const attacker = {position: origin, facing: 0};
    const defender = {position: north, facing: 0, stumbling: true};
    expect(positionalAdvantageForAttack(attacker, defender).total).toBe(8);
    expect(positionalAdvantageForAttack(attacker, {...defender, posture: 'prone'}).total).toBe(10);
    expect(positionalAdvantageForAttack(attacker, {...defender, stumbling: false, ensnared: true}).total).toBe(10);
    expect(positionalAdvantageForAttack(attacker, defender, {attackerRotated: true}).total).toBe(0);
  });

  it('adds positional CF to a negative current CF before clamping the pool (8.3, 9.34)', () => {
    let state = engagedMatch();
    state = placeFacing(state, 'g2', north, 0);
    state = startCombat(state);
    state = withGladiator(state, 'g1', {cf: {current: -3, max: 15}, stun: 0});
    const pool = availableCombatFactors(state, 'g1');
    expect(pool.positional).toBe(6);
    expect(pool.available).toBe(3);
    expect(validateAllocation(state, 'g1', {
      attacks: [
        {area: 1, cf: 1, order: 1},
        {area: 2, cf: 1, order: 2},
        {area: 3, cf: 1, order: 3},
      ],
      defense: {},
    }).ok).toBe(true);
    expect(validateAllocation(state, 'g1', {
      attacks: [
        {area: 1, cf: 1, order: 1},
        {area: 2, cf: 1, order: 2},
        {area: 3, cf: 1, order: 3},
        {area: 4, cf: 1, order: 4},
      ],
      defense: {},
    }).ok).toBe(false);
  });

  it('keeps 9.33 positional CFs attack-only at 0 CF', () => {
    let state = engagedMatch();
    state = placeFacing(state, 'g2', north, 0);
    state = startCombat(state);
    state = withGladiator(state, 'g1', {cf: {current: 0, max: 15}, stun: 0});
    const pool = availableCombatFactors(state, 'g1');
    const half = Math.floor(pool.available / 2);
    expect(pool.zeroCfAttackOnly).toBe(true);
    expect(pool.defenseMax).toBe(0);
    expect(pool.available).toBeGreaterThan(0);
    expect(validateAllocation(state, 'g1', {
      attacks: [
        {area: 2, cf: half, order: 1},
        {area: 1, cf: pool.available - half, order: 2},
      ],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    }).ok).toBe(true);
    expect(validateAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: pool.available, 3: 0, 4: 0, 5: 0},
    }).ok).toBe(false);
  });
});

describe('8.3 secret CF allocation', () => {
  it('rejects allocations over the half-CF attack limit and the available pool', () => {
    const state = startCombat(engagedMatch());
    const pool = availableCombatFactors(state, 'g1');
    const half = Math.floor(pool.available / 2);
    expect(validateAllocation(state, 'g1', {
      attacks: [{area: 1, cf: half + 1, order: 1}],
      defense: {},
    }).ok).toBe(false);
    expect(validateAllocation(state, 'g1', {
      attacks: [{area: 1, cf: half, order: 1}],
      defense: {2: pool.available, 1: 0, 3: 0, 4: 0, 5: 0},
    }).ok).toBe(false);
  });

  it('hides unrevealed allocations from the opponent until both sides lock', () => {
    let state = startCombat(engagedMatch('hotseat'));
    state = acknowledgeCombatHandoff(state);
    state = allocateCombatFactors(state, 'g1', {
      attacks: [{area: 2, cf: 3, order: 1}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1');
    const hidden = getRedactedStateForPlayer(state, 'g2');
    expect(hidden.combat.allocations.g1).toEqual({hidden: true, locked: true});
    expect(getRedactedStateForPlayer(state, 'g1').combat.allocations.g1.attacks[0].cf).toBe(3);

    state = acknowledgeCombatHandoff(state);
    state = lockCombatAllocation(state, 'g2', {attacks: [], defense: {1: 2, 2: 2, 3: 0, 4: 0, 5: 0}});
    expect(state.combat.revealed).toBe(true);
    expect(getRedactedStateForPlayer(state, 'g2').combat.allocations.g1.attacks[0].area).toBe(2);
  });

  it('hides combatAllocated log payloads after movement plots are revealed', () => {
    let state = startCombat(engagedMatch('hotseat'));
    state = {
      ...state,
      plotting: {...state.plotting, revealed: true, stage: 'resolution'},
    };
    state = acknowledgeCombatHandoff(state);
    state = allocateCombatFactors(state, 'g1', {
      attacks: [{area: 2, cf: 3, order: 1}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1');
    const hidden = getRedactedStateForPlayer(state, 'g2');
    const leaked = hidden.log.find((entry) => entry.type === 'combatAllocated' && entry.gladiatorId === 'g1');
    expect(hidden.combat.allocations.g1).toEqual({hidden: true, locked: true});
    expect(leaked?.allocation).toBeFalsy();
    expect(leaked?.hidden).toBe(true);
  });
});

describe('8.4 attack sequence and 8.463 CF-loss timing', () => {
  it('maps planned attack counts onto the printed Attack Sequence Chart', () => {
    expect(attackSubPhases(1)).toEqual([3]);
    expect(attackSubPhases(2)).toEqual([2, 4]);
    expect(attackSubPhases(3)).toEqual([1, 3, 5]);
    expect(attackSubPhases(4)).toEqual([1, 2, 4, 5]);
    expect(attackSubPhases(5)).toEqual([1, 2, 3, 4, 5]);
    expect(tables.attackSequence.rows[2].attacks['1']).toBe(true);
  });

  it('resolves the higher-CF attack first in a shared sub-phase and keeps simultaneous ties independent', () => {
    let state = startCombat(engagedMatch());
    state = lockBoth(state, {
      g1: {attacks: [{area: 2, cf: 4, order: 1}], defense: {2: 2}},
      g2: {attacks: [{area: 1, cf: 2, order: 1}], defense: {1: 2}},
    });
    state = resolveCombatPhase(state);
    expect(state.combat.attacks.map((attack) => attack.attackerId)).toEqual(['g1', 'g2']);
    expect(state.combat.results.map((entry) => entry.attackerId)).toEqual(['g1']);
    expect(state.gladiators[1].weapon.held).toBe(false);
    expect(state.combat.attacks.find((attack) => attack.attackerId === 'g2')?.cancelled).toBe(true);
    expect(state.combat.attacks.map((attack) => attack.subPhase)).toEqual([3, 3]);
  });

  it('does not apply a simultaneous miss penalty to the equal-CF reply (8.45)', () => {
    let found = null;
    for (let seed = 1; seed <= 4000; seed += 1) {
      let state = createMatch({
        seed,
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
      state = placeFacing(state, 'g1', origin, 0);
      state = placeFacing(state, 'g2', north, 3);
      state = startCombat(state);
      state = lockBoth(state, {
        g1: {attacks: [{area: 2, cf: 3, order: 1}], defense: {1: 3, 2: 3, 3: 0, 4: 0, 5: 0}},
        g2: {attacks: [{area: 1, cf: 3, order: 1}], defense: {1: 3, 2: 3, 3: 0, 4: 0, 5: 0}},
      });
      state = resolveNextCombatAttack(state);
      const [first, second] = state.combat.results;
      if (first?.result === 'M' && second) {
        found = {first, second};
        break;
      }
    }
    expect(found).toBeTruthy();
    expect(found.second.simultaneous).toBe(true);
    expect(found.second.defenseCf).toBe(3);
  });

  it('applies mid-phase CF loss to later attacks and skips extra penalty when no attacks remain (8.461-8.463)', () => {
    let state = startCombat(engagedMatch());
    state = lockBoth(state, {
      g1: {
        attacks: [{area: 1, cf: 3, order: 1}, {area: 2, cf: 3, order: 2}],
        defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
      },
      g2: {attacks: [], defense: {1: 2, 2: 2, 3: 0, 4: 0, 5: 0}},
    });
    expect(state.combat.attacks.map((attack) => attack.subPhase)).toEqual([2, 4]);

    state = resolveNextCombatAttack(state);
    expect(state.combat.results).toHaveLength(1);
    state = applyCombatCfLossDuringPhase(state, 'g1', 2, 'wound');
    const later = state.combat.attacks.find((attack) => attack.area === 2);
    expect(later.cf + later.cfDelta).toBe(1);

    state = resolveCombatPhase(state);
    expect(state.combat.results[1].allocatedCf).toBe(1);

    const after = applyCombatCfLossDuringPhase(state, 'g2', 3, 'late');
    expect(after.combat.cfLosses.at(-1)).toMatchObject({rule: '8.463', unmatched: 0});
    expect(after.combat.defense.g2[2]).toBe(2);
  });

  it('lets unmatched CF loss drive the next defense below zero (8.462)', () => {
    let state = startCombat(engagedMatch());
    state = lockBoth(state, {
      g1: {attacks: [{area: 1, cf: 3, order: 1}], defense: {1: 2, 2: 0, 3: 0, 4: 0, 5: 0}},
      g2: {attacks: [], defense: {1: 2, 2: 0, 3: 0, 4: 0, 5: 0}},
    });
    state = applyCombatCfLossDuringPhase(state, 'g2', 3, 'wound');
    expect(state.combat.defense.g2[1]).toBe(-1);
  });

  it('matches the printed 8.462 example: 3 CF loss cancels a 1 CF attack and a 1 CF head attack has net advantage 3', () => {
    let state = startCombat(engagedMatch());
    state = lockBoth(state, {
      g1: {
        attacks: [{area: 2, cf: 3, order: 1}, {area: 1, cf: 1, order: 2}],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
      },
      g2: {
        attacks: [{area: 2, cf: 1, order: 1}],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
      },
    });

    state = resolveNextCombatAttack(state);
    expect(state.combat.results).toHaveLength(1);
    expect(state.combat.results[0]).toMatchObject({attackerId: 'g1', area: 2});

    state = applyCombatCfLossDuringPhase(state, 'g2', 3, 'chest');
    const remaining = state.combat.attacks.find((attack) => attack.attackerId === 'g2');
    expect(remaining.cancelled).toBe(true);
    expect(state.combat.defense.g2[1]).toBe(-2);

    state = resolveCombatPhase(state);
    expect(state.combat.attacks.find((attack) => attack.attackerId === 'g2').cancelled).toBe(true);
    const head = state.combat.results.find((result) => result.attackerId === 'g1' && result.area === 1);
    expect(head).toMatchObject({
      allocatedCf: 1,
      defenseCf: -2,
      comparison: 3,
    });
  });
});

describe('14.4 and 14.5 stumble combat penalties', () => {
  it('recognizes a stumble combined with a turn', () => {
    let state = null;
    for (let seed = 1; seed <= 200; seed += 1) {
      let candidate = createMatch({
        seed,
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
      candidate = placeFacing(candidate, 'g1', origin, 0);
      candidate = placeFacing(candidate, 'g2', north, 3);
      candidate = plotPhaseOrder(candidate, 'g1', 'S(L)');
      candidate = plotPhaseOrder(candidate, 'g2', 'X');
      candidate = executeMovementStep(candidate);
      if (candidate.gladiators.find((gladiator) => gladiator.id === 'g1').posture !== 'prone') {
        state = candidate;
        break;
      }
    }
    expect(state).toBeTruthy();
    state = startCombat(state);
    expect(availableCombatFactors(state, 'g1').stumbleLoss).toBe(2);
    expect(availableCombatFactors(state, 'g2').positionalDetail.cumulative).toBeGreaterThanOrEqual(2);
  });

  it('does not apply a collision stumble scheduled for the next phase during this combat', () => {
    let state = startedMatch(['heavy', 'light']);
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3, {stun: 6});
    state = plotPhaseOrder(state, 'g1', 'C');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = executeMovementStep(state);
    const defender = state.gladiators.find((gladiator) => gladiator.id === 'g2');
    expect(defender.mustStumble).toBe(true);
    expect(defender.posture).not.toBe('prone');
    state = startCombat(state);
    expect(availableCombatFactors(state, 'g2').stumbleLoss).toBe(0);
    expect(availableCombatFactors(state, 'g1').positionalDetail.parts.some((part) => part.reason === 'stumble')).toBe(false);
  });
});

describe('8.5 CRT resolution', () => {
  it('covers every printed CRT cell, including column 5 roll 3 or less = S', () => {
    tables.crt.rows.forEach((row) => {
      const roll = row.min ?? 3;
      row.results.forEach((result, column) => {
        expect(lookupCrt(roll, column)).toBe(result);
      });
    });
    expect(lookupCrt(3, 5)).toBe('S');
    expect(lookupCrt(2, 5)).toBe('S');
    expect(lookupCrt(7, 5)).toBe('P');
  });

  it('uses column 0 and subtracts one per CF when the attacker is behind (8.51)', () => {
    expect(crtColumnAndModifier(2, 5)).toEqual({
      column: 0,
      diceModifier: -3,
      comparison: -3,
      rule: '8.51',
    });
    const resolved = resolveCrtAttack({attackCf: 2, defenseCf: 4, rolls: [4, 4, 4]});
    expect(resolved.column).toBe(0);
    expect(resolved.modifiedRoll).toBe(10);
    expect(resolved.result).toBe(lookupCrt(10, 0));
  });

  it('uses column 5 and extends rolls of 19+ to H+8, H+9 (8.52)', () => {
    expect(crtColumnAndModifier(9, 2)).toMatchObject({column: 5, diceModifier: 2, rule: '8.52'});
    expect(lookupCrt(19, 5)).toBe('H+8');
    expect(lookupCrt(20, 0)).toBe('H+4');
    const resolved = resolveCrtAttack({attackCf: 10, defenseCf: 1, rolls: [6, 6, 6]});
    expect(resolved.modifiedRoll).toBe(22);
    expect(resolved.result).toBe('H+11');
  });

  it('emits structured CRT events and stays JSON-serializable', () => {
    let state = startCombat(engagedMatch());
    state = lockBoth(state, {
      g1: {attacks: [{area: 5, cf: 3, order: 1}], defense: {5: 2}},
      g2: {attacks: [], defense: {5: 1}},
    });
    state = resolveCombatPhase(state);
    const event = state.combat.results[0];
    expect(event).toMatchObject({
      type: 'combatAttackResolved',
      attackerId: 'g1',
      defenderId: 'g2',
      area: 5,
      hook: 'M5',
    });
    expect(event.rolls).toHaveLength(3);
    expect(event.result).toBe(lookupCrt(Math.floor(event.modifiedRoll), event.column));
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.combat.results[0].result).toBe(event.result);
  });
});

describe('combat phase entry from movement', () => {
  it('opens combat allocation when ADVANCE_PHASE_STEP reaches an engaged combat step', () => {
    let state = engagedMatch();
    state = plotPhaseOrder(state, 'g1', 'X');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
    expect(state.phaseStep).toBe('combat');
    expect(state.combat?.stage).toBe('allocating');
    expect(state.phase).toBe(1);
  });

  it('pauses sandbox resolution when adjacent gladiators become engaged', () => {
    let state = engagedMatch();
    state = plotPhaseOrder(state, 'g1', 'X');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    expect(state.phaseStep).toBe('combat');
    expect(state.combat.stage).toBe('allocating');
    expect(detectEngagements(state)).toHaveLength(1);

    const movementCount = state.log.filter((entry) => entry.type === 'movementExecuted').length;
    state = lockBoth(state, {
      g1: {attacks: [], defense: {}},
      g2: {attacks: [], defense: {}},
    });
    state = resolveCombatPhase(state);
    state = advancePhase(state);
    expect(state.phase).toBe(2);
    expect(state.phaseStep).toBe('plot');
    expect(state.log.filter((entry) => entry.type === 'movementExecuted')).toHaveLength(movementCount);
  });
});

describe('Codex combat follow-up', () => {
  it('keeps hotseat plotting on the movement plotter after leaving combat allocation', () => {
    let state = startCombat(engagedMatch('sandbox'));
    expect(state.combat.currentGladiatorId).toBe('g1');
    state = setPlayMode(state, 'hotseat');
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.currentGladiatorId).toBe('g1');
    expect(state.combat.currentGladiatorId).toBe('g1');

    state = acknowledgeHandoff(state);
    state = lockGladiatorPlot(state, 'g1');
    expect(state.plotting.currentGladiatorId).toBe('g2');
    state = acknowledgeHandoff(state);

    expect(state.plotting.stage).toBe('plotting');
    expect(state.plotting.currentGladiatorId).toBe('g2');
    expect(currentPlotter(state)?.id).toBe('g2');
  });

  it('still uses the combat actor while hotseat combat allocation is active', () => {
    let state = startCombat(engagedMatch('hotseat'));
    expect(state.plotting.stage).toBe('combatHandoff');
    expect(currentPlotter(state)?.id).toBe(state.combat.currentGladiatorId);
  });
});

describe('diagram rotation helper', () => {
  it('maps a facing-1 front offset onto the facing-0 front hex', () => {
    expect(rotateCubeTowardFacingZero({q: 1, r: -1, s: 0}, 1)).toEqual({q: 0, r: -1, s: 1});
  });
});
