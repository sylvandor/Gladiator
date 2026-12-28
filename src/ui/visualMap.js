import {woundsAndStun} from '../data/index.js';

export const PLAYER_PALETTES = [
  {id: 0, name: 'crimson', fill: '#9b2c2c', accent: '#c4a35a', ink: '#fff8ee', shadow: 'rgba(74, 18, 18, 0.38)'},
  {id: 1, name: 'cobalt', fill: '#1f4e79', accent: '#d4b46a', ink: '#f4f7fb', shadow: 'rgba(12, 32, 56, 0.38)'},
  {id: 2, name: 'laurel', fill: '#1f7a4d', accent: '#e0c27a', ink: '#f3fbf6', shadow: 'rgba(12, 48, 30, 0.38)'},
  {id: 3, name: 'tyrian', fill: '#6b3fa0', accent: '#e2c27a', ink: '#faf6ff', shadow: 'rgba(42, 22, 68, 0.38)'},
];

export const SILHOUETTE_REGIONS = [
  {id: 'head', areaId: 1, label: 'Head'},
  {id: 'chest', areaId: 2, label: 'Chest'},
  {id: 'abdomen', areaId: 2, label: 'Abdomen'},
  {id: 'right-arm', areaId: 4, label: 'Right arm'},
  {id: 'left-arm', areaId: 4, label: 'Left arm'},
  {id: 'groin', areaId: 3, label: 'Groin'},
  {id: 'right-leg', areaId: 5, label: 'Right leg'},
  {id: 'left-leg', areaId: 5, label: 'Left leg'},
];

export const WOUND_SEVERITY_COLORS = {
  healthy: '#e7d3b0',
  light: '#e0b15a',
  moderate: '#d4783a',
  severe: '#b33a2b',
  critical: '#6e1414',
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const playerPalette = (index = 0) => {
  const numeric = Number(index);
  const safeIndex = Number.isFinite(numeric) ? numeric : 0;
  return PLAYER_PALETTES[((safeIndex % PLAYER_PALETTES.length) + PLAYER_PALETTES.length) % PLAYER_PALETTES.length];
};

export const gladiatorInitials = (name, fallback = '?') => {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) {
    return fallback;
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

export const facingAngle = (facing = 0) => {
  const numeric = Number(facing);
  const index = Number.isFinite(numeric) ? ((numeric % 6) + 6) % 6 : 0;
  return -Math.PI / 2 + index * (Math.PI / 3);
};

export const weaponVisual = (weapon) => {
  if (!weapon || weapon.dropped || weapon.held === false) {
    return {held: false, kind: weapon?.kind ?? null, label: 'unarmed'};
  }
  const kind = weapon.kind === 'trident' || weapon.kind === 'spear' ? weapon.kind : 'sword';
  return {held: true, kind, label: kind};
};

export const shieldVisual = (shield) => {
  if (!shield?.present || shield.dropped) {
    return {held: false, size: shield?.size ?? null, ruined: Boolean(shield?.ruined), label: 'absent'};
  }
  const size = shield.size === 'small' ? 'small' : 'large';
  return {
    held: true,
    size,
    ruined: Boolean(shield.ruined),
    label: shield.ruined ? `${size}-cracked` : size,
  };
};

export const postureVisual = (gladiator = {}) => {
  const fighter = gladiator ?? {};
  if (fighter.alive === false) {
    return 'dead';
  }
  if (fighter.conscious === false) {
    return 'unconscious';
  }
  if (fighter.posture === 'prone') {
    return 'prone';
  }
  if (fighter.posture === 'kneeling') {
    return 'kneeling';
  }
  return 'standing';
};

export const tokenState = (gladiator = {}, index = 0) => {
  const fighter = gladiator ?? {};
  const palette = playerPalette(index);
  const posture = postureVisual(fighter);
  const stun = Number(fighter.stun ?? 0);
  return {
    index,
    palette,
    initials: gladiatorInitials(fighter.name, String(index + 1)),
    name: fighter.name ?? `Gladiator ${index + 1}`,
    cf: fighter.cf?.current ?? fighter.cfCurrent ?? 0,
    facing: Number.isFinite(Number(fighter.facing))
      ? ((Number(fighter.facing) % 6) + 6) % 6
      : 0,
    facingAngle: facingAngle(fighter.facing ?? 0),
    posture,
    stunned: stun > 0 && posture !== 'dead' && posture !== 'unconscious',
    stun,
    weapon: weaponVisual(fighter.weapon),
    shield: shieldVisual(fighter.shield),
    netHeld: Boolean(fighter.net?.held) && !fighter.net?.dropped,
    ensnared: Boolean(fighter.ensnared),
    dimmed: posture === 'dead' || posture === 'unconscious' || Boolean(fighter.leftArena),
    crossed: posture === 'dead' || posture === 'unconscious',
    teamId: fighter.teamId ?? null,
    leftArena: Boolean(fighter.leftArena),
    missus: fighter.missus ?? null,
  };
};

export const droppedItemVisual = (item = {}, owner = null) => {
  const dropped = item ?? {};
  const kind = dropped.kind === 'shield' || dropped.kind === 'net' ? dropped.kind : 'weapon';
  const weaponKind = dropped.weaponKind ?? owner?.weapon?.kind ?? 'sword';
  const shieldSize = dropped.shieldSize ?? dropped.size ?? owner?.shield?.size ?? 'large';
  return {
    kind,
    weaponKind: weaponKind === 'trident' || weaponKind === 'spear' ? weaponKind : 'sword',
    shieldSize: shieldSize === 'small' ? 'small' : 'large',
    ruined: Boolean(dropped.ruined),
    label: kind === 'shield' ? 'Dropped shield' : kind === 'net' ? 'Dropped net' : 'Dropped weapon',
  };
};

export const woundSeverity = (wounds = 0, capacity = 0) => {
  const current = Math.max(0, Number(wounds) || 0);
  const max = Math.max(0, Number(capacity) || 0);
  if (current <= 0) {
    return 'healthy';
  }
  if (max > 0 && current >= max) {
    return 'critical';
  }
  const ratio = max > 0 ? current / max : 1;
  if (ratio <= 1 / 3) {
    return 'light';
  }
  if (ratio <= 2 / 3) {
    return 'moderate';
  }
  return 'severe';
};

export const woundSeverityColor = (wounds, capacity) =>
  WOUND_SEVERITY_COLORS[woundSeverity(wounds, capacity)];

export const armorOverlayState = (area = {}, {helmetLost = false} = {}) => {
  const piece = area ?? {};
  const code = piece.armor?.code ?? '—';
  const present = Boolean(code && code !== '—');
  const complete = String(piece.armor?.rating ?? '').includes('complete');
  return {
    present,
    complete,
    helmet: piece.id === 1 && present && !helmetLost,
    code,
  };
};

export const silhouetteModel = (sheet = {}) => {
  const model = sheet ?? {};
  const areas = Object.fromEntries((model.areas ?? []).map((area) => [area.id, area]));
  return SILHOUETTE_REGIONS.map((region) => {
    const area = areas[region.areaId] ?? {id: region.areaId, wounds: 0, armor: {code: '—', rating: 'None'}};
    const severity = woundSeverity(area.wounds, model.woundCapacity);
    return {
      ...region,
      wounds: area.wounds ?? 0,
      capacity: model.woundCapacity ?? 0,
      severity,
      color: WOUND_SEVERITY_COLORS[severity],
      armor: armorOverlayState(area, {helmetLost: model.helmetLost}),
    };
  });
};

const checkedWoundBoxes = (wounds, capacity) => {
  const current = Math.max(0, Number(wounds) || 0);
  const max = Math.max(0, Number(capacity) || 0);
  const boxes = [];
  for (let box = max; box >= 1 && boxes.length < current; box -= 1) {
    boxes.push(box);
  }
  return boxes;
};

export const display8Categories = (areaId, wounds = 0, capacity = 0) => {
  const track = woundsAndStun.woundTracks?.areas?.[String(areaId)];
  if (!track) {
    return [];
  }
  const checked = new Set(checkedWoundBoxes(wounds, capacity));
  const killChecked = checked.has(track.killBox ?? 1);
  const categories = [
    {
      label: 'K',
      from: track.killBox ?? 1,
      to: track.killBox ?? 1,
      checked: killChecked,
    },
    ...(track.categories ?? []).map((category) => ({
      label: category.from === category.to ? String(category.from) : `${category.from}–${category.to}`,
      from: category.from,
      to: category.to,
      checked: [...checked].some((box) => box >= category.from && box <= category.to),
    })),
  ];
  return categories.filter((category) => category.from <= Math.max(capacity, 1) || category.label === 'K');
};

export const combatFrontage = (facing = 0) => {
  const numeric = Number(facing);
  const index = Number.isFinite(numeric) ? ((numeric % 6) + 6) % 6 : 0;
  return {
    front: [(index + 5) % 6, index, (index + 1) % 6],
    flank: [(index + 2) % 6, (index + 4) % 6],
    rear: [(index + 3) % 6],
  };
};

export const hexHoverLabel = (hex, {compact = false} = {}) => {
  if (!hex || ![hex.q, hex.r, hex.s].every((value) => Number.isFinite(Number(value)))) {
    return '';
  }
  return compact ? `${hex.q},${hex.r}` : `${hex.q},${hex.r},${hex.s}`;
};

export const clampWoundCount = (wounds, capacity) =>
  clamp(Number(wounds) || 0, 0, Math.max(0, Number(capacity) || 0));
