import {
  cubeEquals,
  itemsRecoverableBy,
  layNetHex,
  neighborInDirection,
  parseOrder,
} from '../engine/index.js';

const RELATIVE_DIRECTION_NAMES = [
  'front',
  'front-right',
  'back-right',
  'back',
  'back-left',
  'front-left',
];

const STANDARD_LABELS = {
  F: 'Forward',
  B: 'Backward',
  SFL: 'Sidestep forward left',
  SFR: 'Sidestep forward right',
  SBL: 'Sidestep backward left',
  SBR: 'Sidestep backward right',
  C: 'Charge',
  X: 'Pause',
  S: 'Stumble',
  R: 'Recover',
  KN: 'Kneel or stand',
  RO: 'Roll',
};

const ROLL_LABELS = {
  FL: 'Roll forward left',
  FR: 'Roll forward right',
  BL: 'Roll backward left',
  BR: 'Roll backward right',
};

const STANDARD_EXPLANATIONS = {
  F: 'Moves one hex directly forward without changing facing.',
  B: 'Moves one hex directly backward without changing facing.',
  SFL: 'Moves one hex diagonally forward-left without changing facing.',
  SFR: 'Moves one hex diagonally forward-right without changing facing.',
  SBL: 'Moves one hex diagonally backward-left without changing facing.',
  SBR: 'Moves one hex diagonally backward-right without changing facing.',
  C: 'Advances three hexes directly forward, and no special actions may be added.',
  X: 'Holds position this phase; the pause still counts as a movement phase because special actions other than Quick Move may be added.',
  S: 'Spends this movement phase stumbling in place, and the only special action allowed is one left or right turn.',
  R: 'Makes a deliberate recovery attempt for a dropped weapon, shield, or net in this hex or an adjacent hex, and only a left or right turn may be added.',
  KN: 'Kneels if standing, or stands if already kneeling; a prone gladiator must kneel before standing later.',
  RO: 'Lets a prone gladiator roll one hex, or two with Quick Move, and the gladiator must end the roll still prone.',
};

const ROLL_EXPLANATIONS = {
  FL: 'Rolls one hex diagonally forward-left while remaining prone.',
  FR: 'Rolls one hex diagonally forward-right while remaining prone.',
  BL: 'Rolls one hex diagonally backward-left while remaining prone.',
  BR: 'Rolls one hex diagonally backward-right while remaining prone.',
};

const relativeDirectionName = (facingOffset) =>
  RELATIVE_DIRECTION_NAMES[((Number(facingOffset) % 6) + 6) % 6];

export const kickDirectionName = (kickNumber) =>
  relativeDirectionName(Number(kickNumber) - 1);

export const layNetDirectionName = (layNumber) => {
  const origin = {position: {q: 0, r: 0, s: 0}, facing: 0};
  const hex = layNetHex(origin, Number(layNumber));
  const facing = [0, 1, 2, 3, 4, 5].find((candidate) =>
    cubeEquals(hex, neighborInDirection(origin.position, candidate, 1)),
  );
  return relativeDirectionName(facing ?? 0);
};

export const actionButtonLabel = (action = {}) => {
  if (action.standard) {
    return STANDARD_LABELS[action.standard] ?? action.standard;
  }
  if (action.roll) {
    return ROLL_LABELS[action.roll] ?? `Roll ${action.roll}`;
  }
  if (action.special === 'Q') {
    return 'Quick Move';
  }
  if (action.special === 'TN') {
    return 'Toss net';
  }
  if (action.special === 'SN') {
    return 'Swing net';
  }
  if (action.special === 'RN') {
    return 'Repel net';
  }
  if (action.turnBefore === 'L') {
    return 'Turn left before moving';
  }
  if (action.turnBefore === 'R') {
    return 'Turn right before moving';
  }
  if (action.turnAfter === 'L') {
    return 'Turn left after moving';
  }
  if (action.turnAfter === 'R') {
    return 'Turn right after moving';
  }
  if (action.kick) {
    return `Kick ${kickDirectionName(action.kick)}`;
  }
  if (action.lay) {
    return `Lay net ${layNetDirectionName(action.lay)}`;
  }
  return '';
};

export const actionExplanation = (action = {}) => {
  if (action.standard) {
    return STANDARD_EXPLANATIONS[action.standard] ?? '';
  }
  if (action.roll) {
    return ROLL_EXPLANATIONS[action.roll] ?? STANDARD_EXPLANATIONS.RO;
  }
  if (action.special === 'Q') {
    return 'Adds one extra hex to the standard move so the gladiator travels two hexes, and it cannot combine with Charge, Kneel, or Pause or be used more than once.';
  }
  if (action.special === 'TN') {
    return 'Throws the held net at a target in the Retiarius combat front, costing 6 combat factors.';
  }
  if (action.special === 'SN') {
    return 'Swings the held net through the two-hex combat front, costing 4 combat factors.';
  }
  if (action.special === 'RN') {
    return 'Tries to knock aside an incoming net, and no other special action may be combined with it.';
  }
  if (action.turnBefore === 'L') {
    return 'Rotates one hexside to the left before the standard move, so the move uses the new facing.';
  }
  if (action.turnBefore === 'R') {
    return 'Rotates one hexside to the right before the standard move, so the move uses the new facing.';
  }
  if (action.turnAfter === 'L') {
    return 'Rotates one hexside to the left after the standard move.';
  }
  if (action.turnAfter === 'R') {
    return 'Rotates one hexside to the right after the standard move.';
  }
  if (action.kick) {
    return `Kicks a dropped item in your own hex toward the ${kickDirectionName(action.kick)}, and a kick cannot combine with a backward move or kneeling.`;
  }
  if (action.lay) {
    return `Lays the held net in the ${layNetDirectionName(action.lay)} combat-front hex before any movement this phase, costing 2 combat factors.`;
  }
  return 'Choose a standard action, then add any allowed special actions.';
};

export const selectedActionExplanation = (action = {}) => {
  const name = actionButtonLabel(action);
  const meaning = actionExplanation(action);
  return name ? `${name}: ${meaning}` : meaning;
};

export const shouldClearSelectedAction = (previous, next) => {
  if (!previous || !next) {
    return Boolean(previous || next);
  }
  return previous.plotterId !== next.plotterId
    || Boolean(previous.locked) !== Boolean(next.locked)
    || previous.matchKey !== next.matchKey
    || previous.loadId !== next.loadId;
};

const tokenPlain = (token, beforeStandard) => {
  if (token === '(L)') {
    return actionButtonLabel({[beforeStandard ? 'turnBefore' : 'turnAfter']: 'L'});
  }
  if (token === '(R)') {
    return actionButtonLabel({[beforeStandard ? 'turnBefore' : 'turnAfter']: 'R'});
  }
  if (token === '(Q)') {
    return actionButtonLabel({special: 'Q'});
  }
  if (token === '(TN)' || token === '(SN)' || token === '(RN)') {
    return actionButtonLabel({special: token.slice(1, -1)});
  }
  const kick = /^\(K([1-6])\)$/.exec(token);
  if (kick) {
    return actionButtonLabel({kick: Number(kick[1])});
  }
  const lay = /^\(LN([123])\)$/.exec(token);
  if (lay) {
    return actionButtonLabel({lay: Number(lay[1])});
  }
  if (String(token).startsWith('RO-')) {
    return actionButtonLabel({roll: token.slice(3)});
  }
  return actionButtonLabel({standard: token}) || token;
};

const NET_ACTION_LABELS = {
  TN: 'Toss net',
  SN: 'Swing net',
  LN: 'Lay net',
  RN: 'Repel net',
};

export const plainNetActionLabel = (kind) => NET_ACTION_LABELS[kind] ?? kind ?? 'net';

export const formatOrderPlain = (notation) => {
  if (notation && typeof notation === 'object') {
    if (notation.hidden) {
      return 'Hidden';
    }
    return formatOrderPlain(notation.notation ?? '');
  }
  if (notation == null || notation === '' || notation === '-' || notation === 'Wait') {
    return 'Wait';
  }
  try {
    const order = parseOrder(notation);
    if (order.empty) {
      return 'Wait';
    }
    let seenStandard = false;
    return order.tokens.map((token) => {
      const beforeStandard = !seenStandard && token.startsWith('(');
      const label = tokenPlain(token, beforeStandard || !seenStandard);
      if (!token.startsWith('(')) {
        seenStandard = true;
      }
      return label;
    }).join(', ');
  } catch {
    return String(notation);
  }
};

const SPECIAL_HINT_LABELS = {
  '(Q)': 'Quick Move',
  '(L)': 'left turn',
  '(R)': 'right turn',
  '(TN)': 'Toss net',
  '(SN)': 'Swing net',
  '(RN)': 'Repel net',
  '(LN#)': 'Lay net',
  '(LN1)': 'Lay net front-left',
  '(LN2)': 'Lay net front',
  '(LN3)': 'Lay net front-right',
  '(K#)': 'kick',
  '(K1)': 'Kick front',
  '(K2)': 'Kick front-right',
  '(K3)': 'Kick back-right',
  '(K4)': 'Kick back',
  '(K5)': 'Kick back-left',
  '(K6)': 'Kick front-left',
};

const HINT_REPLACEMENTS = [
  [/A roll must be written as RO-FL, RO-FR, RO-BL, or RO-BR\./g, 'A roll needs a direction: forward left, forward right, backward left, or backward right.'],
  [/A prone gladiator must plot KN or RO/g, 'A prone gladiator must kneel or roll'],
  [/must rewrite this phase as KN or RO/g, 'must rewrite this phase as kneel or roll'],
  [/must rewrite KN or RO/g, 'must rewrite the phase as kneel or roll'],
  [/rewrite Phase (\d+) as KN or RO/g, 'rewrite Phase $1 as kneel or roll'],
  [/Rewrite only Phase (\d+) as KN or RO/g, 'Rewrite only Phase $1 as kneel or roll'],
  [/\(K#\) requires a dropped item/g, 'A kick requires a dropped item'],
  [/\(K#\) cannot combine/g, 'A kick cannot combine'],
  [/Only one \(K#\) kick/g, 'Only one kick'],
  [/R requires a dropped weapon/g, 'Recover requires a dropped weapon'],
  [/cancels R move/g, 'cancels a Recover move'],
  [/must be plotted as S this phase/g, 'must be plotted as Stumble this phase'],
  [/must plot S,/g, 'must plot Stumble,'],
  [/No special actions are allowed with S /g, 'No special actions are allowed with Stumble '],
  [/Quick Move \(Q\)/g, 'Quick Move'],
  [/Unrecognized movement notation:/g, 'Unrecognized movement order:'],
];

const replaceStandardCode = (code) => STANDARD_LABELS[code] ?? ROLL_LABELS[code] ?? code;

export const plainOrderHint = (message) => {
  let text = String(message ?? '');
  HINT_REPLACEMENTS.forEach(([pattern, replacement]) => {
    text = text.replace(pattern, replacement);
  });
  text = text.replace(/\((?:LN[123#]|K[1-6#]|TN|SN|RN|Q|L|R)\)/g, (token) => SPECIAL_HINT_LABELS[token] ?? token);
  text = text.replace(/\bRO-(FL|FR|BL|BR)\b/g, (_, direction) => ROLL_LABELS[direction]);
  text = text.replace(/\b(?:SFL|SFR|SBL|SBR|KN|RO)\b/g, (code) => replaceStandardCode(code));
  text = text.replace(/\bstandard action ([A-Z]+)\b/g, (_, code) => `standard action ${replaceStandardCode(code)}`);
  text = text.replace(/\b(combine with|allowed with|plotted as|must plot|with) ([BCFXSR])\b/g, (_, lead, code) =>
    `${lead} ${replaceStandardCode(code)}`);
  text = text.replace(/\b([BCFXSR]),/g, (_, code) => `${replaceStandardCode(code)},`);
  text = text.replace(/, ([BCFXSR])\b/g, (_, code) => `, ${replaceStandardCode(code)}`);
  text = text.replace(/\bor ([BCFXSR])\b/g, (_, code) => `or ${replaceStandardCode(code)}`);
  return text;
};

const ALL_STANDARDS = ['F', 'B', 'SFL', 'SFR', 'SBL', 'SBR', 'C', 'X', 'S', 'R', 'KN', 'RO'];

const holdsNet = (gladiator) => Boolean(gladiator?.net?.held && !gladiator.net?.dropped);

const canMakeNetAttack = (state, gladiator) => {
  if (!state?.advancedGame || !gladiator || gladiator.ensnared) {
    return false;
  }
  if (gladiator.type === 'retiarius') {
    return holdsNet(gladiator);
  }
  return holdsNet(gladiator);
};

export const visibleActionControls = (state, gladiator, options = {}) => {
  const fullTurnPlot = Boolean(options.fullTurnPlot);
  const replot = Boolean(options.replot || state?.plotting?.replot);
  const posture = gladiator?.posture ?? 'standing';
  const prone = posture === 'prone';
  const nets = canMakeNetAttack(state, gladiator);
  const repel = Boolean(state?.advancedGame) && !gladiator?.ensnared;

  const selectedStandard = options.selectedStandard ?? null;
  const rolling = selectedStandard === 'RO' || String(selectedStandard ?? '').startsWith('RO-');
  const proneTurns = !rolling && !gladiator?.ensnared;

  const proneNetControls = !rolling && !gladiator?.ensnared;

  if (replot) {
    return {
      standards: ['KN', 'RO'],
      roll: true,
      kick: false,
      recover: false,
      stumble: false,
      nets: proneNetControls && nets,
      lay: proneNetControls && nets,
      repel: proneNetControls && repel,
      quick: true,
      turns: proneTurns,
      specials: true,
    };
  }

  if (!fullTurnPlot && gladiator?.ensnared && prone) {
    return {
      standards: [],
      roll: false,
      kick: false,
      recover: false,
      stumble: false,
      nets: false,
      lay: false,
      repel: false,
      quick: false,
      turns: false,
      specials: false,
    };
  }

  if (!fullTurnPlot && prone) {
    return {
      standards: ['KN', 'RO'],
      roll: true,
      kick: false,
      recover: false,
      stumble: false,
      nets: proneNetControls && nets,
      lay: proneNetControls && nets,
      repel: proneNetControls && repel,
      quick: true,
      turns: proneTurns,
      specials: true,
    };
  }

  if (!fullTurnPlot && gladiator?.mustStumble) {
    return {
      standards: ['S'],
      roll: false,
      kick: false,
      recover: false,
      stumble: true,
      nets: false,
      lay: false,
      repel: false,
      quick: false,
      turns: !gladiator?.ensnared,
      specials: !gladiator?.ensnared,
    };
  }

  const droppedItems = state?.droppedItems ?? [];
  const kickAvailable = droppedItems.length > 0;
  const recoverAvailable = gladiator ? itemsRecoverableBy(state, gladiator).length > 0 : false;
  const standards = ALL_STANDARDS.filter((code) => {
    if (fullTurnPlot) {
      return true;
    }
    if (code === 'RO') {
      return false;
    }
    if (code === 'R') {
      return recoverAvailable;
    }
    return true;
  });

  return {
    standards,
    roll: fullTurnPlot,
    kick: fullTurnPlot || (kickAvailable && !gladiator?.ensnared),
    recover: fullTurnPlot || recoverAvailable,
    stumble: fullTurnPlot || Boolean(gladiator?.mustStumble),
    nets: nets && (fullTurnPlot || !gladiator?.ensnared),
    lay: nets && (fullTurnPlot || !gladiator?.ensnared),
    repel: fullTurnPlot ? Boolean(state?.advancedGame) : repel,
    quick: !gladiator?.ensnared || fullTurnPlot,
    turns: !gladiator?.ensnared || fullTurnPlot,
    specials: !gladiator?.ensnared || fullTurnPlot,
  };
};

const guideEntry = (notation, action) => ({
  notation,
  name: actionButtonLabel(action),
  meaning: actionExplanation(action),
});

export const ACTION_GUIDE = [
  guideEntry('F', {standard: 'F'}),
  guideEntry('B', {standard: 'B'}),
  guideEntry('SFL', {standard: 'SFL'}),
  guideEntry('SFR', {standard: 'SFR'}),
  guideEntry('SBL', {standard: 'SBL'}),
  guideEntry('SBR', {standard: 'SBR'}),
  guideEntry('C', {standard: 'C'}),
  guideEntry('X', {standard: 'X'}),
  guideEntry('S', {standard: 'S'}),
  guideEntry('R', {standard: 'R'}),
  guideEntry('KN', {standard: 'KN'}),
  guideEntry('RO-FL', {roll: 'FL'}),
  guideEntry('RO-FR', {roll: 'FR'}),
  guideEntry('RO-BL', {roll: 'BL'}),
  guideEntry('RO-BR', {roll: 'BR'}),
  guideEntry('(Q)', {special: 'Q'}),
  guideEntry('(L)', {turnBefore: 'L'}),
  guideEntry('(R)', {turnBefore: 'R'}),
  guideEntry('(L) after', {turnAfter: 'L'}),
  guideEntry('(R) after', {turnAfter: 'R'}),
  guideEntry('(K1)', {kick: 1}),
  guideEntry('(K2)', {kick: 2}),
  guideEntry('(K3)', {kick: 3}),
  guideEntry('(K4)', {kick: 4}),
  guideEntry('(K5)', {kick: 5}),
  guideEntry('(K6)', {kick: 6}),
  guideEntry('(TN)', {special: 'TN'}),
  guideEntry('(SN)', {special: 'SN'}),
  guideEntry('(RN)', {special: 'RN'}),
  guideEntry('(LN1)', {lay: 1}),
  guideEntry('(LN2)', {lay: 2}),
  guideEntry('(LN3)', {lay: 3}),
];
