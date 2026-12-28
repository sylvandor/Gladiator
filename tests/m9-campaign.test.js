import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {
  applyCampaignMatchResult,
  applyWounds,
  baseExperience,
  beginMomentOfTruth,
  bidOnAuctionLot,
  campaignMatchOptions,
  chooseCampaignArmament,
  createCampaign,
  createMatch,
  deserializeCampaign,
  experienceForFighter,
  healGladiator,
  healingAmountFailed,
  isEligibleGladiator,
  killBonusForTurn,
  minimumBetForOdds,
  offerCampaignOdds,
  placeMandatoryBet,
  placeSideBet,
  prepareCampaignMatch,
  reduceCampaign,
  resolveCampaignAuction,
  resolveCriticalHit,
  resolveWoundCheck,
  rollCampaignPairing,
  selectCampaignFighter,
  serializeCampaign,
  spendExperience,
} from '../src/engine/index.js';
import {createSeededRng, rollDice} from '../src/engine/rng.js';
import {renderCampaignView} from '../src/ui/campaignView.js';

const finishedMatch = ({
  winnerId = 'g1',
  turn = 1,
  fighters,
  missus = [],
} = {}) => ({
  status: 'ended',
  turn,
  winnerId,
  missusHistory: missus,
  victory: {
    winnerId,
    draw: !winnerId,
    missus,
  },
  gladiators: fighters,
});

const fighter = (overrides = {}) => ({
  id: 'g1',
  alive: true,
  mortal: false,
  leftArena: false,
  missus: null,
  wounds: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
  woundHits: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
  campaignKill: null,
  cfAllocatedAttack: 9,
  cfAllocatedDefense: 3,
  netCfSpentMatch: 0,
  ...overrides,
});

describe('M9 Campaign Game — 1981 sections 21 and 22', () => {
  it('computes base experience as floor((attack-defense)/3) and never negative', () => {
    expect(baseExperience(9, 3)).toBe(2);
    expect(baseExperience(8, 3)).toBe(1);
    expect(baseExperience(3, 9)).toBe(0);
    expect(baseExperience(0, 0)).toBe(0);
  });

  it('awards printed Missus, kill, and slow/fast turn bonuses to survivors only', () => {
    const spared = experienceForFighter(finishedMatch({
      winnerId: 'g2',
      fighters: [
        fighter({id: 'g1', missus: 'spared', leftArena: true, cfAllocatedAttack: 12, cfAllocatedDefense: 3}),
        fighter({id: 'g2', cfAllocatedAttack: 15, cfAllocatedDefense: 6}),
      ],
      missus: [{loserId: 'g1', winnerId: 'g2', spared: true, result: 'Up'}],
    }), 'g1');
    expect(spared.survived).toBe(true);
    expect(spared.base).toBe(3);
    expect(spared.bonuses).toEqual([
      {rule: '21.21', label: 'Missus', points: 5},
    ]);
    expect(spared.total).toBe(8);

    const victorMissus = experienceForFighter(finishedMatch({
      winnerId: 'g2',
      fighters: [
        fighter({id: 'g1', missus: 'spared', leftArena: true}),
        fighter({id: 'g2', cfAllocatedAttack: 15, cfAllocatedDefense: 6}),
      ],
      missus: [{loserId: 'g1', winnerId: 'g2', spared: true, result: 'Up'}],
    }), 'g2');
    expect(victorMissus.bonuses.map((bonus) => bonus.rule)).toEqual(['21.23']);
    expect(victorMissus.total).toBe(3 + 15);

    const slowKill = experienceForFighter(finishedMatch({
      winnerId: 'g1',
      turn: 2,
      fighters: [
        fighter({id: 'g1', cfAllocatedAttack: 18, cfAllocatedDefense: 3}),
        fighter({
          id: 'g2',
          alive: false,
          campaignKill: {area: 2, turn: 2, hits: 3, kind: 'slow'},
        }),
      ],
    }), 'g1');
    expect(slowKill.bonuses).toEqual([
      {rule: '21.22', label: 'Kill', points: 10},
      {rule: '21.24', label: 'Slow kill', points: 15, turn: 2},
    ]);
    expect(slowKill.total).toBe(5 + 10 + 15);

    const fastKill = experienceForFighter(finishedMatch({
      winnerId: 'g1',
      turn: 1,
      fighters: [
        fighter({id: 'g1', cfAllocatedAttack: 6, cfAllocatedDefense: 0}),
        fighter({
          id: 'g2',
          alive: false,
          campaignKill: {area: 1, turn: 1, hits: 1, kind: 'fast'},
        }),
      ],
    }), 'g1');
    expect(fastKill.total).toBe(2 + 10 + 12);

    const dead = experienceForFighter(finishedMatch({
      winnerId: 'g1',
      fighters: [
        fighter({id: 'g1'}),
        fighter({id: 'g2', alive: false, mortal: true, cfAllocatedAttack: 20, cfAllocatedDefense: 0}),
      ],
    }), 'g2');
    expect(dead).toMatchObject({total: 0, survived: false});
  });

  it('uses the printed 21.24 and 21.25 turn tables, including zero after turn 4', () => {
    expect(killBonusForTurn('slow', 1)).toBe(20);
    expect(killBonusForTurn('slow', 4)).toBe(5);
    expect(killBonusForTurn('slow', 5)).toBe(0);
    expect(killBonusForTurn('fast', 1)).toBe(12);
    expect(killBonusForTurn('fast', 3)).toBe(6);
    expect(killBonusForTurn('fast', 5)).toBe(0);
  });

  it('records a fast kill when the first wounding attack fills a body area', () => {
    const match = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 4}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 4}}},
      ],
    });
    applyWounds(match, match.gladiators[1], 2, 4);
    expect(match.gladiators[1].alive).toBe(false);
    expect(match.gladiators[1].campaignKill).toMatchObject({area: 2, hits: 1, kind: 'fast'});
  });

  it('records a slow kill when two wounding attacks eliminate the same area', () => {
    const match = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 4}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 4}}},
      ],
    });
    applyWounds(match, match.gladiators[1], 2, 2);
    applyWounds(match, match.gladiators[1], 2, 2);
    expect(match.gladiators[1].campaignKill).toMatchObject({area: 2, hits: 2, kind: 'slow'});
  });

  it('lets a survivor buy 1981 improvements and carries them into the next arena match', () => {
    let campaign = createCampaign({seed: 21, mode: 'experience', playerCount: 2});
    const hero = campaign.gladiators.find((entry) => entry.ownerId === 'p1');
    hero.experience = 195;
    hero.characteristics = {tr: 8, st: 2, ag: 3, con: 4, w: 12};
    campaign = spendExperience(campaign, hero.id, 'training');
    campaign = spendExperience(campaign, hero.id, 'agility');
    campaign = spendExperience(campaign, hero.id, 'strength');
    campaign = spendExperience(campaign, hero.id, 'constitution');
    campaign = spendExperience(campaign, hero.id, 'woundFactors');
    const improved = campaign.gladiators.find((entry) => entry.id === hero.id);
    expect(improved.experience).toBe(0);
    expect(improved.characteristics).toEqual({tr: 9, st: 3, ag: 4, con: 5, w: 13});
    expect(improved.cf).toBe(16);
    expect(improved.nf).toBe(13);

    const prepared = prepareCampaignMatch(campaign);
    const options = campaignMatchOptions(prepared);
    const arena = createMatch(options);
    const persistent = arena.gladiators.find((entry) => entry.name === improved.name);
    expect(persistent.characteristics).toEqual({tr: 9, st: 3, ag: 4, con: 5, w: 13});
    expect(persistent.cf.max).toBe(16);
    expect(persistent.woundCapacity).toBe(13);
  });

  it('refuses a purchase the gladiator cannot afford', () => {
    const campaign = createCampaign({seed: 7, mode: 'experience', playerCount: 2});
    const hero = campaign.gladiators[0];
    hero.experience = 24;
    expect(() => spendExperience(campaign, hero.id, 'training')).toThrow(/25 experience/);
  });

  it('fails healing on a result of 1 or less and deducts 2 minus the result', () => {
    expect(healingAmountFailed(1)).toBe(1);
    expect(healingAmountFailed(0)).toBe(2);
    expect(healingAmountFailed(-3)).toBe(5);
    expect(healingAmountFailed(2)).toBe(0);

    let campaign = createCampaign({seed: 1981, mode: 'experience', playerCount: 2});
    const hero = campaign.gladiators.find((entry) => entry.ownerId === 'p1');
    hero.characteristics = {tr: 8, st: 2, ag: 3, con: 4, w: 12};
    hero.lastMatchWounds = {1: 11, 2: 0, 3: 0, 4: 0, 5: 0};
    hero.pendingHealing = true;
    campaign.rngState = 1981;
    const rng = createSeededRng(1981);
    const dice = rollDice(2, rng);
    const result = dice[0] + dice[1] - 11;
    campaign = healGladiator(campaign, hero.id);
    const healed = campaign.gladiators.find((entry) => entry.id === hero.id);
    if (result <= 1) {
      expect(healed.characteristics.con).toBe(4 - (2 - result));
    } else {
      expect(healed.characteristics.con).toBe(4);
    }
    expect(healed.pendingHealing).toBe(false);
    expect(campaign.lastHealing.results[0]).toMatchObject({
      area: 1,
      woundsHealed: 11,
      result,
    });
  });

  it('applies chest, groin, arm, and leg healing losses to W, ST, and AG', () => {
    let campaign = createCampaign({seed: 44, mode: 'experience', playerCount: 2});
    const hero = campaign.gladiators[0];
    hero.characteristics = {tr: 10, st: 4, ag: 3, con: 5, w: 12};
    hero.lastMatchWounds = {1: 0, 2: 12, 3: 12, 4: 12, 5: 12};
    hero.pendingHealing = true;
    campaign.rngState = 9;
    const rng = createSeededRng(9);
    const expected = {w: 12, st: 4, ag: 3};
    [2, 3, 4, 5].forEach((area) => {
      const dice = rollDice(2, rng);
      const result = dice[0] + dice[1] - 12;
      const failed = healingAmountFailed(result);
      if (area === 2 || area === 3) {
        expected.w -= failed;
      } else if (area === 4) {
        expected.st -= failed;
      } else {
        expected.ag -= failed;
      }
    });
    campaign = healGladiator(campaign, hero.id);
    const healed = campaign.gladiators.find((entry) => entry.id === hero.id);
    expect(healed.characteristics.w).toBe(expected.w);
    expect(healed.characteristics.st).toBe(expected.st);
    expect(healed.characteristics.ag).toBe(expected.ag);
  });

  it('marks mortal and dead gladiators ineligible and replaces a fallen experience character', () => {
    let campaign = createCampaign({seed: 11, mode: 'experience', playerCount: 2});
    const firstId = campaign.players[0].gladiatorId;
    const prepared = prepareCampaignMatch(campaign);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: 'g2',
      fighters: [
        fighter({id: 'g1', alive: false, mortal: true, wounds: {1: 2, 2: 0, 3: 0, 4: 0, 5: 0}}),
        fighter({id: 'g2', cfAllocatedAttack: 12, cfAllocatedDefense: 0}),
      ],
    }));
    const fallen = campaign.gladiators.find((entry) => entry.id === firstId);
    expect(fallen.dead).toBe(true);
    expect(isEligibleGladiator(fallen)).toBe(false);
    expect(campaign.players[0].gladiatorId).not.toBe(firstId);
    expect(campaign.players[0].victories).toBe(0);
    const replacement = campaign.gladiators.find((entry) => entry.id === campaign.players[0].gladiatorId);
    expect(isEligibleGladiator(replacement)).toBe(true);
    expect(replacement.experience).toBe(0);
  });

  it('runs a multi-match experience campaign and awards victory at ten wins with the same character', () => {
    let campaign = createCampaign({seed: 1981, mode: 'experience', playerCount: 2});
    const championId = campaign.players[0].gladiatorId;
    for (let win = 1; win <= 10; win += 1) {
      const prepared = prepareCampaignMatch(campaign);
      const hero = prepared.gladiators.find((entry) => entry.id === championId);
      campaign = applyCampaignMatchResult(prepared, finishedMatch({
        winnerId: 'g1',
        turn: 3,
        fighters: [
          fighter({
            id: 'g1',
            cfAllocatedAttack: 9,
            cfAllocatedDefense: 0,
            wounds: {1: 0, 2: 1, 3: 0, 4: 0, 5: 0},
          }),
          fighter({
            id: 'g2',
            alive: false,
            campaignKill: {area: 5, turn: 3, hits: 2, kind: 'slow'},
          }),
        ],
      }));
      const current = campaign.gladiators.find((entry) => entry.id === championId);
      expect(current.victories).toBe(win);
      if (win < 10) {
        expect(campaign.status).toBe('active');
        expect(current.experience).toBeGreaterThan(0);
        expect(hero.id).toBe(championId);
      }
    }
    expect(campaign.status).toBe('ended');
    expect(campaign.victory).toMatchObject({
      winnerId: 'p1',
      reason: 'tenVictories',
      rule: '21.6',
    });
    expect(campaign.gladiators.find((entry) => entry.id === championId).freed).toBe(true);
  });

  it('still awards the tenth victory when the champion takes a mortal wound', () => {
    let campaign = createCampaign({seed: 5, mode: 'experience', playerCount: 2});
    const championId = campaign.players[0].gladiatorId;
    campaign.gladiators.find((entry) => entry.id === championId).victories = 9;
    campaign.players[0].victories = 9;
    const prepared = prepareCampaignMatch(campaign);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: 'g1',
      fighters: [
        fighter({id: 'g1', alive: false, mortal: true}),
        fighter({id: 'g2', alive: false}),
      ],
    }));
    expect(campaign.status).toBe('ended');
    expect(campaign.victory.rule).toBe('21.6');
    expect(campaign.gladiators.find((entry) => entry.id === championId).freed).toBe(true);
  });

  it('starts an owning campaign with five gladiators and 10,000 sesterces', () => {
    const campaign = createCampaign({seed: 22, mode: 'owning', playerCount: 2});
    expect(campaign.players).toHaveLength(2);
    campaign.players.forEach((player) => {
      expect(player.sesterces).toBe(10000);
      expect(campaign.gladiators.filter((entry) => entry.ownerId === player.id)).toHaveLength(5);
    });
    expect(campaign.phase).toBe('pairing');
  });

  it('pairs the two highest 3d6 owners and enforces armament choice', () => {
    let campaign = createCampaign({seed: 1981, mode: 'owning', playerCount: 3});
    campaign = rollCampaignPairing(campaign);
    expect(campaign.pairing.rolls).toHaveLength(3);
    expect(campaign.selection.firstOwnerId).not.toBe(campaign.selection.secondOwnerId);
    const firstStable = campaign.gladiators.filter((entry) => entry.ownerId === campaign.selection.firstOwnerId);
    const secondStable = campaign.gladiators.filter((entry) => entry.ownerId === campaign.selection.secondOwnerId);
    campaign = selectCampaignFighter(campaign, campaign.selection.firstOwnerId, firstStable[0].id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.firstOwnerId, 'trident');
    expect(() => selectCampaignFighter(
      campaign,
      campaign.selection.secondOwnerId,
      firstStable[0].id,
    )).toThrow(/eligible gladiator/);
    campaign = selectCampaignFighter(campaign, campaign.selection.secondOwnerId, secondStable[0].id);
    expect(() => chooseCampaignArmament(campaign, campaign.selection.secondOwnerId, 'trident'))
      .toThrow(/Retiarius|refused armament|short sword/);
    campaign = chooseCampaignArmament(campaign, campaign.selection.secondOwnerId, 'sword');
    expect(campaign.phase).toBe('betting');
  });

  it('doubles the forced wager with better odds and pays the winner the loser stake', () => {
    expect(minimumBetForOdds(1)).toBe(100);
    expect(minimumBetForOdds(2)).toBe(200);
    expect(minimumBetForOdds(3)).toBe(400);
    expect(minimumBetForOdds(4)).toBe(800);
    expect(minimumBetForOdds(5)).toBe(1600);

    let campaign = createCampaign({seed: 8, mode: 'owning', playerCount: 2, matchLimit: 10});
    campaign = rollCampaignPairing(campaign);
    const first = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.firstOwnerId);
    const second = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.secondOwnerId);
    campaign = selectCampaignFighter(campaign, campaign.selection.firstOwnerId, first.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.firstOwnerId, 'sword');
    campaign = selectCampaignFighter(campaign, campaign.selection.secondOwnerId, second.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.secondOwnerId, 'sword');
    campaign = offerCampaignOdds(campaign, campaign.selection.secondOwnerId, 2);
    expect(() => placeMandatoryBet(campaign, campaign.selection.firstOwnerId, 100)).toThrow(/200/);
    campaign = placeMandatoryBet(campaign, campaign.selection.firstOwnerId);
    campaign = placeMandatoryBet(campaign, campaign.selection.secondOwnerId);
    const firstBet = campaign.bets.mandatory.find((bet) => bet.ownerId === campaign.selection.firstOwnerId);
    const secondBet = campaign.bets.mandatory.find((bet) => bet.ownerId === campaign.selection.secondOwnerId);
    expect(firstBet.amount).toBe(200);
    expect(secondBet.amount).toBe(100);
    campaign = offerCampaignOdds(campaign, campaign.selection.secondOwnerId, 3);
    expect(campaign.bets.mandatory).toEqual([]);
    campaign = placeMandatoryBet(campaign, campaign.selection.firstOwnerId);
    campaign = placeMandatoryBet(campaign, campaign.selection.secondOwnerId);
    expect(campaign.bets.mandatory.find((bet) => bet.ownerId === campaign.selection.firstOwnerId).amount).toBe(400);
    expect(campaign.bets.mandatory.find((bet) => bet.ownerId === campaign.selection.secondOwnerId).amount).toBe(100);

    const prepared = prepareCampaignMatch(campaign);
    const options = campaignMatchOptions(prepared);
    expect(options.advancedGame).toBe(true);
    expect(options.gladiators[0].overrides.characteristics).toEqual(first.characteristics);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: 'g1',
      fighters: [
        fighter({id: 'g1', cfAllocatedAttack: 6, cfAllocatedDefense: 0}),
        fighter({id: 'g2', alive: false}),
      ],
    }));
    const winner = campaign.players.find((player) => player.id === prepared.selection.firstOwnerId);
    const loser = campaign.players.find((player) => player.id === prepared.selection.secondOwnerId);
    expect(winner.sesterces).toBe(10000 + 100);
    expect(loser.sesterces).toBe(10000 - 100);
    expect(campaign.phase).toBe('auction');
  });

  it('settles unrestricted side bets and sells replacements to the highest bidder', () => {
    let campaign = createCampaign({seed: 3, mode: 'owning', playerCount: 3, matchLimit: 8});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const spectator = campaign.players.find((player) => player.id !== firstOwner && player.id !== secondOwner);
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'trident');
    campaign = placeMandatoryBet(campaign, firstOwner);
    campaign = placeMandatoryBet(campaign, secondOwner);
    campaign = placeSideBet(campaign, {
      backerId: spectator.id,
      layerId: firstOwner,
      gladiatorId: second.id,
      amount: 50,
      odds: 2,
    });
    const prepared = prepareCampaignMatch(campaign);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: 'g2',
      fighters: [
        fighter({id: 'g1', alive: false}),
        fighter({id: 'g2'}),
      ],
    }));
    const afterSide = campaign.players.find((player) => player.id === spectator.id);
    expect(afterSide.sesterces).toBe(10000 + 100);
    expect(campaign.auction.lots).toHaveLength(1);
    const lotId = campaign.auction.lots[0].id;
    campaign = bidOnAuctionLot(campaign, firstOwner, lotId, 400);
    campaign = bidOnAuctionLot(campaign, spectator.id, lotId, 750);
    campaign = resolveCampaignAuction(campaign);
    const buyer = campaign.players.find((player) => player.id === spectator.id);
    expect(buyer.sesterces).toBe(10000 + 100 - 750);
    expect(campaign.gladiators.some((entry) => entry.ownerId === spectator.id && entry.id === lotId)).toBe(true);
    expect(campaign.gladiators.filter((entry) => entry.ownerId === firstOwner && isEligibleGladiator(entry))).toHaveLength(4);
  });

  it('eliminates an owner who cannot back the mandatory wager and ends on most money after the match limit', () => {
    let campaign = createCampaign({seed: 12, mode: 'owning', playerCount: 2, matchLimit: 1});
    campaign.players[1].sesterces = 50;
    campaign = rollCampaignPairing(campaign);
    const first = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.firstOwnerId);
    const second = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.secondOwnerId);
    campaign = selectCampaignFighter(campaign, campaign.selection.firstOwnerId, first.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.firstOwnerId, 'sword');
    campaign = selectCampaignFighter(campaign, campaign.selection.secondOwnerId, second.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.secondOwnerId, 'sword');
    expect(() => placeMandatoryBet(campaign, 'p2')).toThrow(/sesterces/);

    campaign.players[1].sesterces = 10000;
    campaign = placeMandatoryBet(campaign, campaign.selection.firstOwnerId);
    campaign = placeMandatoryBet(campaign, campaign.selection.secondOwnerId);
    const prepared = prepareCampaignMatch(campaign);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: 'g1',
      fighters: [
        fighter({id: 'g1'}),
        fighter({id: 'g2', missus: 'spared', leftArena: true}),
      ],
      missus: [{loserId: 'g2', winnerId: 'g1', spared: true}],
    }));
    expect(campaign.status).toBe('ended');
    expect(campaign.victory).toMatchObject({reason: 'mostMoney', rule: '22.8'});
    expect(campaign.players.find((player) => player.id === campaign.winnerId).sesterces)
      .toBeGreaterThanOrEqual(campaign.players.find((player) => player.id !== campaign.winnerId).sesterces);
  });

  it('pays the 10,000 champion bonus and keeps campaign state serializable', () => {
    let campaign = createCampaign({seed: 19, mode: 'owning', playerCount: 2, matchLimit: 12});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    first.victories = 9;
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    campaign = placeMandatoryBet(campaign, firstOwner);
    campaign = placeMandatoryBet(campaign, secondOwner);
    const prepared = prepareCampaignMatch(campaign);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: 'g1',
      fighters: [
        fighter({id: 'g1'}),
        fighter({id: 'g2', alive: false}),
      ],
    }));
    const owner = campaign.players.find((player) => player.id === firstOwner);
    expect(owner.sesterces).toBe(10000 + 100 + 10000);
    const restored = deserializeCampaign(serializeCampaign(campaign));
    expect(restored.players).toEqual(campaign.players);
    expect(restored.gladiators.find((entry) => entry.id === first.id).freed).toBe(true);
    expect(reduceCampaign(null, {type: 'START_CAMPAIGN', payload: {seed: 1, mode: 'experience'}}).mode)
      .toBe('experience');
  });
});

describe('M9 Campaign Codex review regressions', () => {
  it('requires the second fighter before accepting armament and advancing to betting', () => {
    let campaign = createCampaign({seed: 1981, mode: 'owning', playerCount: 2});
    campaign = rollCampaignPairing(campaign);
    const first = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.firstOwnerId);
    campaign = selectCampaignFighter(campaign, campaign.selection.firstOwnerId, first.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.firstOwnerId, 'sword');
    expect(() => chooseCampaignArmament(campaign, campaign.selection.secondOwnerId, 'trident'))
      .toThrow(/gladiator/i);
    expect(campaign.phase).toBe('select');
    expect(campaign.selection.secondGladiatorId).toBeNull();
  });

  it('does not let one owner buy two auction lots with overlapping bids beyond the treasury', () => {
    let campaign = createCampaign({seed: 3, mode: 'owning', playerCount: 2, matchLimit: 8});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    campaign = placeMandatoryBet(campaign, firstOwner);
    campaign = placeMandatoryBet(campaign, secondOwner);
    const prepared = prepareCampaignMatch(campaign);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: null,
      fighters: [
        fighter({id: 'g1', alive: false}),
        fighter({id: 'g2', alive: false}),
      ],
    }));
    expect(campaign.auction.lots).toHaveLength(2);
    campaign.players.find((player) => player.id === firstOwner).sesterces = 10000;
    const [lotA, lotB] = campaign.auction.lots;
    campaign = bidOnAuctionLot(campaign, firstOwner, lotA.id, 7000);
    expect(() => bidOnAuctionLot(campaign, firstOwner, lotB.id, 7000)).toThrow(/treasury/);
    campaign.auction.lots.find((lot) => lot.id === lotB.id).bids[firstOwner] = 7000;
    campaign = resolveCampaignAuction(campaign);
    const buyer = campaign.players.find((player) => player.id === firstOwner);
    expect(buyer.sesterces).toBeGreaterThanOrEqual(0);
    expect(buyer.sesterces).toBe(3000);
    expect(campaign.auction.lots.filter((lot) => lot.soldTo === firstOwner)).toHaveLength(1);
  });

  it('records fast-kill metadata for a first-attack severity kill and a critical K', () => {
    const high = () => 0.999;
    let severity = createMatch({
      seed: 4,
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 1, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 1, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    severity.turn = 1;
    resolveWoundCheck(severity, {
      attacker: severity.gladiators[0],
      defender: severity.gladiators[1],
      area: 2,
      hitBonus: 12,
      rng: high,
    });
    expect(severity.gladiators[1].alive).toBe(false);
    expect(severity.gladiators[1].campaignKill).toMatchObject({kind: 'fast', turn: 1, hits: 1});

    let critical = createMatch({
      seed: 5,
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 1, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 1, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    critical.turn = 1;
    resolveCriticalHit(critical, {
      attacker: critical.gladiators[0],
      defender: critical.gladiators[1],
      area: 1,
      wounds: 3,
      rng: high,
    });
    expect(critical.gladiators[1].alive).toBe(false);
    expect(critical.gladiators[1].campaignKill).toMatchObject({kind: 'fast', turn: 1});
    critical.winnerId = 'g1';
    critical.status = 'ended';
    const award = experienceForFighter(critical, 'g1');
    expect(award.bonuses.some((bonus) => bonus.rule === '21.25' && bonus.points === 12)).toBe(true);
  });

  it('ranks only remaining owners when the match limit is reached', () => {
    let campaign = createCampaign({seed: 12, mode: 'owning', playerCount: 3, matchLimit: 1});
    campaign.players[0].sesterces = 30000;
    campaign.players[0].eliminated = true;
    campaign.gladiators.forEach((gladiator) => {
      if (gladiator.ownerId === campaign.players[0].id) {
        gladiator.alive = false;
      }
    });
    campaign.players[1].sesterces = 11000;
    campaign.players[2].sesterces = 10000;
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    campaign = placeMandatoryBet(campaign, firstOwner);
    campaign = placeMandatoryBet(campaign, secondOwner);
    const prepared = prepareCampaignMatch(campaign);
    campaign = applyCampaignMatchResult(prepared, finishedMatch({
      winnerId: 'g1',
      fighters: [fighter({id: 'g1'}), fighter({id: 'g2'})],
    }));
    expect(campaign.status).toBe('ended');
    expect(campaign.winnerId).not.toBe(campaign.players[0].id);
    expect(campaign.players.find((player) => player.id === campaign.winnerId).eliminated).toBe(false);
  });

  it('eliminates an owner who cannot back a newly forced 5-1 wager', () => {
    let campaign = createCampaign({seed: 8, mode: 'owning', playerCount: 2, matchLimit: 10});
    campaign = rollCampaignPairing(campaign);
    const first = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.firstOwnerId);
    const second = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.secondOwnerId);
    campaign = selectCampaignFighter(campaign, campaign.selection.firstOwnerId, first.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.firstOwnerId, 'sword');
    campaign = selectCampaignFighter(campaign, campaign.selection.secondOwnerId, second.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.secondOwnerId, 'sword');
    const forcedOwner = campaign.selection.firstOwnerId;
    campaign.players.find((player) => player.id === forcedOwner).sesterces = 1000;
    campaign = offerCampaignOdds(campaign, campaign.selection.secondOwnerId, 5);
    const forced = campaign.players.find((player) => player.id === forcedOwner);
    expect(forced.eliminated).toBe(true);
    expect(campaign.status).toBe('ended');
  });

  it('counts the lethal attack when classifying a direct kill (21.24/21.25)', () => {
    const match = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 4}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 4}}},
      ],
    });
    match.gladiators[1].armor = {1: null, 2: null, 3: null, 4: null, 5: null};
    applyWounds(match, match.gladiators[1], 2, 1);
    expect(match.gladiators[1].alive).not.toBe(false);
    resolveWoundCheck(match, {
      attacker: match.gladiators[0],
      defender: match.gladiators[1],
      area: 2,
      hitBonus: 1,
      rng: () => 0.99,
    });
    expect(match.gladiators[1].alive).toBe(false);
    expect(match.gladiators[1].campaignKill).toMatchObject({area: 2, hits: 2, kind: 'slow'});
  });

  it('does not award a fast kill when Moment of Truth has an unrelated cause (21.25)', () => {
    const match = createMatch({
      seed: 1981,
      advancedGame: true,
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 14}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 14}}},
      ],
    });
    applyWounds(match, match.gladiators[1], 2, 1);
    match.gladiators[1].posture = 'prone';
    match.gladiators[1].ensnared = true;
    beginMomentOfTruth(match, {
      loserId: 'g2',
      winnerId: 'g1',
      reason: 'ensnared',
      rule: '17.353 / 19.1',
    });
    expect(match.gladiators[1].campaignKill).toBeFalsy();
  });

  it('reserves mandatory and existing side-bet liabilities before accepting another side bet', () => {
    let campaign = createCampaign({seed: 3, mode: 'owning', playerCount: 3, matchLimit: 8});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const spectator = campaign.players.find((player) => player.id !== firstOwner && player.id !== secondOwner);
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    campaign.players.find((player) => player.id === spectator.id).sesterces = 10000;
    campaign = placeSideBet(campaign, {
      backerId: spectator.id,
      layerId: firstOwner,
      gladiatorId: second.id,
      amount: 7000,
      odds: 1,
    });
    expect(() => placeSideBet(campaign, {
      backerId: spectator.id,
      layerId: firstOwner,
      gladiatorId: second.id,
      amount: 7000,
      odds: 1,
    })).toThrow(/treasury/);
  });

  it('lets either paired owner offer betting odds (22.5)', () => {
    let campaign = createCampaign({seed: 8, mode: 'owning', playerCount: 2, matchLimit: 10});
    campaign = rollCampaignPairing(campaign);
    const first = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.firstOwnerId);
    const second = campaign.gladiators.find((entry) => entry.ownerId === campaign.selection.secondOwnerId);
    campaign = selectCampaignFighter(campaign, campaign.selection.firstOwnerId, first.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.firstOwnerId, 'sword');
    campaign = selectCampaignFighter(campaign, campaign.selection.secondOwnerId, second.id);
    campaign = chooseCampaignArmament(campaign, campaign.selection.secondOwnerId, 'sword');
    const root = {innerHTML: ''};
    renderCampaignView(root, campaign);
    expect(root.innerHTML).toContain(`data-owner="${campaign.selection.firstOwnerId}" data-odds="2"`);
    expect(root.innerHTML).toContain(`data-owner="${campaign.selection.secondOwnerId}" data-odds="2"`);
    campaign = offerCampaignOdds(campaign, campaign.selection.firstOwnerId, 2);
    expect(campaign.bets.oddsOfferedBy).toBe(campaign.selection.firstOwnerId);
  });

  it('validates combined side-bet liabilities when odds rise and when the mandatory wager is replaced (22.5, 22.6)', () => {
    let campaign = createCampaign({seed: 3, mode: 'owning', playerCount: 3, matchLimit: 8});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const spectator = campaign.players.find((player) => player.id !== firstOwner && player.id !== secondOwner);
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    campaign.players.find((player) => player.id === firstOwner).sesterces = 10000;
    campaign.players.find((player) => player.id === spectator.id).sesterces = 20000;
    campaign = placeSideBet(campaign, {
      backerId: firstOwner,
      layerId: spectator.id,
      gladiatorId: first.id,
      amount: 9900,
      odds: 1,
    });
    campaign = offerCampaignOdds(campaign, secondOwner, 5);
    const forced = campaign.players.find((player) => player.id === firstOwner);
    expect(forced.eliminated).toBe(true);

    let replacement = createCampaign({seed: 3, mode: 'owning', playerCount: 3, matchLimit: 8});
    replacement = rollCampaignPairing(replacement);
    const ownerA = replacement.selection.firstOwnerId;
    const ownerB = replacement.selection.secondOwnerId;
    const other = replacement.players.find((player) => player.id !== ownerA && player.id !== ownerB);
    const fighterA = replacement.gladiators.find((entry) => entry.ownerId === ownerA);
    const fighterB = replacement.gladiators.find((entry) => entry.ownerId === ownerB);
    replacement = selectCampaignFighter(replacement, ownerA, fighterA.id);
    replacement = chooseCampaignArmament(replacement, ownerA, 'sword');
    replacement = selectCampaignFighter(replacement, ownerB, fighterB.id);
    replacement = chooseCampaignArmament(replacement, ownerB, 'sword');
    replacement.players.find((player) => player.id === ownerA).sesterces = 10000;
    replacement.players.find((player) => player.id === other.id).sesterces = 20000;
    replacement = placeSideBet(replacement, {
      backerId: ownerA,
      layerId: other.id,
      gladiatorId: fighterA.id,
      amount: 9900,
      odds: 1,
    });
    replacement.bets.odds = 5;
    replacement.bets.oddsOfferedBy = ownerB;
    replacement.bets.mandatory = [];
    expect(() => placeMandatoryBet(replacement, ownerA)).toThrow(/sesterces|treasury|liabilit/i);
  });

  it('cancels the pairing and returns to 22.3 rolls when a paired owner is eliminated during betting', () => {
    let campaign = createCampaign({seed: 8, mode: 'owning', playerCount: 3, matchLimit: 10});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const spectator = campaign.players.find((player) => player.id !== firstOwner && player.id !== secondOwner);
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    campaign.players.find((player) => player.id === firstOwner).sesterces = 1000;
    campaign = placeSideBet(campaign, {
      backerId: spectator.id,
      layerId: secondOwner,
      gladiatorId: first.id,
      amount: 50,
      odds: 1,
    });
    const before = Object.fromEntries(campaign.players.map((player) => [player.id, player.sesterces]));
    campaign = offerCampaignOdds(campaign, secondOwner, 5);
    expect(campaign.players.find((player) => player.id === firstOwner).eliminated).toBe(true);
    expect(campaign.status).not.toBe('ended');
    expect(campaign.phase).toBe('pairing');
    expect(campaign.selection).toBeNull();
    expect(campaign.pairing).toBeNull();
    expect(campaign.bets.mandatory).toEqual([]);
    expect(campaign.bets.side).toEqual([]);
    campaign.players.forEach((player) => {
      expect(player.sesterces).toBe(before[player.id]);
    });
    campaign = rollCampaignPairing(campaign);
    expect(campaign.phase).toBe('select');
    expect([campaign.selection.firstOwnerId, campaign.selection.secondOwnerId]).not.toContain(firstOwner);
  });

  it('awards the 21.25 fast-kill bonus when a critical stun causes the Moment of Truth', () => {
    const faces = [3, 3, 3, 4, 5, 6, 6];
    let index = 0;
    const rng = () => {
      const face = faces[index] ?? 1;
      index += 1;
      return (face - 1) / 6;
    };
    const match = createMatch({
      seed: 9,
      advancedGame: true,
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 1, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 14}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 1, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 14}}},
      ],
    });
    match.turn = 1;
    match.gladiators[1].armor = {1: null, 2: null, 3: null, 4: null, 5: null};
    match.gladiators[1].helmet = false;
    match.gladiators[1].cf = {current: 5, max: match.gladiators[1].cf.max};
    resolveWoundCheck(match, {
      attacker: match.gladiators[0],
      defender: match.gladiators[1],
      area: 1,
      hitBonus: 0,
      rng,
    });
    expect(match.gladiators[1].conscious).toBe(false);
    expect(match.gladiators[1].unconsciousFromLastWound).toBe(true);
    beginMomentOfTruth(match, {
      loserId: 'g2',
      winnerId: 'g1',
      reason: 'unconscious',
      rule: '11.4 / 19.1',
    });
    expect(match.gladiators[1].campaignKill).toMatchObject({kind: 'fast', momentOfTruth: true, hits: 1});
    match.winnerId = 'g1';
    match.status = 'ended';
    match.gladiators[1].missus = 'spared';
    match.gladiators[1].leftArena = true;
    match.gladiators[1].alive = true;
    const award = experienceForFighter(match, 'g1');
    expect(award.bonuses.some((bonus) => bonus.rule === '21.25' && bonus.points === 12)).toBe(true);
  });

  it('ends the campaign when no active owners remain', () => {
    let campaign = createCampaign({seed: 4, mode: 'owning', playerCount: 2, matchLimit: 8});
    campaign.players.forEach((player) => {
      player.eliminated = true;
    });
    campaign.gladiators.forEach((gladiator) => {
      gladiator.alive = false;
    });
    campaign.phase = 'auction';
    campaign.auction = {open: true, lots: []};
    campaign = resolveCampaignAuction(campaign);
    expect(campaign.status).toBe('ended');
    expect(campaign.winnerId).toBeNull();
    expect(campaign.victory.reason).toBe('noActiveOwners');
  });

  it('excludes eliminated owners from side bets and the side-bet selectors (22.6)', () => {
    let campaign = createCampaign({seed: 3, mode: 'owning', playerCount: 4, matchLimit: 8});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const spectators = campaign.players.filter((player) => player.id !== firstOwner && player.id !== secondOwner);
    const eliminated = spectators[0];
    const remaining = spectators[1];
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    const eliminatedOwner = campaign.players.find((player) => player.id === eliminated.id);
    eliminatedOwner.eliminated = true;
    eliminatedOwner.sesterces = 4000;
    expect(() => placeSideBet(campaign, {
      backerId: eliminated.id,
      layerId: remaining.id,
      gladiatorId: second.id,
      amount: 50,
      odds: 1,
    })).toThrow(/eliminated|cannot bet|side bet/i);
    expect(() => placeSideBet(campaign, {
      backerId: remaining.id,
      layerId: eliminated.id,
      gladiatorId: second.id,
      amount: 50,
      odds: 1,
    })).toThrow(/eliminated|cannot bet|side bet/i);
    const root = {innerHTML: ''};
    renderCampaignView(root, campaign);
    const side = root.innerHTML.split('Side bet')[1] ?? '';
    expect(side).not.toContain(eliminated.name);
    expect(side).toContain(remaining.name);
  });

  it('shows rejected side-bet and wager messages on the campaign screen', () => {
    let campaign = createCampaign({seed: 3, mode: 'owning', playerCount: 3, matchLimit: 8});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    const root = {innerHTML: ''};
    renderCampaignView(root, campaign, {}, 'Side-bet odds must be a finite number greater than zero.');
    expect(root.innerHTML).toContain('id="campaign-error"');
    expect(root.innerHTML).toContain('Side-bet odds must be a finite number greater than zero.');
    renderCampaignView(root, campaign, {}, 'Not enough sesterces to back the mandatory wager.');
    expect(root.innerHTML).toContain('Not enough sesterces to back the mandatory wager.');
    renderCampaignView(root, campaign);
    expect(root.innerHTML).not.toContain('id="campaign-error"');
    const appSource = readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
    const campaignHandler = appSource.slice(appSource.indexOf("campaignRoot?.addEventListener('click'"));
    expect(campaignHandler).toContain('campaignError = error.message');
    expect(campaignHandler).not.toContain('showHint(error.message)');
  });

  it('rejects side-bet odds that are zero, negative, or not a finite number', () => {
    let campaign = createCampaign({seed: 3, mode: 'owning', playerCount: 3, matchLimit: 8});
    campaign = rollCampaignPairing(campaign);
    const firstOwner = campaign.selection.firstOwnerId;
    const secondOwner = campaign.selection.secondOwnerId;
    const spectator = campaign.players.find((player) => player.id !== firstOwner && player.id !== secondOwner);
    const first = campaign.gladiators.find((entry) => entry.ownerId === firstOwner);
    const second = campaign.gladiators.find((entry) => entry.ownerId === secondOwner);
    campaign = selectCampaignFighter(campaign, firstOwner, first.id);
    campaign = chooseCampaignArmament(campaign, firstOwner, 'sword');
    campaign = selectCampaignFighter(campaign, secondOwner, second.id);
    campaign = chooseCampaignArmament(campaign, secondOwner, 'sword');
    const attempt = (odds) => placeSideBet(campaign, {
      backerId: spectator.id,
      layerId: firstOwner,
      gladiatorId: second.id,
      amount: 50,
      odds,
    });
    expect(() => attempt(0)).toThrow(/odds/i);
    expect(() => attempt(-2)).toThrow(/odds/i);
    expect(() => attempt(Number.NaN)).toThrow(/odds/i);
    expect(() => attempt(Number.POSITIVE_INFINITY)).toThrow(/odds/i);
    expect(attempt(2).bets.side).toHaveLength(1);
  });
});
