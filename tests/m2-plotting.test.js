import {describe, expect, it} from 'vitest';
import {
  acknowledgeHandoff,
  advancePhase,
  createMatch,
  deserializeGameState,
  getRedactedStateForPlayer,
  lockCombatAllocation,
  lockGladiatorPlot,
  matchLogSheets,
  plotPhaseOrder,
  resolveCombatPhase,
  plotTurnPhaseOrder,
  positionalAdvantageForGladiator,
  reduce,
  remainingTurnPlotAllowance,
  resolveNextPhase,
  serializeGameState,
  setPlayMode,
  validateTurnPlot,
} from '../src/engine/index.js';

const startedMatch = (types = ['medium', 'heavy'], playMode = 'sandbox') => createMatch({
  seed: 1981,
  playMode,
  gladiators: types.map((type, index) => ({
    type,
    name: index === 0 ? 'Spartacus' : 'Crixus',
    overrides: {
      armorRoll: 4,
      characteristicRolls: [6, 1],
      characteristics: {tr: 12, st: -1, ag: 1, con: 2, w: 14},
    },
  })),
});

const hotseatMatch = (types) => startedMatch(types, 'hotseat');

const finishCombatWindow = (state, stepper) => {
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
    next = stepper(next);
  }
  return next;
};

const plotPhases = (state, gladiatorId, notations) => {
  let next = state;
  Object.entries(notations).forEach(([phase, notation]) => {
    next = plotTurnPhaseOrder(next, gladiatorId, Number(phase), notation);
  });
  return next;
};

const lockCurrent = (state) => lockGladiatorPlot(state, state.plotting.currentGladiatorId);

const plotAndLock = (state, notations) => {
  const ready = state.plotting.stage === 'handoff' ? acknowledgeHandoff(state) : state;
  return lockCurrent(plotPhases(ready, ready.plotting.currentGladiatorId, notations));
};

describe('hotseat turn plotting', () => {
  it('starts a hotseat turn on a pass-the-device handoff for player 1', () => {
    const state = hotseatMatch();
    expect(state.playMode).toBe('hotseat');
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.currentGladiatorId).toBe('g1');
    expect(state.plotting.revealed).toBe(false);
    expect(state.plotting.locked.g1).toBe(false);
    expect(state.plotting.locked.g2).toBe(false);
  });

  it('writes secret orders across phases 1-8 and leaves unused phases blank (4.2, errata 6.1)', () => {
    let state = acknowledgeHandoff(hotseatMatch(['medium', 'medium']));
    state = plotPhases(state, 'g1', {1: 'F', 2: '(Q)F', 4: 'X', 7: '(L)B'});
    expect(state.plots.g1[1].notation).toBe('F');
    expect(state.plots.g1[2].notation).toBe('(Q)F');
    expect(state.plots.g1[3]).toBeNull();
    expect(state.plots.g1[8]).toBeNull();
    expect(remainingTurnPlotAllowance(state, 'g1')).toMatchObject({
      allowance: 5,
      used: 4,
      remaining: 1,
    });
  });

  it('rejects Quick Move with C, KN, or X and rejects (Q) used more than once', () => {
    const state = acknowledgeHandoff(hotseatMatch());
    expect(() => plotTurnPhaseOrder(state, 'g1', 2, '(Q)C')).toThrow(/Quick Move/);
    expect(() => plotTurnPhaseOrder(state, 'g1', 3, '(Q)X')).toThrow(/Quick Move/);
    expect(() => plotTurnPhaseOrder(state, 'g1', 4, '(Q)KN')).toThrow(/Quick Move/);
    expect(() => plotTurnPhaseOrder(state, 'g1', 5, '(Q)(Q)F')).toThrow(/more than once/);
  });

  it('rejects a turn plot that exceeds movement allowance at lock-in', () => {
    let state = acknowledgeHandoff(hotseatMatch(['heavy', 'heavy']));
    state = plotPhases(state, 'g1', {1: 'F', 2: 'F', 3: 'X', 4: 'B', 5: 'SFL', 6: 'SFR'});
    const validation = validateTurnPlot(state, 'g1');
    expect(validation.ok).toBe(false);
    expect(validation.errors.join(' ')).toMatch(/allowance/i);
    expect(() => lockGladiatorPlot(state, 'g1')).toThrow(/allowance/i);
  });

  it('rejects plotting out of turn, duplicate lock-in, and illegal current-phase posture orders', () => {
    let state = acknowledgeHandoff(hotseatMatch());
    expect(() => plotTurnPhaseOrder(state, 'g2', 1, 'F')).toThrow(/current plotting gladiator/);
    state = plotTurnPhaseOrder(state, 'g1', 1, 'F');
    state = lockGladiatorPlot(state, 'g1');
    expect(state.plotting.locked.g1).toBe(true);
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.currentGladiatorId).toBe('g2');
    expect(() => lockGladiatorPlot(state, 'g1')).toThrow(/handoff|already locked/i);

    state = acknowledgeHandoff(state);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g2' ? {...gladiator, posture: 'prone'} : gladiator
      )),
    };
    expect(() => plotTurnPhaseOrder(state, 'g2', 1, 'F')).toThrow(/prone/i);
  });

  it('does not allow sandbox phase advance or current-phase plotting while hotseat plots are secret', () => {
    const state = hotseatMatch();
    expect(() => plotPhaseOrder(state, 'g1', 'F')).toThrow(/secret|hotseat/i);
    expect(() => advancePhase(state)).toThrow(/lock in secret plots/);
    expect(() => resolveNextPhase(state)).toThrow(/lock in secret plots/);
  });
});

describe('hidden information boundaries', () => {
  it('hides opponent unrevealed plots and log notations from the other player', () => {
    let state = acknowledgeHandoff(hotseatMatch());
    state = plotTurnPhaseOrder(state, 'g1', 1, 'F');
    state = plotTurnPhaseOrder(state, 'g1', 2, '(Q)SFR');
    state = lockGladiatorPlot(state, 'g1');

    const forPlayer2 = getRedactedStateForPlayer(state, 'g2');
    expect(forPlayer2.plots.g1[1]).toEqual({hidden: true});
    expect(forPlayer2.plots.g1[2]).toEqual({hidden: true});
    expect(forPlayer2.plots.g2[1]).toBeNull();
    expect(forPlayer2.log.some((entry) => entry.type === 'turnPhasePlotted' && entry.notation === 'F')).toBe(false);
    expect(JSON.stringify(forPlayer2.plots.g1)).not.toMatch(/SFR/);

    const forPlayer1 = getRedactedStateForPlayer(state, 'g1');
    expect(forPlayer1.plots.g1[1].notation).toBe('F');
    expect(forPlayer1.plots.g1[2].notation).toBe('(Q)SFR');
  });

  it('hides unexecuted hotseat orders on log sheets until plots are revealed', () => {
    let state = acknowledgeHandoff(hotseatMatch());
    state = plotTurnPhaseOrder(state, 'g1', 1, '(L)F');
    expect(matchLogSheets(state)[0].turnPlot.find((entry) => entry.phase === 1).notation).toBe('');

    state = lockGladiatorPlot(state, 'g1');
    state = plotAndLock(state, {1: 'B'});
    expect(state.plotting.revealed).toBe(true);
    expect(matchLogSheets(state)[0].turnPlot.find((entry) => entry.phase === 1).notation).toBe('(L)F');
    expect(matchLogSheets(state)[1].turnPlot.find((entry) => entry.phase === 1).notation).toBe('B');
  });

  it('exposes every locked plot after reveal', () => {
    let state = plotAndLock(hotseatMatch(), {1: 'F', 3: 'X'});
    state = plotAndLock(state, {1: 'B', 2: 'C'});
    expect(state.plotting.revealed).toBe(true);
    expect(state.plotting.stage).toBe('resolution');

    const forPlayer1 = getRedactedStateForPlayer(state, 'g1');
    const forPlayer2 = getRedactedStateForPlayer(state, 'g2');
    expect(forPlayer1.plots.g2[1].notation).toBe('B');
    expect(forPlayer2.plots.g1[1].notation).toBe('F');
    expect(forPlayer2.plots.g1[3].notation).toBe('X');
  });
});

describe('simultaneous resolution', () => {
  it('resolves all eight phases for both gladiators and advances to turn 2', () => {
    let state = plotAndLock(hotseatMatch(['light', 'light']), {
      1: 'F',
      2: 'F',
      3: 'X',
      4: '(L)F',
    });
    state = plotAndLock(state, {
      1: 'B',
      2: 'X',
      5: 'SFR',
    });

    const start1 = {...state.gladiators[0].position};
    const facing1 = state.gladiators[0].facing;
    const start2 = {...state.gladiators[1].position};
    const facing2 = state.gladiators[1].facing;

    for (let phase = 1; phase <= 8; phase += 1) {
      expect(state.phase).toBe(phase);
      expect(state.plotting.stage).toBe('resolution');
      state = finishCombatWindow(resolveNextPhase(state), resolveNextPhase);
    }

    expect(state.turn).toBe(2);
    expect(state.phase).toBe(1);
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.revealed).toBe(false);
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(0);
    expect(state.log.some((entry) => entry.type === 'phaseOrdersRevealed' && entry.phase === 1)).toBe(true);
    expect(state.log.some((entry) => entry.type === 'movementExecuted')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'turnAdvanced' && entry.turn === 2)).toBe(true);

    expect(state.gladiators[0].position).not.toEqual(start1);
    expect(state.gladiators[1].position).not.toEqual(start2);
    expect(state.gladiators[0].facing).not.toBe(facing1);
    expect(state.gladiators[1].facing).toBe(facing2);
  });

  it('treats a later-phase order that became illegal as no movement (6.6)', () => {
    let state = plotAndLock(hotseatMatch(), {1: 'KN', 2: 'RO-FL'});
    state = plotAndLock(state, {1: 'X'});
    state = finishCombatWindow(resolveNextPhase(state), resolveNextPhase);
    expect(state.gladiators[0].posture).toBe('kneeling');
    const hex = {...state.gladiators[0].position};
    state = finishCombatWindow(resolveNextPhase(state), resolveNextPhase);
    expect(state.gladiators[0].position).toEqual(hex);
    expect(state.gladiators[0].posture).toBe('kneeling');
    expect(state.log.some((entry) => entry.type === 'illegalOrderTreatedAsNoMovement')).toBe(true);
  });

  it('plots a full next turn after a conscious prone fighter survives rollover with a pending stumble', () => {
    let state = plotAndLock(hotseatMatch(['medium', 'medium']), {1: 'X'});
    state = plotAndLock(state, {1: 'X'});
    for (let phase = 1; phase <= 8; phase += 1) {
      state = finishCombatWindow(resolveNextPhase(state), resolveNextPhase);
    }
    expect(state.turn).toBe(2);
    expect(state.plotting.stage).toBe('handoff');

    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {...gladiator, posture: 'prone', mustStumble: true, conscious: true}
          : gladiator
      )),
    };
    state = plotAndLock(state, {1: 'KN', 2: 'F'});
    state = plotAndLock(state, {1: 'X', 2: 'X'});
    expect(state.plotting.stage).toBe('resolution');
    expect(state.plots.g1[1].notation).toBe('KN');
    expect(state.plots.g1[2].notation).toBe('F');
    expect(state.plots.g2[1].notation).toBe('X');
    state = finishCombatWindow(resolveNextPhase(state), resolveNextPhase);
    expect(state.gladiators.find((gladiator) => gladiator.id === 'g1').posture).toBe('kneeling');
  });
});

describe('plot serialization', () => {
  it('round-trips mid-plot hotseat state, including hidden-information fields', () => {
    let state = acknowledgeHandoff(hotseatMatch());
    state = plotTurnPhaseOrder(state, 'g1', 1, '(R)F');
    state = plotTurnPhaseOrder(state, 'g1', 4, 'X');
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.playMode).toBe('hotseat');
    expect(restored.plotting.stage).toBe('plotting');
    expect(restored.plotting.currentGladiatorId).toBe('g1');
    expect(restored.plots.g1[1].notation).toBe('(R)F');
    expect(restored.plots.g1[4].notation).toBe('X');
    expect(getRedactedStateForPlayer(restored, 'g2').plots.g1[1]).toEqual({hidden: true});
  });

  it('round-trips mid-resolution state and continues stepping phases', () => {
    let state = plotAndLock(hotseatMatch(['medium', 'medium']), {1: 'F', 2: 'F'});
    state = plotAndLock(state, {1: 'X', 2: 'B'});
    state = finishCombatWindow(resolveNextPhase(state), resolveNextPhase);
    expect(state.phase).toBe(2);

    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.plotting.stage).toBe('resolution');
    expect(restored.plotting.revealed).toBe(true);
    expect(restored.plots.g1[2].notation).toBe('F');
    const continued = finishCombatWindow(resolveNextPhase(restored), resolveNextPhase);
    expect(continued.phase).toBe(3);
    expect(continued.executed.g1[2].notation).toBe('F');
  });

  it('keeps sandbox mode available through the reducer', () => {
    let state = startedMatch();
    expect(state.playMode).toBe('sandbox');
    state = reduce(state, {type: 'SET_PLAY_MODE', payload: {playMode: 'hotseat'}});
    expect(state.playMode).toBe('hotseat');
    state = reduce(state, {type: 'SET_PLAY_MODE', payload: {playMode: 'sandbox'}});
    expect(state.playMode).toBe('sandbox');
    state = plotPhaseOrder(state, 'g1', 'F');
    state = finishCombatWindow(advancePhase(state), advancePhase);
    expect(state.phase).toBe(2);
    state = setPlayMode(state, 'hotseat');
    expect(state.plotting.stage).toBe('handoff');
  });

  it('counts only unresolved plots after switching from sandbox to hotseat', () => {
    let state = startedMatch(['heavy', 'heavy']);
    state = plotPhaseOrder(state, 'g1', 'F');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = finishCombatWindow(advancePhase(state), advancePhase);
    expect(state.phase).toBe(2);
    expect(state.gladiators[0].phasesMovedThisTurn).toBe(1);

    state = setPlayMode(state, 'hotseat');
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 2, 'F');
    state = plotTurnPhaseOrder(state, 'g1', 3, 'F');
    state = plotTurnPhaseOrder(state, 'g1', 4, 'F');

    expect(remainingTurnPlotAllowance(state, 'g1')).toMatchObject({
      allowance: 4,
      used: 4,
      remaining: 0,
    });
    expect(validateTurnPlot(state, 'g1').ok).toBe(true);
    expect(() => lockGladiatorPlot(state, 'g1')).not.toThrow();
  });

  it('blocks ADVANCE_PHASE_STEP until hotseat plots are locked and revealed', () => {
    let state = acknowledgeHandoff(hotseatMatch());
    state = plotTurnPhaseOrder(state, 'g1', 1, 'F');
    state = lockGladiatorPlot(state, 'g1');
    const start = {...state.gladiators[0].position};

    expect(() => reduce(state, {type: 'ADVANCE_PHASE_STEP'})).toThrow(/lock in secret plots/);
    expect(state.gladiators[0].position).toEqual(start);
    expect(state.plotting.revealed).toBe(false);
    expect(state.executed?.g1?.[1]?.notation).toBeFalsy();
  });

  it('resets hotseat plotting when ADVANCE_PHASE rolls into the next turn', () => {
    let state = plotAndLock(hotseatMatch(['light', 'light']), {1: 'X'});
    state = plotAndLock(state, {1: 'X'});
    for (let phase = 1; phase <= 8; phase += 1) {
      state = finishCombatWindow(
        reduce(state, {type: 'ADVANCE_PHASE'}),
        (next) => reduce(next, {type: 'ADVANCE_PHASE'}),
      );
    }
    expect(state.turn).toBe(2);
    expect(state.phase).toBe(1);
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.revealed).toBe(false);
    expect(state.plotting.locked.g1).toBe(false);
    expect(state.plotting.locked.g2).toBe(false);
    expect(() => reduce(state, {type: 'ADVANCE_PHASE'})).toThrow(/lock in secret plots/);
  });

  it('resets hotseat plotting when ADVANCE_PHASE_STEP rolls into the next turn', () => {
    let state = plotAndLock(hotseatMatch(['light', 'light']), {1: 'X'});
    state = plotAndLock(state, {1: 'X'});
    for (let phase = 1; phase <= 8; phase += 1) {
      let guard = 0;
      while (state.turn === 1 && state.phase === phase && guard < 12) {
        guard += 1;
        if (state.phaseStep === 'combat') {
          state = finishCombatWindow(state, (next) => reduce(next, {type: 'ADVANCE_PHASE_STEP'}));
        } else {
          state = reduce(state, {type: 'ADVANCE_PHASE_STEP'});
        }
      }
    }
    expect(state.turn).toBe(2);
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.revealed).toBe(false);
    expect(state.plotting.locked.g1).toBe(false);
  });

  it('rejects legacy plot and clear actions after hotseat plots lock', () => {
    let state = plotAndLock(hotseatMatch(), {1: 'F'});
    expect(() => reduce(state, {
      type: 'CLEAR_PHASE_ORDER',
      payload: {gladiatorId: 'g1'},
    })).toThrow(/locked|hotseat/i);

    state = plotAndLock(state, {1: 'B'});
    expect(state.plotting.revealed).toBe(true);
    expect(() => reduce(state, {
      type: 'PLOT_PHASE_ORDER',
      payload: {gladiatorId: 'g1', notation: 'X'},
    })).toThrow(/locked|hotseat/i);
    expect(state.plots.g1[1].notation).toBe('F');
  });

  it('canonicalizes structured hotseat orders to notation before storing', () => {
    let state = hotseatMatch(['medium', 'medium']);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
      })),
    };
    state = acknowledgeHandoff(state);
    state = reduce(state, {
      type: 'PLOT_TURN_PHASE_ORDER',
      payload: {gladiatorId: 'g1', phase: 1, order: {standard: 'X'}},
    });
    expect(state.plots.g1[1].notation).toBe('X');
    state = lockGladiatorPlot(state, 'g1');
    state = acknowledgeHandoff(state);
    state = reduce(state, {
      type: 'PLOT_TURN_PHASE_ORDER',
      payload: {gladiatorId: 'g2', phase: 1, order: {standard: 'X'}},
    });
    expect(state.plots.g2[1].notation).toBe('X');
    state = lockGladiatorPlot(state, 'g2');
    state = resolveNextPhase(state);
    expect(state.executed.g1[1].notation).toBe('X');
    expect(state.executed.g2[1].notation).toBe('X');
    expect(() => positionalAdvantageForGladiator(state, 'g1')).not.toThrow();
  });
});
