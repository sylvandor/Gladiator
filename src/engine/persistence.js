import {deserializeCampaign} from './campaign.js';
import {deserializeGameState} from './serialize.js';

export const SAVE_SCHEMA_VERSION = 1;
export const SAVE_SLOT_IDS = ['autosave', 'slot-1', 'slot-2', 'slot-3'];
export const SAVE_KEY_PREFIX = 'gladiator.save.v1.';

const clone = (value) => (value == null ? null : JSON.parse(JSON.stringify(value)));

const isQuotaError = (error) =>
  error?.name === 'QuotaExceededError'
  || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  || error?.code === 22
  || error?.code === 1014;

const fail = (code, message) => ({
  ok: false,
  code,
  message,
  envelope: null,
});

const ok = (envelope = null, extra = {}) => ({
  ok: true,
  code: 'ok',
  message: '',
  envelope,
  ...extra,
});

export const createMemoryStorage = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(String(key), String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
};

const parsePayload = (payload) => {
  if (payload == null || payload === '') {
    throw new Error('Save payload is missing');
  }
  if (typeof payload === 'string') {
    try {
      return JSON.parse(payload);
    } catch (error) {
      console.error({
        code: 'SAVE_PAYLOAD_CORRUPT_JSON',
        errorClass: error?.name ?? 'Error',
      });
      throw new Error('Save payload is corrupt JSON');
    }
  }
  if (typeof payload !== 'object') {
    throw new Error('Save payload must be an object');
  }
  return payload;
};

const classifyDeserializeError = (error) => {
  const message = String(error?.message ?? error ?? '');
  if (/schema version/i.test(message) || /unsupported .*version/i.test(message)) {
    return 'unsupported-schema';
  }
  if (/corrupt JSON/i.test(message)) {
    return 'corrupt';
  }
  return 'corrupt';
};

export const serializeSaveEnvelope = ({
  kind = 'session',
  match = null,
  campaign = null,
  view = 'setup',
  selectedIndex = 0,
  campaignSetup = null,
  label = '',
  slotId = null,
  now = Date.now(),
} = {}) => {
  if (!match && !campaign) {
    throw new Error('A save needs a match or a campaign');
  }
  const resolvedKind = kind
    ?? (match && campaign ? 'session' : match ? 'match' : 'campaign');
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    kind: resolvedKind,
    savedAt: now,
    slotId,
    label: label || defaultLabel({match, campaign, view}),
    view,
    selectedIndex,
    campaignSetup: clone(campaignSetup),
    match: match ? clone(match) : null,
    campaign: campaign ? clone(campaign) : null,
  };
};

const defaultLabel = ({match, campaign, view}) => {
  if (campaign && (view === 'campaign' || !match || match.status === 'empty')) {
    const mode = campaign.mode === 'owning' ? 'Owning' : 'Experience';
    return `${mode} campaign · match ${campaign.matchCount ?? 0}`;
  }
  if (match?.gladiators?.length) {
    const names = match.gladiators.map((gladiator) => gladiator.name).filter(Boolean);
    return `${names.join(' vs ')} · turn ${match.turn ?? 1}`;
  }
  return 'Saved game';
};

export const deserializeSaveEnvelope = (payload) => {
  const raw = parsePayload(payload);
  if (raw.schemaVersion !== SAVE_SCHEMA_VERSION) {
    throw new Error(`Unsupported save schema version: ${raw.schemaVersion}`);
  }
  if (!raw.match && !raw.campaign) {
    throw new Error('Save is missing match and campaign state');
  }

  const envelope = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    kind: raw.kind ?? (raw.match && raw.campaign ? 'session' : raw.match ? 'match' : 'campaign'),
    savedAt: raw.savedAt ?? null,
    slotId: raw.slotId ?? null,
    label: raw.label ?? '',
    view: raw.view ?? (raw.match && raw.match.status !== 'empty' ? 'match' : raw.campaign ? 'campaign' : 'setup'),
    selectedIndex: Number.isInteger(raw.selectedIndex) ? raw.selectedIndex : 0,
    campaignSetup: raw.campaignSetup ?? null,
    match: null,
    campaign: null,
  };

  if (raw.match) {
    envelope.match = deserializeGameState(raw.match);
    if (raw.match.campaignMatch) {
      envelope.match.campaignMatch = true;
    }
  }
  if (raw.campaign) {
    envelope.campaign = deserializeCampaign(raw.campaign);
  }
  return envelope;
};

export const createSaveStore = ({
  storage,
  now = () => Date.now(),
  prefix = SAVE_KEY_PREFIX,
} = {}) => {
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    throw new Error('Save store requires a storage adapter');
  }

  const keyFor = (slotId) => `${prefix}${slotId}`;

  const readRaw = (slotId) => {
    try {
      return storage.getItem(keyFor(slotId));
    } catch (error) {
      console.error({
        code: 'SAVE_READ_FAILED',
        errorClass: error?.name ?? 'Error',
      });
      return {error};
    }
  };

  const list = () => SAVE_SLOT_IDS.map((id) => {
    const raw = readRaw(id);
    if (raw && typeof raw === 'object' && raw.error) {
      return {id, occupied: false, error: 'unreadable'};
    }
    if (!raw) {
      return {id, occupied: false};
    }
    try {
      const envelope = deserializeSaveEnvelope(raw);
      return {
        id,
        occupied: true,
        kind: envelope.kind,
        label: envelope.label,
        savedAt: envelope.savedAt,
        view: envelope.view,
      };
    } catch (error) {
      return {
        id,
        occupied: true,
        corrupt: true,
        code: classifyDeserializeError(error),
        label: 'Unreadable save',
      };
    }
  });

  const load = (slotId) => {
    if (!SAVE_SLOT_IDS.includes(slotId)) {
      return fail('unknown-slot', `Unknown save slot: ${slotId}`);
    }
    const raw = readRaw(slotId);
    if (raw && typeof raw === 'object' && raw.error) {
      return fail('corrupt', 'Saved data could not be read');
    }
    if (raw == null || raw === '') {
      return fail('empty', 'That save slot is empty');
    }
    try {
      return ok(deserializeSaveEnvelope(raw));
    } catch (error) {
      return fail(classifyDeserializeError(error), error.message);
    }
  };

  const save = (slotId, session) => {
    if (!SAVE_SLOT_IDS.includes(slotId)) {
      return fail('unknown-slot', `Unknown save slot: ${slotId}`);
    }
    if (session?.match?.playMode === 'online') {
      return fail('skipped', 'Online matches stay on the room server');
    }
    try {
      const envelope = serializeSaveEnvelope({
        ...session,
        slotId,
        now: now(),
      });
      storage.setItem(keyFor(slotId), JSON.stringify(envelope));
      if (storage.durable === false) {
        return fail('unavailable', 'Browser storage is unavailable. This save will not survive a reload.');
      }
      return ok(envelope);
    } catch (error) {
      console.error({
        code: isQuotaError(error) ? 'SAVE_QUOTA_EXCEEDED' : 'SAVE_WRITE_FAILED',
        errorClass: error?.name ?? 'Error',
      });
      if (isQuotaError(error)) {
        return fail('quota', 'Browser storage is full. Delete a save and try again.');
      }
      return fail('corrupt', error.message ?? 'Could not write the save');
    }
  };

  const autosave = (session) => save('autosave', session);

  const remove = (slotId) => {
    if (!SAVE_SLOT_IDS.includes(slotId)) {
      return fail('unknown-slot', `Unknown save slot: ${slotId}`);
    }
    try {
      storage.removeItem(keyFor(slotId));
      return ok(null);
    } catch (error) {
      console.error({
        code: 'SAVE_DELETE_FAILED',
        errorClass: error?.name ?? 'Error',
      });
      return fail('corrupt', error.message ?? 'Could not delete the save');
    }
  };

  return {
    keyFor,
    list,
    load,
    save,
    autosave,
    remove,
  };
};
