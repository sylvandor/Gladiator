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
