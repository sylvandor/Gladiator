import {createSeededRng, rollDice} from './rng.js';
import {
  COUNTER_IDS,
  combatFactor,
  lookupArmor,
  lookupCharacteristics,
  moveAllowance,
  netFactor,
} from './tables.js';

export const DEFAULT_SEED = 1981;
export const DEFAULT_PLAYER_COUNT = 2;
export const DEFAULT_GLADIATOR_NAMES = ['Spartacus', 'Crixus', 'Flamma', 'Commodus'];
export const DEFAULT_GLADIATOR_TYPES = ['medium', 'medium', 'light', 'heavy'];
export const BASIC_GAME_TYPES = ['light', 'medium', 'heavy'];
export const ADVANCED_GAME_TYPES = ['light', 'medium', 'heavy', 'retiarius'];
export const SETUP_PLAY_MODES = ['hotseat', 'solo', 'online'];
export const AI_STYLES = ['cautious', 'balanced', 'aggressive'];
export const CONTROLLERS = ['human', 'ai'];
export const BODY_AREAS = [
  {id: 1, name: 'Head'},
  {id: 2, name: 'Chest'},
  {id: 3, name: 'Groin'},
  {id: 4, name: 'Arms'},
  {id: 5, name: 'Legs'},
];

const clone = (value) => JSON.parse(JSON.stringify(value));

const assertPlayerCount = (count) => {
  if (count < 2 || count > 4) {
    throw new Error(`A match requires 2-4 players, got ${count}`);
  }
};

const allowedTypes = (draft) =>
  (draft?.advancedGame ? ADVANCED_GAME_TYPES : BASIC_GAME_TYPES);

const assertSetupType = (draft, type) => {
  if (!allowedTypes(draft).includes(type)) {
    throw new Error(
      draft?.advancedGame
        ? `Advanced Game setup supports light, medium, heavy, or retiarius, got ${type}`
        : `Basic Game setup supports light, medium, or heavy, got ${type}`,
    );
  }
};

const draftTeamId = (draft, index) =>
  draft.combatMode === 'team' && draft.playerCount === 4
    ? (index < 2 ? 'A' : 'B')
    : null;

const opponentIsRetiariusInDraft = (draft, index) =>
  (draft.gladiators ?? []).some((entry, otherIndex) => {
    if (otherIndex === index || entry.type !== 'retiarius') {
      return false;
    }
    const selfTeam = draftTeamId(draft, index);
    const otherTeam = draftTeamId(draft, otherIndex);
    return !(selfTeam && otherTeam && selfTeam === otherTeam);
  });

const reassignDraftShields = (draft) => {
  draft.gladiators = draft.gladiators.map((entry, index) =>
    applyAssignedShield(entry, opponentIsRetiariusInDraft(draft, index)),
  );
  return draft;
};

const emptyGladiatorDraft = (index, playMode = 'hotseat') => ({
  name: DEFAULT_GLADIATOR_NAMES[index] ?? `Gladiator ${index + 1}`,
  type: DEFAULT_GLADIATOR_TYPES[index] ?? 'medium',
  armorRoll: null,
  characteristicRolls: null,
  shieldSize: null,
  shieldVerified: false,
  controller: playMode === 'solo' && index > 0 ? 'ai' : 'human',
  aiStyle: 'balanced',
});

const assertPlayMode = (playMode) => {
  if (!SETUP_PLAY_MODES.includes(playMode)) {
    throw new Error(`Setup play mode must be hotseat, solo, or online, got ${playMode}`);
  }
};

const assertController = (controller) => {
  if (!CONTROLLERS.includes(controller)) {
    throw new Error(`Controller must be human or ai, got ${controller}`);
  }
};

const assertAiStyle = (aiStyle) => {
  if (!AI_STYLES.includes(aiStyle)) {
    throw new Error(`AI style must be cautious, balanced, or aggressive, got ${aiStyle}`);
  }
};

const rngFromDraft = (draft) => {
  const rng = createSeededRng(draft.seed);
  rng.setState(draft.rngState);
  return rng;
};

export const parseSeed = (value, fallback = DEFAULT_SEED) => {
  if (value === null || value === undefined || value === '') {
    return fallback >>> 0;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Seed must be a number, got ${value}`);
  }

  return parsed >>> 0;
};

export const assignedShieldSize = (type, armorRoll, opponentIsRetiarius = false) => {
  if (type === 'retiarius') {
    return null;
  }
  if (armorRoll == null) {
    return null;
  }
  if (opponentIsRetiarius) {
    return 'small';
  }
  return lookupArmor(type, armorRoll).shield;
};

export const verifyShieldSelection = (type, armorRoll, shieldSize, opponentIsRetiarius = false) => {
  const assigned = assignedShieldSize(type, armorRoll, opponentIsRetiarius);
  if (assigned == null) {
    return shieldSize == null;
  }
  return shieldSize === assigned;
};

const applyAssignedShield = (entry, opponentIsRetiarius) => {
  const assigned = assignedShieldSize(entry.type, entry.armorRoll, opponentIsRetiarius);
  return {
    ...entry,
    shieldSize: assigned,
    shieldVerified: entry.armorRoll != null && verifyShieldSelection(
      entry.type,
      entry.armorRoll,
      assigned,
      opponentIsRetiarius,
    ),
  };
};

export const createSetupDraft = ({
  playerCount = DEFAULT_PLAYER_COUNT,
  seed = DEFAULT_SEED,
  autoRoll = true,
  playMode = 'hotseat',
} = {}) => {
  assertPlayerCount(playerCount);
  assertPlayMode(playMode);
  const normalizedSeed = parseSeed(seed);

  const draft = {
    seed: normalizedSeed,
    rngState: normalizedSeed,
    playerCount,
    playMode,
    advancedGame: false,
    combatMode: 'ffa',
    gladiators: Array.from({length: playerCount}, (_, index) => emptyGladiatorDraft(index, playMode)),
  };

  return autoRoll ? rollAllSetup(draft) : draft;
};

export const setSetupAdvancedGame = (draft, advancedGame) => {
  const next = clone(draft);
  next.advancedGame = Boolean(advancedGame);
  if (!next.advancedGame) {
    next.gladiators = next.gladiators.map((entry) => (
      entry.type === 'retiarius' ? {...entry, type: 'medium'} : entry
    ));
  }
  return reassignDraftShields(next);
};

export const setSetupPlayMode = (draft, playMode) => {
  assertPlayMode(playMode);
  let next = clone(draft);
  next.playMode = playMode;
  if (playMode === 'online' && (next.playerCount < 2 || next.playerCount > 4)) {
    next = setSetupPlayerCount(next, 2);
    next.playMode = playMode;
  }
  next.gladiators = next.gladiators.map((entry, index) => ({
    ...entry,
    controller: playMode === 'solo' && index > 0 ? 'ai' : 'human',
    aiStyle: entry.aiStyle ?? 'balanced',
  }));
  return next;
};

export const setSetupSeed = (draft, seed, {reroll = true} = {}) => {
  const next = clone(draft);
  next.seed = parseSeed(seed, next.seed);
  next.rngState = next.seed;
  if (!reroll) {
    return next;
  }

  next.gladiators = next.gladiators.map((entry) => ({
    ...entry,
    armorRoll: null,
    characteristicRolls: null,
    shieldSize: null,
    shieldVerified: false,
  }));
  return rollAllSetup(next);
};

export const setSetupCombatMode = (draft, combatMode) => {
  const next = clone(draft);
  next.combatMode = combatMode === 'team' && next.playerCount === 4 ? 'team' : 'ffa';
  return reassignDraftShields(next);
};

export const setSetupPlayerCount = (draft, playerCount) => {
  assertPlayerCount(playerCount);
  const next = clone(draft);
  next.playerCount = playerCount;
  if (playerCount !== 4) {
    next.combatMode = 'ffa';
  }

  if (playerCount < next.gladiators.length) {
    next.gladiators = next.gladiators.slice(0, playerCount);
    return reassignDraftShields(next);
  }

  while (next.gladiators.length < playerCount) {
    const index = next.gladiators.length;
    next.gladiators.push(emptyGladiatorDraft(index, next.playMode ?? 'hotseat'));
  }

  let rolled = next;
  for (let index = draft.gladiators.length; index < playerCount; index += 1) {
    rolled = rollSetupGladiator(rolled, index, {armor: true, characteristics: true});
  }
  return rolled;
};

export const updateSetupGladiator = (draft, index, patch) => {
  const next = clone(draft);
  const current = next.gladiators[index];
  if (!current) {
    throw new Error(`No setup gladiator at index ${index}`);
  }

  if (patch.type !== undefined) {
    assertSetupType(next, patch.type);
  }
  if (patch.controller !== undefined) {
    assertController(patch.controller);
  }
  if (patch.aiStyle !== undefined) {
    assertAiStyle(patch.aiStyle);
  }

  const updated = {
    ...current,
    ...patch,
  };

  next.gladiators[index] = updated;
  if (patch.type !== undefined) {
    return reassignDraftShields(next);
  }

  if (patch.shieldSize !== undefined) {
    updated.shieldVerified = verifyShieldSelection(
      updated.type,
      updated.armorRoll,
      updated.shieldSize,
      opponentIsRetiariusInDraft(next, index),
    );
  }

  next.gladiators[index] = updated;
  return next;
};

export const rollSetupGladiator = (
  draft,
  index,
  {armor = true, characteristics = true} = {},
) => {
  const next = clone(draft);
  const current = next.gladiators[index];
  if (!current) {
    throw new Error(`No setup gladiator at index ${index}`);
  }
  assertSetupType(next, current.type);

  const rng = rngFromDraft(next);

  if (armor) {
    current.armorRoll = rollDice(1, rng)[0];
  }
  if (characteristics) {
    current.characteristicRolls = rollDice(2, rng);
  }

  next.rngState = rng.getState();
  next.gladiators[index] = current;
  return reassignDraftShields(next);
};

export const rollAllSetup = (draft, options = {armor: true, characteristics: true}) => {
  let next = clone(draft);
  next.gladiators.forEach((_, index) => {
    next = rollSetupGladiator(next, index, options);
  });
  return next;
};

export const verifySetupShield = (draft, index) => {
  const next = clone(draft);
  const current = next.gladiators[index];
  if (!current) {
    throw new Error(`No setup gladiator at index ${index}`);
  }

  if (!verifyShieldSelection(
    current.type,
    current.armorRoll,
    current.shieldSize,
    opponentIsRetiariusInDraft(next, index),
  )) {
    next.gladiators[index] = applyAssignedShield(current, opponentIsRetiariusInDraft(next, index));
    return next;
  }

  current.shieldVerified = true;
  return next;
};

export const applyAssignedSetupShield = (draft, index) => {
  const next = clone(draft);
  const current = next.gladiators[index];
  if (!current) {
    throw new Error(`No setup gladiator at index ${index}`);
  }
  next.gladiators[index] = applyAssignedShield(current, opponentIsRetiariusInDraft(next, index));
  return next;
};

export const previewSetupGladiator = (draft, index) => {
  const entry = draft.gladiators[index];
  if (!entry) {
    throw new Error(`No setup gladiator at index ${index}`);
  }

  const armor = entry.armorRoll == null ? null : lookupArmor(entry.type, entry.armorRoll);
  const characteristics = entry.characteristicRolls
    ? lookupCharacteristics(entry.characteristicRolls[0], entry.characteristicRolls[1])
    : null;
  const assignedShield = assignedShieldSize(
    entry.type,
    entry.armorRoll,
    opponentIsRetiariusInDraft(draft, index),
  );

  return {
    name: entry.name,
    type: entry.type,
    moveAllowance: moveAllowance(entry.type),
    armorRoll: entry.armorRoll,
    characteristicRolls: entry.characteristicRolls,
    armor,
    characteristics,
    cf: characteristics ? combatFactor(characteristics) : null,
    nf: characteristics ? netFactor(characteristics) : null,
    assignedShield,
    shieldSize: entry.shieldSize,
    shieldVerified: Boolean(entry.shieldVerified)
      && verifyShieldSelection(
        entry.type,
        entry.armorRoll,
        entry.shieldSize,
        opponentIsRetiariusInDraft(draft, index),
      ),
  };
};

export const classCountExceedsCounters = (draft) => {
  const counts = {};
  for (const entry of draft.gladiators ?? []) {
    counts[entry.type] = (counts[entry.type] ?? 0) + 1;
    const available = COUNTER_IDS[entry.type]?.length ?? 0;
    if (counts[entry.type] > available) {
      return entry.type;
    }
  }
  return null;
};

export const canStartMatch = (draft) =>
  draft.gladiators.length === draft.playerCount
  && classCountExceedsCounters(draft) == null
  && draft.gladiators.every((entry, index) =>
    allowedTypes(draft).includes(entry.type)
    && entry.armorRoll != null
    && Array.isArray(entry.characteristicRolls)
    && entry.characteristicRolls.length === 2
    && verifyShieldSelection(
      entry.type,
      entry.armorRoll,
      entry.shieldSize,
      opponentIsRetiariusInDraft(draft, index),
    )
    && entry.shieldVerified,
  );

export const matchOptionsFromDraft = (draft) => {
  if (!canStartMatch(draft)) {
    throw new Error('Match setup is incomplete');
  }

  return {
    seed: draft.seed,
    playMode: draft.playMode ?? 'hotseat',
    advancedGame: Boolean(draft.advancedGame),
    combatMode: draft.combatMode === 'team' && draft.playerCount === 4 ? 'team' : 'ffa',
    gladiators: draft.gladiators.map((entry, index) => ({
      id: `g${index + 1}`,
      playerId: `p${index + 1}`,
      name: entry.name?.trim() || DEFAULT_GLADIATOR_NAMES[index],
      type: entry.type,
      teamId: draft.combatMode === 'team' && draft.playerCount === 4 ? (index < 2 ? 'A' : 'B') : null,
      controller: draft.playMode === 'online' ? 'human' : (entry.controller === 'ai' ? 'ai' : 'human'),
      aiStyle: AI_STYLES.includes(entry.aiStyle) ? entry.aiStyle : 'balanced',
      overrides: {
        armorRoll: entry.armorRoll,
        characteristicRolls: entry.characteristicRolls,
      },
    })),
  };
};
