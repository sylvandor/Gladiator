import {describe, expect, it} from 'vitest';
import {
  advanceAiControllers,
  applyOnlineAction,
  chooseMissusAppeal,
  chooseMissusDispatch,
  commitAiCombatAllocation,
  commitAiNetEscape,
  commitAiTurnPlot,
  continueAfterMissus,
  createMatch,
  createOnlineRoom,
  createSeededRng,
  joinOnlineRoom,
  resolveCombatPhase,
  resolveNextPhase,
  voluntarySurrender,
} from '../src/engine/index.js';

const characteristics = {tr: 10, st: 2, ag: 2, con: 4, w: 12};
const TYPES = ['medium', 'light', 'heavy', 'retiarius'];

const livingIds = (state) =>
  (state.gladiators ?? [])
    .filter((gladiator) => gladiator.alive !== false && !gladiator.leftArena)
    .map((gladiator) => gladiator.id);

const fingerprint = (state) => JSON.stringify({
  status: state.status,
  turn: state.turn,
  phase: state.phase,
  phaseStep: state.phaseStep,
  plotting: state.plotting?.stage,
  revealed: state.plotting?.revealed,
  replot: state.plotting?.replot ?? null,
  combat: state.combat?.stage ?? null,
  combatRevealed: state.combat?.revealed ?? null,
  net: state.netEscape?.stage ?? null,
  missus: state.missus?.stage ?? null,
  log: (state.log ?? []).length,
  living: livingIds(state),
});

const startAiMatch = ({seed, count, advancedGame}) => createMatch({
  seed,
  playMode: 'solo',
  advancedGame,
  gladiators: Array.from({length: count}, (_, index) => ({
    type: TYPES[index],
    name: `AI${index + 1}`,
    controller: 'ai',
    aiStyle: ['balanced', 'aggressive', 'cautious', 'balanced'][index],
    overrides: {armorRoll: 4, characteristics},
  })),
});

const maybeSurrender = (state, step, rng) => {
  const living = livingIds(state);
  if (living.length < 3 || state.phaseStep === 'missus' || state.status === 'ended') {
    return state;
  }
  if (rng() > 0.18) {
    return state;
  }
  const loserId = living[Math.floor(rng() * living.length)];
  try {
    return voluntarySurrender(state, loserId);
  } catch {
    return state;
  }
};

const momentOfTruthOpen = (state) =>
  Boolean(state.missus) || (state.pending?.momentOfTruthQueue ?? []).length > 0;

const assertMissusStepInvariant = (state, seed, step) => {
  if (!momentOfTruthOpen(state) && state.phaseStep === 'missus') {
    throw new Error(`Match ${seed} left the Moment of Truth step with no pending or queued case at step ${step}`);
  }
};

const playUntilProgressStops = (state, {seed, surrenderRng, limit = 700}) => {
  let next = state;
  let last = fingerprint(next);
  let stalled = 0;
  for (let step = 1; step <= limit && next.status !== 'ended'; step += 1) {
    next = maybeSurrender(next, step, surrenderRng);
    next = advanceAiControllers(next, {rng: createSeededRng(seed + step)});
    if (next.status === 'ended') {
      break;
    }
    if (next.phaseStep === 'missus') {
      if (next.missus?.stage === 'choice') {
        next = next.missus.mayDispatch ? chooseMissusDispatch(next) : chooseMissusAppeal(next);
      } else if (next.missus?.stage === 'verdict' || next.missus?.resolved || next.missus?.stage === 'dispatched') {
        next = continueAfterMissus(next);
      } else if (!next.missus) {
        throw new Error(`Match ${seed} waited on a missing Moment of Truth at step ${step}`);
      }
    } else if (next.phaseStep === 'combat' && next.combat?.revealed && next.combat.stage !== 'resolved') {
      next = resolveCombatPhase(next);
    } else if (next.phaseStep === 'combat' && next.combat?.stage === 'resolved') {
      next = advanceAiControllers(next, {rng: createSeededRng(seed + step + 31)});
      if (next.status !== 'ended' && next.phaseStep !== 'missus') {
        next = resolveNextPhase(next);
      }
    } else if (next.plotting?.stage === 'resolution' && next.phaseStep !== 'netEscape') {
      next = resolveNextPhase(next);
    }

    assertMissusStepInvariant(next, seed, step);
    const current = fingerprint(next);
    if (current === last) {
      stalled += 1;
      if (stalled >= 3) {
        throw new Error(`Match ${seed} stopped making progress at step ${step}: ${current}`);
      }
    } else {
      stalled = 0;
      last = current;
    }
  }
  return next;
};

const ONLINE_CODES = ['GLAD-7K2M', 'GLAD-8N3P', 'GLAD-9Q4R', 'GLAD-2S5T', 'GLAD-3U6V', 'GLAD-4W7X'];

const onlineRoomFromMatch = (state, seed, code) => {
  let room = createOnlineRoom({
    code,
    matchOptions: {
      seed,
      playMode: 'online',
      advancedGame: state.advancedGame,
      gladiators: state.gladiators.map((gladiator, index) => ({
        id: gladiator.id,
        playerId: `p${index + 1}`,
        name: gladiator.name,
        type: gladiator.type,
        controller: 'ai',
        overrides: {armorRoll: 4, characteristics},
      })),
    },
  });
  for (let index = 1; index < state.gladiators.length; index += 1) {
    room = joinOnlineRoom(room).room;
  }
  room.state = {
    ...room.state,
    gladiators: room.state.gladiators.map((gladiator) => ({...gladiator, controller: 'ai'})),
  };
  return room;
};

const applyOnlineAdvance = (room, actionId) => applyOnlineAction(room, {
  seatToken: room.seats[0].seatToken,
  expectedVersion: room.version,
  actionId,
  action: {type: 'advanceStep'},
}).room;

const driveOnlineAiChoices = (state, {seed, step}) => {
  let next = state;
  if (next.phaseStep === 'missus' && next.missus && !next.missus.resolved) {
    return advanceAiControllers(next, {rng: createSeededRng(seed + step + 13)});
  }
  if (!next.plotting?.revealed && next.plotting?.stage === 'plotting') {
    livingIds(next).forEach((gladiatorId) => {
      if (!next.plotting.locked?.[gladiatorId]) {
        next = commitAiTurnPlot(next, gladiatorId, {rng: createSeededRng(seed + step)});
      }
    });
  }
  if (next.phaseStep === 'netEscape' && next.netEscape) {
    const pending = next.netEscape.stage === 'drag'
      ? Object.keys(next.netEscape.drag ?? {}).filter((id) => !next.netEscape.drag[id]?.locked)
      : livingIds(next).filter((id) => next.gladiators.find((gladiator) => gladiator.id === id)?.ensnared
        && !next.netEscape.locked?.[id]);
    pending.forEach((gladiatorId) => {
      next = commitAiNetEscape(next, gladiatorId);
    });
  }
  if (next.phaseStep === 'combat' && next.combat && !next.combat.revealed && next.combat.stage !== 'resolved') {
    const engagedIds = [...new Set((next.combat.engagements ?? []).flatMap((engagement) => engagement.gladiatorIds ?? []))];
    engagedIds.forEach((gladiatorId) => {
      const gladiator = next.gladiators.find((entry) => entry.id === gladiatorId);
      if (
        gladiator
        && gladiator.alive !== false
        && !gladiator.leftArena
        && !gladiator.appealSitOut
        && gladiator.conscious !== false
        && !next.combat.locked?.[gladiatorId]
      ) {
        next = commitAiCombatAllocation(next, gladiatorId, {rng: createSeededRng(seed + step + 7)});
      }
    });
  }
  if (next.phaseStep === 'combat' && next.combat?.stage === 'resolved') {
    next = advanceAiControllers(next, {rng: createSeededRng(seed + step + 31)});
  }
  return next;
};

const playOnlineUntilProgressStops = (room, {seed, surrenderRng, limit = 700}) => {
  let nextRoom = room;
  let last = fingerprint(nextRoom.state);
  let stalled = 0;
  for (let step = 1; step <= limit && nextRoom.state.status !== 'ended'; step += 1) {
    let state = maybeSurrender(nextRoom.state, step, surrenderRng);
    state = driveOnlineAiChoices(state, {seed, step});
    nextRoom = {...nextRoom, state};
    assertMissusStepInvariant(nextRoom.state, seed, step);
    const canAdvance = nextRoom.state.status !== 'ended' && (
      (nextRoom.state.phaseStep === 'missus' && (nextRoom.state.missus?.stage === 'verdict' || nextRoom.state.missus?.resolved))
      || (nextRoom.state.plotting?.revealed && nextRoom.state.phaseStep !== 'netEscape' && nextRoom.state.phaseStep !== 'missus'
        && !(nextRoom.state.phaseStep === 'combat' && nextRoom.state.combat && !nextRoom.state.combat.revealed))
    );
    if (canAdvance) {
      nextRoom = applyOnlineAdvance(nextRoom, `adv-${seed}-${step}`);
    }
    const current = fingerprint(nextRoom.state);
    if (current === last) {
      stalled += 1;
      if (stalled >= 3) {
        throw new Error(`Online match ${seed} stopped making progress at step ${step}: ${current}`);
      }
    } else {
      stalled = 0;
      last = current;
    }
  }
  return nextRoom.state;
};

describe('seeded multiplayer AI progress', () => {
  const cases = [
    {seed: 11, count: 3, advancedGame: false},
    {seed: 29, count: 3, advancedGame: true},
    {seed: 47, count: 4, advancedGame: false},
    {seed: 83, count: 4, advancedGame: true},
    {seed: 101, count: 3, advancedGame: false},
    {seed: 149, count: 4, advancedGame: true},
  ];

  it('keeps 3- and 4-player Basic and Advanced AI matches moving, including occasional surrenders', {timeout: 15000}, () => {
    cases.forEach(({seed, count, advancedGame}) => {
      const started = startAiMatch({seed, count, advancedGame});
      const finished = playUntilProgressStops(started, {
        seed,
        surrenderRng: createSeededRng(seed + 900),
      });
      expect(finished.status, `seed ${seed} ${count}p ${advancedGame ? 'advanced' : 'basic'} ended`).toBe('ended');
    });
  });

  it('keeps 3- and 4-player Basic and Advanced matches moving through the online advance path', {timeout: 30000}, () => {
    cases.forEach(({seed, count, advancedGame}, index) => {
      const started = startAiMatch({seed, count, advancedGame});
      const room = onlineRoomFromMatch({...started, advancedGame, gladiators: started.gladiators}, seed, ONLINE_CODES[index]);
      const finished = playOnlineUntilProgressStops(room, {
        seed,
        surrenderRng: createSeededRng(seed + 900),
      });
      expect(finished.status, `online seed ${seed} ${count}p ${advancedGame ? 'advanced' : 'basic'} ended`).toBe('ended');
    });
  });
});
