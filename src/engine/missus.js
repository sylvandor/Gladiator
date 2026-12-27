import {missus} from '../data/index.js';
import {evaluateMatchEnd, killGladiator} from './damage.js';
import {cubeDistance} from './hex.js';
import {isInCombatFront} from './frontage.js';
import {createSeededRng, rolld6} from './rng.js';
import {
  areEnemies,
  isActiveFighter,
  livingEnemiesOf,
  livingFighters,
} from './teams.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

const findGladiator = (state, id) => state.gladiators.find((gladiator) => gladiator.id === id);

const rngFromState = (state) => {
  const rng = createSeededRng(state.seed ?? 0);
  if (state.rngState != null) {
    rng.setState(state.rngState);
  }
  return rng;
};

const holdsWeapon = (gladiator) =>
  Boolean(gladiator?.weapon?.held && !gladiator.weapon?.dropped && !gladiator.weapon?.useless);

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
  return {
    result: row?.[column] ?? 'Down',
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

const armedAdjacentVictor = (state, defender) =>
  livingFighters(state).find((gladiator) =>
    areEnemies(state, defender, gladiator)
    && gladiator.conscious !== false
    && gladiator.posture !== 'prone'
    && holdsWeapon(gladiator)
    && gladiator.position
    && defender.position
    && cubeDistance(gladiator.position, defender.position) === 1
    && isInCombatFront(gladiator, defender),
  ) ?? null;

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
    const helpless = Boolean(defender.ensnared)
      || defender.conscious === false
      || unableToMoveThisPhase(defender);
    if (!helpless) {
      return;
    }
    const victor = armedAdjacentVictor(state, defender);
    if (!victor) {
      return;
    }
    cases.push({
      loserId: defender.id,
      winnerId: victor.id,
      reason: defender.ensnared ? 'ensnared' : (defender.conscious === false ? 'unconscious' : 'unableToMove'),
      rule: defender.ensnared ? '17.353 / 19.1' : '19.1',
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

export const beginMomentOfTruth = (state, {
  loserId,
  winnerId,
  rule = '19.1',
  reason = 'helpless',
} = {}) => {
  if (!isAdvancedGame(state) || state.status === 'ended') {
    return state;
  }
  const loser = findGladiator(state, loserId);
  const winner = findGladiator(state, winnerId);
  if (!loser || !winner || !isActiveFighter(loser)) {
    return state;
  }

  const others = otherActiveEnemies(state, winner.id, loser.id);
  state.missus = {
    stage: others.length ? 'choice' : 'appeal',
    loserId: loser.id,
    winnerId: winner.id,
    rule,
    reason,
    mayDispatch: others.length > 0,
    otherEnemyIds: others.map((entry) => entry.id),
    resolved: false,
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

export const maybeBeginMomentOfTruth = (state) => {
  const cases = findMomentOfTruthCases(state);
  if (!cases.length) {
    return false;
  }
  beginMomentOfTruth(state, cases[0]);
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
  if (next.status !== 'ended') {
    next.missus = null;
    next.phaseStep = next.combat ? 'combat' : 'stunRecovery';
  }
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

export {livingEnemiesOf};
