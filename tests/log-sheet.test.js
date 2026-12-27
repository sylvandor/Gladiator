import {describe, expect, it} from 'vitest';
import {
  advancePhase,
  createMatch,
  formatArmorPiece,
  formatHex,
  logSheetModel,
  matchLogSheets,
  plotPhaseOrder,
  reduce,
} from '../src/engine/index.js';
import {
  gladiatorSelectOptions,
  onlineSelectedIndexAfterRender,
  selectionAfterBodyAreaFocus,
  reactionTimerAction,
  setupChangeRequiresRender,
  setupPreviewModel,
  startMatchHint,
  victoryBannerHtml,
} from '../src/ui/format.js';
import {createSetupDraft, updateSetupGladiator} from '../src/engine/index.js';

describe('log sheet selectors', () => {
  it('mirrors engine state for the 1981 log sheet fields', () => {
    const state = createMatch({
      seed: 9,
      gladiators: [
        {
          type: 'medium',
          name: 'Flamma',
          overrides: {armorRoll: 2, characteristicRolls: [1, 1]},
        },
        {
          type: 'light',
          name: 'Commodus',
          overrides: {armorRoll: 3, characteristicRolls: [4, 3]},
        },
      ],
    });

    const sheet = logSheetModel(state.gladiators[0], 0);
    expect(sheet.name).toBe('Flamma');
    expect(sheet.typeLabel).toBe('Medium');
    expect(sheet.counterId).toBe(4);
    expect(sheet.moveAllowance).toBe(5);
    expect(sheet.cfCurrent).toBe(sheet.cfMax);
    expect(sheet.tr).toBe(8);
    expect(sheet.st).toBe(-2);
    expect(sheet.ag).toBe(4);
    expect(sheet.areas.map((area) => area.name)).toEqual(['Head', 'Chest', 'Groin', 'Arms', 'Legs']);
    expect(sheet.areas[0].armor.code).toBe('A8');
    expect(sheet.areas[1].armor.code).toBe('B7');
    expect(sheet.shieldLabel).toContain('Large');
    expect(sheet.shieldTrack.map((box) => box.label).slice(0, 4)).toEqual(['H', 'P*', 'P', '9']);
    expect(sheet.shieldTrack.at(-1).label).toBe('17');
    expect(sheet.shieldTrack.every((box) => box.checked === false)).toBe(true);
    expect(sheet.weaponLabel).toBe('Sword held');
    expect(sheet.postureLabel).toBe('Standing');
    expect(sheet.stunLabel).toBe('None');
    expect(sheet.hex).toBe(formatHex(state.gladiators[0].position));
  });

  it('shows no head armor on the log sheet after a helmet is lost', () => {
    const state = createMatch({
      seed: 9,
      gladiators: [
        {type: 'medium', name: 'Flamma', overrides: {armorRoll: 4, characteristicRolls: [1, 1]}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristicRolls: [1, 1]}},
      ],
    });
    const before = logSheetModel(state.gladiators[0], 0);
    expect(before.areas[0].armor.rating).toBe('A complete');
    const lost = {
      ...state.gladiators[0],
      helmet: false,
      helmetLost: true,
    };
    const sheet = logSheetModel(lost, 0);
    expect(sheet.helmetLost).toBe(true);
    expect(sheet.areas[0].armor).toEqual({
      code: '—',
      rating: 'None',
      detail: 'No armor',
    });
    expect(sheet.areas[1].armor.code).toBe(before.areas[1].armor.code);
  });

  it('hides unexecuted phase orders on the log sheet until the phase resolves', () => {
    let state = createMatch({
      seed: 1,
      gladiators: [{type: 'medium', name: 'Spartacus'}, {type: 'heavy', name: 'Crixus'}],
    });
    state = plotPhaseOrder(state, 'g1', '(L)F');
    const pending = matchLogSheets(state)[0].turnPlot.find((entry) => entry.phase === 1);
    expect(pending.notation).toBe('');
    expect(pending.current).toBe(true);

    state = plotPhaseOrder(state, 'g2', 'X');
    state = advancePhase(state);
    const executed = matchLogSheets(state)[0].turnPlot.find((entry) => entry.phase === 1);
    expect(executed.notation).toBe('(L)F');
  });

  it('updates hex and facing after movement', () => {
    const state = createMatch({
      seed: 1,
      gladiators: [{type: 'light'}, {type: 'light'}],
    });
    const moved = reduce(state, {
      type: 'MOVE_GLADIATOR',
      payload: {gladiatorId: 'g1', action: 'backward'},
    });

    const before = matchLogSheets(state)[0];
    const after = matchLogSheets(moved)[0];
    expect(after.hex).not.toBe(before.hex);
    expect(after.facingLabel).toBe(before.facingLabel);
  });

  it('describes complete and partial armor pieces', () => {
    expect(formatArmorPiece(null).code).toBe('—');
    expect(formatArmorPiece({display: 'C', class: 'C', complete: true}).rating).toBe('C complete');
    expect(formatArmorPiece({
      display: 'A8',
      class: 'A',
      complete: false,
      penetration: 8,
    }).rating).toBe('A partial ≤8');
  });
});

describe('setup preview formatting', () => {
  it('builds a live preview from the setup draft', () => {
    const draft = createSetupDraft({seed: 1981});
    const preview = setupPreviewModel(draft, 0);

    expect(preview.areas).toHaveLength(5);
    expect(preview.cf).toBe(preview.characteristics.tr + preview.characteristics.st + preview.characteristics.ag);
    expect(preview.nf).toBe(preview.characteristics.tr + preview.characteristics.ag);
    expect(preview.rollsLine).toContain('Armor d6');
    expect(startMatchHint(draft)).toBe('Ready to enter the arena.');
  });

  it('asks the player to verify a mismatched shield', () => {
    let draft = createSetupDraft({seed: 1981});
    const assigned = draft.gladiators[0].shieldSize;
    draft = updateSetupGladiator(draft, 0, {
      shieldSize: assigned === 'large' ? 'small' : 'large',
    });

    expect(startMatchHint(draft)).toContain('Verify each shield');
  });

  it('explains the three-counter class limit before Start Match', () => {
    let draft = createSetupDraft({seed: 1981, playerCount: 4});
    for (let index = 0; index < 4; index += 1) {
      draft = updateSetupGladiator(draft, index, {type: 'light'});
    }

    expect(startMatchHint(draft)).toMatch(/three light/i);
  });

  it('keeps markup in a gladiator name as literal dropdown text', () => {
    const options = gladiatorSelectOptions([
      {name: '<option>Ghost'},
      {name: 'Crixus'},
    ]);

    expect(options).toEqual([
      {value: '0', label: '1 · <option>Ghost'},
      {value: '1', label: '2 · Crixus'},
    ]);
  });

  it('does not rebuild setup controls when a name field loses focus', () => {
    expect(setupChangeRequiresRender('name')).toBe(false);
    expect(setupChangeRequiresRender('type')).toBe(true);
  });

  it('keeps the same plotter reaction deadline across plotting renders', () => {
    expect(reactionTimerAction({
      timerActive: true,
      plotterId: 'g1',
      currentGladiatorId: 'g1',
      stage: 'plotting',
      playMode: 'hotseat',
      seconds: 10,
    })).toBe('keep');
    expect(reactionTimerAction({
      timerActive: true,
      plotterId: 'g1',
      currentGladiatorId: 'g2',
      stage: 'plotting',
      playMode: 'hotseat',
      seconds: 10,
    })).toBe('start');
    expect(reactionTimerAction({
      timerActive: true,
      plotterId: 'g1',
      currentGladiatorId: 'g1',
      stage: 'plotting',
      playMode: 'solo',
      seconds: 10,
    })).toBe('keep');
  });

  it('keeps an online player on the log sheet they selected', () => {
    expect(onlineSelectedIndexAfterRender({
      selectedIndex: 2,
      onlineIndex: 0,
      inspectingOtherSheet: true,
    })).toBe(2);
    expect(onlineSelectedIndexAfterRender({
      selectedIndex: 2,
      onlineIndex: 0,
      inspectingOtherSheet: false,
    })).toBe(0);
  });

  it('clears the movement draft only when body-area focus switches fighters', () => {
    expect(selectionAfterBodyAreaFocus(0, 1, {canSwitchFighter: true})).toEqual({
      selectedIndex: 1,
      switched: true,
    });
    expect(selectionAfterBodyAreaFocus(0, 0, {canSwitchFighter: true})).toEqual({
      selectedIndex: 0,
      switched: false,
    });
    expect(selectionAfterBodyAreaFocus(0, 1, {canSwitchFighter: false})).toEqual({
      selectedIndex: 0,
      switched: false,
    });
  });

  it('escapes gladiator names in the victory banner', () => {
    const html = victoryBannerHtml({
      victory: {
        winnerName: '<svg onload=alert(1)>',
        summary: [{name: '<b>Crixus</b>', alive: true, conscious: true, cf: 4, stun: 0}],
      },
    });
    expect(html).toContain('&lt;svg onload=alert(1)&gt; wins the match.');
    expect(html).toContain('&lt;b&gt;Crixus&lt;/b&gt;');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('<b>Crixus</b>');
  });
});
