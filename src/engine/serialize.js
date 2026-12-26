const STATE_VERSION = 1;

export const serializeGameState = (state) => JSON.stringify(state);

export const deserializeGameState = (payload) => {
  const state = typeof payload === 'string' ? JSON.parse(payload) : payload;

  if (!state || typeof state !== 'object') {
    throw new Error('Game state must be an object');
  }
  if (state.version !== STATE_VERSION) {
    throw new Error(`Unsupported game state version: ${state.version}`);
  }
  if (!Array.isArray(state.gladiators) || !Array.isArray(state.players)) {
    throw new Error('Game state is missing players or gladiators');
  }

  return {
    ...state,
    droppedItems: state.droppedItems ?? [],
    plots: state.plots ?? {},
    executed: state.executed ?? {},
    phaseStep: state.phaseStep ?? 'plot',
  };
};

export {STATE_VERSION};
