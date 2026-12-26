import {describe, expect, it} from 'vitest';
import {handleRoomsRequest} from '../handler.js';
import {createMemoryRoomStore} from '../roomStore.js';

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

const call = (store, options) => handleRoomsRequest({store, origin: 'http://localhost', ...options});

describe('online rooms API', () => {
  it('creates, joins, polls redacted state, and rejects a bad token', async () => {
    const store = createMemoryRoomStore();
    const created = await call(store, {
      method: 'POST',
      path: '/api/rooms',
      body: {matchOptions},
    });
    expect(created.status).toBe(201);
    expect(created.body.code).toMatch(/^GLAD-/);
    expect(created.body.seatToken).toBeTruthy();
    expect(created.body.inviteUrl).toContain(`room=${created.body.code}`);
    expect(created.body.state.rngState).toBeUndefined();

    const missing = await call(store, {
      method: 'POST',
      path: `/api/rooms/${created.body.code}/actions`,
      body: {action: {type: 'submitPlot'}},
    });
    expect(missing.status).toBe(401);

    const lobby = await call(store, {
      method: 'GET',
      path: `/api/rooms/${created.body.code}`,
    });
    expect(lobby.status).toBe(200);
    expect(lobby.body.seats).toHaveLength(2);
    expect(lobby.body.state).toBeUndefined();
    expect(JSON.stringify(lobby.body)).not.toContain(created.body.seatToken);

    const joined = await call(store, {
      method: 'POST',
      path: `/api/rooms/${created.body.code}/join`,
      body: {},
    });
    expect(joined.status).toBe(200);
    expect(joined.body.seat.gladiatorId).toBe('g2');
    expect(joined.body.seatToken).toBeTruthy();
    expect(joined.body.seatToken).not.toBe(created.body.seatToken);

    const plotted = await call(store, {
      method: 'POST',
      path: `/api/rooms/${created.body.code}/actions`,
      headers: {'x-seat-token': created.body.seatToken},
      body: {
        expectedVersion: joined.body.version,
        actionId: 'host-plot',
        action: {type: 'plotPhase', phase: 1, notation: 'F'},
      },
    });
    expect(plotted.status).toBe(200);
    expect(plotted.body.state.plots.g1[1].notation).toBe('F');

    const locked = await call(store, {
      method: 'POST',
      path: `/api/rooms/${created.body.code}/actions`,
      headers: {'x-seat-token': created.body.seatToken},
      body: {
        expectedVersion: plotted.body.version,
        action: {type: 'submitPlot'},
      },
    });
    expect(locked.body.waitingForOpponent).toBe(true);

    const guestPoll = await call(store, {
      method: 'GET',
      path: `/api/rooms/${created.body.code}`,
      headers: {'x-seat-token': joined.body.seatToken},
      query: {},
    });
    expect(guestPoll.status).toBe(200);
    expect(guestPoll.body.state.plots.g1[1]).toEqual({hidden: true});
    expect(JSON.stringify(guestPoll.body)).not.toContain('"notation":"F"');
    expect(JSON.stringify(guestPoll.body)).not.toContain(created.body.seatToken);

    const wrong = await call(store, {
      method: 'GET',
      path: `/api/rooms/${created.body.code}`,
      headers: {'x-seat-token': 'deadbeef'},
    });
    expect(wrong.status).toBe(401);

    const rejoin = await call(store, {
      method: 'POST',
      path: `/api/rooms/${created.body.code}/join`,
      headers: {'x-seat-token': joined.body.seatToken},
      body: {seatToken: joined.body.seatToken},
    });
    expect(rejoin.body.rejoined).toBe(true);
    expect(rejoin.body.seat.gladiatorId).toBe('g2');
    expect(rejoin.body.state.plots.g2[1]).toBeNull();
  });

  it('returns unchanged when polling since the current version', async () => {
    const store = createMemoryRoomStore();
    const created = await call(store, {method: 'POST', path: '/api/rooms', body: {matchOptions}});
    await call(store, {method: 'POST', path: `/api/rooms/${created.body.code}/join`, body: {}});
    const current = await call(store, {
      method: 'GET',
      path: `/api/rooms/${created.body.code}`,
      headers: {'x-seat-token': created.body.seatToken},
    });
    const poll = await call(store, {
      method: 'GET',
      path: `/api/rooms/${created.body.code}`,
      headers: {'x-seat-token': created.body.seatToken},
      query: {sinceVersion: String(current.body.version)},
    });
    expect(poll.body.unchanged).toBe(true);
    expect(poll.body.state).toBeUndefined();
  });
});
