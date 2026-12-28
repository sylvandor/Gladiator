import {rollDice, rolld6} from './rng.js';
import {allocateDroppedItemId} from './droppedItems.js';
import {neighborInDirection} from './hex.js';
import {
  consumeHeldWeapon,
  holdsShield,
  weaponInUse,
  weaponIsHeld,
} from './possessions.js';

const spareWeaponHeld = (gladiator) => weaponIsHeld(gladiator?.spareWeapon);

export const holdsNet = (gladiator) =>
  Boolean(gladiator?.net?.held && !gladiator.net?.dropped);

export const isTrident = (gladiator) => weaponInUse(gladiator)?.kind === 'trident';

export const tridentAttackCf = (attacker, cf) => {
  if (!isTrident(attacker)) {
    return cf;
  }
  // 18.3 halves while the net is held. 18.7 grants full two-handed CF only
  // when the trident is the only weapon and neither net nor shield is possessed.
  if (!holdsNet(attacker) && !holdsShield(attacker) && !spareWeaponHeld(attacker)) {
    return cf;
  }
  const half = cf / 2;
  return half < 1 ? half : Math.floor(half);
};

const dropBrokenTrident = (state, attacker, rng) => {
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
  const usingSpare = !weaponIsHeld(attacker.weapon) || Boolean(attacker.weapon?.useless);
  const primaryIsTrident = attacker.weapon?.kind === 'trident' && weaponIsHeld(attacker.weapon) && !usingSpare;
  if (primaryIsTrident) {
    consumeHeldWeapon(attacker);
    if (!weaponIsHeld(attacker.weapon)) {
      attacker.weapon = {
        ...attacker.weapon,
        held: false,
        dropped: true,
        broken: true,
        damaged: true,
        recoveredThisPhase: false,
      };
    }
  } else if (weaponIsHeld(attacker.spareWeapon) && attacker.spareWeapon?.kind === 'trident') {
    attacker.spareWeapon = {
      ...attacker.spareWeapon,
      held: false,
      dropped: true,
      broken: true,
      damaged: true,
      recoveredThisPhase: false,
    };
  }
  state.log.push({
    type: 'itemDropped',
    kind: 'weapon',
    position,
    ownerId: attacker.id,
    directionRoll,
    distanceRoll,
    rule: '18.5 / 12.4',
  });
  return {directionRoll, distanceRoll, position};
};

export const resolveTridentBreakCheck = (state, {attacker, defender, rng}) => {
  const held = weaponInUse(attacker);
  if (!held || held.kind !== 'trident') {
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
  dropBrokenTrident(state, attacker, rng);
  const fragment = rolld6(rng);
  const useless = fragment >= 5;
  if (attacker.weapon?.kind === 'trident' && attacker.weapon?.dropped) {
    attacker.weapon = {
      ...attacker.weapon,
      held: false,
      dropped: true,
      broken: true,
      damaged: true,
      useless,
      recoveredThisPhase: false,
    };
  } else if (attacker.spareWeapon?.kind === 'trident' && attacker.spareWeapon?.dropped) {
    attacker.spareWeapon = {
      ...attacker.spareWeapon,
      held: false,
      dropped: true,
      broken: true,
      damaged: true,
      useless,
      recoveredThisPhase: false,
    };
  }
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
