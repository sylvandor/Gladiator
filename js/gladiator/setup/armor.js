import {armor as armorTable} from '../../../src/data/index.js';
import {parseArmorCode} from '../../../src/engine/tables.js';

const piece = (code) => parseArmorCode(code);

const SHIELD = {
  large: {},
  small: {},
};

class ArmorSet {
  constructor(head, chest, groin, arms, legs, shield) {
    this.head = head;
    this.chest = chest;
    this.groin = groin;
    this.arms = arms;
    this.legs = legs;
    this.shield = shield;
  }
}

const tableFromJson = (type) =>
  Object.fromEntries(
    Object.entries(armorTable.tables[type]).map(([roll, row]) => [
      Number(roll),
      new ArmorSet(
        piece(row.areas[0]),
        piece(row.areas[1]),
        piece(row.areas[2]),
        piece(row.areas[3]),
        piece(row.areas[4]),
        SHIELD[row.shield],
      ),
    ]),
  );

export const LIGHT = tableFromJson('light');
export const MEDIUM = tableFromJson('medium');
export const HEAVY = tableFromJson('heavy');
