import {armor, shieldDamage} from '../data/index.js';
import {
  COUNTER_IDS,
  combatFactor,
  lookupArmor,
  lookupCharacteristics,
  moveAllowance,
  netFactor,
} from './tables.js';
import {rollDice} from './rng.js';

const emptyWounds = () => ({1: 0, 2: 0, 3: 0, 4: 0, 5: 0});

const nextCounterId = (type, usedIds) => {
  const available = COUNTER_IDS[type].find((id) => !usedIds.has(id));
  if (available === undefined) {
    throw new Error(`No remaining counter IDs for type ${type}`);
  }
  return available;
};

export const createGladiator = ({
  id,
  playerId,
  name,
  type,
  rng,
  usedCounterIds = new Set(),
  overrides = {},
  opponentIsRetiarius = false,
}) => {
  if (!COUNTER_IDS[type]) {
    throw new Error(`Unknown gladiator type: ${type}`);
  }

  const armorRoll = overrides.armorRoll ?? rollDice(1, rng)[0];
  const armorResult = lookupArmor(type, armorRoll);

  const characteristicRolls = overrides.characteristicRolls
    ?? (overrides.characteristics ? null : rollDice(2, rng));
  const characteristics = overrides.characteristics
    ? {...overrides.characteristics}
    : lookupCharacteristics(characteristicRolls[0], characteristicRolls[1]);

  const cf = combatFactor(characteristics);
  const nf = netFactor(characteristics);
  const counterId = overrides.counterId ?? nextCounterId(type, usedCounterIds);
  usedCounterIds.add(counterId);

  let shieldSize = armorResult.shield;
  if (opponentIsRetiarius && type !== 'retiarius') {
    shieldSize = 'small';
  }

  const hasShield = shieldSize === 'small' || shieldSize === 'large';

  return {
    id,
    playerId,
    name: name ?? `Gladiator ${counterId}`,
    type,
    counterId,
    moveAllowance: moveAllowance(type),
    armorRoll,
    characteristicRolls,
    armor: armorResult.areas,
    helmet: armorResult.helmet,
    helmetLost: false,
    shield: {
      size: hasShield ? shieldSize : null,
      present: hasShield,
      dropped: false,
      integrity: hasShield ? shieldDamage.startingDamagePoints : 0,
      checked: 0,
      ruined: false,
    },
    characteristics,
    cf: {
      current: cf,
      max: cf,
    },
    nf,
    wounds: emptyWounds(),
    woundCapacity: characteristics.w,
    stun: 0,
    posture: 'standing',
    conscious: true,
    alive: true,
    weapon: {
      kind: type === 'retiarius' ? 'trident' : 'sword',
      held: true,
      dropped: false,
      recoveredThisPhase: false,
      broken: false,
      damaged: false,
      useless: false,
    },
    net: {
      held: type === 'retiarius',
      dropped: false,
      grabbed: false,
    },
    endurance: {
      losses: 0,
      exceededAllowance: false,
      allowancePenalty: 0,
    },
    phasesMovedThisTurn: 0,
    mustStumble: false,
    ensnared: false,
    ensnaredBy: null,
    cannotAttackThisPhase: false,
    netCfSpent: 0,
    netFree: 0,
    netLoss: 0,
    netLockUntilIndex: 0,
    lastNetToss: null,
    lastNetSwing: null,
    collidedThisPhase: false,
    abandonedNet: false,
    lostMovementPhases: 0,
    visionImpaired: false,
    mortal: false,
    woundHits: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    lastWoundArea: null,
    unconsciousFromLastWound: false,
    campaignKill: null,
    limp: 0,
    limpFromTurn: null,
    stumbleCriticals: 0,
    severedArteries: [],
    injuries: [],
    position: null,
    facing: 0,
    controller: 'human',
    aiStyle: 'balanced',
    teamId: null,
    cfAllocatedAttack: 0,
    cfAllocatedDefense: 0,
    netCfSpentMatch: 0,
    leftArena: false,
    missus: null,
  };
};

export const retiariusArmorNote = armor.retiarius.note;
