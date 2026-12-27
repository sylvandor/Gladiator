import {describe, expect, it} from 'vitest';
import {
  acknowledgeHandoff,
  advanceAiControllers,
  createMatch,
  lockCombatAllocation,
  lockGladiatorPlot,
  plotTurnPhaseOrder,
  resolveNextPhase,
} from '../src/engine/index.js';
import {matchActionActorId, soloActorId, soloViewerId, viewerState} from '../src/ui/plotView.js';
import {reduce} from '../src/engine/index.js';

const mixedSoloMatch = () => createMatch({
  seed: 1981,
  playMode: 'solo',
  gladiators: [
    {
      type: 'medium',
      name: 'Spartacus',
      controller: 'human',
      overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}},
    },
    {
      type: 'medium',
      name: 'Crixus',
      controller: 'human',
      overrides: {armorRoll: 3, characteristics: {tr: 7, st: 3, ag: 2, con: 4, w: 11}},
    },
    {
      type: 'medium',
      name: 'Flamma',
      controller: 'ai',
      aiStyle: 'balanced',
      overrides: {armorRoll: 5, characteristics: {tr: 6, st: 2, ag: 3, con: 3, w: 10}},
    },
  ],
});

const humanVsAiMatch = () => createMatch({
  seed: 1981,
  playMode: 'solo',
  gladiators: [
    {
      type: 'medium',
      name: 'Spartacus',
      controller: 'human',
      overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}},
    },
    {
      type: 'medium',
      name: 'Crixus',
      controller: 'ai',
      aiStyle: 'balanced',
      overrides: {armorRoll: 3, characteristics: {tr: 7, st: 3, ag: 2, con: 4, w: 11}},
    },
  ],
});

const lockHumanTurn = (state, gladiatorId, phases) => {
  let next = state;
  if (next.plotting.stage === 'handoff') {
    next = acknowledgeHandoff(next);
  }
  Object.entries(phases).forEach(([phase, notation]) => {
    next = plotTurnPhaseOrder(next, gladiatorId, Number(phase), notation);
  });
  return lockGladiatorPlot(next, gladiatorId);
};

describe('solo secret viewer', () => {
  it('shows the active human plotter and hides the previous human secret orders', () => {
    let state = mixedSoloMatch();
    state = lockHumanTurn(state, 'g1', {1: 'F', 2: 'C'});
    expect(state.plotting.stage).toBe('handoff');
    expect(state.plotting.currentGladiatorId).toBe('g2');
    expect(soloViewerId(state)).toBe('g2');

    state = acknowledgeHandoff(state);
    expect(state.plotting.currentGladiatorId).toBe('g2');
    expect(soloViewerId(state)).toBe('g2');
    expect(soloActorId(state)).toBe('g2');

    const view = viewerState(state);
    expect(view.plots.g1[1].hidden).toBe(true);
    expect(view.plots.g1[1].notation).toBeUndefined();
    expect(view.plots.g1[2].notation).toBeUndefined();
    expect(view.plots.g2[1]?.hidden).not.toBe(true);
  });

  it('falls back to the first human after combat allocations are revealed', () => {
    const state = {
      ...mixedSoloMatch(),
      phaseStep: 'combat',
      plotting: {stage: 'resolution', revealed: true, currentGladiatorId: null},
      combat: {
        stage: 'revealed',
        revealed: true,
        currentGladiatorId: 'g3',
      },
    };
    expect(soloViewerId(state)).toBe('g1');
    expect(soloActorId(state)).toBe('g1');
  });

  it('binds solo throw and surrender to the human after the AI locks combat last', () => {
    let state = humanVsAiMatch();
    state = lockHumanTurn(state, 'g1', {1: 'F'});
    state = advanceAiControllers(state);
    expect(state.plotting.revealed).toBe(true);

    let guard = 0;
    while (state.phaseStep !== 'combat' && state.status !== 'ended' && guard < 16) {
      state = resolveNextPhase(state);
      state = advanceAiControllers(state);
      guard += 1;
    }
    expect(state.phaseStep).toBe('combat');
    expect(state.combat?.revealed).not.toBe(true);

    if (state.combat.stage === 'handoff' || state.plotting.stage === 'combatHandoff') {
      state = acknowledgeHandoff(state);
    }
    const humanId = state.combat.currentGladiatorId;
    expect(state.gladiators.find((gladiator) => gladiator.id === humanId)?.controller).toBe('human');
    state = lockCombatAllocation(state, humanId, {attacks: [], defense: {}});
    state = advanceAiControllers(state);

    expect(state.combat.revealed).toBe(true);
    expect(state.combat.currentGladiatorId).toBe('g2');
    expect(soloActorId(state)).toBe('g1');
    expect(soloViewerId(state)).toBe('g1');
    expect(matchActionActorId(state, 'g2')).toBe('g1');
  });

  it('blocks solo movement until secret plots are locked and revealed', () => {
    const state = humanVsAiMatch();
    expect(() => reduce(state, {type: 'ADVANCE_PHASE_STEP'})).toThrow(/lock in secret plots/);
  });
});
