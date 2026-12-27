import {describe, expect, it} from 'vitest';
import {
  PLAYER_PALETTES,
  SILHOUETTE_REGIONS,
  armorOverlayState,
  combatFrontage,
  display8Categories,
  droppedItemVisual,
  facingAngle,
  gladiatorInitials,
  playerPalette,
  postureVisual,
  shieldVisual,
  silhouetteModel,
  tokenState,
  weaponVisual,
  woundSeverity,
} from '../src/ui/visualMap.js';
import {cartToCube, cubeToCart, printedMapHexes} from '../src/ui/arenaGeometry.js';
import {hexHoverLabel} from '../src/ui/visualMap.js';

describe('visual token mapping', () => {
  it('keeps four distinct player palettes for 3–4 player matches', () => {
    const fills = PLAYER_PALETTES.map((palette) => palette.fill);
    expect(new Set(fills).size).toBe(4);
    expect(playerPalette(0).name).toBe('crimson');
    expect(playerPalette(1).name).toBe('cobalt');
    expect(playerPalette(4).fill).toBe(playerPalette(0).fill);
  });

  it('maps held weapons and hides them when unarmed or dropped', () => {
    expect(weaponVisual({kind: 'sword', held: true, dropped: false})).toMatchObject({held: true, kind: 'sword'});
    expect(weaponVisual({kind: 'trident', held: true, dropped: false})).toMatchObject({held: true, kind: 'trident'});
    expect(weaponVisual({kind: 'spear', held: true, dropped: false})).toMatchObject({held: true, kind: 'spear'});
    expect(weaponVisual({kind: 'sword', held: false, dropped: true}).held).toBe(false);
    expect(weaponVisual(null).held).toBe(false);
  });

  it('maps large, small, cracked, and absent shields', () => {
    expect(shieldVisual({present: true, dropped: false, size: 'large', ruined: false}).label).toBe('large');
    expect(shieldVisual({present: true, dropped: false, size: 'small', ruined: false}).label).toBe('small');
    expect(shieldVisual({present: true, dropped: false, size: 'large', ruined: true}).label).toBe('large-cracked');
    expect(shieldVisual({present: true, dropped: true, size: 'large'}).held).toBe(false);
    expect(shieldVisual({present: false}).held).toBe(false);
  });

  it('maps posture, stun, and knockout into token states', () => {
    expect(postureVisual({posture: 'standing', conscious: true, alive: true})).toBe('standing');
    expect(postureVisual({posture: 'kneeling'})).toBe('kneeling');
    expect(postureVisual({posture: 'prone'})).toBe('prone');
    expect(postureVisual({posture: 'standing', conscious: false})).toBe('unconscious');
    expect(postureVisual({alive: false, conscious: false, posture: 'prone'})).toBe('dead');

    const stunned = tokenState({
      name: 'Flamma of Antioch',
      facing: 1,
      posture: 'standing',
      stun: 2,
      cf: {current: 9},
      weapon: {kind: 'sword', held: true},
      shield: {present: true, size: 'large'},
    }, 0);
    expect(stunned.stunned).toBe(true);
    expect(stunned.initials).toBe('FO');
    expect(stunned.cf).toBe(9);
    expect(stunned.weapon.held).toBe(true);

    const down = tokenState({alive: false, conscious: false, stun: 4, posture: 'prone'}, 1);
    expect(down.crossed).toBe(true);
    expect(down.stunned).toBe(false);
    expect(down.dimmed).toBe(true);
  });

  it('builds compact initials and facing angles for the six hex directions', () => {
    expect(gladiatorInitials('Spartacus')).toBe('SP');
    expect(gladiatorInitials('Gaius Flamma')).toBe('GF');
    expect(facingAngle(0)).toBeCloseTo(-Math.PI / 2);
    expect(facingAngle(1)).toBeCloseTo(-Math.PI / 2 + Math.PI / 3);
    expect(facingAngle(6)).toBeCloseTo(facingAngle(0));
  });

  it('classifies dropped arena items without letter markers', () => {
    expect(droppedItemVisual({kind: 'weapon'}).kind).toBe('weapon');
    expect(droppedItemVisual({kind: 'shield'}).label).toContain('shield');
    expect(droppedItemVisual({kind: 'net'}).kind).toBe('net');
    expect(droppedItemVisual({kind: 'shield', ruined: true}, {shield: {size: 'large'}})).toMatchObject({
      shieldSize: 'large',
      ruined: true,
    });
    expect(droppedItemVisual({kind: 'weapon'}, {weapon: {kind: 'trident'}}).weaponKind).toBe('trident');
  });

  it('fails safe on missing visual-mapping inputs', () => {
    expect(playerPalette(Number.NaN).name).toBe('crimson');
    expect(facingAngle('nope')).toBeCloseTo(-Math.PI / 2);
    expect(hexHoverLabel({})).toBe('');
    expect(tokenState({}, 0).weapon.held).toBe(false);
    expect(tokenState({}, 0).shield.held).toBe(false);
    expect(tokenState(null, 0).posture).toBe('standing');
    expect(silhouetteModel(null)).toHaveLength(8);
    expect(armorOverlayState(null).present).toBe(false);
    expect(droppedItemVisual(null).kind).toBe('weapon');
    expect(combatFrontage(Number.NaN)).toEqual({front: [5, 0, 1], flank: [2, 4], rear: [3]});
  });
});

describe('wound silhouette mapping', () => {
  it('grades wound severity from healthy through critical', () => {
    expect(woundSeverity(0, 12)).toBe('healthy');
    expect(woundSeverity(3, 12)).toBe('light');
    expect(woundSeverity(6, 12)).toBe('moderate');
    expect(woundSeverity(9, 12)).toBe('severe');
    expect(woundSeverity(12, 12)).toBe('critical');
  });

  it('maps the eight silhouette regions onto the five 1981 body areas', () => {
    expect(SILHOUETTE_REGIONS).toHaveLength(8);
    expect(SILHOUETTE_REGIONS.map((region) => region.areaId)).toEqual([1, 2, 2, 4, 4, 3, 5, 5]);

    const model = silhouetteModel({
      woundCapacity: 12,
      helmetLost: false,
      areas: [
        {id: 1, name: 'Head', wounds: 0, armor: {code: 'A8', rating: 'A partial ≤8'}},
        {id: 2, name: 'Chest', wounds: 5, armor: {code: 'B7', rating: 'B partial ≤7'}},
        {id: 3, name: 'Groin', wounds: 12, armor: {code: '—', rating: 'None'}},
        {id: 4, name: 'Arms', wounds: 1, armor: {code: 'C', rating: 'C complete'}},
        {id: 5, name: 'Legs', wounds: 0, armor: {code: 'A6', rating: 'A partial ≤6'}},
      ],
    });

    expect(model.find((region) => region.id === 'head').armor.helmet).toBe(true);
    expect(model.find((region) => region.id === 'chest').severity).toBe('moderate');
    expect(model.find((region) => region.id === 'abdomen').areaId).toBe(2);
    expect(model.find((region) => region.id === 'groin').severity).toBe('critical');
    expect(model.find((region) => region.id === 'left-arm').armor.complete).toBe(true);
    expect(armorOverlayState({id: 1, armor: {code: 'A', rating: 'A complete'}}, {helmetLost: true}).helmet).toBe(false);
    expect(silhouetteModel({
      woundCapacity: 10,
      helmetLost: true,
      areas: [{id: 1, name: 'Head', wounds: 0, armor: {code: 'A7', rating: 'A partial ≤7'}}],
    }).find((region) => region.id === 'head').armor.helmet).toBe(false);
  });

  it('marks Display 8 categories from the highest wound boxes downward', () => {
    const categories = display8Categories(1, 2, 12);
    expect(categories[0]).toMatchObject({label: 'K', checked: false});
    expect(categories.find((category) => category.label === '12–15').checked).toBe(true);
    expect(categories.find((category) => category.label === '8–11').checked).toBe(true);
    expect(categories.find((category) => category.label === '5–7').checked).toBe(false);

    const killed = display8Categories(3, 12, 12);
    expect(killed.find((category) => category.label === 'K').checked).toBe(true);
  });
});

describe('arena geometry helpers', () => {
  it('round-trips printed-map cube coordinates through canvas pixels', () => {
    printedMapHexes(6).forEach((hex) => {
      const [x, y] = cubeToCart(hex);
      expect(cartToCube(x, y)).toEqual(hex);
    });
  });

  it('formats full and compact hex coordinate labels', () => {
    expect(hexHoverLabel({q: 0, r: -2, s: 2})).toBe('0,-2,2');
    expect(hexHoverLabel({q: 0, r: -2, s: 2}, {compact: true})).toBe('0,-2');
    expect(hexHoverLabel(null)).toBe('');
  });

  it('splits facing into front, flank, and rear hexsides', () => {
    expect(combatFrontage(0)).toEqual({front: [5, 0, 1], flank: [2, 4], rear: [3]});
    expect(combatFrontage(3)).toEqual({front: [2, 3, 4], flank: [5, 1], rear: [0]});
  });
});
