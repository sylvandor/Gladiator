import {cubeDistance, cubeEquals, neighborInDirection} from './hex.js';
import {parseOrder} from './orders.js';
import {positionalAdvantageForAttack} from './positional.js';
import {createSeededRng, rollDice, rolld6} from './rng.js';
import {lookupCrt, lookupWoundStun} from './tables.js';
import {applyCrtDamage, availableCf, evaluateMatchEnd, finishMatch} from './damage.js';
import {allocateDroppedItemId, removeDroppedItem} from './droppedItems.js';
import {applyCombatCfLoss, prepareCombatSequence} from './combat.js';
import {
  clearGladiatorRecoveredWeaponFlags,
  consumeHeldShield,
  consumeHeldWeapon,
  heldShieldItem,
  heldWeaponItem,
  holdsShield,
  holdsWeapon,
  shieldIsHeld,
  weaponIsHeld,
} from './possessions.js';
import {areEnemies} from './teams.js';
import {assertMomentOfTruthResolved} from './missus.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

const rngFromState = (state) => {
  const rng = createSeededRng(state.seed ?? 0);
  if (state.rngState != null) {
    rng.setState(state.rngState);
  }
  return rng;
};

const findGladiator = (state, id) => state.gladiators.find((gladiator) => gladiator.id === id);

const executedNotation = (state, gladiatorId) =>
  state.executed?.[gladiatorId]?.[state.phase]?.notation
  ?? state.executed?.[gladiatorId]?.[String(state.phase)]?.notation
  ?? '';

const cloneHex = (hex) => (hex ? {q: hex.q, r: hex.r, s: hex.s} : null);

export {holdsShield, holdsWeapon};

export const handsInUse = (gladiator) => {
  let count = 0;
  if (weaponIsHeld(gladiator.weapon)) {
    count += 1;
  }
  if (weaponIsHeld(gladiator.spareWeapon)) {
    count += 1;
  }
  if (shieldIsHeld(gladiator.shield)) {
    count += 1;
  }
  if (shieldIsHeld(gladiator.spareShield)) {
    count += 1;
  }
  if (gladiator.net?.held && !gladiator.net?.dropped) {
    count += 1;
  }
  return count;
};

const nextItemId = (state) => allocateDroppedItemId(state);

export const dropHeldItem = (state, gladiator, kind, rng, rule) => {
  if (kind === 'weapon' && !holdsWeapon(gladiator)) {
    return null;
  }
  if (kind === 'shield' && !holdsShield(gladiator)) {
    return null;
  }
  if (kind === 'net' && !(gladiator.net?.held && !gladiator.net?.dropped)) {
    return null;
  }
  const directionRoll = rolld6(rng);
  const distanceRoll = rolld6(rng);
  const distance = distanceRoll - 1;
  const facing = ((gladiator.facing + (directionRoll - 1)) % 6 + 6) % 6;
  const position = distance <= 0
    ? cloneHex(gladiator.position)
    : neighborInDirection(gladiator.position, facing, distance);
  state.droppedItems = state.droppedItems ?? [];
  const heldWeapon = heldWeaponItem(gladiator);
  const heldShield = heldShieldItem(gladiator);
  const item = {
    id: nextItemId(state),
    kind,
    position,
    ownerId: gladiator.id,
    ...droppedItemProperties(
      {
        ...gladiator,
        weapon: heldWeapon ?? gladiator.weapon,
        shield: heldShield ?? gladiator.shield,
      },
      kind,
    ),
  };
  state.droppedItems.push(item);
  if (kind === 'weapon') {
    consumeHeldWeapon(gladiator);
  }
  if (kind === 'shield') {
    consumeHeldShield(gladiator);
  }
  if (kind === 'net') {
    gladiator.net = {...gladiator.net, held: false, dropped: true};
  }
  const entry = {
    type: 'itemDropped',
    kind,
    position,
    ownerId: gladiator.id,
    directionRoll,
    distanceRoll,
    rule,
  };
  state.log = [...(state.log ?? []), entry];
  return entry;
};

const kickDirectionFacing = (gladiator, kickNumber) =>
  ((gladiator.facing + (Number(kickNumber) - 1)) % 6 + 6) % 6;

const itemInHex = (state, hex) =>
  (state.droppedItems ?? []).find((item) => cubeEquals(item.position, hex)) ?? null;

const opponentRelativeToItem = (state, recoverer, item) => {
  const opponents = (state.gladiators ?? []).filter((gladiator) =>
    gladiator.id !== recoverer.id
    && areEnemies(state, recoverer, gladiator)
    && gladiator.alive !== false
    && !gladiator.leftArena
    && !gladiator.appealSitOut
    && gladiator.position,
  );
  const inHex = opponents.some((gladiator) => cubeEquals(gladiator.position, item.position));
  const adjacent = opponents.some((gladiator) => cubeDistance(gladiator.position, item.position) === 1);
  return {inHex, adjacent};
};

export const recoveryModifiers = (state, gladiator, item, context = {}) => {
  const modifiers = [];
  const push = (drm, reason) => {
    if (drm) {
      modifiers.push({drm, reason});
    }
  };
  const opponent = context.opponentStatus ?? opponentRelativeToItem(state, gladiator, item);
  if (opponent.inHex) {
    push(3, 'opponent in hex with item');
  } else if (opponent.adjacent) {
    push(2, 'opponent adjacent to item');
  }
  const recoverHex = context.recoverHex ?? gladiator.position;
  if (cubeDistance(recoverHex, item.position) === 1) {
    push(1, 'item in adjacent hex');
  }
  if (context.leftHex) {
    push(1, 'moving out of starting hex');
  }
  if (context.quick) {
    push(1, 'Quick (Q) move');
  }
  if (context.charge) {
    push(2, 'Charge');
  }
  if (context.stumble) {
    push(4, 'Stumble');
  }
  if (context.collided) {
    push(4, 'collided before recovery');
  }
  if (gladiator.ensnared) {
    push(6, 'ensnared');
  }
  push(gladiator.stun ?? 0, 'stun factors');
  if (gladiator.type === 'heavy') {
    push(1, 'heavy');
  }
  if (gladiator.type === 'light') {
    push(-1, 'light');
  }
  if (gladiator.posture === 'kneeling') {
    push(-2, 'kneeling');
  }
  if (item.kind === 'net') {
    push(-3, 'net');
  }
  if (context.recoverMove && !context.collided) {
    push(-6, 'R recover move');
  }
  push(-(gladiator.characteristics?.ag ?? 0), 'agility');
  return modifiers;
};

const droppedItemProperties = (gladiator, kind) => {
  if (kind === 'weapon') {
    return {
      weaponKind: gladiator.weapon?.kind ?? 'sword',
      damaged: Boolean(gladiator.weapon?.damaged),
      broken: Boolean(gladiator.weapon?.broken),
      useless: Boolean(gladiator.weapon?.useless),
      ruined: false,
    };
  }
  if (kind === 'shield') {
    return {
      ruined: Boolean(gladiator.shield?.ruined),
      shieldSize: gladiator.shield?.size ?? null,
      shieldIntegrity: gladiator.shield?.integrity ?? 0,
      shieldChecked: gladiator.shield?.checked ?? 0,
    };
  }
  return {ruined: false};
};

const recoveredWeapon = (gladiator, item) => ({
  kind: item.weaponKind ?? gladiator.weapon?.kind ?? 'sword',
  held: true,
  dropped: false,
  recoveredThisPhase: true,
  damaged: Boolean(item.damaged || item.broken),
  broken: Boolean(item.broken),
  useless: Boolean(item.useless),
});

const recoveredShield = (gladiator, item) => ({
  ...(gladiator.shield ?? {}),
  size: item.shieldSize ?? gladiator.shield?.size ?? 'small',
  present: true,
  dropped: false,
  ruined: Boolean(item.ruined),
  integrity: item.shieldIntegrity ?? gladiator.shield?.integrity ?? 0,
  checked: item.shieldChecked ?? gladiator.shield?.checked ?? 0,
});

const grantRecoveredItem = (gladiator, item) => {
  if (item.kind === 'weapon') {
    if (weaponIsHeld(gladiator.weapon)) {
      gladiator.spareWeapon = recoveredWeapon(gladiator, item);
    } else {
      gladiator.weapon = recoveredWeapon(gladiator, item);
    }
  }
  if (item.kind === 'shield') {
    if (shieldIsHeld(gladiator.shield)) {
      gladiator.spareShield = recoveredShield(gladiator, item);
    } else {
      gladiator.shield = recoveredShield(gladiator, item);
    }
  }
  if (item.kind === 'net') {
    const recoveredOwnNet = Boolean(item.ownerId) && item.ownerId === gladiator.id;
    gladiator.net = {
      held: true,
      dropped: false,
      grabbed: recoveredOwnNet ? false : Boolean(item.grabbed),
    };
    if (!recoveredOwnNet && item.ownerId) {
      gladiator.net.ownerId = item.ownerId;
    }
  }
};

export const attemptRecovery = (state, gladiator, item, rng, context = {}) => {
  if (!item || handsInUse(gladiator) >= 2) {
    return {attempted: false, recovered: false, reason: 'no free hand or item'};
  }
  if (gladiator.type === 'retiarius' && item.kind === 'shield' && gladiator.net?.held) {
    return {attempted: false, recovered: false, reason: 'Retiarius holding net cannot pick up a shield (12.6)'};
  }
  const recoverHex = context.recoverHex ?? gladiator.position;
  const distance = cubeDistance(recoverHex, item.position);
  if (distance > 1) {
    return {attempted: false, recovered: false, reason: 'item not in current or adjacent hex'};
  }
  const modifiers = recoveryModifiers(state, gladiator, item, context);
  const drmTotal = modifiers.reduce((sum, entry) => sum + entry.drm, 0);
  const die = rolld6(rng);
  const total = die + drmTotal;
  const recovered = total <= 0;
  gladiator.attemptedRecoveryThisPhase = true;
  if (recovered) {
    removeDroppedItem(state, item);
    grantRecoveredItem(gladiator, item);
  }
  const entry = {
    type: 'itemRecoveryAttempted',
    gladiatorId: gladiator.id,
    itemId: item.id,
    kind: item.kind,
    die,
    drmTotal,
    modifiers,
    total,
    recovered,
    rule: '12.61',
  };
  state.log = [...(state.log ?? []), entry];
  return entry;
};

const nearestRecoverable = (state, gladiator) => {
  const items = (state.droppedItems ?? []).filter((item) =>
    item.position && gladiator.position && cubeDistance(item.position, gladiator.position) <= 1,
  );
  items.sort((a, b) => cubeDistance(a.position, gladiator.position) - cubeDistance(b.position, gladiator.position));
  return items[0] ?? null;
};

export const resolveKicks = (state, rng) => {
  const results = [];
  (state.pending?.kicks ?? []).forEach((kick) => {
    const gladiator = findGladiator(state, kick.gladiatorId);
    if (!gladiator || gladiator.alive === false) {
      return;
    }
    const hex = kick.hex ?? gladiator.position;
    const item = itemInHex(state, hex);
    if (item?.noKick || item?.grabbed) {
      const blocked = {
        type: 'itemKickResolved',
        gladiatorId: gladiator.id,
        itemId: item.id,
        missed: true,
        reason: 'grabbed nets may not be kicked',
        rule: '17.6',
      };
      state.log.push(blocked);
      results.push(blocked);
      return;
    }
    if (!item) {
      const miss = {
        type: 'itemKickResolved',
        gladiatorId: gladiator.id,
        missed: true,
        reason: 'no item in kick hex',
        rule: '12.7',
      };
      state.log.push(miss);
      results.push(miss);
      return;
    }
    const written = kick.writtenActions ?? 2;
    const die = rolld6(rng);
    const total = die - written;
    const succeeded = total > 0;
    if (succeeded) {
      const facing = kickDirectionFacing(
        {facing: kick.facing ?? gladiator.facing},
        kick.direction,
      );
      item.position = neighborInDirection(item.position, facing, total);
    }
    const entry = {
      type: 'itemKickResolved',
      gladiatorId: gladiator.id,
      itemId: item.id,
      kind: item.kind,
      die,
      writtenActions: written,
      total,
      succeeded,
      position: cloneHex(item.position),
      rule: '12.71 / 12.72',
    };
    state.log.push(entry);
    results.push(entry);
  });
  return results;
};

const itemNearHex = (state, hex) =>
  (state.droppedItems ?? []).find((item) =>
    item.position && hex && cubeDistance(item.position, hex) <= 1,
  ) ?? null;

export const itemsReachableOnPath = (state, path = []) => {
  const seen = new Set();
  const items = [];
  (path ?? []).forEach((hex) => {
    (state.droppedItems ?? []).forEach((item) => {
      if (!item?.id || seen.has(item.id) || !item.position || !hex) {
        return;
      }
      if (cubeDistance(item.position, hex) <= 1) {
        seen.add(item.id);
        items.push(item);
      }
    });
  });
  return items;
};

export const choosePreferredRecoveryItem = (gladiator, items = []) => {
  const ranked = (items ?? []).slice().sort((left, right) => {
    const score = (item) => {
      let value = 0;
      if (item.kind === 'weapon' && !holdsWeapon(gladiator)) {
        value += 8;
      }
      if (item.kind === 'shield' && !holdsShield(gladiator)) {
        value += 6;
      }
      if (item.kind === 'net' && !(gladiator.net?.held && !gladiator.net?.dropped)) {
        value += 7;
      }
      if (item.ownerId && item.ownerId === gladiator.id) {
        value += 3;
      }
      value -= cubeDistance(gladiator.position, item.position);
      return value;
    };
    return score(right) - score(left) || String(left.id).localeCompare(String(right.id));
  });
  return ranked[0] ?? null;
};

const opponentStatusForRecovery = (state, recoverer, item, traces, fromLastHex) => {
  const opponents = (state.gladiators ?? []).filter((gladiator) =>
    gladiator.id !== recoverer.id
    && areEnemies(state, recoverer, gladiator)
    && gladiator.alive !== false
    && !gladiator.leftArena
    && !gladiator.appealSitOut,
  );
  const positionsFor = (opponent) => {
    const trace = traces.find((entry) => entry.gladiatorId === opponent.id);
    if (fromLastHex || !trace) {
      return [opponent.position].filter(Boolean);
    }
    return [...(trace.path ?? []), trace.start, trace.end, opponent.position].filter(Boolean);
  };
  const inHex = opponents.some((opponent) =>
    positionsFor(opponent).some((hex) => cubeEquals(hex, item.position)),
  );
  const adjacent = opponents.some((opponent) =>
    positionsFor(opponent).some((hex) => cubeDistance(hex, item.position) === 1),
  );
  return {inHex, adjacent};
};

const wantsRecovery = (state, gladiator, executed, order) => {
  if (order.family === 'R') {
    return true;
  }
  if (executed?.recover) {
    return true;
  }
  const plotted = state.plots?.[gladiator.id]?.[state.phase]
    ?? state.plots?.[gladiator.id]?.[String(state.phase)];
  return Boolean(plotted?.recover);
};

const chooseRecoveryOnPath = (state, path, recoverItemId = null) => {
  if (recoverItemId) {
    const item = (state.droppedItems ?? []).find((entry) => entry.id === recoverItemId) ?? null;
    if (!item) {
      return null;
    }
    let chosen = null;
    path.forEach((hex) => {
      if (!hex || cubeDistance(hex, item.position) > 1) {
        return;
      }
      const distance = cubeDistance(hex, item.position);
      if (!chosen || distance < chosen.distance) {
        chosen = {item, recoverHex: hex, distance};
      }
    });
    return chosen;
  }
  let chosen = null;
  path.forEach((hex) => {
    const item = itemNearHex(state, hex);
    if (!item) {
      return;
    }
    const distance = cubeDistance(hex, item.position);
    if (
      !chosen
      || distance < chosen.distance
      || (distance === chosen.distance)
    ) {
      chosen = {item, recoverHex: hex, distance};
    }
  });
  return chosen;
};

export const resolveRecoveries = (state, rng, traces = []) => {
  const results = [];
  const collided = new Set(
    (state.pending?.collisions ?? []).flatMap((entry) => [entry.attackerId, entry.defenderId]),
  );
  state.gladiators.forEach((gladiator) => {
    if (gladiator.alive === false || gladiator.conscious === false) {
      return;
    }
    if (handsInUse(gladiator) >= 2) {
      return;
    }
    const executed = state.executed?.[gladiator.id]?.[state.phase]
      ?? state.executed?.[gladiator.id]?.[String(state.phase)];
    const order = parseOrder(executed?.notation ?? '');
    if (!wantsRecovery(state, gladiator, executed, order)) {
      return;
    }
    const trace = traces.find((entry) => entry.gladiatorId === gladiator.id);
    const path = (trace?.path?.length ? trace.path : [gladiator.position]).filter(Boolean);
    const plotted = state.plots?.[gladiator.id]?.[state.phase]
      ?? state.plots?.[gladiator.id]?.[String(state.phase)];
    const recoverItemId = executed?.recoverItemId ?? plotted?.recoverItemId ?? null;
    const chosen = chooseRecoveryOnPath(state, path, recoverItemId);
    if (!chosen) {
      return;
    }
    const {item, recoverHex} = chosen;
    const recoverMove = order.family === 'R';
    const fromLastHex = cubeEquals(recoverHex, path[path.length - 1]);
    const startHex = trace?.start ?? path[0];
    const result = attemptRecovery(state, gladiator, item, rng, {
      leftHex: Boolean(startHex && recoverHex && !cubeEquals(recoverHex, startHex)),
      quick: Boolean(order.quick),
      charge: order.family === 'C',
      stumble: order.family === 'S' || Boolean(gladiator.mustStumble),
      collided: collided.has(gladiator.id),
      recoverMove,
      recoverHex,
      opponentStatus: opponentStatusForRecovery(state, gladiator, item, traces, fromLastHex),
    });
    results.push(result);
  });
  return results;
};

const defenseForArea = (state, defenderId, area) => {
  const allocation = state.combat?.allocations?.[defenderId];
  if (!allocation || allocation.hidden) {
    return 0;
  }
  const live = state.combat?.defense?.[defenderId];
  let defense = live?.[area] ?? live?.[String(area)]
    ?? allocation.defense?.[area]
    ?? allocation.defense?.[String(area)]
    ?? 0;
  const defender = findGladiator(state, defenderId);
  if (defender?.posture === 'prone') {
    defense = Math.floor(defense / 2);
  }
  return defense;
};

const combatStateFromMatch = (state) => {
  if (!state.combat) {
    return null;
  }
  return {
    attacks: state.combat.attacks ?? [],
    defense: state.combat.defense ?? {},
    results: state.combat.results ?? [],
    cfLosses: state.combat.cfLosses ?? [],
    offBalance: state.combat.offBalance ?? {},
  };
};

const writeCombatStateToMatch = (state, combatState) => {
  if (!state.combat || !combatState) {
    return;
  }
  state.combat.attacks = combatState.attacks;
  state.combat.defense = combatState.defense;
  state.combat.results = combatState.results;
  state.combat.cfLosses = combatState.cfLosses;
  state.combat.offBalance = combatState.offBalance;
};

const applyThrownShield = (state, thrower, target, rng, atHead) => {
  if (!atHead) {
    const miss = {
      type: 'thrownShieldNoEffect',
      throwerId: thrower.id,
      targetId: target.id,
      rule: '12.51',
    };
    state.log.push(miss);
    return miss;
  }
  const defenseCf = defenseForArea(state, target.id, 1);
  const rolls = rollDice(2, rng);
  const dice = rolls[0] + rolls[1];
  const total = dice - 1 - defenseCf;
  const row = lookupWoundStun(total);
  const stun = row.stun ?? 0;
  target.stun = (target.stun ?? 0) + stun;
  if ((target.stun ?? 0) > 0 && availableCf(target) <= 0) {
    target.conscious = false;
    target.posture = 'prone';
  }
  const combatState = combatStateFromMatch(state);
  if (combatState && stun > 0) {
    applyCombatCfLoss(combatState, target.id, stun, 'stun');
    writeCombatStateToMatch(state, combatState);
  }
  const entry = {
    type: 'thrownShieldHit',
    throwerId: thrower.id,
    targetId: target.id,
    rolls,
    dice,
    defenseCf,
    total,
    stun,
    area: 1,
    rule: '12.51 / 12.53',
  };
  state.log.push(entry);
  return entry;
};

const thrownWeaponColumn = (weapon) => {
  const kind = weapon?.kind;
  const damaged = Boolean(weapon?.damaged || weapon?.broken);
  if (kind === 'trident' && !damaged) {
    return 5;
  }
  return 0;
};

const applyThrownWeapon = (state, thrower, target, rng, area, thrownWeapon) => {
  const executed = state.executed?.[target.id]?.[state.phase]
    ?? state.executed?.[target.id]?.[String(state.phase)];
  let stumbling = false;
  try {
    stumbling = parseOrder(executed?.notation ?? '').family === 'S';
  } catch (error) {
    console.error({
      code: 'THROWN_WEAPON_ORDER_PARSE_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    stumbling = executed?.notation === 'S';
  }
  const engagement = (state.combat?.engagements ?? []).find((entry) =>
    entry.gladiatorIds?.includes(thrower.id) && entry.gladiatorIds?.includes(target.id),
  );
  const pa = positionalAdvantageForAttack(thrower, target, {
    attackerRotated: Boolean(engagement?.rotated?.[thrower.id] ?? state.combat?.rotated?.[thrower.id]),
    defenderFacing: engagement?.preRotationFacing?.[target.id] ?? target.facing,
    stumbling,
    rolling: false,
  });
  const defenseCf = defenseForArea(state, target.id, area);
  const column = thrownWeaponColumn(thrownWeapon ?? heldWeaponItem(thrower));
  const diceModifier = (pa.total ?? 0) - defenseCf;
  const defenderCf = target.cf?.current ?? 0;
  const negativeCfBonus = defenderCf < 0 ? Math.abs(defenderCf) : 0;
  const rolls = rollDice(3, rng);
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const netLossBonus = Math.max(0, Number(target.netLoss) || 0);
  const modifiedRoll = dice + diceModifier + negativeCfBonus + netLossBonus;
  const result = lookupCrt(Math.floor(modifiedRoll), column);
  const event = {
    type: 'thrownWeaponHit',
    attackerId: thrower.id,
    defenderId: target.id,
    area,
    attackCf: 0,
    defenseCf,
    rolls,
    dice,
    column,
    diceModifier,
    negativeCfBonus,
    netLossBonus,
    modifiedRoll,
    result,
    positional: pa.total,
    attackerRotated: Boolean(engagement?.rotated?.[thrower.id] ?? state.combat?.rotated?.[thrower.id]),
    rule: '12.52 / 12.53',
  };
  state.log.push(event);
  const combatState = combatStateFromMatch(state);
  const damage = applyCrtDamage(
    state,
    event,
    rng,
    combatState,
    combatState ? applyCombatCfLoss : null,
  );
  writeCombatStateToMatch(state, combatState);
  if (damage) {
    event.damage = damage;
  }
  return event;
};

export const throwHeldItem = (state, payload = {}) => {
  let next = clone(state);
  if (next.status === 'ended') {
    throw new Error('The match is already over.');
  }
  assertMomentOfTruthResolved(next);
  if (!next.combat || next.combat.revealed !== true) {
    throw new Error('A weapon or shield may be thrown only during combat resolution (12.5).');
  }
  if (!next.combat.attacks) {
    next = prepareCombatSequence(next);
  }
  const gladiator = findGladiator(next, payload.gladiatorId);
  if (!gladiator || gladiator.alive === false) {
    throw new Error('Only a living gladiator may throw a weapon or shield.');
  }
  if (gladiator.ensnared || gladiator.cannotAttackThisPhase) {
    throw new Error('An ensnared gladiator may not attack that phase (17.35).');
  }
  if (gladiator.posture === 'prone') {
    throw new Error('A prone gladiator may not attack in any manner (15.3).');
  }
  if (gladiator.appealSitOut) {
    throw new Error('A fighter sitting out an appeal may not attack (19.24).');
  }
  const kind = payload.kind;
  if (kind !== 'weapon' && kind !== 'shield') {
    throw new Error('Throw kind must be weapon or shield.');
  }
  if (kind === 'weapon' && !holdsWeapon(gladiator)) {
    throw new Error('This gladiator is not holding a weapon.');
  }
  if (kind === 'shield' && !holdsShield(gladiator)) {
    throw new Error('This gladiator is not holding a shield.');
  }
  const direction = Number(payload.direction);
  if (!Number.isInteger(direction) || direction < 1 || direction > 6) {
    throw new Error('Throw direction must be 1–6 (12.41).');
  }
  const rng = rngFromState(next);
  const distanceRoll = rolld6(rng);
  const facing = ((gladiator.facing + (direction - 1)) % 6 + 6) % 6;
  const position = neighborInDirection(gladiator.position, facing, distanceRoll);
  next.droppedItems = next.droppedItems ?? [];
  const heldWeapon = heldWeaponItem(gladiator);
  const heldShield = heldShieldItem(gladiator);
  const item = {
    id: nextItemId(next),
    kind,
    position,
    ownerId: gladiator.id,
    thrown: true,
    ...droppedItemProperties(
      {
        ...gladiator,
        weapon: heldWeapon ?? gladiator.weapon,
        shield: heldShield ?? gladiator.shield,
      },
      kind,
    ),
  };
  next.droppedItems.push(item);
  if (kind === 'weapon') {
    consumeHeldWeapon(gladiator);
    if (!holdsWeapon(gladiator)) {
      (next.combat?.attacks ?? []).forEach((attack) => {
        if (attack.attackerId === gladiator.id && !attack.resolved) {
          attack.cancelled = true;
        }
      });
    }
  }
  if (kind === 'shield') {
    consumeHeldShield(gladiator);
  }

  const target = next.gladiators.find((other) =>
    other.id !== gladiator.id
    && other.alive !== false
    && !other.leftArena
    && !other.appealSitOut
    && cubeEquals(other.position, position),
  );
  const throwLog = {
    type: 'itemThrown',
    gladiatorId: gladiator.id,
    kind,
    direction,
    distanceRoll,
    position,
    targetId: target?.id ?? null,
    rule: '12.5',
  };
  next.log = [...(next.log ?? []), throwLog];

  if (target) {
    if (kind === 'shield') {
      applyThrownShield(next, gladiator, target, rng, payload.atHead === true || payload.area === 1);
    } else {
      const area = Number(payload.area);
      if (!Number.isInteger(area) || area < 1 || area > 5) {
        throw new Error('A thrown weapon attack must announce a body area 1–5 (8.5 / 12.52).');
      }
      applyThrownWeapon(next, gladiator, target, rng, area, heldWeapon);
    }
  }

  next.rngState = rng.getState();
  evaluateMatchEnd(next);
  return next;
};

export const voluntaryDropItem = (state, payload = {}) =>
  throwHeldItem(state, payload);

export const clearRecoveredWeaponFlags = (state) => {
  state.gladiators.forEach((gladiator) => {
    clearGladiatorRecoveredWeaponFlags(gladiator);
    gladiator.attemptedRecoveryThisPhase = false;
  });
};

export {finishMatch};
