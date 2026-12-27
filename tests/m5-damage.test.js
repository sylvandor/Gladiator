import {describe, expect, it} from 'vitest';
import {
  applyCrtDamage,
  applyWounds,
  availableCombatFactors,
  beginCombatPhase,
  cfCategoriesEntered,
  createMatch,
  resolveNextCombatAttack,
  currentShieldThreshold,
  deserializeGameState,
  evaluateMatchEnd,
  holdsShield,
  acknowledgeHandoff,
  lockCombatAllocation,
  lockGladiatorPlot,
  lookupCriticalHit,
  recoverStun,
  resolveNextPhase,
  resolveArmorProtection,
  resolveCombatPhase,
  resolveCriticalHit,
  resolveCrtAttack,
  resolveShieldDamage,
  resolveShieldDropCheck,
  resolveWoundCheck,
  serializeGameState,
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

const fighter = (overrides = {}) => ({
  id: 'g2',
  name: 'Crixus',
  facing: 0,
  position: {q: 0, r: -1, s: 1},
  helmet: true,
  helmetLost: false,
  armor: {
    1: {code: 'A', class: 'A', complete: true, penetration: null, drm: -8},
    2: {code: 'B6', class: 'B', complete: false, penetration: 6, drm: -6},
    3: null,
    4: null,
    5: null,
  },
  characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12},
  cf: {current: 11, max: 11},
  nf: 9,
  wounds: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
  woundCapacity: 12,
  stun: 0,
  posture: 'standing',
  conscious: true,
  alive: true,
  weapon: {kind: 'sword', held: true, dropped: false},
  shield: {size: 'large', present: true, dropped: false, checked: 0, ruined: false, integrity: 17},
  injuries: [],
  severedArteries: [],
  stumbleCriticals: 0,
  limp: 0,
  ...overrides,
});

const arena = (defender = fighter()) => ({
  seed: 1981,
  turn: 1,
  phase: 1,
  status: 'ready',
  gladiators: [
    {
      id: 'g1',
      name: 'Spartacus',
      characteristics: {tr: 8, st: 3, ag: 1, con: 4, w: 12},
      cf: {current: 12, max: 12},
      stun: 0,
      alive: true,
      conscious: true,
      wounds: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
      woundCapacity: 12,
      weapon: {kind: 'sword', held: true, dropped: false},
      shield: {size: 'small', present: true, dropped: false, checked: 0, ruined: false},
      position: {q: 0, r: 0, s: 0},
      facing: 0,
    },
    defender,
  ],
  droppedItems: [],
  log: [],
});

describe('Display 8 wound tracks and armor', () => {
  it('charges CF from the printed Display 8 modifier cells', () => {
    expect(cfCategoriesEntered(1, 0, 2, 12)).toBe(2);
    expect(cfCategoriesEntered(1, 0, 2, 15)).toBe(1);
    expect(cfCategoriesEntered(2, 0, 2, 12)).toBe(1);
    expect(cfCategoriesEntered(2, 0, 3, 12)).toBe(2);
    expect(cfCategoriesEntered(2, 0, 4, 12)).toBe(2);
    expect(cfCategoriesEntered(3, 0, 2, 12)).toBe(1);
    expect(cfCategoriesEntered(3, 0, 3, 12)).toBe(2);
    expect(cfCategoriesEntered(4, 0, 1, 18)).toBe(1);
    expect(cfCategoriesEntered(4, 0, 2, 18)).toBe(2);
    expect(cfCategoriesEntered(5, 0, 2, 12)).toBe(1);
    expect(cfCategoriesEntered(5, 0, 3, 12)).toBe(2);
    expect(cfCategoriesEntered(1, 0, 12, 12)).toBe(5);
    expect(cfCategoriesEntered(2, 2, 3, 12)).toBe(1);
    expect(cfCategoriesEntered(2, 3, 4, 12)).toBe(0);
    expect(cfCategoriesEntered(1, 2, 3, 12)).toBe(0);
  });

  it('reduces CF from the wound track and keeps a 0 CF gladiator conscious', () => {
    const state = arena(fighter({cf: {current: 2, max: 11}}));
    const defender = state.gladiators[1];
    applyWounds(state, defender, 1, 2);
    expect(defender.wounds[1]).toBe(2);
    expect(defender.cf.current).toBe(0);
    expect(defender.conscious).toBe(true);
    expect(defender.alive).toBe(true);
  });

  it('kills when every wound box in one area is checked', () => {
    const state = arena();
    const defender = state.gladiators[1];
    applyWounds(state, defender, 2, 12);
    expect(defender.alive).toBe(false);
  });

  it('applies complete armor automatically and partial armor only on a penetration success', () => {
    const defender = fighter();
    const complete = resolveArmorProtection(defender, 1, sequenceRng([6, 6]));
    expect(complete).toMatchObject({protected: true, drm: -8, rule: '9.21'});

    const held = resolveArmorProtection(defender, 2, sequenceRng([2, 3]));
    expect(held).toMatchObject({protected: true, drm: -6, penetrationRoll: 5, rule: '9.22'});

    const pierced = resolveArmorProtection(defender, 2, sequenceRng([4, 4]));
    expect(pierced).toMatchObject({protected: false, drm: 0, penetrationRoll: 8});
  });

  it('ignores head armor after the helmet is lost', () => {
    const defender = fighter({helmet: false, helmetLost: true});
    const armor = resolveArmorProtection(defender, 1, sequenceRng([1, 1]));
    expect(armor.protected).toBe(false);
    expect(armor.drm).toBe(0);
  });

  it('rolls three dice plus the H bonus and records wounds from the severity table', () => {
    const state = arena(fighter({
      armor: {1: null, 2: null, 3: null, 4: null, 5: null},
      helmet: false,
    }));
    const detail = resolveWoundCheck(state, {
      attacker: state.gladiators[0],
      defender: state.gladiators[1],
      area: 3,
      hitBonus: 1,
      rng: sequenceRng([2, 2, 2, 1, 1]),
    });
    expect(detail.total).toBe(7);
    expect(detail.wounds).toBe(0);
    expect(state.gladiators[1].wounds[3]).toBe(0);
  });
});

describe('critical hits', () => {
  it('looks up 2d6 plus wounds minus one on the verified table', () => {
    expect(lookupCriticalHit(1, 8)).toBe('V');
    expect(lookupCriticalHit(2, 8)).toBe('1');
    expect(lookupCriticalHit(4, 13)).toBe('SAM');
    expect(lookupCriticalHit(5, 14)).toBe('2xM');
  });

  it('treats a helmet hit with no helmet as 3xM and never restores the helmet', () => {
    const state = arena(fighter({helmet: false, helmetLost: true, armor: {1: null, 2: null, 3: null, 4: null, 5: null}}));
    const result = resolveCriticalHit(state, {
      attacker: state.gladiators[0],
      defender: state.gladiators[1],
      area: 1,
      wounds: 1,
      rng: sequenceRng([5, 5]),
    });
    expect(result.total).toBe(10);
    expect(result.code).toBe('H');
    expect(result.effect.treatedAs).toBe('3xM');
    expect(state.gladiators[1].mortal).toBe(true);
    expect(result.effect.mortal).toBe(true);
  });

  it('removes the helmet and blocks later head armor', () => {
    const state = arena();
    const result = resolveCriticalHit(state, {
      attacker: state.gladiators[0],
      defender: state.gladiators[1],
      area: 1,
      wounds: 1,
      rng: sequenceRng([5, 5]),
    });
    expect(result.code).toBe('H');
    expect(state.gladiators[1].helmetLost).toBe(true);
    expect(resolveArmorProtection(state.gladiators[1], 1, sequenceRng([1])).drm).toBe(0);
  });

  it('applies V, S, ST, AG, WD, SD, LMP, STU, SAM, K, 2x, and 3xM', () => {
    const cases = [
      {area: 1, faces: [4, 4], code: 'V'},
      {area: 1, faces: [4, 5], code: 'S'},
      {area: 2, faces: [5, 5], code: 'ST'},
      {area: 3, faces: [5, 5], code: 'AG'},
      {area: 4, faces: [5, 6], code: 'WD'},
      {area: 4, faces: [6, 6], code: 'SD'},
      {area: 5, faces: [5, 6], code: 'LMP'},
      {area: 5, faces: [6, 6], code: 'STU'},
      {area: 4, faces: [6, 6], wounds: 2, code: 'SAM'},
      {area: 1, faces: [6, 6], wounds: 3, code: 'K'},
      {area: 2, faces: [5, 6], code: '2x'},
      {area: 1, faces: [6, 6], wounds: 2, code: '3xM'},
    ];

    cases.forEach((entry) => {
      const state = arena(fighter({cf: {current: 20, max: 20}}));
      const defender = state.gladiators[1];
      const wounds = entry.wounds ?? 1;
      const result = resolveCriticalHit(state, {
        attacker: state.gladiators[0],
        defender,
        area: entry.area,
        wounds,
        rng: sequenceRng([...entry.faces, 6, 6, 1, 1]),
      });
      expect(result.code).toBe(entry.code);
      if (entry.code === 'V') {
        expect(defender.cf.current).toBe(19);
      }
      if (entry.code === 'S') {
        expect(defender.stun).toBeGreaterThanOrEqual(1);
      }
      if (entry.code === 'ST') {
        expect(defender.characteristics.st).toBe(1);
        expect(defender.cf.current).toBe(20);
      }
      if (entry.code === 'AG') {
        expect(defender.characteristics.ag).toBe(0);
        expect(defender.nf).toBe(8);
        expect(defender.cf.current).toBe(20);
      }
      if (entry.code === 'WD') {
        expect(defender.weapon.held).toBe(false);
      }
      if (entry.code === 'SD') {
        expect(defender.shield.present).toBe(false);
      }
      if (entry.code === 'LMP') {
        expect(defender.limp).toBe(1);
        expect(defender.limpFromTurn).toBe(2);
      }
      if (entry.code === 'STU') {
        expect(defender.stumbleCriticals).toBe(1);
      }
      if (entry.code === 'SAM') {
        expect(defender.severedArteries).toHaveLength(1);
        expect(defender.mortal).toBe(true);
      }
      if (entry.code === 'K') {
        expect(defender.alive).toBe(false);
      }
      if (entry.code === '2x') {
        expect(result.effect.multiply).toBe(2);
      }
      if (entry.code === '3xM') {
        expect(result.effect.multiply).toBe(3);
        expect(defender.mortal).toBe(true);
      }
    });
  });
});

describe('shield damage, stun, and victory', () => {
  it('starts both shields on threshold 17 and checks boxes when the roll meets N', () => {
    const state = arena();
    const defender = state.gladiators[1];
    expect(currentShieldThreshold(defender)).toBe(17);
    const held = resolveShieldDamage(state, {
      attacker: state.gladiators[0],
      defender,
      attackCf: 1,
      defenseCf: 0,
      rng: sequenceRng([1, 1, 1]),
    });
    expect(held.damaged).toBe(false);
    expect(defender.shield.checked).toBe(0);

    const hit = resolveShieldDamage(state, {
      attacker: {...state.gladiators[0], characteristics: {st: 6}},
      defender,
      attackCf: 8,
      defenseCf: 0,
      rng: sequenceRng([6, 6, 6]),
    });
    expect(hit.total).toBe(32);
    expect(hit.damaged).toBe(true);
    expect(defender.shield.checked).toBeGreaterThan(0);
  });

  it('ruins the shield after the last numbered box and drops it', () => {
    const state = arena(fighter({
      shield: {size: 'small', present: true, dropped: false, checked: 16, ruined: false},
    }));
    const defender = state.gladiators[1];
    expect(currentShieldThreshold(defender)).toBe(1);
    resolveShieldDamage(state, {
      attacker: {...state.gladiators[0], characteristics: {st: 4}},
      defender,
      attackCf: 4,
      defenseCf: 0,
      area: 2,
      rng: sequenceRng([6, 6, 6, 1, 1, 1, 1, 2, 2, 2]),
    });
    expect(defender.shield.ruined).toBe(true);
    expect(defender.shield.present).toBe(false);
  });

  it('drops a shield from 12.1 using attacker Strength and net attacker advantage only', () => {
    const heldState = arena();
    const held = resolveShieldDropCheck(heldState, {
      attacker: heldState.gladiators[0],
      defender: heldState.gladiators[1],
      attackCf: 2,
      defenseCf: 2,
      rng: sequenceRng([1, 1, 2]),
    });
    expect(held.total).toBe(1);
    expect(held.dropped).toBe(false);
    expect(heldState.gladiators[1].shield.present).toBe(true);

    const dropState = arena();
    const dropped = resolveShieldDropCheck(dropState, {
      attacker: dropState.gladiators[0],
      defender: dropState.gladiators[1],
      attackCf: 4,
      defenseCf: 1,
      rng: sequenceRng([2, 2, 2]),
    });
    expect(dropped.naa).toBe(3);
    expect(dropped.total).toBe(0);
    expect(dropped.dropped).toBe(true);
    expect(dropState.gladiators[1].shield.present).toBe(false);
  });

  it('adds a negative 12.3 net attacker advantage to the drop roll', () => {
    const state = arena();
    const result = resolveShieldDropCheck(state, {
      attacker: state.gladiators[0],
      defender: state.gladiators[1],
      attackCf: 2,
      defenseCf: 3,
      rng: sequenceRng([2, 2, 2]),
    });
    expect(result.naa).toBe(-1);
    expect(result.total).toBe(4);
    expect(result.dropped).toBe(false);
  });

  it('keeps an S* drop check on the struck shield when a spare is promoted (10.3 / 12.1)', () => {
    const state = arena(fighter({
      shield: {size: 'large', present: true, dropped: false, checked: 17, ruined: false},
      spareShield: {size: 'small', present: true, dropped: false, checked: 0, ruined: false},
    }));
    const defender = state.gladiators[1];
    expect(currentShieldThreshold(defender)).toBe(9);
    const damage = applyCrtDamage(state, {
      attackerId: 'g1',
      defenderId: 'g2',
      area: 2,
      attackCf: 1,
      defenseCf: 1,
      result: 'S*',
    }, sequenceRng([2, 1, 1, 1, 1, 1, 1, 1]));
    expect(damage.damaged).toBe(true);
    expect(defender.shield.ruined).not.toBe(true);
    expect(defender.shield.size).toBe('small');
    expect(defender.shield.checked).toBe(0);
    expect(defender.shield.present).toBe(true);
    expect(holdsShield(defender)).toBe(true);
    expect(damage.shieldDrop?.dropped).not.toBe(true);
  });

  it('resolves Shield Display status boxes in printed check order when a hit ruins the shield', () => {
    const state = arena(fighter({
      shield: {size: 'large', present: true, dropped: false, checked: 17, ruined: false},
    }));
    const result = resolveShieldDamage(state, {
      attacker: {...state.gladiators[0], characteristics: {st: 2}},
      defender: state.gladiators[1],
      attackCf: 2,
      defenseCf: 0,
      area: 2,
      rng: sequenceRng([2, 2, 2, 6, 6, 6, 1, 1]),
    });
    expect(result.total).toBe(10);
    expect(result.boxesChecked).toBe(2);
    expect(result.statusResults).toEqual(['P']);
    expect(state.gladiators[1].shield.ruined).toBe(true);
  });

  it('adds the 9.34 CRT bonus from negative CF and ignores stun for that bonus', () => {
    const wounded = resolveCrtAttack({attackCf: 3, defenseCf: 0, rolls: [3, 3, 3], defenderCf: -2});
    expect(wounded.negativeCfBonus).toBe(2);
    expect(wounded.modifiedRoll).toBe(11);

    const stunnedOnly = resolveCrtAttack({attackCf: 3, defenseCf: 0, rolls: [3, 3, 3], defenderCf: 1});
    expect(stunnedOnly.negativeCfBonus).toBe(0);
    expect(stunnedOnly.modifiedRoll).toBe(9);
  });

  it('applies 9.34 from the defender CF display during combat, not from stun', () => {
    const fight = (cf, stun) => {
      let state = createMatch({
        seed: 7,
        playMode: 'sandbox',
        gladiators: [
          {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
          {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        ],
      });
      state = {
        ...state,
        gladiators: state.gladiators.map((gladiator, index) => ({
          ...gladiator,
          position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
          facing: index === 0 ? 0 : 3,
          cf: index === 1 ? {current: cf, max: gladiator.cf.max} : gladiator.cf,
          stun: index === 1 ? stun : 0,
        })),
      };
      state = beginCombatPhase(state).state;
      state = lockCombatAllocation(state, 'g1', {attacks: [{area: 2, cf: 2, order: 1}], defense: {}});
      state = lockCombatAllocation(state, 'g2', {attacks: [], defense: {2: 0}});
      state = resolveCombatPhase(state);
      return state.combat.results[0];
    };

    const negative = fight(-1, 0);
    const stunned = fight(1, 2);
    expect(negative.modifiedRoll - negative.dice - negative.diceModifier).toBe(1);
    expect(stunned.modifiedRoll - stunned.dice - stunned.diceModifier).toBe(0);
  });

  it('leaves a wound-only 0 CF gladiator conscious and drops consciousness when stun does it', () => {
    const state = arena(fighter({cf: {current: 0, max: 11}, stun: 0}));
    evaluateMatchEnd(state);
    expect(state.gladiators[1].conscious).toBe(true);
    expect(state.status).toBe('ready');

    state.gladiators[1].stun = 1;
    state.gladiators[1].conscious = true;
    const stunned = arena(fighter({cf: {current: 1, max: 11}, stun: 0}));
    resolveCriticalHit(stunned, {
      attacker: stunned.gladiators[0],
      defender: stunned.gladiators[1],
      area: 1,
      wounds: 1,
      rng: sequenceRng([4, 5, 6, 6]),
    });
    expect(stunned.gladiators[1].stun).toBeGreaterThanOrEqual(1);
    expect(stunned.gladiators[1].conscious).toBe(false);
    expect(stunned.gladiators[1].posture).toBe('prone');
  });

  it('recovers stun with CON minus one less than the die, without restoring future stun', () => {
    const state = arena(fighter({stun: 4, stunAtMovementStart: 3, cf: {current: 11, max: 11}}));
    recoverStun(state, sequenceRng([2]));
    expect(state.gladiators[1].stun).toBe(1);
  });

  it('cancels remaining attacks after a gladiator loses consciousness (9.36, 15.3)', () => {
    let state = createMatch({
      seed: 64,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 0,
        cf: {current: index === 0 ? 3 : 12, max: gladiator.cf.max},
        stun: 0,
      })),
    };
    const begun = beginCombatPhase(state);
    state = begun.state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [
        {area: 1, cf: 2, order: 1},
        {area: 2, cf: 2, order: 2},
      ],
      defense: {},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {...gladiator, conscious: false, posture: 'prone', stun: 2, cf: {current: 1, max: gladiator.cf.max}}
          : gladiator
      )),
    };
    state = resolveCombatPhase(state);
    expect(state.log.some((entry) =>
      entry.type === 'combatAttackResolved' && entry.attackerId === 'g1',
    )).toBe(false);
    expect(state.log.some((entry) =>
      entry.type === 'combatAttackCancelled' && entry.attackerId === 'g1',
    )).toBe(true);
  });

  it('reveals an empty hotseat turn when no conscious plotter remains at rollover', () => {
    let state = createMatch({
      seed: 904,
      playMode: 'hotseat',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = acknowledgeHandoff(state);
    state = lockGladiatorPlot(state, 'g1');
    state = acknowledgeHandoff(state);
    state = lockGladiatorPlot(state, 'g2');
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
    expect(() => acknowledgeHandoff(state)).toThrow(/no pending|resolution|handoff/i);
    state = resolveFullPhase(state);
    expect(state.log.some((entry) => entry.type === 'stunRecoveryHook' || entry.type === 'stunRecovered')).toBe(true);
  });

  it('keeps an unconscious gladiator in the match and restores consciousness when stun clears at 0 CF', () => {
    const state = arena(fighter({cf: {current: 0, max: 11}, stun: 2, conscious: false, posture: 'prone', stunAtMovementStart: 2}));
    expect(evaluateMatchEnd(state)).toBeNull();
    expect(state.status).toBe('ready');
    recoverStun(state, sequenceRng([1]));
    expect(state.gladiators[1].stun).toBe(0);
    expect(state.gladiators[1].conscious).toBe(true);
    expect(state.gladiators[1].posture).toBe('prone');
    expect(evaluateMatchEnd(state)).toBeNull();
  });

  it('keeps an unconscious adjacent gladiator in combat and ends a helpless prone surrender', () => {
    let state = createMatch({
      seed: 11,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        conscious: index === 1 ? false : true,
        posture: index === 1 ? 'prone' : 'standing',
        stun: index === 1 ? 4 : 0,
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ended');
    expect(begun.state.victory?.winnerId).toBe('g1');
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(true);

    let positional = createMatch({
      seed: 12,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    positional = {
      ...positional,
      gladiators: positional.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        cf: index === 0 ? {current: 0, max: gladiator.cf.max} : {current: 2, max: gladiator.cf.max},
        conscious: index === 1 ? false : true,
        posture: index === 1 ? 'prone' : 'standing',
        stun: index === 1 ? 4 : 0,
      })),
    };
    const facingBefore = positional.gladiators[1].facing;
    const positionalEnd = beginCombatPhase(positional);
    expect(positionalEnd.state.gladiators[1].facing).toBe(facingBefore);
    expect(positionalEnd.state.status).toBe('ended');
    expect(positionalEnd.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(true);
  });

  it('excludes 9.33 attack-only positional CF from a 0-CF prone surrender defense', () => {
    let state = createMatch({
      seed: 21,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 5 : 3,
        cf: {current: index === 0 ? 1 : 0, max: gladiator.cf.max},
        conscious: true,
        posture: index === 0 ? 'kneeling' : 'prone',
        stun: 0,
        allowedToWriteOrdersThisPhase: index === 1 ? false : true,
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ended');
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(true);
  });

  it('includes positional CF in halved prone defense before a 15.6 surrender check', () => {
    let state = createMatch({
      seed: 21,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 5 : 3,
        cf: index === 0 ? {current: 6, max: gladiator.cf.max} : {current: 8, max: gladiator.cf.max},
        conscious: true,
        posture: index === 1 ? 'prone' : 'standing',
        stun: 0,
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ready');
    expect(begun.skipped).toBe(false);
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);
    expect(availableCombatFactors(begun.state, 'g2').available).toBe(10);
  });

  it('does not surrender when the legal half-CF attack cannot beat halved prone defense', () => {
    let state = createMatch({
      seed: 21,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        cf: index === 0 ? {current: 6, max: gladiator.cf.max} : {current: 10, max: gladiator.cf.max},
        conscious: true,
        posture: index === 1 ? 'prone' : 'standing',
        moveAllowance: 0,
        phasesMovedThisTurn: 0,
        lostMovementPhases: 0,
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ready');
    expect(begun.skipped).toBe(false);
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);
  });

  it('does not force 15.6 surrender when a conscious prone gladiator can still write KN or RO', () => {
    let state = createMatch({
      seed: 22,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        cf: index === 0 ? {current: 12, max: gladiator.cf.max} : {current: 10, max: gladiator.cf.max},
        conscious: true,
        posture: index === 1 ? 'prone' : 'standing',
        moveAllowance: index === 1 ? 4 : gladiator.moveAllowance,
        phasesMovedThisTurn: 0,
        lostMovementPhases: 0,
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ready');
    expect(begun.skipped).toBe(false);
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);
  });

  it('clamps shield checked boxes to the printed Display 13 length', () => {
    const state = arena(fighter({
      shield: {size: 'large', present: true, dropped: false, checked: 0, ruined: false},
    }));
    const defender = state.gladiators[1];
    const result = resolveShieldDamage(state, {
      attacker: {...state.gladiators[0], characteristics: {st: 6}},
      defender,
      attackCf: 100,
      defenseCf: 0,
      rng: sequenceRng([6, 6, 6]),
    });
    expect(result.damaged).toBe(true);
    expect(defender.shield.ruined).toBe(true);
    expect(defender.shield.checked).toBe(21);
    expect(result.checked).toBe(21);
  });

  it('logs an 8.12 rotation that happens before a helpless prone surrender', () => {
    let state = createMatch({
      seed: 23,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: 3,
        conscious: index === 1 ? false : true,
        posture: index === 1 ? 'prone' : 'standing',
        stun: index === 1 ? 4 : 0,
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ended');
    expect(begun.state.log.some((entry) => entry.type === 'combatRotated' && entry.gladiatorId === 'g1')).toBe(true);
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(true);
  });

  it('does not surrender to a kneeling attack that cannot beat halved prone defense', () => {
    let state = createMatch({
      seed: 24,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        cf: index === 0 ? {current: 12, max: gladiator.cf.max} : {current: 10, max: gladiator.cf.max},
        conscious: true,
        posture: index === 0 ? 'kneeling' : 'prone',
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ready');
    expect(begun.skipped).toBe(false);
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(false);
  });

  it('surrenders when a kneeling attack still has a positive net attacker advantage', () => {
    let state = createMatch({
      seed: 25,
      playMode: 'sandbox',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
      ],
    });
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
        cf: index === 0 ? {current: 12, max: gladiator.cf.max} : {current: 6, max: gladiator.cf.max},
        conscious: true,
        posture: index === 0 ? 'kneeling' : 'prone',
        allowedToWriteOrdersThisPhase: index === 1 ? false : true,
      })),
    };
    const begun = beginCombatPhase(state);
    expect(begun.state.status).toBe('ended');
    expect(begun.state.victory?.winnerId).toBe('g1');
    expect(begun.state.log.some((entry) => entry.type === 'proneSurrender')).toBe(true);
  });

  it('clamps a stored shield checked count that is already past Display 13', () => {
    const state = arena(fighter({
      shield: {size: 'large', present: true, dropped: false, checked: 25, ruined: false},
    }));
    const defender = state.gladiators[1];
    resolveShieldDamage(state, {
      attacker: state.gladiators[0],
      defender,
      attackCf: 1,
      defenseCf: 0,
      rng: sequenceRng([1, 1, 1]),
    });
    expect(defender.shield.checked).toBe(21);
    expect(defender.shield.ruined).toBe(true);
    expect(defender.shield.present).toBe(false);
    expect(defender.shield.dropped).toBe(true);
  });

  it('throws away an out-of-range shield and resolves a later P* on the attacked area', () => {
    const state = arena(fighter({
      shield: {size: 'large', present: true, dropped: false, checked: 25, ruined: false},
      weapon: {kind: 'sword', held: false, dropped: true},
    }));
    const defender = state.gladiators[1];
    const recovery = resolveShieldDamage(state, {
      attacker: state.gladiators[0],
      defender,
      attackCf: 4,
      defenseCf: 0,
      area: 2,
      rng: sequenceRng([1, 1, 6, 6, 3, 3, 3]),
    });
    expect(defender.shield.checked).toBe(21);
    expect(defender.shield.ruined).toBe(true);
    expect(defender.shield.present).toBe(false);
    expect(defender.shield.dropped).toBe(true);
    expect(recovery.area).toBe(2);
    expect(defender.wounds[2]).toBeGreaterThan(0);
    expect(defender.wounds[4]).toBe(0);
    expect(defender.alive).not.toBe(false);

    const followUp = applyCrtDamage(state, {
      attackerId: 'g1',
      defenderId: 'g2',
      area: 2,
      attackCf: 4,
      defenseCf: 0,
      result: 'P*',
    }, sequenceRng([6, 6, 4, 4, 4]));
    expect(followUp.area).toBe(2);
    expect(defender.wounds[2]).toBeGreaterThan(1);
    expect(defender.wounds[4]).toBe(0);
  });

  it('clamps an already ruined shield checked count and clears present', () => {
    const state = arena(fighter({
      shield: {size: 'large', present: true, dropped: false, checked: 25, ruined: true},
    }));
    const defender = state.gladiators[1];
    resolveShieldDamage(state, {
      attacker: state.gladiators[0],
      defender,
      attackCf: 1,
      defenseCf: 0,
      area: 2,
      rng: sequenceRng([1, 1, 1, 1, 1]),
    });
    expect(defender.shield.checked).toBe(21);
    expect(defender.shield.ruined).toBe(true);
    expect(defender.shield.present).toBe(false);
  });

  it('normalizes a negative shield checked count before reading the threshold', () => {
    const state = arena(fighter({
      shield: {size: 'large', present: true, dropped: false, checked: -1, ruined: false},
    }));
    const defender = state.gladiators[1];
    expect(currentShieldThreshold(defender)).toBe(17);
    const result = resolveShieldDamage(state, {
      attacker: state.gladiators[0],
      defender,
      attackCf: 0,
      defenseCf: 0,
      area: 2,
      rng: sequenceRng([6, 6, 1]),
    });
    expect(result.threshold).toBe(17);
    expect(result.damaged).toBe(false);
    expect(defender.shield.checked).toBe(0);
    expect(defender.shield.present).toBe(true);
  });

  it('ends the match when only one living gladiator remains and survives JSON round-trip', () => {
    const state = {...arena(), version: 1, players: [{id: 'p1', gladiatorId: 'g1'}, {id: 'p2', gladiatorId: 'g2'}]};
    state.gladiators[1].alive = false;
    state.gladiators[1].conscious = false;
    const victory = evaluateMatchEnd(state);
    expect(victory.winnerId).toBe('g1');
    expect(state.status).toBe('ended');
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.victory.winnerName).toBe('Spartacus');
    expect(restored.status).toBe('ended');
  });
});

describe('seeded duel to a decision', () => {
  it('resolves a deterministic 1v1 until the match ends', () => {
    let state = createMatch({
      seed: 42,
      playMode: 'sandbox',
      gladiators: [
        {
          type: 'light',
          name: 'Spartacus',
          overrides: {
            armorRoll: 4,
            characteristics: {tr: 4, st: 4, ag: 2, con: 2, w: 9},
          },
        },
        {
          type: 'light',
          name: 'Crixus',
          overrides: {
            armorRoll: 4,
            characteristics: {tr: 4, st: 3, ag: 1, con: 2, w: 9},
          },
        },
      ],
    });

    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator, index) => ({
        ...gladiator,
        position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
        facing: index === 0 ? 0 : 3,
      })),
    };

    let guard = 0;
    while (state.status !== 'ended' && guard < 40) {
      const begun = beginCombatPhase(state);
      state = begun.state;
      if (!begun.skipped) {
        state.gladiators.forEach((gladiator) => {
          if (gladiator.alive === false || gladiator.conscious === false) {
            return;
          }
          const pool = availableCombatFactors(state, gladiator.id);
          const armed = Boolean(gladiator.weapon?.held && !gladiator.weapon?.dropped);
          state = lockCombatAllocation(state, gladiator.id, {
            attacks: armed && pool.available > 1 ? [{area: 1, cf: Math.floor(pool.available / 2), order: 1}] : [],
            defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
          });
        });
        if (state.combat?.revealed) {
          state = resolveCombatPhase(state);
        }
      }
      if (state.status === 'ended') {
        break;
      }
      state = {
        ...state,
        combat: null,
        phase: state.phase === 8 ? 1 : state.phase + 1,
        turn: state.phase === 8 ? state.turn + 1 : state.turn,
        phaseStep: 'plot',
      };
      guard += 1;
    }

    expect(state.status).toBe('ended');
    expect(state.victory).toBeTruthy();
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.victory.winnerId).toBe(state.victory.winnerId);
    expect(createSeededRng(42).getState()).toBeTypeOf('number');
  });

  it('resolves simultaneous equal-CF attacks before applying damage (8.45)', () => {
    let found = null;
    for (let seed = 1; seed <= 400; seed += 1) {
      let state = createMatch({
        seed,
        playMode: 'sandbox',
        gladiators: [
          {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
          {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 1, con: 4, w: 12}}},
        ],
      });
      state = {
        ...state,
        gladiators: state.gladiators.map((gladiator, index) => ({
          ...gladiator,
          position: index === 0 ? {q: 0, r: 0, s: 0} : {q: 0, r: -1, s: 1},
          facing: index === 0 ? 0 : 3,
        })),
      };
      state = beginCombatPhase(state).state;
      state = lockCombatAllocation(state, 'g1', {
        attacks: [{area: 2, cf: 4, order: 1}],
        defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
      });
      state = lockCombatAllocation(state, 'g2', {
        attacks: [{area: 1, cf: 4, order: 1}],
        defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
      });
      state = resolveNextCombatAttack(state);
      const [first, second] = state.combat.results;
      if (first?.result?.startsWith('H') && second) {
        found = {state, first, second};
        break;
      }
    }
    expect(found).toBeTruthy();
    expect(found.second.simultaneous).toBe(true);
    expect(found.second.allocatedCf).toBe(4);
    expect(found.state.combat.attacks.find((attack) => attack.attackerId === found.second.attackerId).cancelled)
      .not.toBe(true);
  });
});
