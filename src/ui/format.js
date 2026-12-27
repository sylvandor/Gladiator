import {
  BODY_AREAS,
  formatArmorPiece,
  previewSetupGladiator,
  typeLabel,
} from '../engine/index.js';

export const PLAYER_COUNT_OPTIONS = [
  {value: 2, label: '2 Gladiators · Basic 1v1'},
  {value: 3, label: '3 Gladiators'},
  {value: 4, label: '4 Gladiators'},
];

export const AI_STYLE_OPTIONS = [
  {value: 'cautious', label: 'Cautious'},
  {value: 'balanced', label: 'Balanced'},
  {value: 'aggressive', label: 'Aggressive'},
];

export const CLASS_OPTIONS = [
  {value: 'light', label: 'Light · Move 6'},
  {value: 'medium', label: 'Medium · Move 5'},
  {value: 'heavy', label: 'Heavy · Move 4'},
  {value: 'retiarius', label: 'Retiarius · Net & Trident · Move 5'},
];

export const shieldChoiceLabel = (size) => {
  if (size === 'large') {
    return 'Large (L)';
  }
  if (size === 'small') {
    return 'Small (S)';
  }
  return 'None';
};

export const setupPreviewModel = (draft, index) => {
  const preview = previewSetupGladiator(draft, index);
  const characteristics = preview.characteristics;

  return {
    ...preview,
    typeLabel: typeLabel(preview.type),
    shieldLabel: shieldChoiceLabel(preview.shieldSize),
    assignedShieldLabel: shieldChoiceLabel(preview.assignedShield),
    characteristicLine: characteristics
      ? `TR ${characteristics.tr} · ST ${characteristics.st} · AG ${characteristics.ag} · CON ${characteristics.con} · W ${characteristics.w}`
      : 'Roll characteristics to fill the log sheet.',
    derivedLine: characteristics
      ? `CF ${preview.cf} · NF ${preview.nf} · Move ${preview.moveAllowance}`
      : `Move ${preview.moveAllowance}`,
    areas: BODY_AREAS.map((area) => {
      const piece = preview.armor?.areas?.[area.id] ?? null;
      return {
        id: area.id,
        name: area.name,
        armor: formatArmorPiece(piece),
      };
    }),
    rollsLine: preview.armorRoll == null
      ? 'Armor and characteristics have not been rolled.'
      : `Armor d6 ${preview.armorRoll} · Characteristics ${preview.characteristicRolls?.[0]}, ${preview.characteristicRolls?.[1]}`,
  };
};

export const startMatchHint = (draft) => {
  if (!draft.gladiators.every((entry) => entry.armorRoll != null && entry.characteristicRolls)) {
    return 'Roll armor and characteristics for every gladiator before starting.';
  }
  if (!draft.gladiators.every((entry) => entry.shieldVerified)) {
    return 'Verify each shield against the 1981 armor table (L or S) before starting.';
  }
  const typeCounts = {};
  draft.gladiators.forEach((entry) => {
    typeCounts[entry.type] = (typeCounts[entry.type] ?? 0) + 1;
  });
  if (Object.entries(typeCounts).some(([type, count]) => count > 3)) {
    return 'Each gladiator type has only three counters (2.2). Mix types before starting a 4-player match.';
  }
  if (draft.playMode === 'solo' && !draft.gladiators.some((entry) => entry.controller === 'ai')) {
    return 'Solo vs. AI needs at least one AI-controlled gladiator.';
  }
  if (draft.playMode === 'online') {
    return 'Ready to create a private invite room for a friend on another device.';
  }
  return draft.playMode === 'solo'
    ? 'Ready for solo play against the local AI opponent.'
    : 'Ready to enter the arena.';
};
