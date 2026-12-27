const STORAGE_PREFIX = 'gladiator.online.';

export const storageKeyForRoom = (code) => `${STORAGE_PREFIX}${String(code ?? '').toUpperCase()}`;

export const onlineResponseIsCurrent = (startedEpoch, currentEpoch) =>
  startedEpoch === currentEpoch;

export const shouldApplyOnlinePayload = (session, payload) => {
  if (!payload) {
    return false;
  }
  if (!session?.code) {
    return true;
  }
  if (payload.code && String(payload.code).toUpperCase() !== String(session.code).toUpperCase()) {
    return false;
  }
  if (
    session.version != null
    && payload.version != null
    && Number(payload.version) < Number(session.version)
  ) {
    return false;
  }
  return true;
};

export const loadSeatSession = (code) => {
  try {
    const raw = localStorage.getItem(storageKeyForRoom(code));
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.error({
      code: 'SEAT_SESSION_LOAD_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return null;
  }
};

export const saveSeatSession = (session) => {
  if (!session?.code || !session?.seatToken) {
    return false;
  }
  try {
    localStorage.setItem(storageKeyForRoom(session.code), JSON.stringify({
      code: session.code,
      seatToken: session.seatToken,
      gladiatorId: session.gladiatorId,
      playerId: session.playerId,
    }));
    return true;
  } catch (error) {
    console.error({
      code: 'SEAT_SESSION_SAVE_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return false;
  }
};

export const clearSeatSession = (code) => {
  if (!code) {
    return;
  }
  try {
    localStorage.removeItem(storageKeyForRoom(code));
  } catch (error) {
    console.error({
      code: 'SEAT_SESSION_CLEAR_FAILED',
      errorClass: error?.name ?? 'Error',
    });
  }
};

export const roomCodeFromLocation = (locationLike = globalThis.location) => {
  try {
    const params = new URLSearchParams(locationLike.search ?? '');
    const code = params.get('room');
    return code ? String(code).trim().toUpperCase() : null;
  } catch (error) {
    console.error({
      code: 'ROOM_CODE_PARSE_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return null;
  }
};

export const writeRoomQuery = (code) => {
  if (typeof history === 'undefined' || typeof location === 'undefined') {
    return;
  }
  const url = new URL(location.href);
  if (code) {
    url.searchParams.set('room', code);
  } else {
    url.searchParams.delete('room');
  }
  history.replaceState({}, '', url);
};

const request = async (path, {method = 'GET', seatToken, body} = {}) => {
  const headers = {'content-type': 'application/json'};
  if (seatToken) {
    headers['x-seat-token'] = seatToken;
  }
  const response = await fetch(path, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `Online request failed (${response.status})`);
    error.status = response.status;
    error.code = payload.code;
    error.payload = payload;
    throw error;
  }
  return payload;
};

export const createOnlineRoomRequest = (matchOptions) =>
  request('/api/rooms', {method: 'POST', body: {matchOptions}});

export const joinOnlineRoomRequest = (code, seatToken) =>
  request(`/api/rooms/${encodeURIComponent(code)}/join`, {
    method: 'POST',
    seatToken,
    body: seatToken ? {seatToken} : {},
  });

export const pollOnlineRoomRequest = (code, seatToken, sinceVersion) => {
  const params = new URLSearchParams();
  if (sinceVersion != null) {
    params.set('sinceVersion', String(sinceVersion));
  }
  const query = params.toString();
  return request(`/api/rooms/${encodeURIComponent(code)}${query ? `?${query}` : ''}`, {
    seatToken,
  });
};

export const submitOnlineActionRequest = (code, seatToken, {expectedVersion, actionId, action}) =>
  request(`/api/rooms/${encodeURIComponent(code)}/actions`, {
    method: 'POST',
    seatToken,
    body: {expectedVersion, actionId, action},
  });

export const newActionId = () => {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `act-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

export const inviteLinkFor = (code) => {
  const origin = globalThis.location?.origin ?? '';
  return `${origin}/?room=${encodeURIComponent(code)}`;
};
