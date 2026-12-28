import {describe, expect, it} from 'vitest';
import {
  advanceAiControllers,
  chooseMissusAppeal,
  chooseMissusDispatch,
  continueAfterMissus,
  createMatch,
  createSeededRng,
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
});
