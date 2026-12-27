import {describe, expect, it} from 'vitest';
import {shouldApplyOnlinePayload} from '../src/ui/onlineClient.js';

describe('online payload application', () => {
  const session = {
    code: 'GLAD-4K9P',
    version: 5,
    seatToken: 'seat-host',
  };

  it('rejects a room payload older than the currently applied version', () => {
    expect(shouldApplyOnlinePayload(session, {
      code: 'GLAD-4K9P',
      version: 4,
      state: {turn: 1},
    })).toBe(false);
  });

  it('rejects an older unchanged poll so the version cannot roll backward', () => {
    expect(shouldApplyOnlinePayload(session, {
      unchanged: true,
      code: 'GLAD-4K9P',
      version: 3,
      waitingForOpponent: true,
    })).toBe(false);
  });

  it('rejects a payload that belongs to a different room session', () => {
    expect(shouldApplyOnlinePayload(session, {
      code: 'GLAD-7Q2M',
      version: 6,
      state: {turn: 2},
    })).toBe(false);
  });

  it('accepts a newer payload for the active room', () => {
    expect(shouldApplyOnlinePayload(session, {
      code: 'GLAD-4K9P',
      version: 6,
      state: {turn: 2},
    })).toBe(true);
  });
});
