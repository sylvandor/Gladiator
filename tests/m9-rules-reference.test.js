import {describe, expect, it} from 'vitest';
import {
  RULES_REFERENCE,
  findRulesSection,
  rulesReferenceTables,
  searchRulesReference,
} from '../src/data/rulesReference.js';
import {tables} from '../src/data/index.js';

const REQUIRED_SECTIONS = [
  'sequence',
  'actions',
  'collisions',
  'combat',
  'crt',
  'hit-location',
  'wounds',
  'stun',
  'equipment',
  'retiarius',
  'missus',
  'campaign',
  'errata',
];

describe('rules reference drawer data', () => {
  it('includes every required section with a title and summary', () => {
    const ids = RULES_REFERENCE.sections.map((section) => section.id);
    REQUIRED_SECTIONS.forEach((id) => {
      expect(ids).toContain(id);
    });
    RULES_REFERENCE.sections.forEach((section) => {
      expect(section.title.length).toBeGreaterThan(3);
      expect(section.body.length).toBeGreaterThan(40);
    });
  });

  it('summarizes official 1981 errata rather than Colosseum fan rules', () => {
    const errata = findRulesSection('errata');
    expect(errata.body).toMatch(/6\.1/);
    expect(errata.body).toMatch(/18\.3/);
    expect(errata.body).toMatch(/not halved for defensive/i);
    expect(RULES_REFERENCE.baseline).toMatch(/1981/);
    expect(JSON.stringify(RULES_REFERENCE)).not.toMatch(/Colosseum Edition v5/);
  });

  it('exposes the key tables used during play', () => {
    const keyTables = rulesReferenceTables();
    expect(keyTables.actions.rows.length).toBeGreaterThanOrEqual(12);
    expect(keyTables.crt.rows).toHaveLength(tables.crt.rows.length);
    expect(keyTables.crt.rows[0].results).toEqual(tables.crt.rows[0].results);
    expect(keyTables.hitLocation.map((area) => area.name)).toEqual([
      'Head',
      'Chest',
      'Groin',
      'Arms',
      'Legs',
    ]);
    expect(keyTables.wounds.rows).toHaveLength(tables.woundsAndStun.rows.length);
    expect(keyTables.retiarius.netCosts.toss).toBe(6);
    expect(keyTables.missus.table['6']).toEqual(tables.missus.table['6']);
    expect(keyTables.campaign.purchases.training).toBe(25);
    expect(keyTables.campaign.purchases.woundFactors).toBe(50);
  });

  it('searches section titles and body text', () => {
    const hits = searchRulesReference('trident');
    expect(hits.some((section) => section.id === 'retiarius')).toBe(true);
    expect(searchRulesReference('sesterces').some((section) => section.id === 'campaign')).toBe(true);
    expect(searchRulesReference('')).toHaveLength(RULES_REFERENCE.sections.length);
    expect(searchRulesReference('xyzzy-no-such-rule')).toEqual([]);
  });

  it('jumps to a section by id', () => {
    expect(findRulesSection('crt').title).toMatch(/Combat Results/i);
    expect(findRulesSection('missing')).toBeNull();
  });
});
