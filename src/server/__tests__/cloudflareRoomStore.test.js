import {describe, expect, it} from 'vitest';
import {createCloudflareRoomStore} from '../cloudflareRoomStore.js';
import {RoomStoreConflictError} from '../roomStore.js';

const delay = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

class DelayedKv {
  constructor() {
    this.data = new Map();
  }

  async get(code) {
    await delay(15);
    return this.data.get(code) ?? null;
  }

  async put(code, payload) {
    await delay(15);
    this.data.set(code, payload);
  }

  async delete(code) {
    this.data.delete(code);
  }
}

describe('Cloudflare room store', () => {
  it('lets only one concurrent write keep the expected version', async () => {
    const store = createCloudflareRoomStore(new DelayedKv());
    await store.putRoom('GLAD-4K9P', {code: 'GLAD-4K9P', version: 2, writer: 'seed'});

    const results = await Promise.allSettled([
      store.putRoom('GLAD-4K9P', {code: 'GLAD-4K9P', version: 3, writer: 'host'}, {expectedVersion: 2}),
      store.putRoom('GLAD-4K9P', {code: 'GLAD-4K9P', version: 3, writer: 'guest'}, {expectedVersion: 2}),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(RoomStoreConflictError);

    const stored = await store.getRoom('GLAD-4K9P');
    expect(stored.room.version).toBe(3);
    expect(['host', 'guest']).toContain(stored.room.writer);
    expect(stored.room.writer).toBe(fulfilled[0].value.room.writer);
  });
});
