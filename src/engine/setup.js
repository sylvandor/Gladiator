import {createGladiator} from './gladiator.js';
import {startingPlacement} from './placement.js';
import {createSeededRng} from './rng.js';
import {STATE_VERSION} from './serialize.js';
import {beginSecretTurn, isSecretPlayMode} from './plotting.js';
import {initializeMatchProgress} from './turn.js';

const assertPlayerCount = (count) => {
  if (count < 2 || count > 4) {
    throw new Error(`A match requires 2-4 players, got ${count}`);
  }
};

export const createMatch = ({
  seed = 1981,
  players,
  gladiators,
  playMode = 'sandbox',
} = {}) => {
  const setups = gladiators ?? players;
  if (!Array.isArray(setups)) {
    throw new Error('Match setup requires a gladiators array');
  }

  assertPlayerCount(setups.length);

  const rng = createSeededRng(seed);
  const usedCounterIds = new Set();
  const opponentIsRetiarius = setups.some((entry) => entry.type === 'retiarius');
  const placement = startingPlacement(setups.length);

  const created = setups.map((entry, index) => {
    const gladiator = createGladiator({
      id: entry.id ?? `g${index + 1}`,
      playerId: entry.playerId ?? `p${index + 1}`,
      name: entry.name,
      type: entry.type,
      rng,
      usedCounterIds,
      overrides: entry.overrides ?? {},
      opponentIsRetiarius,
    });

    return {
      ...gladiator,
      controller: entry.controller === 'ai' ? 'ai' : 'human',
      aiStyle: entry.aiStyle ?? 'balanced',
      position: placement[index].position,
      facing: placement[index].facing,
    };
  });

  const match = {
    version: STATE_VERSION,
    seed,
    rngState: rng.getState(),
    status: 'ready',
    turn: 1,
    phase: 1,
    players: created.map((gladiator) => ({
      id: gladiator.playerId,
      gladiatorId: gladiator.id,
    })),
    gladiators: created,
    droppedItems: [],
    nextDroppedItemSeq: 0,
    plots: {},
    executed: {},
    pending: {recoveries: [], kicks: [], netActions: [], collisions: []},
    combat: null,
    phaseStep: 'plot',
    playMode,
    log: [
      {
        type: 'matchCreated',
        seed,
        playerCount: created.length,
      },
    ],
  };

  const ready = initializeMatchProgress(match);
  return isSecretPlayMode(playMode) ? beginSecretTurn(ready, playMode) : ready;
};
