import {lockCombatAllocation, resolveCombatPhase} from './combat.js';
import {
  clearTurnPlot,
  getRedactedStateForPlayer,
  isLivingPlotter,
  livingPlotters,
  lockGladiatorPlot,
  plotTurnPhaseOrder,
  resolveNextPhase,
} from './plotting.js';
import {throwHeldItem} from './equipment.js';
import {createMatch} from './setup.js';
import {voluntarySurrender} from './surrender.js';
import {PHASES_PER_TURN} from './turn.js';
import {reduce} from './reducer.js';
import {continueAfterMissus} from './plotting.js';

export const ROOM_CODE_PATTERN = /^GLAD-[A-HJ-NP-Z2-9]{4}$/;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ACTION_ID_LIMIT = 48;

const clone = (value) => JSON.parse(JSON.stringify(value));

export class OnlineError extends Error {
  constructor(message, status = 400, code = 'bad_request') {
    super(message);
    this.name = 'OnlineError';
    this.status = status;
    this.code = code;
  }
}

const defaultRandomBytes = (length) => {
  const bytes = new Uint8Array(length);
  if (!globalThis.crypto?.getRandomValues) {
    throw new OnlineError('Secure random is unavailable.', 500, 'rng_unavailable');
  }
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
};

const bytesOf = (randomBytes, length) => {
  if (typeof randomBytes === 'function') {
    return randomBytes(length);
  }
  return defaultRandomBytes(length);
};

export const normalizeRoomCode = (code) => String(code ?? '').trim().toUpperCase();

export const generateRoomCode = (randomBytes) => {
  const bytes = bytesOf(randomBytes, 4);
  let suffix = '';
  for (let index = 0; index < 4; index += 1) {
    suffix += ROOM_ALPHABET[bytes[index] % ROOM_ALPHABET.length];
  }
  return `GLAD-${suffix}`;
};

export const generateSeatToken = (randomBytes) => {
  const bytes = bytesOf(randomBytes, 24);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
};

export const inviteUrlFor = (origin, code) => {
  const normalized = normalizeRoomCode(code);
  const base = String(origin ?? '').replace(/\/$/, '');
  return `${base}/?room=${encodeURIComponent(normalized)}`;
};

const defaultMatchOptions = (options = {}) => {
  const gladiators = options.gladiators ?? [
    {id: 'g1', playerId: 'p1', name: 'Spartacus', type: 'medium'},
    {id: 'g2', playerId: 'p2', name: 'Crixus', type: 'medium'},
  ];
  if (gladiators.length < 2 || gladiators.length > 4) {
    throw new OnlineError('Online invite matches support 2-4 gladiators.', 400, 'player_count');
  }
  return {
    seed: options.seed ?? 1981,
    playMode: 'online',
    advancedGame: Boolean(options.advancedGame),
    combatMode: options.combatMode === 'team' && gladiators.length === 4 ? 'team' : 'ffa',
    gladiators: gladiators.map((entry, index) => ({
      ...entry,
      id: entry.id ?? `g${index + 1}`,
      playerId: entry.playerId ?? `p${index + 1}`,
      controller: 'human',
    })),
  };
};

const publicSeats = (room) =>
  (room.seats ?? []).map((seat) => ({
    index: seat.index,
    gladiatorId: seat.gladiatorId,
    playerId: seat.playerId,
    name: seat.name,
    joined: Boolean(seat.joined),
  }));

const stripSecretsFromState = (state) => {
  const next = clone(state);
  delete next.rngState;
  return next;
};

const lobbyState = (state) => {
  const next = stripSecretsFromState(getRedactedStateForPlayer(state, '__lobby__'));
  Object.keys(next.plots ?? {}).forEach((id) => {
    next.plots[id] = {
      1: {hidden: true},
      2: {hidden: true},
      3: {hidden: true},
      4: {hidden: true},
      5: {hidden: true},
      6: {hidden: true},
      7: {hidden: true},
      8: {hidden: true},
    };
  });
  next.log = (next.log ?? []).filter((entry) => entry.type === 'matchCreated' || entry.type === 'hotseatTurnPlotStarted');
  return next;
};

export const findSeatByToken = (room, seatToken) => {
  if (!seatToken) {
    return null;
  }
  return (room.seats ?? []).find((seat) => seat.seatToken && seat.seatToken === seatToken) ?? null;
};

export const waitingForOpponent = (room, gladiatorId) => {
  if (!room || room.status === 'waiting') {
    return true;
  }
  const state = room.state;
  if (!state || state.status === 'ended') {
    return false;
  }
  if (!state.plotting?.revealed) {
    const selfLocked = Boolean(state.plotting?.locked?.[gladiatorId]);
    const opponentOpen = livingPlotters(state).some((gladiator) =>
      gladiator.id !== gladiatorId && !state.plotting?.locked?.[gladiator.id],
    );
    return selfLocked && opponentOpen;
  }
  if (state.combat && !state.combat.revealed && state.combat.stage !== 'resolved') {
    const selfLocked = Boolean(state.combat.locked?.[gladiatorId]);
    const opponentOpen = Object.keys(state.combat.locked ?? {}).some((id) =>
      id !== gladiatorId && !state.combat.locked[id],
    );
    return selfLocked && opponentOpen;
  }
  return false;
};

export const createOnlineRoom = ({
  code,
  matchOptions,
  origin,
  now = Date.now(),
  randomBytes,
} = {}) => {
  const roomCode = code ? normalizeRoomCode(code) : generateRoomCode(randomBytes);
  if (!ROOM_CODE_PATTERN.test(roomCode)) {
    throw new OnlineError('Room code must look like GLAD-4K9P.', 400, 'invalid_code');
  }
  const options = defaultMatchOptions(matchOptions);
  const state = createMatch(options);
  const hostToken = generateSeatToken(randomBytes);
  const seats = state.gladiators.map((gladiator, index) => ({
    index,
    gladiatorId: gladiator.id,
    playerId: gladiator.playerId,
    name: gladiator.name,
    seatToken: index === 0 ? hostToken : null,
    joined: index === 0,
  }));

  return {
    code: roomCode,
    version: 1,
    status: 'waiting',
    createdAt: now,
    updatedAt: now,
    origin: origin ?? '',
    invitePath: `/?room=${encodeURIComponent(roomCode)}`,
    seats,
    state,
    appliedActionIds: [],
  };
};

export const joinOnlineRoom = (room, {seatToken, now = Date.now(), randomBytes} = {}) => {
  if (!room) {
    throw new OnlineError('Room not found.', 404, 'not_found');
  }
  const existing = findSeatByToken(room, seatToken);
  if (existing) {
    return {room, seat: existing, rejoined: true};
  }

  const open = (room.seats ?? []).find((seat) => !seat.joined);
  if (!open) {
    throw new OnlineError('This room is full.', 409, 'room_full');
  }

  const next = clone(room);
  const seat = next.seats.find((entry) => entry.index === open.index);
  seat.seatToken = generateSeatToken(randomBytes);
  seat.joined = true;
  next.status = next.seats.every((entry) => entry.joined) ? 'playing' : 'waiting';
  next.version += 1;
  next.updatedAt = now;
  return {room: next, seat, rejoined: false};
};

export const redactRoomForSeat = (room, seat = null) => {
  if (!room) {
    throw new OnlineError('Room not found.', 404, 'not_found');
  }
  const seated = Boolean(seat?.gladiatorId);
  const redactedState = seated
    ? stripSecretsFromState(getRedactedStateForPlayer(room.state, seat.gladiatorId))
    : lobbyState(room.state);

  return {
    code: room.code,
    version: room.version,
    status: room.status,
    invitePath: room.invitePath,
    waitingForOpponent: seated
      ? waitingForOpponent(room, seat.gladiatorId)
      : room.status === 'waiting',
    seat: seated
      ? {
        index: seat.index,
        gladiatorId: seat.gladiatorId,
        playerId: seat.playerId,
        name: seat.name,
        joined: Boolean(seat.joined),
      }
      : null,
    seats: publicSeats(room),
    state: redactedState,
  };
};

const requireSeat = (room, seatToken) => {
  const seat = findSeatByToken(room, seatToken);
  if (!seat) {
    throw new OnlineError('A valid seat token is required.', 401, 'unauthorized');
  }
  return seat;
};

const assertOwnGladiator = (seat, gladiatorId) => {
  if (gladiatorId && gladiatorId !== seat.gladiatorId) {
    throw new OnlineError('This seat cannot act for the other gladiator.', 403, 'forbidden_seat');
  }
  return seat.gladiatorId;
};

const rememberActionId = (room, actionId) => {
  if (!actionId) {
    return room.appliedActionIds ?? [];
  }
  return [...(room.appliedActionIds ?? []), actionId].slice(-ACTION_ID_LIMIT);
};

const writeTurnPlot = (state, gladiatorId, plots = {}) => {
  let next = state;
  for (let phase = 1; phase <= PHASES_PER_TURN; phase += 1) {
    const entry = plots[phase] ?? plots[String(phase)];
    if (entry == null) {
      continue;
    }
    const notation = typeof entry === 'string' ? entry : (entry.notation ?? '');
    const recover = Boolean(typeof entry === 'object' && entry.recover);
    const recoverItemId = typeof entry === 'object' ? (entry.recoverItemId ?? null) : null;
    const targetId = typeof entry === 'object' ? (entry.targetId ?? null) : null;
    next = plotTurnPhaseOrder(
      next,
      gladiatorId,
      phase,
      recover || targetId || recoverItemId ? {notation, recover, recoverItemId, targetId} : notation,
    );
  }
  return next;
};

const COLLISION_CHOICES = new Set(['occupy', 'vacate']);

const normalizeCollisionChoices = (choices) => {
  if (choices == null) {
    return null;
  }
  if (typeof choices !== 'object' || Array.isArray(choices)) {
    throw new OnlineError('Collision choices must be an object.', 400, 'invalid_collision_choice');
  }
  const next = {};
  Object.entries(choices).forEach(([key, value]) => {
    if (!COLLISION_CHOICES.has(value)) {
      throw new OnlineError('Collision choice must be occupy or vacate.', 400, 'invalid_collision_choice');
    }
    next[key] = value;
  });
  return next;
};

const applyAdvanceStep = (state, action = {}) => {
  if (state.status === 'ended') {
    return state;
  }
  if (!state.plotting?.revealed) {
    throw new OnlineError('All players must lock secret plots before resolution.', 409, 'plots_unlocked');
  }
  if (state.phaseStep === 'netEscape') {
    throw new OnlineError('Net escape choices must be locked before combat (17.351).', 409, 'net_escape_unlocked');
  }
  if (state.phaseStep === 'missus') {
    if (state.missus?.stage === 'verdict' || state.missus?.resolved) {
      return continueAfterMissus(state);
    }
    throw new OnlineError('The Moment of Truth must be resolved first.', 409, 'missus_pending');
  }
  if (state.phaseStep === 'combat' && state.combat && !state.combat.revealed) {
    throw new OnlineError('All engaged players must lock combat allocations first.', 409, 'allocations_unlocked');
  }
  const next = clone(state);
  const collisionChoices = normalizeCollisionChoices(
    action.collisionChoices ?? action.payload?.collisionChoices,
  );
  if (collisionChoices) {
    next.collisionChoices = collisionChoices;
  }
  if (next.phaseStep === 'combat' && next.combat && next.combat.revealed && next.combat.stage !== 'resolved') {
    return resolveCombatPhase(next);
  }
  return resolveNextPhase(next);
};

export const applyOnlineAction = (room, {
  seatToken,
  expectedVersion,
  actionId,
  action,
  now = Date.now(),
} = {}) => {
  if (!room) {
    throw new OnlineError('Room not found.', 404, 'not_found');
  }
  const seat = requireSeat(room, seatToken);

  if (actionId && (room.appliedActionIds ?? []).includes(actionId)) {
    return {room, seat, idempotent: true};
  }
  if (expectedVersion != null && Number(expectedVersion) !== Number(room.version)) {
    throw new OnlineError('Room version is stale. Refresh and retry.', 409, 'version_conflict');
  }
  if (!action || typeof action.type !== 'string') {
    throw new OnlineError('Action must include a type.', 400, 'invalid_action');
  }
  if (room.status === 'waiting') {
    throw new OnlineError('Waiting for the invited player to join.', 409, 'waiting_for_player');
  }

  const gladiatorId = assertOwnGladiator(seat, action.gladiatorId ?? action.payload?.gladiatorId);
  let state = room.state;

  try {
    switch (action.type) {
      case 'plotPhase':
      case 'PLOT_TURN_PHASE_ORDER': {
        const rawNotation = action.notation ?? action.payload?.notation ?? action.payload?.order ?? '';
        const plotObject = rawNotation && typeof rawNotation === 'object' ? rawNotation : null;
        state = plotTurnPhaseOrder(
          state,
          gladiatorId,
          action.phase ?? action.payload?.phase,
          {
            notation: plotObject ? (plotObject.notation ?? '') : rawNotation,
            recover: Boolean(action.recover ?? action.payload?.recover ?? plotObject?.recover),
            recoverItemId: action.recoverItemId ?? action.payload?.recoverItemId ?? plotObject?.recoverItemId ?? null,
            targetId: action.targetId ?? action.payload?.targetId ?? plotObject?.targetId ?? null,
          },
        );
        break;
      }
      case 'clearPlot':
      case 'CLEAR_TURN_PLOT':
        state = clearTurnPlot(state, gladiatorId);
        break;
      case 'submitPlot':
      case 'LOCK_TURN_PLOT':
        if (action.plots ?? action.payload?.plots) {
          state = writeTurnPlot(state, gladiatorId, action.plots ?? action.payload.plots);
        }
        state = lockGladiatorPlot(state, gladiatorId);
        break;
      case 'submitCombatAllocation':
      case 'LOCK_COMBAT_ALLOCATION':
        state = lockCombatAllocation(
          state,
          gladiatorId,
          action.allocation ?? action.payload?.allocation ?? action.payload,
        );
        break;
      case 'throwItem':
      case 'THROW_ITEM':
        state = throwHeldItem(state, {
          gladiatorId,
          kind: action.kind ?? action.payload?.kind,
          direction: action.direction ?? action.payload?.direction,
          area: action.area ?? action.payload?.area,
          atHead: Boolean(action.atHead ?? action.payload?.atHead),
        });
        break;
      case 'surrender':
      case 'SURRENDER':
        state = voluntarySurrender(state, gladiatorId);
        break;
      case 'missusAppeal':
      case 'MISSUS_APPEAL':
        if (state.missus?.winnerId !== gladiatorId) {
          throw new OnlineError('Only the victor may allow a Missus appeal (19.24).', 403, 'forbidden_missus');
        }
        state = reduce(state, {type: 'MISSUS_APPEAL'});
        break;
      case 'missusDispatch':
      case 'MISSUS_DISPATCH':
        if (state.missus?.winnerId !== gladiatorId) {
          throw new OnlineError('Only the victor may dispatch without appeal (19.24).', 403, 'forbidden_missus');
        }
        state = reduce(state, {type: 'MISSUS_DISPATCH'});
        break;
      case 'acknowledgeMissus':
      case 'ACKNOWLEDGE_MISSUS':
      case 'continueAfterMissus':
      case 'CONTINUE_AFTER_MISSUS':
        if (state.missus?.winnerId && state.missus.winnerId !== gladiatorId) {
          throw new OnlineError('Only the victor may continue after the Moment of Truth (19.24).', 403, 'forbidden_missus');
        }
        state = reduce(state, {type: 'CONTINUE_AFTER_MISSUS'});
        break;
      case 'lockNetFree':
      case 'LOCK_NET_FREE':
        state = reduce(state, {
          type: 'LOCK_NET_FREE',
          payload: {gladiatorId, netFree: action.netFree ?? action.payload?.netFree ?? 0},
        });
        break;
      case 'lockDragCf':
      case 'LOCK_DRAG_CF':
        state = reduce(state, {
          type: 'LOCK_DRAG_CF',
          payload: {gladiatorId, cf: action.cf ?? action.payload?.cf ?? 0},
        });
        break;
      case 'abandonNet':
      case 'ABANDON_NET':
        state = reduce(state, {type: 'ABANDON_NET', payload: {gladiatorId}});
        break;
      case 'dropGrabbedNet':
      case 'DROP_GRABBED_NET':
        state = reduce(state, {
          type: 'DROP_GRABBED_NET',
          payload: {gladiatorId, direction: action.direction ?? action.payload?.direction},
        });
        break;
      case 'advanceStep':
      case 'RESOLVE_NEXT_PHASE':
      case 'RESOLVE_COMBAT_PHASE':
        state = applyAdvanceStep(state, action);
        break;
      default:
        throw new OnlineError(`Unknown online action: ${action.type}`, 400, 'unknown_action');
    }
  } catch (error) {
    if (error instanceof OnlineError) {
      throw error;
    }
    throw new OnlineError(error.message, 400, 'illegal_action');
  }

  const next = clone(room);
  next.state = state;
  next.version += 1;
  next.updatedAt = now;
  next.appliedActionIds = rememberActionId(room, actionId);
  if (state.status === 'ended') {
    next.status = 'ended';
  }
  return {room: next, seat, idempotent: false};
};

export const canPlotOnline = (state, gladiatorId) =>
  Boolean(
    state?.playMode === 'online'
    && state.plotting
    && !state.plotting.revealed
    && !state.plotting.locked?.[gladiatorId]
    && isLivingPlotter(state.gladiators.find((gladiator) => gladiator.id === gladiatorId)),
  );
