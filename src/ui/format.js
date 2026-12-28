import {
  BODY_AREAS,
  classCountExceedsCounters,
  formatArmorPiece,
  parseOrder,
  previewSetupGladiator,
  typeLabel,
} from '../engine/index.js';

export const recoverImpliedByNotation = (notation) => {
  if (!notation) {
    return false;
  }
  try {
    return parseOrder(notation).family === 'R';
  } catch {
    return false;
  }
};

export const restoredPlotAssignment = (plot) => ({
  notation: typeof plot === 'string' ? plot : (plot?.notation ?? ''),
  recover: Boolean(typeof plot === 'object' && plot?.recover),
  recoverItemId: typeof plot === 'object' ? (plot?.recoverItemId ?? null) : null,
  targetId: typeof plot === 'object' ? (plot?.targetId ?? null) : null,
});

export const AI_PROGRESS_FAILED = 'AI_PROGRESS_FAILED';

export const logAiProgressFailure = (error, log = console.error) => {
  const errorClass = error?.name || error?.constructor?.name || 'Error';
  log(AI_PROGRESS_FAILED, errorClass);
};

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

export const gladiatorSelectOptions = (gladiators) =>
  gladiators.map((gladiator, index) => ({
    value: String(index),
    label: `${index + 1} · ${gladiator.name}`,
  }));

export const setupChangeRequiresRender = (action) => action !== 'name';

export const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export const victoryBannerHtml = (state) => {
  const winner = escapeHtml(state.victory?.winnerName ?? 'No winner');
  const rows = (state.victory?.summary ?? []).map((entry) =>
    `<li>${escapeHtml(entry.name)}: ${entry.alive ? (entry.conscious ? 'standing' : 'unconscious') : 'dead'} · CF ${entry.cf} · stun ${entry.stun}</li>`,
  ).join('');
  return `
    <section class="victory-banner" data-testid="victory-banner" role="dialog" aria-label="Match over">
      <h2>Match Over</h2>
      <p>${state.victory?.draw ? 'No living gladiator remains.' : `${winner} wins the match.`}</p>
      <ul>${rows}</ul>
      <button type="button" class="primary-btn" data-action="play-again">Play Again / New Match</button>
    </section>
  `;
};

export const logSheetsForDisplay = (sheets, selectedIndex, {pinSelected = false} = {}) => {
  const list = sheets ?? [];
  if (!pinSelected) {
    return list;
  }
  const selected = list.find((sheet) => sheet.index === selectedIndex);
  if (!selected) {
    return list;
  }
  return [selected, ...list.filter((sheet) => sheet.index !== selectedIndex)];
};

export const onlineSelectedIndexAfterRender = ({
  selectedIndex,
  onlineIndex,
  inspectingOtherSheet = false,
} = {}) => {
  if (inspectingOtherSheet && Number.isInteger(selectedIndex) && selectedIndex >= 0) {
    return selectedIndex;
  }
  return onlineIndex >= 0 ? onlineIndex : (selectedIndex ?? 0);
};

export const selectionAfterBodyAreaFocus = (selectedIndex, nextIndex, {canSwitchFighter = true} = {}) => {
  if (!canSwitchFighter) {
    return {selectedIndex, switched: false};
  }
  const switched = Number(nextIndex) !== Number(selectedIndex);
  return {
    selectedIndex: Number(nextIndex),
    switched,
  };
};

export const combatResolutionActorId = (state, selectedId) => {
  if (state?.combat?.revealed && state.combat.stage !== 'resolved') {
    return selectedId ?? state.gladiators?.[0]?.id ?? null;
  }
  if (state?.playMode === 'hotseat') {
    return state.combat?.currentGladiatorId ?? state.plotting?.currentGladiatorId ?? selectedId ?? null;
  }
  return selectedId ?? null;
};

export const reactionTimerAction = ({
  timerActive,
  plotterId,
  currentGladiatorId,
  stage,
  playMode,
  seconds,
}) => {
  if (!seconds || (playMode !== 'hotseat' && playMode !== 'solo') || stage !== 'plotting') {
    return 'stop';
  }
  if (timerActive && plotterId === currentGladiatorId) {
    return 'keep';
  }
  return 'start';
};
