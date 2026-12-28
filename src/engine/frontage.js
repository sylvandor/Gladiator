import {
  cube,
  cubeDistance,
  cubeEquals,
  facingToward,
  neighborInDirection,
} from './hex.js';
import {areEnemies} from './teams.js';
import {diagramPositionalAdvantage} from './positional.js';
import {heldWeaponItem, holdsWeapon} from './possessions.js';

const normalizeFacing = (facing) => ((facing % 6) + 6) % 6;

export const holdsNet = (gladiator) =>
  Boolean(gladiator?.net?.held && !gladiator.net?.dropped);

export const tridentRangeFor = (gladiator) => {
  if (!holdsWeapon(gladiator)) {
    return 1;
  }
  const weapon = heldWeaponItem(gladiator);
  if (weapon?.kind === 'trident') {
    if (weapon?.useless) {
      return 1;
    }
    if (weapon?.broken || weapon?.damaged) {
      return 1;
    }
    return 2;
  }
  return 1;
};

export const attackRangeFor = (gladiator) => {
  if (heldWeaponItem(gladiator)?.kind === 'trident' || gladiator?.type === 'retiarius') {
    return tridentRangeFor(gladiator);
  }
  return 1;
};

export const netTossRange = () => 3;

export const netSwingRange = () => 2;

export const isLivingCombatant = (gladiator) =>
  Boolean(gladiator)
  && gladiator.alive !== false
  && !gladiator.leftArena
  && !gladiator.appealSitOut
  && gladiator.position;

export const isCombatCapable = (gladiator) =>
  isLivingCombatant(gladiator)
  && gladiator.conscious !== false;

const stepHex = (hex, facing) => neighborInDirection(hex, facing, 1);

// 5.2 / 17.3: range 1 = 3 hexes, range 2 = 8, range 3 = 15 (the Retiarius net-toss fan).
export const combatFrontHexes = (gladiator, range = 1) => {
  if (!gladiator?.position) {
    return [];
  }
  const facing = normalizeFacing(gladiator.facing ?? 0);
  const hexes = [];
  for (let distance = 1; distance <= range; distance += 1) {
    let current = neighborInDirection(gladiator.position, (facing + 5) % 6, distance);
    hexes.push(cube(current.q, current.r, current.s));
    for (let step = 0; step < distance; step += 1) {
      current = stepHex(current, (facing + 1) % 6);
      hexes.push(cube(current.q, current.r, current.s));
    }
    for (let step = 0; step < distance; step += 1) {
      current = stepHex(current, (facing + 2) % 6);
      hexes.push(cube(current.q, current.r, current.s));
    }
  }
  return hexes;
};

const rotateCubeRight = ({q, r, s}) => cube(-r, -s, -q);

const relativeToFacingZero = (origin, hex, facing) => {
  let relative = cube(hex.q - origin.q, hex.r - origin.r, hex.s - origin.s);
  for (let step = 0; step < normalizeFacing(facing); step += 1) {
    relative = rotateCubeRight(relative);
  }
  return relative;
};

export const netSwingHexesLeftToRight = (gladiator) => {
  const hexes = combatFrontHexes(gladiator, 2);
  if (!gladiator?.position) {
    return hexes;
  }
  return hexes.slice().sort((left, right) => {
    const leftRel = relativeToFacingZero(gladiator.position, left, gladiator.facing ?? 0);
    const rightRel = relativeToFacingZero(gladiator.position, right, gladiator.facing ?? 0);
    if (leftRel.q !== rightRel.q) {
      return leftRel.q - rightRel.q;
    }
    return cubeDistance(gladiator.position, left) - cubeDistance(gladiator.position, right);
  });
};

export const layNetHex = (gladiator, layNumber) => {
  const facing = normalizeFacing(gladiator.facing ?? 0);
  if (layNumber === 1) {
    return neighborInDirection(gladiator.position, (facing + 5) % 6, 1);
  }
  if (layNumber === 3) {
    return neighborInDirection(gladiator.position, (facing + 1) % 6, 1);
  }
  return neighborInDirection(gladiator.position, facing, 1);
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

export const canAttackTarget = (attacker, defender) => {
  if (!isCombatCapable(attacker) || !isLivingCombatant(defender)) {
    return false;
  }
  if (attacker.posture === 'prone') {
    return false;
  }
  if (attacker.ensnared || attacker.cannotAttackThisPhase) {
    return false;
  }
  if (!holdsWeapon(attacker)) {
    return false;
  }
  if (!isInCombatFront(attacker, defender, attackRangeFor(attacker))) {
    return false;
  }
  // 18.4: a sword fighter cannot attack a Retiarius who is attacking from two hexes,
  // unless the defender also has a multi-hex weapon.
  const distance = cubeDistance(attacker.position, defender.position);
  if (
    distance > 1
    && attackRangeFor(attacker) < distance
  ) {
    return false;
  }
  if (
    distance > 1
    && attackRangeFor(defender) >= distance
    && attackRangeFor(attacker) < 2
  ) {
    return false;
  }
  return true;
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
  const distance = cubeDistance(left.position, right.position);
  const maxRange = Math.max(attackRangeFor(left), attackRangeFor(right), 1);
  if (distance < 1 || distance > maxRange) {
    return null;
  }

  const leftSees = isInCombatFront(left, right, distance === 1 ? Math.max(1, attackRangeFor(left)) : attackRangeFor(left));
  const rightSees = isInCombatFront(right, left, distance === 1 ? Math.max(1, attackRangeFor(right)) : attackRangeFor(right));
  if (!leftSees && !rightSees) {
    return {
      engaged: false,
      reason: '8.11',
      leftHasRight: leftSees,
      rightHasLeft: rightSees,
    };
  }

  return {
    engaged: true,
    leftHasRight: leftSees,
    rightHasLeft: rightSees,
    bothInFront: leftSees && rightSees,
    rule: leftSees && rightSees ? '8.13' : '8.12',
    range: distance,
  };
};

export const detectEngagements = (state) => {
  const gladiators = (state.gladiators ?? []).filter(isLivingCombatant);
  const engagements = [];

  for (let i = 0; i < gladiators.length; i += 1) {
    for (let j = i + 1; j < gladiators.length; j += 1) {
      const left = gladiators[i];
      const right = gladiators[j];
      if (!areEnemies(state, left, right)) {
        continue;
      }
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

const adjacentAdversaries = (state, gladiator) =>
  (state.gladiators ?? []).filter((other) =>
    isLivingCombatant(other)
    && areEnemies(state, gladiator, other)
    && cubeDistance(gladiator.position, other.position) === 1,
  );

export const chooseMultiOpponentFacing = (gladiator, adversaries) => {
  let best = {
    facing: gladiator.facing ?? 0,
    inFront: -1,
    combinedPa: Infinity,
  };

  for (let facing = 0; facing < 6; facing += 1) {
    const posed = {...gladiator, facing};
    const inFront = adversaries.filter((other) => isInCombatFront(posed, other, 1)).length;
    const combinedPa = adversaries.reduce((sum, other) => {
      const diagram = diagramPositionalAdvantage(other, posed);
      return sum + (diagram.bonus ?? 0);
    }, 0);
    if (
      inFront > best.inFront
      || (inFront === best.inFront && combinedPa < best.combinedPa)
      || (inFront === best.inFront && combinedPa === best.combinedPa && facing === (gladiator.facing ?? 0))
    ) {
      best = {facing, inFront, combinedPa};
    }
  }

  return best;
};

export const applyMultiOpponentPivots = (state) => {
  const pivots = [];
  (state.gladiators ?? []).filter(isCombatCapable).forEach((gladiator) => {
    const adversaries = adjacentAdversaries(state, gladiator);
    const threatening = (state.gladiators ?? []).filter((other) =>
      isLivingCombatant(other)
      && areEnemies(state, gladiator, other)
      && isInCombatFront(other, gladiator, attackRangeFor(other)),
    );
    // 20.1: pivot only if this gladiator is in more than one opponent's combat front.
    if (threatening.length < 2) {
      return;
    }
    const choice = chooseMultiOpponentFacing(gladiator, adversaries);
    if (choice.facing !== gladiator.facing) {
      pivots.push({
        gladiatorId: gladiator.id,
        fromFacing: gladiator.facing,
        facing: choice.facing,
        inFront: choice.inFront,
        combinedPa: choice.combinedPa,
        rule: '20.1',
      });
      gladiator.facing = choice.facing;
    } else {
      pivots.push({
        gladiatorId: gladiator.id,
        fromFacing: gladiator.facing,
        facing: gladiator.facing,
        inFront: choice.inFront,
        combinedPa: choice.combinedPa,
        rule: '20.1',
      });
    }
  });
  return pivots;
};

export const applyCombatRotations = (state) => {
  const next = state;
  const pivots = applyMultiOpponentPivots(next);
  const pivotedIds = new Set(pivots.map((entry) => entry.gladiatorId));
  const engagements = detectEngagements(next);
  const rotations = [...pivots];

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
      if (!pivotedIds.has(right.id)) {
        right.facing = facingToward(right.position, left.position);
        engagement.rotated[right.id] = true;
        rotations.push({
          gladiatorId: right.id,
          opponentId: left.id,
          facing: right.facing,
          rule: '8.12',
        });
      }
    } else if (engagement.rightHasLeft && !engagement.leftHasRight && left.conscious !== false) {
      if (!pivotedIds.has(left.id)) {
        left.facing = facingToward(left.position, right.position);
        engagement.rotated[left.id] = true;
        rotations.push({
          gladiatorId: left.id,
          opponentId: right.id,
          facing: left.facing,
          rule: '8.12',
        });
      }
    }
  });

  return {engagements, rotations};
};
