import {cubeDistance, cubeEquals} from './hex.js';
import {previewOrderGeometry} from './movement.js';
import {
  parseOrder,
  specialAllowedWith,
} from './orders.js';
import {handsInUse} from './equipment.js';
import {maxPhasesThisTurn, turnMoveAllowance} from './endurance.js';
import {holdsShield, holdsWeapon} from './possessions.js';

export const remainingAllowance = (gladiator) => {
  const used = gladiator.phasesMovedThisTurn ?? 0;
  return Math.max(0, turnMoveAllowance(gladiator) - used);
};

export const itemsRecoverableBy = (state, gladiator) =>
  (state.droppedItems ?? []).filter((item) =>
    item.position && gladiator.position && cubeDistance(item.position, gladiator.position) <= 1,
  );

export const itemInHex = (state, hex) =>
  (state.droppedItems ?? []).find((item) => cubeEquals(item.position, hex)) ?? null;

export const orderConsumesAllowance = (order, gladiator) => {
  void gladiator;
  if (!order || order.empty) {
    return false;
  }
  if (order.family === 'S' && order.turns.length === 0) {
    return false;
  }
  return true;
};

const consumesAllowance = orderConsumesAllowance;

export const validateOrder = (state, gladiator, orderInput, {allowIllegal = false} = {}) => {
  const errors = [];
  let order;

  try {
    order = parseOrder(orderInput);
  } catch (error) {
    return {ok: false, errors: [error.message], order: null};
  }

  if (!gladiator.alive) {
    errors.push('A dead gladiator cannot plot movement.');
  }
  if (gladiator.conscious === false) {
    errors.push('An unconscious gladiator cannot plot movement.');
  }

  const prone = (gladiator.posture ?? 'standing') === 'prone';
  if (gladiator.mustStumble && !prone && order.family !== 'S') {
    errors.push('A stumble result must be plotted as S this phase (14.1).');
  }

  if (order.empty) {
    if (gladiator.mustStumble && !prone) {
      errors.push('A stumbling gladiator must plot S, even if movement allowance is exhausted.');
    }
    const posture = gladiator.posture ?? 'standing';
    const used = gladiator.phasesMovedThisTurn ?? 0;
    const canWriteMove = gladiator.conscious !== false
      && gladiator.alive !== false
      && (used < maxPhasesThisTurn(gladiator) || gladiator.mustStumble);
    if (posture === 'prone' && canWriteMove && !gladiator.ensnared) {
      errors.push('A prone gladiator must plot KN or RO (13.1, 15.7).');
    }
    return {ok: errors.length === 0, errors, order, consumesAllowance: false};
  }

  if (order.standardCount !== 1) {
    errors.push('Only one standard action may be plotted in a phase (6.21).');
  }
  if (!order.standard) {
    errors.push('A phase order must include one standard action.');
  }
  if (order.family === 'RO' && !order.rollDirection) {
    errors.push('A roll must be written as RO-FL, RO-FR, RO-BL, or RO-BR.');
  }

  const posture = gladiator.posture ?? 'standing';
  if (posture === 'prone' && gladiator.ensnared) {
    errors.push('A prone gladiator ensnared in a net may not plot any movement action (17.354).');
  } else if (posture === 'prone' && !['KN', 'RO'].includes(order.family)) {
    errors.push('A prone gladiator must plot KN or RO (13.1, 15.7).');
  }
  if (posture !== 'prone' && order.family === 'RO') {
    errors.push('RO can only be used by a prone gladiator.');
  }
  if (posture === 'kneeling' && order.family === 'RO') {
    errors.push('RO must start from the prone position (13.1).');
  }

  if (order.quick && ['C', 'KN', 'X'].includes(order.family)) {
    errors.push('Quick Move (Q) cannot combine with C, KN, or X (6.4).');
  }
  if (order.specials.filter((token) => token === '(Q)').length > 1) {
    errors.push('Quick Move (Q) cannot be used more than once (errata 6.4).');
  }

  if (order.family) {
    order.specialKinds.forEach((kind) => {
      if (!kind) {
        errors.push('Unknown special action in the phase order.');
        return;
      }
      if (!specialAllowedWith(order.family, kind)) {
        const alreadyExplained = errors.some((message) =>
          message.includes(kind) || (kind === '(Q)' && message.includes('Quick Move')),
        );
        if (!alreadyExplained) {
          errors.push(`${kind} is not allowed with standard action ${order.family}.`);
        }
      }
    });
  }

  if (order.family === 'S' && order.turns.length > 1) {
    errors.push('A stumble allows only one (L) or (R) special action.');
  }
  if (
    order.family === 'S'
    && remainingAllowance(gladiator) <= 0
    && order.specials.length > 0
  ) {
    errors.push('No special actions are allowed with S after the movement allowance is exhausted.');
  }

  if (order.specials.filter((token) => /^\(K[1-6]\)$/.test(token)).length > 1) {
    errors.push('Only one (K#) kick is allowed per movement phase.');
  }
  if (order.kick && ['B', 'SBL', 'SBR', 'KN'].includes(order.family)) {
    errors.push('(K#) cannot combine with a backward or kneeling standard action.');
  }

  const netTokens = order.specials.filter((token) =>
    ['(TN)', '(SN)', '(RN)'].includes(token) || /^\(LN[123]\)$/.test(token),
  );
  if (netTokens.length > 1) {
    errors.push('Only one net special action is allowed per phase.');
  }
  if (order.net === '(RN)' && order.specials.length > 1) {
    errors.push('No other special action can combine with (RN).');
  }
  if (['(TN)', '(SN)'].includes(order.net) || /^\(LN[123]\)$/.test(order.net ?? '')) {
    if (gladiator.type !== 'retiarius' && !(gladiator.net?.held)) {
      errors.push('Net attacks (TN), (LN#), and (SN) require a Retiarius or a held net.');
    }
  }
  if (order.net && /^\(LN/.test(order.net) && ![1, 2, 3].includes(order.layHex)) {
    errors.push('Lay Net must specify hex 1, 2, or 3 as (LN1), (LN2), or (LN3).');
  }

  if (gladiator.ensnared && (gladiator.posture ?? 'standing') === 'prone') {
    errors.push('A prone ensnared gladiator may not plot movement (17.354).');
  } else if (gladiator.ensnared && order.specials.length > 0) {
    errors.push('An ensnared gladiator may move but may not plot special actions (17.355).');
  }
  if (gladiator.ensnared && (gladiator.posture ?? 'standing') === 'prone' && !order.empty) {
    errors.push('A prone gladiator ensnared in a net may not plot any movement action (17.354).');
  }
  if (order.net && order.net !== '(RN)') {
    const kind = order.net === '(TN)' ? 'TN' : order.net === '(SN)' ? 'SN' : 'LN';
    if (gladiator.netLockUntilIndex && ((state.turn - 1) * 8 + state.phase) < gladiator.netLockUntilIndex) {
      errors.push('A recent toss or swing prohibits any net attack this phase (17.31, 17.41, 17.51).');
    }
    if (!(gladiator.net?.held && !gladiator.net?.dropped)) {
      errors.push('The net must be held to make a net attack (17.1).');
    }
    if (gladiator.type !== 'retiarius' && holdsWeapon(gladiator) && holdsShield(gladiator)) {
      errors.push('A non-Retiarius may use a net only without both a shield and another weapon (17.9).');
    }
    const available = Math.max(0, (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0));
    const cost = kind === 'TN' ? 6 : kind === 'SN' ? 4 : 2;
    if (available < cost) {
      errors.push(`A ${kind} net attack requires ${cost} remaining CFs (17.2, 17.7).`);
    }
  }
  if (order.net === '(RN)' && gladiator.ensnared) {
    errors.push('An ensnared gladiator cannot Repel Net (17.355).');
  }

  if (order.family === 'R') {
    if (itemsRecoverableBy(state, gladiator).length === 0) {
      errors.push('R requires a dropped weapon, shield, or net in the current or an adjacent hex.');
    }
    if (handsInUse(gladiator) >= 2) {
      errors.push('A gladiator with both hands occupied cannot recover an item (12.6).');
    }
  }

  if (order.kick) {
    const preview = previewOrderGeometry(gladiator, order);
    const kickIndex = order.tokens.findIndex((token) => /^\(K[1-6]\)$/.test(token));
    const standardIndex = order.tokens.findIndex((token) => token === order.standard);
    const kickHex = kickIndex > standardIndex ? preview.position : gladiator.position;
    if (!itemInHex(state, kickHex)) {
      errors.push('(K#) requires a dropped item in the hex at the moment of the kick (12.7).');
    }
  }

  const used = gladiator.phasesMovedThisTurn ?? 0;
  if (consumesAllowance(order, gladiator) && used >= maxPhasesThisTurn(gladiator) && order.family !== 'S') {
    errors.push(`Movement allowance exhausted, including the one extra 16.4 phase (${turnMoveAllowance(gladiator)} + 1).`);
  }

  void allowIllegal;

  return {
    ok: errors.length === 0,
    errors,
    order,
    consumesAllowance: consumesAllowance(order, gladiator),
  };
};

export const validatePhasePlots = (state) => {
  const results = {};
  state.gladiators.forEach((gladiator) => {
    const plotted = state.plots?.[gladiator.id]?.[state.phase] ?? state.plots?.[gladiator.id]?.[String(state.phase)];
    results[gladiator.id] = validateOrder(state, gladiator, plotted?.notation ?? plotted ?? '');
  });
  return results;
};
