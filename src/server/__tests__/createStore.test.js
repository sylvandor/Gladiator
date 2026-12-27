import {afterEach, describe, expect, it, vi} from 'vitest';
import {createRoomStore} from '../createStore.js';

describe('room store selection', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses memory storage outside production when blobs are unavailable', async () => {
    vi.stubEnv('NETLIFY', '');
    vi.stubEnv('NODE_ENV', 'test');
    const store = await createRoomStore();
    expect(store).toBeTruthy();
    expect(typeof store.getRoom).toBe('function');
  });

  it('refuses a process-local memory store in production when blobs are unavailable', async () => {
    vi.stubEnv('NETLIFY', '');
    vi.stubEnv('NETLIFY_BLOBS_CONTEXT', '');
    vi.stubEnv('BLOBS_TOKEN', '');
    vi.stubEnv('NETLIFY_BLOBS_TOKEN', '');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(createRoomStore()).rejects.toThrow(/Persistent room storage is unavailable/);
  });
});
