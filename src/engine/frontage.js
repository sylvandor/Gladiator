import {
  cubeDistance,
  cubeEquals,
  facingToward,
  neighborInDirection,
} from './hex.js';
import {holdsWeapon} from './possessions.js';

const normalizeFacing = (facing) => ((facing % 6) + 6) % 6;

export const isLivingCombatant = (gladiator) =>
  Boolean(gladiator)
  && gladiator.alive !== false
  && gladiator.position;

export const isCombatCapable = (gladiator) =>
  isLivingCombatant(gladiator)
  && gladiator.conscious !== false;

export const combatFrontHexes = (gladiator, range = 1) => {
  if (!gladiator?.position) {
    return [];
  }
  const facing = normalizeFacing(gladiator.facing ?? 0);
  const hexes = [];
  for (let distance = 1; distance <= range; distance += 1) {
    hexes.push(neighborInDirection(gladiator.position, (facing + 5) % 6, distance));
    hexes.push(neighborInDirection(gladiator.position, facing, distance));
    hexes.push(neighborInDirection(gladiator.position, (facing + 1) % 6, distance));
  }
  return hexes;
};

export const swordCombatFront = (gladiator) => combatFrontHexes(gladiator, 1);

export const isInCombatFront = (observer, target, range = 1) => {
  if (!observer?.position || !target?.position) {
    return false;
  }
  if (cubeEquals(observer.position, target.position)) {
    return false;
  }
  const distance = cubeDistance(observer.position, target.position);
  if (distance < 1 || distance > range) {
    return false;
  }
  return combatFrontHexes(observer, range).some((hex) => cubeEquals(hex, target.position));
};

export const attackRangeFor = (gladiator) => (gladiator?.type === 'retiarius' ? 2 : 1);

export const canAttackTarget = (attacker, defender) => {
  if (!isCombatCapable(attacker) || !isLivingCombatant(defender)) {
    return false;
  }
  if (attacker.posture === 'prone') {
    return false;
  }
  if (attacker.ensnared) {
    return false;
  }
  if (!holdsWeapon(attacker)) {
    return false;
  }
  return isInCombatFront(attacker, defender, attackRangeFor(attacker));
};

export const engagementBetween = (left, right) => {
  if (!isLivingCombatant(left) || !isLivingCombatant(right)) {
    return null;
  }
  if (!isCombatCapable(left) && !isCombatCapable(right)) {
    return null;
  }
  if (!left.position || !right.position || cubeEquals(left.position, right.position)) {
    return null;
  }
  if (cubeDistance(left.position, right.position) !== 1) {
    return null;
  }

  const leftHasRight = isInCombatFront(left, right, 1);
  const rightHasLeft = isInCombatFront(right, left, 1);
  if (!leftHasRight && !rightHasLeft) {
    return {
      engaged: false,
      reason: '8.11',
      leftHasRight,
      rightHasLeft,
    };
  }

  return {
    engaged: true,
    leftHasRight,
    rightHasLeft,
    bothInFront: leftHasRight && rightHasLeft,
    rule: leftHasRight && rightHasLeft ? '8.13' : '8.12',
  };
};

export const detectEngagements = (state) => {
  const gladiators = (state.gladiators ?? []).filter(isLivingCombatant);
  const engagements = [];

  for (let i = 0; i < gladiators.length; i += 1) {
    for (let j = i + 1; j < gladiators.length; j += 1) {
      const left = gladiators[i];
      const right = gladiators[j];
      const relation = engagementBetween(left, right);
      if (!relation?.engaged) {
        continue;
      }
      engagements.push({
        id: [left.id, right.id].sort().join('-'),
        gladiatorIds: [left.id, right.id],
        ...relation,
      });
    }
  }

  return engagements;
};

export const applyCombatRotations = (state) => {
  const next = state;
  const engagements = detectEngagements(next);
  const rotations = [];

  engagements.forEach((engagement) => {
    const [leftId, rightId] = engagement.gladiatorIds;
    const left = next.gladiators.find((gladiator) => gladiator.id === leftId);
    const right = next.gladiators.find((gladiator) => gladiator.id === rightId);
    if (!left || !right) {
      return;
    }

    engagement.preRotationFacing = {
      [left.id]: left.facing,
      [right.id]: right.facing,
    };
    engagement.rotated = {
      [left.id]: false,
      [right.id]: false,
    };

    if (engagement.bothInFront) {
      return;
    }

    if (engagement.leftHasRight && !engagement.rightHasLeft && right.conscious !== false) {
      right.facing = facingToward(right.position, left.position);
      engagement.rotated[right.id] = true;
      rotations.push({
        gladiatorId: right.id,
        opponentId: left.id,
        facing: right.facing,
        rule: '8.12',
      });
    } else if (engagement.rightHasLeft && !engagement.leftHasRight && left.conscious !== false) {
      left.facing = facingToward(left.position, right.position);
      engagement.rotated[left.id] = true;
      rotations.push({
        gladiatorId: left.id,
        opponentId: right.id,
        facing: left.facing,
        rule: '8.12',
      });
    }
  });

  return {engagements, rotations};
};
