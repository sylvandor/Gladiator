import {RoomStoreConflictError} from './roomStore.js';

/**
 * Storage adapter for a later Cloudflare Workers deploy.
 * Pass a KV namespace or a Durable Object stub that implements get/put/delete.
 * Durable Objects are preferred in production because KV is eventually consistent.
 */
export class CloudflareRoomStore {
  constructor(binding) {
    this.binding = binding;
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

  async putRoom(code, room, {expectedVersion} = {}) {
    const current = await this.getRoom(code);
    if (expectedVersion != null && current && Number(current.room.version) !== Number(expectedVersion)) {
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
