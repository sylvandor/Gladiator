import {
  armor,
  characteristics,
  criticalHits,
  crt,
  movement,
  woundsAndStun,
} from '../data/index.js';

export const GLADIATOR_TYPES = ['light', 'medium', 'heavy', 'retiarius'];

export const COUNTER_IDS = {
  heavy: [1, 2, 3],
  medium: [4, 5, 6],
  light: [7, 8, 9],
  retiarius: [10, 11, 12],
};

export const parseArmorCode = (code) => {
  if (!code || code === '-') {
    return null;
  }

  const match = /^([ABC])(\d)?$/.exec(code);
  if (!match) {
    throw new Error(`Unknown armor code: ${code}`);
  }

  return {
    code,
    display: code,
    class: match[1],
    complete: match[2] === undefined,
    penetration: match[2] === undefined ? null : Number(match[2]),
    drm: armor.armorDrms[match[1]],
  };
};

export const armorTableForType = (type) => {
  if (type === 'retiarius') {
    return armor.tables.medium;
  }
  if (!armor.tables[type]) {
    throw new Error(`Unknown gladiator type: ${type}`);
  }
  return armor.tables[type];
};

export const lookupArmor = (type, roll) => {
  const row = armorTableForType(type)[String(roll)];
  if (!row) {
    throw new Error(`No armor row for ${type} roll ${roll}`);
  }

  const areas = {};
  row.areas.forEach((code, index) => {
    areas[index + 1] = parseArmorCode(code);
  });

  let shield = row.shield;
  if (type === 'retiarius') {
    shield = armor.retiarius.startingShield;
  }

  return {
    roll,
    areas,
    shield,
    helmet: Boolean(areas[1]),
  };
};

export const lookupCharacteristics = (first, second) => {
  const cell = characteristics.table[String(first)]?.[String(second)];
  if (!cell) {
    throw new Error(`No characteristics for dice ${first}, ${second}`);
  }
  return {...cell};
};

export const combatFactor = ({tr, st, ag}) => tr + st + ag;

export const netFactor = ({tr, ag}) => tr + ag;

export const moveAllowance = (type) => {
  const allowance = movement.allowancePhasesPerTurn[type];
  if (allowance === undefined) {
    throw new Error(`Unknown gladiator type: ${type}`);
  }
  return allowance;
};

const crtHitBonus = (result) => {
  if (result === 'H') {
    return 0;
  }
  const match = /^H\+(\d+)$/.exec(result);
  return match ? Number(match[1]) : null;
};

export const lookupCrt = (roll, column) => {
  if (column < 0 || column > 5) {
    throw new Error(`CRT column must be 0-5, got ${column}`);
  }

  // 8.52: a modified roll of 19+ continues past the printed table as H+8, H+9, ...
  if (roll > 18) {
    const printed = lookupCrt(18, column);
    const bonus = crtHitBonus(printed);
    if (bonus === null) {
      throw new Error(`Cannot extend CRT result ${printed} for roll ${roll}`);
    }
    const extra = roll - 18;
    const total = bonus + extra;
    return total === 0 ? 'H' : `H+${total}`;
  }

  const lookupRoll = roll < 3 ? 3 : roll;
  const row = crt.rows.find((entry) => {
    const minOk = entry.min === null || lookupRoll >= entry.min;
    const maxOk = entry.max === null || lookupRoll <= entry.max;
    return minOk && maxOk;
  });

  if (!row) {
    throw new Error(`No CRT row for roll ${roll}`);
  }

  return row.results[column];
};

export const lookupCriticalHit = (area, roll) => {
  const row = criticalHits.table[String(area)];
  if (!row) {
    throw new Error(`No critical-hit row for area ${area}`);
  }

  let index;
  if (roll <= 6) {
    index = 0;
  } else if (roll >= 14) {
    index = 8;
  } else {
    index = roll - 6;
  }

  return row[index];
};

export const lookupWoundStun = (roll) => {
  const row = woundsAndStun.rows.find((entry) => {
    const minOk = entry.min === null || roll >= entry.min;
    const maxOk = entry.max === null || roll <= entry.max;
    return minOk && maxOk;
  });

  if (!row) {
    throw new Error(`No wound/stun row for roll ${roll}`);
  }

  return row;
};
