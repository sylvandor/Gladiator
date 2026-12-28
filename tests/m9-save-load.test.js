import {describe, expect, it} from 'vitest';
import {
  acknowledgeHandoff,
  createCampaign,
  createMatch,
  deserializeCampaign,
  deserializeGameState,
  lockGladiatorPlot,
  plotPhaseOrder,
  plotTurnPhaseOrder,
  reduce,
  resolveNextPhase,
  spendExperience,
} from '../src/engine/index.js';
import {
  SAVE_SCHEMA_VERSION,
  SAVE_SLOT_IDS,
  createMemoryStorage,
  createSaveStore,
  deserializeSaveEnvelope,
  serializeSaveEnvelope,
} from '../src/engine/persistence.js';
import {createBrowserSaveStorage} from '../src/ui/browserSaveStorage.js';
import {readFileSync} from 'node:fs';
import {onlineResponseIsCurrent} from '../src/ui/onlineClient.js';

const PINNED_NOW = Date.parse('2026-12-27T02:50:00.000Z');

const fighters = (types = ['medium', 'heavy']) => types.map((type, index) => ({
  type,
  name: index === 0 ? 'Spartacus' : index === 1 ? 'Crixus' : `Gladiator ${index + 1}`,
  controller: index === 1 ? 'ai' : 'human',
  aiStyle: 'aggressive',
  overrides: {
    armorRoll: 4,
    characteristics: {tr: 12, st: -1, ag: 1, con: 2, w: 14},
  },
}));

const sandboxMatch = () => createMatch({
  seed: 1981,
  playMode: 'sandbox',
  gladiators: fighters(['medium', 'medium']),
});

const hotseatMatch = () => createMatch({
  seed: 4242,
  playMode: 'hotseat',
  gladiators: fighters(['medium', 'heavy']),
});

const plotAndLock = (state, notations) => {
  const ready = state.plotting.stage === 'handoff' ? acknowledgeHandoff(state) : state;
  let next = ready;
  Object.entries(notations).forEach(([phase, notation]) => {
    next = plotTurnPhaseOrder(next, next.plotting.currentGladiatorId, Number(phase), notation);
  });
  return lockGladiatorPlot(next, next.plotting.currentGladiatorId);
};

const quotaStorage = () => {
  const inner = createMemoryStorage();
  return {
    getItem: (key) => inner.getItem(key),
    setItem: () => {
      const error = new Error('The quota has been exceeded.');
      error.name = 'QuotaExceededError';
      error.code = 22;
      throw error;
    },
    removeItem: (key) => inner.removeItem(key),
  };
};

describe('versioned save envelope', () => {
  it('round-trips an in-progress sandbox match including RNG, turn, phase, and log', () => {
    let state = sandboxMatch();
    state = plotPhaseOrder(state, 'g1', {notation: 'F'});
    state = plotPhaseOrder(state, 'g2', {notation: 'B'});
    state = reduce(state, {type: 'ADVANCE_PHASE'});

    const envelope = serializeSaveEnvelope({
      kind: 'match',
      match: state,
      view: 'match',
      selectedIndex: 1,
      now: PINNED_NOW,
    });
    const restored = deserializeSaveEnvelope(envelope);

    expect(restored.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(restored.kind).toBe('match');
    expect(restored.savedAt).toBe(PINNED_NOW);
    expect(restored.match.rngState).toBe(state.rngState);
    expect(restored.match.turn).toBe(state.turn);
    expect(restored.match.phase).toBe(state.phase);
    expect(restored.match.phaseStep).toBe(state.phaseStep);
    expect(restored.match.log).toEqual(state.log);
    expect(restored.match.gladiators.map((gladiator) => gladiator.position)).toEqual(
      state.gladiators.map((gladiator) => gladiator.position),
    );
    expect(deserializeGameState(restored.match)).toEqual(deserializeGameState(state));
  });

  it('round-trips a held spare weapon and spare shield', () => {
    const state = sandboxMatch();
    state.gladiators[0].spareWeapon = {
      kind: 'trident',
      held: true,
      dropped: false,
      recoveredThisPhase: false,
    };
    state.gladiators[0].spareShield = {
      size: 'small',
      present: true,
      dropped: false,
      checked: 0,
      ruined: false,
    };

    const restored = deserializeSaveEnvelope(serializeSaveEnvelope({
      kind: 'match',
      match: state,
      view: 'match',
      now: PINNED_NOW,
    }));

    expect(restored.match.gladiators[0].spareWeapon).toEqual(state.gladiators[0].spareWeapon);
    expect(restored.match.gladiators[0].spareShield).toEqual(state.gladiators[0].spareShield);
  });

  it('preserves secret hotseat plots, play mode, and AI controller settings', () => {
    let state = hotseatMatch();
    state = plotAndLock(state, {1: 'F', 2: '(Q)F', 4: 'X'});
    expect(state.plotting.revealed).toBe(false);
    expect(state.plots.g1[1].notation).toBe('F');

    const restored = deserializeSaveEnvelope(serializeSaveEnvelope({
      kind: 'match',
      match: state,
      view: 'match',
      now: PINNED_NOW,
    }));

    expect(restored.match.playMode).toBe('hotseat');
    expect(restored.match.plotting.revealed).toBe(false);
    expect(restored.match.plotting.locked.g1).toBe(true);
    expect(restored.match.plots.g1[1].notation).toBe('F');
    expect(restored.match.plots.g1[2].notation).toBe('(Q)F');
    expect(restored.match.gladiators[1].controller).toBe('ai');
    expect(restored.match.gladiators[1].aiStyle).toBe('aggressive');
  });

  it('round-trips campaign state including RNG and unspent experience', () => {
    const campaign = createCampaign({
      seed: 1981,
      mode: 'experience',
      playerCount: 2,
      playMode: 'hotseat',
    });
    const restored = deserializeSaveEnvelope(serializeSaveEnvelope({
      kind: 'campaign',
      campaign,
      view: 'campaign',
      now: PINNED_NOW,
    }));

    expect(restored.kind).toBe('campaign');
    expect(restored.campaign.rngState).toBe(campaign.rngState);
    expect(restored.campaign.gladiators).toEqual(campaign.gladiators);
    expect(deserializeCampaign(restored.campaign)).toEqual(deserializeCampaign(campaign));
  });

  it('keeps a campaign match and the parent campaign together', () => {
    const campaign = createCampaign({seed: 7, mode: 'experience', playerCount: 2});
    const match = {
      ...sandboxMatch(),
      campaignMatch: true,
    };
    const restored = deserializeSaveEnvelope(serializeSaveEnvelope({
      kind: 'session',
      match,
      campaign,
      view: 'match',
      now: PINNED_NOW,
    }));

    expect(restored.match.campaignMatch).toBe(true);
    expect(restored.campaign.seed).toBe(7);
    expect(restored.view).toBe('match');
  });

  it('rejects corrupt JSON without throwing out of the store API', () => {
    const storage = createMemoryStorage();
    const store = createSaveStore({storage, now: () => PINNED_NOW});
    storage.setItem(store.keyFor('autosave'), '{not-json');

    const result = store.load('autosave');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('corrupt');
    expect(result.envelope).toBeNull();
  });

  it('rejects an unknown schema version', () => {
    expect(() => deserializeSaveEnvelope({
      schemaVersion: 99,
      kind: 'match',
      match: sandboxMatch(),
    })).toThrow(/schema/i);

    const storage = createMemoryStorage();
    const store = createSaveStore({storage, now: () => PINNED_NOW});
    storage.setItem(store.keyFor('slot-1'), JSON.stringify({
      schemaVersion: 99,
      kind: 'match',
      match: sandboxMatch(),
    }));
    const result = store.load('slot-1');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('unsupported-schema');
  });

  it('rejects a missing or null payload', () => {
    expect(() => deserializeSaveEnvelope(null)).toThrow();
    expect(() => deserializeSaveEnvelope('')).toThrow();
    expect(() => deserializeSaveEnvelope({schemaVersion: SAVE_SCHEMA_VERSION, kind: 'match'})).toThrow();
  });
});

describe('local save slots', () => {
  it('saves, lists, loads, and deletes named slots plus autosave', () => {
    const store = createSaveStore({storage: createMemoryStorage(), now: () => PINNED_NOW});
    const match = sandboxMatch();

    const saved = store.save('slot-1', {
      kind: 'match',
      match,
      view: 'match',
      label: 'Spartacus vs Crixus',
    });
    expect(saved.ok).toBe(true);

    const listed = store.list();
    expect(listed.map((slot) => slot.id)).toEqual(SAVE_SLOT_IDS);
    expect(listed.find((slot) => slot.id === 'slot-1')).toMatchObject({
      occupied: true,
      kind: 'match',
      label: 'Spartacus vs Crixus',
      savedAt: PINNED_NOW,
    });
    expect(listed.find((slot) => slot.id === 'slot-2').occupied).toBe(false);

    const loaded = store.load('slot-1');
    expect(loaded.ok).toBe(true);
    expect(loaded.envelope.match.seed).toBe(1981);
    expect(loaded.envelope.match.rngState).toBe(match.rngState);

    const deleted = store.remove('slot-1');
    expect(deleted.ok).toBe(true);
    expect(store.load('slot-1').ok).toBe(false);
    expect(store.load('slot-1').code).toBe('empty');
  });

  it('autosaves a session and resumes the same next dice after reload', () => {
    const storage = createMemoryStorage();
    const store = createSaveStore({storage, now: () => PINNED_NOW});

    let live = sandboxMatch();
    live = plotPhaseOrder(live, 'g1', {notation: 'F'});
    live = plotPhaseOrder(live, 'g2', {notation: 'F'});
    store.autosave({kind: 'match', match: live, view: 'match'});

    const resumed = store.load('autosave');
    expect(resumed.ok).toBe(true);

    const continuedLive = reduce(live, {type: 'ADVANCE_PHASE'});
    const continuedResume = reduce(resumed.envelope.match, {type: 'ADVANCE_PHASE'});
    expect(continuedResume.rngState).toBe(continuedLive.rngState);
    expect(continuedResume.log).toEqual(continuedLive.log);
    expect(continuedResume.gladiators).toEqual(continuedLive.gladiators);
  });

  it('resumes a hotseat turn identically after both plots lock', () => {
    const store = createSaveStore({storage: createMemoryStorage(), now: () => PINNED_NOW});
    let state = hotseatMatch();
    state = plotAndLock(state, {1: 'F', 2: 'X'});
    state = plotAndLock(state, {1: 'B', 2: 'F'});
    store.save('slot-2', {kind: 'match', match: state, view: 'match'});

    const loaded = store.load('slot-2').envelope.match;
    const liveNext = resolveNextPhase(state);
    const loadedNext = resolveNextPhase(loaded);
    expect(loadedNext.rngState).toBe(liveNext.rngState);
    expect(loadedNext.phase).toBe(liveNext.phase);
    expect(loadedNext.log).toEqual(liveNext.log);
  });

  it('returns a quota error instead of throwing', () => {
    const store = createSaveStore({storage: quotaStorage(), now: () => PINNED_NOW});
    const result = store.save('autosave', {kind: 'match', match: sandboxMatch(), view: 'match'});
    expect(result.ok).toBe(false);
    expect(result.code).toBe('quota');
  });

  it('does not persist an online match as a local resume slot', () => {
    const store = createSaveStore({storage: createMemoryStorage(), now: () => PINNED_NOW});
    const online = createMatch({
      seed: 11,
      playMode: 'online',
      gladiators: fighters(['medium', 'medium']),
    });
    const result = store.autosave({kind: 'match', match: online, view: 'match'});
    expect(result.ok).toBe(false);
    expect(result.code).toBe('skipped');
    expect(store.load('autosave').code).toBe('empty');
  });
});

describe('campaign persistence after spending', () => {
  it('round-trips a campaign after an experience purchase when points allow', () => {
    let campaign = createCampaign({seed: 3, mode: 'experience', playerCount: 2});
    const gladiator = campaign.gladiators[0];
    gladiator.experience = 25;
    campaign = spendExperience(campaign, gladiator.id, 'training');

    const store = createSaveStore({storage: createMemoryStorage(), now: () => PINNED_NOW});
    store.save('slot-3', {kind: 'campaign', campaign, view: 'campaign'});
    const loaded = store.load('slot-3');
    expect(loaded.ok).toBe(true);
    expect(loaded.envelope.campaign.gladiators[0].characteristics.tr)
      .toBe(campaign.gladiators[0].characteristics.tr);
    expect(loaded.envelope.campaign.gladiators[0].experience).toBe(0);
  });

  it('falls back to memory storage when reading localStorage throws', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        const error = new Error('blocked');
        error.name = 'SecurityError';
        throw error;
      },
    });
    try {
      const storage = createBrowserSaveStorage();
      storage.setItem('gladiator.save.v1.autosave', '{"ok":true}');
      expect(storage.getItem('gladiator.save.v1.autosave')).toBe('{"ok":true}');
      expect(storage.durable).toBe(false);
      const store = createSaveStore({storage, now: () => PINNED_NOW});
      const saved = store.save('slot-1', {kind: 'match', match: sandboxMatch(), view: 'match'});
      expect(saved.ok).toBe(false);
      expect(saved.code).toBe('unavailable');
      const reloaded = createSaveStore({storage: createBrowserSaveStorage(), now: () => PINNED_NOW});
      expect(reloaded.load('slot-1').code).toBe('empty');
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        delete globalThis.localStorage;
      }
    }
  });

  it('ignores an online response that arrives after a local save is restored', () => {
    expect(onlineResponseIsCurrent(3, 3)).toBe(true);
    expect(onlineResponseIsCurrent(3, 4)).toBe(false);
  });

  it('checks onlineEpoch before applying room creation, join lobby, and join-online responses', () => {
    const source = readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
    const createBlock = source.slice(
      source.indexOf('createOnlineRoomRequest(options)'),
      source.indexOf('createOnlineRoomRequest(options)') + 700,
    );
    const joinLobby = source.slice(
      source.indexOf('const openJoinLobby'),
      source.indexOf('setupRoot.addEventListener(\'submit\''),
    );
    const joinOnline = source.slice(
      source.indexOf("button.dataset.action === 'join-online'"),
      source.indexOf("button.dataset.action === 'join-online'") + 700,
    );
    [createBlock, joinLobby, joinOnline].forEach((block) => {
      expect(block).toContain('startedEpoch');
      expect(block).toContain('onlineResponseIsCurrent(startedEpoch, onlineEpoch)');
    });
  });

  it('reports a failed save deletion when storage removeItem throws', () => {
    const inner = createMemoryStorage();
    const errors = [];
    const original = console.error;
    console.error = (entry) => errors.push(entry);
    try {
      const storage = createBrowserSaveStorage({
        getItem: (key) => inner.getItem(key),
        setItem: (key, value) => inner.setItem(key, value),
        removeItem: () => {
          const error = new Error('blocked');
          error.name = 'QuotaExceededError';
          throw error;
        },
      });
      const store = createSaveStore({storage, now: () => PINNED_NOW});
      expect(store.save('slot-1', {kind: 'match', match: sandboxMatch(), view: 'match'}).ok).toBe(true);
      const removed = store.remove('slot-1');
      expect(removed.ok).toBe(false);
      expect(store.load('slot-1').ok).toBe(true);
      expect(errors.some((entry) => entry?.code === 'SAVE_STORAGE_DELETE_FAILED')).toBe(true);
    } finally {
      console.error = original;
    }
  });
});
