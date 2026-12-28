import {describe, expect, it} from 'vitest';
import {
  applyAssignedSetupShield,
  canStartMatch,
  createMatch,
  createSetupDraft,
  lookupArmor,
  lookupCharacteristics,
  matchOptionsFromDraft,
  previewSetupGladiator,
  rollSetupGladiator,
  setSetupPlayerCount,
  setSetupPlayMode,
  setSetupSeed,
  updateSetupGladiator,
  verifySetupShield,
} from '../src/engine/index.js';

describe('setup draft', () => {
  it('defaults to a two-gladiator Basic Game with Roman names and auto-rolls', () => {
    const draft = createSetupDraft({seed: 1981});

    expect(draft.playerCount).toBe(2);
    expect(draft.gladiators.map((entry) => entry.name)).toEqual(['Spartacus', 'Crixus']);
    expect(draft.gladiators.every((entry) => entry.armorRoll != null)).toBe(true);
    expect(canStartMatch(draft)).toBe(true);
  });

  it('replays the same rolls from the same seed', () => {
    expect(createSetupDraft({seed: 42, playerCount: 3})).toEqual(
      createSetupDraft({seed: 42, playerCount: 3}),
    );
  });

  it('re-rolls armor without changing characteristics', () => {
    const draft = createSetupDraft({seed: 7, autoRoll: true});
    const before = draft.gladiators[0].characteristicRolls;
    const next = rollSetupGladiator(draft, 0, {armor: true, characteristics: false});

    expect(next.gladiators[0].characteristicRolls).toEqual(before);
    expect(next.gladiators[0].armorRoll).toBeGreaterThanOrEqual(1);
    expect(next.rngState).not.toBe(draft.rngState);
  });

  it('re-rolls characteristics without changing armor', () => {
    const draft = createSetupDraft({seed: 11});
    const armorRoll = draft.gladiators[1].armorRoll;
    const next = rollSetupGladiator(draft, 1, {armor: false, characteristics: true});

    expect(next.gladiators[1].armorRoll).toBe(armorRoll);
    expect(next.gladiators[1].characteristicRolls).toHaveLength(2);
  });

  it('updates armor lookup and movement when class changes', () => {
    let draft = createSetupDraft({seed: 5, autoRoll: false});
    draft = updateSetupGladiator(draft, 0, {type: 'light'});
    draft = rollSetupGladiator(draft, 0);
    const armorRoll = draft.gladiators[0].armorRoll;

    draft = updateSetupGladiator(draft, 0, {type: 'heavy'});
    const preview = previewSetupGladiator(draft, 0);

    expect(preview.type).toBe('heavy');
    expect(preview.moveAllowance).toBe(4);
    expect(preview.armor.areas[1]).toEqual(lookupArmor('heavy', armorRoll).areas[1]);
    expect(preview.assignedShield).toBe('large');
    expect(preview.shieldVerified).toBe(true);
  });

  it('assigns light roll 3 a large shield from the 1981 table', () => {
    expect(lookupArmor('light', 3).shield).toBe('large');
    expect(lookupArmor('light', 1).shield).toBe('small');
  });

  it('lets the player toggle shield size and verify it against the table', () => {
    let draft = createSetupDraft({seed: 1981});
    const assigned = previewSetupGladiator(draft, 0).assignedShield;
    const other = assigned === 'large' ? 'small' : 'large';

    draft = updateSetupGladiator(draft, 0, {shieldSize: other});
    expect(draft.gladiators[0].shieldVerified).toBe(false);
    expect(canStartMatch(draft)).toBe(false);

    draft = verifySetupShield(draft, 0);
    expect(draft.gladiators[0].shieldSize).toBe(assigned);
    expect(draft.gladiators[0].shieldVerified).toBe(true);

    draft = updateSetupGladiator(draft, 0, {shieldSize: other});
    draft = applyAssignedSetupShield(draft, 0);
    expect(draft.gladiators[0].shieldSize).toBe(assigned);
    expect(canStartMatch(draft)).toBe(true);
  });

  it('starts a match whose log-sheet values match the setup preview', () => {
    const draft = createSetupDraft({
      seed: 1981,
      playerCount: 2,
    });
    const preview = previewSetupGladiator(draft, 0);
    const state = createMatch(matchOptionsFromDraft(draft));
    const gladiator = state.gladiators[0];

    expect(gladiator.name).toBe('Spartacus');
    expect(gladiator.armorRoll).toBe(preview.armorRoll);
    expect(gladiator.characteristicRolls).toEqual(preview.characteristicRolls);
    expect(gladiator.characteristics).toEqual(
      lookupCharacteristics(preview.characteristicRolls[0], preview.characteristicRolls[1]),
    );
    expect(gladiator.cf.max).toBe(preview.cf);
    expect(gladiator.nf).toBe(preview.nf);
    expect(gladiator.shield.size).toBe(preview.assignedShield);
    expect(state.gladiators).toHaveLength(2);
    expect(state.gladiators[0].position).toEqual({q: 0, r: -2, s: 2});
  });

  it('adds rolled gladiators when player count increases', () => {
    const draft = setSetupPlayerCount(createSetupDraft({seed: 3, playerCount: 2}), 4);

    expect(draft.playerCount).toBe(4);
    expect(draft.gladiators).toHaveLength(4);
    expect(draft.gladiators[2].name).toBe('Flamma');
    expect(draft.gladiators[3].name).toBe('Commodus');
    expect(canStartMatch(draft)).toBe(true);
  });

  it('keeps 3–4 player counts for online invite setup and marks every seat human', () => {
    const draft = setSetupPlayMode(createSetupDraft({playerCount: 4, seed: 1981}), 'online');
    expect(draft.playMode).toBe('online');
    expect(draft.playerCount).toBe(4);
    expect(draft.gladiators).toHaveLength(4);
    expect(draft.gladiators.every((entry) => entry.controller === 'human')).toBe(true);
    expect(matchOptionsFromDraft(draft).playMode).toBe('online');
  });

  it('rejects a setup that assigns more gladiators of one class than printed counters', () => {
    let draft = setSetupPlayerCount(createSetupDraft({seed: 3, playerCount: 2}), 4);
    for (let index = 0; index < 4; index += 1) {
      draft = updateSetupGladiator(draft, index, {type: 'medium'});
      draft = verifySetupShield(draft, index);
    }

    expect(canStartMatch(draft)).toBe(false);
    expect(() => matchOptionsFromDraft(draft)).toThrow(/incomplete/i);
    expect(() => createMatch({
      seed: 3,
      gladiators: draft.gladiators.map((entry, index) => ({
        id: `g${index + 1}`,
        type: 'medium',
        overrides: {
          armorRoll: entry.armorRoll,
          characteristicRolls: entry.characteristicRolls,
        },
      })),
    })).toThrow(/No remaining counter IDs for type medium/);
  });

  it('re-rolls from a newly applied seed', () => {
    const first = createSetupDraft({seed: 1});
    const second = setSetupSeed(first, 2);

    expect(second.seed).toBe(2);
    expect(second.gladiators[0].armorRoll).not.toBeUndefined();
    expect(canStartMatch(second)).toBe(true);
  });
});
