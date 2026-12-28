import {missus} from '../data/index.js';
import {availableCombatFactors, baseCombatFactors} from './allocation.js';
import {evaluateMatchEnd, killGladiator} from './damage.js';
import {cubeDistance} from './hex.js';
import {isInCombatFront} from './frontage.js';
import {positionalAdvantageForAttack} from './positional.js';
import {createSeededRng, rolld6} from './rng.js';
import {
  areEnemies,
  isActiveFighter,
  livingEnemiesOf,
  livingFighters,
} from './teams.js';
import {heldWeaponItem, holdsWeapon} from './possessions.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

const findGladiator = (state, id) => state.gladiators.find((gladiator) => gladiator.id === id);

const rngFromState = (state) => {
  const rng = createSeededRng(state.seed ?? 0);
  if (state.rngState != null) {
    rng.setState(state.rngState);
  }
  return rng;
};

const holdsMercyWeapon = (gladiator) => {
  const kind = heldWeaponItem(gladiator)?.kind ?? (gladiator?.type === 'retiarius' ? 'trident' : 'sword');
  return holdsWeapon(gladiator) && (kind === 'trident' || kind === 'sword');
};

const unusedCombatFactors = (gladiator) =>
  Math.max(
    0,
    (gladiator?.cf?.current ?? 0)
      - (gladiator?.stun ?? 0)
      - (gladiator?.netCfSpent ?? 0)
      - (gladiator?.netFree ?? 0),
  );

export const isAdvancedGame = (state) => Boolean(state?.advancedGame);

export const matchCfTotals = (gladiator) => {
  const attack = Number(gladiator?.cfAllocatedAttack ?? 0) + Number(gladiator?.netCfSpentMatch ?? 0);
  const defense = Number(gladiator?.cfAllocatedDefense ?? 0);
  return {
    attack,
    defense,
    net: attack - defense,
  };
};

export const missusColumnIndex = (net) => {
  if (net <= 0) {
    return null;
  }
  if (net <= 15) {
    return 0;
  }
  if (net <= 30) {
    return 1;
  }
  if (net <= 45) {
    return 2;
  }
  if (net <= 60) {
    return 3;
  }
  return 4;
};

export const lookupMissus = (dieRoll, net) => {
  if (net <= 0) {
    return {
      result: 'Down',
      column: null,
      columnLabel: '0 or less',
      automatic: true,
      rule: '19.21',
    };
  }
  const column = missusColumnIndex(net);
  const row = missus.table[String(dieRoll)] ?? missus.table[dieRoll];
  if (!row || row[column] == null) {
    throw new Error(`Missus Chart has no result for die ${dieRoll} and net ${net} (19.2).`);
  }
  return {
    result: row[column],
    column,
    columnLabel: missus.columnsAttackCfMinusDefenseCf[column],
    automatic: false,
    rule: '19.2',
  };
};

export const recordLockedAllocation = (gladiator, allocation) => {
  if (!gladiator || !allocation) {
    return;
  }
  const attack = (allocation.attacks ?? []).reduce((sum, entry) => sum + (Number(entry.cf) || 0), 0);
  const defense = Object.values(allocation.defense ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
  gladiator.cfAllocatedAttack = (gladiator.cfAllocatedAttack ?? 0) + attack;
  gladiator.cfAllocatedDefense = (gladiator.cfAllocatedDefense ?? 0) + defense;
};

export const recordNetAttackCf = (gladiator, cf) => {
  if (!gladiator) {
    return;
  }
  gladiator.netCfSpentMatch = (gladiator.netCfSpentMatch ?? 0) + Math.max(0, Number(cf) || 0);
};

const unableToMoveThisPhase = (gladiator) => {
  if (gladiator.conscious === false) {
    return true;
  }
  if (gladiator.allowedToWriteOrdersThisPhase === false) {
    return true;
  }
  return false;
};

const legalAttackCf = (available) => (available === 1 ? 1 : Math.floor(available / 2));

const halfInFavorOfDefender = (cf) => {
  const half = cf / 2;
  return half < 1 ? half : Math.floor(half);
};

export const hasPositiveProneAttackAdvantage = (state, attacker, defender) => {
  if (!attacker || !defender) {
    return false;
  }
  // 15.6 / 8.22 / 15.5: phase-start advantage includes the +4 prone PA even
  // before combat engagements exist.
  const executed = state.executed?.[defender.id]?.[state.phase]
    ?? state.executed?.[defender.id]?.[String(state.phase)];
  const pa = positionalAdvantageForAttack(attacker, defender, {
    stumbling: executed?.notation === 'S',
    rolling: Boolean(executed?.notation?.startsWith('RO')),
  });
  const stumbleLoss = attacker.posture !== 'prone' && (
    state.executed?.[attacker.id]?.[state.phase]?.notation === 'S'
    || state.executed?.[attacker.id]?.[String(state.phase)]?.notation === 'S'
  ) ? 2 : 0;
  const base = baseCombatFactors(attacker)
    - stumbleLoss
    - (attacker.netCfSpent ?? 0)
    - (attacker.netFree ?? 0);
  const available = Math.max(0, base + Math.max(0, pa.eligible ? pa.total : 0));
  let attackCf = legalAttackCf(available);
  if (attacker.posture === 'kneeling') {
    attackCf = halfInFavorOfDefender(attackCf);
  }
  const defensePool = availableCombatFactors(state, defender.id);
  const defenseCf = defender.conscious === false
    ? 0
    : Math.floor(Math.max(0, defensePool.available) / 2);
  return attackCf > defenseCf;
};

const armedAdjacentVictors = (state, defender) =>
  livingFighters(state).filter((gladiator) =>
    areEnemies(state, defender, gladiator)
    && gladiator.conscious !== false
    && gladiator.posture !== 'prone'
    && !gladiator.appealSitOut
    && holdsWeapon(gladiator)
    && gladiator.position
    && defender.position
    && cubeDistance(gladiator.position, defender.position) === 1
    && isInCombatFront(gladiator, defender),
  );

const momentOfTruthVictor = (state, defender) =>
  armedAdjacentVictors(state, defender).find((victor) => {
    const ensnaredMercy = Boolean(defender.ensnared)
      && holdsMercyWeapon(victor)
      && unusedCombatFactors(victor) > 0;
    const helpless = ensnaredMercy
      || defender.conscious === false
      || unableToMoveThisPhase(defender);
    if (!helpless) {
      return false;
    }
    if (
      !ensnaredMercy
      && defender.conscious !== false
      && !hasPositiveProneAttackAdvantage(state, victor, defender)
    ) {
      return false;
    }
    return true;
  }) ?? null;

export const otherActiveEnemies = (state, victorId, downedId) =>
  livingFighters(state).filter((gladiator) =>
    gladiator.id !== victorId
    && gladiator.id !== downedId
    && areEnemies(state, findGladiator(state, victorId), gladiator),
  );

export const findMomentOfTruthCases = (state) => {
  if (!isAdvancedGame(state) || state.status === 'ended' || state.missus) {
    return [];
  }
  const cases = [];
  livingFighters(state).forEach((defender) => {
    if (defender.posture !== 'prone') {
      return;
    }
    const victor = momentOfTruthVictor(state, defender);
    if (!victor) {
      return;
    }
    // 17.353: ensnared mercy requires a held trident or sword and unused CFs.
    const ensnaredMercy = Boolean(defender.ensnared)
      && holdsMercyWeapon(victor)
      && unusedCombatFactors(victor) > 0;
    cases.push({
      loserId: defender.id,
      winnerId: victor.id,
      reason: ensnaredMercy ? 'ensnared' : (defender.conscious === false ? 'unconscious' : 'unableToMove'),
      rule: ensnaredMercy ? '17.353 / 19.1' : '19.1',
    });
  });
  return cases;
};

const applyMissusVerdict = (state, pending, rng) => {
  const loser = findGladiator(state, pending.loserId);
  const winner = findGladiator(state, pending.winnerId);
  const totals = matchCfTotals(loser);
  const dieRoll = totals.net <= 0 ? null : rolld6(rng);
  const lookup = lookupMissus(dieRoll ?? 1, totals.net);
  const spared = lookup.result === 'Up';

  pending.dieRoll = dieRoll;
  pending.attackCf = totals.attack;
  pending.defenseCf = totals.defense;
  pending.netCf = totals.net;
  pending.column = lookup.column;
  pending.columnLabel = lookup.columnLabel;
  pending.result = lookup.result;
  pending.spared = spared;
  pending.stage = 'verdict';
  pending.resolved = false;
  pending.rule = lookup.rule;

  if (spared) {
    loser.leftArena = true;
    loser.missus = 'spared';
    loser.posture = 'prone';
  } else {
    loser.missus = 'polliceVerso';
    killGladiator(state, loser, 'Pollice Verso — the crowd denied Missus', '19.22');
  }

  state.log.push({
    type: 'missusResolved',
    gladiatorId: loser.id,
    loserId: loser.id,
    winnerId: winner?.id ?? pending.winnerId,
    dieRoll,
    attackCf: totals.attack,
    defenseCf: totals.defense,
    netCf: totals.net,
    column: lookup.column,
    columnLabel: lookup.columnLabel,
    result: lookup.result,
    spared,
    verdict: spared ? 'Missus' : 'Pollice Verso',
    rule: '19.2 / 19.21 / 19.22 / 19.23',
  });

  state.missusHistory = [...(state.missusHistory ?? []), {...pending}];
  evaluateMatchEnd(state);
  return pending;
};

const resumeAfterDispatch = (state, explicit) => {
  if (explicit) {
    return explicit;
  }
  if (state.plotting && state.plotting.revealed === false && state.playMode !== 'sandbox') {
    return 'plotting';
  }
  if (state.phaseStep === 'combat' || state.combat) {
    return 'combat';
  }
  if (state.phaseStep === 'movement' && (state.pending?.collisions?.length || state.gladiators.some((entry) => entry.collidedThisPhase))) {
    return 'combat';
  }
  return 'movement';
};

export const beginMomentOfTruth = (state, {
  loserId,
  winnerId,
  rule = '19.1',
  reason = 'helpless',
  resume = null,
} = {}) => {
  if (!isAdvancedGame(state) || state.status === 'ended') {
    return state;
  }
  const loser = findGladiator(state, loserId);
  const winner = findGladiator(state, winnerId);
  if (!loser || !winner || !isActiveFighter(loser)) {
    return state;
  }

  if (state.missus && !state.missus.resolved) {
    state.pending = state.pending ?? {};
    const queue = [...(state.pending.momentOfTruthQueue ?? [])];
    const alreadyQueued = state.missus.loserId === loser.id
      || queue.some((entry) => entry.loserId === loser.id);
    if (!alreadyQueued) {
      queue.push({
        loserId: loser.id,
        winnerId: winner.id,
        rule,
        reason,
        resume: resumeAfterDispatch(state, resume),
      });
    }
    state.pending.momentOfTruthQueue = queue;
    return state;
  }

  const others = otherActiveEnemies(state, winner.id, loser.id);
  const lastArea = loser.lastWoundArea;
  const hits = lastArea == null ? 0 : (loser.woundHits?.[lastArea] ?? 0);
  // 21.25: the first wounding attack itself must cause the Moment of Truth.
  if (
    !loser.campaignKill
    && loser.unconsciousFromLastWound
    && lastArea != null
    && hits === 1
  ) {
    loser.campaignKill = {
      area: lastArea,
      turn: state.turn ?? 1,
      hits,
      kind: 'fast',
      momentOfTruth: true,
    };
  }
  state.missus = {
    stage: others.length ? 'choice' : 'appeal',
    loserId: loser.id,
    winnerId: winner.id,
    rule,
    reason,
    mayDispatch: others.length > 0,
    otherEnemyIds: others.map((entry) => entry.id),
    resolved: false,
    resume: resumeAfterDispatch(state, resume),
  };
  state.phaseStep = 'missus';
  state.combat = state.combat ?? null;
  state.log.push({
    type: 'momentOfTruth',
    loserId: loser.id,
    winnerId: winner.id,
    mayDispatch: others.length > 0,
    rule,
    reason,
  });

  if (others.length === 0) {
    const rng = rngFromState(state);
    applyMissusVerdict(state, state.missus, rng);
    state.rngState = rng.getState();
  }
  return state;
};

export const takeNextQueuedMomentOfTruth = (state) => {
  const queue = [...(state.pending?.momentOfTruthQueue ?? [])];
  while (queue.length) {
    const first = queue.shift();
    const loser = findGladiator(state, first?.loserId);
    const winner = findGladiator(state, first?.winnerId);
    if (loser && winner && isActiveFighter(loser)) {
      state.pending = state.pending ?? {};
      state.pending.momentOfTruthQueue = queue;
      return first;
    }
  }
  if (state.pending) {
    state.pending.momentOfTruthQueue = [];
  }
  return null;
};

export const openQueuedMomentOfTruth = (state, resume = null) => {
  if (state.missus && !state.missus.resolved) {
    return false;
  }
  const queued = takeNextQueuedMomentOfTruth(state);
  if (!queued) {
    return false;
  }
  beginMomentOfTruth(state, {...queued, resume: queued.resume ?? resume});
  return Boolean(state.missus && !state.missus.resolved);
};

export const takeNextProneCollision = (state) => {
  const queue = [...(state.pending?.proneCollisions ?? [])];
  while (queue.length) {
    const first = queue.shift();
    const loser = findGladiator(state, first?.loserId);
    if (loser && isActiveFighter(loser)) {
      state.pending = state.pending ?? {};
      state.pending.proneCollisions = queue;
      return first;
    }
  }
  if (state.pending) {
    state.pending.proneCollisions = [];
  }
  return null;
};

export const maybeBeginMomentOfTruth = (state, resume = null) => {
  const cases = findMomentOfTruthCases(state);
  if (!cases.length) {
    return false;
  }
  const nextResume = resume
    ?? (state.phaseStep === 'combat' || state.combat ? 'combat' : 'movement');
  beginMomentOfTruth(state, {...cases[0], resume: nextResume});
  return true;
};

export const chooseMissusAppeal = (state) => {
  const next = clone(state);
  if (next.phaseStep !== 'missus' || !next.missus || next.missus.stage === 'verdict') {
    throw new Error('There is no pending Moment of Truth appeal.');
  }
  const rng = rngFromState(next);
  applyMissusVerdict(next, next.missus, rng);
  next.rngState = rng.getState();
  return next;
};

export const chooseMissusDispatch = (state) => {
  const next = clone(state);
  if (next.phaseStep !== 'missus' || next.missus?.stage !== 'choice') {
    throw new Error('Dispatch is only available while another enemy remains active (19.24).');
  }
  const loser = findGladiator(next, next.missus.loserId);
  killGladiator(next, loser, 'Dispatched without appeal while another enemy remained active', '19.24');
  next.log.push({
    type: 'missusDispatched',
    loserId: next.missus.loserId,
    winnerId: next.missus.winnerId,
    rule: '19.24',
  });
  next.missus = {
    ...next.missus,
    stage: 'dispatched',
    result: 'Down',
    spared: false,
    resolved: true,
  };
  evaluateMatchEnd(next);
  return next;
};

export const acknowledgeMissusVerdict = (state) => {
  const next = clone(state);
  if (next.phaseStep !== 'missus' || next.missus?.stage !== 'verdict') {
    throw new Error('There is no Moment of Truth verdict to acknowledge.');
  }
  next.missus.resolved = true;
  next.missusHistory = (next.missusHistory ?? []).map((entry, index, all) =>
    index === all.length - 1 ? {...entry, resolved: true} : entry,
  );
  return next;
};

export const missusPending = (state) =>
  state?.phaseStep === 'missus' && state.missus && !state.missus.resolved;

export const assertMomentOfTruthResolved = (state) => {
  if (state?.missus && !state.missus.resolved) {
    throw new Error('The Moment of Truth must be resolved first.');
  }
};

export {livingEnemiesOf};
