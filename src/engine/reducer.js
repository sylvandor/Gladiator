import {applyStandardMove, applyTurn, findGladiator} from './movement.js';
import {createMatch} from './setup.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

export const reduce = (state, action) => {
  if (!action || typeof action.type !== 'string') {
    throw new Error('Action must include a type');
  }

  switch (action.type) {
    case 'SETUP_MATCH':
      return createMatch(action.payload ?? {});
    case 'REPLACE_STATE':
      return clone(action.payload);
    case 'MOVE_GLADIATOR': {
      const next = clone(state);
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
  players: [],
  gladiators: [],
  log: [],
});
