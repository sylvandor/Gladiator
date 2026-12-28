const clone = (value) => JSON.parse(JSON.stringify(value));

export class RoomStoreConflictError extends Error {
  constructor(message = 'Room version conflict') {
    super(message);
    this.name = 'RoomStoreConflictError';
    this.code = 'version_conflict';
    this.status = 409;
  }
}

export class MemoryRoomStore {
  constructor() {
    this.rooms = new Map();
  }

  async getRoom(code) {
    const entry = this.rooms.get(code);
    if (!entry) {
      return null;
    }
    return {
      room: clone(entry.room),
      etag: String(entry.room.version),
      version: entry.room.version,
    };
  }

  async putRoom(code, room, {expectedVersion, etag} = {}) {
    const current = this.rooms.get(code);
    if (expectedVersion != null && current && Number(current.room.version) !== Number(expectedVersion)) {
      throw new RoomStoreConflictError();
    }
    if (etag != null && current && String(current.room.version) !== String(etag)) {
      throw new RoomStoreConflictError();
    }
    if (expectedVersion != null && !current && Number(expectedVersion) !== 0) {
      throw new RoomStoreConflictError();
    }
    const stored = clone(room);
    this.rooms.set(code, {room: stored});
    return {room: clone(stored), etag: String(stored.version), version: stored.version};
  }

  async deleteRoom(code) {
    this.rooms.delete(code);
  }
}

export const createMemoryRoomStore = () => new MemoryRoomStore();
