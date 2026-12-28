import {describe, expect, it} from 'vitest';
import {
  COMBAT_LOG_FILTERS,
  combatLogEntries,
  formatCombatLogEntry,
} from '../src/engine/combatLog.js';
import {
  beginNetEscapeWindow,
  createMatch,
  cube,
  getRedactedStateForPlayer,
  lockNetFree,
  neighborInDirection,
  voluntarySurrender,
} from '../src/engine/index.js';
import {nextCombatLogScroll} from '../src/ui/combatLogView.js';
import {setOnlineViewerId, viewerState} from '../src/ui/plotView.js';

const match = () => createMatch({
  seed: 1981,
  playMode: 'sandbox',
  gladiators: [
    {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
    {type: 'retiarius', name: 'Crixus', overrides: {armorRoll: 3, characteristics: {tr: 9, st: 1, ag: 2, con: 3, w: 11}}},
  ],
  advancedGame: true,
});

const format = (entry, state = match()) => formatCombatLogEntry(entry, state);

describe('combat log formatting', () => {
  it('exposes the play filters used by the log panel', () => {
    expect(COMBAT_LOG_FILTERS.map((filter) => filter.id)).toEqual([
      'all',
      'orders',
      'movement',
      'dice',
      'crt',
      'wounds',
      'net',
      'missus',
      'end',
    ]);
  });

  it('records revealed orders with each gladiator notation', () => {
    const line = format({
      type: 'phaseOrdersRevealed',
      phase: 2,
      orders: {g1: 'F', g2: '(TN)'},
    });
    expect(line.category).toBe('orders');
    expect(line.text).toMatch(/Spartacus: F/);
    expect(line.text).toMatch(/Crixus: \(TN\)/);
  });

  it('records movement and collision dice', () => {
    const moved = format({type: 'movementExecuted', gladiatorId: 'g1', notation: '(Q)F'});
    expect(moved.category).toBe('movement');
    expect(moved.text).toMatch(/Spartacus/);
    expect(moved.text).toMatch(/\(Q\)F/);

    const collision = format({
      type: 'collisionResolved',
      attackerId: 'g1',
      defenderId: 'g2',
      impactFactors: {
        g1: {impactFactor: 8, dieRoll: 4, drmTotal: 4},
        g2: {impactFactor: 5, dieRoll: 3, drmTotal: 2},
      },
      choice: 'remain',
      pushbackHex: {q: 1, r: -1, s: 0},
      stun: {stun: 2, rolls: [3, 4], collisionDrm: 3, total: 10},
    });
    expect(collision.category).toBe('movement');
    expect(collision.dice).toEqual(expect.arrayContaining([4, 3]));
    expect(collision.text).toMatch(/IF 8/);
    expect(collision.text).toMatch(/Stun 2/);
  });

  it('records CRT dice, hit location, armor absorption, wounds, and criticals', () => {
    const attack = format({
      type: 'combatAttackResolved',
      attackerId: 'g1',
      defenderId: 'g2',
      area: 1,
      attackCf: 5,
      defenseCf: 2,
      rolls: [4, 5, 6],
      dice: 15,
      column: 3,
      modifiedRoll: 15,
      result: 'H+1',
      damage: {
        armor: {armor: 'A', protected: true, drm: -8},
        wounds: 2,
        critical: {total: 9, code: 'S'},
      },
    });
    expect(attack.category).toBe('crt');
    expect(attack.dice).toEqual([4, 5, 6]);
    expect(attack.text).toMatch(/Head/);
    expect(attack.text).toMatch(/4\+5\+6=15/);
    expect(attack.text).toMatch(/H\+1/);
    expect(attack.text).toMatch(/armor A/);
    expect(attack.text).toMatch(/2 wound/);
    expect(attack.text).toMatch(/critical 9/);

    const wound = format({
      type: 'woundCheckResolved',
      area: 4,
      rolls: [2, 3, 4],
      dice: 9,
      armor: {drm: -3},
      total: 6,
      wounds: 0,
    });
    expect(wound.category).toBe('wounds');
    expect(wound.text).toMatch(/Arms/);
    expect(wound.dice).toEqual([2, 3, 4]);

    const critical = format({
      type: 'criticalHitResolved',
      area: 5,
      total: 11,
      code: 'LMP',
      effect: {note: 'lose a movement phase'},
    });
    expect(critical.category).toBe('wounds');
    expect(critical.text).toMatch(/Legs/);
    expect(critical.text).toMatch(/LMP/);
  });

  it('records stun recovery, Retiarius net and trident actions, Missus, surrender, and KO', () => {
    expect(format({
      type: 'stunRecovered',
      gladiatorId: 'g1',
      removed: 2,
      stun: 1,
    }).text).toMatch(/recovers 2 stun/);

    const net = format({
      type: 'netAttackResolved',
      attackerId: 'g2',
      targetId: 'g1',
      kind: 'toss',
      rolls: [6, 5, 4],
      dice: 15,
      drmTotal: 2,
      modifiedRoll: 17,
      result: 'H',
    });
    expect(net.category).toBe('net');
    expect(net.dice).toEqual([6, 5, 4]);
    expect(net.text).toMatch(/toss/i);

    expect(format({
      type: 'tridentBreakChecked',
      total: 12,
      broken: true,
    }).category).toBe('net');

    const missus = format({
      type: 'missusResolved',
      loserId: 'g1',
      attackCf: 20,
      defenseCf: 8,
      netCf: 12,
      dieRoll: 4,
      verdict: 'Up',
    });
    expect(missus.category).toBe('missus');
    expect(missus.dice).toEqual([4]);
    expect(missus.text).toMatch(/Missus/);

    expect(format({
      type: 'voluntarySurrender',
      loserId: 'g2',
    }).category).toBe('end');

    expect(format({
      type: 'gladiatorKilled',
      gladiatorId: 'g1',
      reason: 'wounds',
    }).text).toMatch(/killed/);
  });

  it('filters a match log and keeps dice on resolution lines', () => {
    const state = match();
    state.log = [
      {type: 'matchCreated', seed: 1981, playerCount: 2},
      {type: 'phaseOrdersRevealed', phase: 1, orders: {g1: 'F', g2: 'X'}},
      {
        type: 'combatAttackResolved',
        attackerId: 'g1',
        defenderId: 'g2',
        area: 2,
        attackCf: 4,
        defenseCf: 3,
        rolls: [1, 2, 3],
        dice: 6,
        column: 1,
        modifiedRoll: 6,
        result: 'S',
      },
      {type: 'netAbandoned', gladiatorId: 'g2'},
    ];

    const all = combatLogEntries(state, {filter: 'all'});
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all.some((entry) => entry.dice?.join('+') === '1+2+3')).toBe(true);

    const crt = combatLogEntries(state, {filter: 'crt'});
    expect(crt).toHaveLength(1);
    expect(crt[0].text).toMatch(/Chest/);

    const net = combatLogEntries(state, {filter: 'net'});
    expect(net).toHaveLength(1);
    expect(net[0].text).toMatch(/abandoned the net/);
  });

  it('records a 15.7 prone rewrite instead of dropping those events', () => {
    expect(format({
      type: 'proneReplotStarted',
      phase: 3,
      gladiatorIds: ['g1'],
    }).text).toMatch(/prone.*rewrite.*KN or RO/i);

    expect(format({
      type: 'proneReplotLocked',
      gladiatorId: 'g1',
      phase: 3,
      notation: 'KN',
    }).text).toMatch(/Spartacus rewrote phase 3 as KN/);

    expect(format({
      type: 'proneReplotCompleted',
      phase: 3,
    }).text).toMatch(/prone rewrite locked/i);
  });

  it('records the 9.34 negative-CF bonus on melee, thrown, and net CRT lines', () => {
    const melee = format({
      type: 'combatAttackResolved',
      attackerId: 'g1',
      defenderId: 'g2',
      area: 2,
      attackCf: 4,
      defenseCf: 1,
      rolls: [3, 4, 5],
      dice: 12,
      column: 3,
      negativeCfBonus: 2,
      modifiedRoll: 16,
      result: 'H',
    });
    expect(melee.text).toMatch(/negative CF \+2 \(9\.34\)/);

    const thrown = format({
      type: 'thrownWeaponHit',
      attackerId: 'g1',
      defenderId: 'g2',
      result: 'S',
      negativeCfBonus: 3,
      modifiedRoll: 14,
      attackerRotated: true,
    });
    expect(thrown.text).toMatch(/negative CF \+3 \(9\.34\)/);
    expect(thrown.text).toMatch(/8\.12/);

    const net = format({
      type: 'netAttackResolved',
      attackerId: 'g2',
      targetId: 'g1',
      kind: 'toss',
      rolls: [6, 5, 4],
      dice: 15,
      drmTotal: 2,
      negativeCfBonus: 1,
      modifiedRoll: 18,
      result: 'H',
      attackerRotated: true,
    });
    expect(net.text).toMatch(/negative CF \+1 \(9\.34\)/);
    expect(net.text).toMatch(/8\.12/);
  });

  it('redacts the combat log for the actual seated online viewer', () => {
    const state = createMatch({
      seed: 1981,
      playMode: 'online',
      gladiators: [
        {type: 'medium', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    state.plotting = {...state.plotting, revealed: false, currentGladiatorId: null, stage: 'plotting'};
    state.log = [
      {type: 'turnPhasePlotted', gladiatorId: 'g2', phase: 1, notation: 'F'},
    ];
    setOnlineViewerId('g2');
    const view = viewerState(state);
    const lines = combatLogEntries(view, {filter: 'orders', viewer: true, viewerId: 'g2'});
    expect(lines.some((entry) => /\bF\b/.test(entry.text))).toBe(true);
    setOnlineViewerId(null);
  });

  it('hides a locked prone rewrite from the other plotter in the combat log (4.31)', () => {
    const state = match();
    state.playMode = 'hotseat';
    state.plotting = {...state.plotting, revealed: false, stage: 'plotting', currentGladiatorId: 'g2'};
    state.log = [
      {type: 'proneReplotLocked', gladiatorId: 'g1', phase: 2, notation: 'RO-FL'},
    ];
    const redacted = getRedactedStateForPlayer(state, 'g2');
    const lines = combatLogEntries(redacted, {filter: 'orders', viewer: true, viewerId: 'g2'});
    expect(lines[0].text).not.toMatch(/RO-FL/);
    expect(lines[0].text).toMatch(/secret/i);
  });

  it('includes thrown-item distance rolls in the Dice filter', () => {
    const state = match();
    state.log = [
      {type: 'itemThrown', gladiatorId: 'g1', kind: 'weapon', distanceRoll: 4},
    ];
    const dice = combatLogEntries(state, {filter: 'dice'});
    expect(dice).toHaveLength(1);
    expect(dice[0].dice).toEqual([4]);
  });

  it('keeps unrevealed net-escape choices out of the combat log during a Moment of Truth', () => {
    const origin = cube(0, 0, 0);
    const north = neighborInDirection(origin, 0);
    const east = neighborInDirection(origin, 1);
    let state = createMatch({
      seed: 1981,
      playMode: 'online',
      advancedGame: true,
      gladiators: [
        {type: 'retiarius', name: 'Spartacus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'Crixus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'retiarius', name: 'Flamma', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'Commodus', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    const place = (id, position, facing, extra = {}) => {
      state = {
        ...state,
        gladiators: state.gladiators.map((gladiator) => (
          gladiator.id === id ? {...gladiator, position, facing, ...extra} : gladiator
        )),
      };
    };
    place('g1', origin, 0, {
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    place('g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    place('g3', east, 4, {
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    place('g4', neighborInDirection(east, 1), 1, {ensnared: true, ensnaredBy: 'g3'});
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    state = lockNetFree(state, 'g2', 7);
    state = voluntarySurrender(state, 'g4');
    expect(state.phaseStep).toBe('missus');
    const lines = combatLogEntries(state, {filter: 'all', viewer: true, viewerId: 'g3'});
    expect(lines.some((entry) => /NF\s*7|Net Free\s*7|netFree.?7/i.test(entry.text))).toBe(false);
    expect(getRedactedStateForPlayer(state, 'g3').netEscape.allocations.g2).toEqual({
      hidden: true,
      locked: true,
    });
  });

  it('hides secret unrevealed orders from the combat log', () => {
    const state = match();
    state.playMode = 'hotseat';
    state.plotting = {...state.plotting, revealed: false, stage: 'plotting'};
    state.log = [
      {type: 'turnPhasePlotted', gladiatorId: 'g2', phase: 1, notation: 'C', hidden: true},
    ];
    const lines = combatLogEntries(state, {filter: 'orders', viewer: true});
    expect(lines[0].text).not.toMatch(/\bC\b/);
    expect(lines[0].text).toMatch(/secret/i);
  });

  it('keeps the combat log scroll position unless the reader was already at the bottom', () => {
    expect(nextCombatLogScroll({
      previousScrollTop: 40,
      previousScrollHeight: 400,
      previousClientHeight: 120,
      nextScrollHeight: 460,
      nextClientHeight: 120,
    })).toBe(40);
    expect(nextCombatLogScroll({
      previousScrollTop: 280,
      previousScrollHeight: 400,
      previousClientHeight: 120,
      nextScrollHeight: 460,
      nextClientHeight: 120,
    })).toBe(340);
  });
});
