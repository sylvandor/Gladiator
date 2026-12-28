import {describe, expect, it} from 'vitest';
import {
  acknowledgeHandoff,
  advanceAiControllers,
  availableCombatFactors,
  beginCombatPhase,
  chooseAiCombatAction,
  chooseAiCombatAllocation,
  chooseAiPhasePlot,
  chooseAiTurnPlot,
  commitAiCombatAllocation,
  createMatch,
  cube,
  dropItem,
  getRedactedStateForPlayer,
  commitAiTurnPlot,
  lockCombatAllocation,
  lockGladiatorPlot,
  neighborInDirection,
  plotTurnPhaseOrder,
  resolveCombatPhase,
  resolveNextPhase,
  validateAllocation,
  validateOrder,
  validateTurnPlot,
  parseOrder,
} from '../../engine/index.js';
import {createSeededRng} from '../../engine/rng.js';

const startedMatch = ({
  playMode = 'solo',
  controllers = ['human', 'ai'],
  styles = ['balanced', 'balanced'],
  types = ['medium', 'medium'],
} = {}) => createMatch({
  seed: 1981,
  playMode,
  gladiators: types.map((type, index) => ({
    type,
    name: index === 0 ? 'Spartacus' : 'Crixus',
    controller: controllers[index] ?? 'human',
    aiStyle: styles[index] ?? 'balanced',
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

const readyAiPlotWindow = (state, gladiatorId) => {
  let next = state;
  if (next.plotting.stage === 'handoff' && next.plotting.currentGladiatorId !== gladiatorId) {
    next = acknowledgeHandoff(next);
    next = lockGladiatorPlot(next, next.plotting.currentGladiatorId);
  }
  if (next.plotting.stage === 'handoff') {
    next = acknowledgeHandoff(next);
  }
  return next;
};

const playAiMatch = (seed, styles = ['balanced', 'aggressive'], maxSteps = 2500) => {
  let state = createMatch({
    seed,
    playMode: 'solo',
    gladiators: [
      {
        type: 'medium',
        name: 'Spartacus',
        controller: 'ai',
        aiStyle: styles[0],
        overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 5, w: 12}},
      },
      {
        type: 'medium',
        name: 'Crixus',
        controller: 'ai',
        aiStyle: styles[1],
        overrides: {armorRoll: 3, characteristics: {tr: 7, st: 3, ag: 2, con: 4, w: 11}},
      },
    ],
  });

  let steps = 0;
  while (state.status !== 'ended' && steps < maxSteps) {
    steps += 1;
    const before = state;
    state = advanceAiControllers(state, {rng: createSeededRng(seed + steps)});
    if (state.status === 'ended') {
      break;
    }
    if (state.playMode === 'solo' && !state.plotting?.revealed) {
      throw new Error(`AI plotting stalled at step ${steps}`);
    }
    if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
      throw new Error(`AI combat allocation stalled at step ${steps}`);
    }
    if (state.phaseStep === 'combat' && state.combat?.revealed && state.combat.stage !== 'resolved') {
      state = resolveCombatPhase(state);
      continue;
    }
    if (state.phaseStep === 'combat' && state.combat?.stage === 'resolved') {
      state = advanceAiControllers(state, {rng: createSeededRng(seed + steps + 17)});
      if (state.status === 'ended') {
        break;
      }
      state = resolveNextPhase(state);
      continue;
    }
    if (state.plotting?.stage === 'resolution') {
      state = resolveNextPhase(state);
      continue;
    }
    if (state === before) {
      throw new Error(`AI match made no progress at step ${steps}`);
    }
  }

  return {state, steps};
};

describe('solo AI heuristics', () => {
  it('plots only legal orders for standing, kneeling, prone, stumble, and dropped-weapon states', () => {
    const base = startedMatch();
    const cases = [
      {id: 'standing', patch: {}},
      {id: 'kneeling', patch: {posture: 'kneeling'}},
      {id: 'prone', patch: {posture: 'prone'}},
      {id: 'stumble', patch: {mustStumble: true}},
      {
        id: 'dropped-weapon',
        patch: {weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false}},
      },
    ];

    cases.forEach(({patch}) => {
      let state = withGladiator(base, 'g2', patch);
      if (patch.weapon?.dropped) {
        state = dropItem(state, {
          kind: 'weapon',
          ownerId: 'g2',
          position: state.gladiators[1].position,
        });
        state = withGladiator(state, 'g2', patch);
      }
      const plot = chooseAiTurnPlot(state, 'g2', {rng: createSeededRng(7), style: 'balanced'});
      const window = readyAiPlotWindow(state, 'g2');
      let drafted = window;
      Object.entries(plot.phases).forEach(([phase, notation]) => {
        const recover = Boolean(plot.recovers?.[phase] || plot.recovers?.[Number(phase)]);
        drafted = plotTurnPhaseOrder(
          drafted,
          'g2',
          Number(phase),
          recover ? {notation, recover: true} : notation,
        );
      });
      const validation = validateTurnPlot(drafted, 'g2');
      expect(validation.ok, validation.errors.join(' ')).toBe(true);
      const current = plot.phases[state.phase] ?? '';
      const currentCheck = validateOrder(state, state.gladiators.find((gladiator) => gladiator.id === 'g2'), current);
      expect(currentCheck.ok, currentCheck.errors.join(' ')).toBe(true);
      if (patch.posture === 'prone') {
        expect(['KN', 'RO']).toContain(parseOrder(current).family);
      }
      if (patch.mustStumble) {
        expect(parseOrder(current).family).toBe('S');
      }
    });
  });

  it('never reads the human unrevealed plot or secret combat allocation', () => {
    let state = startedMatch({controllers: ['human', 'ai']});
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 1, 'F');
    state = plotTurnPhaseOrder(state, 'g1', 2, 'C');
    state = lockGladiatorPlot(state, 'g1');

    const first = chooseAiTurnPlot(state, 'g2', {rng: createSeededRng(11), style: 'balanced'});
    const redacted = getRedactedStateForPlayer(state, 'g2');
    expect(redacted.plots.g1[1].hidden).toBe(true);
    expect(redacted.plots.g1[1].notation).toBeUndefined();

    let altered = {
      ...state,
      plots: {
        ...state.plots,
        g1: {
          ...state.plots.g1,
          1: {notation: 'B'},
          2: {notation: 'X'},
        },
      },
    };
    const second = chooseAiTurnPlot(altered, 'g2', {rng: createSeededRng(11), style: 'balanced'});
    expect(second.phases).toEqual(first.phases);

    const phaseChoice = chooseAiPhasePlot(state, 'g2', {rng: createSeededRng(3)});
    expect(phaseChoice.redacted).toBe(true);

    const combatState = {
      ...state,
      phaseStep: 'combat',
      plotting: {...state.plotting, revealed: true, stage: 'resolution'},
      combat: {
        stage: 'allocating',
        revealed: false,
        currentGladiatorId: 'g2',
        locked: {g1: true, g2: false},
        engagements: [{id: 'g1-g2', gladiatorIds: ['g1', 'g2']}],
        allocations: {
          g1: {attacks: [{area: 1, cf: 4, order: 1}], defense: {1: 4, 2: 0, 3: 0, 4: 0, 5: 0}, locked: true},
          g2: {attacks: [], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}, locked: false},
        },
      },
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: 1, s: -1},
        facing: index === 0 ? 3 : 0,
      })),
    };
    const allocationA = chooseAiCombatAllocation(combatState, 'g2', {rng: createSeededRng(5), style: 'balanced'});
    const hiddenCombat = {
      ...combatState,
      combat: {
        ...combatState.combat,
        allocations: {
          ...combatState.combat.allocations,
          g1: {attacks: [{area: 5, cf: 1, order: 1}], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 8}, locked: true},
        },
      },
    };
    const allocationB = chooseAiCombatAllocation(hiddenCombat, 'g2', {rng: createSeededRng(5), style: 'balanced'});
    expect(allocationB.allocation).toEqual(allocationA.allocation);
    expect(getRedactedStateForPlayer(combatState, 'g2').combat.allocations.g1.hidden).toBe(true);

    const logged = {
      ...combatState,
      log: [
        ...(combatState.log ?? []),
        {
          type: 'combatAllocated',
          gladiatorId: 'g1',
          allocation: {attacks: [{area: 1, cf: 4, order: 1}], defense: {1: 4, 2: 0, 3: 0, 4: 0, 5: 0}},
        },
        {
          type: 'aiCombatAllocated',
          gladiatorId: 'g1',
          allocation: {attacks: [{area: 5, cf: 3, order: 1}], defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 5}},
        },
      ],
    };
    const redactedLog = getRedactedStateForPlayer(logged, 'g2').log.filter((entry) =>
      entry.gladiatorId === 'g1' && (entry.type === 'combatAllocated' || entry.type === 'aiCombatAllocated'),
    );
    expect(redactedLog.every((entry) => entry.hidden && entry.allocation == null)).toBe(true);
    const allocationFromLog = chooseAiCombatAllocation(logged, 'g2', {rng: createSeededRng(5), style: 'balanced'});
    expect(allocationFromLog.allocation).toEqual(allocationA.allocation);
  });

  it('writes legal Rule 8.31 combat allocations for each style', () => {
    const engaged = startedMatch({controllers: ['ai', 'ai']});
    const combatState = {
      ...engaged,
      phaseStep: 'combat',
      plotting: {...engaged.plotting, revealed: true, stage: 'combatHandoff', currentGladiatorId: 'g1'},
      combat: {
        stage: 'handoff',
        revealed: false,
        currentGladiatorId: 'g1',
        locked: {g1: false, g2: false},
        engagements: [{id: 'g1-g2', gladiatorIds: ['g1', 'g2']}],
        allocations: {},
      },
      gladiators: engaged.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: 1, s: -1},
        facing: index === 0 ? 3 : 0,
        posture: 'standing',
      })),
    };

    ['cautious', 'balanced', 'aggressive'].forEach((style) => {
      const choice = chooseAiCombatAllocation(combatState, 'g1', {rng: createSeededRng(21), style});
      const validation = validateAllocation(combatState, 'g1', choice.allocation);
      expect(validation.ok, validation.errors.join(' ')).toBe(true);
      const pool = availableCombatFactors(combatState, 'g1');
      const half = pool.available === 1 ? 1 : Math.floor(pool.available / 2);
      choice.allocation.attacks.forEach((attack) => {
        expect(attack.cf).toBeLessThanOrEqual(half);
      });
      const spent = choice.allocation.attacks.reduce((sum, attack) => sum + attack.cf, 0)
        + Object.values(choice.allocation.defense).reduce((sum, value) => sum + value, 0);
      expect(spent).toBeLessThanOrEqual(pool.available);
    });
  });

  it('attacks a legal 9.33 opponent when a 0-CF AI has positional CF against only one of two foes', () => {
    const origin = cube(0, 0, 0);
    let state = createMatch({
      seed: 1981,
      playMode: 'solo',
      gladiators: [
        {type: 'medium', name: 'Spartacus', controller: 'ai', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', controller: 'human', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'light', name: 'Flamma', controller: 'human', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => {
        if (gladiator.id === 'g1') {
          return {...gladiator, position: origin, facing: 0, cf: {current: 0, max: 15}, stun: 0};
        }
        if (gladiator.id === 'g2') {
          return {...gladiator, position: neighborInDirection(origin, 5), facing: 2};
        }
        return {...gladiator, position: neighborInDirection(origin, 0), facing: 3};
      }),
    };
    state = beginCombatPhase(state).state;
    const pool = availableCombatFactors(state, 'g1');
    expect(pool.zeroCfAttackOnly).toBe(true);
    expect(pool.positionalByTarget.g2).toBe(0);
    expect(pool.positionalByTarget.g3).toBe(1);

    const choice = chooseAiCombatAllocation(state, 'g1', {rng: createSeededRng(7), style: 'balanced'});
    const validation = validateAllocation(state, 'g1', choice.allocation);
    expect(validation.ok, validation.errors.join(' ')).toBe(true);
    expect(choice.allocation.attacks.every((attack) => attack.targetId === 'g3')).toBe(true);
    expect(choice.allocation.attacks.reduce((sum, attack) => sum + attack.cf, 0)).toBe(pool.available);
    expect(() => commitAiCombatAllocation(state, 'g1', {rng: createSeededRng(7), style: 'balanced'})).not.toThrow();
  });

  it('changes plotting or allocation tendencies across cautious, balanced, and aggressive styles', () => {
    const state = startedMatch({controllers: ['ai', 'ai']});
    const plots = ['cautious', 'balanced', 'aggressive'].map((style) =>
      chooseAiTurnPlot(state, 'g1', {rng: createSeededRng(99), style}).phases,
    );
    const combatState = {
      ...state,
      phaseStep: 'combat',
      combat: {
        stage: 'allocating',
        revealed: false,
        currentGladiatorId: 'g1',
        locked: {g1: false, g2: false},
        engagements: [{id: 'g1-g2', gladiatorIds: ['g1', 'g2']}],
        allocations: {},
      },
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: 1, s: -1},
        facing: index === 0 ? 3 : 0,
      })),
    };
    const allocations = ['cautious', 'balanced', 'aggressive'].map((style) =>
      chooseAiCombatAllocation(combatState, 'g1', {rng: createSeededRng(4), style}).allocation,
    );
    const attackTotals = allocations.map((allocation) =>
      allocation.attacks.reduce((sum, attack) => sum + attack.cf, 0),
    );

    const plotsDiffer = JSON.stringify(plots[0]) !== JSON.stringify(plots[2])
      || JSON.stringify(plots[0]) !== JSON.stringify(plots[1]);
    expect(plotsDiffer || attackTotals[0] !== attackTotals[2]).toBe(true);
    expect(attackTotals[2]).toBeGreaterThanOrEqual(attackTotals[0]);
  });

  it('recovers a nearby dropped weapon instead of ignoring it', () => {
    let state = startedMatch({controllers: ['ai', 'ai']});
    state = dropItem(state, {
      kind: 'weapon',
      ownerId: 'g1',
      position: state.gladiators[0].position,
    });
    state = withGladiator(state, 'g1', {
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
    });
    const choice = chooseAiPhasePlot(state, 'g1', {rng: createSeededRng(2), style: 'balanced'});
    expect(choice.notation.includes('R') || choice.recover).toBe(true);
    expect(validateOrder(state, state.gladiators[0], choice.notation).ok).toBe(true);

    const window = readyAiPlotWindow(state, 'g1');
    const committed = commitAiTurnPlot(window, 'g1', {rng: createSeededRng(2), style: 'balanced'});
    const recoveredPhase = Object.values(committed.plots.g1).some((entry) => entry?.recover || String(entry?.notation ?? '').includes('R'));
    expect(recoveredPhase).toBe(true);
  });

  it('rewrites only the current phase as KN or RO during a 15.7 prone replot', () => {
    let state = startedMatch({controllers: ['ai', 'ai']});
    state = {
      ...state,
      phase: 2,
      gladiators: state.gladiators.map((gladiator, index) => (
        index === 0 ? {...gladiator, posture: 'prone'} : gladiator
      )),
      plotting: {
        ...state.plotting,
        stage: 'handoff',
        revealed: false,
        currentGladiatorId: 'g1',
        locked: {g1: false, g2: true},
        replot: {phase: 2, gladiatorIds: ['g1']},
      },
      plots: {
        ...state.plots,
        g1: {...(state.plots?.g1 ?? {}), 2: {notation: 'F'}},
        g2: {...(state.plots?.g2 ?? {}), 2: {notation: 'X'}},
      },
    };
    const next = commitAiTurnPlot(state, 'g1', {rng: createSeededRng(8), style: 'balanced'});
    expect(['KN', 'RO']).toContain(parseOrder(next.plots.g1[2].notation).family);
    expect(next.plots.g2[2].notation).toBe('X');
  });

  it('surrenders only when hopelessly outmatched and otherwise returns a legal combat action', () => {
    const state = startedMatch({controllers: ['ai', 'ai']});
    const healthy = chooseAiCombatAction(state, 'g1', {rng: () => 0.99, style: 'balanced'});
    expect(healthy.type).toBe('none');

    const doomed = withGladiator(state, 'g1', {
      cf: {current: 1, max: 12},
      stun: 0,
      weapon: {kind: 'sword', held: false, dropped: true},
    });
    const surrender = chooseAiCombatAction(doomed, 'g1', {rng: () => 0.99, style: 'cautious'});
    expect(surrender.type).toBe('surrender');
  });

  it('runs a seeded AI-vs-AI Basic Game to a finished result without illegal states', () => {
    const {state, steps} = playAiMatch(1981, ['balanced', 'aggressive']);
    expect(steps).toBeLessThan(2500);
    expect(state.status).toBe('ended');
    expect(state.victory).toBeTruthy();
    state.gladiators.forEach((gladiator) => {
      expect(gladiator.position).toBeTruthy();
      expect(gladiator.facing).toBeGreaterThanOrEqual(0);
      expect(gladiator.facing).toBeLessThanOrEqual(5);
    });
  });

  it('does not keep resolving phases after the match has ended', () => {
    const ended = {
      ...startedMatch({controllers: ['ai', 'ai']}),
      status: 'ended',
      plotting: {stage: 'resolution', revealed: true, locked: {g1: true, g2: true}, currentGladiatorId: null},
    };
    const next = resolveNextPhase(ended);
    expect(next.status).toBe('ended');
    expect(next.log).toEqual(ended.log);
  });

  it('replays the same AI decisions from the same seed', () => {
    const state = startedMatch({controllers: ['ai', 'ai']});
    const left = chooseAiTurnPlot(state, 'g1', {rng: createSeededRng(1234), style: 'aggressive'});
    const right = chooseAiTurnPlot(state, 'g1', {rng: createSeededRng(1234), style: 'aggressive'});
    expect(left.phases).toEqual(right.phases);
  });

  it('rewrites a blank 15.7 phase as KN or RO without stalling solo AI play', () => {
    let state = null;
    for (let seed = 1; seed < 400; seed += 1) {
      let probe = createMatch({
        seed,
        playMode: 'solo',
        gladiators: [
          {type: 'medium', name: 'Spartacus', controller: 'ai', aiStyle: 'balanced', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: -3, con: 4, w: 14}}},
          {type: 'medium', name: 'Crixus', controller: 'ai', aiStyle: 'balanced', overrides: {armorRoll: 4, characteristics: {tr: 10, st: 2, ag: 3, con: 4, w: 14}}},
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
      probe = advanceAiControllers(probe, {rng: createSeededRng(seed + 50)});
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
    const next = advanceAiControllers(state, {rng: createSeededRng(8)});
    expect(next.plotting.replot).toBeFalsy();
    expect(['KN', 'RO']).toContain(parseOrder(next.plots.g1[2].notation).family);
    expect(next.plotting.revealed).toBe(true);
    expect(() => resolveNextPhase(next)).not.toThrow();
  });

  it('reveals an empty solo turn when no conscious plotter remains so AI play can recover stun', () => {
    let state = createMatch({
      seed: 904,
      playMode: 'solo',
      gladiators: [
        {type: 'medium', name: 'Spartacus', controller: 'ai', aiStyle: 'balanced', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', controller: 'ai', aiStyle: 'balanced', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = advanceAiControllers(state, {rng: createSeededRng(904)});
    const resolveFullPhase = (current) => {
      let next = resolveNextPhase(current);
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
        next = resolveNextPhase(next);
      }
      return next;
    };
    for (let phase = 1; phase <= 7; phase += 1) {
      state = resolveFullPhase(state);
      state = advanceAiControllers(state, {rng: createSeededRng(904 + phase)});
    }
    expect(state.phase).toBe(8);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => ({
        ...gladiator,
        conscious: false,
        posture: 'prone',
        stun: 4,
        cf: {current: 0, max: gladiator.cf.max},
      })),
    };
    state = resolveFullPhase(state);
    expect(state.status).not.toBe('ended');
    expect(state.turn).toBe(2);
    expect(state.phase).toBe(1);
    expect(state.plotting.revealed).toBe(true);
    expect(state.plotting.stage).toBe('resolution');
    expect(state.plotting.currentGladiatorId).toBeNull();
    state = advanceAiControllers(state, {rng: createSeededRng(905)});
    expect(state.plotting.revealed).toBe(true);
    state = resolveFullPhase(state);
    expect(state.log.some((entry) => entry.type === 'stunRecoveryHook' || entry.type === 'stunRecovered')).toBe(true);
  });
});
