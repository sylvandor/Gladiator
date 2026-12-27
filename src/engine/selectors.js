import {armor, shieldDamage} from '../data/index.js';
import {BODY_AREAS} from './setupDraft.js';
import {turnMoveAllowance} from './endurance.js';
import {heldShieldItem, heldWeaponItem} from './possessions.js';

export const GLADIATOR_COLORS = ['#9b2c2c', '#1f4e79', '#1f7a4d', '#6b3fa0'];

export const FACING_LABELS = [
  'North',
  'Northeast',
  'Southeast',
  'South',
  'Southwest',
  'Northwest',
];

export const typeLabel = (type) => {
  if (!type) {
    return '';
  }
  return type.charAt(0).toUpperCase() + type.slice(1);
};

export const postureLabel = (posture) => {
  if (!posture) {
    return 'Standing';
  }
  return posture.charAt(0).toUpperCase() + posture.slice(1);
};

export const formatHex = (position) => {
  if (!position) {
    return '—';
  }
  return `(${position.q}, ${position.r}, ${position.s})`;
};

export const formatFacing = (facing) => {
  const index = ((facing % 6) + 6) % 6;
  return `${index} · ${FACING_LABELS[index]}`;
};

export const formatArmorPiece = (piece) => {
  if (!piece) {
    return {
      code: '—',
      rating: 'None',
      detail: 'No armor',
    };
  }

  if (piece.complete) {
    return {
      code: piece.display,
      rating: `${piece.class} complete`,
      detail: `Class ${piece.class}, complete coverage`,
    };
  }

  return {
    code: piece.display,
    rating: `${piece.class} partial ≤${piece.penetration}`,
    detail: `Class ${piece.class}, protects on ${piece.penetration} or less`,
  };
};

export const formatShieldStatus = (shield) => {
  if (!shield?.present) {
    return 'No shield';
  }
  const size = shield.size === 'large' ? 'Large' : 'Small';
  if (shield.dropped) {
    return `${size} shield dropped`;
  }
  const checked = shield.checked ?? 0;
  const threshold = shield.ruined ? 'ruined' : `box ${checked} checked`;
  return `${size} shield · ${threshold}`;
};

export const formatWeaponStatus = (weapon) => {
  if (!weapon) {
    return 'Unarmed';
  }
  const kind = weapon.kind === 'trident' ? 'Trident' : 'Sword';
  if (weapon.useless) {
    return `${kind} broken · useless`;
  }
  if (weapon.dropped || !weapon.held) {
    return weapon.broken || weapon.damaged ? `${kind} broken · dropped` : `${kind} dropped`;
  }
  if (weapon.broken || weapon.damaged) {
    return `${kind} broken · held · range 1`;
  }
  return `${kind} held`;
};

export const formatNetStatus = (gladiator) => {
  if (gladiator?.ensnared) {
    return 'Ensnared';
  }
  if (gladiator?.net?.held && !gladiator.net?.dropped) {
    return gladiator.net?.grabbed ? 'Grabbed net held' : 'Net held';
  }
  if (gladiator?.type === 'retiarius' || gladiator?.net?.dropped) {
    return 'Net dropped';
  }
  return 'No net';
};

export const formatStunStatus = (stun) => {
  if (!stun) {
    return 'None';
  }
  return `${stun} CF`;
};

export const gladiatorColor = (index) => GLADIATOR_COLORS[index % GLADIATOR_COLORS.length];

const shieldTrackFor = (gladiator) => {
  const shield = heldShieldItem(gladiator) ?? gladiator.shield;
  const size = shield?.size;
  const display = size ? shieldDamage.displays[size] : null;
  if (!display) {
    return [];
  }
  const boxes = display.printedLeftToRight.slice(1);
  const checked = shield?.checked ?? 0;
  return boxes.map((label, index) => ({
    label: String(label),
    checked: index >= boxes.length - checked,
  }));
};

export const logSheetModel = (gladiator, index = 0) => {
  const characteristics = gladiator.characteristics ?? {};

  return {
    id: gladiator.id,
    index,
    color: gladiatorColor(index),
    name: gladiator.name,
    type: gladiator.type,
    typeLabel: typeLabel(gladiator.type),
    teamId: gladiator.teamId ?? null,
    teamLabel: gladiator.teamId ? `Team ${gladiator.teamId}` : null,
    counterId: gladiator.counterId,
    hex: formatHex(gladiator.position),
    facing: gladiator.facing,
    facingLabel: formatFacing(gladiator.facing),
    cfCurrent: gladiator.cf?.current ?? 0,
    cfMax: gladiator.cf?.max ?? 0,
    nf: gladiator.nf,
    tr: characteristics.tr,
    st: characteristics.st,
    ag: characteristics.ag,
    con: characteristics.con,
    w: characteristics.w,
    moveAllowance: gladiator.moveAllowance,
    remainingAllowance: Math.max(
      0,
      turnMoveAllowance(gladiator) - (gladiator.phasesMovedThisTurn ?? 0),
    ),
    phasesMovedThisTurn: gladiator.phasesMovedThisTurn ?? 0,
    posture: gladiator.posture,
    postureLabel: gladiator.alive === false
      ? 'Dead'
      : gladiator.conscious === false
        ? 'Unconscious'
        : postureLabel(gladiator.posture),
    alive: gladiator.alive !== false,
    conscious: gladiator.conscious !== false,
    statusBadge: gladiator.alive === false
      ? 'Dead'
      : gladiator.conscious === false
        ? 'Unconscious'
        : (gladiator.stun ?? 0) > 0
          ? 'Stunned'
          : 'Fighting',
    injuries: gladiator.injuries ?? [],
    helmetLost: Boolean(gladiator.helmetLost),
    mortal: Boolean(gladiator.mortal),
    shieldChecked: (heldShieldItem(gladiator) ?? gladiator.shield)?.checked ?? 0,
    shieldRuined: Boolean((heldShieldItem(gladiator) ?? gladiator.shield)?.ruined),
    shieldTrack: shieldTrackFor(gladiator),
    stun: gladiator.stun ?? 0,
    stunLabel: formatStunStatus(gladiator.stun),
    mustStumble: Boolean(gladiator.mustStumble),
    enduranceLosses: gladiator.endurance?.losses ?? 0,
    exceededAllowance: Boolean(gladiator.endurance?.exceededAllowance),
    weaponLabel: formatWeaponStatus(heldWeaponItem(gladiator) ?? gladiator.weapon),
    netLabel: formatNetStatus(gladiator),
    ensnared: Boolean(gladiator.ensnared),
    netFree: gladiator.netFree ?? 0,
    netLoss: gladiator.netLoss ?? 0,
    shieldLabel: formatShieldStatus(heldShieldItem(gladiator) ?? gladiator.shield),
    shieldSize: (heldShieldItem(gladiator) ?? gladiator.shield)?.size ?? null,
    woundCapacity: gladiator.woundCapacity,
    areas: BODY_AREAS.map((area) => {
      const helmetGone = area.id === 1 && (gladiator.helmetLost || gladiator.helmet === false);
      const piece = helmetGone
        ? null
        : gladiator.armor?.[area.id] ?? gladiator.armor?.[String(area.id)] ?? null;
      return {
        id: area.id,
        name: area.name,
        wounds: gladiator.wounds?.[area.id] ?? gladiator.wounds?.[String(area.id)] ?? 0,
        armor: formatArmorPiece(piece),
      };
    }),
    armorTableNote: armor.codeMeaning,
  };
};

export const turnPlotFor = (state, gladiatorId) =>
  [1, 2, 3, 4, 5, 6, 7, 8].map((phase) => {
    const plotted = state.plots?.[gladiatorId]?.[phase] ?? state.plots?.[gladiatorId]?.[String(phase)];
    const executed = state.executed?.[gladiatorId]?.[phase] ?? state.executed?.[gladiatorId]?.[String(phase)];
    const hidden = Boolean(plotted?.hidden);
    const revealedSecret = (state.playMode === 'hotseat' || state.playMode === 'solo' || state.playMode === 'online')
      && Boolean(state.plotting?.revealed);
    return {
      phase,
      hidden,
      notation: hidden
        ? ''
        : (executed ? (executed.notation || '') : (revealedSecret ? (plotted?.notation || '') : '')),
      current: state.phase === phase,
    };
  });

const allocationMarks = (allocation) => {
  const attackAlloc = {1: '', 2: '', 3: '', 4: '', 5: ''};
  const defenseAlloc = {1: '', 2: '', 3: '', 4: '', 5: ''};
  if (!allocation || allocation.hidden) {
    return {
      attackAlloc: {1: '?', 2: '?', 3: '?', 4: '?', 5: '?'},
      defenseAlloc: {1: '?', 2: '?', 3: '?', 4: '?', 5: '?'},
    };
  }
  (allocation.attacks ?? []).forEach((attack) => {
    attackAlloc[attack.area] = `${attack.cf}/${attack.order}`;
  });
  [1, 2, 3, 4, 5].forEach((area) => {
    const value = allocation.defense?.[area] ?? allocation.defense?.[String(area)] ?? 0;
    defenseAlloc[area] = value ? String(value) : '';
  });
  return {attackAlloc, defenseAlloc};
};

export const matchLogSheets = (state) =>
  (state.gladiators ?? []).map((gladiator, index) => ({
    ...logSheetModel(gladiator, index),
    turnPlot: turnPlotFor(state, gladiator.id),
    ...allocationMarks(state.combat?.allocations?.[gladiator.id]),
  }));
