import {shieldDamage, woundsAndStun} from '../data/index.js';
import {neighborInDirection} from './hex.js';
import {rollDice, rolld6} from './rng.js';
import {lookupCriticalHit, lookupWoundStun, netFactor, parseArmorCode} from './tables.js';
import {allocateDroppedItemId} from './droppedItems.js';
import {resolveTridentBreakCheck} from './trident.js';
import {isActiveFighter, isTeamMatch, livingFighters, remainingSides} from './teams.js';
import {
  consumeHeldShield,
  consumeHeldWeapon,
  heldShieldItem,
  heldWeaponItem,
  holdsShield,
  holdsWeapon,
  weaponInUse,
} from './possessions.js';

const findGladiator = (state, id) => state.gladiators.find((gladiator) => gladiator.id === id);

export const availableCf = (gladiator) => (gladiator?.cf?.current ?? 0) - (gladiator?.stun ?? 0);

export const woundTrack = (area) => woundsAndStun.woundTracks.areas[String(area)];

export const woundCategoryId = (area, box) => {
  const categories = woundTrack(area)?.categories ?? [];
  return categories.findIndex((category) => box >= category.from && box <= category.to);
};

export const cfCategoriesEntered = (area, woundsBefore, woundsAfter, capacity) => {
  const start = Math.max(0, woundsBefore);
  const end = Math.max(start, woundsAfter);
  const entered = new Set();
  for (let wound = 1; wound <= start; wound += 1) {
    const box = capacity - wound + 1;
    if (box < 1) {
      break;
    }
    const categoryId = woundCategoryId(area, box);
    if (categoryId >= 0) {
      entered.add(categoryId);
    }
  }
  const categories = new Set();
  for (let wound = start + 1; wound <= end; wound += 1) {
    const box = capacity - wound + 1;
    if (box < 1) {
      break;
    }
    const categoryId = woundCategoryId(area, box);
    if (categoryId >= 0 && !entered.has(categoryId)) {
      categories.add(categoryId);
      entered.add(categoryId);
    }
  }
  return categories.size;
};

export const armCfLoss = (gladiator) => {
  const wounds = gladiator?.wounds?.[4] ?? gladiator?.wounds?.['4'] ?? 0;
  const capacity = gladiator?.woundCapacity ?? 0;
  return cfCategoriesEntered(4, 0, wounds, capacity);
};

export const legCfLoss = (gladiator) => {
  const wounds = gladiator?.wounds?.[5] ?? gladiator?.wounds?.['5'] ?? 0;
  const capacity = gladiator?.woundCapacity ?? 0;
  return cfCategoriesEntered(5, 0, wounds, capacity);
};

const shieldDisplay = (size) => shieldDamage.displays[size === 'small' ? 'small' : 'large'];

export const shieldBoxes = (size) => {
  const display = shieldDisplay(size);
  return [...display.numberedRightToLeft, ...display.statusRightToLeft];
};

const clampShieldChecked = (size, checked) => {
  const display = shieldDisplay(size);
  const displayMax = display.numberedRightToLeft.length + display.statusRightToLeft.length;
  return Math.max(0, Math.min(displayMax, checked ?? 0));
};

const activeShieldSlot = (gladiator) => {
  if (gladiator?.shield?.present && !gladiator.shield.dropped) {
    return 'shield';
  }
  if (gladiator?.spareShield?.present && !gladiator.spareShield.dropped) {
    return 'spareShield';
  }
  return 'shield';
};

const throwAwayRuinedShield = (state, defender, rng) => {
  const slot = activeShieldSlot(defender);
  const shield = defender[slot];
  if (!shield) {
    return;
  }
  shield.ruined = true;
  if (shield.present) {
    dropHeldItem(state, defender, 'shield', rng, '10.3 / 12.4');
  }
  if (!holdsShield(defender) && defender.shield) {
    defender.shield.present = false;
    defender.shield.dropped = true;
  }
};

const normalizeShieldState = (state, defender, rng) => {
  const slot = activeShieldSlot(defender);
  const shield = defender[slot];
  if (!shield) {
    return;
  }
  const display = shieldDisplay(shield.size);
  shield.checked = clampShieldChecked(shield.size, shield.checked);
  if (shield.ruined === true || shield.checked >= display.numberedRightToLeft.length) {
    throwAwayRuinedShield(state, defender, rng);
  }
};

export const currentShieldThreshold = (gladiator) => {
  const shield = heldShieldItem(gladiator);
  if (!shield || shield.ruined) {
    return null;
  }
  const numbered = shieldDisplay(shield.size).numberedRightToLeft;
  const checked = clampShieldChecked(shield.size, shield.checked);
  return checked < numbered.length ? numbered[checked] : null;
};

const pushLog = (state, entry) => {
  state.log = [...(state.log ?? []), entry];
};

const dropHeldItem = (state, gladiator, kind, rng, rule) => {
  if (kind === 'weapon' && !holdsWeapon(gladiator)) {
    return null;
  }
  if (kind === 'shield' && !holdsShield(gladiator)) {
    return null;
  }
  const directionRoll = rolld6(rng);
  const distanceRoll = rolld6(rng);
  const distance = distanceRoll - 1;
  const facing = ((gladiator.facing + (directionRoll - 1)) % 6 + 6) % 6;
  const position = distance <= 0
    ? {...gladiator.position}
    : neighborInDirection(gladiator.position, facing, distance);
  const heldShield = heldShieldItem(gladiator);
  const heldWeapon = heldWeaponItem(gladiator);
  state.droppedItems = state.droppedItems ?? [];
  state.droppedItems.push({
    id: allocateDroppedItemId(state),
    kind,
    position,
    ownerId: gladiator.id,
    ruined: kind === 'shield' ? Boolean(heldShield?.ruined) : false,
    weaponKind: kind === 'weapon' ? (heldWeapon?.kind ?? 'sword') : undefined,
    damaged: kind === 'weapon' ? Boolean(heldWeapon?.damaged) : undefined,
    broken: kind === 'weapon' ? Boolean(heldWeapon?.broken) : undefined,
    useless: kind === 'weapon' ? Boolean(heldWeapon?.useless) : undefined,
    shieldSize: kind === 'shield' ? (heldShield?.size ?? null) : undefined,
    shieldIntegrity: kind === 'shield' ? (heldShield?.integrity ?? 0) : undefined,
    shieldChecked: kind === 'shield' ? (heldShield?.checked ?? 0) : undefined,
  });
  if (kind === 'weapon') {
    consumeHeldWeapon(gladiator);
  }
  if (kind === 'net') {
    gladiator.net = {...(gladiator.net ?? {}), held: false, dropped: true};
  }
  if (kind === 'shield') {
    consumeHeldShield(gladiator);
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
  pushLog(state, entry);
  return entry;
};

const recordCampaignKill = (state, gladiator, area) => {
  if (!gladiator || gladiator.campaignKill) {
    return;
  }
  const hits = (gladiator.woundHits?.[area] ?? 0) + 1;
  gladiator.campaignKill = {
    area,
    turn: state.turn ?? 1,
    hits,
    kind: hits <= 1 ? 'fast' : 'slow',
    momentOfTruth: false,
  };
};

export const killGladiator = (state, gladiator, reason, rule) => {
  if (gladiator.alive === false) {
    return;
  }
  gladiator.alive = false;
  gladiator.conscious = false;
  gladiator.posture = 'prone';
  pushLog(state, {
    type: 'gladiatorKilled',
    gladiatorId: gladiator.id,
    reason,
    rule,
  });
};

export const applyConsciousness = (state, gladiator) => {
  if (gladiator.alive === false) {
    return;
  }
  const stun = gladiator.stun ?? 0;
  if (stun > 0 && availableCf(gladiator) <= 0 && gladiator.conscious !== false) {
    gladiator.conscious = false;
    gladiator.posture = 'prone';
    pushLog(state, {
      type: 'gladiatorUnconscious',
      gladiatorId: gladiator.id,
      cf: gladiator.cf.current,
      stun,
      rule: '9.36',
    });
  }
};

const loseCombatFactors = (state, gladiator, amount, reason, combatState, applyCombatCfLoss) => {
  const loss = Math.max(0, amount);
  if (!loss) {
    return 0;
  }
  gladiator.cf.current -= loss;
  if (combatState && applyCombatCfLoss) {
    applyCombatCfLoss(combatState, gladiator.id, loss, reason);
  }
  pushLog(state, {
    type: 'combatFactorLost',
    gladiatorId: gladiator.id,
    amount: loss,
    cf: gladiator.cf.current,
    reason,
    rule: '8.46 / 9.31',
  });
  return loss;
};

export const applyWounds = (state, gladiator, area, wounds, options = {}) => {
  const capacity = gladiator.woundCapacity ?? gladiator.characteristics?.w ?? 0;
  const before = gladiator.wounds[area] ?? 0;
  const added = Math.max(0, wounds);
  const after = before + added;
  gladiator.wounds[area] = after;
  if (added > 0) {
    gladiator.lastWoundArea = area;
    if (options.recordHit !== false) {
      gladiator.woundHits = gladiator.woundHits ?? {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};
      gladiator.woundHits[area] = (gladiator.woundHits[area] ?? 0) + 1;
    }
  }
  const categories = cfCategoriesEntered(area, before, Math.min(after, capacity), capacity);
  const cfLoss = categories * Math.abs(woundTrack(area)?.cfModifier ?? 1);
  if (cfLoss) {
    loseCombatFactors(state, gladiator, cfLoss, options.reason ?? 'wounds', options.combatState, options.applyCombatCfLoss);
  }
  const wasConscious = gladiator.conscious !== false;
  const killed = after >= capacity;
  if (killed) {
    const hits = gladiator.woundHits?.[area] ?? 1;
    const killingWoundFromAttack = options.recordHit !== false;
    let kind = null;
    if (killingWoundFromAttack && hits <= 1) {
      kind = 'fast';
    } else if (hits > 1) {
      kind = 'slow';
    }
    gladiator.campaignKill = {
      area,
      turn: state.turn ?? 1,
      hits,
      kind,
      momentOfTruth: false,
    };
    killGladiator(state, gladiator, `All wound boxes checked in area ${area}`, '9.32');
  }
  applyConsciousness(state, gladiator);
  if (wasConscious && gladiator.conscious === false) {
    gladiator.unconsciousFromLastWound = true;
  }
  return {before, after, added, cfLoss, killed};
};

const armorForArea = (gladiator, area) => {
  if (area === 1 && (gladiator.helmetLost || gladiator.helmet === false)) {
    return null;
  }
  const piece = gladiator.armor?.[area] ?? gladiator.armor?.[String(area)] ?? null;
  if (!piece) {
    return null;
  }
  if (typeof piece === 'string') {
    return parseArmorCode(piece);
  }
  return piece;
};

export const resolveArmorProtection = (gladiator, area, rng) => {
  const armor = armorForArea(gladiator, area);
  if (!armor) {
    return {protected: false, drm: 0, armor: null, penetrationRoll: null, rule: area === 1 && gladiator.helmetLost ? '9.5 H' : '9.2'};
  }
  if (armor.complete) {
    return {protected: true, drm: armor.drm, armor: armor.code, penetrationRoll: null, rule: '9.21'};
  }
  const rolls = rollDice(2, rng);
  const total = rolls[0] + rolls[1];
  const hitArmor = total <= armor.penetration;
  return {
    protected: hitArmor,
    drm: hitArmor ? armor.drm : 0,
    armor: armor.code,
    penetrationRoll: total,
    penetrationRolls: rolls,
    rule: '9.22',
  };
};

const applyMortal = (gladiator) => {
  gladiator.mortal = true;
  gladiator.injuries = [...(gladiator.injuries ?? []), 'M'];
};

const applyCriticalEffect = (state, context, code) => {
  const {defender, attacker, area, rng, combatState, applyCombatCfLoss} = context;
  const effect = {code, woundsAdded: 0};
  if (code === '-' || !code) {
    effect.note = 'No additional effect';
    return effect;
  }
  if (code === '1') {
    effect.woundsAdded = 1;
    effect.note = 'Deep cut';
    return effect;
  }
  if (code === '2x' || code === '2xM') {
    effect.multiply = 2;
    effect.mortal = code === '2xM';
    if (effect.mortal) {
      applyMortal(defender);
    }
    effect.note = code;
    return effect;
  }
  if (code === '3x' || code === '3xM') {
    effect.multiply = 3;
    effect.mortal = code === '3xM';
    if (effect.mortal) {
      applyMortal(defender);
    }
    effect.note = code;
    return effect;
  }
  if (code === 'K') {
    recordCampaignKill(state, defender, context.area);
    killGladiator(state, defender, 'Critical hit', '9.5 K');
    effect.note = 'Killed instantly';
    return effect;
  }
  if (code === 'V') {
    defender.visionImpaired = true;
    defender.injuries = [...(defender.injuries ?? []), 'V'];
    loseCombatFactors(state, defender, 1, 'vision', combatState, applyCombatCfLoss);
    effect.note = 'Vision obstructed';
    return effect;
  }
  if (code === 'S') {
    const rolls = rollDice(2, rng);
    const raw = rolls[0] + rolls[1] - (defender.characteristics?.con ?? 0);
    const stun = raw <= 0 ? 1 : raw;
    defender.stun = (defender.stun ?? 0) + stun;
    if (combatState && applyCombatCfLoss) {
      applyCombatCfLoss(combatState, defender.id, stun, 'stun');
    }
    applyConsciousness(state, defender);
    effect.stun = stun;
    effect.rolls = rolls;
    effect.note = 'Stunned';
    return effect;
  }
  if (code === 'H') {
    if (!defender.helmet || defender.helmetLost) {
      effect.treatedAs = '3xM';
      effect.multiply = 3;
      effect.mortal = true;
      applyMortal(defender);
      effect.note = 'No helmet; H treated as 3xM';
      return effect;
    }
    defender.helmet = false;
    defender.helmetLost = true;
    defender.injuries = [...(defender.injuries ?? []), 'H'];
    effect.note = 'Helmet lost';
    return effect;
  }
  if (code === 'ST') {
    defender.characteristics = {...defender.characteristics, st: (defender.characteristics.st ?? 0) - 1};
    defender.injuries = [...(defender.injuries ?? []), 'ST'];
    effect.note = 'Strength reduced';
    return effect;
  }
  if (code === 'AG') {
    defender.characteristics = {...defender.characteristics, ag: (defender.characteristics.ag ?? 0) - 1};
    defender.nf = netFactor(defender.characteristics);
    defender.injuries = [...(defender.injuries ?? []), 'AG'];
    effect.note = 'Agility reduced';
    return effect;
  }
  if (code === 'WD') {
    dropHeldItem(state, defender, 'weapon', rng, '9.5 WD / 12.4');
    effect.note = 'Weapon dropped';
    return effect;
  }
  if (code === 'SD') {
    dropHeldItem(state, defender, 'shield', rng, '9.5 SD / 12.4');
    effect.note = 'Shield dropped';
    return effect;
  }
  if (code === 'LMP') {
    defender.limp = (defender.limp ?? 0) + 1;
    defender.limpFromTurn = defender.limpFromTurn ?? ((state.turn ?? 1) + 1);
    defender.injuries = [...(defender.injuries ?? []), 'LMP'];
    effect.note = 'Limp';
    return effect;
  }
  if (code === 'STU') {
    defender.stumbleCriticals = (defender.stumbleCriticals ?? 0) + 1;
    defender.injuries = [...(defender.injuries ?? []), 'STU'];
    effect.note = 'Stumble';
    return effect;
  }
  if (code === 'SAM' || code === 'SA') {
    defender.severedArteries = [
      ...(defender.severedArteries ?? []),
      {area, turn: state.turn ?? 1, phase: state.phase ?? 1},
    ];
    defender.injuries = [...(defender.injuries ?? []), 'SAM'];
    applyMortal(defender);
    effect.note = 'Severed artery';
    return effect;
  }
  effect.note = `Unhandled critical ${code}`;
  effect.attackerId = attacker?.id ?? null;
  return effect;
};

export const resolveCriticalHit = (state, context) => {
  const wounds = context.wounds;
  const rolls = rollDice(2, context.rng);
  const modifier = Math.max(0, wounds - 1);
  const total = rolls[0] + rolls[1] + modifier;
  const code = lookupCriticalHit(context.area, total);
  const effect = applyCriticalEffect(state, context, code);
  const result = {rolls, modifier, total, code, effect, rule: '9.4 / 9.5'};
  pushLog(state, {
    type: 'criticalHitResolved',
    gladiatorId: context.defender.id,
    area: context.area,
    ...result,
  });
  return result;
};

export const resolveWoundCheck = (state, {
  attacker,
  defender,
  area,
  hitBonus = 0,
  rng,
  combatState = null,
  applyCombatCfLoss = null,
}) => {
  const wasConscious = defender.conscious !== false;
  const armor = resolveArmorProtection(defender, area, rng);
  const rolls = rollDice(3, rng);
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const total = dice + hitBonus + armor.drm;
  const row = lookupWoundStun(total);
  const detail = {
    type: 'woundCheckResolved',
    attackerId: attacker.id,
    defenderId: defender.id,
    area,
    armor,
    rolls,
    dice,
    hitBonus,
    total,
    row: row.key,
    wounds: row.wounds,
    rule: '9.1 / 9.2',
  };

  if (row.wounds === 'kill') {
    recordCampaignKill(state, defender, area);
    killGladiator(state, defender, 'Wound severity kill', '9.1');
    detail.killed = true;
    pushLog(state, detail);
    return detail;
  }

  let wounds = Number(row.wounds) || 0;
  let critical = null;
  if (wounds >= 1 && defender.alive !== false) {
    pushLog(state, detail);
    critical = resolveCriticalHit(state, {
      attacker,
      defender,
      area,
      wounds,
      rng,
      combatState,
      applyCombatCfLoss,
    });
    if (critical.effect.multiply) {
      wounds *= critical.effect.multiply;
    }
    wounds += critical.effect.woundsAdded ?? 0;
    if (critical.effect.mortal) {
      applyMortal(defender);
    }
  }

  if (defender.alive !== false && wounds > 0) {
    detail.applied = applyWounds(state, defender, area, wounds, {
      reason: 'wounds',
      combatState,
      applyCombatCfLoss,
    });
  } else {
    detail.applied = {before: defender.wounds[area] ?? 0, after: defender.wounds[area] ?? 0, added: 0, cfLoss: 0, killed: false};
  }
  detail.wounds = wounds;
  detail.critical = critical;
  if (wasConscious && defender.conscious === false && defender.alive !== false) {
    defender.unconsciousFromLastWound = true;
  }
  if (critical) {
    const logged = [...(state.log ?? [])].reverse().find((entry) => entry === detail);
    if (logged) {
      logged.wounds = wounds;
      logged.critical = critical;
      logged.applied = detail.applied;
      logged.killed = detail.killed;
    }
  } else {
    pushLog(state, detail);
  }
  return detail;
};

const defenderWeakness = (defender) => {
  const cf = defender?.cf?.current ?? 0;
  return cf < 0 ? Math.abs(cf) : 0;
};

const netAttackerAdvantage = (attackCf, defenseCf, defender) =>
  ((attackCf ?? 0) + defenderWeakness(defender)) - (defenseCf ?? 0);

export const resolveWeaponDropCheck = (state, {attacker, defender, attackCf, defenseCf, rng}) => {
  if (!holdsWeapon(defender)) {
    return {dropped: false, reason: 'no weapon'};
  }
  const rolls = rollDice(3, rng);
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const naa = netAttackerAdvantage(attackCf, defenseCf, defender);
  const arms = armCfLoss(defender);
  const total = dice - (attacker.characteristics?.st ?? 0) - naa - arms;
  const dropped = total <= 0;
  if (dropped) {
    dropHeldItem(state, defender, 'weapon', rng, '12.2 / 12.4');
  }
  const detail = {type: 'weaponDropChecked', defenderId: defender.id, rolls, dice, naa, arms, total, dropped, rule: '12.2'};
  pushLog(state, detail);
  return detail;
};

export const resolveShieldDropCheck = (state, {attacker, defender, attackCf, defenseCf, rng}) => {
  if (!holdsShield(defender)) {
    return {dropped: false, reason: 'no shield'};
  }
  const rolls = rollDice(3, rng);
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const attackerSt = attacker.characteristics?.st ?? 0;
  const naa = netAttackerAdvantage(attackCf, defenseCf, defender);
  const total = dice - attackerSt - naa;
  const dropped = total <= 0;
  if (dropped) {
    dropHeldItem(state, defender, 'shield', rng, '12.1 / 12.4');
  }
  const detail = {type: 'shieldDropChecked', defenderId: defender.id, rolls, dice, attackerSt, naa, total, dropped, rule: '12.1'};
  pushLog(state, detail);
  return detail;
};

const resolveStatusResult = (state, context, code) => {
  if (code === 'H') {
    return resolveWoundCheck(state, {...context, hitBonus: 0});
  }
  if (code === 'P' || code === 'P*') {
    const defender = context.defender;
    const lacksWeapon = !holdsWeapon(defender);
    const lacksShield = !holdsShield(defender);
    if (code === 'P' && lacksWeapon) {
      return resolveWoundCheck(state, {...context, hitBonus: 0});
    }
    const heldWeapon = weaponInUse(defender);
    const parriesWithTrident = Boolean(
      heldWeapon?.kind === 'trident'
      && !heldWeapon?.useless,
    );
    if (code === 'P*' && (lacksWeapon || (lacksShield && !parriesWithTrident))) {
      return resolveWoundCheck(state, {...context, hitBonus: 0});
    }
    return resolveWeaponDropCheck(state, context);
  }
  return null;
};

export const resolveShieldDamage = (state, {
  attacker,
  defender,
  attackCf,
  defenseCf,
  area = 2,
  star = false,
  rng,
  combatState = null,
  applyCombatCfLoss = null,
}) => {
  normalizeShieldState(state, defender, rng);
  const shield = heldShieldItem(defender);
  if (!shield || shield.ruined) {
    return resolveStatusResult(state, {attacker, defender, area, attackCf, defenseCf, rng, combatState, applyCombatCfLoss}, 'P');
  }
  const rolls = rollDice(3, rng);
  const dice = rolls.reduce((sum, value) => sum + value, 0);
  const total = dice + (attacker.characteristics?.st ?? 0) + (attackCf ?? 0) + (star ? 1 : 0);
  const threshold = currentShieldThreshold(defender);
  const detail = {
    type: 'shieldDamageResolved',
    attackerId: attacker.id,
    defenderId: defender.id,
    rolls,
    dice,
    total,
    threshold,
    star,
    boxesChecked: 0,
    statusResults: [],
    rule: '10.2',
  };
  if (threshold == null || total < threshold) {
    detail.damaged = false;
    pushLog(state, detail);
    return detail;
  }
  const boxes = total === threshold ? 1 : (total - threshold) + 1;
  const slot = activeShieldSlot(defender);
  const display = shieldDisplay(defender[slot].size);
  const numberedCount = display.numberedRightToLeft.length;
  const displayMax = numberedCount + display.statusRightToLeft.length;
  const before = clampShieldChecked(defender[slot].size, defender[slot].checked);
  const after = Math.min(before + boxes, displayMax);
  defender[slot].checked = after;
  detail.damaged = true;
  detail.boxesChecked = boxes;
  detail.checked = after;

  if (after >= numberedCount) {
    defender[slot].ruined = true;
    const statusAlready = Math.max(0, before - numberedCount);
    const statusNow = Math.max(0, after - numberedCount);
    const statusBoxes = display.statusRightToLeft.slice(statusAlready, statusNow);
    const sawH = statusBoxes.includes('H');
    statusBoxes.forEach((code) => {
      if (sawH && code === 'P') {
        return;
      }
      detail.statusResults.push(code);
      resolveStatusResult(state, {
        attacker,
        defender,
        area,
        attackCf,
        defenseCf,
        rng,
        combatState,
        applyCombatCfLoss,
      }, code);
    });
    if (holdsShield(defender)) {
      dropHeldItem(state, defender, 'shield', rng, '10.3 / 12.4');
    }
    if (!holdsShield(defender) && defender.shield) {
      defender.shield.present = false;
      defender.shield.ruined = true;
    }
  }
  pushLog(state, detail);
  return detail;
};

const parseHit = (result) => {
  if (result === 'H') {
    return 0;
  }
  const match = /^H\+(\d+)$/.exec(result ?? '');
  return match ? Number(match[1]) : null;
};

export const applyCrtDamage = (state, event, rng, combatState, applyCombatCfLoss) => {
  const attacker = findGladiator(state, event.attackerId);
  const defender = findGladiator(state, event.defenderId);
  if (!attacker || !defender || defender.alive === false) {
    return null;
  }
  const context = {
    attacker,
    defender,
    area: event.area,
    attackCf: event.attackCf,
    defenseCf: event.defenseCf,
    rng,
    combatState,
    applyCombatCfLoss,
  };
  const hitBonus = parseHit(event.result);
  let damage = null;
  if (hitBonus != null) {
    damage = resolveWoundCheck(state, {...context, hitBonus});
  } else if (event.result === 'S' || event.result === 'S*') {
    if (!holdsShield(defender)) {
      damage = resolveStatusResult(state, context, 'P');
    } else {
      const struckShield = heldShieldItem(defender);
      damage = resolveShieldDamage(state, {...context, star: event.result === 'S*', area: event.area});
      if (event.result === 'S*' && struckShield && heldShieldItem(defender) === struckShield) {
        damage = {...damage, shieldDrop: resolveShieldDropCheck(state, context)};
      }
    }
  } else if (event.result === 'P' || event.result === 'P*') {
    damage = resolveStatusResult(state, context, event.result);
    if (event.result === 'P*' && attacker.weapon?.kind === 'trident') {
      const broken = resolveTridentBreakCheck(state, {attacker, defender, rng});
      damage = {...(damage ?? {}), tridentBreak: broken};
    }
  }
  evaluateMatchEnd(state);
  return damage;
};

export const recoverStun = (state, rng) => {
  const recoveries = [];
  state.gladiators.forEach((gladiator) => {
    const present = gladiator.stunAtMovementStart ?? gladiator.stun ?? 0;
    if (present <= 0 || gladiator.alive === false) {
      return;
    }
    const die = rolld6(rng);
    const amount = (gladiator.characteristics?.con ?? 0) - (die - 1);
    const removed = amount > 0 ? Math.min(present, amount, gladiator.stun ?? 0) : 0;
    gladiator.stun = Math.max(0, (gladiator.stun ?? 0) - removed);
    const stunLeft = gladiator.stun ?? 0;
    if (gladiator.conscious === false && gladiator.alive !== false && (stunLeft === 0 || availableCf(gladiator) > 0)) {
      gladiator.conscious = true;
      gladiator.unconsciousFromLastWound = false;
    }
    const entry = {
      type: 'stunRecovered',
      gladiatorId: gladiator.id,
      die,
      amount,
      removed,
      stun: gladiator.stun,
      rule: '11.5',
    };
    recoveries.push(entry);
    pushLog(state, entry);
  });
  return recoveries;
};

export const markStunAtMovementStart = (state) => {
  state.gladiators.forEach((gladiator) => {
    gladiator.stunAtMovementStart = gladiator.stun ?? 0;
  });
};

export const applySeveredArteries = (state, combatState = null, applyCombatCfLoss = null) => {
  const events = [];
  state.gladiators.forEach((gladiator) => {
    if (gladiator.alive === false) {
      return;
    }
    (gladiator.severedArteries ?? []).forEach((artery) => {
      const samePhase = artery.turn === state.turn && artery.phase === state.phase;
      if (samePhase) {
        return;
      }
      const applied = applyWounds(state, gladiator, artery.area, 1, {
        reason: 'severed artery',
        combatState,
        applyCombatCfLoss,
        recordHit: false,
      });
      const entry = {
        type: 'severedArteryWound',
        gladiatorId: gladiator.id,
        area: artery.area,
        applied,
        rule: '9.5 SA',
      };
      events.push(entry);
      pushLog(state, entry);
    });
  });
  evaluateMatchEnd(state);
  return events;
};

export const applyLimpAtTurnStart = (state) => {
  state.gladiators.forEach((gladiator) => {
    if ((gladiator.limp ?? 0) > 0 && (gladiator.limpFromTurn ?? Infinity) <= (state.turn ?? 1)) {
      gladiator.lostMovementPhases = (gladiator.limp ?? 0);
    }
  });
};

export const stumbleCriticalForcesStumble = (gladiator, leavesHex, rng) => {
  const count = gladiator.stumbleCriticals ?? 0;
  if (!count || !leavesHex) {
    return {forced: false, rolls: []};
  }
  const rolls = rollDice(count, rng);
  return {forced: rolls.includes(1), rolls, rule: '9.5 STU / 9.51'};
};

export const finishMatch = (state, winnerId = null, extra = {}) => {
  if (state.victory) {
    return state.victory;
  }
  const winner = state.gladiators.find((gladiator) => gladiator.id === winnerId) ?? null;
  state.gladiators.forEach((gladiator) => {
    if (gladiator.mortal && gladiator.alive !== false) {
      killGladiator(state, gladiator, 'Mortal wound at end of match', '9.5 M');
    }
  });
  const winnerTeamId = extra.winnerTeamId ?? winner?.teamId ?? null;
  const winnerIds = extra.winnerIds
    ?? (winnerTeamId
      ? state.gladiators.filter((gladiator) => gladiator.teamId === winnerTeamId).map((gladiator) => gladiator.id)
      : (winner ? [winner.id] : []));
  state.status = 'ended';
  state.winnerId = winner?.id ?? winnerIds[0] ?? null;
  state.winnerTeamId = winnerTeamId;
  state.victory = {
    winnerId: state.winnerId,
    winnerName: extra.winnerName
      ?? (winnerTeamId ? `Team ${winnerTeamId}` : (winner?.name ?? null)),
    winnerTeamId,
    winnerIds,
    draw: extra.draw ?? (!winner && winnerIds.length === 0),
    combatMode: state.combatMode ?? 'ffa',
    missus: (state.missusHistory ?? []).map((entry) => ({
      loserId: entry.loserId,
      winnerId: entry.winnerId,
      result: entry.result,
      spared: Boolean(entry.spared),
      netCf: entry.netCf ?? null,
      dieRoll: entry.dieRoll ?? null,
    })),
    summary: state.gladiators.map((gladiator) => ({
      id: gladiator.id,
      name: gladiator.name,
      teamId: gladiator.teamId ?? null,
      alive: gladiator.alive !== false,
      leftArena: Boolean(gladiator.leftArena),
      missus: gladiator.missus ?? null,
      conscious: gladiator.conscious !== false,
      mortal: Boolean(gladiator.mortal),
      cf: gladiator.cf?.current ?? 0,
      stun: gladiator.stun ?? 0,
      wounds: {...gladiator.wounds},
      woundHits: {...(gladiator.woundHits ?? {})},
      campaignKill: gladiator.campaignKill ?? null,
      cfAllocatedAttack: gladiator.cfAllocatedAttack ?? 0,
      cfAllocatedDefense: gladiator.cfAllocatedDefense ?? 0,
      netCfSpentMatch: gladiator.netCfSpentMatch ?? 0,
    })),
  };
  pushLog(state, {type: 'matchEnded', ...state.victory, rule: 'M5'});
  return state.victory;
};

export const evaluateMatchEnd = (state) => {
  if (state.status === 'ended') {
    return state.victory ?? null;
  }
  if (state.phaseStep === 'missus' && state.missus && !state.missus.resolved && state.missus.stage !== 'verdict') {
    return null;
  }
  const sides = remainingSides(state);
  if (sides.length > 1) {
    return null;
  }
  if (isTeamMatch(state)) {
    const winnerTeamId = sides[0] ?? null;
    const winner = livingFighters(state).find((gladiator) => gladiator.teamId === winnerTeamId) ?? null;
    return finishMatch(state, winner?.id ?? null, {
      winnerTeamId,
      winnerIds: winnerTeamId
        ? state.gladiators.filter((gladiator) => gladiator.teamId === winnerTeamId).map((gladiator) => gladiator.id)
        : [],
      winnerName: winnerTeamId ? `Team ${winnerTeamId}` : null,
      draw: !winnerTeamId,
    });
  }
  const living = state.gladiators.filter(isActiveFighter);
  const winner = living.length === 1 ? living[0] : null;
  return finishMatch(state, winner?.id ?? null);
};
