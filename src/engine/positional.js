import {positionalAdvantage} from '../data/index.js';
import {cube, cubeDistance, cubeEquals, cubeSubtract} from './hex.js';

const cellKey = (hex) => `${hex.q},${hex.r},${hex.s}`;

const diagramByOffset = new Map(
  (positionalAdvantage.diagram.cells ?? []).map((cell) => [cellKey(cell), cell]),
);

export const rotateCubeTowardFacingZero = (offset, facing) => {
  let current = cube(offset.q, offset.r, offset.s);
  const steps = ((facing % 6) + 6) % 6;
  for (let i = 0; i < steps; i += 1) {
    current = cube(-current.s, -current.q, -current.r);
  }
  return current;
};

const swapHandedBonus = (bonus) => {
  if (bonus === 1) {
    return 2;
  }
  if (bonus === 2) {
    return 1;
  }
  if (bonus === 3) {
    return 4;
  }
  if (bonus === 4) {
    return 3;
  }
  return bonus;
};

export const diagramBonusForOffset = (offset, {leftHanded = false} = {}) => {
  const cell = diagramByOffset.get(cellKey(offset));
  if (!cell) {
    return null;
  }
  return {
    ...cell,
    bonus: leftHanded ? swapHandedBonus(cell.bonus) : cell.bonus,
  };
};

export const diagramPositionalAdvantage = (attacker, defender) => {
  if (!attacker?.position || !defender?.position || cubeEquals(attacker.position, defender.position)) {
    return {
      bonus: 0,
      range: null,
      adjacent: false,
      offset: null,
      verified: Boolean(positionalAdvantage.diagram?.verified),
    };
  }

  const worldOffset = cubeSubtract(attacker.position, defender.position);
  const relative = rotateCubeTowardFacingZero(worldOffset, defender.facing ?? 0);
  const cell = diagramBonusForOffset(relative, {leftHanded: defender.handedness === 'left'});
  if (!cell) {
    return {
      bonus: 0,
      range: cubeDistance(attacker.position, defender.position),
      adjacent: cubeDistance(attacker.position, defender.position) === 1,
      offset: relative,
      verified: Boolean(positionalAdvantage.diagram?.verified),
    };
  }

  return {
    bonus: cell.bonus,
    range: cell.range,
    adjacent: cell.adjacent,
    offset: relative,
    verified: true,
  };
};

export const cumulativePositionalAdvantage = (defender, {stumbling = false, rolling = false} = {}) => {
  let total = 0;
  const parts = [];
  const isStumbling = stumbling || defender?.stumbling || defender?.mustStumble;
  const isProne = defender?.posture === 'prone' || rolling || defender?.rolling;
  const isEnsnared = Boolean(defender?.ensnared);

  if (isStumbling && !isProne) {
    const value = positionalAdvantage.cumulative['8.21_stumble'];
    total += value;
    parts.push({rule: '8.21', bonus: value, reason: 'stumble'});
  }
  if (isProne) {
    const value = positionalAdvantage.cumulative['8.22_prone'];
    total += value;
    parts.push({rule: '8.22', bonus: value, reason: 'prone'});
  }
  if (isEnsnared) {
    const value = positionalAdvantage.cumulative['8.23_ensnared'];
    total += value;
    parts.push({rule: '8.23', bonus: value, reason: 'ensnared'});
  }

  return {total, parts};
};

export const positionalAdvantageForAttack = (attacker, defender, options = {}) => {
  const rotated = Boolean(options.attackerRotated);
  if (rotated) {
    return {
      total: 0,
      diagram: 0,
      cumulative: 0,
      eligible: false,
      reason: '8.12 rotated gladiator receives no positional attack bonus',
      parts: [],
    };
  }

  const diagram = diagramPositionalAdvantage(attacker, {
    ...defender,
    facing: options.defenderFacing ?? defender.facing,
  });
  const cumulative = cumulativePositionalAdvantage(defender, options);
  return {
    total: diagram.bonus + cumulative.total,
    diagram: diagram.bonus,
    cumulative: cumulative.total,
    eligible: true,
    diagramDetail: diagram,
    parts: [
      {rule: '8.2', bonus: diagram.bonus, reason: 'diagram'},
      ...cumulative.parts,
    ],
  };
};

export const allDiagramCells = () => positionalAdvantage.diagram.cells.map((cell) => ({...cell}));
