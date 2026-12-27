import {describe, expect, it} from 'vitest';
import {
  acknowledgeMissusVerdict,
  advanceAiControllers,
  applyMultiOpponentPivots,
  beginCombatPhase,
  beginMomentOfTruth,
  chooseMissusAppeal,
  chooseMissusDispatch,
  continueAfterMissus,
  createMatch,
  createOnlineRoom,
  createSetupDraft,
  cube,
  cubeDistance,
  deserializeGameState,
  detectEngagements,
  evaluateMatchEnd,
  executeMovementStep,
  getRedactedStateForPlayer,
  joinOnlineRoom,
  lockCombatAllocation,
  lookupMissus,
  matchCfTotals,
  matchOptionsFromDraft,
  neighborInDirection,
  plotPhaseOrder,
  plotTurnPhaseOrder,
  acknowledgeHandoff,
  redactRoomForSeat,
  resolveCombatPhase,
  resolveNextPhase,
  serializeGameState,
  setSetupAdvancedGame,
  setSetupCombatMode,
  setSetupPlayMode,
  startingPlacement,
  validateAllocation,
  voluntarySurrender,
} from '../src/engine/index.js';
import {tables} from '../src/data/index.js';

const characteristics = {tr: 12, st: 2, ag: 1, con: 4, w: 14};

const DEFAULT_TYPES = ['medium', 'medium', 'light', 'heavy'];

const fighter = (index, extra = {}) => ({
  type: extra.type ?? DEFAULT_TYPES[index] ?? 'medium',
  name: extra.name ?? `G${index + 1}`,
  controller: extra.controller ?? 'human',
  teamId: extra.teamId ?? null,
  overrides: {
    armorRoll: 4,
    characteristics,
  },
});

const startedMatch = ({
  count = 2,
  playMode = 'sandbox',
  advancedGame = false,
  combatMode = 'ffa',
  controllers = [],
} = {}) => createMatch({
  seed: 1981,
  playMode,
  advancedGame,
  combatMode,
  gladiators: Array.from({length: count}, (_, index) => fighter(index, {
    controller: controllers[index] ?? 'human',
    name: ['Spartacus', 'Crixus', 'Flamma', 'Commodus'][index],
  })),
});

const withGladiator = (state, id, patch) => ({
  ...state,
  gladiators: state.gladiators.map((gladiator) => (
    gladiator.id === id ? {...gladiator, ...patch} : gladiator
  )),
});

const placeFacing = (state, id, position, facing, extra = {}) =>
  withGladiator(state, id, {position, facing, ...extra});

const origin = cube(0, 0, 0);
const north = neighborInDirection(origin, 0);
const south = neighborInDirection(origin, 3);
const northeast = neighborInDirection(origin, 1);
const northwest = neighborInDirection(origin, 5);

const plotAndMove = (state, plots) => {
  let next = state;
  Object.entries(plots).forEach(([gladiatorId, notation]) => {
    next = plotPhaseOrder(next, gladiatorId, notation);
  });
  return executeMovementStep(next);
};

describe('19 Missus chart and Moment of Truth', () => {
  it('matches the printed 1981 Missus Chart, including automatic Down at net 0 or less', () => {
    expect(tables.missus.table['3']).toEqual(['Down', 'Down', 'Down', 'Up', 'Up']);
    expect(tables.missus.table['4']).toEqual(['Down', 'Down', 'Up', 'Up', 'Up']);
    expect(lookupMissus(1, 0).result).toBe('Down');
    expect(lookupMissus(6, 0).automatic).toBe(true);
    expect(lookupMissus(2, 61).result).toBe('Up');
    expect(lookupMissus(3, 40).result).toBe('Down');
    expect(lookupMissus(3, 50).result).toBe('Up');
    expect(lookupMissus(4, 20).result).toBe('Down');
    expect(lookupMissus(4, 31).result).toBe('Up');
    expect(lookupMissus(5, 10).result).toBe('Down');
    expect(lookupMissus(5, 16).result).toBe('Up');
    expect(lookupMissus(6, 1).result).toBe('Up');
    expect(lookupMissus(1, 80).result).toBe('Down');
  });

  it('records match CF totals from locked allocations for the Missus net', () => {
    const gladiator = {cfAllocatedAttack: 40, cfAllocatedDefense: 12, netCfSpentMatch: 6};
    expect(matchCfTotals(gladiator)).toEqual({attack: 46, defense: 12, net: 34});
  });

  it('opens Moment of Truth on a 7.4 prone collision in the Advanced Game', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    let state = startedMatch({advancedGame: true});
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {
      posture: 'prone',
      phasesMovedThisTurn: 6,
      cfAllocatedAttack: 0,
      cfAllocatedDefense: 8,
    });
    state = plotAndMove(state, {g1: 'C', g2: ''});
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.loserId).toBe('g2');
    expect(state.log.some((entry) => entry.type === 'proneCollisionSurrender')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'missusResolved')).toBe(true);
    expect(state.missus.result).toBe('Down');
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
    expect(state.status).toBe('ended');
    expect(state.victory.winnerId).toBe('g1');
  });

  it('grants Missus on a high net CF and lets the spared gladiator leave alive', () => {
    let state = startedMatch({advancedGame: true});
    state = withGladiator(state, 'g2', {
      cfAllocatedAttack: 80,
      cfAllocatedDefense: 0,
    });
    state = beginMomentOfTruth(state, {
      loserId: 'g2',
      winnerId: 'g1',
      rule: '19.1',
    });
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.stage).toBe('verdict');
    if (state.missus.dieRoll === 1) {
      expect(state.missus.result).toBe('Down');
    } else {
      expect(state.missus.spared).toBe(true);
      expect(state.gladiators.find((entry) => entry.id === 'g2').leftArena).toBe(true);
      expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(true);
      expect(state.victory.missus[0].spared).toBe(true);
    }
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.missus.result).toBe(state.missus.result);
    expect(restored.advancedGame).toBe(true);
  });

  it('lets the victor dispatch instead of appealing while another enemy remains (19.24)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = beginMomentOfTruth(state, {loserId: 'g2', winnerId: 'g1', rule: '19.1'});
    expect(state.missus.stage).toBe('choice');
    expect(state.missus.mayDispatch).toBe(true);
    state = chooseMissusDispatch(state);
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
    expect(state.status).not.toBe('ended');
    expect(state.log.some((entry) => entry.type === 'missusDispatched')).toBe(true);
  });

  it('resumes secret plotting after a Moment of Truth during the plot step', () => {
    let state = startedMatch({count: 3, playMode: 'hotseat', advancedGame: true});
    state = acknowledgeHandoff(state);
    state = voluntarySurrender(state, 'g1');
    expect(state.phaseStep).toBe('missus');
    state = state.missus.stage === 'choice' ? chooseMissusDispatch(state) : state;
    if (state.phaseStep === 'missus' && state.missus?.stage === 'verdict') {
      state = continueAfterMissus(state);
    } else if (state.phaseStep === 'missus') {
      state = continueAfterMissus(state);
    }
    expect(state.status).not.toBe('ended');
    expect(state.gladiators.find((entry) => entry.id === 'g1').alive).toBe(false);
    expect(state.phaseStep).toBe('plot');
    expect(state.plotting.revealed).toBe(false);
    expect(['g2', 'g3']).toContain(state.plotting.currentGladiatorId);
  });

  it('opens Moment of Truth on Advanced Game voluntary surrender', () => {
    let state = startedMatch({advancedGame: true, count: 3});
    state = voluntarySurrender(state, 'g2');
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.loserId).toBe('g2');
    expect(state.missus.stage).toBe('choice');
    expect(state.status).not.toBe('ended');
  });

  it('keeps Basic Game 7.4 as an immediate surrender without a Missus roll', () => {
    let state = startedMatch({advancedGame: false});
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0, {posture: 'prone', phasesMovedThisTurn: 6});
    state = plotAndMove(state, {g1: 'F', g2: ''});
    expect(state.status).toBe('ended');
    expect(state.missus).toBeFalsy();
  });
});

describe('3-player free-for-all', () => {
  it('places three gladiators with nearest pairs four hexes apart', () => {
    const placement = startingPlacement(3);
    expect(placement).toHaveLength(3);
    placement.forEach((entry, index) => {
      const distances = placement
        .filter((_, other) => other !== index)
        .map((other) => cubeDistance(entry.position, other.position));
      expect(Math.min(...distances)).toBe(4);
    });
    const state = startedMatch({count: 3});
    expect(state.gladiators).toHaveLength(3);
    expect(state.combatMode).toBe('ffa');
    expect(new Set(state.gladiators.map((entry) => `${entry.position.q},${entry.position.r}`)).size).toBe(3);
  });

  it('resolves a three-way same-hex collision without stacking or crashing', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', neighborInDirection(origin, 0), 3);
    state = placeFacing(state, 'g2', neighborInDirection(origin, 2), 5);
    state = placeFacing(state, 'g3', neighborInDirection(origin, 4), 1);
    state = plotAndMove(state, {g1: 'F', g2: 'F', g3: 'F'});
    const keys = state.gladiators.map((entry) => `${entry.position.q},${entry.position.r},${entry.position.s}`);
    expect(new Set(keys).size).toBe(3);
    expect(state.log.some((entry) => entry.type === 'collisionsDetected' || entry.type === 'collisionResolved')).toBe(true);
  });

  it('ends a free-for-all only when one gladiator remains active', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = withGladiator(state, 'g3', {alive: false, conscious: false});
    state = beginMomentOfTruth(state, {loserId: 'g2', winnerId: 'g1'});
    if (state.missus.stage === 'verdict' && !state.missus.spared) {
      expect(state.status).toBe('ended');
      expect(state.victory.winnerId).toBe('g1');
    } else if (state.missus.stage === 'choice') {
      state = chooseMissusDispatch(state);
      expect(state.status).toBe('ended');
    }
  });
});

describe('4-player 2v2 team combat', () => {
  it('assigns Team A / Team B and ignores teammates as engagements', () => {
    let draft = createSetupDraft({playerCount: 4, seed: 1981});
    draft = setSetupAdvancedGame(draft, true);
    draft = setSetupCombatMode(draft, 'team');
    const options = matchOptionsFromDraft(draft);
    expect(options.combatMode).toBe('team');
    expect(options.gladiators.map((entry) => entry.teamId)).toEqual(['A', 'A', 'B', 'B']);

    let state = startedMatch({count: 4, combatMode: 'team', advancedGame: true});
    expect(state.gladiators.map((entry) => entry.teamId)).toEqual(['A', 'A', 'B', 'B']);
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = placeFacing(state, 'g4', northeast, 4);
    const engagements = detectEngagements(state);
    expect(engagements.length).toBeGreaterThan(0);
    expect(engagements.every((entry) => {
      const [left, right] = entry.gladiatorIds.map((id) => state.gladiators.find((gladiator) => gladiator.id === id));
      return left.teamId !== right.teamId;
    })).toBe(true);
  });

  it('awards team victory when one team has no remaining active fighters', () => {
    let state = startedMatch({count: 4, combatMode: 'team', advancedGame: true});
    state = withGladiator(state, 'g3', {alive: false, conscious: false});
    state = withGladiator(state, 'g4', {alive: false, conscious: false});
    evaluateMatchEnd(state);
    expect(state.status).toBe('ended');
    expect(state.victory.winnerTeamId).toBe('A');
    expect(state.victory.winnerName).toBe('Team A');
  });
});

describe('multi-opponent frontage and CF allocation', () => {
  it('pivots a gladiator attacked by two adjacent foes before positional modifiers (20.2)', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    const pivots = applyMultiOpponentPivots(state);
    expect(pivots.some((entry) => entry.gladiatorId === 'g1' && entry.rule === '20.2')).toBe(true);
    const begun = beginCombatPhase(state);
    expect(begun.state.combat.engagements.length).toBeGreaterThan(1);
  });

  it('lets a gladiator split legal CF across two adjacent opponents and body areas', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', northwest, 2);
    state = beginCombatPhase(state).state;
    const poolCheck = validateAllocation(state, 'g1', {
      attacks: [
        {area: 2, cf: 3, order: 1, targetId: 'g2'},
        {area: 1, cf: 3, order: 2, targetId: 'g3'},
      ],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    expect(poolCheck.ok).toBe(true);
    expect(validateAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 3, order: 1, targetId: 'g2'}],
      defense: {},
    }).ok).toBe(true);
    expect(validateAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {},
    }).ok).toBe(false);
  });

  it('resolves split attacks against two defenders in one combat phase', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', northwest, 2);
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [
        {area: 2, cf: 2, order: 1, targetId: 'g2'},
        {area: 4, cf: 2, order: 2, targetId: 'g3'},
      ],
      defense: {1: 2, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g3', {
      attacks: [{area: 5, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 1, 5: 0},
    });
    state = resolveCombatPhase(state);
    expect(state.combat.stage).toBe('resolved');
    const defenders = new Set((state.combat.results ?? []).map((entry) => entry.defenderId));
    expect(defenders.has('g2') || defenders.has('g3') || defenders.has('g1')).toBe(true);
    expect((state.combat.results ?? []).some((entry) => entry.attackerId === 'g1' && entry.defenderId === 'g2')).toBe(true);
    expect((state.combat.results ?? []).some((entry) => entry.attackerId === 'g1' && entry.defenderId === 'g3')).toBe(true);
  });
});

describe('AI 3–4 player and 2v2 simulation', () => {
  const playUntilEnded = (state, limit = 800) => {
    let next = state;
    let guard = 0;
    while (next.status !== 'ended' && guard < limit) {
      guard += 1;
      next = advanceAiControllers(next);
      if (next.status === 'ended') {
        break;
      }
      if (next.phaseStep === 'missus') {
        if (next.missus?.stage === 'choice') {
          next = next.missus.mayDispatch ? chooseMissusDispatch(next) : chooseMissusAppeal(next);
        } else if (next.missus?.stage === 'verdict' || next.missus?.resolved) {
          next = continueAfterMissus(next);
        }
        continue;
      }
      if (next.phaseStep === 'combat' && next.combat && !next.combat.revealed) {
        continue;
      }
      if (next.phaseStep === 'combat' && next.combat?.revealed && next.combat.stage !== 'resolved') {
        next = resolveCombatPhase(next);
        continue;
      }
      if (next.phaseStep === 'combat' && next.combat?.stage === 'resolved') {
        next = advanceAiControllers(next);
        if (next.status === 'ended' || next.phaseStep === 'missus') {
          continue;
        }
        next = resolveNextPhase(next);
        continue;
      }
      if (next.plotting?.stage === 'resolution') {
        next = resolveNextPhase(next);
        continue;
      }
      break;
    }
    return {state: next, guard};
  };

  it('plays a 3-player free-for-all with AI to a legal result', {timeout: 20000}, () => {
    const state = startedMatch({
      count: 3,
      playMode: 'hotseat',
      advancedGame: true,
      controllers: ['ai', 'ai', 'ai'],
    });
    const finished = playUntilEnded(state);
    expect(finished.state.status).toBe('ended');
    expect(finished.state.victory).toBeTruthy();
    const active = finished.state.gladiators.filter((entry) => entry.alive !== false && !entry.leftArena);
    expect(active.length).toBeLessThanOrEqual(1);
  });

  it('plays a 4-player 2v2 team match with AI to a team result', {timeout: 20000}, () => {
    const state = startedMatch({
      count: 4,
      playMode: 'hotseat',
      advancedGame: true,
      combatMode: 'team',
      controllers: ['ai', 'ai', 'ai', 'ai'],
    });
    const finished = playUntilEnded(state, 900);
    expect(finished.state.status).toBe('ended');
    expect(['A', 'B', null]).toContain(finished.state.victory.winnerTeamId ?? null);
    const livingA = finished.state.gladiators.filter((entry) => entry.teamId === 'A' && entry.alive !== false && !entry.leftArena);
    const livingB = finished.state.gladiators.filter((entry) => entry.teamId === 'B' && entry.alive !== false && !entry.leftArena);
    expect(livingA.length === 0 || livingB.length === 0 || finished.state.victory.draw).toBe(true);
  });
});

describe('3–4 seat online rooms and redaction', () => {
  const onlineOptions = (count, combatMode = 'ffa') => ({
    seed: 1981,
    advancedGame: true,
    combatMode,
    gladiators: Array.from({length: count}, (_, index) => ({
      id: `g${index + 1}`,
      playerId: `p${index + 1}`,
      name: `G${index + 1}`,
      type: DEFAULT_TYPES[index],
      teamId: combatMode === 'team' ? (index < 2 ? 'A' : 'B') : null,
      overrides: {armorRoll: 4, characteristics},
    })),
  });

  it('creates a 4-seat room, fills every seat, and redacts secret plots per player', () => {
    let room = createOnlineRoom({
      code: 'GLAD-4K9P',
      matchOptions: onlineOptions(4, 'team'),
      origin: 'https://example.test',
    });
    expect(room.seats).toHaveLength(4);
    expect(room.state.gladiators).toHaveLength(4);
    expect(room.state.combatMode).toBe('team');
    const host = room.seats[0];
    const guests = [];
    for (let index = 0; index < 3; index += 1) {
      const joined = joinOnlineRoom(room);
      room = joined.room;
      guests.push(joined.seat);
    }
    expect(room.status).toBe('playing');
    expect(room.seats.every((seat) => seat.joined)).toBe(true);

    room = {
      ...room,
      state: plotTurnPhaseOrder(room.state, 'g1', 1, 'F'),
    };
    const hostView = redactRoomForSeat(room, host);
    const guestView = redactRoomForSeat(room, guests[0]);
    expect(hostView.state.plots.g1[1].notation).toBe('F');
    expect(guestView.state.plots.g1[1]).toEqual({hidden: true});
    expect(guestView.state.rngState).toBeUndefined();
    const redacted = getRedactedStateForPlayer(room.state, 'g2');
    expect(redacted.plots.g1[1]).toEqual({hidden: true});
    expect(redacted.gladiators).toHaveLength(4);
    expect(JSON.stringify(guestView)).not.toContain(host.seatToken);
  });

  it('allows a 3-seat free-for-all online room', () => {
    const room = createOnlineRoom({
      code: 'GLAD-7Q2M',
      matchOptions: onlineOptions(3),
    });
    expect(room.seats).toHaveLength(3);
    expect(room.state.combatMode).toBe('ffa');
    const onlineDraft = setSetupPlayMode(createSetupDraft({playerCount: 3, seed: 7}), 'online');
    expect(onlineDraft.playerCount).toBe(3);
  });
});
