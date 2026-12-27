import {applyConsciousness} from './damage.js';
import {rolld6} from './rng.js';

const typeModifier = (type) => {
  if (type === 'light') {
    return -1;
  }
  if (type === 'heavy') {
    return 1;
  }
  return 0;
};

export const turnMoveAllowance = (gladiator) => {
  const lost = gladiator.lostMovementPhases ?? 0;
  const penalty = gladiator.endurance?.allowancePenalty ?? 0;
  return Math.max(0, (gladiator.moveAllowance ?? 0) - lost - penalty);
};

export const maxPhasesThisTurn = (gladiator) => turnMoveAllowance(gladiator) + 1;

export const applyEnduranceAtTurnStart = (state, rng) => {
  const turn = state.turn ?? 1;
  if (turn < 2) {
    return [];
  }
  const results = [];
  state.gladiators.forEach((gladiator) => {
    if (gladiator.alive === false) {
      return;
    }
    gladiator.endurance = gladiator.endurance ?? {losses: 0, exceededAllowance: false, allowancePenalty: 0};
    const exceeded = Boolean(gladiator.endurance.exceededAllowance);
    gladiator.endurance.allowancePenalty = exceeded ? 2 : 0;
    const turnNumber = turn + (exceeded ? 1 : 0);
    const die = rolld6(rng);
    const con = gladiator.characteristics?.con ?? 0;
    const modifier = typeModifier(gladiator.type);
    const total = die + turnNumber + modifier - con;
    const lost = total >= 6;
    if (lost) {
      gladiator.cf.current -= 1;
      gladiator.endurance.losses = (gladiator.endurance.losses ?? 0) + 1;
      applyConsciousness(state, gladiator);
    }
    gladiator.endurance.exceededAllowance = false;
    const entry = {
      type: 'enduranceChecked',
      gladiatorId: gladiator.id,
      die,
      turnNumber,
      modifier,
      con,
      total,
      lost,
      cf: gladiator.cf.current,
      allowancePenalty: gladiator.endurance.allowancePenalty,
      rule: '16.2 / 16.3 / 16.4',
    };
    results.push(entry);
    state.log = [...(state.log ?? []), entry];
  });
  return results;
};

export const markAllowanceExceeded = (gladiator) => {
  gladiator.endurance = gladiator.endurance ?? {losses: 0, exceededAllowance: false, allowancePenalty: 0};
  const used = gladiator.phasesMovedThisTurn ?? 0;
  if (used > turnMoveAllowance(gladiator)) {
    gladiator.endurance.exceededAllowance = true;
  }
};
