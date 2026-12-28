import {findGladiator} from './movement.js';
import {
  parseOrder,
  specialAllowedWith,
} from './orders.js';
import {orderConsumesAllowance, validateOrder} from './legality.js';
import {maxPhasesThisTurn, turnMoveAllowance} from './endurance.js';
import {acknowledgeMissusVerdict, assertMomentOfTruthResolved, beginMomentOfTruth, maybeBeginMomentOfTruth, openQueuedMomentOfTruth, takeNextProneCollision} from './missus.js';
import {
  advancePhase,
  advancePhaseStep,
  emptyTurnPlots,
  initializeMatchProgress,
  PHASES_PER_TURN,
  resolveCombatHook,
} from './turn.js';
import {resumeNetEscapeAfterMissus} from './net.js';

const isProneReplotOrder = (notation) => {
  try {
    const order = parseOrder(notation);
    return order.family === 'KN' || order.family === 'RO';
  } catch (error) {
    console.error({
      code: 'PRONE_REPLOT_ORDER_PARSE_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return false;
  }
};

export const allowedToWriteOrdersNow = (gladiator) =>
  gladiator?.alive !== false
  && gladiator?.conscious !== false
  && (
    Boolean(gladiator?.mustStumble)
    || (gladiator?.phasesMovedThisTurn ?? 0) < maxPhasesThisTurn(gladiator)
  );

export const gladiatorsNeedingProneReplot = (state) => {
  if (!isSecretPlayMode(state) || state.status === 'ended') {
    return [];
  }
  if (state.phaseStep === 'combat' || state.phaseStep === 'missus' || state.phaseStep === 'netEscape') {
    return [];
  }
  return livingPlotters(state).filter((gladiator) =>
    (gladiator.posture ?? 'standing') === 'prone'
    && !gladiator.ensnared
    && allowedToWriteOrdersNow(gladiator)
    && Boolean(state.plotting?.revealed)
    && !isProneReplotOrder(plottedNotation(state, gladiator.id, state.phase)),
  );
};

const isProneReplot = (state) => Boolean(state.plotting?.replot);

const finishProneReplot = (state) => {
  const next = state;
  next.plotting.replot = null;
  next.plotting.revealed = true;
  next.plotting.stage = PLOTTING_STAGES.RESOLUTION;
  next.plotting.currentGladiatorId = null;
  next.log = [
    ...(next.log ?? []),
    {
      type: 'proneReplotCompleted',
      turn: next.turn,
      phase: next.phase,
      rule: '15.7 / 13.1',
    },
  ];
  return next;
};

const beginProneReplotIfNeeded = (state) => {
  const needed = gladiatorsNeedingProneReplot(state);
  if (needed.length === 0) {
    return state;
  }
  const next = state;
  const gladiatorIds = needed.map((gladiator) => gladiator.id);
  next.plotting.replot = {
    phase: next.phase,
    gladiatorIds,
  };
  next.plotting.revealed = false;
  next.plotting.stage = isSimultaneousSecretPlayMode(next)
    ? PLOTTING_STAGES.PLOTTING
    : PLOTTING_STAGES.HANDOFF;
  next.gladiators.forEach((gladiator) => {
    next.plotting.locked[gladiator.id] = !gladiatorIds.includes(gladiator.id);
  });
  next.plotting.currentGladiatorId = isSimultaneousSecretPlayMode(next)
    ? null
    : gladiatorIds[0];
  next.log = [
    ...(next.log ?? []),
    {
      type: 'proneReplotStarted',
      turn: next.turn,
      phase: next.phase,
      gladiatorIds,
      rule: '15.7 / 13.1',
    },
  ];
  return next;
};

export const PLAY_MODES = {
  SANDBOX: 'sandbox',
  HOTSEAT: 'hotseat',
  SOLO: 'solo',
  ONLINE: 'online',
};

const playModeOf = (stateOrMode) =>
  (typeof stateOrMode === 'string' ? stateOrMode : stateOrMode?.playMode);

export const isSecretPlayMode = (stateOrMode) => {
  const mode = playModeOf(stateOrMode);
  return mode === PLAY_MODES.HOTSEAT || mode === PLAY_MODES.SOLO || mode === PLAY_MODES.ONLINE;
};

export const isPassTheDevicePlayMode = (stateOrMode) => {
  const mode = playModeOf(stateOrMode);
  return mode === PLAY_MODES.HOTSEAT || mode === PLAY_MODES.SOLO;
};

export const isSimultaneousSecretPlayMode = (stateOrMode) =>
  playModeOf(stateOrMode) === PLAY_MODES.ONLINE;

export const PLOTTING_STAGES = {
  SANDBOX: 'sandbox',
  HANDOFF: 'handoff',
  PLOTTING: 'plotting',
  RESOLUTION: 'resolution',
};

const clone = (state) => JSON.parse(JSON.stringify(state));

export const isLivingPlotter = (gladiator) =>
  gladiator?.alive !== false && gladiator?.conscious !== false && !gladiator?.leftArena;

export const livingPlotters = (state) =>
  (state.gladiators ?? []).filter(isLivingPlotter);

export const plottedEntry = (state, gladiatorId, phase) =>
  state.plots?.[gladiatorId]?.[phase] ?? state.plots?.[gladiatorId]?.[String(phase)] ?? null;

export const plottedNotation = (state, gladiatorId, phase) => {
  const entry = plottedEntry(state, gladiatorId, phase);
  if (!entry || entry.hidden) {
    return '';
  }
  return entry.notation ?? '';
};

const lockedMap = (state) => {
  const locked = {};
  (state.gladiators ?? []).forEach((gladiator) => {
    locked[gladiator.id] = !isLivingPlotter(gladiator);
  });
  return locked;
};

export const defaultPlottingState = (state, playMode = PLAY_MODES.SANDBOX) => {
  const plotters = livingPlotters(state);
  const secret = isSecretPlayMode(playMode);
  const emptySecretTurn = secret && plotters.length === 0;
  return {
    stage: emptySecretTurn
      ? PLOTTING_STAGES.RESOLUTION
      : isSimultaneousSecretPlayMode(playMode)
        ? PLOTTING_STAGES.PLOTTING
        : (secret ? PLOTTING_STAGES.HANDOFF : PLOTTING_STAGES.SANDBOX),
    currentGladiatorId: isPassTheDevicePlayMode(playMode) ? (plotters[0]?.id ?? null) : null,
    locked: lockedMap(state),
    revealed: !secret || emptySecretTurn,
    reactionTimeSeconds: null,
  };
};

export const ensurePlottingState = (state) => {
  const next = state;
  next.playMode = next.playMode ?? PLAY_MODES.SANDBOX;
  next.plotting = next.plotting ?? defaultPlottingState(next, next.playMode);
  next.plotting.locked = next.plotting.locked ?? lockedMap(next);
  next.gladiators.forEach((gladiator) => {
    if (next.plotting.locked[gladiator.id] == null) {
      next.plotting.locked[gladiator.id] = !isLivingPlotter(gladiator);
    }
    next.plots[gladiator.id] = next.plots[gladiator.id] ?? emptyTurnPlots();
  });
  return next;
};

const nextUnlockedPlotter = (state, afterId = null) => {
  const plotters = livingPlotters(state);
  if (plotters.length === 0) {
    return null;
  }
  const start = afterId
    ? plotters.findIndex((gladiator) => gladiator.id === afterId) + 1
    : 0;
  for (let offset = 0; offset < plotters.length; offset += 1) {
    const gladiator = plotters[(start + offset) % plotters.length];
    if (!state.plotting.locked[gladiator.id]) {
      return gladiator.id;
    }
  }
  return null;
};

export const allPlotsLocked = (state) =>
  livingPlotters(state).every((gladiator) => Boolean(state.plotting?.locked?.[gladiator.id]));

export const beginSecretTurn = (state, playMode = null) => {
  const next = ensurePlottingState(initializeMatchProgress(clone(state)));
  next.playMode = isSecretPlayMode(playMode ?? next.playMode)
    ? (playMode ?? next.playMode)
    : PLAY_MODES.HOTSEAT;
  next.gladiators.forEach((gladiator) => {
    next.plots[gladiator.id] = next.plots[gladiator.id] ?? emptyTurnPlots();
    if (!isLivingPlotter(gladiator)) {
      next.plots[gladiator.id] = emptyTurnPlots();
    }
  });
  next.plotting = {
    ...defaultPlottingState(next, next.playMode),
    reactionTimeSeconds: state.plotting?.reactionTimeSeconds ?? null,
  };
  next.log = [
    ...(next.log ?? []),
    {
      type: 'hotseatTurnPlotStarted',
      turn: next.turn,
      playMode: next.playMode,
      rule: '4.2 / 6.1',
    },
  ];
  if (allPlotsLocked(next)) {
    return revealTurnPlots(next);
  }
  return next;
};

export const beginHotseatTurn = (state) => beginSecretTurn(state, PLAY_MODES.HOTSEAT);

export const setPlayMode = (state, mode) => {
  if (
    mode !== PLAY_MODES.SANDBOX
    && mode !== PLAY_MODES.HOTSEAT
    && mode !== PLAY_MODES.SOLO
    && mode !== PLAY_MODES.ONLINE
  ) {
    throw new Error(`Unknown play mode: ${mode}`);
  }
  const next = ensurePlottingState(initializeMatchProgress(clone(state)));
  next.playMode = mode;
  if (mode === PLAY_MODES.SANDBOX) {
    next.plotting = {
      ...defaultPlottingState(next, PLAY_MODES.SANDBOX),
      reactionTimeSeconds: next.plotting?.reactionTimeSeconds ?? null,
    };
    next.log = [...(next.log ?? []), {type: 'playModeChanged', playMode: mode}];
    return next;
  }
  next.log = [...(next.log ?? []), {type: 'playModeChanged', playMode: mode}];
  return beginSecretTurn(next, mode);
};

export const setReactionTimeLimit = (state, seconds) => {
  const next = ensurePlottingState(clone(state));
  next.plotting.reactionTimeSeconds = seconds == null || seconds === 0 ? null : Number(seconds);
  return next;
};

export const acknowledgeHandoff = (state) => {
  const next = ensurePlottingState(clone(state));
  assertMomentOfTruthResolved(next);
  if (!isSecretPlayMode(next)) {
    throw new Error('Pass-the-device handoff is only used in hotseat or solo mode.');
  }
  if (next.plotting.stage !== PLOTTING_STAGES.HANDOFF) {
    throw new Error('There is no pending pass-the-device handoff.');
  }
  if (!next.plotting.currentGladiatorId) {
    throw new Error('No gladiator is waiting to plot.');
  }
  next.plotting.stage = PLOTTING_STAGES.PLOTTING;
  next.log = [
    ...(next.log ?? []),
    {
      type: 'handoffAcknowledged',
      gladiatorId: next.plotting.currentGladiatorId,
      turn: next.turn,
    },
  ];
  return next;
};

const assertHotseatPlotWindow = (state, gladiatorId) => {
  if (!isSecretPlayMode(state)) {
    throw new Error('Turn plotting is only available in hotseat, solo, or online mode.');
  }
  if (!isProneReplot(state) && (state.plotting.revealed || state.plotting.stage === PLOTTING_STAGES.RESOLUTION)) {
    throw new Error('Turn plots are locked for this turn.');
  }
  if (state.plotting.locked[gladiatorId]) {
    throw new Error('This gladiator has already locked in a turn plot.');
  }
  if (isSimultaneousSecretPlayMode(state)) {
    if (state.plotting.stage !== PLOTTING_STAGES.PLOTTING) {
      throw new Error('Online turn plots can only be written while both players are plotting.');
    }
    return;
  }
  if (state.plotting.stage !== PLOTTING_STAGES.PLOTTING) {
    throw new Error('The current player must acknowledge the pass-the-device handoff first.');
  }
  if (state.plotting.currentGladiatorId !== gladiatorId) {
    throw new Error('Only the current plotting gladiator may write orders.');
  }
};

const notationOnlyErrors = (order) => {
  const errors = [];
  if (order.empty) {
    return errors;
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
  return errors;
};

const simulatedGladiator = (gladiator, used) => ({
  ...gladiator,
  phasesMovedThisTurn: used,
});

export const validateTurnPlot = (state, gladiatorId) => {
  const prepared = ensurePlottingState(initializeMatchProgress(clone(state)));
  const gladiator = findGladiator(prepared, gladiatorId);
  const errors = [];
  const phases = [];
  let used = gladiator.phasesMovedThisTurn ?? 0;
  const allowance = turnMoveAllowance(gladiator);
  const maxPhases = maxPhasesThisTurn(gladiator);

  if (!isLivingPlotter(gladiator)) {
    return {
      ok: true,
      errors: [],
      phases: [],
      allowanceUsed: 0,
      allowance,
    };
  }

  const firstPhase = prepared.phase ?? 1;
  const lastPhase = isProneReplot(prepared) ? firstPhase : PHASES_PER_TURN;
  for (let phase = firstPhase; phase <= lastPhase; phase += 1) {
    const notation = plottedNotation(prepared, gladiatorId, phase);
    let order;
    try {
      order = parseOrder(notation);
    } catch (error) {
      errors.push(`Phase ${phase}: ${error.message}`);
      phases.push({phase, notation, ok: false, errors: [error.message]});
      continue;
    }

    const phaseErrors = [];
    if (phase === prepared.phase) {
      const validation = validateOrder(
        prepared,
        simulatedGladiator(gladiator, used),
        notation,
      );
      phaseErrors.push(...validation.errors);
    } else {
      phaseErrors.push(...notationOnlyErrors(order));
      if (
        gladiator.mustStumble
        && (gladiator.posture ?? 'standing') !== 'prone'
        && phase === 1
        && order.family !== 'S'
      ) {
        phaseErrors.push('A stumble result must be plotted as S this phase (14.1).');
      }
      if (orderConsumesAllowance(order, gladiator) && used >= maxPhases && order.family !== 'S') {
        phaseErrors.push(`Movement allowance exhausted, including the one extra 16.4 phase (${allowance} + 1).`);
      }
    }

    if (phaseErrors.length > 0) {
      errors.push(...phaseErrors.map((message) => `Phase ${phase}: ${message}`));
    }

    phases.push({
      phase,
      notation,
      ok: phaseErrors.length === 0,
      errors: phaseErrors,
      consumesAllowance: orderConsumesAllowance(order, gladiator),
    });

    if (orderConsumesAllowance(order, gladiator)) {
      used += 1;
    }
  }

  if (used > maxPhases) {
    errors.push(
      `Turn plot uses ${used} movement phases, exceeding the allowance of ${allowance} plus one 16.4 phase.`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    phases,
    allowanceUsed: used,
    allowance,
    remaining: Math.max(0, allowance - used),
  };
};

export const remainingTurnPlotAllowance = (state, gladiatorId) => {
  const gladiator = findGladiator(state, gladiatorId);
  const allowance = turnMoveAllowance(gladiator);
  let used = gladiator.phasesMovedThisTurn ?? 0;
  const firstUnresolvedPhase = state.phase ?? 1;
  for (let phase = firstUnresolvedPhase; phase <= PHASES_PER_TURN; phase += 1) {
    try {
      const order = parseOrder(plottedNotation(state, gladiatorId, phase));
      if (orderConsumesAllowance(order, gladiator)) {
        used += 1;
      }
    } catch (error) {
      console.error({
        code: 'PLOT_ALLOWANCE_PARSE_FAILED',
        errorClass: error?.name ?? 'Error',
      });
      // Illegal drafts still occupy the strip; allowance is enforced at lock-in.
    }
  }
  return {
    allowance,
    used,
    remaining: Math.max(0, allowance - used),
    type: gladiator.type,
  };
};

export const plotTurnPhaseOrder = (state, gladiatorId, phase, orderInput) => {
  const next = ensurePlottingState(initializeMatchProgress(clone(state)));
  assertMomentOfTruthResolved(next);
  const phaseNumber = Number(phase);
  if (!Number.isInteger(phaseNumber) || phaseNumber < 1 || phaseNumber > PHASES_PER_TURN) {
    throw new Error(`Phase must be between 1 and ${PHASES_PER_TURN}.`);
  }

  assertHotseatPlotWindow(next, gladiatorId);

  if (isProneReplot(next) && phaseNumber !== next.phase) {
    throw new Error(`Rewrite only Phase ${next.phase} as KN or RO after falling prone (15.7, 13.1).`);
  }

  const gladiator = findGladiator(next, gladiatorId);
  const recoverRequested = Boolean(orderInput && typeof orderInput === 'object' && orderInput.recover);
  const recoverItemId = orderInput && typeof orderInput === 'object' ? (orderInput.recoverItemId ?? null) : null;
  const notation = orderInput == null || orderInput === ''
    ? ''
    : (typeof orderInput === 'string'
      ? orderInput
      : (orderInput.notation ?? orderInput.order ?? (orderInput.family || orderInput.standard
        ? parseOrder(orderInput).notation
        : '')));

  if (notation) {
    let order;
    try {
      order = parseOrder(notation);
    } catch (error) {
      throw error;
    }
    const notationErrors = notationOnlyErrors(order);
    if (notationErrors.length > 0) {
      const error = new Error(notationErrors.join(' '));
      error.validation = {ok: false, errors: notationErrors, order};
      throw error;
    }
    if (phaseNumber === next.phase) {
      const validation = validateOrder(next, gladiator, notation);
      if (!validation.ok) {
        const error = new Error(validation.errors.join(' '));
        error.validation = validation;
        throw error;
      }
      if (isProneReplot(next) && !isProneReplotOrder(notation)) {
        throw new Error('A prone gladiator must rewrite this phase as KN or RO (15.7, 13.1).');
      }
    }
  } else if (phaseNumber === next.phase) {
    const validation = validateOrder(next, gladiator, '');
    if (!validation.ok) {
      const error = new Error(validation.errors.join(' '));
      error.validation = validation;
      throw error;
    }
  }

  const parsed = notation ? parseOrder(notation) : null;
  const storedNotation = parsed?.notation ?? '';
  const recover = recoverRequested || parsed?.family === 'R';
  const targetId = orderInput && typeof orderInput === 'object' ? (orderInput.targetId ?? null) : null;
  next.plots[gladiatorId][phaseNumber] = storedNotation || recover
    ? {
      notation: storedNotation,
      recover,
      recoverItemId: recover ? recoverItemId : null,
      targetId: parsed?.net === '(TN)' ? targetId : null,
      plottedAt: {turn: next.turn, phase: phaseNumber},
    }
    : null;
  next.log = [
    ...(next.log ?? []),
    {
      type: 'turnPhasePlotted',
      gladiatorId,
      turn: next.turn,
      phase: phaseNumber,
      notation: storedNotation,
    },
  ];
  return next;
};

export const clearTurnPhaseOrder = (state, gladiatorId, phase) =>
  plotTurnPhaseOrder(state, gladiatorId, phase, '');

export const clearTurnPlot = (state, gladiatorId) => {
  const next = ensurePlottingState(initializeMatchProgress(clone(state)));
  assertMomentOfTruthResolved(next);
  assertHotseatPlotWindow(next, gladiatorId);
  if (isProneReplot(next)) {
    return plotTurnPhaseOrder(next, gladiatorId, next.phase, '');
  }
  next.plots[gladiatorId] = emptyTurnPlots();
  next.log = [
    ...(next.log ?? []),
    {type: 'turnPlotCleared', gladiatorId, turn: next.turn},
  ];
  return next;
};

const revealTurnPlots = (state) => {
  const next = state;
  next.plotting.revealed = true;
  next.plotting.stage = PLOTTING_STAGES.RESOLUTION;
  next.plotting.currentGladiatorId = null;
  if (!(next.missus && !next.missus.resolved)) {
    next.phaseStep = 'plot';
  }
  next.log = [
    ...(next.log ?? []),
    {
      type: 'turnPlotsRevealed',
      turn: next.turn,
      rule: '4.32 / 6.2',
    },
  ];
  return next;
};

export const lockGladiatorPlot = (state, gladiatorId) => {
  const next = ensurePlottingState(initializeMatchProgress(clone(state)));
  assertMomentOfTruthResolved(next);
  assertHotseatPlotWindow(next, gladiatorId);

  const validation = validateTurnPlot(next, gladiatorId);
  if (!validation.ok) {
    const error = new Error(validation.errors.join(' '));
    error.validation = validation;
    throw error;
  }

  next.plotting.locked[gladiatorId] = true;
  next.log = [
    ...(next.log ?? []),
    {
      type: isProneReplot(next) ? 'proneReplotLocked' : 'turnPlotLocked',
      gladiatorId,
      turn: next.turn,
      phase: next.phase,
      notation: plottedNotation(next, gladiatorId, next.phase),
      rule: isProneReplot(next) ? '15.7 / 13.1' : '4.2',
    },
  ];

  if (isProneReplot(next)) {
    const remainingId = (next.plotting.replot.gladiatorIds ?? []).find((id) => !next.plotting.locked[id]);
    if (remainingId) {
      next.plotting.stage = isSimultaneousSecretPlayMode(next)
        ? PLOTTING_STAGES.PLOTTING
        : PLOTTING_STAGES.HANDOFF;
      next.plotting.currentGladiatorId = isSimultaneousSecretPlayMode(next)
        ? null
        : remainingId;
      return next;
    }
    return finishProneReplot(next);
  }

  if (allPlotsLocked(next)) {
    return revealTurnPlots(next);
  }

  if (isSimultaneousSecretPlayMode(next)) {
    next.plotting.stage = PLOTTING_STAGES.PLOTTING;
    next.plotting.currentGladiatorId = null;
    return next;
  }

  next.plotting.stage = PLOTTING_STAGES.HANDOFF;
  next.plotting.currentGladiatorId = nextUnlockedPlotter(next, gladiatorId);
  return next;
};

export const reconcilePlottingAfterFighterRemoved = (state) => {
  const next = ensurePlottingState(state);
  if (!isSecretPlayMode(next) || next.plotting.revealed) {
    return next;
  }
  next.gladiators.forEach((gladiator) => {
    if (!isLivingPlotter(gladiator)) {
      next.plotting.locked[gladiator.id] = true;
    }
  });
  if (isProneReplot(next)) {
    const remainingIds = (next.plotting.replot.gladiatorIds ?? []).filter((id) =>
      isLivingPlotter(findGladiator(next, id)),
    );
    next.plotting.replot.gladiatorIds = remainingIds;
    const unlockedId = remainingIds.find((id) => !next.plotting.locked[id]);
    if (!unlockedId) {
      return finishProneReplot(next);
    }
    if (isSimultaneousSecretPlayMode(next)) {
      next.plotting.stage = PLOTTING_STAGES.PLOTTING;
      next.plotting.currentGladiatorId = null;
      return next;
    }
    const currentId = next.plotting.currentGladiatorId;
    const current = currentId ? findGladiator(next, currentId) : null;
    if (!current || !isLivingPlotter(current) || next.plotting.locked?.[currentId]) {
      next.plotting.currentGladiatorId = unlockedId;
      next.plotting.stage = PLOTTING_STAGES.HANDOFF;
    }
    return next;
  }
  if (allPlotsLocked(next)) {
    return revealTurnPlots(next);
  }
  if (isSimultaneousSecretPlayMode(next)) {
    next.plotting.stage = PLOTTING_STAGES.PLOTTING;
    next.plotting.currentGladiatorId = null;
    return next;
  }
  const currentId = next.plotting.currentGladiatorId;
  const current = currentId ? findGladiator(next, currentId) : null;
  if (!current || !isLivingPlotter(current) || next.plotting.locked?.[currentId]) {
    next.plotting.currentGladiatorId = nextUnlockedPlotter(next, currentId);
    next.plotting.stage = PLOTTING_STAGES.HANDOFF;
  }
  return next;
};

export const revealCurrentPhaseOrders = (state) => {
  const next = ensurePlottingState(clone(state));
  const orders = {};
  next.gladiators.forEach((gladiator) => {
    orders[gladiator.id] = plottedNotation(next, gladiator.id, next.phase);
  });
  next.log = [
    ...(next.log ?? []),
    {
      type: 'phaseOrdersRevealed',
      turn: next.turn,
      phase: next.phase,
      orders,
      rule: '4.32 / 6.2',
    },
  ];
  return next;
};

const resumeSecretPlottingAfterMissus = (state) => {
  const next = ensurePlottingState(clone(state));
  next.missus = null;
  next.phaseStep = 'plot';
  next.combat = next.combat ?? null;
  return reconcilePlottingAfterFighterRemoved(next);
};

const momentOfTruthOpen = (state) =>
  Boolean(state?.missus) || (state?.pending?.momentOfTruthQueue ?? []).length > 0;

const assertMissusStepHasOpenCase = (state) => {
  if (state?.phaseStep === 'missus' && !momentOfTruthOpen(state)) {
    throw new Error('The Moment of Truth step cannot remain without a pending or queued case.');
  }
  return state;
};

export const continueAfterMissus = (state) =>
  assertMissusStepHasOpenCase(continueAfterMissusUnlocked(state));

const continueAfterMissusUnlocked = (state) => {
  let next = clone(state);
  if (next.status === 'ended') {
    next.missus = null;
    if (next.phaseStep === 'missus') {
      next.phaseStep = 'plot';
    }
    return next;
  }
  if (next.phaseStep !== 'missus' || !next.missus) {
    throw new Error('There is no Moment of Truth to continue.');
  }
  if (next.missus.stage === 'choice' || next.missus.stage === 'appeal') {
    throw new Error('The Moment of Truth appeal must be resolved first.');
  }
  if (next.missus.stage === 'verdict' && !next.missus.resolved) {
    next = acknowledgeMissusVerdict(next);
  }
  if (next.status === 'ended') {
    next.missus = null;
    if (next.phaseStep === 'missus') {
      next.phaseStep = 'plot';
    }
    return next;
  }
  if (isSecretPlayMode(next) && !next.plotting?.revealed) {
    const dispatched = next.missus?.stage === 'dispatched';
    if (!dispatched) {
      const winner = findGladiator(next, next.missus?.winnerId);
      const loser = findGladiator(next, next.missus?.loserId);
      if (winner) {
        winner.appealSitOut = true;
      }
      if (loser) {
        loser.appealSitOut = true;
      }
    }
    next.missus = null;
    if (openQueuedMomentOfTruth(next, 'plotting')) {
      return next;
    }
    return resumeSecretPlottingAfterMissus(next);
  }
  const dispatched = next.missus?.stage === 'dispatched';
  const resume = next.missus?.resume ?? 'movement';
  next.missus = next.missus ? {...next.missus, resolved: true} : next.missus;
  if (dispatched) {
    next.missus = null;
    if (openQueuedMomentOfTruth(next, resume)) {
      return next;
    }
    const queued = takeNextProneCollision(next);
    if (queued) {
      beginMomentOfTruth(next, {...queued, resume});
      if (next.phaseStep === 'missus' && next.missus) {
        return next;
      }
    }
    if (maybeBeginMomentOfTruth(next, resume)) {
      return next;
    }
    if (resume === 'combat') {
      next.phaseStep = 'combat';
      return resolveCombatHook(next);
    }
    if (resume === 'stunRecovery') {
      next.phaseStep = 'stunRecovery';
      return advancePhase(next);
    }
    if (resume === 'netEscape') {
      next = resumeNetEscapeAfterMissus(next);
      if (next.phaseStep === 'combat' && !next.combat) {
        return resolveCombatHook(next);
      }
      return next;
    }
    if (resume === 'movement') {
      next.phaseStep = 'plot';
      return advancePhase(next);
    }
  }
  const winner = findGladiator(next, next.missus?.winnerId);
  const loser = findGladiator(next, next.missus?.loserId);
  if (winner) {
    winner.appealSitOut = true;
  }
  if (loser) {
    loser.appealSitOut = true;
  }
  next.missus = null;
  if (openQueuedMomentOfTruth(next, resume)) {
    return next;
  }
  const queued = takeNextProneCollision(next);
  if (queued) {
    beginMomentOfTruth(next, {...queued, resume});
    if (next.phaseStep === 'missus' && next.missus) {
      return next;
    }
  }
  if (maybeBeginMomentOfTruth(next, resume)) {
    return next;
  }
  if (resume === 'combat' || next.combat) {
    next.phaseStep = 'combat';
    return resolveCombatHook(next);
  }
  if (resume === 'stunRecovery') {
    next.phaseStep = 'stunRecovery';
    return advancePhase(next);
  }
  if (resume === 'netEscape') {
    next = resumeNetEscapeAfterMissus(next);
    if (next.phaseStep === 'combat' && !next.combat) {
      return resolveCombatHook(next);
    }
    return next;
  }
  next.phaseStep = 'plot';
  return advancePhase(next);
};

export const resolveNextPhase = (state) => {
  const current = ensurePlottingState(initializeMatchProgress(clone(state)));
  if (current.status === 'ended') {
    return current;
  }
  assertMomentOfTruthResolved(current);
  if (isSecretPlayMode(current)) {
    if (current.plotting.replot || !current.plotting.revealed || current.plotting.stage !== PLOTTING_STAGES.RESOLUTION) {
      throw new Error('All living gladiators must lock in secret plots before resolution (4.2, 6.2).');
    }
  }

  if (current.phaseStep === 'netEscape') {
    return current;
  }

  if (current.phaseStep === 'missus') {
    const advanced = advancePhase(current, {collisionChoices: current.collisionChoices ?? {}});
    if (isSecretPlayMode(advanced) && advanced.turn !== current.turn) {
      return beginSecretTurn(advanced, advanced.playMode);
    }
    return advanced;
  }

  if (current.phaseStep === 'combat') {
    if (current.combat && current.combat.stage !== 'resolved') {
      return current;
    }
    const advanced = advancePhase(current, {collisionChoices: current.collisionChoices ?? {}});
    if (isSecretPlayMode(advanced) && advanced.status !== 'ended') {
      return beginProneReplotIfNeeded(advanced);
    }
    return advanced;
  }

  let next = revealCurrentPhaseOrders(current);
  next = advancePhase(next, {collisionChoices: current.collisionChoices ?? {}});
  next.collisionChoices = current.collisionChoices ?? next.collisionChoices;

  if (next.status === 'ended') {
    if (isSecretPlayMode(next)) {
      next.plotting.stage = 'ended';
      next.plotting.revealed = true;
    }
    return next;
  }
  if (isSecretPlayMode(next) && next.plotting?.revealed && next.phaseStep !== 'combat') {
    next.plotting.stage = PLOTTING_STAGES.RESOLUTION;
    next.plotting.revealed = true;
  }
  if (isSecretPlayMode(next) && next.phaseStep === 'combat') {
    next.plotting.revealed = true;
  }
  if (
    isSecretPlayMode(next)
    && next.status !== 'ended'
    && next.phaseStep !== 'combat'
    && next.phaseStep !== 'missus'
    && next.phaseStep !== 'netEscape'
  ) {
    return beginProneReplotIfNeeded(next);
  }
  return next;
};

const hiddenTurnPlots = () => {
  const plots = emptyTurnPlots();
  for (let phase = 1; phase <= PHASES_PER_TURN; phase += 1) {
    plots[phase] = {hidden: true};
  }
  return plots;
};

const SECRET_PLOT_LOG_TYPES = new Set([
  'turnPhasePlotted',
  'phaseOrderPlotted',
  'turnPlotCleared',
  'turnPlotLocked',
  'proneReplotLocked',
  'aiTurnPlotted',
]);

const SECRET_COMBAT_LOG_TYPES = new Set([
  'combatAllocated',
  'combatAllocationLocked',
  'aiCombatAllocated',
]);

const SECRET_NET_ESCAPE_LOG_TYPES = new Set([
  'netFreeAllocated',
  'netFreeLocked',
  'dragCfAllocated',
  'dragCfLocked',
  'aiNetEscapeAllocated',
]);

const redactSecretLog = (state, gladiatorId, {plotsRevealed}) => {
  const combatHidden = combatAllocationsHidden(state);
  return (state.log ?? []).map((entry) => {
    if (!entry.gladiatorId || entry.gladiatorId === gladiatorId) {
      return entry;
    }
    if (!plotsRevealed && SECRET_PLOT_LOG_TYPES.has(entry.type)) {
      return {
        ...entry,
        notation: null,
        phases: null,
        recover: null,
        hidden: true,
      };
    }
    if (combatHidden && SECRET_COMBAT_LOG_TYPES.has(entry.type)) {
      return {
        ...entry,
        allocation: null,
        hidden: true,
      };
    }
    if (
      state.netEscape
      && netEscapeChoiceHidden(state, entry.type)
      && SECRET_NET_ESCAPE_LOG_TYPES.has(entry.type)
    ) {
      return {
        ...entry,
        netFree: null,
        cf: null,
        hidden: true,
      };
    }
    return entry;
  });
};

const combatAllocationsHidden = (state) =>
  Boolean(state.combat) && !state.combat.revealed && state.combat.stage !== 'resolved';

const redactCombatAllocations = (state, gladiatorId) => {
  if (!combatAllocationsHidden(state) || !state.combat?.allocations) {
    return state;
  }
  Object.keys(state.combat.allocations).forEach((id) => {
    if (id !== gladiatorId) {
      state.combat.allocations[id] = {hidden: true, locked: Boolean(state.combat.locked?.[id])};
    }
  });
  return state;
};

export const getRedactedStateForPlayer = (state, gladiatorId) => {
  const next = clone(state);
  ensurePlottingState(next);
  const plotsRevealed = !isSecretPlayMode(next) || Boolean(next.plotting.revealed);
  if (!plotsRevealed) {
    Object.keys(next.plots ?? {}).forEach((id) => {
      if (id !== gladiatorId) {
        next.plots[id] = hiddenTurnPlots();
      }
    });
  }

  next.log = redactSecretLog(next, gladiatorId, {plotsRevealed});
  if (combatAllocationsHidden(next)) {
    next.gladiators.forEach((gladiator) => {
      if (gladiator.id === gladiatorId || !next.combat?.locked?.[gladiator.id]) {
        return;
      }
      const locked = state.combat?.allocations?.[gladiator.id];
      if (!locked || locked.hidden) {
        return;
      }
      const attack = (locked.attacks ?? []).reduce((sum, entry) => sum + (Number(entry.cf) || 0), 0);
      const defense = Object.values(locked.defense ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
      gladiator.cfAllocatedAttack = Math.max(0, (gladiator.cfAllocatedAttack ?? 0) - attack);
      gladiator.cfAllocatedDefense = Math.max(0, (gladiator.cfAllocatedDefense ?? 0) - defense);
    });
  }
  const redactedCombat = redactCombatAllocations(next, gladiatorId);
  return redactNetEscape(redactedCombat, gladiatorId);
};

const netEscapeFreeingHidden = (state) =>
  Boolean(state.netEscape) && !state.netEscape.revealed;

const netEscapeDragHidden = (state) =>
  Boolean(state.netEscape)
  && state.netEscape.stage === 'drag'
  && !state.netEscape.dragRevealed;

const netEscapeChoiceHidden = (state, type) => {
  if (type === 'dragCfAllocated' || type === 'dragCfLocked' || type === 'aiNetEscapeAllocated') {
    return netEscapeDragHidden(state) || netEscapeFreeingHidden(state);
  }
  return netEscapeFreeingHidden(state);
};

const redactNetEscape = (state, gladiatorId) => {
  if (!state.netEscape) {
    return state;
  }
  if (netEscapeFreeingHidden(state)) {
    Object.keys(state.netEscape.allocations ?? {}).forEach((id) => {
      if (id !== gladiatorId) {
        state.netEscape.allocations[id] = {
          hidden: true,
          locked: Boolean(state.netEscape.locked?.[id]),
        };
      }
    });
  }
  if (netEscapeDragHidden(state) || netEscapeFreeingHidden(state)) {
    Object.keys(state.netEscape.drag ?? {}).forEach((id) => {
      if (id !== gladiatorId) {
        state.netEscape.drag[id] = {
          hidden: true,
          locked: Boolean(state.netEscape.drag[id]?.locked),
          targetId: state.netEscape.drag[id]?.targetId ?? null,
        };
      }
    });
  }
  return state;
};

export const turnPlotAllowanceLabel = (state, gladiatorId) => {
  const info = remainingTurnPlotAllowance(state, gladiatorId);
  const gladiator = findGladiator(state, gladiatorId);
  const typeLabel = gladiator.type
    ? gladiator.type.charAt(0).toUpperCase() + gladiator.type.slice(1)
    : '';
  return `${info.remaining}/${info.allowance} ${typeLabel}`.trim();
};
