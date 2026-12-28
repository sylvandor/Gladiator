import {describe, expect, it} from 'vitest';
import {
  acknowledgeMissusVerdict,
  advanceAiControllers,
  advancePhase,
  applyMultiOpponentPivots,
  applyOnlineAction,
  availableCombatFactors,
  beginCombatPhase,
  beginMomentOfTruth,
  canStartMatch,
  chooseMissusAppeal,
  convertTwentyFiveAllocations,
  chooseMissusDispatch,
  continueAfterMissus,
  createMatch,
  createSeededRng,
  rollDice,
  createOnlineRoom,
  createSetupDraft,
  lookupArmor,
  cube,
  cubeDistance,
  cubeEquals,
  deserializeGameState,
  detectEngagements,
  evaluateMatchEnd,
  executeMovementStep,
  findMomentOfTruthCases,
  getRedactedStateForPlayer,
  isInCombatFront,
  joinOnlineRoom,
  lockCombatAllocation,
  lockGladiatorPlot,
  lockNetFree,
  throwHeldItem,
  lookupMissus,
  matchCfTotals,
  matchOptionsFromDraft,
  neighborInDirection,
  plotPhaseOrder,
  plotTurnPhaseOrder,
  acknowledgeCombatHandoff,
  acknowledgeHandoff,
  acknowledgeNetEscapeHandoff,
  beginNetEscapeWindow,
  chooseAiCombatAction,
  allocationTotals,
  positionalAdvantageForGladiator,
  redactRoomForSeat,
  reduce,
  resolveCombatPhase,
  resolveNextCombatAttack,
  resolveNextPhase,
  resolvePendingNetAttacks,
  resolveNetAttacksHook,
  recoveryModifiers,
  abandonNet,
  dropGrabbedNet,
  dropItem,
  allocateDragCf,
  allocateNetFree,
  allocateCombatFactors,
  clearTurnPlot,
  lockDragCf,
  serializeGameState,
  setSetupAdvancedGame,
  setSetupCombatMode,
  setSetupPlayMode,
  startingPlacement,
  updateSetupGladiator,
  validateAllocation,
  verifySetupShield,
  voluntarySurrender,
  needsNetEscapeWindow,
  applyCombatCfLossDuringPhase,
} from '../src/engine/index.js';
import {resolveNetDrags} from '../src/engine/net.js';
import {renderVictory} from '../src/ui/app.js';
import {viewerState} from '../src/ui/plotView.js';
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
    let state = createMatch({
      seed: 1,
      playMode: 'sandbox',
      advancedGame: true,
      gladiators: [fighter(0), fighter(1)],
    });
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
    expect(state.missus.dieRoll).toBe(4);
    expect(state.missus.result).toBe('Up');
    expect(state.missus.spared).toBe(true);
    expect(state.gladiators.find((entry) => entry.id === 'g2').leftArena).toBe(true);
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(true);
    expect(state.victory.missus[0].spared).toBe(true);
    const restored = deserializeGameState(serializeGameState(state));
    expect(restored.missus.result).toBe('Up');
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
    const detected = state.log.find((entry) => entry.type === 'collisionsDetected');
    expect(detected).toBeTruthy();
    const detectedIds = detected.collisions.map((entry) => entry.id);
    expect(detectedIds).toEqual([...detectedIds].sort());
    const resolved = state.log.filter((entry) => entry.type === 'collisionResolved');
    expect(resolved.length).toBeGreaterThan(0);
    resolved.forEach((entry) => {
      expect(entry.impactFactors[entry.attackerId].impactFactor)
        .toBeGreaterThan(entry.impactFactors[entry.defenderId].impactFactor);
    });
    expect(state.log.some((entry) => entry.type === 'collisionResolved')).toBe(true);
  });

  it('ends a free-for-all only when one gladiator remains active', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = withGladiator(state, 'g3', {alive: false, conscious: false});
    state = beginMomentOfTruth(state, {loserId: 'g2', winnerId: 'g1'});
    expect(state.missus.stage).toBe('verdict');
    expect(state.missus.spared).toBe(false);
    expect(state.status).toBe('ended');
    expect(state.victory.winnerId).toBe('g1');
  });

  it('lets the victor dispatch one foe and keep fighting the remaining enemy (19.24)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = beginMomentOfTruth(state, {loserId: 'g2', winnerId: 'g1', rule: '19.1'});
    expect(state.missus.stage).toBe('choice');
    state = chooseMissusDispatch(state);
    expect(state.status).not.toBe('ended');
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(true);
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
  it('pivots a gladiator attacked by two adjacent foes before positional modifiers (20.1)', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    const pivots = applyMultiOpponentPivots(state);
    const pivot = pivots.find((entry) => entry.gladiatorId === 'g1');
    expect(pivot?.rule).toBe('20.1');
    const begun = beginCombatPhase(state);
    const pivoted = begun.state.gladiators.find((entry) => entry.id === 'g1');
    expect(pivoted.facing).toBe(pivot.facing);
    expect(begun.state.combat.engagements.length).toBeGreaterThan(1);
    const inFront = ['g2', 'g3'].filter((id) =>
      isInCombatFront(pivoted, begun.state.gladiators.find((entry) => entry.id === id), 1),
    );
    expect(inFront.length).toBe(pivot.inFront);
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

describe('review regressions for 1981 Missus and team combat', () => {
  it('does not open 19.1 Moment of Truth without a positive 15.6 attack advantage', () => {
    let state = startedMatch({count: 2, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 3, {
      cf: {current: 0, max: 15},
    });
    state = placeFacing(state, 'g2', south, 0, {
      posture: 'prone',
      phasesMovedThisTurn: 6,
    });
    state = executeMovementStep(state);
    expect(state.phaseStep).not.toBe('missus');
    expect(state.missus).toBeFalsy();
  });

  it('opens 19.1 at phase start when equal CF still has a +4 prone attack advantage (15.5 / 15.6)', () => {
    let state = startedMatch({count: 2, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 3, {
      cf: {current: 15, max: 15},
    });
    state = placeFacing(state, 'g2', south, 0, {
      posture: 'prone',
      phasesMovedThisTurn: 6,
      cf: {current: 15, max: 15},
    });
    state = executeMovementStep(state);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.loserId).toBe('g2');
    expect(state.missus?.winnerId).toBe('g1');
  });

  it('runs the revealed phase movement after a 19.24 dispatch before combat begins', () => {
    let state = startedMatch({count: 3, playMode: 'hotseat', advancedGame: true});
    for (const id of ['g1', 'g2', 'g3']) {
      state = acknowledgeHandoff(state);
      for (let phase = 1; phase <= 6; phase += 1) {
        state = plotTurnPhaseOrder(state, id, phase, 'X');
      }
      state = lockGladiatorPlot(state, id);
    }
    expect(state.plotting.revealed).toBe(true);
    expect(state.phase).toBe(1);
    state = voluntarySurrender(state, 'g3');
    expect(state.missus.resume).toBe('movement');
    state = reduce(state, {type: 'MISSUS_DISPATCH'});
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(false);
    expect(state.log.some((entry) => entry.type === 'movementExecuted' && entry.gladiatorId === 'g1')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'illegalOrderTreatedAsNoMovement' && entry.gladiatorId === 'g3')).toBe(false);
    expect(state.phase).toBe(1);
    expect(state.phaseStep).toBe('combat');
    expect(state.combat?.revealed).toBe(true);
    expect(state.status).not.toBe('ended');
  });

  it('clears the Moment of Truth panel state after a match-ending Continue', () => {
    let state = startedMatch({advancedGame: true});
    state = voluntarySurrender(state, 'g2');
    expect(state.status).toBe('ended');
    expect(state.phaseStep).toBe('missus');
    state = continueAfterMissus(state);
    expect(state.missus).toBeNull();
    expect(state.status).toBe('ended');
  });

  it('resumes the same combat phase after a 19.24 dispatch', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3, {posture: 'prone', conscious: false});
    state = placeFacing(state, 'g3', northwest, 2);
    state = beginMomentOfTruth(state, {
      loserId: 'g2',
      winnerId: 'g1',
      rule: '19.1',
      resume: 'combat',
    });
    const phase = state.phase;
    state = reduce(state, {type: 'MISSUS_DISPATCH'});
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
    expect(state.phase).toBe(phase);
    expect(state.phaseStep).toBe('combat');
    expect(state.status).not.toBe('ended');
  });

  it('kills the prone gladiator in a 3-player Basic Game 7.4 collision and continues', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    const far = neighborInDirection(threeSouth, 3);
    let state = startedMatch({count: 3, advancedGame: false});
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = placeFacing(state, 'g3', far, 0);
    state = plotAndMove(state, {g1: 'C', g2: '', g3: ''});
    expect(state.missus).toBeFalsy();
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
    expect(state.gladiators.find((entry) => entry.id === 'g1').alive).toBe(true);
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(true);
    expect(state.status).not.toBe('ended');
  });

  it('finishes the remaining collision queue after a 7.4 Moment of Truth', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    const pairHex = cube(4, -2, -2);
    const chargerStart = neighborInDirection(pairHex, 3);
    let state = startedMatch({count: 4, advancedGame: true});
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = placeFacing(state, 'g3', pairHex, 0);
    state = placeFacing(state, 'g4', chargerStart, 0);
    state = plotAndMove(state, {g1: 'C', g2: '', g3: '', g4: 'F'});
    expect(state.log.some((entry) => entry.type === 'proneCollisionSurrender')).toBe(true);
    expect(state.log.some((entry) =>
      entry.type === 'collisionResolved'
      && [entry.attackerId, entry.defenderId].includes('g3')
      && [entry.attackerId, entry.defenderId].includes('g4'),
    )).toBe(true);
    const g1 = state.gladiators.find((entry) => entry.id === 'g1');
    const g2 = state.gladiators.find((entry) => entry.id === 'g2');
    const g3 = state.gladiators.find((entry) => entry.id === 'g3');
    const g4 = state.gladiators.find((entry) => entry.id === 'g4');
    expect(cubeEquals(g1.position, g2.position)).toBe(false);
    expect(cubeEquals(g3.position, g4.position)).toBe(false);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.loserId).toBe('g2');
    expect(state.missus?.resume).toBe('stunRecovery');
  });

  it('opens a queued second 7.4 Moment of Truth after an appeal without leaving pairs stacked', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    const pairHex = cube(4, -2, -2);
    const chargerStart = neighborInDirection(pairHex, 3);
    const chargerFar = neighborInDirection(chargerStart, 3);
    let state = startedMatch({count: 4, advancedGame: true});
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = placeFacing(state, 'g3', chargerFar, 0);
    state = placeFacing(state, 'g4', pairHex, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = plotAndMove(state, {g1: 'C', g2: '', g3: 'C', g4: ''});
    expect(state.log.filter((entry) => entry.type === 'proneCollisionSurrender')).toHaveLength(2);
    const afterCollision = Object.fromEntries(state.gladiators.map((entry) => [entry.id, entry.position]));
    expect(cubeEquals(afterCollision.g1, afterCollision.g2)).toBe(false);
    expect(cubeEquals(afterCollision.g3, afterCollision.g4)).toBe(false);
    expect(state.phaseStep).toBe('missus');
    const firstLoser = state.missus.loserId;
    expect(state.pending?.proneCollisions?.length).toBe(1);
    state = chooseMissusAppeal(state);
    state = continueAfterMissus(state);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.loserId).not.toBe(firstLoser);
    expect(['g2', 'g4']).toContain(state.missus.loserId);
    expect(state.pending?.proneCollisions ?? []).toEqual([]);
    const living = state.gladiators.filter((entry) => entry.alive !== false && !entry.leftArena);
    living.forEach((left) => {
      living.forEach((right) => {
        if (left.id !== right.id) {
          expect(cubeEquals(left.position, right.position)).toBe(false);
        }
      });
    });
  });

  it('dispatches a queued second 7.4 Moment of Truth and resumes the same phase', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    const pairHex = cube(4, -2, -2);
    const chargerStart = neighborInDirection(pairHex, 3);
    const chargerFar = neighborInDirection(chargerStart, 3);
    let state = startedMatch({count: 4, advancedGame: true});
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = placeFacing(state, 'g3', chargerFar, 0);
    state = placeFacing(state, 'g4', pairHex, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = plotAndMove(state, {g1: 'C', g2: '', g3: 'C', g4: ''});
    expect(state.phaseStep).toBe('missus');
    expect(state.missus).toBeTruthy();
    const firstLoser = state.missus.loserId;
    expect(state.pending?.proneCollisions?.length).toBe(1);
    state = reduce(state, {type: 'MISSUS_DISPATCH'});
    expect(state.gladiators.find((entry) => entry.id === firstLoser).alive).toBe(false);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus).toBeTruthy();
    expect(state.missus.loserId).not.toBe(firstLoser);
    expect(state.missus.rule).toMatch(/7\.4/);
    expect(state.pending?.proneCollisions ?? []).toEqual([]);
    const secondLoser = state.missus.loserId;
    state = reduce(state, {type: 'MISSUS_DISPATCH'});
    expect(state.gladiators.find((entry) => entry.id === secondLoser).alive).toBe(false);
    expect(state.missus).toBeFalsy();
    expect(state.phaseStep).not.toBe('missus');
    expect(state.status).not.toBe('ended');
    expect(state.log.some((entry) => entry.type === 'stunRecoveryHook')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'netAttacksHook')).toBe(true);
    expect(() => continueAfterMissus(state)).toThrow(/Moment of Truth/);
  });

  it('does not start a prone replot while a 7.4 Moment of Truth is pending', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    const far = neighborInDirection(threeSouth, 3);
    let state = startedMatch({count: 3, playMode: 'hotseat', advancedGame: true});
    for (const id of ['g1', 'g2', 'g3']) {
      state = acknowledgeHandoff(state);
      for (let phase = 1; phase <= 6; phase += 1) {
        state = plotTurnPhaseOrder(state, id, phase, phase === 1 && id === 'g1' ? 'C' : 'X');
      }
      state = lockGladiatorPlot(state, id);
    }
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 0});
    state = placeFacing(state, 'g3', far, 0);
    state = resolveNextPhase(state);
    expect(state.phaseStep).toBe('missus');
    expect(state.plotting.replot).toBeFalsy();
    expect(state.log.some((entry) => entry.type === 'proneReplotStarted')).toBe(false);
    state = reduce(state, {type: 'MISSUS_DISPATCH'});
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
    expect(state.plotting.replot).toBeFalsy();
    expect(state.phaseStep).not.toBe('missus');
    expect(() => resolveNextPhase(state)).not.toThrow();
  });

  it('runs stun recovery and net attacks after a 7.4 dispatch (4.34 / 4.35)', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    const far = neighborInDirection(threeSouth, 3);
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = placeFacing(state, 'g3', far, 0);
    state = plotAndMove(state, {g1: 'C', g2: '', g3: ''});
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.stage).toBe('choice');
    expect(state.missus.resume).toBe('stunRecovery');
    state = reduce(state, {type: 'MISSUS_DISPATCH'});
    expect(state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
    expect(state.log.some((entry) => entry.type === 'stunRecoveryHook')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'netAttacksHook')).toBe(true);
    expect(['combat', 'plot']).toContain(state.phaseStep);
  });

  it('still applies 7.4 when a standing teammate collides with a prone teammate', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    let state = startedMatch({count: 4, combatMode: 'team', advancedGame: true});
    state = placeFacing(state, 'g1', threeSouth, 0);
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = placeFacing(state, 'g3', cube(4, -2, -2), 0);
    state = placeFacing(state, 'g4', cube(4, -3, -1), 0);
    expect(state.gladiators.find((entry) => entry.id === 'g1').teamId)
      .toBe(state.gladiators.find((entry) => entry.id === 'g2').teamId);
    state = plotAndMove(state, {g1: 'C', g2: '', g3: '', g4: ''});
    expect(state.log.some((entry) => entry.type === 'proneCollisionSurrender')).toBe(true);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.winnerId).toBe('g1');
    expect(state.missus?.loserId).toBe('g2');
  });

  it('lets an unattacked gladiator attack before the single gladiator (20.2)', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', northwest, 2);
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g2'}],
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
    const attacks = (state.combat.results ?? []).filter((entry) => entry.attackerId);
    const g3Index = attacks.findIndex((entry) => entry.attackerId === 'g3');
    const g1Index = attacks.findIndex((entry) => entry.attackerId === 'g1');
    expect(g3Index).toBeGreaterThanOrEqual(0);
    expect(g1Index).toBeGreaterThanOrEqual(0);
    expect(g3Index).toBeLessThan(g1Index);
  });

  it('keeps 8.45 CF order among attackers other than the unattacked gladiator (20.2)', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', northwest, 2);
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1, targetId: 'g2'}],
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
    const attacks = (state.combat.results ?? []).filter((entry) => entry.attackerId);
    const order = attacks.map((entry) => entry.attackerId);
    expect(order.indexOf('g3')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('g1')).toBeGreaterThan(order.indexOf('g3'));
    expect(order.indexOf('g2')).toBeGreaterThan(order.indexOf('g1'));
  });

  it('does not pivot under 20.1 unless the gladiator is in more than one opponent combat front', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 0);
    state = placeFacing(state, 'g3', south, 3);
    expect(isInCombatFront(state.gladiators.find((entry) => entry.id === 'g2'), state.gladiators.find((entry) => entry.id === 'g1'), 1)).toBe(false);
    expect(isInCombatFront(state.gladiators.find((entry) => entry.id === 'g3'), state.gladiators.find((entry) => entry.id === 'g1'), 1)).toBe(false);
    const pivots = applyMultiOpponentPivots(state);
    expect(pivots.find((entry) => entry.gladiatorId === 'g1')).toBeUndefined();
    expect(state.gladiators.find((entry) => entry.id === 'g1').facing).toBe(0);
  });

  it('adds 20.5 positional advantage as a DRM on the half-CF column', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    const single = state.gladiators.find((entry) => entry.id === 'g1');
    const outsider = ['g2', 'g3']
      .map((id) => state.gladiators.find((entry) => entry.id === id))
      .find((entry) => !isInCombatFront(single, entry, 1));
    expect(outsider).toBeTruthy();
    const insider = ['g2', 'g3'].find((id) => id !== outsider.id);
    state = withGladiator(state, outsider.id, {cf: {current: 10, max: 10}});
    const pa = positionalAdvantageForGladiator(state, outsider.id, 'g1');
    expect(pa.eligible).toBe(true);
    expect(pa.total).toBeGreaterThan(0);
    const pool = availableCombatFactors(state, outsider.id);
    expect(pool.base).toBe(10);
    expect(pool.positional).toBe(pa.total);
    expect(pool.available).toBe(10 + pa.total);
    expect(pool.twentyFiveDrmByTarget.g1).toBe(pa.total);
    expect(validateAllocation(state, outsider.id, {
      attacks: [{area: 2, cf: 5, order: 1, targetId: 'g1'}],
      defense: {},
    }).ok).toBe(true);
    expect(validateAllocation(state, outsider.id, {
      attacks: [{area: 2, cf: Math.floor(pool.available / 2), order: 1, targetId: 'g1'}],
      defense: {},
    }).ok).toBe(true);

    state = lockCombatAllocation(state, outsider.id, {
      attacks: [
        {area: 1, cf: 1, order: 1, targetId: 'g1'},
        {area: 2, cf: 5, order: 2, targetId: 'g1'},
      ],
      defense: {1: 0, 2: 4, 3: 0, 4: 0, 5: 0},
      twentyFiveDrmOrder: 2,
    });
    state = lockCombatAllocation(state, insider, {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    const converted = state.combat.allocations[outsider.id];
    expect(converted.attacks.find((entry) => entry.order === 2).cf).toBe(5);
    expect(converted.twentyFiveApplied).toBe(true);
    expect(allocationTotals(converted).total).toBeLessThanOrEqual(10);
    state = resolveCombatPhase(state);
    const outsiderAttacks = (state.combat.results ?? []).filter((entry) => entry.attackerId === outsider.id);
    const first = outsiderAttacks.find((entry) => entry.order === 1);
    const second = outsiderAttacks.find((entry) => entry.order === 2);
    expect(outsiderAttacks.length).toBe(2);
    expect(second.allocatedCf).toBe(5);
    expect(second.attackCf).toBe(5);
    expect(second.column).toBe(5);
    expect(second.positionalDrm).toBe(pa.total);
    expect(second.modifiedRoll).toBe(second.dice + second.diceModifier + pa.total);
    expect(first.positionalDrm).toBe(0);
    expect(state.log.some((entry) =>
      entry.type === 'combatAttackResolved'
      && entry.attackerId === outsider.id
      && entry.order === 2
      && entry.positionalDrm === pa.total,
    )).toBe(true);
    expect(state.gladiators.find((entry) => entry.id === outsider.id).cfAllocatedAttack).toBe(6);

    let clamped = startedMatch({count: 3});
    clamped = placeFacing(clamped, 'g1', origin, 0);
    clamped = placeFacing(clamped, 'g2', north, 3);
    clamped = placeFacing(clamped, 'g3', south, 0);
    clamped = beginCombatPhase(clamped).state;
    clamped = withGladiator(clamped, outsider.id, {cf: {current: 10, max: 10}});
    const clampPool = availableCombatFactors(clamped, outsider.id);
    const allocatedHalf = Math.floor(clampPool.available / 2);
    expect(allocatedHalf).toBeGreaterThan(5);
    clamped = lockCombatAllocation(clamped, outsider.id, {
      attacks: [{area: 2, cf: allocatedHalf, order: 1, targetId: 'g1'}],
      defense: {},
    });
    clamped = lockCombatAllocation(clamped, insider, {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    clamped = lockCombatAllocation(clamped, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    expect(clamped.combat.allocations[outsider.id].attacks[0].cf).toBe(5);
    clamped = resolveCombatPhase(clamped);
    const clampedAttack = (clamped.combat.results ?? []).find((entry) => entry.attackerId === outsider.id);
    expect(clampedAttack.attackCf).toBe(5);
    expect(clampedAttack.column).toBe(5);
    expect(clampedAttack.positionalDrm).toBe(pa.total);

    let oneOnOne = startedMatch({count: 2});
    oneOnOne = placeFacing(oneOnOne, 'g1', origin, 0);
    oneOnOne = placeFacing(oneOnOne, 'g2', north, 3);
    oneOnOne = beginCombatPhase(oneOnOne).state;
    const onePool = availableCombatFactors(oneOnOne, 'g1');
    expect(validateAllocation(oneOnOne, 'g1', {
      attacks: [{area: 2, cf: Math.floor(onePool.available / 2) + 1, order: 1, targetId: 'g2'}],
      defense: {},
    }).ok).toBe(false);
  });

  it('keeps the marked 20.5 attack when conversion strips excess PA CF', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    const single = state.gladiators.find((entry) => entry.id === 'g1');
    const outsider = ['g2', 'g3']
      .map((id) => state.gladiators.find((entry) => entry.id === id))
      .find((entry) => !isInCombatFront(single, entry, 1));
    expect(outsider).toBeTruthy();
    const insider = ['g2', 'g3'].find((id) => id !== outsider.id);
    state = withGladiator(state, outsider.id, {cf: {current: 10, max: 10}});
    const pa = positionalAdvantageForGladiator(state, outsider.id, 'g1');
    const pool = availableCombatFactors(state, outsider.id);
    expect(pool.available).toBe(10 + pa.total);
    expect(validateAllocation(state, outsider.id, {
      attacks: [
        {area: 1, cf: 5, order: 1, targetId: 'g1'},
        {area: 2, cf: 5, order: 2, targetId: 'g1'},
        {area: 3, cf: pa.total, order: 3, targetId: 'g1'},
      ],
      defense: {},
      twentyFiveDrmOrder: 3,
    }).ok).toBe(true);
    state = lockCombatAllocation(state, outsider.id, {
      attacks: [
        {area: 1, cf: 5, order: 1, targetId: 'g1'},
        {area: 2, cf: 5, order: 2, targetId: 'g1'},
        {area: 3, cf: pa.total, order: 3, targetId: 'g1'},
      ],
      defense: {},
      twentyFiveDrmOrder: 3,
    });
    state = lockCombatAllocation(state, insider, {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    const converted = state.combat.allocations[outsider.id];
    expect(converted.twentyFiveApplied).toBe(true);
    expect(converted.twentyFiveDrmOrder).toBe(3);
    expect(converted.attacks.find((entry) => entry.order === 3)?.cf).toBeGreaterThan(0);
    expect(allocationTotals(converted).total).toBeLessThanOrEqual(10);
    state = resolveCombatPhase(state);
    const marked = (state.combat.results ?? []).find((entry) =>
      entry.attackerId === outsider.id && entry.order === 3,
    );
    const unmarked = (state.combat.results ?? []).filter((entry) =>
      entry.attackerId === outsider.id && entry.order !== 3,
    );
    expect(marked).toBeTruthy();
    expect(marked.positionalDrm).toBe(pa.total);
    unmarked.forEach((entry) => {
      expect(entry.positionalDrm).toBe(0);
    });
  });

  it('converts a 0 CF outsider PA to 20.5 without keeping CF and DRM together', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    const single = state.gladiators.find((entry) => entry.id === 'g1');
    const outsider = ['g2', 'g3']
      .map((id) => state.gladiators.find((entry) => entry.id === id))
      .find((entry) => !isInCombatFront(single, entry, 1));
    expect(outsider).toBeTruthy();
    const insider = ['g2', 'g3'].find((id) => id !== outsider.id);
    state = withGladiator(state, outsider.id, {cf: {current: 0, max: 10}, stun: 0});
    const pa = positionalAdvantageForGladiator(state, outsider.id, 'g1');
    expect(pa.eligible).toBe(true);
    expect(pa.total).toBeGreaterThan(1);
    const pool = availableCombatFactors(state, outsider.id);
    expect(pool.base).toBe(0);
    expect(pool.available).toBe(pa.total);
    const half = Math.max(1, Math.floor(pool.available / 2));
    const attacks = [];
    let remaining = pool.available;
    let order = 1;
    while (remaining > 0 && order <= 5) {
      const cf = Math.min(half, remaining);
      attacks.push({area: order, cf, order, targetId: 'g1'});
      remaining -= cf;
      order += 1;
    }
    expect(remaining).toBe(0);
    state = lockCombatAllocation(state, outsider.id, {
      attacks,
      defense: {},
      twentyFiveDrmOrder: 1,
    });
    state = lockCombatAllocation(state, insider, {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    const converted = state.combat.allocations[outsider.id];
    expect(converted.twentyFiveApplied).toBe(true);
    expect(allocationTotals(converted).total).toBe(0);
    expect(converted.attacks).toEqual([]);
    expect(state.gladiators.find((entry) => entry.id === outsider.id).cfAllocatedAttack).toBe(0);
    state = resolveCombatPhase(state);
    const outsiderAttacks = (state.combat.results ?? []).filter((entry) => entry.attackerId === outsider.id);
    expect(outsiderAttacks).toEqual([]);
    expect(outsiderAttacks.some((entry) => entry.positionalDrm > 0)).toBe(false);
  });

  it('lets a lone outsider allocate 8.2 positional CF to attack or defense', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    const single = state.gladiators.find((entry) => entry.id === 'g1');
    const outsider = ['g2', 'g3']
      .map((id) => state.gladiators.find((entry) => entry.id === id))
      .find((entry) => !isInCombatFront(single, entry, 1));
    expect(outsider).toBeTruthy();
    const insider = ['g2', 'g3'].find((id) => id !== outsider.id);
    const base = (outsider.cf?.current ?? 0) - (outsider.stun ?? 0);
    const pa = positionalAdvantageForGladiator(state, outsider.id, 'g1');
    const pool = availableCombatFactors(state, outsider.id);
    expect(pa.eligible).toBe(true);
    expect(pa.total).toBeGreaterThan(0);
    expect(pool.positional).toBe(pa.total);
    expect(pool.available).toBe(base + pa.total);
    const half = Math.floor(pool.available / 2);
    expect(validateAllocation(state, outsider.id, {
      attacks: [],
      defense: {1: 0, 2: pool.available, 3: 0, 4: 0, 5: 0},
    }).ok).toBe(true);
    expect(validateAllocation(state, outsider.id, {
      attacks: [{area: 2, cf: half, order: 1, targetId: 'g1'}],
      defense: {},
    }).ok).toBe(true);
    expect(validateAllocation(state, outsider.id, {
      attacks: [{area: 2, cf: half + 1, order: 1, targetId: 'g1'}],
      defense: {},
    }).ok).toBe(false);

    state = lockCombatAllocation(state, outsider.id, {
      attacks: [{area: 2, cf: half, order: 1, targetId: 'g1'}],
      defense: {1: 0, 2: pool.available - half, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, insider, {
      attacks: [],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    expect(state.combat.allocations[outsider.id].twentyFiveApplied).toBeFalsy();
    expect(allocationTotals(state.combat.allocations[outsider.id]).total).toBe(pool.available);
    state = resolveCombatPhase(state);
    const attack = (state.combat.results ?? []).find((entry) => entry.attackerId === outsider.id);
    expect(attack).toBeTruthy();
    expect(attack.allocatedCf).toBe(half);
    expect(attack.attackCf).toBe(half);
    expect(attack.allocatedCf).toBeLessThanOrEqual(half);
    expect(attack.positionalDrm).toBe(0);
    const recorded = state.gladiators.find((entry) => entry.id === outsider.id);
    expect(recorded.cfAllocatedAttack).toBe(half);
    expect(recorded.cfAllocatedDefense).toBe(pool.available - half);
  });

  it('allocates multi-opponent 8.2 positional advantage as CF rather than adding it at resolution', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', northwest, 2);
    state = beginCombatPhase(state).state;
    const gladiator = state.gladiators.find((entry) => entry.id === 'g1');
    const base = (gladiator.cf?.current ?? 0) - (gladiator.stun ?? 0);
    const paG2 = positionalAdvantageForGladiator(state, 'g1', 'g2');
    const paG3 = positionalAdvantageForGladiator(state, 'g1', 'g3');
    expect(paG2.eligible).toBe(true);
    expect(paG2.total).toBe(1);
    expect(paG3.eligible).toBe(true);
    expect(paG3.total).toBe(0);

    const pool = availableCombatFactors(state, 'g1');
    expect(pool.positionalByTarget.g2).toBe(1);
    expect(pool.positionalByTarget.g3).toBe(0);
    expect(pool.positional).toBe(1);
    expect(pool.available).toBe(base + 1);

    expect(validateAllocation(state, 'g1', {
      attacks: [
        {area: 2, cf: 7, order: 1, targetId: 'g3'},
        {area: 1, cf: 7, order: 2, targetId: 'g3'},
        {area: 3, cf: 2, order: 3, targetId: 'g3'},
      ],
      defense: {},
    }).ok).toBe(false);
    expect(validateAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: base + 1, 3: 0, 4: 0, 5: 0},
    }).ok).toBe(true);
    expect(validateAllocation(state, 'g1', {
      attacks: [
        {area: 2, cf: 8, order: 1, targetId: 'g2'},
        {area: 1, cf: 7, order: 2, targetId: 'g3'},
      ],
      defense: {1: 1, 2: 0, 3: 0, 4: 0, 5: 0},
    }).ok).toBe(true);

    state = lockCombatAllocation(state, 'g1', {
      attacks: [
        {area: 2, cf: 4, order: 1, targetId: 'g2'},
        {area: 1, cf: 3, order: 2, targetId: 'g3'},
      ],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g3', {
      attacks: [],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = resolveCombatPhase(state);
    const vsG2 = (state.combat.results ?? []).find((entry) => entry.attackerId === 'g1' && entry.defenderId === 'g2');
    const vsG3 = (state.combat.results ?? []).find((entry) => entry.attackerId === 'g1' && entry.defenderId === 'g3');
    expect(vsG2.allocatedCf).toBe(4);
    expect(vsG2.attackCf).toBe(4);
    expect(vsG2.positionalDrm).toBe(0);
    expect(vsG3.allocatedCf).toBe(3);
    expect(vsG3.attackCf).toBe(3);
    expect(vsG3.positionalDrm).toBe(0);
  });

  it('opens a second simultaneous 19.1 case after the first dispatch', () => {
    const east = neighborInDirection(origin, 1, 6);
    const eastNorth = neighborInDirection(east, 0);
    let state = startedMatch({count: 4, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3, {posture: 'prone', conscious: false});
    state = placeFacing(state, 'g3', east, 0);
    state = placeFacing(state, 'g4', eastNorth, 3, {posture: 'prone', conscious: false});
    expect(findMomentOfTruthCases(state)).toHaveLength(2);
    state = executeMovementStep(state);
    expect(state.phaseStep).toBe('missus');
    const firstLoser = state.missus.loserId;
    state = chooseMissusDispatch(state);
    state = continueAfterMissus(state);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.loserId).not.toBe(firstLoser);
  });

  it('requires unused Retiarius CFs before 17.353 Moment of Truth', () => {
    let dragged = createMatch({
      seed: 1981,
      playMode: 'sandbox',
      advancedGame: true,
      gladiators: [
        fighter(0, {type: 'retiarius', name: 'Net'}),
        fighter(1, {type: 'medium', name: 'Foe'}),
      ],
    });
    dragged = placeFacing(dragged, 'g1', origin, 0, {
      characteristics: {...characteristics, st: 10},
      cf: {current: 6, max: 15},
      weapon: {kind: 'trident', held: true, dropped: false},
    });
    dragged = placeFacing(dragged, 'g2', north, 3, {ensnared: true, posture: 'standing'});
    dragged.netEscape = {drag: {g1: {targetId: 'g2', cf: 6}}};
    dragged = resolveNetDrags(dragged);
    const g2 = dragged.gladiators.find((entry) => entry.id === 'g2');
    expect(g2.posture).toBe('prone');
    expect(dragged.phaseStep).not.toBe('missus');

    let remaining = createMatch({
      seed: 1981,
      playMode: 'sandbox',
      advancedGame: true,
      gladiators: [
        fighter(0, {type: 'retiarius', name: 'Net'}),
        fighter(1, {type: 'medium', name: 'Foe'}),
      ],
    });
    remaining = placeFacing(remaining, 'g1', origin, 0, {
      characteristics: {...characteristics, st: 10},
      cf: {current: 15, max: 15},
      weapon: {kind: 'trident', held: true, dropped: false},
    });
    remaining = placeFacing(remaining, 'g2', north, 3, {ensnared: true, posture: 'standing'});
    remaining.netEscape = {drag: {g1: {targetId: 'g2', cf: 1}}};
    remaining = resolveNetDrags(remaining);
    expect(remaining.gladiators.find((entry) => entry.id === 'g2').posture).toBe('prone');
    expect(remaining.phaseStep).toBe('missus');
  });

  it('does not open 17.353 Moment of Truth at phase start without unused Retiarius CF', () => {
    let spent = createMatch({
      seed: 1981,
      playMode: 'sandbox',
      advancedGame: true,
      gladiators: [
        fighter(0, {type: 'retiarius', name: 'Net'}),
        fighter(1, {type: 'medium', name: 'Foe'}),
      ],
    });
    spent = placeFacing(spent, 'g1', origin, 0, {
      characteristics: {...characteristics, st: 10},
      cf: {current: 6, max: 15},
      netCfSpent: 6,
      weapon: {kind: 'trident', held: true, dropped: false},
    });
    spent = placeFacing(spent, 'g2', north, 3, {ensnared: true, posture: 'prone'});
    expect(findMomentOfTruthCases(spent)).toEqual([]);
    spent = executeMovementStep(spent);
    expect(spent.phaseStep).not.toBe('missus');
    expect(spent.missus).toBeFalsy();

    let ready = createMatch({
      seed: 1981,
      playMode: 'sandbox',
      advancedGame: true,
      gladiators: [
        fighter(0, {type: 'retiarius', name: 'Net'}),
        fighter(1, {type: 'medium', name: 'Foe'}),
      ],
    });
    ready = placeFacing(ready, 'g1', origin, 0, {
      characteristics: {...characteristics, st: 10},
      cf: {current: 15, max: 15},
      netCfSpent: 0,
      weapon: {kind: 'trident', held: true, dropped: false},
    });
    ready = placeFacing(ready, 'g2', north, 3, {ensnared: true, posture: 'prone'});
    expect(findMomentOfTruthCases(ready)).toEqual([
      expect.objectContaining({loserId: 'g2', winnerId: 'g1', reason: 'ensnared'}),
    ]);
    ready = executeMovementStep(ready);
    expect(ready.phaseStep).toBe('missus');
    expect(ready.missus?.loserId).toBe('g2');
    expect(ready.missus?.winnerId).toBe('g1');
  });

  it('treats a held spare weapon as armed for 17.353 Moment of Truth', () => {
    let state = createMatch({
      seed: 1981,
      playMode: 'sandbox',
      advancedGame: true,
      gladiators: [
        fighter(0, {type: 'retiarius', name: 'Net'}),
        fighter(1, {type: 'medium', name: 'Foe'}),
      ],
    });
    state = placeFacing(state, 'g1', origin, 0, {
      characteristics: {...characteristics, st: 10},
      cf: {current: 15, max: 15},
      netCfSpent: 0,
      weapon: {kind: 'trident', held: false, dropped: true},
      spareWeapon: {kind: 'trident', held: true, dropped: false},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, posture: 'prone'});
    expect(findMomentOfTruthCases(state)).toEqual([
      expect.objectContaining({loserId: 'g2', winnerId: 'g1', reason: 'ensnared'}),
    ]);
  });

  it('does not open Advanced 19.1 when a kneeling gladiator collides with a prone opponent', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    let state = startedMatch({advancedGame: true});
    state = placeFacing(state, 'g1', threeSouth, 0, {posture: 'kneeling'});
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = plotAndMove(state, {g1: 'C', g2: ''});
    expect(state.log.some((entry) => entry.type === 'proneCollisionSurrender')).toBe(false);
    expect(state.phaseStep).not.toBe('missus');
    expect(state.missus).toBeFalsy();
    expect(state.log.some((entry) => entry.type === 'collisionResolved')).toBe(true);
    const g1 = state.gladiators.find((entry) => entry.id === 'g1');
    const g2 = state.gladiators.find((entry) => entry.id === 'g2');
    expect(g1.posture).toBe('kneeling');
    expect(cubeEquals(g1.position, g2.position)).toBe(false);
    expect(g2.alive).toBe(true);
  });

  it('still ends a Basic Game when a kneeling gladiator collides with a prone opponent (7.4)', () => {
    const twoSouth = neighborInDirection(south, 3);
    const threeSouth = neighborInDirection(twoSouth, 3);
    let state = startedMatch({advancedGame: false});
    state = placeFacing(state, 'g1', threeSouth, 0, {posture: 'kneeling'});
    state = placeFacing(state, 'g2', origin, 3, {posture: 'prone', phasesMovedThisTurn: 6});
    state = plotAndMove(state, {g1: 'C', g2: ''});
    expect(state.log.some((entry) => entry.type === 'proneCollisionSurrender')).toBe(true);
    expect(state.status).toBe('ended');
    expect(state.victory?.winnerId).toBe('g1');
  });

  it('does not treat a dead prone body as a 7.4 collision opponent', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', south, 0);
    state = placeFacing(state, 'g2', origin, 3, {
      alive: false,
      conscious: false,
      posture: 'prone',
    });
    state = placeFacing(state, 'g3', neighborInDirection(origin, 1), 4);
    state = plotPhaseOrder(state, 'g1', 'F');
    state = plotPhaseOrder(state, 'g3', '');
    state = executeMovementStep(state);
    expect(state.log.some((entry) => entry.type === 'proneCollisionSurrender')).toBe(false);
    expect(state.phaseStep).not.toBe('movement');
    expect(state.gladiators.find((entry) => entry.id === 'g1').position).toEqual(origin);
  });

  it('blocks a 4-player setup that needs a fourth counter of the same type', () => {
    let draft = createSetupDraft({playerCount: 4, seed: 1981});
    draft = updateSetupGladiator(draft, 0, {type: 'medium'});
    draft = updateSetupGladiator(draft, 1, {type: 'medium'});
    draft = updateSetupGladiator(draft, 2, {type: 'medium'});
    draft = updateSetupGladiator(draft, 3, {type: 'medium'});
    draft = verifySetupShield(draft, 0);
    draft = verifySetupShield(draft, 1);
    draft = verifySetupShield(draft, 2);
    draft = verifySetupShield(draft, 3);
    expect(canStartMatch(draft)).toBe(false);
    expect(() => createMatch({
      seed: 1981,
      gladiators: Array.from({length: 4}, (_, index) => fighter(index, {type: 'medium'})),
    })).toThrow(/counter IDs/);
  });

  it('lets only the online victor dispatch or continue the Moment of Truth', () => {
    let room = createOnlineRoom({
      code: 'GLAD-9MT2',
      matchOptions: {
        seed: 1981,
        advancedGame: true,
        gladiators: Array.from({length: 3}, (_, index) => ({
          id: `g${index + 1}`,
          playerId: `p${index + 1}`,
          name: `G${index + 1}`,
          type: DEFAULT_TYPES[index],
          overrides: {armorRoll: 4, characteristics},
        })),
      },
    });
    const host = room.seats[0];
    const guests = [];
    for (let index = 0; index < 2; index += 1) {
      const joined = joinOnlineRoom(room);
      room = joined.room;
      guests.push(joined.seat);
    }
    room = {
      ...room,
      state: beginMomentOfTruth(room.state, {loserId: 'g2', winnerId: 'g1', rule: '19.1'}),
    };
    expect(room.state.missus.stage).toBe('choice');
    expect(() => applyOnlineAction(room, {
      seatToken: guests[1].seatToken,
      expectedVersion: room.version,
      actionId: 'bad-dispatch',
      action: {type: 'MISSUS_DISPATCH'},
    })).toThrow(/victor/);
    const dispatched = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      actionId: 'good-dispatch',
      action: {type: 'MISSUS_DISPATCH'},
    });
    expect(dispatched.room.state.gladiators.find((entry) => entry.id === 'g2').alive).toBe(false);
  });
});

describe('M8 Missus Codex review regressions', () => {
  it('hides locked combat allocation totals from the opposing online player until reveal', () => {
    let state = startedMatch({count: 2, playMode: 'online', advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = beginCombatPhase(state).state;
    const before = getRedactedStateForPlayer(state, 'g2').gladiators.find((entry) => entry.id === 'g1');
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1, targetId: 'g2'}],
      defense: {1: 2, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    const hidden = getRedactedStateForPlayer(state, 'g2').gladiators.find((entry) => entry.id === 'g1');
    expect(hidden.cfAllocatedAttack).toBe(before.cfAllocatedAttack);
    expect(hidden.cfAllocatedDefense).toBe(before.cfAllocatedDefense);
    expect(state.gladiators.find((entry) => entry.id === 'g1').cfAllocatedAttack).toBe(4);
  });

  it('resumes an in-progress combat allocation after a 19.24 dispatch', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 3, order: 1, targetId: 'g2'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    const lockedAttack = state.gladiators.find((entry) => entry.id === 'g1').cfAllocatedAttack;
    state = voluntarySurrender(state, 'g3');
    expect(state.missus.resume).toBe('combat');
    state = reduce(state, {type: 'MISSUS_DISPATCH'});
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(false);
    expect(state.phaseStep).toBe('combat');
    expect(state.combat?.locked?.g1).toBe(true);
    expect(state.combat?.allocations?.g1?.attacks?.[0]?.cf).toBe(3);
    expect(state.gladiators.find((entry) => entry.id === 'g1').cfAllocatedAttack).toBe(lockedAttack);
  });

  it('rolls the drag-triggered Missus die after the three drag dice', () => {
    let state = createMatch({
      seed: 1981,
      playMode: 'sandbox',
      advancedGame: true,
      gladiators: [
        fighter(0, {type: 'retiarius', name: 'Net'}),
        fighter(1, {type: 'medium', name: 'Foe'}),
      ],
    });
    state = placeFacing(state, 'g1', origin, 0, {
      characteristics: {...characteristics, st: 10},
      cf: {current: 15, max: 15},
      weapon: {kind: 'trident', held: true, dropped: false},
    });
    state = placeFacing(state, 'g2', north, 3, {
      ensnared: true,
      posture: 'standing',
      cfAllocatedAttack: 20,
      cfAllocatedDefense: 0,
    });
    state.netEscape = {drag: {g1: {targetId: 'g2', cf: 1}}};
    const rng = createSeededRng(state.seed);
    rng.setState(state.rngState);
    rollDice(3, rng);
    const expectedDie = Math.floor(rng() * 6) + 1;
    state = resolveNetDrags(state);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.dieRoll).toBe(expectedDie);
  });

  it('lets unrelated team fighters finish the phase after a 19.24 appeal', () => {
    let state = startedMatch({count: 4, combatMode: 'team', advancedGame: true});
    const far = neighborInDirection(south, 3);
    const farther = neighborInDirection(far, 3);
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g3', north, 3, {
      posture: 'prone',
      conscious: false,
    });
    state = placeFacing(state, 'g2', farther, 0);
    state = placeFacing(state, 'g4', neighborInDirection(farther, 0), 3);
    state = plotPhaseOrder(state, 'g2', 'X');
    state = plotPhaseOrder(state, 'g4', 'X');
    state = executeMovementStep(state);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.loserId).toBe('g3');
    state = chooseMissusAppeal(state);
    state = continueAfterMissus(state);
    expect(state.log.some((entry) => entry.type === 'movementExecuted' && entry.gladiatorId === 'g2')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'movementExecuted' && entry.gladiatorId === 'g4')).toBe(true);
    expect(state.status).not.toBe('ended');
  });

  it('does not reopen net escape for a spared ensnared gladiator who left the arena', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = withGladiator(state, 'g2', {ensnared: true, leftArena: true, missus: 'spared', alive: true});
    expect(needsNetEscapeWindow(state)).toBe(false);
  });

  it('opens Moment of Truth from a later adjacent enemy when the first cannot force it', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g2', origin, 0, {
      posture: 'prone',
      conscious: true,
      allowedToWriteOrdersThisPhase: false,
      cf: {current: 14, max: 14},
    });
    state = placeFacing(state, 'g1', north, 3, {cf: {current: 0, max: 15}});
    state = placeFacing(state, 'g3', south, 0, {cf: {current: 30, max: 30}});
    const cases = findMomentOfTruthCases(state);
    expect(cases).toHaveLength(1);
    expect(cases[0].loserId).toBe('g2');
    expect(cases[0].winnerId).toBe('g3');
  });

  it('keeps the marked 20.5 DRM on the surviving attack after conversion removes an earlier attack', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    const single = state.gladiators.find((entry) => entry.id === 'g1');
    const outsider = ['g2', 'g3']
      .map((id) => state.gladiators.find((entry) => entry.id === id))
      .find((entry) => !isInCombatFront(single, entry, 1));
    const insider = ['g2', 'g3'].find((id) => id !== outsider.id);
    state = withGladiator(state, outsider.id, {cf: {current: 10, max: 10}});
    const pa = positionalAdvantageForGladiator(state, outsider.id, 'g1');
    expect(pa.total).toBe(4);
    state = lockCombatAllocation(state, outsider.id, {
      attacks: [
        {area: 1, cf: 5, order: 1, targetId: 'g1'},
        {area: 2, cf: 4, order: 2, targetId: 'g1'},
        {area: 3, cf: 5, order: 3, targetId: 'g1'},
      ],
      defense: {},
      twentyFiveDrmOrder: 3,
    });
    state = lockCombatAllocation(state, insider, {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    const converted = state.combat.allocations[outsider.id];
    expect(converted.attacks).toHaveLength(2);
    expect(converted.attacks.some((entry) => entry.area === 2)).toBe(false);
    state = resolveCombatPhase(state);
    const marked = (state.combat.results ?? []).find((entry) =>
      entry.attackerId === outsider.id && entry.area === 3,
    );
    const unmarked = (state.combat.results ?? []).find((entry) =>
      entry.attackerId === outsider.id && entry.area === 1,
    );
    expect(marked.positionalDrm).toBe(4);
    expect(unmarked.positionalDrm).toBe(0);
  });

  it('excludes a sitting-out victor from a later Moment of Truth (19.24)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0, {appealSitOut: true, cf: {current: 20, max: 20}});
    state = placeFacing(state, 'g2', north, 3, {
      posture: 'prone',
      conscious: false,
    });
    state = placeFacing(state, 'g3', south, 0, {
      posture: 'prone',
      conscious: false,
    });
    expect(findMomentOfTruthCases(state)).toEqual([]);
  });

  it('excludes a departed gladiator from net targeting (19.23)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = withGladiator(state, 'g1', {
      type: 'retiarius',
      net: {held: true, dropped: false},
      weapon: {kind: 'trident', held: true, dropped: false},
    });
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3, {leftArena: true, missus: 'spared'});
    state = placeFacing(state, 'g3', south, 0);
    state.executed = {
      g1: {1: {notation: 'X(TN)', startPosition: origin, position: origin, startFacing: 0, facing: 0, path: [origin]}},
      g2: {1: {notation: 'X', startPosition: north, position: north, startFacing: 3, facing: 3, path: [north]}},
      g3: {1: {notation: 'X', startPosition: south, position: south, startFacing: 0, facing: 0, path: [south]}},
    };
    state.pending = {netAttacks: [{gladiatorId: 'g1', kind: 'TN'}]};
    resolvePendingNetAttacks(state, () => 0.99);
    const resolved = state.log.find((entry) => entry.type === 'netAttackResolved' || entry.type === 'netAttackMissed');
    expect(resolved?.targetId ?? resolved?.gladiatorId).not.toBe('g2');
    expect(state.gladiators.find((entry) => entry.id === 'g2').ensnared).not.toBe(true);
  });

  it('converts 20.5 when a later eligible target has two attackers', () => {
    let state = startedMatch({count: 4, combatMode: 'team'});
    const east = neighborInDirection(origin, 1);
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 0);
    state = placeFacing(state, 'g3', east, 3);
    state = placeFacing(state, 'g4', south, 0);
    state = beginCombatPhase(state).state;
    state.combat = state.combat ?? {};
    state.combat.engagements = [
      {id: 'g1-g4', gladiatorIds: ['g1', 'g4']},
      {id: 'g2-g4', gladiatorIds: ['g2', 'g4']},
      {id: 'g1-g3', gladiatorIds: ['g1', 'g3']},
      {id: 'g2-g3', gladiatorIds: ['g2', 'g3']},
    ];
    state.combat.allocations = {
      g4: {
        attacks: [
          {area: 2, cf: 6, order: 1, targetId: 'g2'},
          {area: 1, cf: 4, order: 2, targetId: 'g2'},
        ],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
        locked: true,
      },
      g3: {
        attacks: [{area: 2, cf: 2, order: 1, targetId: 'g2'}],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
        locked: true,
      },
      g1: {
        attacks: [],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
        locked: true,
      },
      g2: {
        attacks: [],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
        locked: true,
      },
    };
    const half = Math.floor(Math.max(0, availableCombatFactors(state, 'g4').base) / 2);
    convertTwentyFiveAllocations(state);
    expect(state.combat.allocations.g4.twentyFiveApplied).toBe(true);
    expect(state.combat.allocations.g4.attacks.every((attack) => attack.cf <= half)).toBe(true);
  });

  it('renders match-over names as text', () => {
    const htmlName = '<img src=x onerror=alert(1)>';
    const root = {hidden: false, innerHTML: ''};
    renderVictory(root, {
      status: 'ended',
      victory: {
        winnerName: htmlName,
        summary: [{name: htmlName, alive: true, conscious: true, cf: 1, stun: 0}],
        missus: [{loserId: 'g1', spared: true, dieRoll: 6, netCf: 4}],
      },
      gladiators: [{id: 'g1', name: htmlName}],
    });
    expect(root.innerHTML).not.toContain('<img');
    expect(root.innerHTML).toContain('&lt;img');
  });
});

describe('fix-pass multiplayer regressions', () => {
  it('advances the combat allocator after a Basic Game surrender (3-player)', () => {
    let state = startedMatch({count: 3, playMode: 'hotseat'});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', northeast, 4);
    state = beginCombatPhase(state).state;
    if (state.combat.stage === 'handoff') {
      state = acknowledgeCombatHandoff(state);
    }
    const currentId = state.combat.currentGladiatorId;
    expect(currentId).toBeTruthy();
    state = voluntarySurrender(state, currentId);
    expect(state.gladiators.find((entry) => entry.id === currentId).alive).toBe(false);
    expect(state.combat.currentGladiatorId).not.toBe(currentId);
    expect(state.combat.currentGladiatorId).toBeTruthy();
    if (state.plotting?.stage === 'combatHandoff' || state.combat.stage === 'handoff') {
      state = acknowledgeCombatHandoff(state);
    }
    const nextId = state.combat.currentGladiatorId;
    state = lockCombatAllocation(state, nextId, {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    expect(state.combat.locked[nextId]).toBe(true);
  });

  it('sets appeal sit-out flags before resuming secret plotting (19.24)', () => {
    let state = startedMatch({count: 3, playMode: 'hotseat', advancedGame: true});
    state = acknowledgeHandoff(state);
    state = voluntarySurrender(state, 'g1');
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.stage).toBe('choice');
    state = chooseMissusAppeal(state);
    if (state.phaseStep === 'missus' && state.missus?.stage === 'verdict') {
      state = continueAfterMissus(state);
    } else if (state.phaseStep === 'missus') {
      state = continueAfterMissus(state);
    }
    expect(state.plotting.revealed).toBe(false);
    const winner = state.gladiators.find((entry) => entry.id !== 'g1' && entry.appealSitOut);
    const loser = state.gladiators.find((entry) => entry.id === 'g1');
    expect(loser.appealSitOut).toBe(true);
    expect(winner?.appealSitOut).toBe(true);
    expect(['g2', 'g3']).toContain(winner.id);

    let dispatched = startedMatch({count: 3, playMode: 'hotseat', advancedGame: true});
    dispatched = acknowledgeHandoff(dispatched);
    dispatched = voluntarySurrender(dispatched, 'g1');
    dispatched = chooseMissusDispatch(dispatched);
    if (dispatched.phaseStep === 'missus') {
      dispatched = continueAfterMissus(dispatched);
    }
    expect(dispatched.gladiators.find((entry) => entry.id === 'g2').appealSitOut).toBeFalsy();
    expect(dispatched.gladiators.find((entry) => entry.id === 'g3').appealSitOut).toBeFalsy();
  });

  it('adds signed base CF to positional advantage before the 8.31 half-CF cap', () => {
    let state = startedMatch({count: 2});
    state = placeFacing(state, 'g1', cube(1, 0, -1), 5);
    state = placeFacing(state, 'g2', origin, 0);
    state = beginCombatPhase(state).state;
    state = withGladiator(state, 'g1', {cf: {current: -2, max: 14}, stun: 0});
    const pool = availableCombatFactors(state, 'g1');
    expect(pool.base).toBe(-2);
    expect(pool.positional).toBe(4);
    expect(pool.available).toBe(2);
    const validation = validateAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g2'}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    expect(validation.ok).toBe(false);
    expect(validation.errors.join(' ')).toMatch(/Limit 1/);
  });

  it('gives no positional bonus to a fighter who rotated under 8.12 against any opponent', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 2);
    state = placeFacing(state, 'g2', north, 0);
    state = placeFacing(state, 'g3', northeast, 0);
    state = beginCombatPhase(state).state;
    const g3 = state.gladiators.find((entry) => entry.id === 'g3');
    const rotated = (state.combat.engagements ?? []).some((engagement) => engagement.rotated?.g3);
    expect(rotated).toBe(true);
    const vsG2 = positionalAdvantageForGladiator(state, 'g3', 'g2');
    expect(vsG2.eligible).toBe(false);
    expect(availableCombatFactors(state, 'g3').positionalByTarget.g2).toBe(0);
    expect(g3.facing).not.toBe(0);
  });

  it('bars appeal sit-out fighters from throwing or being thrown at (19.24)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0, {appealSitOut: true, cf: {current: 20, max: 20}});
    state = placeFacing(state, 'g2', north, 3, {cf: {current: 20, max: 20}});
    state = placeFacing(state, 'g3', south, 0, {cf: {current: 20, max: 20}});
    state.phaseStep = 'combat';
    state.combat = {stage: 'resolving', revealed: true, attacks: []};
    expect(() => throwHeldItem(state, {
      gladiatorId: 'g1',
      kind: 'weapon',
      direction: 1,
      area: 2,
    })).toThrow(/19\.24|sit/);

    let hitSitOut = false;
    for (let rngState = 1; rngState < 80; rngState += 1) {
      const attempt = throwHeldItem({...state, rngState}, {
        gladiatorId: 'g3',
        kind: 'weapon',
        direction: 1,
        area: 2,
      });
      const thrown = attempt.log.find((entry) => entry.type === 'itemThrown' && entry.gladiatorId === 'g3');
      if (thrown?.targetId === 'g1') {
        hitSitOut = true;
        break;
      }
    }
    expect(hitSitOut).toBe(false);
  });

  it('does not treat a spared departed body as a backward-stumble obstacle (19.23)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', south, 0, {
      leftArena: true,
      missus: 'spared',
      posture: 'prone',
      alive: true,
    });
    state = placeFacing(state, 'g3', neighborInDirection(north, 0), 3);
    state = plotPhaseOrder(state, 'g1', 'B');
    state = plotPhaseOrder(state, 'g3', 'X');
    state = executeMovementStep(state);
    expect(state.log.some((entry) =>
      entry.type === 'backwardObjectStumbleCheck' && entry.gladiatorId === 'g1',
    )).toBe(false);
    expect(cubeEquals(state.gladiators.find((entry) => entry.id === 'g1').position, south)).toBe(true);
  });

  it('lets a prone ensnared fighter escape beside an armed teammate (17.354)', () => {
    let state = startedMatch({count: 4, combatMode: 'team', advancedGame: true});
    const east = neighborInDirection(origin, 1);
    state = placeFacing(state, 'g1', origin, 0, {
      ensnared: true,
      posture: 'prone',
      ensnaredBy: 'g3',
    });
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', neighborInDirection(east, 1), 4);
    state = placeFacing(state, 'g4', neighborInDirection(south, 3), 0);
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'freeing',
      allocations: {g1: {netFree: 0, locked: false}},
      locked: {g1: false},
      drag: {},
      revealed: false,
    };
    const escaped = lockNetFree(state, 'g1', 12);
    expect(escaped.log.some((entry) => entry.type === 'netEscapeBlocked')).toBe(false);
    expect(escaped.gladiators.find((entry) => entry.id === 'g1').ensnared).toBe(false);
  });

  it('pivots under 20.1 when a Retiarius two hexes away also has the fighter in front', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    const twoNorth = neighborInDirection(north, 0);
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', south, 0);
    state = withGladiator(state, 'g3', {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g3', twoNorth, 3);
    expect(isInCombatFront(state.gladiators.find((entry) => entry.id === 'g2'), state.gladiators.find((entry) => entry.id === 'g1'), 1)).toBe(true);
    expect(isInCombatFront(state.gladiators.find((entry) => entry.id === 'g3'), state.gladiators.find((entry) => entry.id === 'g1'), 2)).toBe(true);
    const pivots = applyMultiOpponentPivots(state);
    expect(pivots.find((entry) => entry.gladiatorId === 'g1')?.rule).toBe('20.1');
  });

  it('resumes net escape after an Advanced surrender dispatch without replaying movement', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    const twoSouth = neighborInDirection(south, 3);
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', south, 3);
    state = plotPhaseOrder(state, 'g1', 'X');
    state = plotPhaseOrder(state, 'g2', 'X');
    state = plotPhaseOrder(state, 'g3', 'F');
    state = executeMovementStep(state);
    state = advancePhase(state);
    expect(state.phaseStep).toBe('netEscape');
    expect(cubeEquals(state.gladiators.find((entry) => entry.id === 'g3').position, twoSouth)).toBe(true);
    const afterMove = {...state.gladiators.find((entry) => entry.id === 'g3').position};
    const moved = state.gladiators.find((entry) => entry.id === 'g3').phasesMovedThisTurn;
    state = voluntarySurrender(state, 'g3');
    expect(state.phaseStep).toBe('missus');
    expect(state.missus.resume).toBe('netEscape');
    state = chooseMissusDispatch(state);
    if (state.phaseStep === 'missus') {
      state = continueAfterMissus(state);
    }
    expect(state.phaseStep).toBe('netEscape');
    expect(cubeEquals(state.gladiators.find((entry) => entry.id === 'g3').position, afterMove)).toBe(true);
    expect(state.gladiators.find((entry) => entry.id === 'g3').phasesMovedThisTurn).toBe(moved);
  });

  it('keeps a dead prone body as a backward-stumble obstacle (14.2)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', south, 0, {
      alive: false,
      conscious: false,
      posture: 'prone',
    });
    state = placeFacing(state, 'g3', neighborInDirection(north, 0), 3);
    state = plotPhaseOrder(state, 'g1', 'B');
    state = plotPhaseOrder(state, 'g3', 'X');
    state = executeMovementStep(state);
    expect(state.log.some((entry) =>
      entry.type === 'backwardObjectStumbleCheck' && entry.gladiatorId === 'g1',
    )).toBe(true);
  });

  it('skips a spared departed AI so later AI combat actions still run (19.23)', () => {
    let state = startedMatch({
      count: 3,
      advancedGame: true,
      controllers: ['human', 'ai', 'ai'],
    });
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', south, 0, {
      leftArena: true,
      missus: 'spared',
      posture: 'prone',
      alive: true,
      cf: {current: 1, max: 12},
    });
    state = placeFacing(state, 'g3', north, 3);
    state.phaseStep = 'combat';
    state.combat = {stage: 'resolved', revealed: true};
    expect(chooseAiCombatAction(state, 'g2', {rng: () => 0.99, style: 'cautious'}).type).toBe('none');
    expect(() => {
      state = advanceAiControllers(state, {rng: () => 0.99, style: 'cautious'});
    }).not.toThrow();
    expect(state.log.some((entry) => entry.type === 'voluntarySurrender' && entry.loserId === 'g2')).toBe(false);
    expect(state.log.some((entry) => entry.type === 'itemThrown' && entry.gladiatorId === 'g2')).toBe(false);
    expect(state.aiActionsTaken?.g2).toBeUndefined();
    expect(state.aiActionsTaken?.g3).toEqual({turn: state.turn, phase: state.phase});
  });

  it('resolves a remaining locked net escape after the other ensnared fighter is dispatched', () => {
    const setupTwoEnsnared = (playMode) => {
      let state = startedMatch({count: 4, playMode, advancedGame: true});
      const east = neighborInDirection(origin, 1);
      state = placeFacing(state, 'g1', origin, 0, {
        type: 'retiarius',
        weapon: {kind: 'trident', held: true, dropped: false},
        net: {held: true, dropped: false},
        shield: {present: false, dropped: true},
      });
      state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
      state = placeFacing(state, 'g3', east, 4, {
        type: 'retiarius',
        weapon: {kind: 'trident', held: true, dropped: false},
        net: {held: true, dropped: false},
        shield: {present: false, dropped: true},
      });
      state = placeFacing(state, 'g4', neighborInDirection(east, 1), 1, {
        ensnared: true,
        ensnaredBy: 'g3',
      });
      state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
      state = beginNetEscapeWindow(state);
      if (playMode === 'hotseat') {
        state = acknowledgeNetEscapeHandoff(state);
      }
      state = lockNetFree(state, 'g2', 0);
      if (playMode === 'hotseat') {
        state = acknowledgeNetEscapeHandoff(state);
      }
      expect(state.netEscape.locked.g2).toBe(true);
      expect(state.netEscape.locked.g4).toBe(false);
      state = voluntarySurrender(state, 'g4');
      expect(state.phaseStep).toBe('missus');
      expect(state.missus.resume).toBe('netEscape');
      state = chooseMissusDispatch(state);
      if (state.phaseStep === 'missus') {
        state = continueAfterMissus(state);
      }
      return state;
    };

    const assertResolved = (state) => {
      expect(state.log.some((entry) => entry.type === 'netEscapeResolved' && entry.gladiatorId === 'g2')).toBe(true);
      expect(state.gladiators.find((entry) => entry.id === 'g4').alive).toBe(false);
      if (state.phaseStep === 'netEscape') {
        expect(state.netEscape?.currentGladiatorId).toBeTruthy();
        expect(state.netEscape?.stage).toBe('drag');
      } else {
        expect(state.netEscape).toBeNull();
      }
    };

    assertResolved(setupTwoEnsnared('hotseat'));
    const online = setupTwoEnsnared('online');
    assertResolved(online);
    if (online.phaseStep === 'netEscape') {
      expect(online.netEscape.currentGladiatorId).toBeTruthy();
    } else {
      expect(() => applyOnlineAction({
        version: 1,
        seats: [{seatToken: 'seat-1', gladiatorId: 'g1', playerId: 'p1'}],
        state: online,
        processedActionIds: [],
      }, {
        seatToken: 'seat-1',
        expectedVersion: 1,
        actionId: 'after-dispatch',
        action: {type: 'advanceStep'},
      })).not.toThrow(/Net escape choices must be locked/);
    }
  });

  it('lets the player choose a legal net-toss target when more than one is in front (17.3)', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    const twoNorth = neighborInDirection(north, 0);
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', twoNorth, 3);
    state = plotPhaseOrder(state, 'g1', {notation: 'X(TN)', targetId: 'g3'});
    state = plotPhaseOrder(state, 'g2', 'X');
    state = plotPhaseOrder(state, 'g3', 'X');
    expect(state.plots.g1[state.phase].targetId).toBe('g3');
    state = executeMovementStep(state);
    expect(state.pending.netActions[0].targetId).toBe('g3');
    state = resolveNetAttacksHook(state);
    expect(state.log.find((entry) => entry.type === 'netAttackResolved')?.targetId).toBe('g3');
  });

  it('keeps plot locks waiting while a Moment of Truth is pending', () => {
    let state = startedMatch({count: 3, playMode: 'online', advancedGame: true});
    for (let phase = 1; phase <= 6; phase += 1) {
      state = plotTurnPhaseOrder(state, 'g2', phase, 'X');
    }
    state = lockGladiatorPlot(state, 'g2');
    state = voluntarySurrender(state, 'g2');
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.loserId).toBe('g2');
    expect(state.plotting.revealed).toBe(false);

    for (const id of ['g1', 'g3']) {
      expect(() => plotTurnPhaseOrder(state, id, 1, 'X')).toThrow(/Moment of Truth/i);
      expect(() => lockGladiatorPlot(state, id)).toThrow(/Moment of Truth/i);
    }
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.loserId).toBe('g2');
    expect(state.plotting.revealed).toBe(false);
  });

  it('rejects a second surrender while a Moment of Truth is pending', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = voluntarySurrender(state, 'g2');
    expect(state.missus?.loserId).toBe('g2');
    expect(() => voluntarySurrender(state, 'g3')).toThrow(/Moment of Truth/i);
    expect(state.missus?.loserId).toBe('g2');
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).not.toBe(false);
  });

  it('lets AI and online play continue after a rejected surrender during a pending Moment of Truth', () => {
    let state = startedMatch({
      count: 3,
      advancedGame: true,
      controllers: ['human', 'human', 'ai'],
    });
    state = withGladiator(state, 'g3', {cf: {current: 1, max: 14}});
    state = voluntarySurrender(state, 'g2');
    expect(state.phaseStep).toBe('missus');
    expect(() => advanceAiControllers(state)).not.toThrow();
    const afterAi = advanceAiControllers(state);
    expect(afterAi.missus?.loserId).toBe('g2');
    expect(afterAi.phaseStep).toBe('missus');

    let room = createOnlineRoom({
      code: 'GLAD-SUR2',
      matchOptions: {
        seed: 1981,
        advancedGame: true,
        gladiators: Array.from({length: 3}, (_, index) => ({
          id: `g${index + 1}`,
          playerId: `p${index + 1}`,
          name: `G${index + 1}`,
          type: DEFAULT_TYPES[index],
          overrides: {armorRoll: 4, characteristics},
        })),
      },
    });
    const guests = [];
    for (let index = 0; index < 2; index += 1) {
      const joined = joinOnlineRoom(room);
      room = joined.room;
      guests.push(joined.seat);
    }
    room = {
      ...room,
      state: voluntarySurrender(room.state, 'g2'),
    };
    expect(room.state.missus?.loserId).toBe('g2');
    expect(() => applyOnlineAction(room, {
      seatToken: guests[1].seatToken,
      expectedVersion: room.version,
      actionId: 'second-surrender',
      action: {type: 'SURRENDER', gladiatorId: 'g3'},
    })).toThrow(/Moment of Truth/i);
    expect(room.state.missus?.loserId).toBe('g2');
    expect(room.state.phaseStep).toBe('missus');
  });

  it('counts only enemies for equipment recovery interference (12.61)', () => {
    let state = startedMatch({count: 4, combatMode: 'team', advancedGame: true});
    state = placeFacing(state, 'g2', origin, 0, {
      weapon: {kind: 'sword', held: false, dropped: true},
    });
    state = placeFacing(state, 'g1', north, 3);
    state = placeFacing(state, 'g3', cube(5, -5, 0), 0);
    state = placeFacing(state, 'g4', cube(5, -4, -1), 0);
    state.droppedItems = [{id: 'item-1', kind: 'weapon', position: {...origin}, ownerId: 'g2'}];
    const recoverer = state.gladiators.find((entry) => entry.id === 'g2');
    const modifiers = recoveryModifiers(state, recoverer, state.droppedItems[0], {recoverMove: true});
    expect(modifiers.some((entry) => /opponent/.test(entry.reason))).toBe(false);

    state = placeFacing(state, 'g3', north, 3);
    const withEnemy = recoveryModifiers(
      state,
      state.gladiators.find((entry) => entry.id === 'g2'),
      state.droppedItems[0],
      {recoverMove: true},
    );
    expect(withEnemy.some((entry) => entry.drm === 2 && /opponent adjacent/.test(entry.reason))).toBe(true);
  });

  it('gives a Small shield under 3.6 only when an opposing gladiator is a Retiarius', () => {
    const state = createMatch({
      seed: 1981,
      playMode: 'sandbox',
      advancedGame: true,
      combatMode: 'team',
      gladiators: [
        fighter(0, {type: 'medium', teamId: 'A'}),
        fighter(1, {type: 'retiarius', teamId: 'A'}),
        fighter(2, {type: 'heavy', teamId: 'B'}),
        fighter(3, {type: 'light', teamId: 'B'}),
      ],
    });
    expect(state.gladiators.find((entry) => entry.id === 'g1').shield.size).toBe('large');
    expect(state.gladiators.find((entry) => entry.id === 'g3').shield.size).toBe('small');
    expect(state.gladiators.find((entry) => entry.id === 'g4').shield.size).toBe('small');

    let draft = createSetupDraft({seed: 1981, autoRoll: true, playerCount: 4});
    draft = setSetupAdvancedGame(draft, true);
    draft = setSetupCombatMode(draft, 'team');
    draft = updateSetupGladiator(draft, 0, {type: 'medium'});
    draft = updateSetupGladiator(draft, 1, {type: 'retiarius'});
    draft = updateSetupGladiator(draft, 2, {type: 'heavy'});
    draft = updateSetupGladiator(draft, 3, {type: 'light'});
    expect(draft.gladiators[0].shieldSize).toBe(
      lookupArmor('medium', draft.gladiators[0].armorRoll).shield,
    );
    expect(draft.gladiators[2].shieldSize).toBe('small');
    expect(draft.gladiators[3].shieldSize).toBe('small');
  });

  it('blocks throws and net drops while a Moment of Truth is pending', () => {
    let state = startedMatch({count: 3, advancedGame: true});
    state = voluntarySurrender(state, 'g2');
    state.combat = {revealed: true, stage: 'resolved', attacks: []};
    expect(() => throwHeldItem(state, {gladiatorId: 'g3', kind: 'weapon', direction: 1})).toThrow(/Moment of Truth/i);
    expect(() => executeMovementStep(state)).toThrow(/Moment of Truth/i);
    expect(() => resolveCombatPhase(state)).toThrow(/Moment of Truth/i);
    state = withGladiator(state, 'g1', {
      type: 'retiarius',
      net: {held: true, dropped: false},
    });
    expect(() => abandonNet(state, 'g1')).toThrow(/Moment of Truth/i);
    state = withGladiator(state, 'g3', {
      net: {held: true, grabbed: true, ownerId: 'g1'},
    });
    expect(() => dropGrabbedNet(state, {gladiatorId: 'g3', direction: 1})).toThrow(/Moment of Truth/i);
    expect(state.missus?.loserId).toBe('g2');
  });

  it('does not treat a teammate as a net-toss or net-lay target', () => {
    let state = startedMatch({count: 4, combatMode: 'team', advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', cube(5, -5, 0), 0);
    state = placeFacing(state, 'g4', cube(5, -4, -1), 0);
    state = plotPhaseOrder(state, 'g1', {notation: 'X(TN)', targetId: 'g2'});
    state = plotPhaseOrder(state, 'g2', 'X');
    state = plotPhaseOrder(state, 'g3', 'X');
    state = plotPhaseOrder(state, 'g4', 'X');
    state = executeMovementStep(state);
    state = resolveNetAttacksHook(state);
    expect(state.log.some((entry) => entry.type === 'netAttackResolved' && entry.targetId === 'g2')).toBe(false);
    expect(state.gladiators.find((entry) => entry.id === 'g2').ensnared).toBeFalsy();
    expect(state.log.some((entry) => entry.type === 'netAttackMissed' && entry.gladiatorId === 'g1')).toBe(true);
  });

  const lockTurnPlot = (state, gladiatorId) => {
    for (let phase = 1; phase <= 6; phase += 1) {
      state = plotTurnPhaseOrder(state, gladiatorId, phase, 'X');
    }
    return lockGladiatorPlot(state, gladiatorId);
  };

  it('reveals remaining plots when the last unlocked Basic player surrenders', () => {
    const lockOnline = () => {
      let state = startedMatch({count: 3, playMode: 'online'});
      state = lockTurnPlot(state, 'g1');
      state = lockTurnPlot(state, 'g2');
      expect(state.plotting.revealed).toBe(false);
      state = voluntarySurrender(state, 'g3');
      expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(false);
      expect(state.plotting.revealed).toBe(true);
      expect(() => resolveNextPhase(state)).not.toThrow();
      return state;
    };

    const lockHotseat = () => {
      let state = startedMatch({count: 3, playMode: 'hotseat'});
      state = acknowledgeHandoff(state);
      state = lockTurnPlot(state, 'g1');
      state = acknowledgeHandoff(state);
      state = lockTurnPlot(state, 'g2');
      state = acknowledgeHandoff(state);
      expect(state.plotting.currentGladiatorId).toBe('g3');
      state = voluntarySurrender(state, 'g3');
      expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(false);
      expect(state.plotting.revealed).toBe(true);
      expect(state.plotting.currentGladiatorId).not.toBe('g3');
      expect(() => resolveNextPhase(state)).not.toThrow();
      return state;
    };

    lockOnline();
    lockHotseat();

    let room = createOnlineRoom({
      code: 'GLAD-SUR3',
      matchOptions: {
        seed: 1981,
        advancedGame: false,
        gladiators: Array.from({length: 3}, (_, index) => ({
          id: `g${index + 1}`,
          playerId: `p${index + 1}`,
          name: `G${index + 1}`,
          type: DEFAULT_TYPES[index],
          overrides: {armorRoll: 4, characteristics},
        })),
      },
    });
    const guests = [];
    for (let index = 0; index < 2; index += 1) {
      const joined = joinOnlineRoom(room);
      room = joined.room;
      guests.push(joined.seat);
    }
    room = {
      ...room,
      state: lockTurnPlot(lockTurnPlot(room.state, 'g1'), 'g2'),
    };
    const surrendered = applyOnlineAction(room, {
      seatToken: guests[1].seatToken,
      expectedVersion: room.version,
      actionId: 'last-surrender',
      action: {type: 'SURRENDER', gladiatorId: 'g3'},
    });
    expect(surrendered.room.state.plotting.revealed).toBe(true);
    expect(() => applyOnlineAction(surrendered.room, {
      seatToken: guests[0].seatToken,
      expectedVersion: surrendered.room.version,
      actionId: 'after-surrender-advance',
      action: {type: 'advanceStep'},
    })).not.toThrow();
  });

  it('keeps unrevealed net-escape choices hidden while a Moment of Truth is pending', () => {
    let state = startedMatch({count: 4, playMode: 'online', advancedGame: true});
    const east = neighborInDirection(origin, 1);
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', east, 4, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g4', neighborInDirection(east, 1), 1, {
      ensnared: true,
      ensnaredBy: 'g3',
    });
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    state = lockNetFree(state, 'g2', 7);
    expect(getRedactedStateForPlayer(state, 'g3').netEscape.allocations.g2).toEqual({
      hidden: true,
      locked: true,
    });
    state = voluntarySurrender(state, 'g4');
    expect(state.phaseStep).toBe('missus');
    const redacted = getRedactedStateForPlayer(state, 'g3');
    expect(redacted.netEscape.allocations.g2).toEqual({hidden: true, locked: true});
    expect(redacted.netEscape.allocations.g2.netFree).toBeUndefined();
    const hiddenLog = redacted.log.find((entry) =>
      entry.type === 'netFreeAllocated' && entry.gladiatorId === 'g2',
    );
    expect(hiddenLog?.hidden).toBe(true);
    expect(hiddenLog?.netFree).toBeNull();
    expect(getRedactedStateForPlayer(state, 'g2').netEscape.allocations.g2.netFree).toBe(7);
  });

  it('stops waiting on a Basic fighter who surrenders during net escape', () => {
    const setup = (playMode) => {
      let state = startedMatch({count: 4, playMode});
      const east = neighborInDirection(origin, 1);
      state = placeFacing(state, 'g1', origin, 0, {
        type: 'retiarius',
        weapon: {kind: 'trident', held: true, dropped: false},
        net: {held: true, dropped: false},
        shield: {present: false, dropped: true},
      });
      state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
      state = placeFacing(state, 'g3', east, 4, {
        type: 'retiarius',
        weapon: {kind: 'trident', held: true, dropped: false},
        net: {held: true, dropped: false},
        shield: {present: false, dropped: true},
      });
      state = placeFacing(state, 'g4', neighborInDirection(east, 1), 1, {
        ensnared: true,
        ensnaredBy: 'g3',
      });
      state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
      state = beginNetEscapeWindow(state);
      if (playMode === 'hotseat') {
        state = acknowledgeNetEscapeHandoff(state);
      }
      state = lockNetFree(state, 'g2', 0);
      if (playMode === 'hotseat') {
        state = acknowledgeNetEscapeHandoff(state);
      }
      expect(state.netEscape.locked.g4).toBe(false);
      state = voluntarySurrender(state, 'g4');
      expect(state.gladiators.find((entry) => entry.id === 'g4').alive).toBe(false);
      expect(state.log.some((entry) =>
        entry.type === 'netEscapeResolved' && entry.gladiatorId === 'g2',
      )).toBe(true);
      if (state.phaseStep === 'netEscape') {
        expect(state.netEscape?.currentGladiatorId).not.toBe('g4');
      }
      return state;
    };

    setup('hotseat');
    setup('online');
  });

  it('stops waiting on a Basic Retiarius who surrenders during a drag choice', () => {
    let state = startedMatch({count: 3, playMode: 'online'});
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', south, 0);
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'drag',
      allocations: {g2: {netFree: 0, locked: true}},
      locked: {g2: true},
      drag: {g1: {cf: 0, targetId: 'g2', locked: false}},
      revealed: true,
      dragRevealed: false,
      currentGladiatorId: 'g1',
    };
    state = voluntarySurrender(state, 'g1');
    expect(state.gladiators.find((entry) => entry.id === 'g1').alive).toBe(false);
    expect(state.netEscape).toBeNull();
    expect(state.phaseStep).not.toBe('netEscape');
    expect(state.netEscape?.currentGladiatorId).not.toBe('g1');
  });

  it('stops waiting on a Basic fighter who surrenders during a prone replot', () => {
    let state = startedMatch({count: 3, playMode: 'online'});
    state = lockTurnPlot(state, 'g1');
    state = lockTurnPlot(state, 'g2');
    state = lockTurnPlot(state, 'g3');
    state = withGladiator(state, 'g3', {posture: 'prone'});
    state.plotting.replot = {phase: state.phase, gladiatorIds: ['g3']};
    state.plotting.revealed = false;
    state.plotting.stage = 'plotting';
    state.plotting.locked = {g1: true, g2: true, g3: false};
    state = voluntarySurrender(state, 'g3');
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(false);
    expect(state.plotting.replot).toBeFalsy();
    expect(state.plotting.revealed).toBe(true);
  });

  it('keeps unrevealed drag choices hidden while a Moment of Truth is pending', () => {
    let state = startedMatch({count: 4, playMode: 'online', advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', south, 0);
    state = placeFacing(state, 'g4', neighborInDirection(south, 1), 1);
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'drag',
      allocations: {g2: {netFree: 0, locked: true}},
      locked: {g2: true},
      drag: {g1: {cf: 0, targetId: 'g2', locked: false}},
      revealed: true,
      dragRevealed: false,
      currentGladiatorId: 'g1',
    };
    state = allocateDragCf(state, 'g1', 7);
    expect(getRedactedStateForPlayer(state, 'g3').netEscape.drag.g1.hidden).toBe(true);
    state = voluntarySurrender(state, 'g4');
    expect(state.phaseStep).toBe('missus');
    const redacted = getRedactedStateForPlayer(state, 'g3');
    expect(redacted.netEscape.drag.g1.hidden).toBe(true);
    expect(redacted.netEscape.drag.g1.cf).toBeUndefined();
    const hiddenLog = redacted.log.find((entry) =>
      entry.type === 'dragCfAllocated' && entry.gladiatorId === 'g1',
    );
    expect(hiddenLog?.hidden).toBe(true);
    expect(hiddenLog?.cf).toBeNull();
  });

  it('keeps hotseat net-escape choices hidden in the viewer during a Moment of Truth', () => {
    let state = startedMatch({count: 4, playMode: 'hotseat', advancedGame: true});
    const east = neighborInDirection(origin, 1);
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', east, 4, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g4', neighborInDirection(east, 1), 1, {
      ensnared: true,
      ensnaredBy: 'g3',
    });
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    state = acknowledgeNetEscapeHandoff(state);
    state = lockNetFree(state, 'g2', 7);
    state = acknowledgeNetEscapeHandoff(state);
    state = voluntarySurrender(state, 'g4');
    expect(state.phaseStep).toBe('missus');
    const view = viewerState(state);
    expect(view.netEscape.allocations.g2.hidden).toBe(true);
    expect(view.netEscape.allocations.g2.netFree).toBeUndefined();
  });

  it('clears a finished prone replot after the last replotter is dispatched', () => {
    let state = startedMatch({count: 3, playMode: 'online', advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', neighborInDirection(origin, 1), 4, {posture: 'prone'});
    state.plotting = {
      ...state.plotting,
      revealed: false,
      stage: 'plotting',
      locked: {g1: true, g2: true, g3: false},
      replot: {phase: state.phase, gladiatorIds: ['g3']},
      currentGladiatorId: null,
    };
    state = voluntarySurrender(state, 'g3');
    expect(state.phaseStep).toBe('missus');
    state = chooseMissusDispatch(state);
    if (state.phaseStep === 'missus') {
      state = continueAfterMissus(state);
    }
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).toBe(false);
    expect(state.plotting.replot).toBeFalsy();
    expect(state.plotting.revealed).toBe(true);
    expect(() => resolveNextPhase(state)).not.toThrow();
  });

  it('drops drag choices whose target is no longer ensnared or in play', () => {
    let state = createMatch({
      seed: 7,
      playMode: 'online',
      advancedGame: true,
      gladiators: Array.from({length: 4}, (_, index) => fighter(index, {
        type: index % 2 === 0 ? 'retiarius' : 'medium',
        name: ['Spartacus', 'Crixus', 'Flamma', 'Commodus'][index],
      })),
    });
    const east = neighborInDirection(origin, 1);
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', east, 4, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g4', neighborInDirection(east, 1), 1, {
      ensnared: true,
      ensnaredBy: 'g3',
    });
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    state = lockNetFree(state, 'g2', 0);
    state = lockNetFree(state, 'g4', 0);
    expect(state.netEscape.stage).toBe('drag');
    expect(state.netEscape.drag.g3.targetId).toBe('g4');
    state = voluntarySurrender(state, 'g4');
    expect(state.phaseStep).toBe('missus');
    state = chooseMissusDispatch(state);
    if (state.phaseStep === 'missus') {
      state = continueAfterMissus(state);
    }
    expect(state.gladiators.find((entry) => entry.id === 'g4').alive).toBe(false);
    expect(state.phaseStep).toBe('netEscape');
    expect(state.netEscape.stage).toBe('drag');
    expect(state.netEscape.drag.g1.targetId).toBe('g2');
    expect(state.netEscape.drag.g3).toBeUndefined();
    state = lockDragCf(state, 'g1', 0);
    expect(state.log.some((entry) => entry.type === 'netDragResolved' && entry.targetId === 'g4')).toBe(false);
    expect(state.log.some((entry) => entry.type === 'netDragResolved' && entry.targetId === 'g2')).toBe(true);
  });

  const pendingMissusSnapshot = (state) => ({
    phaseStep: state.phaseStep,
    loserId: state.missus?.loserId ?? null,
    winnerId: state.missus?.winnerId ?? null,
    stage: state.missus?.stage ?? null,
    resolved: state.missus?.resolved ?? null,
  });

  const expectActionRejected = (state, label, action) => {
    const before = pendingMissusSnapshot(state);
    expect(before.phaseStep, `${label} starts pending`).toBe('missus');
    expect(() => action(state), label).toThrow();
    expect(pendingMissusSnapshot(state), `${label} leaves the Moment intact`).toEqual(before);
  };

  const otherPlayerActions = (state) => {
    const actorId = (state.gladiators ?? []).find((gladiator) =>
      gladiator.alive !== false
      && !gladiator.leftArena
      && gladiator.id !== state.missus?.loserId,
    )?.id ?? 'g1';
    return [
      ['plotTurnPhaseOrder', (current) => plotTurnPhaseOrder(current, actorId, current.phase, 'X')],
      ['clearTurnPlot', (current) => clearTurnPlot(current, actorId)],
      ['lockGladiatorPlot', (current) => lockGladiatorPlot(current, actorId)],
      ['acknowledgeHandoff', (current) => acknowledgeHandoff(current)],
      ['allocateCombatFactors', (current) => allocateCombatFactors(current, actorId, {
        attacks: [],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
      })],
      ['lockCombatAllocation', (current) => lockCombatAllocation(current, actorId, {
        attacks: [],
        defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
      })],
      ['acknowledgeCombatHandoff', (current) => acknowledgeCombatHandoff(current)],
      ['allocateNetFree', (current) => allocateNetFree(current, 'g2', 1)],
      ['lockNetFree', (current) => lockNetFree(current, 'g2')],
      ['allocateDragCf', (current) => allocateDragCf(current, 'g1', 1)],
      ['lockDragCf', (current) => lockDragCf(current, 'g1', 8)],
      ['acknowledgeNetEscapeHandoff', (current) => acknowledgeNetEscapeHandoff(current)],
      ['throwHeldItem', (current) => throwHeldItem(current, {gladiatorId: actorId, kind: 'weapon', direction: 1})],
      ['voluntarySurrender', (current) => voluntarySurrender(current, actorId)],
      ['executeMovementStep', (current) => executeMovementStep(current)],
      ['resolveCombatPhase', (current) => resolveCombatPhase(current)],
      ['resolveNextPhase', (current) => resolveNextPhase(current)],
      ['advancePhase', (current) => advancePhase(current)],
      ['dropItem', (current) => dropItem(current, {kind: 'weapon', ownerId: actorId})],
    ];
  };

  const openPlottingMissus = (playMode) => {
    let state = startedMatch({count: 3, playMode, advancedGame: true});
    const plotterId = playMode === 'hotseat' ? state.plotting.currentGladiatorId : 'g2';
    if (playMode === 'hotseat') {
      state = acknowledgeHandoff(state);
    }
    for (let phase = 1; phase <= 6; phase += 1) {
      state = plotTurnPhaseOrder(state, plotterId, phase, 'X');
    }
    state = lockGladiatorPlot(state, plotterId);
    return voluntarySurrender(state, plotterId);
  };

  const openCombatMissus = (playMode) => {
    let state = startedMatch({count: 3, playMode, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state.phaseStep = 'combat';
    state = beginCombatPhase(state).state;
    return voluntarySurrender(state, 'g3');
  };

  const openNetEscapeMissus = (playMode) => {
    let state = startedMatch({count: 4, playMode, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', south, 0);
    state = placeFacing(state, 'g4', neighborInDirection(south, 1), 1);
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    return voluntarySurrender(state, 'g4');
  };

  const openDragMissus = (playMode) => {
    let state = startedMatch({count: 4, playMode, advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
      cf: {current: 20, max: 20},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', south, 0);
    state = placeFacing(state, 'g4', neighborInDirection(south, 1), 1);
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'drag',
      allocations: {g2: {netFree: 0, locked: true}},
      locked: {g2: true},
      drag: {g1: {cf: 0, targetId: 'g2', locked: false}},
      revealed: true,
      dragRevealed: false,
      currentGladiatorId: 'g1',
    };
    return voluntarySurrender(state, 'g3');
  };

  it('rejects drag allocations and locks while a Moment of Truth is pending', () => {
    const state = openDragMissus('online');
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.loserId).toBe('g3');
    expect(() => allocateDragCf(state, 'g1', 8)).toThrow(/Moment of Truth/i);
    expect(() => lockDragCf(state, 'g1', 12)).toThrow(/Moment of Truth/i);
    expect(() => lockDragCf(state, 'g1')).toThrow(/Moment of Truth/i);
    expect(state.missus?.loserId).toBe('g3');
    expect(state.phaseStep).toBe('missus');
    expect(state.gladiators.find((entry) => entry.id === 'g3').alive).not.toBe(false);
    expect(state.gladiators.find((entry) => entry.id === 'g2').posture).not.toBe('prone');
  });

  it('queues a second Moment of Truth instead of overwriting an unresolved one', () => {
    let state = startedMatch({count: 4, playMode: 'online', advancedGame: true});
    state = voluntarySurrender(state, 'g2');
    expect(state.missus?.loserId).toBe('g2');
    const first = {...state.missus};
    state = beginMomentOfTruth(state, {
      loserId: 'g3',
      winnerId: 'g1',
      rule: '19.1',
      reason: 'helpless',
      resume: 'combat',
    });
    expect(state.missus?.loserId).toBe(first.loserId);
    expect(state.missus?.winnerId).toBe(first.winnerId);
    expect(state.pending?.momentOfTruthQueue?.some((entry) => entry.loserId === 'g3')).toBe(true);
    state = chooseMissusDispatch(state);
    state = continueAfterMissus(state);
    expect(state.phaseStep).toBe('missus');
    expect(state.missus?.loserId).toBe('g3');
  });

  it('drops drag choices whose Retiarius is sitting out an appeal', () => {
    let state = createMatch({
      seed: 2,
      playMode: 'online',
      advancedGame: true,
      gladiators: Array.from({length: 4}, (_, index) => fighter(index, {
        type: index === 0 ? 'retiarius' : 'medium',
        name: ['Spartacus', 'Crixus', 'Flamma', 'Commodus'][index],
      })),
    });
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', south, 0, {cfAllocatedAttack: 20, cfAllocatedDefense: 0});
    state = placeFacing(state, 'g4', neighborInDirection(south, 1), 1);
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'drag',
      allocations: {g2: {netFree: 0, locked: true}},
      locked: {g2: true},
      drag: {g1: {cf: 0, targetId: 'g2', locked: false}},
      revealed: true,
      dragRevealed: false,
      currentGladiatorId: 'g1',
    };
    state = voluntarySurrender(state, 'g3');
    expect(state.missus?.winnerId).toBe('g1');
    state = chooseMissusAppeal(state);
    expect(state.missus?.spared).toBe(true);
    state = continueAfterMissus(state);
    expect(state.gladiators.find((entry) => entry.id === 'g1').appealSitOut).toBe(true);
    expect(state.gladiators.find((entry) => entry.id === 'g2').ensnared).toBe(true);
    expect(state.netEscape?.drag?.g1).toBeUndefined();
    expect(state.phaseStep).not.toBe('missus');
    expect(state.gladiators.find((entry) => entry.id === 'g2').posture).not.toBe('prone');
    expect(() => lockDragCf(state, 'g1', 8)).toThrow();
    expect(state.missus).toBeFalsy();
  });

  it('rejects every other player action while a Moment of Truth is pending from each window', () => {
    const windows = [
      ['plotting-online', openPlottingMissus('online')],
      ['plotting-hotseat', openPlottingMissus('hotseat')],
      ['combat-online', openCombatMissus('online')],
      ['combat-hotseat', openCombatMissus('hotseat')],
      ['netEscape-online', openNetEscapeMissus('online')],
      ['netEscape-hotseat', openNetEscapeMissus('hotseat')],
      ['drag-online', openDragMissus('online')],
      ['drag-hotseat', openDragMissus('hotseat')],
    ];
    windows.forEach(([name, state]) => {
      expect(state.phaseStep, name).toBe('missus');
      expect(state.missus?.resolved, name).toBe(false);
      otherPlayerActions(state).forEach(([label, action]) => {
        expectActionRejected(state, `${name} ${label}`, action);
      });
    });
  });

  const momentOfTruthOpen = (state) =>
    Boolean(state.missus) || (state.pending?.momentOfTruthQueue ?? []).length > 0;

  const expectMissusStepInvariant = (state, label) => {
    if (!momentOfTruthOpen(state)) {
      expect(state.phaseStep, label).not.toBe('missus');
    }
  };

  const onlineAdvance = (state, actionId) => applyOnlineAction({
    version: 1,
    status: 'playing',
    seats: [{seatToken: 'seat-1', gladiatorId: 'g1', playerId: 'p1', joined: true}],
    state,
    appliedActionIds: [],
  }, {
    seatToken: 'seat-1',
    expectedVersion: 1,
    actionId,
    action: {type: 'advanceStep'},
  });

  const setupOnlyEnsnared = ({stage = 'freeing'} = {}) => {
    let state = startedMatch({count: 3, playMode: 'online', advancedGame: true});
    state = placeFacing(state, 'g1', origin, 0, {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      net: {held: true, dropped: false},
      shield: {present: false, dropped: true},
    });
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = placeFacing(state, 'g3', south, 0);
    state.plotting = {...(state.plotting ?? {}), revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    if (stage === 'drag') {
      state = lockNetFree(state, 'g2', 0);
      expect(state.netEscape.stage).toBe('drag');
    }
    return state;
  };

  const finishMissus = (state, choice) => {
    if (state.missus?.stage === 'choice') {
      state = choice === 'appeal' ? chooseMissusAppeal(state) : chooseMissusDispatch(state);
    } else if (state.missus?.stage === 'appeal') {
      state = chooseMissusAppeal(state);
    }
    if (state.phaseStep === 'missus' && state.missus) {
      state = continueAfterMissus(state);
    }
    return state;
  };

  it('continues to combat after the only ensnared fighter is removed during net escape', () => {
    const cases = [
      ['freeing-dispatch', 'freeing', 'dispatch'],
      ['freeing-appeal', 'freeing', 'appeal'],
      ['drag-dispatch', 'drag', 'dispatch'],
    ];
    cases.forEach(([label, stage, choice]) => {
      let state = setupOnlyEnsnared({stage});
      state = voluntarySurrender(state, 'g2');
      expect(state.phaseStep, label).toBe('missus');
      expect(state.missus.resume, label).toBe('netEscape');
      state = finishMissus(state, choice);
      expect(state.gladiators.find((entry) => entry.id === 'g2').alive, label).toBe(false);
      expectMissusStepInvariant(state, label);
      expect(state.phaseStep, label).toBe('combat');
      expect(state.netEscape, label).toBeNull();
      expect(() => onlineAdvance(state, `after-${label}`), label).not.toThrow(/Moment of Truth/);
    });
  });

  it('keeps unmatched 8.462 CF loss when 20.3 ignores rear-attack defense', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    expect(isInCombatFront(state.gladiators.find((entry) => entry.id === 'g1'), state.gladiators.find((entry) => entry.id === 'g2'), 1)).toBe(true);
    expect(isInCombatFront(state.gladiators.find((entry) => entry.id === 'g1'), state.gladiators.find((entry) => entry.id === 'g3'), 1)).toBe(false);
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [{area: 2, cf: 3, order: 1, targetId: 'g1'}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g3', {
      attacks: [{area: 2, cf: 1, order: 1, targetId: 'g1'}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = resolveNextCombatAttack(state);
    expect(state.combat.results[0].attackerId).toBe('g2');
    state = applyCombatCfLossDuringPhase(state, 'g1', 3, 'wound');
    expect(state.combat.defense.g1[2]).toBe(-3);
    state = resolveCombatPhase(state);
    const rear = state.combat.results.find((entry) => entry.attackerId === 'g3');
    expect(rear).toMatchObject({
      allocatedCf: 1,
      defenseCf: -3,
      comparison: 4,
    });
  });

  it('still ignores allocated defense against a rear attack under 20.3', () => {
    let state = startedMatch({count: 3});
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g3', {
      attacks: [{area: 2, cf: 1, order: 1, targetId: 'g1'}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = resolveCombatPhase(state);
    const rear = state.combat.results.find((entry) => entry.attackerId === 'g3');
    expect(rear.defenseCf).toBe(0);
    expect(rear.comparison).toBe(1);
  });
});


