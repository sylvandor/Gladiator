import {applyStandardMove, applyTurn, findGladiator} from './movement.js';
import {
  acknowledgeCombatHandoff,
  allocateCombatFactors,
  lockCombatAllocation,
  resolveCombatPhase,
} from './combat.js';
import {
  acknowledgeHandoff,
  clearTurnPhaseOrder,
  clearTurnPlot,
  lockGladiatorPlot,
  plotTurnPhaseOrder,
  resolveNextPhase,
  setPlayMode,
  setReactionTimeLimit,
} from './plotting.js';
import {createMatch} from './setup.js';
import {
  advancePhase,
  advancePhaseStep,
  clearPhaseOrder,
  dropItem,
  plotPhaseOrder,
} from './turn.js';
import {throwHeldItem} from './equipment.js';
import {parseOrder} from './orders.js';
import {voluntarySurrender} from './surrender.js';
import {
  acknowledgeMissusVerdict,
  chooseMissusAppeal,
  chooseMissusDispatch,
} from './missus.js';
import {continueAfterMissus} from './plotting.js';
import {
  abandonNet,
  acknowledgeNetEscapeHandoff,
  allocateDragCf,
  allocateNetFree,
  dropGrabbedNet,
  lockDragCf,
  lockNetFree,
} from './net.js';
import {resolveCombatHook} from './turn.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

const canonicalOrderNotation = (orderInput) => {
  if (orderInput == null || orderInput === '') {
    return '';
  }
  if (typeof orderInput === 'string') {
    return orderInput;
  }
  return parseOrder(orderInput).notation;
};

export const reduce = (state, action) => {
  if (!action || typeof action.type !== 'string') {
    throw new Error('Action must include a type');
  }

  switch (action.type) {
    case 'SETUP_MATCH':
      return createMatch(action.payload ?? {});
    case 'REPLACE_STATE':
      return clone(action.payload);
    case 'PLOT_PHASE_ORDER':
      return plotPhaseOrder(
        state,
        action.payload?.gladiatorId,
        {
          notation: action.payload?.order ?? action.payload?.notation ?? '',
          recover: Boolean(action.payload?.recover),
          recoverItemId: action.payload?.recoverItemId ?? null,
          targetId: action.payload?.targetId ?? null,
        },
      );
    case 'CLEAR_PHASE_ORDER':
      return clearPhaseOrder(state, action.payload?.gladiatorId);
    case 'ADVANCE_PHASE':
      return advancePhase(state, action.payload ?? {});
    case 'ADVANCE_PHASE_STEP':
      return advancePhaseStep(state);
    case 'SET_PLAY_MODE':
      return setPlayMode(state, action.payload?.playMode ?? action.payload?.mode);
    case 'SET_REACTION_TIME_LIMIT':
      return setReactionTimeLimit(state, action.payload?.seconds ?? null);
    case 'ACKNOWLEDGE_HANDOFF':
      return acknowledgeHandoff(state);
    case 'PLOT_TURN_PHASE_ORDER':
      return plotTurnPhaseOrder(
        state,
        action.payload?.gladiatorId,
        action.payload?.phase,
        {
          notation: canonicalOrderNotation(action.payload?.order ?? action.payload?.notation ?? ''),
          recover: Boolean(action.payload?.recover),
          recoverItemId: action.payload?.recoverItemId ?? null,
          targetId: action.payload?.targetId ?? null,
        },
      );
    case 'CLEAR_TURN_PHASE_ORDER':
      return clearTurnPhaseOrder(state, action.payload?.gladiatorId, action.payload?.phase);
    case 'CLEAR_TURN_PLOT':
      return clearTurnPlot(state, action.payload?.gladiatorId);
    case 'LOCK_TURN_PLOT':
      return lockGladiatorPlot(state, action.payload?.gladiatorId);
    case 'RESOLVE_NEXT_PHASE':
      return resolveNextPhase(state);
    case 'ACKNOWLEDGE_COMBAT_HANDOFF':
      return acknowledgeCombatHandoff(state);
    case 'ACKNOWLEDGE_NET_ESCAPE_HANDOFF':
      return acknowledgeNetEscapeHandoff(state);
    case 'ALLOCATE_COMBAT_FACTORS':
      return allocateCombatFactors(state, action.payload?.gladiatorId, action.payload?.allocation ?? action.payload);
    case 'LOCK_COMBAT_ALLOCATION':
      return lockCombatAllocation(
        state,
        action.payload?.gladiatorId,
        action.payload?.allocation ?? null,
      );
    case 'RESOLVE_COMBAT_PHASE':
      return resolveCombatPhase(state);
    case 'DROP_ITEM':
      return dropItem(state, action.payload ?? {});
    case 'THROW_ITEM':
      return throwHeldItem(state, action.payload ?? {});
    case 'SURRENDER':
      return voluntarySurrender(state, action.payload?.gladiatorId);
    case 'MISSUS_APPEAL':
      return chooseMissusAppeal(state);
    case 'MISSUS_DISPATCH':
      return continueAfterMissus(chooseMissusDispatch(state));
    case 'ACKNOWLEDGE_MISSUS':
      return acknowledgeMissusVerdict(state);
    case 'CONTINUE_AFTER_MISSUS':
      return continueAfterMissus(state);
    case 'ALLOCATE_NET_FREE':
      return allocateNetFree(state, action.payload?.gladiatorId, action.payload?.netFree);
    case 'LOCK_NET_FREE': {
      const locked = lockNetFree(state, action.payload?.gladiatorId, action.payload?.netFree ?? null);
      if (locked.phaseStep === 'combat' && !locked.combat) {
        return resolveCombatHook(locked);
      }
      return locked;
    }
    case 'ALLOCATE_DRAG_CF':
      return allocateDragCf(state, action.payload?.gladiatorId, action.payload?.cf);
    case 'LOCK_DRAG_CF': {
      const locked = lockDragCf(state, action.payload?.gladiatorId, action.payload?.cf ?? null);
      if (locked.phaseStep === 'combat' && !locked.combat) {
        return resolveCombatHook(locked);
      }
      return locked;
    }
    case 'ABANDON_NET':
      return abandonNet(state, action.payload?.gladiatorId);
    case 'DROP_GRABBED_NET':
      return dropGrabbedNet(state, action.payload ?? {});
    case 'MOVE_GLADIATOR': {
      const next = clone(state);
      if (next.missus && !next.missus.resolved) {
        throw new Error('The Moment of Truth must be resolved first.');
      }
      const gladiator = findGladiator(next, action.payload?.gladiatorId);
      applyStandardMove(gladiator, action.payload?.action);
      next.log = [
        ...(next.log ?? []),
        {
          type: 'gladiatorMoved',
          gladiatorId: gladiator.id,
          action: action.payload.action,
          position: gladiator.position,
        },
      ];
      return next;
    }
    case 'TURN_GLADIATOR': {
      const next = clone(state);
      if (next.missus && !next.missus.resolved) {
        throw new Error('The Moment of Truth must be resolved first.');
      }
      const gladiator = findGladiator(next, action.payload?.gladiatorId);
      applyTurn(gladiator, action.payload?.direction);
      next.log = [
        ...(next.log ?? []),
        {
          type: 'gladiatorTurned',
          gladiatorId: gladiator.id,
          direction: action.payload.direction,
          facing: gladiator.facing,
        },
      ];
      return next;
    }
    default:
      throw new Error(`Unknown action type: ${action.type}`);
  }
};

export const createEmptyState = () => ({
  version: 1,
  seed: null,
  rngState: null,
  status: 'empty',
  turn: 0,
  phase: 0,
  phaseStep: 'plot',
  players: [],
  gladiators: [],
  droppedItems: [],
  nextDroppedItemSeq: 0,
  plots: {},
  executed: {},
  pending: {recoveries: [], kicks: [], netActions: [], collisions: []},
  combat: null,
  playMode: 'sandbox',
  plotting: {
    stage: 'sandbox',
    currentGladiatorId: null,
    locked: {},
    revealed: true,
    reactionTimeSeconds: null,
  },
  log: [],
});
