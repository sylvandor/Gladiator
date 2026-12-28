import {describe, expect, it} from 'vitest';
import {tables} from '../src/data/index.js';
import {
  lookupArmor,
  lookupCharacteristics,
  lookupCriticalHit,
  lookupCrt,
  lookupWoundStun,
  parseArmorCode,
} from '../src/engine/tables.js';

describe('canonical JSON tables', () => {
  it('loads every table through the single data module', () => {
    expect(Object.keys(tables).sort()).toEqual([
      'armor',
      'attackSequence',
      'campaign',
      'characteristics',
      'collision',
      'criticalHits',
      'crt',
      'errata',
      'missus',
      'movement',
      'netAttacks',
      'positionalAdvantage',
      'recovery',
      'shieldDamage',
      'weapons',
      'woundsAndStun',
    ]);
  });

  it('covers every d6 armor roll for light, medium, and heavy', () => {
    for (const type of ['light', 'medium', 'heavy']) {
      expect(Object.keys(tables.armor.tables[type]).map(Number).sort()).toEqual([1, 2, 3, 4, 5, 6]);
      for (let roll = 1; roll <= 6; roll += 1) {
        const row = lookupArmor(type, roll);
        expect(Object.keys(row.areas).map(Number)).toEqual([1, 2, 3, 4, 5]);
      }
    }
  });

  it('parses complete, partial, and empty armor codes', () => {
    expect(parseArmorCode('A')).toMatchObject({class: 'A', complete: true, drm: -8});
    expect(parseArmorCode('B7')).toMatchObject({class: 'B', complete: false, penetration: 7, drm: -6});
    expect(parseArmorCode('-')).toBeNull();
  });

  it('gives the Retiarius medium armor and no starting shield', () => {
    const row = lookupArmor('retiarius', 1);
    expect(row.areas[1].code).toBe('A7');
    expect(row.shield).toBeNull();
  });

  it('covers every Physical Characteristics die pair, including negative ratings', () => {
    for (let first = 1; first <= 6; first += 1) {
      for (let second = 1; second <= 6; second += 1) {
        const cell = lookupCharacteristics(first, second);
        expect(cell).toEqual(expect.objectContaining({
          tr: expect.any(Number),
          st: expect.any(Number),
          ag: expect.any(Number),
          con: expect.any(Number),
          w: expect.any(Number),
        }));
      }
    }

    expect(lookupCharacteristics(1, 1)).toEqual({tr: 8, st: -2, ag: 4, con: 4, w: 11});
    expect(lookupCharacteristics(6, 5).ag).toBe(-3);
  });

  it('maps every CRT column and printed roll, including the verified 3-or-less / column 5 cell', () => {
    expect(lookupCrt(3, 5)).toBe('S');
    expect(lookupCrt(2, 0)).toBe('M');
    expect(lookupCrt(18, 5)).toBe('H+7');
    expect(lookupCrt(7, 5)).toBe('P');

    for (const row of tables.crt.rows) {
      expect(row.results).toHaveLength(6);
    }
  });

  it('extends CRT results past 18 per rule 8.52', () => {
    expect(lookupCrt(19, 5)).toBe('H+8');
    expect(lookupCrt(20, 5)).toBe('H+9');
    expect(lookupCrt(19, 0)).toBe('H+3');
    expect(lookupCrt(21, 2)).toBe('H+7');
  });

  it('looks up Critical Hit Table cells with the verified row alignment', () => {
    expect(tables.criticalHits.table['1']).toEqual(['-', '1', 'V', 'S', 'H', '2x', '2xM', '3xM', 'K']);
    expect(lookupCriticalHit(1, 6)).toBe('-');
    expect(lookupCriticalHit(1, 9)).toBe('S');
    expect(lookupCriticalHit(1, 10)).toBe('H');
    expect(lookupCriticalHit(2, 8)).toBe('1');
    expect(lookupCriticalHit(2, 9)).toBe('1');
    expect(lookupCriticalHit(3, 8)).toBe('1');
    expect(lookupCriticalHit(5, 10)).toBe('AG');
    expect(lookupCriticalHit(5, 11)).toBe('LMP');
    expect(lookupCriticalHit(4, 14)).toBe('2xM');
    expect(tables.criticalHits.results.H).toContain('If no helmet treat as 3xM');
  });

  it('covers every Wound & Stun Severity band', () => {
    expect(lookupWoundStun(8)).toMatchObject({wounds: 0, stun: 1});
    expect(lookupWoundStun(19)).toMatchObject({wounds: 'kill', stun: 9, extra: 'prone'});
    expect(tables.woundsAndStun.armorDrms).toEqual({A: -8, B: -6, C: -3});
  });

  it('records the verified net-toss PN modifier as -6', () => {
    const pn = tables.netAttacks.toss.find((entry) => entry.condition.includes('PN'));
    expect(pn.drm).toBe(-6);
    expect(tables.netAttacks.swing.find((entry) => entry.condition.includes('PN')).drm).toBe(-6);
    expect(tables.netAttacks.lay.find((entry) => entry.condition.includes('PN')).drm).toBe(-6);
  });

  it('encodes move allowances, attack sequence, missus, errata, and shield formula', () => {
    expect(tables.movement.allowancePhasesPerTurn).toMatchObject({
      light: 6,
      medium: 5,
      heavy: 4,
      retiarius: 5,
    });
    expect(tables.movement.attackSequenceChart['1']).toEqual([3]);
    expect(tables.movement.attackSequenceChart['2']).toEqual([2, 4]);
    expect(tables.attackSequence.chart['1']).toEqual([3]);
    expect(tables.attackSequence.chart['4']).toEqual([1, 2, 4, 5]);
    expect(tables.positionalAdvantage.diagram.verified).toBe(true);
    expect(tables.positionalAdvantage.diagram.cells).toHaveLength(36);
    expect(tables.missus.table['6']).toEqual(['Up', 'Up', 'Up', 'Up', 'Up']);
    expect(tables.errata.items).toHaveLength(6);
    expect(tables.campaign.purchases).toEqual({
      training: 25,
      agility: 35,
      strength: 35,
      constitution: 50,
      woundFactors: 50,
    });
    expect(tables.campaign.ownership.oddsMinimumBets).toEqual({
      1: 100,
      2: 200,
      3: 400,
      4: 800,
      5: 1600,
    });
    expect(tables.shieldDamage.startingDamagePoints).toBe(17);
    expect(tables.shieldDamage.tablesCard).toContain('>= N');
    expect(tables.shieldDamage.displays.verified).toBe(true);
    expect(tables.shieldDamage.displays.large.numberedRightToLeft).toEqual([17, 17, 16, 16, 16, 15, 15, 14, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9]);
    expect(tables.shieldDamage.displays.small.numberedRightToLeft).toEqual([17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(tables.woundsAndStun.woundTracks.areas['1'].categories).toEqual([
      {from: 2, to: 2}, {from: 3, to: 4}, {from: 5, to: 7}, {from: 8, to: 11}, {from: 12, to: 15}, {from: 16, to: 18},
    ]);
    expect(tables.woundsAndStun.woundTracks.areas['2'].categories).toEqual(tables.woundsAndStun.woundTracks.areas['5'].categories);
    expect(tables.woundsAndStun.woundTracks.areas['3'].categories).toEqual([
      {from: 2, to: 2}, {from: 3, to: 5}, {from: 6, to: 10}, {from: 11, to: 14}, {from: 15, to: 18},
    ]);
    expect(tables.woundsAndStun.woundTracks.areas['4'].categories.at(-1)).toEqual({from: 18, to: 18});
    expect(tables.shieldDamage.displays.large.printedLeftToRight.slice(0, 5)).toEqual(['L', 'H', 'P*', 'P', 9]);
    expect(tables.shieldDamage.displays.small.printedLeftToRight.slice(0, 6)).toEqual(['S', 'H', 'P*', 'P', 'P', 1]);
    expect(tables.collision.drms.find((entry) => entry.condition === 'Gladiator has large shield').drm).toBe(2);
    expect(tables.collision.drms.find((entry) => entry.id === 'hexSidestepForward').drm).toBe(1);
    expect(tables.collision.drms.find((entry) => entry.id === 'stumbling').drm).toBe(-2);
    expect(tables.collision.drms.find((entry) => entry.id === 'stun').drm).toBe(-1);
  });
});
