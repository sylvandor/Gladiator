import {describe, expect, it} from 'vitest';
import {saveSeatSession, shouldApplyOnlinePayload} from '../src/ui/onlineClient.js';
import {renderGuidedStepBanner} from '../src/ui/guideView.js';
import {victoryBannerHtml} from '../src/ui/format.js';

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

  it('keeps the in-memory seat token when saving the session throws', () => {
    const original = globalThis.localStorage;
    globalThis.localStorage = {
      setItem() {
        const error = new Error('quota');
        error.name = 'QuotaExceededError';
        throw error;
      },
    };
    expect(saveSeatSession({
      code: 'GLAD-4K9P',
      seatToken: 'seat-host',
      gladiatorId: 'g1',
      playerId: 'p1',
    })).toBe(false);
    globalThis.localStorage = original;
  });

  it('renders remotely supplied names as text in the guide and victory banner', () => {
    const htmlName = '<img src=x onerror=alert(1)>';
    globalThis.document = {
      querySelectorAll: () => [],
      querySelector: () => null,
    };
    const root = {hidden: false, innerHTML: ''};
    renderGuidedStepBanner(root, {
      status: 'ended',
      victory: {winnerName: htmlName, draw: false},
      gladiators: [{id: 'g1', name: htmlName}],
    });
    expect(root.innerHTML).not.toContain('<img');
    expect(root.innerHTML).toContain('&lt;img');
    expect(victoryBannerHtml({
      victory: {
        winnerName: htmlName,
        summary: [{name: htmlName, alive: true, conscious: true, cf: 1, stun: 0}],
      },
    })).not.toContain('<img');
  });
});
