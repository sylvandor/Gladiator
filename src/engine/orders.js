import {movement} from '../data/index.js';

export const STANDARD_ACTIONS = ['F', 'B', 'SFL', 'SFR', 'SBL', 'SBR', 'C', 'X', 'S', 'R', 'KN', 'RO'];

export const ROLL_DIRECTIONS = ['FL', 'FR', 'BL', 'BR'];

export const SPECIAL_ACTIONS = ['(Q)', '(L)', '(R)', '(TN)', '(LN#)', '(SN)', '(RN)', '(K#)'];

export const BACKWARD_STANDARDS = new Set(['B', 'SBL', 'SBR']);

export const MOVE_DIRECTION_OFFSET = {
  F: 0,
  B: 3,
  SFR: 1,
  SFL: 5,
  SBR: 2,
  SBL: 4,
  C: 0,
  'RO-FL': 5,
  'RO-FR': 1,
  'RO-BL': 4,
  'RO-BR': 2,
};

export const SPECIAL_ALLOWED = {
  F: {all: true},
  B: {forbidden: ['(K#)']},
  SFL: {all: true},
  SFR: {all: true},
  SBL: {forbidden: ['(K#)']},
  SBR: {forbidden: ['(K#)']},
  C: {none: true},
  X: {forbidden: ['(Q)']},
  S: {only: ['(L)', '(R)'], maxTurns: 1},
  R: {only: ['(L)', '(R)']},
  KN: {forbidden: ['(Q)', '(K#)']},
  RO: {only: ['(Q)']},
};

const tokenPattern = () =>
  /\((?:LN[123]|K[1-6]|TN|SN|RN|Q|L|R)\)|RO-(?:FL|FR|BL|BR)|SFL|SFR|SBL|SBR|KN|[FBCXSR]/g;

const STANDARD_SET = new Set(STANDARD_ACTIONS);

export const normalizeStandard = (standard, rollDirection) => {
  if (!standard) {
    return null;
  }
  if (standard === 'RO') {
    return rollDirection ? `RO-${rollDirection}` : 'RO';
  }
  if (String(standard).startsWith('RO-')) {
    return standard;
  }
  return standard;
};

export const standardFamily = (standard) => {
  if (!standard) {
    return null;
  }
  return String(standard).startsWith('RO') ? 'RO' : standard;
};

export const tokenizeOrder = (notation) => {
  if (notation == null) {
    return [];
  }
  const compact = String(notation).replace(/\s+/g, '').toUpperCase();
  if (!compact) {
    return [];
  }

  const tokens = compact.match(tokenPattern()) ?? [];
  if (tokens.join('') !== compact) {
    throw new Error(`Unrecognized movement notation: ${notation}`);
  }
  return tokens;
};

const specialKind = (token) => {
  if (token === '(Q)' || token === '(L)' || token === '(R)' || token === '(TN)'
    || token === '(SN)' || token === '(RN)') {
    return token;
  }
  if (/^\(LN[123]\)$/.test(token)) {
    return '(LN#)';
  }
  if (/^\(K[1-6]\)$/.test(token)) {
    return '(K#)';
  }
  return null;
};

export const parseOrder = (input) => {
  if (input == null || input === '' || input === '-') {
    return {
      empty: true,
      notation: '',
      tokens: [],
      standard: null,
      family: null,
      rollDirection: null,
      specials: [],
      quick: false,
      turns: [],
      kick: null,
      net: null,
      layHex: null,
    };
  }

  const notation = typeof input === 'string' ? input : input.notation;
  if (typeof input === 'object' && !notation) {
    return parseStructuredOrder(input);
  }

  const tokens = tokenizeOrder(notation);
  return interpretTokens(tokens, tokens.join(''));
};

const parseStructuredOrder = (input) => {
  const family = standardFamily(input.standard);
  const standard = normalizeStandard(input.standard, input.rollDirection);
  const tokens = [];

  (input.turnsBefore ?? []).forEach((turn) => {
    tokens.push(turn === 'R' || turn === '(R)' || turn === 'right' ? '(R)' : '(L)');
  });
  if (input.quick) {
    tokens.push('(Q)');
  }
  if (input.netBefore) {
    tokens.push(formatNetToken(input.netBefore, input.layHex));
  }
  if (input.kickBefore) {
    tokens.push(`(K${input.kickBefore})`);
  }
  if (standard) {
    tokens.push(standard);
  }
  (input.turnsAfter ?? []).forEach((turn) => {
    tokens.push(turn === 'R' || turn === '(R)' || turn === 'right' ? '(R)' : '(L)');
  });
  if (input.kick && !input.kickBefore) {
    tokens.push(`(K${input.kick})`);
  }
  if (input.net && !input.netBefore) {
    tokens.push(formatNetToken(input.net, input.layHex));
  }

  return interpretTokens(tokens, tokens.join(''), family);
};

const formatNetToken = (net, layHex) => {
  if (net === '(LN#)' || net === 'LN' || net === '(LN)') {
    return `(LN${layHex ?? ''})`;
  }
  if (String(net).startsWith('(')) {
    return net;
  }
  return `(${net})`;
};

const interpretTokens = (tokens, notation) => {
  const standards = tokens.filter((token) => STANDARD_SET.has(token) || String(token).startsWith('RO-'));
  const specials = tokens.filter((token) => token.startsWith('('));
  const standard = standards[0] ?? null;
  const family = standardFamily(standard);
  const rollDirection = standard?.startsWith('RO-') ? standard.slice(3) : null;
  const kickToken = specials.find((token) => /^\(K[1-6]\)$/.test(token)) ?? null;
  const layToken = specials.find((token) => /^\(LN[123]\)$/.test(token)) ?? null;
  const net = specials.find((token) => ['(TN)', '(SN)', '(RN)'].includes(token) || /^\(LN[123]\)$/.test(token)) ?? null;

  return {
    empty: tokens.length === 0,
    notation,
    tokens,
    standard,
    family,
    rollDirection,
    specials,
    specialKinds: specials.map(specialKind),
    quick: specials.includes('(Q)'),
    turns: specials.filter((token) => token === '(L)' || token === '(R)'),
    kick: kickToken ? Number(kickToken.slice(2, 3)) : null,
    net,
    layHex: layToken ? Number(layToken.slice(3, 4)) : null,
    standardCount: standards.length,
  };
};

export const formatOrder = (order) => {
  if (!order || order.empty) {
    return '';
  }
  return order.notation || order.tokens?.join('') || '';
};

export const allowedSpecialsFor = (standard) => {
  const family = standardFamily(standard);
  return SPECIAL_ALLOWED[family] ?? {none: true};
};

export const specialAllowedWith = (standard, specialKindName) => {
  const rule = allowedSpecialsFor(standard);
  if (rule.none) {
    return false;
  }
  if (rule.only) {
    return rule.only.includes(specialKindName);
  }
  if (rule.forbidden) {
    return !rule.forbidden.includes(specialKindName);
  }
  return Boolean(rule.all);
};

export const movementTables = movement;
