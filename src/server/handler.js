import {
  OnlineError,
  applyOnlineAction,
  createOnlineRoom,
  findSeatByToken,
  inviteUrlFor,
  joinOnlineRoom,
  normalizeRoomCode,
  redactRoomForSeat,
} from '../engine/online.js';
import {RoomStoreConflictError} from './roomStore.js';

const json = (status, body, extraHeaders = {}) => ({
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  },
  body,
});

const parsePath = (pathname = '') => {
  const clean = String(pathname).split('?')[0].replace(/\/+$/, '') || '/';
  const markers = ['/api/rooms', '/.netlify/functions/rooms', '/rooms'];
  let rest = clean;
  for (const marker of markers) {
    const index = clean.indexOf(marker);
    if (index >= 0) {
      rest = clean.slice(index + marker.length) || '/';
      break;
    }
  }
  const parts = rest.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  return {
    code: parts[0] ? normalizeRoomCode(parts[0]) : null,
    action: parts[1] ?? null,
  };
};

const readToken = (headers = {}, query = {}, body = {}) =>
  headers['x-seat-token']
  || headers['X-Seat-Token']
  || query.seatToken
  || body.seatToken
  || null;

const originFrom = (headers = {}, fallback = '') => {
  const proto = headers['x-forwarded-proto'] || headers['X-Forwarded-Proto'] || 'https';
  const host = headers['x-forwarded-host'] || headers['X-Forwarded-Host'] || headers.host || headers.Host;
  if (host) {
    return `${proto}://${host}`;
  }
  return fallback;
};

const errorResponse = (error) => {
  if (error instanceof OnlineError || error instanceof RoomStoreConflictError) {
    return json(error.status ?? 400, {error: error.message, code: error.code ?? 'error'});
  }
  return json(500, {error: 'Online room request failed.', code: 'server_error'});
};

const withSeatPayload = (room, seat, origin, extra = {}) => {
  const view = redactRoomForSeat(room, seat);
  return {
    ...view,
    inviteUrl: inviteUrlFor(origin || room.origin, room.code),
    ...extra,
  };
};

const mutateRoom = async (store, code, mutator) => {
  let lastError = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const current = await store.getRoom(code);
    if (!current) {
      throw new OnlineError('Room not found.', 404, 'not_found');
    }
    try {
      const nextRoom = await mutator(current.room);
      if (nextRoom === current.room) {
        return current.room;
      }
      await store.putRoom(code, nextRoom, {
        expectedVersion: current.room.version,
        etag: current.etag,
      });
      return nextRoom;
    } catch (error) {
      lastError = error;
      if (error instanceof RoomStoreConflictError || error?.code === 'version_conflict') {
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new RoomStoreConflictError();
};

export const handleRoomsRequest = async ({
  method = 'GET',
  path = '/api/rooms',
  query = {},
  headers = {},
  body = {},
  store,
  origin = '',
} = {}) => {
  try {
    if (!store) {
      throw new OnlineError('Room store is not configured.', 500, 'store_missing');
    }

    const verb = String(method || 'GET').toUpperCase();
    const route = parsePath(path);
    const requestOrigin = origin || originFrom(headers);
    const payload = body && typeof body === 'object' ? body : {};

    if (verb === 'OPTIONS') {
      return json(204, {});
    }

    if (verb === 'POST' && !route.code) {
      let room = null;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        room = createOnlineRoom({
          matchOptions: payload.matchOptions ?? payload,
          origin: requestOrigin,
        });
        const existing = await store.getRoom(room.code);
        if (existing) {
          continue;
        }
        try {
          await store.putRoom(room.code, room, {expectedVersion: 0});
          const host = room.seats[0];
          return json(201, withSeatPayload(room, host, requestOrigin, {
            seatToken: host.seatToken,
          }));
        } catch (error) {
          if (error instanceof RoomStoreConflictError) {
            continue;
          }
          throw error;
        }
      }
      throw new OnlineError('Could not allocate a room code.', 503, 'code_exhausted');
    }

    if (!route.code) {
      return json(404, {error: 'Not found.', code: 'not_found'});
    }

    if (verb === 'POST' && route.action === 'join') {
      const token = readToken(headers, query, payload);
      const joined = {seat: null, rejoined: false};
      const room = await mutateRoom(store, route.code, (current) => {
        const result = joinOnlineRoom(current, {seatToken: token});
        joined.seat = result.seat;
        joined.rejoined = result.rejoined;
        return result.rejoined ? current : result.room;
      });
      const seat = findSeatByToken(room, joined.seat.seatToken) ?? joined.seat;
      return json(joined.rejoined ? 200 : 200, withSeatPayload(room, seat, requestOrigin, {
        seatToken: seat.seatToken,
        rejoined: joined.rejoined,
      }));
    }

    if (verb === 'GET' && !route.action) {
      const current = await store.getRoom(route.code);
      if (!current) {
        throw new OnlineError('Room not found.', 404, 'not_found');
      }
      const token = readToken(headers, query, payload);
      const seat = findSeatByToken(current.room, token);
      if (token && !seat) {
        throw new OnlineError('A valid seat token is required.', 401, 'unauthorized');
      }
      const sinceVersion = query.sinceVersion == null || query.sinceVersion === ''
        ? null
        : Number(query.sinceVersion);
      if (seat && Number.isFinite(sinceVersion) && sinceVersion >= current.room.version) {
        return json(200, {
          unchanged: true,
          code: current.room.code,
          version: current.room.version,
          status: current.room.status,
          waitingForOpponent: redactRoomForSeat(current.room, seat).waitingForOpponent,
        });
      }
      if (!seat) {
        return json(200, {
          code: current.room.code,
          version: current.room.version,
          status: current.room.status,
          invitePath: current.room.invitePath,
          inviteUrl: inviteUrlFor(requestOrigin || current.room.origin, current.room.code),
          waitingForOpponent: current.room.status === 'waiting',
          seat: null,
          seats: redactRoomForSeat(current.room, null).seats,
        });
      }
      return json(200, withSeatPayload(current.room, seat, requestOrigin));
    }

    if (verb === 'POST' && route.action === 'actions') {
      const token = readToken(headers, query, payload);
      let applied = null;
      const room = await mutateRoom(store, route.code, (current) => {
        const result = applyOnlineAction(current, {
          seatToken: token,
          expectedVersion: payload.expectedVersion ?? payload.version,
          actionId: payload.actionId,
          action: payload.action ?? payload,
        });
        applied = result;
        return result.room;
      });
      const seat = findSeatByToken(room, token);
      return json(200, withSeatPayload(room, seat, requestOrigin, {
        idempotent: Boolean(applied?.idempotent),
      }));
    }

    return json(404, {error: 'Not found.', code: 'not_found'});
  } catch (error) {
    return errorResponse(error);
  }
};

export const parseRoomsPath = parsePath;
