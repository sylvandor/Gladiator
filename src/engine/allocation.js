import {BODY_AREAS} from './setupDraft.js';
import {positionalAdvantageForAttack} from './positional.js';
import {canAttackTarget, isCombatCapable} from './frontage.js';
import {parseOrder} from './orders.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

export const emptyDefense = () => ({1: 0, 2: 0, 3: 0, 4: 0, 5: 0});

export const emptyAllocation = () => ({
  attacks: [],
  defense: emptyDefense(),
  locked: false,
});

export const baseCombatFactors = (gladiator) =>
  (gladiator?.cf?.current ?? 0) - (gladiator?.stun ?? 0);

export const opponentOf = (state, gladiatorId) => {
  const engagement = (state.combat?.engagements ?? []).find((entry) =>
    entry.gladiatorIds.includes(gladiatorId),
  );
  if (!engagement) {
    return null;
  }
  const opponentId = engagement.gladiatorIds.find((id) => id !== gladiatorId);
  return state.gladiators.find((gladiator) => gladiator.id === opponentId) ?? null;
};

export const positionalAdvantageForGladiator = (state, gladiatorId) => {
  const gladiator = state.gladiators.find((entry) => entry.id === gladiatorId);
  const opponent = opponentOf(state, gladiatorId);
  if (!gladiator || !opponent) {
    return {total: 0, diagram: 0, cumulative: 0, eligible: false, parts: []};
  }

  const engagement = (state.combat?.engagements ?? []).find((entry) =>
    entry.gladiatorIds.includes(gladiatorId),
  );
  const rotated = Boolean(engagement?.rotated?.[gladiatorId] ?? state.combat?.rotated?.[gladiatorId]);
  const defenderFacing = engagement?.preRotationFacing?.[opponent.id] ?? opponent.facing;
  const executed = state.executed?.[opponent.id]?.[state.phase]
    ?? state.executed?.[opponent.id]?.[String(state.phase)];
  const stumbling = executedOrderIsStumble(executed);

  return positionalAdvantageForAttack(gladiator, opponent, {
    attackerRotated: rotated,
    defenderFacing,
    stumbling,
    rolling: executed?.notation?.startsWith('RO'),
  });
};

const stumblingThisPhase = (state, gladiator) => {
  if (!gladiator || gladiator.posture === 'prone') {
    return false;
  }
  const executed = state.executed?.[gladiator.id]?.[state.phase]
    ?? state.executed?.[gladiator.id]?.[String(state.phase)];
  return executedOrderIsStumble(executed);
};

const executedOrderIsStumble = (executed) => {
  if (!executed?.notation) {
    return false;
  }
  try {
    return parseOrder(executed.notation).family === 'S';
  } catch {
    return executed.notation === 'S';
  }
};

export const availableCombatFactors = (state, gladiatorId) => {
  const gladiator = state.gladiators.find((entry) => entry.id === gladiatorId);
  const stumbleLoss = stumblingThisPhase(state, gladiator) ? 2 : 0;
  const netSpent = gladiator?.netCfSpent ?? 0;
  const netFree = gladiator?.netFree ?? 0;
  const base = baseCombatFactors(gladiator) - stumbleLoss - netSpent - netFree;
  const pa = positionalAdvantageForGladiator(state, gladiatorId);
  const positional = pa.eligible ? pa.total : 0;
  const attackOnly = base <= 0 ? Math.max(0, positional) : 0;
  const available = Math.max(0, base) + Math.max(0, positional);
  return {
    base,
    positional,
    available,
    attackOnly,
    stumbleLoss,
    netSpent,
    netFree,
    defenseMax: base <= 0 ? 0 : available,
    zeroCfAttackOnly: base <= 0 && positional > 0,
    positionalDetail: pa,
  };
};

const areaId = (value) => Number(value);

export const normalizeAllocation = (allocation = {}) => {
  const attacks = (allocation.attacks ?? [])
    .map((attack, index) => ({
      area: areaId(attack.area ?? attack.bodyArea),
      cf: Number(attack.cf ?? 0),
      order: Number(attack.order ?? index + 1),
    }))
    .filter((attack) => attack.cf > 0)
    .sort((a, b) => a.order - b.order)
    .map((attack, index) => ({...attack, order: index + 1}));

  const defense = emptyDefense();
  BODY_AREAS.forEach((area) => {
    const value = allocation.defense?.[area.id] ?? allocation.defense?.[String(area.id)] ?? 0;
    defense[area.id] = Math.max(0, Number(value) || 0);
  });

  return {attacks, defense, locked: Boolean(allocation.locked)};
};

export const allocationTotals = (allocation) => {
  const normalized = normalizeAllocation(allocation);
  const attack = normalized.attacks.reduce((sum, entry) => sum + entry.cf, 0);
  const defense = Object.values(normalized.defense).reduce((sum, value) => sum + value, 0);
  return {attack, defense, total: attack + defense};
};

export const validateAllocation = (state, gladiatorId, allocation) => {
  const errors = [];
  const gladiator = state.gladiators.find((entry) => entry.id === gladiatorId);
  const opponent = opponentOf(state, gladiatorId);
  const normalized = normalizeAllocation(allocation);
  const pool = availableCombatFactors(state, gladiatorId);
  const totals = allocationTotals(normalized);
  const canAttack = canAttackTarget(gladiator, opponent);

  if (!isCombatCapable(gladiator)) {
    errors.push('Only a conscious living gladiator may allocate combat factors.');
  }

  if (normalized.attacks.length > 5) {
    errors.push('A gladiator may never make more than five attacks per phase (8.43).');
  }

  const seenAreas = new Set();
  normalized.attacks.forEach((attack) => {
    if (![1, 2, 3, 4, 5].includes(attack.area)) {
      errors.push('Each attack must name body area 1 Head, 2 Chest, 3 Groin, 4 Arms, or 5 Legs.');
    }
    if (seenAreas.has(attack.area)) {
      errors.push('All CFs allocated to the same body area constitute a single attack (8.41).');
    }
    seenAreas.add(attack.area);
    if (!Number.isInteger(attack.cf) || attack.cf < 1) {
      errors.push('An attack must use at least 1 CF (8.5).');
    }
  });

  if (!canAttack && normalized.attacks.length > 0) {
    errors.push('This gladiator cannot attack in the current combat front (8.1, 8.11, 15.3).');
  }

  const half = pool.available === 1 ? 1 : Math.floor(pool.available / 2);
  normalized.attacks.forEach((attack) => {
    if (attack.cf > half) {
      errors.push(
        `No more than half the available CFs, rounded down, may attack one body area (8.31). Limit ${half}.`,
      );
    }
  });

  if (totals.total > pool.available) {
    errors.push(`Allocated CFs ${totals.total} exceed available CFs ${pool.available} (8.33).`);
  }
  if (totals.defense > pool.defenseMax) {
    errors.push('Defense allocation exceeds CFs available for defense (8.33, 9.33).');
  }
  if (pool.zeroCfAttackOnly && totals.defense > 0) {
    errors.push('Positional advantage CFs at 0 CF must be used in attack and cannot defend (9.33).');
  }
  if (pool.zeroCfAttackOnly && canAttack && totals.attack !== pool.available) {
    errors.push('Positional advantage CFs at 0 CF must be used in attack (9.33).');
  }

  return {
    ok: errors.length === 0,
    errors,
    allocation: normalized,
    pool,
    totals,
  };
};

export const writeAllocation = (state, gladiatorId, allocation) => {
  const next = state;
  next.combat = next.combat ?? {};
  next.combat.allocations = next.combat.allocations ?? {};
  const validation = validateAllocation(next, gladiatorId, allocation);
  if (!validation.ok) {
    const error = new Error(validation.errors.join(' '));
    error.validation = validation;
    throw error;
  }
  next.combat.allocations[gladiatorId] = {
    ...validation.allocation,
    locked: false,
  };
  return next;
};

export {clone as cloneAllocationState};
