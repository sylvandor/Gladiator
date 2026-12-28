import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {
  acknowledgeHandoff,
  createMatch,
  cubeEquals,
  formatCombatLogEntry,
  layNetHex,
  neighborInDirection,
  parseOrder,
  plotTurnPhaseOrder,
  validateOrder,
  validateTurnPlot,
} from '../src/engine/index.js';
import {
  ACTION_GUIDE,
  actionButtonLabel,
  actionExplanation,
  formatOrderPlain,
  kickDirectionName,
  layNetDirectionName,
  plainOrderHint,
  selectedActionExplanation,
  shouldClearSelectedAction,
  visibleActionControls,
} from '../src/ui/actionCatalog.js';
import {plainCombatLogText, renderCombatLog} from '../src/ui/combatLogView.js';
import {guidedStepModel} from '../src/ui/guideView.js';
import {renderActionLog, renderPlotStrip, renderResolutionBar} from '../src/ui/plotView.js';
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
    expect(prone.turns).toBe(true);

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

  it('keeps later-phase kick controls available while currently ensnared during full-turn plotting (17.355)', () => {
    const state = hotseatMatch(['medium', 'retiarius'], {advancedGame: true});
    state.gladiators[0].ensnared = true;
    state.gladiators[0].ensnaredBy = 'g2';

    const fullTurn = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: true});
    expect(fullTurn.kick).toBe(true);
    expect(fullTurn.quick).toBe(true);
    expect(fullTurn.turns).toBe(true);

    const currentPhase = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: false});
    expect(currentPhase.kick).toBe(false);

    expect(validateOrder(state, state.gladiators[0], 'X(K1)').ok).toBe(false);
    let plotted = acknowledgeHandoff(state);
    plotted = plotTurnPhaseOrder(plotted, 'g1', 2, 'X(K1)');
    expect(plotted.plots.g1[2].notation).toBe('X(K1)');
    expect(validateTurnPlot(plotted, 'g1').ok).toBe(true);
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
    expect(visible.turns).toBe(true);
  });

  it('keeps kneel turns visible and hides turns only after Roll is chosen', () => {
    const state = sandboxMatch(['medium', 'heavy']);
    state.gladiators[0].posture = 'prone';
    const undecided = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: false});
    expect(undecided.turns).toBe(true);

    const kneeling = visibleActionControls(state, state.gladiators[0], {
      fullTurnPlot: false,
      selectedStandard: 'KN',
    });
    expect(kneeling.turns).toBe(true);

    const rolling = visibleActionControls(state, state.gladiators[0], {
      fullTurnPlot: false,
      selectedStandard: 'RO',
    });
    expect(rolling.turns).toBe(false);
    expect(rolling.quick).toBe(true);
  });

  it('shows prone kneel net actions until Roll is chosen', () => {
    const state = sandboxMatch(['retiarius', 'medium'], {advancedGame: true});
    state.gladiators[0].posture = 'prone';
    const prone = visibleActionControls(state, state.gladiators[0], {fullTurnPlot: false});
    expect(prone.nets).toBe(true);
    expect(prone.lay).toBe(true);
    expect(prone.repel).toBe(true);

    const kneeling = visibleActionControls(state, state.gladiators[0], {
      fullTurnPlot: false,
      selectedStandard: 'KN',
    });
    expect(kneeling.nets).toBe(true);
    expect(kneeling.repel).toBe(true);

    const rolling = visibleActionControls(state, state.gladiators[0], {
      fullTurnPlot: false,
      selectedStandard: 'RO',
    });
    expect(rolling.nets).toBe(false);
    expect(rolling.lay).toBe(false);
    expect(rolling.repel).toBe(false);

    state.plotting = {...state.plotting, replot: true};
    const rewrite = visibleActionControls(state, state.gladiators[0], {
      fullTurnPlot: false,
      replot: true,
    });
    expect(rewrite.nets).toBe(true);
    expect(rewrite.lay).toBe(true);
    expect(rewrite.repel).toBe(true);

    const rewriteRoll = visibleActionControls(state, state.gladiators[0], {
      fullTurnPlot: false,
      replot: true,
      selectedStandard: 'RO',
    });
    expect(rewriteRoll.nets).toBe(false);
    expect(rewriteRoll.lay).toBe(false);
    expect(rewriteRoll.repel).toBe(false);
  });

  it('never hides a special-action control the engine accepts with an available standard', () => {
    const specialOrders = (standard) => [
      {control: 'quick', notation: `(Q)${standard}`},
      {control: 'turns', notation: `(L)${standard}`},
      {control: 'turns', notation: `${standard}(R)`},
      {control: 'kick', notation: `${standard}(K1)`},
      {control: 'nets', notation: `(TN)${standard}`},
      {control: 'nets', notation: `${standard}(SN)`},
      {control: 'lay', notation: `(LN1)${standard}`},
      {control: 'repel', notation: `(RN)${standard}`},
      {control: 'repel', notation: `${standard}(RN)`},
    ];
    const controlVisible = (visible, control) => {
      if (control === 'quick') return visible.quick;
      if (control === 'turns') return visible.turns;
      if (control === 'kick') return visible.kick;
      if (control === 'nets') return visible.nets;
      if (control === 'lay') return visible.lay;
      if (control === 'repel') return visible.repel;
      return false;
    };

    const scenarios = [
      {label: 'sandbox standing', playMode: 'sandbox', posture: 'standing', advancedGame: true, fullTurnPlot: false},
      {label: 'sandbox prone', playMode: 'sandbox', posture: 'prone', advancedGame: true, fullTurnPlot: false},
      {label: 'sandbox kneeling', playMode: 'sandbox', posture: 'kneeling', advancedGame: true, fullTurnPlot: false},
      {label: 'hotseat full turn', playMode: 'hotseat', posture: 'standing', advancedGame: true, fullTurnPlot: true},
      {label: 'prone rewrite', playMode: 'hotseat', posture: 'prone', advancedGame: true, fullTurnPlot: false, replot: true, selectedStandard: 'KN'},
      {label: 'sandbox prone kneel', playMode: 'sandbox', posture: 'prone', advancedGame: true, fullTurnPlot: false, selectedStandard: 'KN'},
      {label: 'basic standing', playMode: 'sandbox', posture: 'standing', advancedGame: false, fullTurnPlot: false, types: ['medium', 'heavy']},
      {label: 'basic prone', playMode: 'sandbox', posture: 'prone', advancedGame: false, fullTurnPlot: false, types: ['medium', 'heavy']},
    ];

    scenarios.forEach((scenario) => {
      const types = scenario.types ?? ['retiarius', 'medium'];
      const state = scenario.playMode === 'hotseat'
        ? hotseatMatch(types, {advancedGame: scenario.advancedGame})
        : sandboxMatch(types, {advancedGame: scenario.advancedGame});
      const gladiator = state.gladiators[0];
      gladiator.posture = scenario.posture;
      gladiator.cf = {current: 12};
      if (scenario.replot) {
        state.plotting = {...state.plotting, replot: true, stage: 'plotting'};
      }
      state.droppedItems = [{id: 'item-1', kind: 'weapon', position: {...gladiator.position}}];
      const visible = visibleActionControls(state, gladiator, {
        fullTurnPlot: scenario.fullTurnPlot,
        replot: Boolean(scenario.replot),
        selectedStandard: scenario.selectedStandard ?? null,
      });
      const standards = [
        ...visible.standards.filter((code) => code !== 'RO'),
        ...(visible.roll ? ['RO-FL'] : []),
      ];
      standards.forEach((standard) => {
        specialOrders(standard).forEach(({control, notation}) => {
          const accepted = validateOrder(state, gladiator, notation).ok;
          const netControl = control === 'nets' || control === 'lay' || control === 'repel';
          if (accepted && (scenario.advancedGame || !netControl)) {
            expect(controlVisible(visible, control), `${scenario.label} hid ${control} for legal ${notation}`).toBe(true);
          }
          if (scenario.posture === 'prone' && netControl) {
            const standingVisible = visibleActionControls(
              state,
              {...gladiator, posture: 'standing'},
              {fullTurnPlot: scenario.fullTurnPlot, replot: false},
            );
            expect(controlVisible(visible, control)).toBe(controlVisible(standingVisible, control));
          }
        });
      });
    });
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
    expect(plainOrderHint('A prone gladiator must rewrite this phase as KN or RO (15.7, 13.1).')).toMatch(/kneel or roll/i);
    expect(plainOrderHint('Rewrite only Phase 3 as KN or RO after falling prone (15.7, 13.1).')).toMatch(/kneel or roll/i);
    expect(plainOrderHint('Rewrite only Phase 3 as KN or RO after falling prone (15.7, 13.1).')).not.toMatch(/KN or RO/);
    expect(plainOrderHint('(K#) requires a dropped item in the hex at the moment of the kick (12.7).')).toMatch(/kick/i);
    expect(plainOrderHint('(K#) requires a dropped item in the hex at the moment of the kick (12.7).')).not.toMatch(/\(K#\)/);
  });
});

describe('review fixes for plain-language controls', () => {
  it('translates complete combat-log orders without mangling names or fragments', () => {
    const state = sandboxMatch(['medium', 'retiarius'], {advancedGame: true});
    const cases = [
      {
        entry: {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 1, notation: '(R)F'},
        plain: 'Turn right before moving, Forward',
      },
      {
        entry: {type: 'phaseOrderPlotted', gladiatorId: 'g1', notation: 'F(R)'},
        plain: 'Forward, Turn right after moving',
      },
      {
        entry: {type: 'movementExecuted', gladiatorId: 'g1', notation: '(Q)RO-FR'},
        plain: 'Quick Move, Roll forward right',
      },
      {
        entry: {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 2, notation: '(R)SFR(K5)'},
        plain: 'Turn right before moving, Sidestep forward right, Kick back-left',
      },
      {
        entry: {type: 'illegalOrderTreatedAsNoMovement', gladiatorId: 'g1', notation: 'B(K2)'},
        plain: 'Backward, Kick front-right',
      },
      {
        entry: {type: 'phaseOrdersRevealed', phase: 1, orders: {g1: '(R)F', g2: '(TN)X'}},
        plain: 'Turn right before moving, Forward',
      },
      {
        entry: {
          type: 'aiTurnPlotted',
          gladiatorId: 'g2',
          style: 'balanced',
          phases: {1: '(Q)F', 2: 'X'},
        },
        plain: 'Quick Move, Forward',
      },
    ];

    cases.forEach(({entry, plain}) => {
      const formatted = formatCombatLogEntry(entry, state);
      const translated = plainCombatLogText(formatted, entry, state);
      expect(translated.text).toContain(plain);
      expect(translated.text).not.toMatch(/\(Recover\)|\(Q\)|\(R\)|\(K[1-6]\)|\bSFR\b|\bRO-FR\b/);
      expect(translated.text).toContain(entry.gladiatorId === 'g2' ? 'Crixus' : 'Spartacus');
    });

    const named = formatCombatLogEntry({
      type: 'phaseOrderPlotted',
      gladiatorId: 'g1',
      notation: 'F',
    }, {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) =>
        index === 0 ? {...gladiator, name: 'Rex'} : gladiator,
      ),
    });
    expect(plainCombatLogText(
      named,
      {type: 'phaseOrderPlotted', gladiatorId: 'g1', notation: 'F'},
      {
        ...state,
        gladiators: state.gladiators.map((gladiator, index) =>
          index === 0 ? {...gladiator, name: 'Rex'} : gladiator,
        ),
      },
    ).text).toMatch(/^Rex plotted Forward/);

    const root = fakeRoot();
    state.log = [
      {type: 'phaseOrdersRevealed', phase: 1, orders: {g1: '(R)F', g2: 'C'}},
    ];
    renderCombatLog(root, state, {filter: 'orders', open: true});
    expect(root.innerHTML).toContain('Turn right before moving, Forward');
    expect(root.innerHTML).toContain('Crixus: Charge');
    expect(root.innerHTML).not.toContain('(R)F');
  });

  it('translates only the order slot and never rewrites player names', () => {
    const state = sandboxMatch(['medium', 'retiarius'], {advancedGame: true});
    const named = (name) => ({
      ...state,
      gladiators: state.gladiators.map((gladiator, index) =>
        index === 0 ? {...gladiator, name} : gladiator,
      ),
    });

    const handoff = formatCombatLogEntry(
      {type: 'handoffAcknowledged', gladiatorId: 'g1', turn: 1},
      named('R'),
    );
    expect(plainCombatLogText(handoff, {type: 'handoffAcknowledged', gladiatorId: 'g1', turn: 1}, named('R')).text)
      .toBe('R is plotting Turn 1.');

    const plotted = formatCombatLogEntry(
      {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 1, notation: '(R)F'},
      named('SFL guy'),
    );
    const plottedText = plainCombatLogText(
      plotted,
      {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 1, notation: '(R)F'},
      named('SFL guy'),
    ).text;
    expect(plottedText).toBe('SFL guy plotted phase 1: Turn right before moving, Forward.');
    expect(plottedText).not.toMatch(/Sidestep forward left guy/);

    const cases = [
      {
        entry: {type: 'phaseOrderPlotted', gladiatorId: 'g1', notation: 'F(R)'},
        text: 'R plotted Forward, Turn right after moving.',
      },
      {
        entry: {type: 'phaseOrdersRevealed', phase: 2, orders: {g1: '(R)F', g2: 'C'}},
        text: 'Phase 2 revealed — R: Turn right before moving, Forward · Crixus: Charge',
      },
      {
        entry: {type: 'movementExecuted', gladiatorId: 'g1', notation: '(Q)RO-FR'},
        text: 'R executed Quick Move, Roll forward right.',
      },
      {
        entry: {type: 'illegalOrderTreatedAsNoMovement', gladiatorId: 'g1', notation: 'B(K2)'},
        text: 'R wrote an illegal order (Backward, Kick front-right); treated as no movement (6.6).',
      },
      {
        entry: {
          type: 'aiTurnPlotted',
          gladiatorId: 'g1',
          style: 'balanced',
          phases: {1: '(Q)F', 2: 'X'},
        },
        text: 'R (balanced AI) plotted Turn orders: Phase 1: Quick Move, Forward, Phase 2: Pause.',
      },
      {
        entry: {type: 'proneReplotLocked', gladiatorId: 'g1', phase: 3, notation: '(RN)KN'},
        formatted: {category: 'orders', text: 'R rewrote phase 3 as (RN)KN (15.7).'},
        text: 'R rewrote phase 3 as Repel net, Kneel or stand (15.7).',
      },
      {
        entry: {type: 'proneReplotStarted', phase: 3, gladiatorIds: ['g1']},
        text: 'Phase 3: a prone gladiator must rewrite the phase as kneel or roll (15.7).',
      },
      {
        entry: {type: 'proneReplotCompleted', phase: 3},
        text: 'Phase 3: prone rewrite locked. Orders can be resolved.',
      },
    ];

    cases.forEach(({entry, formatted, text}) => {
      const line = formatted ?? formatCombatLogEntry(entry, named('R'));
      expect(plainCombatLogText(line, entry, named('R')).text).toBe(text);
    });

    const secret = formatCombatLogEntry(
      {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 1, notation: 'C', hidden: true},
      named('R'),
    );
    expect(plainCombatLogText(
      secret,
      {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 1, notation: null, hidden: true},
      named('R'),
    ).text).toBe('R wrote a secret order.');

    const root = fakeRoot();
    const logState = named('R');
    logState.log = [
      {type: 'handoffAcknowledged', gladiatorId: 'g1', turn: 1},
      {type: 'phaseOrderPlotted', gladiatorId: 'g1', notation: '(R)F'},
    ];
    renderCombatLog(root, logState, {filter: 'orders', open: true});
    expect(root.innerHTML).toContain('R is plotting Turn 1.');
    expect(root.innerHTML).toContain('R plotted Turn right before moving, Forward.');
    expect(root.innerHTML).not.toContain('Recover is plotting');

    const secretRoot = fakeRoot();
    const secretState = named('R');
    secretState.playMode = 'hotseat';
    secretState.plotting = {...secretState.plotting, revealed: false, stage: 'plotting', currentGladiatorId: 'g2'};
    secretState.log = [
      {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 1, notation: 'C', hidden: true},
    ];
    renderCombatLog(secretRoot, secretState, {filter: 'orders', open: true});
    expect(secretRoot.innerHTML).toMatch(/secret/i);
    expect(secretRoot.innerHTML).not.toMatch(/\bCharge\b/);
    expect(secretRoot.innerHTML).not.toMatch(/\bC\b/);
  });

  it('translates each combat-log order from its own source entry', () => {
    const root = fakeRoot();
    const logState = sandboxMatch(['medium', 'heavy']);
    logState.log = [
      ...Array.from({length: 40}, (_, index) => ({
        type: 'phaseAdvanced',
        turn: 1,
        phase: (index % 8) + 1,
      })),
      {type: 'turnPhasePlotted', gladiatorId: 'g1', phase: 1, notation: '(R)F'},
      {type: 'turnPhasePlotted', gladiatorId: 'g2', phase: 1, notation: 'C'},
      {type: 'movementExecuted', gladiatorId: 'g1', notation: '(Q)RO-FR'},
    ];
    renderCombatLog(root, logState, {filter: 'all', open: true});
    expect(root.innerHTML).toContain('Spartacus plotted phase 1: Turn right before moving, Forward.');
    expect(root.innerHTML).toContain('Crixus plotted phase 1: Charge.');
    expect(root.innerHTML).toContain('Spartacus executed Quick Move, Roll forward right.');
    expect(root.innerHTML).not.toContain('Spartacus plotted phase 1: Charge.');
    expect(root.innerHTML).not.toContain('(R)F');
    expect(root.innerHTML).not.toContain('(Q)RO-FR');
  });

  it('rewrites every order-validation message the engine can produce', () => {
    const standing = sandboxMatch(['medium', 'heavy']);
    const prone = sandboxMatch(['medium', 'heavy']);
    prone.gladiators[0].posture = 'prone';
    const messages = [];

    const collect = (result) => {
      messages.push(...(result.errors ?? []));
    };

    collect(validateOrder(standing, standing.gladiators[0], 'RO-FL'));
    collect(validateOrder(prone, prone.gladiators[0], 'F'));
    collect(validateOrder(standing, standing.gladiators[0], '(Q)C'));
    collect(validateOrder(standing, standing.gladiators[0], '(Q)(Q)F'));
    collect(validateOrder(standing, standing.gladiators[0], 'B(K1)'));
    collect(validateOrder(standing, standing.gladiators[0], 'B(K2)'));
    collect(validateOrder(standing, standing.gladiators[0], '(K1)F(K2)'));
    collect(validateOrder(standing, standing.gladiators[0], 'S(Q)'));
    collect(validateOrder(standing, standing.gladiators[0], '(L)S(R)'));
    collect(validateOrder(standing, standing.gladiators[0], 'R'));
    standing.gladiators[0].spareWeapon = {kind: 'sword', held: true, dropped: false};
    standing.gladiators[0].spareShield = {size: 'small', present: true, dropped: false};
    collect(validateOrder(standing, standing.gladiators[0], 'R'));
    standing.gladiators[0].spareWeapon = null;
    standing.gladiators[0].spareShield = null;
    collect(validateOrder(standing, standing.gladiators[0], 'F(K1)'));
    collect(validateOrder(standing, standing.gladiators[0], '(TN)F'));
    collect(validateOrder(standing, standing.gladiators[0], 'FX'));
    collect(validateOrder(standing, standing.gladiators[0], '(Q)'));
    collect(validateOrder(standing, standing.gladiators[0], 'RO'));
    collect(validateOrder(standing, standing.gladiators[0], 'C(L)'));
    collect(validateOrder(standing, standing.gladiators[0], '(RN)(L)F'));
    collect(validateOrder(standing, standing.gladiators[0], '(TN)(SN)F'));
    collect(validateOrder(standing, standing.gladiators[0], '(LN)F'));
    standing.gladiators[0].alive = false;
    collect(validateOrder(standing, standing.gladiators[0], 'F'));
    standing.gladiators[0].alive = true;
    standing.gladiators[0].conscious = false;
    collect(validateOrder(standing, standing.gladiators[0], 'F'));
    standing.gladiators[0].conscious = true;
    standing.gladiators[0].posture = 'kneeling';
    collect(validateOrder(standing, standing.gladiators[0], 'RO-FL'));
    standing.gladiators[0].posture = 'standing';

    const advanced = sandboxMatch(['retiarius', 'medium'], {advancedGame: true});
    collect(validateOrder(advanced, advanced.gladiators[0], '(RN)F'));
    advanced.gladiators[0].net = {held: false, dropped: true};
    collect(validateOrder(advanced, advanced.gladiators[0], '(TN)F'));
    advanced.gladiators[0].net = {held: true, dropped: false};
    advanced.gladiators[0].netLockUntilIndex = 99;
    collect(validateOrder(advanced, advanced.gladiators[0], '(TN)F'));
    advanced.gladiators[0].netLockUntilIndex = 0;
    advanced.gladiators[0].cf = {current: 1};
    collect(validateOrder(advanced, advanced.gladiators[0], '(TN)F'));

    const ensnared = sandboxMatch(['medium', 'retiarius'], {advancedGame: true});
    ensnared.gladiators[0].ensnared = true;
    collect(validateOrder(ensnared, ensnared.gladiators[0], 'F(L)'));
    ensnared.gladiators[0].posture = 'prone';
    collect(validateOrder(ensnared, ensnared.gladiators[0], 'KN'));

    try {
      parseOrder('ZZ');
    } catch (error) {
      messages.push(error.message);
    }
    try {
      plotTurnPhaseOrder(hotseatMatch(), 'g1', 1, 'F');
    } catch (error) {
      messages.push(error.message);
    }

    standing.gladiators[0].mustStumble = true;
    collect(validateOrder(standing, standing.gladiators[0], 'F'));
    standing.gladiators[0].mustStumble = false;
    standing.gladiators[0].phasesMovedThisTurn = 6;
    collect(validateOrder(standing, standing.gladiators[0], 'S(L)'));
    collect(validateOrder(standing, standing.gladiators[0], 'F'));

    const plot = hotseatMatch();
    plot.plots.g1[1] = {notation: '(Q)KN'};
    collect(validateTurnPlot(plot, 'g1'));

    expect(messages.length).toBeGreaterThan(10);
    messages.forEach((message) => {
      const hinted = plainOrderHint(message);
      expect(hinted, message).not.toMatch(/\((?:Q|L|R|TN|SN|RN|K[1-6]|LN[123]|K#|LN#)\)/);
      expect(hinted, message).not.toMatch(/\b(?:SFL|SFR|SBL|SBR|KN|RO-FL|RO-FR|RO-BL|RO-BR)\b/);
      expect(hinted, message).not.toMatch(/\b(?:combine with|allowed with|plotted as|must plot|with|standard action) [BCFXSR]\b/);
      expect(hinted, message).not.toMatch(/\b[BCFXSR],|\bor [BCFXSR]\b/);
    });

    expect(plainOrderHint('Quick Move (Q) cannot combine with C, KN, or X (6.4).')).toMatch(/Charge/);
    expect(plainOrderHint('Quick Move (Q) cannot combine with C, KN, or X (6.4).')).toMatch(/Pause/);
    expect(plainOrderHint('(K1) is not allowed with standard action B.')).toMatch(/Kick front/);
    expect(plainOrderHint('(K1) is not allowed with standard action B.')).toMatch(/Backward/);
    expect(plainOrderHint('No special actions are allowed with S after the movement allowance is exhausted.')).toMatch(/Stumble/);
    expect(plainOrderHint('Rex cannot plot')).toBe('Rex cannot plot');
  });

  it('clears the selected-action explanation when the plotting context changes', () => {
    const plotting = {plotterId: 'g1', locked: false, matchKey: 'match-1', loadId: 0};
    expect(shouldClearSelectedAction(plotting, plotting)).toBe(false);
    expect(shouldClearSelectedAction(plotting, {...plotting, plotterId: 'g2'})).toBe(true);
    expect(shouldClearSelectedAction(plotting, {...plotting, locked: true})).toBe(true);
    expect(shouldClearSelectedAction(plotting, {...plotting, matchKey: 'match-2'})).toBe(true);
    expect(shouldClearSelectedAction(plotting, {...plotting, loadId: 1})).toBe(true);
  });

  it('writes Rules drawer specials and Retiarius rows in plain words', () => {
    const actions = fakeRoot();
    renderRulesDrawer(actions, {open: true, sectionId: 'actions'});
    expect(actions.innerHTML).toContain('Specials allowed');
    expect(actions.innerHTML).toMatch(/No kick/);
    expect(actions.innerHTML).toMatch(/Only Quick Move/);
    expect(actions.innerHTML).not.toMatch(/No \(K#\)|Only \(Q\)|No \(Q\)/);

    const retiarius = fakeRoot();
    renderRulesDrawer(retiarius, {open: true, sectionId: 'retiarius'});
    expect(retiarius.innerHTML).toContain('Toss net');
    expect(retiarius.innerHTML).toContain('Swing net');
    expect(retiarius.innerHTML).toContain('Lay net');
    expect(retiarius.innerHTML).not.toMatch(/Toss \(TN\)|Swing \(SN\)|Lay \(LN\)/);
  });

  it('prefixes the selected explanation, names the kick hex, and shortens helper copy', () => {
    expect(selectedActionExplanation({standard: 'SFL'})).toMatch(/^Sidestep forward left:/);
    expect(actionExplanation({kick: 2})).toMatch(/own hex/i);
    expect(RULES_REFERENCE.sections.find((section) => section.id === 'action-guide').body).not.toMatch(/engine/i);

    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const helper = html.match(/id="plot-helper">([^<]+)</)?.[1] ?? '';
    expect(helper.split(/[.!?]/).filter((part) => part.trim()).length).toBeLessThanOrEqual(2);
    expect(helper).not.toMatch(/\bSFL\b|\(K#\)|KN or RO/);
  });

  it('prints net attacks in the log and plot view as plain words', () => {
    const state = sandboxMatch(['retiarius', 'medium'], {advancedGame: true});
    state.log = [
      {
        type: 'netAttackResolved',
        attackerId: 'g1',
        targetId: 'g2',
        kind: 'TN',
        rolls: [4, 5, 6],
        dice: 15,
        drmTotal: 1,
        modifiedRoll: 16,
        result: 'H',
      },
      {
        type: 'netAttackMissed',
        gladiatorId: 'g1',
        kind: 'SN',
      },
      {
        type: 'netAttackResolved',
        attackerId: 'g1',
        targetId: 'g2',
        kind: 'LN',
        rolls: [3, 3, 3],
        dice: 9,
        drmTotal: 0,
        modifiedRoll: 9,
        result: 'C',
      },
    ];
    const resolved = formatCombatLogEntry(state.log[0], state);
    expect(resolved.text).toContain('Toss net');
    expect(resolved.text).not.toMatch(/\bTN\b/);
    const missed = formatCombatLogEntry(state.log[1], state);
    expect(missed.text).toMatch(/Swing net/);
    expect(missed.text).not.toMatch(/\bSN\b/);

    const combatRoot = fakeRoot();
    renderCombatLog(combatRoot, state, {open: true});
    expect(combatRoot.innerHTML).toContain('Toss net');
    expect(combatRoot.innerHTML).toContain('Swing net');
    expect(combatRoot.innerHTML).toContain('Lay net');
    expect(combatRoot.innerHTML).not.toMatch(/\bTN\b|\bSN\b|\bLN\b/);

    const plotRoot = fakeRoot();
    renderActionLog(plotRoot, state);
    expect(plotRoot.innerHTML).toContain('Toss net');
    expect(plotRoot.innerHTML).toContain('Swing net');
    expect(plotRoot.innerHTML).toContain('Lay net');
    expect(plotRoot.innerHTML).not.toMatch(/\bTN\b|\bSN\b|\bLN\b/);
  });

  it('keeps net-toss target buttons in plain language', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const app = readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
    expect(html).toContain('id="net-toss-targets"');
    expect(app).toContain('Toss at ${escapeHtml(target.name)}');
    expect(app).not.toMatch(/Toss at \$\{escapeHtml\(target\.name\)\} \(/);
  });
});
