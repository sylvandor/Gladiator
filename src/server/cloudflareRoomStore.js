import {RoomStoreConflictError} from './roomStore.js';

/**
 * Storage adapter for a later Cloudflare Workers deploy.
 * Pass a KV namespace or a Durable Object stub that implements get/put/delete.
 * Durable Objects are preferred in production because KV is eventually consistent.
 */
export class CloudflareRoomStore {
  constructor(binding) {
    this.binding = binding;
    this.writes = new Map();
  }

  enqueue(code, task) {
    const previous = this.writes.get(code) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    this.writes.set(code, next);
    return next.finally(() => {
      if (this.writes.get(code) === next) {
        this.writes.delete(code);
      }
    });
  }

  async getRoom(code) {
    if (!this.binding) {
      return null;
    }
    const raw = typeof this.binding.get === 'function'
      ? await this.binding.get(code, {type: 'json'})
      : await this.binding.get(code);
    if (!raw) {
      return null;
    }
    const room = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return {room, etag: String(room.version), version: room.version};
  }

  async putRoom(code, room, options = {}) {
    return this.enqueue(code, () => this.writeRoom(code, room, options));
  }

  async writeRoom(code, room, {expectedVersion, etag} = {}) {
    if (typeof this.binding?.putIfVersion === 'function') {
      const written = await this.binding.putIfVersion(code, room, expectedVersion);
      if (written === false || written?.ok === false || written?.modified === false) {
        throw new RoomStoreConflictError();
      }
      return {room, etag: String(room.version), version: room.version};
    }

    const current = await this.getRoom(code);
    if (expectedVersion != null && current && Number(current.room.version) !== Number(expectedVersion)) {
      throw new RoomStoreConflictError();
    }
    if (etag != null && current && String(current.etag) !== String(etag)) {
      throw new RoomStoreConflictError();
    }
    if (expectedVersion != null && !current && Number(expectedVersion) !== 0) {
      throw new RoomStoreConflictError();
    }
    const payload = JSON.stringify(room);
    if (typeof this.binding.put === 'function') {
      await this.binding.put(code, payload);
    } else {
      await this.binding.set(code, payload);
    }
    return {room, etag: String(room.version), version: room.version};
  }

  async deleteRoom(code) {
    if (typeof this.binding.delete === 'function') {
      await this.binding.delete(code);
      return;
    }
    await this.binding.remove?.(code);
  }
}

export const createCloudflareRoomStore = (binding) => new CloudflareRoomStore(binding);
