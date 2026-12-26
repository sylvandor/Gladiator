import {characteristics as characteristicsTable} from '../../../src/data/index.js';
import {combatFactor, netFactor} from '../../../src/engine/tables.js';

class Traits {
  constructor(tr, st, ag, con, w) {
    this.tr = tr;
    this.st = st;
    this.ag = ag;
    this.con = con;
    this.w = w;
  }
}

export {combatFactor, netFactor};

export const TRAITS = Object.fromEntries(
  Object.entries(characteristicsTable.table).map(([first, row]) => [
    Number(first),
    Object.fromEntries(
      Object.entries(row).map(([second, cell]) => [
        Number(second),
        new Traits(cell.tr, cell.st, cell.ag, cell.con, cell.w),
      ]),
    ),
  ]),
);
