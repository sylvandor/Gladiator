import {BODY_AREAS} from './setupDraft.js';
import {positionalAdvantageForAttack} from './positional.js';
import {attackRangeFor, canAttackTarget, isCombatCapable, isInCombatFront} from './frontage.js';
import {areEnemies} from './teams.js';
import {parseOrder} from './orders.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

export const emptyDefense = () => ({1: 0, 2: 0, 3: 0, 4: 0, 5: 0});

export const emptyAllocation = () => ({
  attacks: [],
  defense: emptyDefense(),
  locked: false,
  twentyFiveDrmOrder: null,
});

export const baseCombatFactors = (gladiator) =>
  (gladiator?.cf?.current ?? 0) - (gladiator?.stun ?? 0);

export const opponentsOf = (state, gladiatorId) => {
  const self = state.gladiators.find((entry) => entry.id === gladiatorId);
  const ids = [];
  (state.combat?.engagements ?? []).forEach((entry) => {
    if (!entry.gladiatorIds.includes(gladiatorId)) {
      return;
    }
    entry.gladiatorIds.forEach((id) => {
      if (id !== gladiatorId && !ids.includes(id)) {
        ids.push(id);
      }
    });
  });
  return ids
    .map((id) => state.gladiators.find((gladiator) => gladiator.id === id))
    .filter((gladiator) => gladiator && areEnemies(state, self, gladiator));
};

export const opponentOf = (state, gladiatorId) => opponentsOf(state, gladiatorId)[0] ?? null;

const positionalAdvantageAgainst = (state, gladiator, opponent) => {
  const engagement = (state.combat?.engagements ?? []).find((entry) =>
    entry.gladiatorIds.includes(gladiator.id) && entry.gladiatorIds.includes(opponent.id),
  );
  const rotated = (state.combat?.engagements ?? []).some((entry) =>
    entry.gladiatorIds.includes(gladiator.id) && Boolean(entry.rotated?.[gladiator.id]),
  ) || Boolean(state.combat?.rotated?.[gladiator.id]);
  const defenderFacing = engagement?.preRotationFacing?.[opponent.id] ?? opponent.facing;
  const executed = state.executed?.[opponent.id]?.[state.phase]
    ?? state.executed?.[opponent.id]?.[String(state.phase)];
  const stumbling = executedOrderIsStumble(executed);

  return {
    ...positionalAdvantageForAttack(gladiator, opponent, {
      attackerRotated: rotated,
      defenderFacing,
      stumbling,
      rolling: executed?.notation?.startsWith('RO'),
    }),
    targetId: opponent.id,
  };
};

export const positionalAdvantageForGladiator = (state, gladiatorId, targetId = null) => {
  const gladiator = state.gladiators.find((entry) => entry.id === gladiatorId);
  const opponents = opponentsOf(state, gladiatorId);
  const opponent = targetId
    ? opponents.find((entry) => entry.id === targetId) ?? state.gladiators.find((entry) => entry.id === targetId)
    : (opponents[0] ?? null);
  if (!gladiator || !opponent) {
    return {total: 0, diagram: 0, cumulative: 0, eligible: false, parts: [], byTarget: {}};
  }

  if (!targetId && opponents.length > 1) {
    const byTarget = {};
    let best = {total: 0, diagram: 0, cumulative: 0, eligible: false, parts: []};
    opponents.forEach((entry) => {
      const pa = positionalAdvantageAgainst(state, gladiator, entry);
      byTarget[entry.id] = pa;
      if ((pa.eligible ? pa.total : 0) > (best.eligible ? best.total : 0)) {
        best = pa;
      }
    });
    return {...best, byTarget};
  }

  return positionalAdvantageAgainst(state, gladiator, opponent);
};

const stumblingThisPhase = (state, gladiator) => {
  if (!gladiator || gladiator.posture === 'prone') {
    return false;
  }
  const executed = state.executed?.[gladiator.id]?.[state.phase]
    ?? state.executed?.[gladiator.id]?.[String(state.phase)];
  return executedOrderIsStumble(executed);
};

export const executedOrderIsStumble = (executed) => {
  if (!executed?.notation) {
    return false;
  }
  try {
    return parseOrder(executed.notation).family === 'S';
  } catch (error) {
    console.error({
      code: 'EXECUTED_ORDER_PARSE_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return executed.notation === 'S';
  }
};

export const isTwentyFiveOutsider = (state, attacker, defender) => {
  if (!attacker || !defender) {
    return false;
  }
  return opponentsOf(state, defender.id).length >= 2
    && !isInCombatFront(defender, attacker, attackRangeFor(defender));
};

const allocatablePositionalAgainst = (state, gladiator, opponent) => {
  if (!gladiator || !opponent) {
    return 0;
  }
  // 8.2/8.3: PA is allocatable CF until 20.0 actually applies. Secret
  // allocations cannot yet know whether two opponents will attack.
  const pa = positionalAdvantageAgainst(state, gladiator, opponent);
  return pa.eligible ? Math.max(0, pa.total) : 0;
};

export const availableCombatFactors = (state, gladiatorId) => {
  const gladiator = state.gladiators.find((entry) => entry.id === gladiatorId);
  const stumbleLoss = stumblingThisPhase(state, gladiator) ? 2 : 0;
  const netSpent = gladiator?.netCfSpent ?? 0;
  const netFree = gladiator?.netFree ?? 0;
  const base = baseCombatFactors(gladiator) - stumbleLoss - netSpent - netFree;
  const opponents = opponentsOf(state, gladiatorId);
  const pa = positionalAdvantageForGladiator(state, gladiatorId);
  const positionalByTarget = {};
  const twentyFiveDrmByTarget = {};
  opponents.forEach((opponent) => {
    positionalByTarget[opponent.id] = allocatablePositionalAgainst(state, gladiator, opponent);
    if (isTwentyFiveOutsider(state, gladiator, opponent)) {
      const pa = positionalAdvantageAgainst(state, gladiator, opponent);
      twentyFiveDrmByTarget[opponent.id] = pa.eligible ? Math.max(0, pa.total) : 0;
    } else {
      twentyFiveDrmByTarget[opponent.id] = 0;
    }
  });
  // 8.2/8.3: PA is available CF. With several opponents the pool uses the
  // highest bonus; validation keeps each target's PA on that opponent.
  const positional = opponents.length > 0
    ? opponents.reduce(
      (best, opponent) => Math.max(best, positionalByTarget[opponent.id] ?? 0),
      0,
    )
    : (pa.eligible ? pa.total : 0);
  const available = Math.max(0, base + positional);
  const attackOnly = base <= 0 ? available : 0;
  return {
    base,
    positional,
    positionalByTarget,
    twentyFiveDrmByTarget,
    available,
    attackOnly,
    stumbleLoss,
    netSpent,
    netFree,
    defenseMax: base <= 0 ? 0 : available,
    zeroCfAttackOnly: base <= 0 && available > 0,
    positionalDetail: pa,
  };
};

const areaId = (value) => Number(value);

export const normalizeAllocation = (allocation = {}) => {
  const surviving = (allocation.attacks ?? [])
    .map((attack, index) => ({
      area: areaId(attack.area ?? attack.bodyArea),
      cf: Number(attack.cf ?? 0),
      order: Number(attack.order ?? index + 1),
      targetId: attack.targetId ?? attack.defenderId ?? null,
    }))
    .filter((attack) => attack.cf > 0)
    .sort((a, b) => a.order - b.order);
  const markedIndex = surviving.findIndex((attack) => attack.order === Number(allocation.twentyFiveDrmOrder));
  const attacks = surviving.map((attack, index) => ({...attack, order: index + 1}));

  const defense = emptyDefense();
  BODY_AREAS.forEach((area) => {
    const value = allocation.defense?.[area.id] ?? allocation.defense?.[String(area.id)] ?? 0;
    defense[area.id] = Math.max(0, Number(value) || 0);
  });

  return {
    attacks,
    defense,
    locked: Boolean(allocation.locked),
    twentyFiveDrmOrder: markedIndex >= 0 ? markedIndex + 1 : null,
  };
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
  const opponents = opponentsOf(state, gladiatorId);
  const opponent = opponents[0] ?? opponentOf(state, gladiatorId);
  const normalized = normalizeAllocation(allocation);
  const pool = availableCombatFactors(state, gladiatorId);
  const totals = allocationTotals(normalized);
  const canAttack = opponents.some((entry) => canAttackTarget(gladiator, entry))
    || canAttackTarget(gladiator, opponent);

  if (!isCombatCapable(gladiator)) {
    errors.push('Only a conscious living gladiator may allocate combat factors.');
  }

  if (normalized.attacks.length > 5) {
    errors.push('A gladiator may never make more than five attacks per phase (8.43).');
  }

  const seenAreas = new Set();
  normalized.attacks.forEach((attack) => {
    const targetId = attack.targetId ?? (opponents.length === 1 ? opponents[0].id : opponent?.id ?? null);
    const target = state.gladiators.find((entry) => entry.id === targetId) ?? opponent;
    attack.targetId = target?.id ?? targetId;
    if (![1, 2, 3, 4, 5].includes(attack.area)) {
      errors.push('Each attack must name body area 1 Head, 2 Chest, 3 Groin, 4 Arms, or 5 Legs.');
    }
    const areaKey = `${attack.targetId ?? 'none'}:${attack.area}`;
    if (seenAreas.has(areaKey)) {
      errors.push('All CFs allocated to the same body area constitute a single attack (8.41).');
    }
    seenAreas.add(areaKey);
    if (!Number.isInteger(attack.cf) || attack.cf < 1) {
      errors.push('An attack must use at least 1 CF (8.5).');
    }
    if (target && !areEnemies(state, gladiator, target)) {
      errors.push('A gladiator may not attack a teammate.');
    }
    if (target && !canAttackTarget(gladiator, target)) {
      errors.push('This gladiator cannot attack that target in the current combat front (8.1, 8.11, 15.3, 20.4).');
    }
  });

  if (!canAttack && normalized.attacks.length > 0) {
    errors.push('This gladiator cannot attack in the current combat front (8.1, 8.11, 15.3).');
  }

  const paForTarget = (targetId) => {
    if (targetId && pool.positionalByTarget && Object.prototype.hasOwnProperty.call(pool.positionalByTarget, targetId)) {
      return Math.max(0, pool.positionalByTarget[targetId] ?? 0);
    }
    return Math.max(0, pool.positional ?? 0);
  };
  const signedBase = pool.base;
  const baseAvailable = Math.max(0, signedBase);

  normalized.attacks.forEach((attack) => {
    // 8.31 still caps each non-net attack at half CF. 20.5's "more than half"
    // is the printed 5 CF + 3 DRM example, which uses the 5 column.
    const targetAvailable = Math.max(0, signedBase + paForTarget(attack.targetId));
    const half = targetAvailable === 1 ? 1 : Math.floor(targetAvailable / 2);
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

  const attackByTarget = {};
  normalized.attacks.forEach((attack) => {
    const targetId = attack.targetId ?? opponent?.id ?? 'none';
    attackByTarget[targetId] = (attackByTarget[targetId] ?? 0) + attack.cf;
  });
  Object.entries(attackByTarget).forEach(([targetId, cf]) => {
    if (cf > baseAvailable + paForTarget(targetId)) {
      errors.push('Attacks against an opponent cannot use another opponent\'s positional advantage CFs (8.2, 8.3).');
    }
  });
  if (pool.base > 0) {
    let baseNeeded = Math.max(0, totals.defense - Math.max(0, pool.positional));
    Object.entries(attackByTarget).forEach(([targetId, cf]) => {
      baseNeeded += Math.max(0, cf - paForTarget(targetId));
    });
    if (baseNeeded > baseAvailable) {
      errors.push('Positional advantage CFs may be allocated to defense or to attacks against the opponent who granted them (8.2, 8.3).');
    }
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

const halfCap = (available) => (available === 1 ? 1 : Math.floor(Math.max(0, available) / 2));

const attackersAgainstFromAllocations = (state, defenderId) => {
  const ids = new Set();
  Object.entries(state.combat?.allocations ?? {}).forEach(([attackerId, allocation]) => {
    if (!allocation || allocation.hidden) {
      return;
    }
    const fallback = opponentOf(state, attackerId);
    normalizeAllocation(allocation).attacks.forEach((attack) => {
      if ((attack.targetId ?? fallback?.id) === defenderId) {
        ids.add(attackerId);
      }
    });
  });
  return ids;
};

const stripAllocatedCf = (allocation, amount, preserveOrder = null) => {
  let remaining = Math.max(0, amount);
  [5, 4, 3, 2, 1].forEach((area) => {
    if (remaining <= 0) {
      return;
    }
    const take = Math.min(allocation.defense[area] ?? 0, remaining);
    allocation.defense[area] = (allocation.defense[area] ?? 0) - take;
    remaining -= take;
  });
  allocation.attacks
    .slice()
    .sort((left, right) => {
      const leftKeep = left.order === preserveOrder ? 1 : 0;
      const rightKeep = right.order === preserveOrder ? 1 : 0;
      if (leftKeep !== rightKeep) {
        return leftKeep - rightKeep;
      }
      return right.order - left.order;
    })
    .forEach((attack) => {
      if (remaining <= 0) {
        return;
      }
      const minKeep = attack.order === preserveOrder ? 1 : 0;
      const take = Math.min(Math.max(0, attack.cf - minKeep), remaining);
      attack.cf -= take;
      remaining -= take;
    });
  allocation.attacks = allocation.attacks.filter((attack) => attack.cf > 0);
};

export const convertTwentyFiveAllocations = (state) => {
  (state.gladiators ?? []).forEach((gladiator) => {
    const current = state.combat?.allocations?.[gladiator.id];
    if (!current || current.hidden || current.twentyFiveApplied) {
      return;
    }
    const allocation = normalizeAllocation(current);
    const opponents = opponentsOf(state, gladiator.id);
    const defenders = opponents.filter((opponent) =>
      isTwentyFiveOutsider(state, gladiator, opponent)
      && attackersAgainstFromAllocations(state, opponent.id).size >= 2,
    );
    if (defenders.length === 0) {
      return;
    }
    const defenderIds = new Set(defenders.map((defender) => defender.id));
    const pool = availableCombatFactors(state, gladiator.id);
    const base = Math.max(0, pool.base);
    const before = allocationTotals(allocation);
    const half = halfCap(base);
    allocation.attacks.forEach((attack) => {
      const targetId = attack.targetId ?? defenders[0].id;
      if (defenderIds.has(targetId) && attack.cf > half) {
        attack.cf = half;
      }
    });
    allocation.attacks = allocation.attacks.filter((attack) => attack.cf > 0);
    const afterClamp = allocationTotals(allocation);
    if (afterClamp.total > base) {
      stripAllocatedCf(allocation, afterClamp.total - base, allocation.twentyFiveDrmOrder);
    }
    const after = allocationTotals(allocation);
    gladiator.cfAllocatedAttack = Math.max(0, (gladiator.cfAllocatedAttack ?? 0) - (before.attack - after.attack));
    gladiator.cfAllocatedDefense = Math.max(0, (gladiator.cfAllocatedDefense ?? 0) - (before.defense - after.defense));
    const remapped = normalizeAllocation(allocation);
    state.combat.allocations[gladiator.id] = {
      ...remapped,
      locked: true,
      twentyFiveApplied: true,
      twentyFiveDefenderIds: [...defenderIds],
    };
  });
  return state;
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
