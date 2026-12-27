import {describe, expect, it} from 'vitest';
import {
  acknowledgeHandoff,
  createMatch,
  cubeEquals,
  layNetHex,
  neighborInDirection,
  plotTurnPhaseOrder,
} from '../src/engine/index.js';
import {
  ACTION_GUIDE,
  actionButtonLabel,
  actionExplanation,
  formatOrderPlain,
  kickDirectionName,
  layNetDirectionName,
  plainOrderHint,
  visibleActionControls,
} from '../src/ui/actionCatalog.js';
import {guidedStepModel} from '../src/ui/guideView.js';
import {renderPlotStrip, renderResolutionBar} from '../src/ui/plotView.js';
import {renderRulesDrawer} from '../src/ui/rulesDrawerView.js';
import {RULES_REFERENCE, searchRulesReference} from '../src/data/rulesReference.js';

const fighters = (types = ['medium', 'heavy']) => types.map((type, index) => ({
  type,
  name: index === 0 ? 'Spartacus' : index === 1 ? 'Crixus' : `Gladiator ${index + 1}`,
  overrides: {
    armorRoll: 4,
    characteristicRolls: [6, 1],
    characteristics: {tr: 12, st: -1, ag: 1, con: 2, w: 14},
  },
}));

const sandboxMatch = (types, extra = {}) => createMatch({
  seed: 1981,
  playMode: 'sandbox',
  gladiators: fighters(types),
  ...extra,
});

const hotseatMatch = (types, extra = {}) => createMatch({
  seed: 4242,
  playMode: 'hotseat',
  gladiators: fighters(types),
  ...extra,
});

const fakeRoot = () => ({hidden: false, innerHTML: ''});

const facingOffsetForKick = (gladiator, kickNumber) =>
  ((gladiator.facing + (Number(kickNumber) - 1)) % 6 + 6) % 6;

describe('plain-language action names', () => {
  it('labels standard and special buttons in English instead of rulebook codes', () => {
    expect(actionButtonLabel({standard: 'SFL'})).toBe('Sidestep forward left');
    expect(actionButtonLabel({standard: 'SBR'})).toBe('Sidestep backward right');
    expect(actionButtonLabel({turnBefore: 'L'})).toBe('Turn left before moving');
    expect(actionButtonLabel({turnAfter: 'R'})).toBe('Turn right after moving');
    expect(actionButtonLabel({special: 'Q'})).toBe('Quick Move');
    expect(actionButtonLabel({roll: 'FL'})).toBe('Roll forward left');
    expect(actionButtonLabel({standard: 'F'})).not.toMatch(/\bF\b/);
    expect(actionButtonLabel({kick: 1})).not.toMatch(/K1|\(K/);
    expect(actionButtonLabel({lay: 1})).not.toMatch(/LN1|\(LN/);
  });

  it('names kick directions from the engine kick facing offset', () => {
    const gladiator = {position: {q: 0, r: 0, s: 0}, facing: 0};
    const expected = {
      1: 'front',
      2: 'front-right',
      3: 'back-right',
      4: 'back',
      5: 'back-left',
      6: 'front-left',
    };
    [1, 2, 3, 4, 5, 6].forEach((kick) => {
      const facing = facingOffsetForKick(gladiator, kick);
      const hex = neighborInDirection(gladiator.position, facing, 1);
      expect(hex).toEqual(neighborInDirection(gladiator.position, kick - 1, 1));
      expect(kickDirectionName(kick)).toBe(expected[kick]);
      expect(actionButtonLabel({kick})).toBe(`Kick ${expected[kick]}`);
    });
  });

  it('names lay-net hexes from the engine layNetHex placement', () => {
    const origin = {position: {q: 0, r: 0, s: 0}, facing: 0};
    const expected = {
      1: 'front-left',
      2: 'front',
      3: 'front-right',
    };
    [1, 2, 3].forEach((lay) => {
      const hex = layNetHex(origin, lay);
      const match = [0, 1, 2, 3, 4, 5].find((facing) =>
        cubeEquals(hex, neighborInDirection(origin.position, facing, 1)),
      );
      const names = ['front', 'front-right', 'back-right', 'back', 'back-left', 'front-left'];
      expect(names[match]).toBe(expected[lay]);
      expect(layNetDirectionName(lay)).toBe(expected[lay]);
      expect(actionButtonLabel({lay})).toBe(`Lay net ${expected[lay]}`);
    });
  });
});

describe('action explanations', () => {
  it('explains a selected action in one sentence consistent with the rules spec', () => {
    expect(actionExplanation({standard: 'F'})).toMatch(/one hex directly forward/i);
    expect(actionExplanation({standard: 'C'})).toMatch(/three hexes/i);
    expect(actionExplanation({standard: 'C'})).toMatch(/no special/i);
    expect(actionExplanation({special: 'Q'})).toMatch(/two hexes/i);
    expect(actionExplanation({turnBefore: 'L'})).toMatch(/before/i);
    expect(actionExplanation({kick: 2})).toMatch(/front-right/i);
    expect(actionExplanation({lay: 1})).toMatch(/front-left/i);
    expect(actionExplanation({standard: 'RO'})).toMatch(/prone/i);
    expect(actionExplanation({standard: 'SFL'}).split(/[.!?]/).filter(Boolean)).toHaveLength(1);
  });
});

describe('plain drafted and plotted orders', () => {
  it('rewrites engine notation into readable words', () => {
    expect(formatOrderPlain('')).toBe('Wait');
    expect(formatOrderPlain('SFL')).toBe('Sidestep forward left');
    expect(formatOrderPlain('(L)F(K2)')).toBe(
      'Turn left before moving, Forward, Kick front-right',
    );
    expect(formatOrderPlain('(Q)RO-FR')).toBe('Quick Move, Roll forward right');
    expect(formatOrderPlain('(LN3)X')).toBe('Lay net front-right, Pause');
    expect(formatOrderPlain('SFL')).not.toMatch(/SFL/);
  });

  it('shows plotted phases in plain words on the plot strip', () => {
    let state = hotseatMatch();
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 1, '(L)F');
    const root = fakeRoot();
    renderPlotStrip(root, state, 1);
    expect(root.innerHTML).toContain('Turn left before moving, Forward');
    expect(root.innerHTML).not.toMatch(/\(L\)F/);
    expect(root.innerHTML).toMatch(/choose Recover/i);
  });

  it('reveals plotted orders in plain words without exposing hidden opponent plots', () => {
    let state = hotseatMatch();
    state = acknowledgeHandoff(state);
    state = plotTurnPhaseOrder(state, 'g1', 1, 'SBR');
    state.plotting.stage = 'resolution';
    state.plotting.revealed = true;
    state.plots.g2[1] = {hidden: true};
    const root = fakeRoot();
    renderResolutionBar(root, state);
    expect(root.innerHTML).toContain('Sidestep backward right');
    expect(root.innerHTML).not.toMatch(/>SBR</);
    expect(root.innerHTML).not.toContain('Crixus plotted Sidestep');
  });
});

describe('relevant action controls', () => {
  it('hides net actions in Basic play and for a non-Retiarius', () => {
    const basic = sandboxMatch(['medium', 'heavy']);
    const basicVisible = visibleActionControls(basic, basic.gladiators[0], {fullTurnPlot: false});
    expect(basicVisible.nets).toBe(false);
    expect(basicVisible.lay).toBe(false);

    const advancedHeavy = sandboxMatch(['heavy', 'medium'], {advancedGame: true});
    const heavyVisible = visibleActionControls(advancedHeavy, advancedHeavy.gladiators[0], {
      fullTurnPlot: false,
    });
    expect(heavyVisible.nets).toBe(false);
  });

  it('shows net actions for an Advanced Retiarius holding the net', () => {
    const state = sandboxMatch(['retiarius', 'medium'], {advancedGame: true});
    const visible = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: false});
    expect(visible.nets).toBe(true);
    expect(visible.lay).toBe(true);
    expect(visible.repel).toBe(true);
  });

  it('hides roll and kick on the current sandbox phase when they cannot be used', () => {
    const state = sandboxMatch(['medium', 'heavy']);
    const standing = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: false});
    expect(standing.roll).toBe(false);
    expect(standing.kick).toBe(false);

    state.gladiators[0].posture = 'prone';
    const prone = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: false});
    expect(prone.roll).toBe(true);
    expect(prone.standards).toEqual(['KN', 'RO']);

    state.gladiators[0].posture = 'standing';
    state.droppedItems = [{id: 'item-1', kind: 'weapon', position: {...state.gladiators[0].position}}];
    const withItem = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: false});
    expect(withItem.kick).toBe(true);
  });

  it('keeps later-phase roll and kick reachable during full-turn plotting', () => {
    const state = hotseatMatch(['medium', 'heavy']);
    const visible = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: true});
    expect(state.gladiators[0].posture ?? 'standing').toBe('standing');
    expect(visible.roll).toBe(true);
    expect(visible.kick).toBe(true);
    expect(visible.recover).toBe(true);
    expect(visible.stumble).toBe(true);
    expect(visible.standards).toEqual(expect.arrayContaining(['F', 'KN', 'RO', 'R', 'S']));
  });

  it('limits a prone rewrite to kneel and roll', () => {
    const state = hotseatMatch(['medium', 'heavy']);
    state.plotting.replot = true;
    state.gladiators[0].posture = 'prone';
    const visible = visibleActionControls(state, state.gladiators[0], {
      fullTurnPlot: false,
      replot: true,
    });
    expect(visible.standards).toEqual(['KN', 'RO']);
    expect(visible.kick).toBe(false);
    expect(visible.nets).toBe(false);
  });
});

describe('action guide and helper text', () => {
  it('lists every action with a meaning and the original 1981 notation', () => {
    const notations = ACTION_GUIDE.map((entry) => entry.notation);
    expect(notations).toEqual(expect.arrayContaining([
      'F', 'B', 'SFL', 'SFR', 'SBL', 'SBR', 'C', 'X', 'S', 'R', 'KN',
      'RO-FL', 'RO-FR', 'RO-BL', 'RO-BR',
      '(Q)', '(L)', '(R)', '(K1)', '(K2)', '(K3)', '(K4)', '(K5)', '(K6)',
      '(TN)', '(SN)', '(RN)', '(LN1)', '(LN2)', '(LN3)',
    ]));
    ACTION_GUIDE.forEach((entry) => {
      expect(entry.name.length).toBeGreaterThan(3);
      expect(entry.meaning.length).toBeGreaterThan(20);
      expect(entry.notation.length).toBeGreaterThan(0);
    });
    expect(ACTION_GUIDE.find((entry) => entry.notation === 'SFL').name).toBe('Sidestep forward left');
    expect(ACTION_GUIDE.find((entry) => entry.notation === '(K2)').name).toBe('Kick front-right');
    expect(ACTION_GUIDE.find((entry) => entry.notation === '(LN1)').name).toBe('Lay net front-left');
  });

  it('opens the action guide from the rules drawer data', () => {
    expect(RULES_REFERENCE.sections.some((section) => section.id === 'action-guide')).toBe(true);
    expect(searchRulesReference('sidestep').some((section) => section.id === 'action-guide')).toBe(true);
    const root = fakeRoot();
    renderRulesDrawer(root, {open: true, sectionId: 'action-guide'});
    expect(root.innerHTML).toContain('Action guide');
    expect(root.innerHTML).toContain('Sidestep forward left');
    expect(root.innerHTML).toContain('SFL');
    expect(root.innerHTML).toContain('(K2)');
    expect(root.innerHTML).toContain('Kick front-right');
  });

  it('rewrites helper text that relied on action codes', () => {
    const sandbox = guidedStepModel(sandboxMatch(), 'match');
    expect(sandbox.prompt).not.toMatch(/\bR\b|\(K#\)|KN or RO/);
    expect(sandbox.prompt).toMatch(/recover/i);

    let plot = hotseatMatch();
    plot.plotting.stage = 'plotting';
    plot.plotting.replot = true;
    const replot = guidedStepModel(plot, 'match');
    expect(replot.prompt).toMatch(/kneel/i);
    expect(replot.prompt).toMatch(/roll/i);
    expect(replot.prompt).not.toMatch(/KN or RO/);
  });

  it('rewrites engine validation hints that still use codes', () => {
    expect(plainOrderHint('A roll must be written as RO-FL, RO-FR, RO-BL, or RO-BR.')).toMatch(/forward left/i);
    expect(plainOrderHint('A prone gladiator must plot KN or RO (13.1, 15.7).')).toMatch(/kneel or roll/i);
    expect(plainOrderHint('(K#) requires a dropped item in the hex at the moment of the kick (12.7).')).toMatch(/kick/i);
    expect(plainOrderHint('(K#) requires a dropped item in the hex at the moment of the kick (12.7).')).not.toMatch(/\(K#\)/);
  });
});
