import {campaign} from '../data/index.js';
import {createGladiator} from './gladiator.js';
import {createSeededRng, rollDice} from './rng.js';
import {combatFactor, netFactor} from './tables.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

export const CAMPAIGN_VERSION = 1;
export const CAMPAIGN_MODES = {
  EXPERIENCE: 'experience',
  OWNING: 'owning',
};
export const CAMPAIGN_PHASES = {
  BETWEEN: 'between',
  PAIRING: 'pairing',
  SELECT: 'select',
  BETTING: 'betting',
  MATCH: 'match',
  AUCTION: 'auction',
  ENDED: 'ended',
};

export const PURCHASE_KEYS = ['training', 'agility', 'strength', 'constitution', 'woundFactors'];
export const BODY_AREAS = [1, 2, 3, 4, 5];
export const BASIC_CAMPAIGN_TYPES = ['light', 'medium', 'heavy'];

const DEFAULT_NAMES = [
  'Spartacus', 'Crixus', 'Flamma', 'Commodus', 'Priscus', 'Verus',
  'Tetraites', 'Spiculus', 'Hermes', 'Carpophorus', 'Attilius', 'Gannicus',
];

const rngFromState = (state) => {
  const rng = createSeededRng(state.seed ?? 1981);
  if (state.rngState != null) {
    rng.setState(state.rngState);
  }
  return rng;
};

const rememberRng = (state, rng) => {
  state.rngState = rng.getState();
  return state;
};

const pushLog = (state, entry) => {
  state.log = [...(state.log ?? []), entry];
};

const findPlayer = (state, playerId) => state.players.find((player) => player.id === playerId);
const findGladiator = (state, gladiatorId) =>
  state.gladiators.find((gladiator) => gladiator.id === gladiatorId);

const emptyWounds = () => ({1: 0, 2: 0, 3: 0, 4: 0, 5: 0});

const derivedRatings = (characteristics) => ({
  cf: combatFactor(characteristics),
  nf: netFactor(characteristics),
});

export const purchaseCost = (key) => {
  const cost = campaign.purchases[key];
  if (cost == null) {
    throw new Error(`Unknown experience purchase: ${key}`);
  }
  return cost;
};

export const baseExperience = (attackCf, defenseCf) =>
  Math.max(0, Math.floor((Number(attackCf) - Number(defenseCf)) / 3));

export const killBonusForTurn = (kind, turn) => {
  const table = kind === 'slow'
    ? campaign.experience.slowKillByTurn
    : kind === 'fast'
      ? campaign.experience.fastKillByTurn
      : null;
  if (!table) {
    return 0;
  }
  if (turn >= 1 && turn <= 4) {
    return table[String(turn)] ?? 0;
  }
  return table.later ?? 0;
};

export const healingAmountFailed = (result) => (result <= 1 ? 2 - result : 0);

export const minimumBetForOdds = (odds) => {
  const key = String(odds);
  const listed = campaign.ownership.oddsMinimumBets[key];
  if (listed == null) {
    throw new Error(`Odds must be 1-1 through 5-1, got ${odds}`);
  }
  return listed;
};

export const gladiatorSurvivedMatch = (fighter) => {
  if (!fighter) {
    return false;
  }
  if (fighter.mortal) {
    return false;
  }
  if (fighter.missus === 'spared' || fighter.leftArena) {
    return true;
  }
  return fighter.alive !== false;
};

export const isEligibleGladiator = (gladiator) =>
  Boolean(gladiator)
  && gladiator.alive !== false
  && !gladiator.dead
  && !gladiator.freed
  && !gladiator.retired
  && !gladiator.mortal;

const nextGladiatorId = (state) => {
  const id = `cg${state.nextGladiatorSeq}`;
  state.nextGladiatorSeq += 1;
  return id;
};

const rollType = (rng, advancedGame) => {
  const types = advancedGame ? [...BASIC_CAMPAIGN_TYPES, 'retiarius'] : BASIC_CAMPAIGN_TYPES;
  return types[rollDice(1, rng)[0] % types.length];
};

export const generateCampaignGladiator = (state, {
  ownerId,
  name,
  type,
  advancedGame = false,
} = {}) => {
  const rng = rngFromState(state);
  const resolvedType = type ?? rollType(rng, advancedGame && state.mode === CAMPAIGN_MODES.EXPERIENCE);
  const created = createGladiator({
    id: nextGladiatorId(state),
    playerId: ownerId,
    name: name ?? DEFAULT_NAMES[(state.nextGladiatorSeq - 2) % DEFAULT_NAMES.length],
    type: resolvedType,
    rng,
  });
  rememberRng(state, rng);
  const ratings = derivedRatings(created.characteristics);
  return {
    id: created.id,
    ownerId,
    name: created.name,
    type: created.type,
    armorRoll: created.armorRoll,
    characteristicRolls: created.characteristicRolls,
    characteristics: {...created.characteristics},
    armor: created.armor,
    cf: ratings.cf,
    nf: ratings.nf,
    experience: 0,
    victories: 0,
    lastMatchWounds: emptyWounds(),
    pendingHealing: false,
    alive: true,
    dead: false,
    mortal: false,
    freed: false,
    retired: false,
    matchesFought: 0,
  };
};

const applyCharacteristics = (gladiator) => {
  const ratings = derivedRatings(gladiator.characteristics);
  gladiator.cf = ratings.cf;
  gladiator.nf = ratings.nf;
  return gladiator;
};

const livingStable = (state, ownerId) =>
  state.gladiators.filter((gladiator) => gladiator.ownerId === ownerId && isEligibleGladiator(gladiator));

const activePlayers = (state) => state.players.filter((player) => !player.eliminated);

export const matchCfFromFighter = (fighter) => {
  const attack = Number(fighter?.cfAllocatedAttack ?? 0) + Number(fighter?.netCfSpentMatch ?? 0);
  const defense = Number(fighter?.cfAllocatedDefense ?? 0);
  return {attack, defense, net: attack - defense};
};

const opponentOfFighter = (match, fighter) =>
  (match.gladiators ?? []).find((entry) => entry.id !== fighter.id) ?? null;

const missusEntryFor = (match, gladiatorId) =>
  (match.victory?.missus ?? match.missusHistory ?? []).find((entry) =>
    entry.loserId === gladiatorId || entry.winnerId === gladiatorId,
  ) ?? null;

export const classifyKill = (loser) => {
  if (!loser) {
    return null;
  }
  if (loser.campaignKill?.kind) {
    return loser.campaignKill;
  }
  const summaryKill = loser.campaignKill;
  if (summaryKill) {
    return summaryKill;
  }
  return null;
};

export const experienceForFighter = (match, fighterId) => {
  const fighter = (match.gladiators ?? []).find((entry) => entry.id === fighterId)
    ?? (match.victory?.summary ?? []).find((entry) => entry.id === fighterId);
  if (!fighter || !gladiatorSurvivedMatch(fighter)) {
    return {
      total: 0,
      base: 0,
      bonuses: [],
      survived: false,
    };
  }

  const totals = matchCfFromFighter(fighter);
  const base = baseExperience(totals.attack, totals.defense);
  const bonuses = [];
  const opponent = opponentOfFighter(match, fighter);
  const missus = missusEntryFor(match, fighter.id);
  const won = match.winnerId === fighter.id || match.victory?.winnerId === fighter.id;

  if (fighter.missus === 'spared' || (missus?.loserId === fighter.id && missus?.spared)) {
    bonuses.push({rule: '21.21', label: 'Missus', points: campaign.experience.missus});
  }

  const opponentSpared = opponent
    && (opponent.missus === 'spared' || (missus?.winnerId === fighter.id && missus?.spared));
  const opponentKilled = opponent && !gladiatorSurvivedMatch(opponent) && !opponentSpared;

  if (won && opponentSpared) {
    bonuses.push({
      rule: '21.23',
      label: 'Opponent granted Missus',
      points: campaign.experience.grantedMissusToOpponent,
    });
  } else if (won && opponentKilled) {
    bonuses.push({rule: '21.22', label: 'Kill', points: campaign.experience.kill});
  }

  const kill = classifyKill(opponent) ?? opponent?.campaignKill ?? null;
  if (won && kill?.kind) {
    const turn = kill.turn ?? match.turn ?? 1;
    const points = killBonusForTurn(kill.kind, turn);
    if (points) {
      bonuses.push({
        rule: kill.kind === 'slow' ? '21.24' : '21.25',
        label: kill.kind === 'slow' ? 'Slow kill' : 'Fast kill',
        points,
        turn,
      });
    }
  }

  const total = base + bonuses.reduce((sum, bonus) => sum + bonus.points, 0);
  return {
    total,
    base,
    attack: totals.attack,
    defense: totals.defense,
    bonuses,
    survived: true,
  };
};

const campaignFighterId = (state, matchFighter) => {
  if (state.currentMatch?.mapping?.[matchFighter.id]) {
    return state.currentMatch.mapping[matchFighter.id];
  }
  return matchFighter.campaignId ?? matchFighter.id;
};

const recordMatchWounds = (campaignGladiator, fighter) => {
  const wounds = fighter.wounds ?? {};
  campaignGladiator.lastMatchWounds = {
    1: wounds[1] ?? wounds['1'] ?? 0,
    2: wounds[2] ?? wounds['2'] ?? 0,
    3: wounds[3] ?? wounds['3'] ?? 0,
    4: wounds[4] ?? wounds['4'] ?? 0,
    5: wounds[5] ?? wounds['5'] ?? 0,
  };
  campaignGladiator.pendingHealing = BODY_AREAS.some((area) => campaignGladiator.lastMatchWounds[area] > 0);
};

const killCampaignGladiator = (gladiator, reason) => {
  gladiator.alive = false;
  gladiator.dead = true;
  gladiator.mortal = Boolean(gladiator.mortal);
  gladiator.retired = reason === 'freed';
  if (reason === 'freed') {
    gladiator.freed = true;
    gladiator.dead = false;
    gladiator.alive = false;
  }
};

export const healGladiator = (state, gladiatorId) => {
  const next = clone(state);
  const gladiator = findGladiator(next, gladiatorId);
  if (!gladiator) {
    throw new Error(`Unknown campaign gladiator: ${gladiatorId}`);
  }
  if (!gladiator.pendingHealing) {
    return next;
  }
  if (!isEligibleGladiator(gladiator)) {
    gladiator.pendingHealing = false;
    gladiator.lastMatchWounds = emptyWounds();
    return next;
  }

  const rng = rngFromState(next);
  const results = [];
  BODY_AREAS.forEach((area) => {
    const healed = gladiator.lastMatchWounds?.[area] ?? 0;
    if (healed <= 0) {
      return;
    }
    const dice = rollDice(2, rng);
    const roll = dice[0] + dice[1];
    const result = roll - healed;
    const failed = result <= 1;
    const amountFailed = healingAmountFailed(result);
    const entry = {
      area,
      woundsHealed: healed,
      dice,
      roll,
      result,
      failed,
      amountFailed,
      rating: null,
    };
    if (failed && amountFailed > 0) {
      if (area === 1) {
        gladiator.characteristics.con -= amountFailed;
        entry.rating = 'con';
      } else if (area === 2 || area === 3) {
        gladiator.characteristics.w -= amountFailed;
        entry.rating = 'w';
      } else if (area === 4) {
        gladiator.characteristics.st -= amountFailed;
        entry.rating = 'st';
      } else if (area === 5) {
        gladiator.characteristics.ag -= amountFailed;
        entry.rating = 'ag';
      }
    }
    results.push(entry);
  });
  applyCharacteristics(gladiator);
  gladiator.pendingHealing = false;
  gladiator.lastMatchWounds = emptyWounds();
  rememberRng(next, rng);
  next.lastHealing = {gladiatorId, results};
  pushLog(next, {type: 'healingResolved', gladiatorId, results, rule: '21.4'});
  return next;
};

export const healPendingGladiators = (state, gladiatorIds = null) => {
  let next = state;
  const ids = gladiatorIds ?? next.gladiators.filter((gladiator) => gladiator.pendingHealing).map((gladiator) => gladiator.id);
  ids.forEach((id) => {
    next = healGladiator(next, id);
  });
  return next;
};

export const spendExperience = (state, gladiatorId, purchase) => {
  const next = clone(state);
  const gladiator = findGladiator(next, gladiatorId);
  if (!gladiator || !isEligibleGladiator(gladiator)) {
    throw new Error('Only a surviving campaign gladiator may spend experience.');
  }
  if (!PURCHASE_KEYS.includes(purchase)) {
    throw new Error(`Unknown experience purchase: ${purchase}`);
  }
  const cost = purchaseCost(purchase);
  if ((gladiator.experience ?? 0) < cost) {
    throw new Error(`Need ${cost} experience to buy ${purchase}.`);
  }
  gladiator.experience -= cost;
  if (purchase === 'training') {
    gladiator.characteristics.tr += 1;
  } else if (purchase === 'agility') {
    gladiator.characteristics.ag += 1;
  } else if (purchase === 'strength') {
    gladiator.characteristics.st += 1;
  } else if (purchase === 'constitution') {
    gladiator.characteristics.con += 1;
  } else if (purchase === 'woundFactors') {
    gladiator.characteristics.w += 1;
  }
  applyCharacteristics(gladiator);
  pushLog(next, {
    type: 'experienceSpent',
    gladiatorId,
    purchase,
    cost,
    remaining: gladiator.experience,
    characteristics: {...gladiator.characteristics},
    rule: '21.3',
  });
  return next;
};

const replaceFallenExperienceGladiator = (state, player) => {
  const current = state.gladiators.find((gladiator) =>
    gladiator.ownerId === player.id && isEligibleGladiator(gladiator),
  );
  if (current) {
    player.gladiatorId = current.id;
    return;
  }
  const replacement = generateCampaignGladiator(state, {
    ownerId: player.id,
    advancedGame: state.advancedGame,
  });
  state.gladiators.push(replacement);
  player.gladiatorId = replacement.id;
  player.victories = 0;
  pushLog(state, {
    type: 'characterReplaced',
    playerId: player.id,
    gladiatorId: replacement.id,
    rule: '21.5',
  });
};

const checkExperienceVictory = (state) => {
  const winner = state.players.find((player) => (player.victories ?? 0) >= campaign.ownership.victoriesToWin);
  if (!winner) {
    return state;
  }
  const champion = findGladiator(state, winner.gladiatorId);
  if (champion) {
    champion.freed = true;
    champion.retired = true;
    champion.alive = false;
  }
  state.phase = CAMPAIGN_PHASES.ENDED;
  state.status = 'ended';
  state.winnerId = winner.id;
  state.victory = {
    mode: CAMPAIGN_MODES.EXPERIENCE,
    winnerId: winner.id,
    winnerName: winner.name,
    gladiatorId: champion?.id ?? null,
    reason: 'tenVictories',
    rule: '21.6',
  };
  pushLog(state, {type: 'campaignEnded', ...state.victory});
  return state;
};

const settleMandatoryBets = (state, winnerOwnerId) => {
  const bets = state.bets?.mandatory ?? [];
  if (bets.length < 2) {
    return;
  }
  const winnerBet = bets.find((bet) => bet.ownerId === winnerOwnerId);
  const loserBet = bets.find((bet) => bet.ownerId !== winnerOwnerId);
  if (!winnerBet || !loserBet) {
    return;
  }
  const winner = findPlayer(state, winnerBet.ownerId);
  const loser = findPlayer(state, loserBet.ownerId);
  winner.sesterces += loserBet.amount;
  loser.sesterces -= loserBet.amount;
  pushLog(state, {
    type: 'betsSettled',
    winnerOwnerId,
    potFromLoser: loserBet.amount,
    rule: '22.5',
  });
};

const settleSideBets = (state, winningGladiatorId) => {
  (state.bets?.side ?? []).forEach((bet) => {
    const backer = findPlayer(state, bet.backerId);
    const layer = findPlayer(state, bet.layerId);
    if (!backer || !layer) {
      return;
    }
    const won = bet.gladiatorId === winningGladiatorId;
    if (won) {
      const payout = bet.amount * (bet.odds ?? 1);
      backer.sesterces += payout;
      layer.sesterces -= payout;
    } else {
      backer.sesterces -= bet.amount;
      layer.sesterces += bet.amount;
    }
  });
};

const awardChampionBonus = (state, gladiator) => {
  if (!gladiator || gladiator.victories < campaign.ownership.victoriesToWin) {
    return;
  }
  const owner = findPlayer(state, gladiator.ownerId);
  gladiator.freed = true;
  gladiator.retired = true;
  gladiator.alive = false;
  if (state.mode === CAMPAIGN_MODES.OWNING && owner) {
    owner.sesterces += campaign.ownership.championBonus;
    pushLog(state, {
      type: 'championBonus',
      ownerId: owner.id,
      gladiatorId: gladiator.id,
      amount: campaign.ownership.championBonus,
      rule: '22.7',
    });
  }
};

const checkOwningElimination = (state) => {
  state.players.forEach((player) => {
    if (player.eliminated) {
      return;
    }
    const stable = livingStable(state, player.id);
    const broke = player.sesterces < campaign.ownership.minimumBet;
    if (stable.length === 0 || broke) {
      player.eliminated = true;
      pushLog(state, {
        type: 'ownerEliminated',
        playerId: player.id,
        reason: stable.length === 0 ? 'noSurvivingGladiator' : 'cannotBackWagers',
        rule: '22.6',
      });
    }
  });
};

const checkOwningVictory = (state) => {
  if (state.mode !== CAMPAIGN_MODES.OWNING || state.status === 'ended') {
    return state;
  }
  checkOwningElimination(state);
  const remaining = activePlayers(state);
  const solventFullStables = remaining.filter((player) =>
    player.sesterces >= campaign.ownership.minimumBet
    && livingStable(state, player.id).length >= campaign.ownership.startingStable,
  );
  if (remaining.length === 0) {
    state.phase = CAMPAIGN_PHASES.ENDED;
    state.status = 'ended';
    state.winnerId = null;
    state.victory = {
      mode: CAMPAIGN_MODES.OWNING,
      winnerId: null,
      winnerName: null,
      draw: true,
      reason: 'noActiveOwners',
      rule: '22.6 / 22.8',
    };
    pushLog(state, {type: 'campaignEnded', ...state.victory});
    return state;
  }
  const lastOwner = remaining.length === 1 ? remaining[0] : null;
  const lastSolventStable = remaining.length > 1
    && solventFullStables.length === 1
    && remaining.every((player) =>
      player.id === solventFullStables[0].id
      || livingStable(state, player.id).length < campaign.ownership.startingStable,
    )
    ? solventFullStables[0]
    : null;
  const winnerNow = lastOwner ?? lastSolventStable;
  if (winnerNow) {
    state.phase = CAMPAIGN_PHASES.ENDED;
    state.status = 'ended';
    state.winnerId = winnerNow.id;
    state.victory = {
      mode: CAMPAIGN_MODES.OWNING,
      winnerId: winnerNow.id,
      winnerName: winnerNow.name,
      reason: lastOwner ? 'lastOwner' : 'lastSolventStable',
      rule: '22.8',
      sesterces: winnerNow.sesterces,
    };
    pushLog(state, {type: 'campaignEnded', ...state.victory});
    return state;
  }

  if ((state.matchCount ?? 0) >= (state.matchLimit ?? campaign.ownership.defaultMatchLimit)) {
    const ranked = [...remaining].sort((left, right) => right.sesterces - left.sesterces);
    const winner = ranked[0];
    if (!winner) {
      return state;
    }
    state.phase = CAMPAIGN_PHASES.ENDED;
    state.status = 'ended';
    state.winnerId = winner.id;
    state.victory = {
      mode: CAMPAIGN_MODES.OWNING,
      winnerId: winner.id,
      winnerName: winner.name,
      reason: 'mostMoney',
      rule: '22.8',
      sesterces: winner.sesterces,
    };
    pushLog(state, {type: 'campaignEnded', ...state.victory});
  }
  return state;
};

const beginAuctionIfNeeded = (state) => {
  const lost = state.lastMatch?.lostGladiatorIds ?? [];
  if (state.mode !== CAMPAIGN_MODES.OWNING || !lost.length) {
    state.auction = null;
    return state;
  }
  const lots = lost.map((gladiatorId) => {
    const fallen = findGladiator(state, gladiatorId);
    const replacement = generateCampaignGladiator(state, {
      ownerId: null,
      advancedGame: false,
    });
    replacement.ownerId = null;
    replacement.replacesId = fallen?.id ?? gladiatorId;
    return {
      id: replacement.id,
      gladiator: replacement,
      bids: {},
      soldTo: null,
      price: 0,
    };
  });
  state.auction = {lots, open: true};
  state.phase = CAMPAIGN_PHASES.AUCTION;
  pushLog(state, {type: 'auctionOpened', lots: lots.map((lot) => lot.id), rule: '22.4'});
  return state;
};

export const createCampaign = ({
  seed = 1981,
  mode = CAMPAIGN_MODES.EXPERIENCE,
  playerCount = 2,
  playMode = 'hotseat',
  advancedGame = false,
  matchLimit = campaign.ownership.defaultMatchLimit,
  players,
} = {}) => {
  if (mode !== CAMPAIGN_MODES.EXPERIENCE && mode !== CAMPAIGN_MODES.OWNING) {
    throw new Error(`Unknown campaign mode: ${mode}`);
  }
  const count = mode === CAMPAIGN_MODES.EXPERIENCE && playMode === 'solo' ? 1 : playerCount;
  if (count < 1 || count > 4) {
    throw new Error(`A campaign requires 1-4 players, got ${count}`);
  }
  if (mode === CAMPAIGN_MODES.OWNING && count < 2) {
    throw new Error('Owning Gladiators requires at least two owners.');
  }

  const state = {
    version: CAMPAIGN_VERSION,
    seed,
    rngState: null,
    mode,
    playMode,
    advancedGame: Boolean(advancedGame) || mode === CAMPAIGN_MODES.OWNING,
    status: 'active',
    phase: mode === CAMPAIGN_MODES.OWNING ? CAMPAIGN_PHASES.PAIRING : CAMPAIGN_PHASES.BETWEEN,
    matchCount: 0,
    matchLimit: mode === CAMPAIGN_MODES.OWNING ? matchLimit : null,
    nextGladiatorSeq: 1,
    players: [],
    gladiators: [],
    pairing: null,
    selection: null,
    bets: {odds: 1, mandatory: [], side: [], oddsOfferedBy: null},
    auction: null,
    currentMatch: null,
    lastMatch: null,
    lastHealing: null,
    lastExperience: [],
    winnerId: null,
    victory: null,
    log: [],
  };

  const rng = createSeededRng(seed);
  state.rngState = rng.getState();

  const resolvedPlayers = players ?? Array.from({length: count}, (_, index) => ({
    id: `p${index + 1}`,
      name: `Lanista ${index + 1}`,
    controller: playMode === 'solo' && index > 0 ? 'ai' : 'human',
  }));

  resolvedPlayers.forEach((entry, index) => {
    const player = {
      id: entry.id ?? `p${index + 1}`,
      name: entry.name ?? `Lanista ${index + 1}`,
      controller: entry.controller === 'ai' ? 'ai' : 'human',
      sesterces: mode === CAMPAIGN_MODES.OWNING ? campaign.ownership.startingSesterces : 0,
      victories: 0,
      gladiatorId: null,
      eliminated: false,
    };
    state.players.push(player);
    const stableSize = mode === CAMPAIGN_MODES.OWNING ? campaign.ownership.startingStable : 1;
    for (let slot = 0; slot < stableSize; slot += 1) {
      const gladiator = generateCampaignGladiator(state, {
        ownerId: player.id,
        name: slot === 0 && entry.gladiatorName ? entry.gladiatorName : undefined,
        advancedGame: state.advancedGame,
      });
      state.gladiators.push(gladiator);
      if (slot === 0) {
        player.gladiatorId = gladiator.id;
      }
    }
  });

  if (mode === CAMPAIGN_MODES.EXPERIENCE && playMode === 'solo') {
    const opponentOwner = {
      id: 'p-ai',
      name: 'Arena Master',
      controller: 'ai',
      sesterces: 0,
      victories: 0,
      gladiatorId: null,
      eliminated: false,
    };
    state.players.push(opponentOwner);
    const foe = generateCampaignGladiator(state, {ownerId: opponentOwner.id, advancedGame: state.advancedGame});
    state.gladiators.push(foe);
    opponentOwner.gladiatorId = foe.id;
  }

  pushLog(state, {type: 'campaignCreated', mode, seed, playerCount: state.players.length});
  return state;
};

const rollPairingTotals = (state) => {
  const rng = rngFromState(state);
  const owners = activePlayers(state);
  let rolls = owners.map((player) => {
    const dice = rollDice(3, rng);
    return {playerId: player.id, dice, total: dice[0] + dice[1] + dice[2]};
  });
  let guard = 0;
  while (guard < 20) {
    const sorted = [...rolls].sort((left, right) => right.total - left.total);
    if (sorted.length < 2 || sorted[0].total !== sorted[1].total) {
      if (sorted.length < 3 || sorted[1].total !== sorted[2].total) {
        break;
      }
    }
    rolls = rolls.map((entry) => {
      const dice = rollDice(3, rng);
      return {playerId: entry.playerId, dice, total: dice[0] + dice[1] + dice[2]};
    });
    guard += 1;
  }
  rememberRng(state, rng);
  const ranked = [...rolls].sort((left, right) => right.total - left.total);
  return {
    rolls,
    firstOwnerId: ranked[0].playerId,
    secondOwnerId: ranked[1].playerId,
  };
};

export const rollCampaignPairing = (state) => {
  const next = clone(state);
  if (next.mode !== CAMPAIGN_MODES.OWNING) {
    throw new Error('Pairing dice are used in the Owning Gladiators campaign.');
  }
  if (next.status === 'ended') {
    throw new Error('The campaign is over.');
  }
  if (activePlayers(next).length < 2) {
    checkOwningVictory(next);
    return next;
  }
  next.pairing = rollPairingTotals(next);
  next.selection = {
    firstOwnerId: next.pairing.firstOwnerId,
    secondOwnerId: next.pairing.secondOwnerId,
    firstGladiatorId: null,
    secondGladiatorId: null,
    firstArmament: null,
    secondArmament: null,
  };
  next.phase = CAMPAIGN_PHASES.SELECT;
  pushLog(next, {type: 'pairingRolled', ...next.pairing, rule: '22.3'});
  return next;
};

export const selectCampaignFighter = (state, ownerId, gladiatorId) => {
  const next = clone(state);
  const gladiator = findGladiator(next, gladiatorId);
  if (!next.selection || (ownerId !== next.selection.firstOwnerId && ownerId !== next.selection.secondOwnerId)) {
    throw new Error('That owner is not paired for this match.');
  }
  if (!gladiator || gladiator.ownerId !== ownerId || !isEligibleGladiator(gladiator)) {
    throw new Error('Select an eligible gladiator from that stable.');
  }
  if (ownerId === next.selection.firstOwnerId) {
    next.selection.firstGladiatorId = gladiatorId;
  } else {
    if (!next.selection.firstGladiatorId || !next.selection.firstArmament) {
      throw new Error('The highest roller chooses a gladiator and armament first (22.3).');
    }
    next.selection.secondGladiatorId = gladiatorId;
  }
  return next;
};

const refusedArmament = (firstArmament) => (firstArmament === 'trident' ? 'sword' : 'trident');

export const chooseCampaignArmament = (state, ownerId, armament) => {
  const next = clone(state);
  if (!next.selection) {
    throw new Error('No pairing is waiting for armament.');
  }
  if (armament !== 'trident' && armament !== 'sword') {
    throw new Error('Armament must be trident or sword.');
  }
  if (ownerId === next.selection.firstOwnerId) {
    if (!next.selection.firstGladiatorId) {
      throw new Error('Choose a gladiator before armament.');
    }
    next.selection.firstArmament = armament;
    return next;
  }
  if (ownerId !== next.selection.secondOwnerId) {
    throw new Error('That owner is not paired for this match.');
  }
  if (!next.selection.firstArmament) {
    throw new Error('The highest roller chooses armament first (22.3).');
  }
  if (!next.selection.secondGladiatorId) {
    throw new Error('Choose a gladiator before armament.');
  }
  const allowed = new Set([refusedArmament(next.selection.firstArmament), 'sword']);
  if (!allowed.has(armament)) {
    throw new Error('The second owner must take the refused armament or the short sword (22.3).');
  }
  if (next.selection.firstArmament === 'trident' && armament === 'trident') {
    throw new Error('A Retiarius should never face another Retiarius (22.3).');
  }
  next.selection.secondArmament = armament;
  next.phase = CAMPAIGN_PHASES.BETTING;
  next.bets = {odds: 1, mandatory: [], side: [], oddsOfferedBy: null};
  return next;
};

export const offerCampaignOdds = (state, ownerId, odds) => {
  const next = clone(state);
  if (next.phase !== CAMPAIGN_PHASES.BETTING && next.phase !== CAMPAIGN_PHASES.SELECT) {
    throw new Error('Odds are offered before the match.');
  }
  minimumBetForOdds(odds);
  next.bets = next.bets ?? {odds: 1, mandatory: [], side: [], oddsOfferedBy: null};
  if (odds > (next.bets.odds ?? 1)) {
    next.bets.odds = odds;
    next.bets.oddsOfferedBy = ownerId;
    next.bets.mandatory = [];
  }
  const paired = [next.selection?.firstOwnerId, next.selection?.secondOwnerId].filter(Boolean);
  paired.forEach((pairedId) => {
    if (pairedId === ownerId) {
      return;
    }
    const opponent = findPlayer(next, pairedId);
    const required = forcedBetForOwner(next, pairedId) + sideBetLiability(next, pairedId);
    if (opponent && !opponent.eliminated && opponent.sesterces < required) {
      opponent.eliminated = true;
      pushLog(next, {
        type: 'ownerEliminated',
        playerId: opponent.id,
        reason: 'cannotBackWagers',
        rule: '22.6',
      });
    }
  });
  if (next.mode === CAMPAIGN_MODES.OWNING) {
    checkOwningVictory(next);
  }
  return cancelPairingIfPairedOwnerEliminated(next);
};

const cancelPairingIfPairedOwnerEliminated = (state) => {
  const pairedIds = [state.selection?.firstOwnerId, state.selection?.secondOwnerId].filter(Boolean);
  const pairedEliminated = pairedIds.some((ownerId) => findPlayer(state, ownerId)?.eliminated);
  if (!pairedEliminated) {
    return state;
  }
  // Printed rules do not cover a paired owner leaving during betting.
  // Implementation decision: void the pairing and its wagers without charging anyone.
  state.bets = {odds: 1, mandatory: [], side: [], oddsOfferedBy: null};
  state.selection = null;
  state.pairing = null;
  if (state.status === 'ended') {
    return state;
  }
  if (activePlayers(state).length >= 2) {
    state.phase = CAMPAIGN_PHASES.PAIRING;
    pushLog(state, {
      type: 'pairingCancelled',
      reason: 'ownerEliminated',
      rule: '22.3 / 22.6',
    });
  }
  return state;
};

const forcedBetForOwner = (state, ownerId) => {
  const odds = state.bets?.odds ?? 1;
  const offeredBy = state.bets?.oddsOfferedBy;
  if (!offeredBy || offeredBy === ownerId || odds <= 1) {
    return campaign.ownership.minimumBet;
  }
  return minimumBetForOdds(odds);
};

const sideBetLiability = (state, playerId) =>
  (state.bets?.side ?? []).reduce((sum, bet) => {
    if (bet.backerId === playerId) {
      return sum + bet.amount;
    }
    if (bet.layerId === playerId) {
      return sum + bet.amount * (bet.odds ?? 1);
    }
    return sum;
  }, 0);

const stakeForOwner = (state, ownerId) => {
  const odds = state.bets?.odds ?? 1;
  const offeredBy = state.bets?.oddsOfferedBy;
  if (offeredBy === ownerId && odds > 1) {
    return campaign.ownership.minimumBet;
  }
  return forcedBetForOwner(state, ownerId);
};

export const placeMandatoryBet = (state, ownerId, amount = null) => {
  const next = clone(state);
  const player = findPlayer(next, ownerId);
  if (!player || player.eliminated) {
    throw new Error('That owner cannot bet.');
  }
  const required = stakeForOwner(next, ownerId);
  const wager = amount == null ? required : Number(amount);
  if (wager < required) {
    throw new Error(`Mandatory wager is at least ${required} sesterces (22.5).`);
  }
  if (player.sesterces < wager + sideBetLiability(next, ownerId)) {
    throw new Error('Not enough sesterces to back the mandatory wager.');
  }
  next.bets.mandatory = [
    ...(next.bets.mandatory ?? []).filter((bet) => bet.ownerId !== ownerId),
    {ownerId, amount: wager, required},
  ];
  return next;
};

export const placeSideBet = (state, {
  backerId,
  layerId,
  gladiatorId,
  amount,
  odds = 1,
}) => {
  const next = clone(state);
  const backer = findPlayer(next, backerId);
  const layer = findPlayer(next, layerId);
  if (!backer || !layer || backerId === layerId) {
    throw new Error('A side bet needs two different owners.');
  }
  if (backer.eliminated || layer.eliminated) {
    throw new Error('Eliminated owners cannot place or take part in side bets (22.6).');
  }
  if (amount < 1) {
    throw new Error('Side bets must be at least 1 sesterce.');
  }
  const numericOdds = Number(odds);
  if (!Number.isFinite(numericOdds) || numericOdds <= 0) {
    throw new Error('Side-bet odds must be a finite number greater than zero.');
  }
  odds = numericOdds;
  const reservedFor = (playerId) => {
    const mandatory = (next.bets?.mandatory ?? []).find((bet) => bet.ownerId === playerId);
    const paired = [next.selection?.firstOwnerId, next.selection?.secondOwnerId].includes(playerId);
    const stake = mandatory?.amount ?? (paired ? stakeForOwner(next, playerId) : 0);
    return stake + sideBetLiability(next, playerId);
  };
  if (
    backer.sesterces < reservedFor(backerId) + amount
    || layer.sesterces < reservedFor(layerId) + amount * odds
  ) {
    throw new Error('A side bet cannot exceed either owner\'s remaining treasury.');
  }
  next.bets.side = [...(next.bets.side ?? []), {backerId, layerId, gladiatorId, amount, odds}];
  pushLog(next, {type: 'sideBetPlaced', backerId, layerId, gladiatorId, amount, odds, rule: '22.5'});
  return next;
};

const typeForArmament = (gladiator, armament) => {
  if (armament === 'trident') {
    return 'retiarius';
  }
  return gladiator.type === 'retiarius' ? 'medium' : gladiator.type;
};

const matchEntrant = (gladiator, {
  playerId,
  controller,
  armament,
  matchId,
}) => ({
  id: matchId,
  campaignId: gladiator.id,
  playerId,
  name: gladiator.name,
  type: typeForArmament(gladiator, armament ?? (gladiator.type === 'retiarius' ? 'trident' : 'sword')),
  controller,
  overrides: {
    armorRoll: gladiator.armorRoll,
    characteristics: {...gladiator.characteristics},
  },
});

export const prepareCampaignMatch = (state) => {
  let next = clone(state);
  if (next.status === 'ended') {
    throw new Error('The campaign is over.');
  }

  if (next.mode === CAMPAIGN_MODES.EXPERIENCE) {
    next.players.forEach((player) => replaceFallenExperienceGladiator(next, player));
    const fighters = next.players
      .map((player) => findGladiator(next, player.gladiatorId))
      .filter(Boolean);
    fighters.forEach((gladiator) => {
      if (gladiator.pendingHealing) {
        next = healGladiator(next, gladiator.id);
      }
    });
    const refreshed = fighters.map((gladiator) => findGladiator(next, gladiator.id));
    next.currentMatch = {
      mapping: {g1: refreshed[0].id, g2: refreshed[1].id},
      options: {
        seed: (next.seed + next.matchCount + 1) >>> 0,
        playMode: next.playMode === 'solo' ? 'solo' : 'hotseat',
        advancedGame: next.advancedGame,
        gladiators: [
          matchEntrant(refreshed[0], {
            playerId: 'p1',
            controller: next.players[0].controller,
            matchId: 'g1',
          }),
          matchEntrant(refreshed[1], {
            playerId: 'p2',
            controller: next.players[1].controller,
            matchId: 'g2',
          }),
        ],
      },
    };
    next.phase = CAMPAIGN_PHASES.MATCH;
    return next;
  }

  if (!next.selection?.firstGladiatorId || !next.selection?.secondGladiatorId
    || !next.selection?.firstArmament || !next.selection?.secondArmament) {
    throw new Error('Finish pairing, selection, and armament before the match.');
  }
  const first = findGladiator(next, next.selection.firstGladiatorId);
  const second = findGladiator(next, next.selection.secondGladiatorId);
  [first, second].forEach((gladiator) => {
    if (gladiator.pendingHealing) {
      next = healGladiator(next, gladiator.id);
    }
  });
  const firstReady = findGladiator(next, first.id);
  const secondReady = findGladiator(next, second.id);
  const firstOwner = findPlayer(next, next.selection.firstOwnerId);
  const secondOwner = findPlayer(next, next.selection.secondOwnerId);
  const mandatory = next.bets?.mandatory ?? [];
  [firstOwner, secondOwner].forEach((owner) => {
    if (!mandatory.some((bet) => bet.ownerId === owner.id)) {
      throw new Error(`${owner.name} must place the mandatory wager (22.5).`);
    }
  });

  next.currentMatch = {
    mapping: {g1: firstReady.id, g2: secondReady.id},
    ownerByMatchId: {g1: firstOwner.id, g2: secondOwner.id},
    options: {
      seed: (next.seed + next.matchCount + 1) >>> 0,
      playMode: 'hotseat',
      advancedGame: true,
      gladiators: [
        matchEntrant(firstReady, {
          playerId: 'p1',
          controller: firstOwner.controller,
          armament: next.selection.firstArmament,
          matchId: 'g1',
        }),
        matchEntrant(secondReady, {
          playerId: 'p2',
          controller: secondOwner.controller,
          armament: next.selection.secondArmament,
          matchId: 'g2',
        }),
      ],
    },
  };
  next.phase = CAMPAIGN_PHASES.MATCH;
  return next;
};

const fighterWonMatch = (match, fighter) => {
  if (!fighter) {
    return false;
  }
  if (match.victory?.draw) {
    return false;
  }
  return match.winnerId === fighter.id || match.victory?.winnerId === fighter.id;
};

export const applyCampaignMatchResult = (state, match) => {
  let next = clone(state);
  if (!match || match.status !== 'ended') {
    throw new Error('Campaign results need a finished arena match.');
  }
  const mapping = next.currentMatch?.mapping ?? {};
  const fighters = match.gladiators ?? [];
  const lostGladiatorIds = [];
  const experienceAwards = [];

  fighters.forEach((fighter) => {
    const campaignId = mapping[fighter.id] ?? fighter.campaignId ?? fighter.id;
    const campaignGladiator = findGladiator(next, campaignId);
    if (!campaignGladiator) {
      return;
    }
    const award = experienceForFighter(match, fighter.id);
    experienceAwards.push({gladiatorId: campaignGladiator.id, ...award});
    if (award.survived) {
      campaignGladiator.experience += award.total;
    }
    recordMatchWounds(campaignGladiator, fighter);
    campaignGladiator.matchesFought += 1;
    campaignGladiator.mortal = Boolean(fighter.mortal);

    const won = fighterWonMatch(match, fighter);
    const owner = findPlayer(next, campaignGladiator.ownerId);
    if (won && owner && owner.id !== 'p-ai') {
      campaignGladiator.victories += 1;
      owner.victories = campaignGladiator.victories;
      owner.gladiatorId = campaignGladiator.id;
    }

    const survived = gladiatorSurvivedMatch(fighter);
    if (won && campaignGladiator.victories >= campaign.ownership.victoriesToWin) {
      awardChampionBonus(next, campaignGladiator);
      lostGladiatorIds.push(campaignGladiator.id);
    } else if (!survived) {
      killCampaignGladiator(campaignGladiator, fighter.mortal ? 'mortal' : 'dead');
      lostGladiatorIds.push(campaignGladiator.id);
    }
  });

  next.lastExperience = experienceAwards;
  next.matchCount += 1;
  next.lastMatch = {
    winnerMatchId: match.winnerId ?? match.victory?.winnerId ?? null,
    lostGladiatorIds,
    turn: match.turn,
  };

  if (next.mode === CAMPAIGN_MODES.OWNING) {
    const winnerMatchId = next.lastMatch.winnerMatchId;
    const winnerOwnerId = next.currentMatch?.ownerByMatchId?.[winnerMatchId] ?? null;
    const winningCampaignId = mapping[winnerMatchId];
    if (winnerOwnerId) {
      settleMandatoryBets(next, winnerOwnerId);
    }
    if (winningCampaignId) {
      settleSideBets(next, winningCampaignId);
    }
  }

  if (next.mode === CAMPAIGN_MODES.EXPERIENCE) {
    checkExperienceVictory(next);
    if (next.status !== 'ended') {
      next.players.forEach((player) => {
        if (player.id === 'p-ai') {
          const aiGlad = findGladiator(next, player.gladiatorId);
          if (!aiGlad || !isEligibleGladiator(aiGlad)) {
            const foe = generateCampaignGladiator(next, {ownerId: player.id, advancedGame: next.advancedGame});
            next.gladiators.push(foe);
            player.gladiatorId = foe.id;
          }
          return;
        }
        replaceFallenExperienceGladiator(next, player);
      });
      next.phase = CAMPAIGN_PHASES.BETWEEN;
    }
  } else {
    beginAuctionIfNeeded(next);
    if (next.phase !== CAMPAIGN_PHASES.AUCTION) {
      checkOwningVictory(next);
      if (next.status !== 'ended') {
        next.phase = CAMPAIGN_PHASES.PAIRING;
        next.pairing = null;
        next.selection = null;
        next.bets = {odds: 1, mandatory: [], side: [], oddsOfferedBy: null};
      }
    }
  }

  next.currentMatch = null;
  pushLog(next, {type: 'matchApplied', matchCount: next.matchCount, experienceAwards});
  return next;
};

export const bidOnAuctionLot = (state, ownerId, lotId, amount) => {
  const next = clone(state);
  if (!next.auction?.open) {
    throw new Error('There is no open replacement auction.');
  }
  const lot = next.auction.lots.find((entry) => entry.id === lotId);
  const player = findPlayer(next, ownerId);
  if (!lot || !player || player.eliminated) {
    throw new Error('That auction bid is not legal.');
  }
  const committedElsewhere = next.auction.lots
    .filter((entry) => entry.id !== lotId)
    .reduce((sum, entry) => sum + (Number(entry.bids?.[ownerId]) || 0), 0);
  if (amount < 1 || player.sesterces < amount + committedElsewhere) {
    throw new Error('Bid must be positive and within the treasury.');
  }
  lot.bids[ownerId] = amount;
  return next;
};

export const submitAuctionBids = (state, bids = []) => {
  let next = state;
  (bids ?? []).forEach((bid) => {
    next = bidOnAuctionLot(next, bid.ownerId, bid.lotId, bid.amount);
  });
  return next;
};

export const resolveCampaignAuction = (state) => {
  const next = clone(state);
  if (!next.auction?.open) {
    return next;
  }
  next.auction.lots.forEach((lot) => {
    const ranked = Object.entries(lot.bids)
      .map(([ownerId, amount]) => ({ownerId, amount}))
      .sort((left, right) => right.amount - left.amount || left.ownerId.localeCompare(right.ownerId));
    const winner = ranked.find((entry) => {
      const bidder = findPlayer(next, entry.ownerId);
      return bidder && !bidder.eliminated && bidder.sesterces >= entry.amount;
    });
    if (!winner) {
      return;
    }
    const player = findPlayer(next, winner.ownerId);
    player.sesterces -= winner.amount;
    lot.soldTo = winner.ownerId;
    lot.price = winner.amount;
    const bought = {...lot.gladiator, ownerId: winner.ownerId};
    next.gladiators.push(bought);
    pushLog(next, {
      type: 'gladiatorBought',
      ownerId: winner.ownerId,
      gladiatorId: bought.id,
      price: winner.amount,
      rule: '22.4',
    });
  });
  next.auction.open = false;
  checkOwningVictory(next);
  if (next.status !== 'ended') {
    next.phase = CAMPAIGN_PHASES.PAIRING;
    next.pairing = null;
    next.selection = null;
    next.bets = {odds: 1, mandatory: [], side: [], oddsOfferedBy: null};
  }
  return next;
};

export const campaignMatchOptions = (state) => {
  if (!state.currentMatch?.options) {
    throw new Error('Prepare the campaign match first.');
  }
  return clone(state.currentMatch.options);
};

export const serializeCampaign = (state) => JSON.stringify(state);

export const deserializeCampaign = (payload) => {
  const state = typeof payload === 'string' ? JSON.parse(payload) : payload;
  if (!state || typeof state !== 'object') {
    throw new Error('Campaign state must be an object');
  }
  if (state.version !== CAMPAIGN_VERSION) {
    throw new Error(`Unsupported campaign state version: ${state.version}`);
  }
  if (!Array.isArray(state.players) || !Array.isArray(state.gladiators)) {
    throw new Error('Campaign state is missing players or gladiators');
  }
  return state;
};

export const reduceCampaign = (state, action) => {
  if (!action || typeof action.type !== 'string') {
    throw new Error('Campaign action must include a type');
  }
  switch (action.type) {
    case 'START_CAMPAIGN':
      return createCampaign(action.payload ?? {});
    case 'SPEND_EXPERIENCE':
      return spendExperience(state, action.payload?.gladiatorId, action.payload?.purchase);
    case 'HEAL_GLADIATOR':
      return healGladiator(state, action.payload?.gladiatorId);
    case 'HEAL_PENDING':
      return healPendingGladiators(state, action.payload?.gladiatorIds ?? null);
    case 'ROLL_PAIRING':
      return rollCampaignPairing(state);
    case 'SELECT_FIGHTER':
      return selectCampaignFighter(state, action.payload?.ownerId, action.payload?.gladiatorId);
    case 'CHOOSE_ARMAMENT':
      return chooseCampaignArmament(state, action.payload?.ownerId, action.payload?.armament);
    case 'OFFER_ODDS':
      return offerCampaignOdds(state, action.payload?.ownerId, action.payload?.odds);
    case 'PLACE_MANDATORY_BET':
      return placeMandatoryBet(state, action.payload?.ownerId, action.payload?.amount ?? null);
    case 'PLACE_SIDE_BET':
      return placeSideBet(state, action.payload ?? {});
    case 'PREPARE_MATCH':
      return prepareCampaignMatch(state);
    case 'APPLY_MATCH_RESULT':
      return applyCampaignMatchResult(state, action.payload?.match ?? action.payload);
    case 'BID_AUCTION':
      return bidOnAuctionLot(
        state,
        action.payload?.ownerId,
        action.payload?.lotId,
        action.payload?.amount,
      );
    case 'RESOLVE_AUCTION':
      return resolveCampaignAuction(state);
    case 'REPLACE_CAMPAIGN':
      return clone(action.payload);
    default:
      throw new Error(`Unknown campaign action type: ${action.type}`);
  }
};

export const eligibleGladiatorsFor = (state, ownerId) => livingStable(state, ownerId);

export const campaignPurchaseCatalog = () => PURCHASE_KEYS.map((key) => ({
  key,
  cost: purchaseCost(key),
}));
