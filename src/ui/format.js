import {
  BODY_AREAS,
  classCountExceedsCounters,
  formatArmorPiece,
  previewSetupGladiator,
  typeLabel,
} from '../engine/index.js';

export const PLAYER_COUNT_OPTIONS = [
  {value: 2, label: '2 Gladiators · Basic 1v1'},
  {value: 3, label: '3 Gladiators'},
  {value: 4, label: '4 Gladiators'},
];

export const CLASS_OPTIONS = [
  {value: 'light', label: 'Light · Move 6'},
  {value: 'medium', label: 'Medium · Move 5'},
  {value: 'heavy', label: 'Heavy · Move 4'},
  {value: 'retiarius', label: 'Retiarius · Advanced — M8', disabled: true},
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
  const exhaustedType = classCountExceedsCounters(draft);
  if (exhaustedType) {
    return `The 1981 counters include only three ${exhaustedType} gladiators. Change a class before starting.`;
  }
  if (!draft.gladiators.every((entry) => entry.armorRoll != null && entry.characteristicRolls)) {
    return 'Roll armor and characteristics for every gladiator before starting.';
  }
  if (!draft.gladiators.every((entry) => entry.shieldVerified)) {
    return 'Verify each shield against the 1981 armor table (L or S) before starting.';
  }
  return 'Ready to enter the arena.';
};

export const gladiatorSelectOptions = (gladiators) =>
  gladiators.map((gladiator, index) => ({
    value: String(index),
    label: `${index + 1} · ${gladiator.name}`,
  }));

export const setupChangeRequiresRender = (action) => action !== 'name';

export const reactionTimerAction = ({
  timerActive,
  plotterId,
  currentGladiatorId,
  stage,
  playMode,
  seconds,
}) => {
  if (!seconds || playMode !== 'hotseat' || stage !== 'plotting') {
    return 'stop';
  }
  if (timerActive && plotterId === currentGladiatorId) {
    return 'keep';
  }
  return 'start';
};
