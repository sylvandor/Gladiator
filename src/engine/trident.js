import {rollDice, rolld6} from './rng.js';
import {allocateDroppedItemId} from './droppedItems.js';
import {neighborInDirection} from './hex.js';

export const holdsNet = (gladiator) =>
  Boolean(gladiator?.net?.held && !gladiator.net?.dropped);

export const isTrident = (gladiator) => gladiator?.weapon?.kind === 'trident';

const holdsShield = (gladiator) =>
  Boolean(gladiator?.shield?.present && !gladiator.shield?.dropped);

export const tridentAttackCf = (attacker, cf) => {
  if (!isTrident(attacker)) {
    return cf;
  }
  // 18.3 halves while the net is held. 18.7 grants full two-handed CF only
  // when the Retiarius possesses neither net nor shield.
  if (!holdsNet(attacker) && !holdsShield(attacker)) {
    return cf;
  }
  const half = cf / 2;
  return half < 1 ? half : Math.floor(half);
};

export const resolveTridentBreakCheck = (state, {attacker, defender, rng}) => {
  if (!isTrident(attacker) || !attacker.weapon?.held) {
    return null;
  }
  const rolls = rollDice(2, rng);
  const dice = rolls[0] + rolls[1];
  const strength = defender.characteristics?.st ?? 0;
  const total = dice + strength;
  const broken = total >= 12;
  const detail = {
    type: 'tridentBreakChecked',
    attackerId: attacker.id,
    defenderId: defender.id,
    rolls,
    dice,
    strength,
    total,
    broken,
    rule: '18.5',
  };
  state.log = [...(state.log ?? []), detail];
  if (!broken) {
    return detail;
  }
  const directionRoll = rolld6(rng);
  const distanceRoll = rolld6(rng);
  const distance = distanceRoll - 1;
  const facing = ((attacker.facing + (directionRoll - 1)) % 6 + 6) % 6;
  const position = distance <= 0
    ? {...attacker.position}
    : neighborInDirection(attacker.position, facing, distance);
  state.droppedItems = state.droppedItems ?? [];
  state.droppedItems.push({
    id: allocateDroppedItemId(state),
    kind: 'weapon',
    weaponKind: 'trident',
    position,
    ownerId: attacker.id,
    broken: true,
    damaged: true,
  });
  attacker.weapon = {...attacker.weapon, held: false, dropped: true};
  state.log.push({
    type: 'itemDropped',
    kind: 'weapon',
    position,
    ownerId: attacker.id,
    directionRoll,
    distanceRoll,
    rule: '18.5 / 12.4',
  });
  const fragment = rolld6(rng);
  const useless = fragment >= 5;
  attacker.weapon = {
    ...attacker.weapon,
    held: false,
    dropped: true,
    broken: true,
    damaged: true,
    useless,
    recoveredThisPhase: false,
  };
  const dropped = [...(state.droppedItems ?? [])].reverse().find((item) =>
    item.kind === 'weapon' && item.ownerId === attacker.id,
  );
  if (dropped) {
    dropped.broken = true;
    dropped.damaged = true;
    dropped.useless = useless;
    dropped.weaponKind = 'trident';
    dropped.range = useless ? 0 : 1;
  }
  const fragmentDetail = {
    type: 'tridentFragmentResolved',
    attackerId: attacker.id,
    die: fragment,
    useless,
    usableRange: useless ? 0 : 1,
    rule: '18.6',
  };
  state.log.push(fragmentDetail);
  return {...detail, fragment: fragmentDetail};
};
