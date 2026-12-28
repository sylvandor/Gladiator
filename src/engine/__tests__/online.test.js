import {describe, expect, it} from 'vitest';
import {
  applyOnlineAction,
  chooseAiCombatAllocation,
  chooseAiTurnPlot,
  createOnlineRoom,
  cube,
  cubeEquals,
  getRedactedStateForPlayer,
  joinOnlineRoom,
  lockCombatAllocation,
  lockGladiatorPlot,
  neighborInDirection,
  plotTurnPhaseOrder,
  redactRoomForSeat,
  resolveCombatPhase,
  resolveNextPhase,
} from '../index.js';

const matchOptions = {
  seed: 1981,
  gladiators: [
    {
      id: 'g1',
      playerId: 'p1',
      name: 'Spartacus',
      type: 'medium',
      overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}},
    },
    {
      id: 'g2',
      playerId: 'p2',
      name: 'Crixus',
      type: 'medium',
      overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}},
    },
  ],
};

const startedRoom = () => {
  const created = createOnlineRoom({
    code: 'GLAD-4K9P',
    matchOptions,
    origin: 'https://example.test',
  });
  const joined = joinOnlineRoom(created);
  return {
    room: joined.room,
    host: created.seats[0],
    guest: joined.seat,
  };
};

const plotAndSubmit = (room, seat, phases) => {
  let next = room;
  Object.entries(phases).forEach(([phase, notation]) => {
    next = applyOnlineAction(next, {
      seatToken: seat.seatToken,
      expectedVersion: next.version,
      action: {type: 'plotPhase', gladiatorId: seat.gladiatorId, phase: Number(phase), notation},
    }).room;
  });
  return applyOnlineAction(next, {
    seatToken: seat.seatToken,
    expectedVersion: next.version,
    action: {type: 'submitPlot', gladiatorId: seat.gladiatorId},
  }).room;
};

describe('online room protocol', () => {
  it('creates a readable room code, host seat token, and invite path', () => {
    const room = createOnlineRoom({matchOptions, origin: 'https://arena.test'});
    expect(room.code).toMatch(/^GLAD-[A-HJ-NP-Z2-9]{4}$/);
    expect(room.invitePath).toBe(`/?room=${room.code}`);
    expect(room.seats[0].seatToken).toMatch(/^[0-9a-f]+$/);
    expect(room.seats[0].joined).toBe(true);
    expect(room.seats[1].joined).toBe(false);
    expect(room.status).toBe('waiting');
    expect(room.state.playMode).toBe('online');
    expect(room.state.plotting.stage).toBe('plotting');
  });

  it('lets the second player claim the open seat and rejoin with the same token', () => {
    const created = createOnlineRoom({code: 'GLAD-7Q2M', matchOptions});
    const joined = joinOnlineRoom(created);
    expect(joined.rejoined).toBe(false);
    expect(joined.seat.gladiatorId).toBe('g2');
    expect(joined.seat.seatToken).toBeTruthy();
    expect(joined.room.status).toBe('playing');

    const rejoined = joinOnlineRoom(joined.room, {seatToken: joined.seat.seatToken});
    expect(rejoined.rejoined).toBe(true);
    expect(rejoined.seat.seatToken).toBe(joined.seat.seatToken);
    expect(rejoined.room.version).toBe(joined.room.version);
  });

  it('rejects actions with a missing or foreign seat token', () => {
    const {room, host, guest} = startedRoom();
    expect(() => applyOnlineAction(room, {
      seatToken: 'nope',
      action: {type: 'submitPlot'},
    })).toThrow(/seat token/i);

    expect(() => applyOnlineAction(room, {
      seatToken: host.seatToken,
      action: {type: 'plotPhase', gladiatorId: guest.gladiatorId, phase: 1, notation: 'F'},
    })).toThrow(/other gladiator/i);
  });

  it('records the first secret plot and reports waitingForOpponent until the other player locks', () => {
    let {room, host, guest} = startedRoom();
    room = plotAndSubmit(room, host, {1: 'F', 2: 'F'});

    const hostView = redactRoomForSeat(room, host);
    const guestView = redactRoomForSeat(room, guest);
    expect(hostView.waitingForOpponent).toBe(true);
    expect(guestView.waitingForOpponent).toBe(false);
    expect(hostView.state.plots.g1[1].notation).toBe('F');
    expect(guestView.state.plots.g1[1]).toEqual({hidden: true});
    expect(JSON.stringify(guestView)).not.toMatch(/"notation":"F"/);
    expect(guestView.state.rngState).toBeUndefined();
    expect(JSON.stringify(guestView)).not.toContain(host.seatToken);
    expect(room.state.plotting.revealed).toBe(false);

    room = plotAndSubmit(room, guest, {1: 'B'});
    expect(room.state.plotting.revealed).toBe(true);
    expect(redactRoomForSeat(room, host).waitingForOpponent).toBe(false);
    expect(redactRoomForSeat(room, guest).state.plots.g1[1].notation).toBe('F');
  });

  it('hides secret combat allocations from the opposing seat until both lock', () => {
    let {room, host, guest} = startedRoom();
    let guard = 0;
    while (
      !(room.state.phaseStep === 'combat' && room.state.combat && !room.state.combat.revealed)
      && room.state.status !== 'ended'
      && guard < 80
    ) {
      if (!room.state.plotting?.revealed) {
        room = plotAndSubmit(room, host, {1: 'F', 2: 'F', 3: 'F', 4: 'F'});
        room = plotAndSubmit(room, guest, {1: 'F', 2: 'F', 3: 'F', 4: 'F'});
      } else {
        room = applyOnlineAction(room, {
          seatToken: host.seatToken,
          expectedVersion: room.version,
          action: {type: 'advanceStep'},
        }).room;
      }
      guard += 1;
    }

    expect(room.state.phaseStep).toBe('combat');
    expect(room.state.combat).toBeTruthy();

    const allocation = {attacks: [{area: 2, cf: 2, order: 1}], defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0}};
    room = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      action: {type: 'submitCombatAllocation', allocation},
    }).room;

    const guestView = redactRoomForSeat(room, guest);
    expect(guestView.waitingForOpponent).toBe(false);
    expect(redactRoomForSeat(room, host).waitingForOpponent).toBe(true);
    expect(guestView.state.combat.allocations.g1).toEqual({hidden: true, locked: true});
    expect(JSON.stringify(guestView.state.combat.allocations.g1)).not.toMatch(/"cf":2/);
    expect(getRedactedStateForPlayer(room.state, 'g2').combat.allocations.g1.hidden).toBe(true);
  });

  it('rejects stale versions and treats a repeated actionId as idempotent', () => {
    let {room, host} = startedRoom();
    const first = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      actionId: 'plot-1',
      action: {type: 'plotPhase', phase: 1, notation: 'X'},
    });
    expect(() => applyOnlineAction(first.room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      action: {type: 'plotPhase', phase: 2, notation: 'F'},
    })).toThrow(/stale/i);

    const repeated = applyOnlineAction(first.room, {
      seatToken: host.seatToken,
      expectedVersion: first.room.version,
      actionId: 'plot-1',
      action: {type: 'plotPhase', phase: 2, notation: 'F'},
    });
    expect(repeated.idempotent).toBe(true);
    expect(repeated.room.version).toBe(first.room.version);
    expect(repeated.room.state.plots.g1[2]).toBeNull();
  });

  it('plays a full 2-client online Basic Game match without leaking unrevealed orders', () => {
    let {room, host, guest} = startedRoom();
    const seats = [host, guest];
    let steps = 0;

    while (room.state.status !== 'ended' && steps < 2500) {
      const state = room.state;
      if (!state.plotting?.revealed) {
        seats.forEach((seat) => {
          if (room.state.plotting.locked?.[seat.gladiatorId]) {
            return;
          }
          const plot = chooseAiTurnPlot(room.state, seat.gladiatorId);
          const view = redactRoomForSeat(room, seat);
          const opponentId = seat.gladiatorId === 'g1' ? 'g2' : 'g1';
          if (!room.state.plotting.revealed) {
            expect(view.state.plots[opponentId][1]?.hidden || view.state.plots[opponentId][1] == null || view.state.plotting.revealed).toBeTruthy();
          }
          room = applyOnlineAction(room, {
            seatToken: seat.seatToken,
            expectedVersion: room.version,
            action: {type: 'submitPlot', plots: plot.phases},
          }).room;
        });
      } else if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
        seats.forEach((seat) => {
          if (!room.state.combat || room.state.combat.locked?.[seat.gladiatorId]) {
            return;
          }
          const choice = chooseAiCombatAllocation(room.state, seat.gladiatorId);
          const opponent = seat.gladiatorId === 'g1' ? guest : host;
          room = applyOnlineAction(room, {
            seatToken: seat.seatToken,
            expectedVersion: room.version,
            action: {type: 'submitCombatAllocation', allocation: choice.allocation},
          }).room;
          if (room.state.combat && !room.state.combat.revealed) {
            const leaked = redactRoomForSeat(room, opponent);
            expect(leaked.state.combat.allocations[seat.gladiatorId]?.hidden).toBe(true);
          }
        });
      } else {
        room = applyOnlineAction(room, {
          seatToken: host.seatToken,
          expectedVersion: room.version,
          action: {type: 'advanceStep'},
        }).room;
      }
      steps += 1;
    }

    expect(steps).toBeLessThan(2500);
    expect(room.state.status).toBe('ended');
    expect(room.status).toBe('ended');
  });
});

describe('online engine simultaneity', () => {
  it('lets both online players write plots without a pass-the-device handoff', () => {
    const {room, host, guest} = startedRoom();
    let state = plotTurnPhaseOrder(room.state, host.gladiatorId, 1, 'F');
    state = plotTurnPhaseOrder(state, guest.gladiatorId, 1, 'B');
    expect(state.plots.g1[1].notation).toBe('F');
    expect(state.plots.g2[1].notation).toBe('B');
    expect(state.plotting.stage).toBe('plotting');
  });

  it('does not resolve a phase until both online plots are locked', () => {
    const {room} = startedRoom();
    expect(() => resolveNextPhase(room.state)).toThrow(/lock in secret plots/);
    expect(() => lockCombatAllocation(room.state, 'g1', {attacks: [], defense: {}})).toThrow(/combat/i);
  });

  it('applies a vacate collision choice sent with the online advanceStep action (7.51)', () => {
    let {room, host, guest} = startedRoom();
    const origin = cube(0, 0, 0);
    const south = neighborInDirection(origin, 3);
    room = {
      ...room,
      state: {
        ...room.state,
        gladiators: room.state.gladiators.map((gladiator) => {
          if (gladiator.id === 'g1') {
            return {...gladiator, type: 'heavy', position: origin, facing: 3};
          }
          if (gladiator.id === 'g2') {
            return {...gladiator, type: 'light', position: south, facing: 0};
          }
          return gladiator;
        }),
      },
    };
    room = plotAndSubmit(room, host, {1: 'F'});
    room = plotAndSubmit(room, guest, {1: 'X'});

    const occupied = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      action: {type: 'advanceStep'},
    }).room;
    expect(occupied.state.log.find((entry) => entry.type === 'collisionResolved')?.choice).toBe('occupy');

    const vacated = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      action: {type: 'advanceStep', collisionChoices: {default: 'vacate'}},
    }).room;
    const resolved = vacated.state.log.find((entry) => entry.type === 'collisionResolved');
    expect(resolved?.choice).toBe('vacate');
    const defender = vacated.state.gladiators.find((gladiator) => gladiator.id === resolved.defenderId);
    expect(cubeEquals(defender.position, resolved.hex)).toBe(true);
  });

  it('opens online plotting when a surviving prone fighter must rewrite the next phase', () => {
    let {room, host, guest} = startedRoom();
    room = plotAndSubmit(room, host, {1: 'X', 2: 'F'});
    room = plotAndSubmit(room, guest, {1: 'X', 2: 'X'});
    let state = room.state;
    state = resolveNextPhase(state);
    if (state.phaseStep === 'combat' && state.combat && state.combat.stage !== 'resolved') {
      if (!state.combat.revealed) {
        state.gladiators.forEach((gladiator) => {
          if (!state.combat.locked?.[gladiator.id]) {
            state = lockCombatAllocation(state, gladiator.id, {attacks: [], defense: {}});
          }
        });
      }
      state = resolveCombatPhase(state);
    }
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {...gladiator, posture: 'prone', conscious: true, mustStumble: true}
          : gladiator
      )),
    };
    if (state.phaseStep === 'combat') {
      state = resolveNextPhase(state);
    }
    expect(state.plotting.replot?.gladiatorIds).toContain('g1');
    expect(state.plotting.stage).toBe('plotting');
    state = plotTurnPhaseOrder(state, 'g1', state.phase, 'KN');
    state = lockGladiatorPlot(state, 'g1');
    expect(state.plotting.replot).toBeFalsy();
  });

  it('plots a full online turn after a conscious prone fighter survives rollover', () => {
    let {room, host, guest} = startedRoom();
    const waitPlot = {1: 'X', 2: 'X', 3: 'X', 4: 'X', 5: 'X', 6: 'X'};
    room = plotAndSubmit(room, host, waitPlot);
    room = plotAndSubmit(room, guest, waitPlot);
    let state = room.state;
    for (let step = 0; step < 40 && state.turn === 1 && state.status !== 'ended'; step += 1) {
      if (state.phaseStep === 'combat' && state.combat && state.combat.stage !== 'resolved') {
        if (!state.combat.revealed) {
          state.gladiators.forEach((gladiator) => {
            if (!state.combat.locked?.[gladiator.id]) {
              state = lockCombatAllocation(state, gladiator.id, {attacks: [], defense: {}});
            }
          });
        }
        state = resolveCombatPhase(state);
        continue;
      }
      if (state.plotting?.stage === 'resolution' || state.phaseStep === 'combat') {
        state = resolveNextPhase(state);
      }
    }
    expect(state.turn).toBe(2);
    expect(state.plotting.stage).toBe('plotting');
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {...gladiator, posture: 'prone', mustStumble: true, conscious: true}
          : gladiator
      )),
    };
    expect(state.plotting.replot).toBeFalsy();
    state = plotTurnPhaseOrder(state, 'g1', 1, 'KN');
    state = plotTurnPhaseOrder(state, 'g1', 2, 'F');
    expect(state.plots.g1[2].notation).toBe('F');
  });

  it('opens online plotting when the next locked phase was plotted blank after a prone fall', () => {
    let {room, host, guest} = startedRoom();
    room = plotAndSubmit(room, host, {1: 'X'});
    room = plotAndSubmit(room, guest, {1: 'X'});
    let state = room.state;
    state = resolveNextPhase(state);
    if (state.phaseStep === 'combat' && state.combat && state.combat.stage !== 'resolved') {
      if (!state.combat.revealed) {
        state.gladiators.forEach((gladiator) => {
          if (!state.combat.locked?.[gladiator.id]) {
            state = lockCombatAllocation(state, gladiator.id, {attacks: [], defense: {}});
          }
        });
      }
      state = resolveCombatPhase(state);
    }
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1'
          ? {...gladiator, posture: 'prone', conscious: true, mustStumble: true}
          : gladiator
      )),
    };
    if (state.phaseStep === 'combat') {
      state = resolveNextPhase(state);
    }
    expect(state.plots.g1[2]).toBeNull();
    expect(state.plotting.replot?.gladiatorIds).toContain('g1');
    expect(state.plotting.stage).toBe('plotting');
    expect(() => resolveNextPhase(state)).toThrow(/lock in secret plots/);
    state = plotTurnPhaseOrder(state, 'g1', state.phase, 'KN');
    state = lockGladiatorPlot(state, 'g1');
    expect(state.plotting.replot).toBeFalsy();
    expect(state.plotting.revealed).toBe(true);
  });

  it('reveals an empty online turn when no conscious plotter remains at rollover', () => {
    let {room, host, guest} = startedRoom();
    room = plotAndSubmit(room, host, {});
    room = plotAndSubmit(room, guest, {});
    let state = room.state;
    const resolveFullPhase = (current) => {
      let next = resolveNextPhase(current);
      if (next.phaseStep === 'combat' && next.combat && next.combat.stage !== 'resolved') {
        if (!next.combat.revealed) {
          next.gladiators.forEach((gladiator) => {
            if (!next.combat.locked?.[gladiator.id]) {
              next = lockCombatAllocation(next, gladiator.id, {attacks: [], defense: {}});
            }
          });
        }
        next = resolveCombatPhase(next);
      }
      if (next.phaseStep === 'combat') {
        next = resolveNextPhase(next);
      }
      return next;
    };
    for (let phase = 1; phase <= 7; phase += 1) {
      state = resolveFullPhase(state);
    }
    expect(state.phase).toBe(8);
    state = {
      ...state,
      gladiators: state.gladiators.map((gladiator) => ({
        ...gladiator,
        conscious: false,
        posture: 'prone',
        stun: 20,
        cf: {current: 0, max: gladiator.cf.max},
      })),
    };
    state = resolveFullPhase(state);
    expect(state.status).not.toBe('ended');
    expect(state.turn).toBe(2);
    expect(state.phase).toBe(1);
    expect(state.gladiators.every((gladiator) => gladiator.conscious === false)).toBe(true);
    expect(state.plotting.revealed).toBe(true);
    expect(state.plotting.stage).toBe('resolution');
    state = resolveFullPhase(state);
    expect(state.log.some((entry) => entry.type === 'stunRecoveryHook' || entry.type === 'stunRecovered')).toBe(true);
  });
});
