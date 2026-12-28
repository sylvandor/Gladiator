import {describe, expect, it} from 'vitest';
import {
  abandonNet,
  acknowledgeNetEscapeHandoff,
  advanceAiControllers,
  advancePhase,
  allocateDragCf,
  applyCrtDamage,
  attemptRecovery,
  availableCombatFactors,
  beginCombatPhase,
  beginNetEscapeWindow,
  attackRangeFor,
  canAttackTarget,
  canPlotNetAttack,
  canStartMatch,
  chooseAiCombatAllocation,
  chooseAiPhasePlot,
  chooseAiTurnPlot,
  combatFrontHexes,
  commitAiNetEscape,
  createMatch,
  createSetupDraft,
  deserializeGameState,
  dropGrabbedNet,
  getRedactedStateForPlayer,
  lockCombatAllocation,
  lockNetFree,
  resolveNextPhase,
  lookupCrt,
  matchOptionsFromDraft,
  neighborInDirection,
  netAttackModifiers,
  netSwingHexesLeftToRight,
  plotPhaseOrder,
  resolveCrtAttack,
  resolveNextCombatAttack,
  resolveKicks,
  resolvePendingNetAttacks,
  resolveTridentBreakCheck,
  serializeGameState,
  setSetupAdvancedGame,
  throwHeldItem,
  holdsWeapon,
  tridentAttackCf,
  updateSetupGladiator,
  validateAllocation,
  validateOrder,
  cube,
} from '../src/engine/index.js';
import {tokenState, droppedItemVisual} from '../src/ui/visualMap.js';

const characteristics = {tr: 12, st: 2, ag: 1, con: 4, w: 14};

const startedMatch = (types = ['retiarius', 'medium'], playMode = 'sandbox') => createMatch({
  seed: 1981,
  playMode,
  gladiators: types.map((type, index) => ({
    type,
    name: index === 0 ? 'Retiarius' : 'Crixus',
    controller: playMode === 'solo' && index > 0 ? 'ai' : 'human',
    overrides: {
      armorRoll: 4,
      characteristics,
    },
  })),
});

const withGladiator = (state, id, patch) => ({
  ...state,
  gladiators: state.gladiators.map((gladiator) => (
    gladiator.id === id ? {...gladiator, ...patch} : gladiator
  )),
});

const placeFacing = (state, id, position, facing, extra = {}) =>
  withGladiator(state, id, {position, facing, ...extra});

const origin = cube(0, 0, 0);
const north = neighborInDirection(origin, 0);
const twoNorth = neighborInDirection(origin, 0, 2);
const threeNorth = neighborInDirection(origin, 0, 3);

const diceRng = (faces) => {
  let index = 0;
  const rng = () => (((faces[index++] ?? 1) - 0.5) / 6);
  rng.getState = () => 0;
  rng.setState = () => {};
  return rng;
};

const adjacentRetiarius = () => {
  let state = startedMatch();
  state = placeFacing(state, 'g1', origin, 0);
  state = placeFacing(state, 'g2', north, 3);
  return state;
};

const pendingNet = (state, action, extras = {}) => {
  const next = {
    ...state,
    executed: extras.executed ?? {
      g1: {1: {notation: `X${action}`, startPosition: origin, position: origin, startFacing: 0, facing: 0, path: [origin]}},
      g2: {
        1: {
          notation: extras.targetNotation ?? 'X',
          startPosition: extras.targetStart ?? north,
          position: extras.targetPosition ?? north,
          startFacing: 3,
          facing: 3,
          path: extras.targetPath ?? [north],
        },
      },
    },
    pending: {
      recoveries: [],
      kicks: [],
      collisions: [],
      netActions: [{gladiatorId: 'g1', action, layHex: extras.layHex ?? null}],
    },
  };
  if (extras.kneeling) {
    next.gladiators = next.gladiators.map((gladiator) => (
      gladiator.id === 'g2' ? {...gladiator, posture: 'kneeling'} : gladiator
    ));
  }
  return next;
};

describe('M8 Retiarius setup', () => {
  it('uses medium armor, no starting shield, move 5, trident and net; opponent gets a small shield', () => {
    const state = startedMatch(['retiarius', 'heavy']);
    const retiarius = state.gladiators[0];
    const opponent = state.gladiators[1];
    expect(retiarius.moveAllowance).toBe(5);
    expect(retiarius.counterId).toBeGreaterThanOrEqual(10);
    expect(retiarius.shield.present).toBe(false);
    expect(retiarius.weapon.kind).toBe('trident');
    expect(retiarius.net.held).toBe(true);
    expect(opponent.shield.size).toBe('small');
    const roundTrip = deserializeGameState(serializeGameState(state));
    expect(roundTrip.gladiators[0].net.held).toBe(true);
    expect(roundTrip.gladiators[0].weapon.kind).toBe('trident');
  });

  it('exposes Retiarius only after the Advanced Game toggle', () => {
    let draft = createSetupDraft({seed: 1981, autoRoll: true});
    expect(draft.advancedGame).toBe(false);
    expect(() => updateSetupGladiator(draft, 0, {type: 'retiarius'})).toThrow(/Basic Game/);
    draft = setSetupAdvancedGame(draft, true);
    draft = updateSetupGladiator(draft, 0, {type: 'retiarius'});
    expect(draft.gladiators[0].type).toBe('retiarius');
    expect(draft.gladiators[0].shieldSize).toBe(null);
    expect(draft.gladiators[1].shieldSize).toBe('small');
    expect(canStartMatch(draft)).toBe(true);
    expect(matchOptionsFromDraft(draft).gladiators[0].type).toBe('retiarius');
  });
});

describe('17 net attacks', () => {
  it('builds the 15-hex toss fan, 8-hex swing, and applies the written PN / RN −6 modifier', () => {
    const retiarius = {position: origin, facing: 0};
    expect(combatFrontHexes(retiarius, 3)).toHaveLength(15);
    expect(netSwingHexesLeftToRight(retiarius)).toHaveLength(8);

    let state = adjacentRetiarius();
    state = plotPhaseOrder(state, 'g1', 'X(TN)');
    state = plotPhaseOrder(state, 'g2', 'X(RN)');
    state = advancePhase(state, {autoNetEscape: true});
    const modifiers = netAttackModifiers(state, state.gladiators[0], state.gladiators[1], 'TN');
    expect(modifiers.some((entry) => entry.drm === -6 && /PN|RN/.test(entry.reason))).toBe(true);
    const resolved = state.log.find((entry) => entry.type === 'netAttackResolved');
    expect(resolved?.pnApplied).toBe(true);
    expect(resolved?.modifiers.some((entry) => entry.drm === -6)).toBe(true);
    expect(resolved?.column).toBe(0);
  });

  it('requires 6/4/2 CF, spends them on a toss, and locks the net for the next two phases after a miss', () => {
    const state = adjacentRetiarius();
    expect(canPlotNetAttack(state, state.gladiators[0], 'TN').cost).toBe(6);
    expect(canPlotNetAttack(state, state.gladiators[0], 'SN').cost).toBe(4);
    expect(canPlotNetAttack(state, state.gladiators[0], 'LN').cost).toBe(2);
    expect(validateOrder(state, {...state.gladiators[0], cf: {current: 5, max: 15}}, 'X(TN)').ok).toBe(false);

    let miss = startedMatch();
    miss = placeFacing(miss, 'g1', origin, 0);
    miss = placeFacing(miss, 'g2', origin, 3, {position: neighborInDirection(origin, 3)});
    miss = pendingNet(miss, '(TN)', {
      targetStart: neighborInDirection(origin, 3),
      targetPosition: neighborInDirection(origin, 3),
      targetPath: [neighborInDirection(origin, 3)],
    });
    resolvePendingNetAttacks(miss, diceRng([6, 6, 6]));
    expect(miss.gladiators[0].netCfSpent).toBe(6);
    expect(miss.log.some((entry) => entry.type === 'netAttackMissed')).toBe(true);
    expect(miss.gladiators[0].net.held).toBe(true);
    miss.turn = 1;
    miss.phase = 2;
    expect(validateOrder(miss, miss.gladiators[0], 'X(TN)').ok).toBe(false);
    miss.phase = 3;
    expect(validateOrder(miss, miss.gladiators[0], 'X(LN2)').ok).toBe(false);
    miss.phase = 4;
    expect(validateOrder(miss, miss.gladiators[0], 'X(TN)').ok).toBe(true);
  });

  it('ensnares on a toss H, blocks attacks and specials, and records Net Loss after a successful escape', () => {
    let state = pendingNet(adjacentRetiarius(), '(TN)', {kneeling: true});
    resolvePendingNetAttacks(state, diceRng([6, 6, 6]));
    expect(state.gladiators[0].netCfSpent).toBe(6);
    expect(state.log.find((entry) => entry.type === 'netAttackResolved')?.result.startsWith('H')).toBe(true);
    expect(state.gladiators[1].ensnared).toBe(true);
    expect(validateOrder(state, state.gladiators[1], 'F(L)').ok).toBe(false);
    expect(validateOrder(state, state.gladiators[1], 'F').ok).toBe(true);
    expect(canAttackTarget(state.gladiators[1], state.gladiators[0])).toBe(false);

    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'freeing',
      allocations: {g2: {netFree: 0, locked: false}},
      locked: {g2: false},
      drag: {},
      revealed: false,
    };
    const escaped = lockNetFree(state, 'g2', 12);
    expect(escaped.gladiators[1].ensnared).toBe(false);
    expect(escaped.gladiators[1].netFree).toBe(12);
    const escape = escaped.log.find((entry) => entry.type === 'netEscapeResolved');
    expect(escape.escaped).toBe(true);
    expect(escape.total).toBeLessThanOrEqual(6);
    if (escape.total > 0) {
      expect(escaped.gladiators[1].netLoss).toBe(escape.total);
    }
    const combat = beginCombatPhase(escaped).state;
    expect(availableCombatFactors(combat, 'g2').netFree).toBe(12);
  });

  it('lets a prone ensnared gladiator plot nothing, blocks escape beside an armed foe, and recovers a dropped net', () => {
    let state = adjacentRetiarius();
    state = withGladiator(state, 'g2', {ensnared: true, posture: 'prone', ensnaredBy: 'g1'});
    expect(validateOrder(state, state.gladiators[1], '').ok).toBe(true);
    expect(validateOrder(state, state.gladiators[1], 'KN').ok).toBe(false);

    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'freeing',
      allocations: {g2: {netFree: 0, locked: false}},
      locked: {g2: false},
      drag: {},
      revealed: false,
    };
    const blocked = lockNetFree(state, 'g2', 12);
    expect(blocked.log.some((entry) => entry.type === 'netEscapeBlocked')).toBe(true);
    expect(blocked.gladiators[1].ensnared).toBe(true);

    state = withGladiator(adjacentRetiarius(), 'g1', {net: {held: false, dropped: true}});
    state.droppedItems = [{id: 'd1', kind: 'net', position: origin, ownerId: 'g1'}];
    expect(validateOrder(state, state.gladiators[0], 'R').ok).toBe(true);
    expect(() => abandonNet(adjacentRetiarius(), 'g1')).toThrow(/end of combat/);
    let ending = beginCombatPhase(adjacentRetiarius()).state;
    ending = lockCombatAllocation(ending, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    ending = lockCombatAllocation(ending, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    ending.combat.stage = 'resolved';
    const abandoned = abandonNet(ending, 'g1');
    expect(abandoned.gladiators[0].net.held).toBe(false);
    expect(abandoned.droppedItems.some((item) => item.kind === 'net')).toBe(true);
    expect(abandoned.gladiators[1].ensnared).toBe(false);
  });

  it('resolves swing and lay on column 0, skips a kneeling swing, and grabs the net on M', () => {
    let swing = pendingNet(adjacentRetiarius(), '(SN)', {kneeling: true});
    resolvePendingNetAttacks(swing, diceRng([6, 6, 6]));
    expect(swing.log.some((entry) => entry.type === 'netSwingIneffective')).toBe(true);
    expect(swing.gladiators[0].netCfSpent).toBe(4);

    let lay = startedMatch();
    lay = placeFacing(lay, 'g1', origin, 0);
    lay = placeFacing(lay, 'g2', twoNorth, 3);
    lay = pendingNet(lay, '(LN2)', {
      layHex: 2,
      targetStart: twoNorth,
      targetPosition: north,
      targetPath: [twoNorth, north],
      targetNotation: 'F',
    });
    resolvePendingNetAttacks(lay, diceRng([6, 6, 6]));
    expect(lay.gladiators[0].netCfSpent).toBe(2);
    expect(lay.log.some((entry) => entry.type === 'netAttackResolved' && entry.kind === 'LN')).toBe(true);

    let grab = startedMatch();
    grab = placeFacing(grab, 'g1', origin, 0);
    grab = placeFacing(grab, 'g2', threeNorth, 3, {type: 'light'});
    grab.gladiators[1].type = 'light';
    grab = pendingNet(grab, '(TN)', {
      targetStart: threeNorth,
      targetPosition: threeNorth,
      targetPath: [threeNorth, neighborInDirection(threeNorth, 3)],
      targetNotation: 'F',
    });
    grab.executed.g2[1].notation = 'F(RN)';
    resolvePendingNetAttacks(grab, diceRng([1, 1, 1, 1, 6]));
    const attack = grab.log.find((entry) => entry.type === 'netAttackResolved');
    expect(attack.result).toBe('M');
    expect(grab.log.some((entry) => entry.type === 'netGrabbed')).toBe(true);
  });

  it('cancels a net attack after a collision and applies the non-Retiarius −2 DRM', () => {
    let collided = pendingNet(adjacentRetiarius(), '(TN)', {kneeling: true});
    collided.gladiators[0].collidedThisPhase = true;
    resolvePendingNetAttacks(collided, diceRng([6, 6, 6]));
    expect(collided.log.some((entry) => entry.type === 'netAttackCancelled' && entry.reason === 'collision')).toBe(true);
    expect(collided.gladiators[0].netCfSpent).toBe(0);

    const holder = {
      ...adjacentRetiarius().gladiators[1],
      type: 'medium',
      net: {held: true, dropped: false},
      weapon: {kind: 'sword', held: true, dropped: false},
      shield: {present: false, dropped: true},
    };
    expect(validateOrder(adjacentRetiarius(), holder, 'X(TN)').ok).toBe(true);
    const bothHands = {
      ...holder,
      shield: {present: true, dropped: false, size: 'small'},
    };
    expect(validateOrder(adjacentRetiarius(), bothHands, 'X(TN)').ok).toBe(false);
    const modifiers = netAttackModifiers(adjacentRetiarius(), holder, adjacentRetiarius().gladiators[0], 'TN');
    expect(modifiers.some((entry) => entry.drm === -2 && /17\.9/.test(entry.reason))).toBe(true);
  });
});

describe('18 trident and errata 18.3', () => {
  it('halves trident attack CFs while holding the net and does not halve defense CFs', () => {
    const attacker = {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true},
      net: {held: true, dropped: false},
    };
    expect(tridentAttackCf(attacker, 5)).toBe(2);
    expect(tridentAttackCf(attacker, 1)).toBe(0.5);
    expect(tridentAttackCf({...attacker, net: {held: false, dropped: true}}, 5)).toBe(5);
    expect(tridentAttackCf({
      ...attacker,
      net: {held: false, dropped: true},
      shield: {present: true, dropped: false, size: 'small'},
    }, 5)).toBe(2);

    let state = adjacentRetiarius();
    state = beginCombatPhase(state).state;
    const pool = availableCombatFactors(state, 'g1');
    expect(pool.defenseMax).toBe(pool.available);
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1}],
      defense: {1: 0, 2: 4, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [{area: 2, cf: 4, order: 1}],
      defense: {1: 0, 2: 4, 3: 0, 4: 0, 5: 0},
    });
    state = resolveNextCombatAttack(state);
    const attack = state.combat.results[0];
    expect(attack.allocatedCf).toBe(4);
    expect(attack.attackCf).toBe(2);
    expect(attack.defenseCf).toBe(4);
    state = resolveNextCombatAttack(state);
    const riposte = state.combat.results.find((entry) => entry.defenderId === 'g1');
    expect(riposte?.defenseCf).toBe(4);
  });

  it('still halves prone defense under 15.4', () => {
    const crt = resolveCrtAttack({
      attackCf: 4,
      defenseCf: 2,
      rolls: [3, 3, 3],
      defenderCf: 10,
    });
    expect(crt.defenseCf).toBe(2);
    let state = adjacentRetiarius();
    state = withGladiator(state, 'g2', {posture: 'prone'});
    state = beginCombatPhase(state).state;
    expect(state.combat).toBeTruthy();
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1}],
      defense: {1: 2, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 4, 3: 0, 4: 0, 5: 0},
    });
    state = resolveNextCombatAttack(state);
    expect(state.combat.results[0].defenseCf).toBe(2);
  });

  it('breaks the trident on 2d6 + ST ≥ 12, drops it, and marks a 5–6 fragment useless', () => {
    const held = resolveTridentBreakCheck(adjacentRetiarius(), {
      attacker: adjacentRetiarius().gladiators[0],
      defender: {...adjacentRetiarius().gladiators[1], characteristics: {...characteristics, st: 6}},
      rng: diceRng([1, 1]),
    });
    expect(held.broken).toBe(false);

    const brokenState = adjacentRetiarius();
    brokenState.gladiators[1].characteristics = {...characteristics, st: 6};
    const broken = resolveTridentBreakCheck(brokenState, {
      attacker: brokenState.gladiators[0],
      defender: brokenState.gladiators[1],
      rng: diceRng([6, 6, 1, 1, 6]),
    });
    expect(broken.broken).toBe(true);
    expect(brokenState.gladiators[0].weapon.broken).toBe(true);
    expect(broken.fragment.useless).toBe(true);
    expect(lookupCrt(15, 0).startsWith('H')).toBe(true);

    const combatState = adjacentRetiarius();
    combatState.gladiators[1].characteristics = {...characteristics, st: 6};
    combatState.rngState = 1;
    applyCrtDamage(combatState, {
      attackerId: 'g1',
      defenderId: 'g2',
      area: 2,
      result: 'P*',
      attackCf: 2,
      defenseCf: 4,
    }, diceRng([6, 6, 1, 1, 5]));
    expect(combatState.log.some((entry) => entry.type === 'tridentBreakChecked')).toBe(true);
  });

  it('lets a trident attack at two hexes, blocks a sword counterattack, and throws on CRT columns 5 and 0', () => {
    let state = startedMatch();
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', twoNorth, 3);
    expect(canAttackTarget(state.gladiators[0], state.gladiators[1])).toBe(true);
    expect(canAttackTarget(state.gladiators[1], state.gladiators[0])).toBe(false);

    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    const hitThrow = (ready, targetHex) => {
      for (let rngState = 1; rngState < 400; rngState += 1) {
        const attempt = throwHeldItem({...ready, rngState}, {
          gladiatorId: 'g1',
          kind: 'weapon',
          direction: 1,
          area: 2,
        });
        const thrown = attempt.log.find((entry) => entry.type === 'itemThrown' && entry.gladiatorId === 'g1');
        if (thrown?.position?.q === targetHex.q && thrown?.position?.r === targetHex.r) {
          return attempt.log.find((entry) => entry.type === 'thrownWeaponHit');
        }
      }
      return null;
    };
    expect(hitThrow(state, twoNorth)?.column).toBe(5);

    let damaged = startedMatch();
    damaged = placeFacing(damaged, 'g1', origin, 0, {
      weapon: {kind: 'trident', held: true, dropped: false, broken: true, damaged: true, useless: false},
    });
    damaged = placeFacing(damaged, 'g2', north, 3);
    damaged = beginCombatPhase(damaged).state;
    damaged = lockCombatAllocation(damaged, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    damaged = lockCombatAllocation(damaged, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    expect(hitThrow(damaged, north)?.column).toBe(0);
    expect(canAttackTarget(
      {...damaged.gladiators[0], weapon: {kind: 'trident', held: true, dropped: false, broken: true, damaged: true}},
      damaged.gladiators[1],
    )).toBe(true);
  });
});

describe('AI and redacted online state', () => {
  it('lets the AI plot legally as and against a Retiarius, including net escape', () => {
    const state = startedMatch(['retiarius', 'medium'], 'solo');
    const retiariusPlot = chooseAiPhasePlot(state, 'g1');
    const opponentPlot = chooseAiPhasePlot(state, 'g2');
    expect(validateOrder(state, state.gladiators[0], retiariusPlot.notation).ok).toBe(true);
    expect(validateOrder(state, state.gladiators[1], opponentPlot.notation).ok).toBe(true);
    const turn = chooseAiTurnPlot(state, 'g1');
    expect(Object.keys(turn.phases)).toHaveLength(8);
    const combat = beginCombatPhase(adjacentRetiarius()).state;
    const allocation = chooseAiCombatAllocation(combat, 'g1');
    expect(validateAllocation(combat, 'g1', allocation.allocation).ok).toBe(true);

    let trapped = adjacentRetiarius();
    trapped.playMode = 'solo';
    trapped.gladiators[1].controller = 'ai';
    trapped.gladiators[1].ensnared = true;
    trapped.gladiators[1].ensnaredBy = 'g1';
    trapped.phaseStep = 'netEscape';
    trapped.netEscape = {
      stage: 'freeing',
      allocations: {g2: {netFree: 0, locked: false}},
      locked: {g2: false},
      drag: {},
      revealed: false,
    };
    const afterAi = advanceAiControllers(trapped);
    expect(afterAi.phaseStep === 'combat' || afterAi.netEscape?.stage === 'drag' || afterAi.netEscape == null).toBe(true);
    expect(commitAiNetEscape(trapped, 'g2').log.some((entry) => entry.type === 'netFreeLocked' || entry.type === 'aiNetEscapeAllocated')).toBe(true);
  });

  it('serializes Retiarius state and hides secret net-escape allocations online', () => {
    let state = adjacentRetiarius();
    state.playMode = 'online';
    state.gladiators[1].ensnared = true;
    state.gladiators[1].ensnaredBy = 'g1';
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'freeing',
      allocations: {
        g2: {netFree: 5, locked: false},
      },
      locked: {g2: false},
      drag: {},
      revealed: false,
    };
    const redacted = getRedactedStateForPlayer(state, 'g1');
    expect(redacted.netEscape.allocations.g2.hidden).toBe(true);
    expect(redacted.netEscape.allocations.g2.netFree).toBeUndefined();
    const own = getRedactedStateForPlayer(state, 'g2');
    expect(own.netEscape.allocations.g2.netFree).toBe(5);
    const roundTrip = deserializeGameState(serializeGameState(state));
    expect(roundTrip.gladiators[1].ensnared).toBe(true);
    expect(roundTrip.netEscape.allocations.g2.netFree).toBe(5);
    expect(tokenState(state.gladiators[0], 0).netHeld).toBe(true);
    expect(tokenState({...state.gladiators[1], ensnared: true}, 1).ensnared).toBe(true);
    expect(droppedItemVisual({kind: 'net'}).label).toBe('Dropped net');
  });
});

describe('1981 review regressions', () => {
  it('treats P* against a shieldless Retiarius holding a trident as a parry (18.1)', () => {
    const state = adjacentRetiarius();
    expect(state.gladiators[0].shield.present).toBe(false);
    applyCrtDamage(state, {
      attackerId: 'g2',
      defenderId: 'g1',
      area: 2,
      result: 'P*',
      attackCf: 4,
      defenseCf: 2,
    }, diceRng([6, 6, 6]));
    expect(state.log.some((entry) => entry.type === 'weaponDropChecked')).toBe(true);
    expect(state.log.some((entry) => entry.type === 'woundCheckResolved')).toBe(false);

    const sword = adjacentRetiarius();
    sword.gladiators[1].shield = {present: false, dropped: true, size: 'small'};
    applyCrtDamage(sword, {
      attackerId: 'g1',
      defenderId: 'g2',
      area: 2,
      result: 'P*',
      attackCf: 4,
      defenseCf: 2,
    }, diceRng([1, 1, 1, 1, 1, 1]));
    expect(sword.log.some((entry) => entry.type === 'woundCheckResolved')).toBe(true);
  });

  it('lays the net in the pre-movement combat-front hex (6.4, 17.5)', () => {
    const back = neighborInDirection(origin, 3);
    let lay = startedMatch();
    lay = placeFacing(lay, 'g1', back, 0);
    lay = placeFacing(lay, 'g2', north, 3);
    lay = pendingNet(lay, '(LN2)', {
      layHex: 2,
      executed: {
        g1: {
          1: {
            notation: 'B(LN2)',
            startPosition: origin,
            position: back,
            startFacing: 0,
            facing: 0,
            path: [origin, back],
          },
        },
        g2: {
          1: {
            notation: 'F',
            startPosition: twoNorth,
            position: north,
            startFacing: 3,
            facing: 3,
            path: [twoNorth, north],
          },
        },
      },
    });
    resolvePendingNetAttacks(lay, diceRng([6, 6, 6]));
    expect(lay.log.some((entry) => entry.type === 'netAttackMissed')).toBe(false);
    expect(lay.log.some((entry) => entry.type === 'netAttackResolved' && entry.kind === 'LN')).toBe(true);
  });

  it('does not apply a net 14.1 stumble to the current combat phase', () => {
    let state = pendingNet(adjacentRetiarius(), '(TN)', {kneeling: true});
    state.gladiators[1].stun = 6;
    resolvePendingNetAttacks(state, diceRng([2, 2, 2, 1]));
    const attack = state.log.find((entry) => entry.type === 'netAttackResolved');
    expect(attack?.result === 'P' || attack?.result === 'P*').toBe(true);
    expect(state.log.find((entry) => entry.type === 'netStumbleCheck')?.stumbled).toBe(true);
    expect(state.gladiators[1].mustStumble).toBe(true);
    expect(state.gladiators[1].posture).not.toBe('prone');
    state = beginCombatPhase(state).state;
    expect(availableCombatFactors(state, 'g2').stumbleLoss).toBe(0);
    expect(availableCombatFactors(state, 'g1').positional).toBe(0);
  });

  it('schedules swing or lay H as a next-phase stumble without an immediate 14.3 fall', () => {
    let swing = pendingNet(adjacentRetiarius(), '(SN)');
    resolvePendingNetAttacks(swing, diceRng([6, 6, 6]));
    const attack = swing.log.find((entry) => entry.type === 'netAttackResolved');
    expect(String(attack?.result).startsWith('H')).toBe(true);
    expect(swing.gladiators[1].mustStumble).toBe(true);
    expect(swing.gladiators[1].posture).not.toBe('prone');
    expect(swing.log.some((entry) => entry.type === 'netStumble' && entry.fell === false)).toBe(true);
    swing = beginCombatPhase(swing).state;
    expect(availableCombatFactors(swing, 'g2').stumbleLoss).toBe(0);
  });

  it('keeps drag CFs secret after a failed escape is revealed', () => {
    let state = adjacentRetiarius();
    state.playMode = 'online';
    state.gladiators[1].ensnared = true;
    state.gladiators[1].ensnaredBy = 'g1';
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'drag',
      allocations: {g2: {netFree: 0, locked: true}},
      locked: {g2: true},
      drag: {g1: {cf: 7, targetId: 'g2', locked: false}},
      revealed: true,
      dragRevealed: false,
    };
    state.log = [
      {type: 'dragCfAllocated', gladiatorId: 'g1', cf: 7, rule: '17.352'},
    ];
    const redacted = getRedactedStateForPlayer(state, 'g2');
    expect(redacted.netEscape.drag.g1.hidden).toBe(true);
    expect(redacted.netEscape.drag.g1.cf).toBeUndefined();
    expect(redacted.log.find((entry) => entry.type === 'dragCfAllocated')?.cf).toBeNull();
    expect(getRedactedStateForPlayer(state, 'g1').netEscape.drag.g1.cf).toBe(7);
  });

  it('refuses a mid-combat net abandon and keeps trident attacks halved until a later combat', () => {
    let state = beginCombatPhase(adjacentRetiarius()).state;
    expect(() => abandonNet(state, 'g1')).toThrow(/end of combat/);
    expect(state.gladiators[0].net.held).toBe(true);
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1}],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = resolveNextCombatAttack(state);
    expect(state.combat.results[0].attackCf).toBe(2);
  });

  it('uses a pass-the-device handoff for hotseat net escape', () => {
    let state = startedMatch(['retiarius', 'medium'], 'hotseat');
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3, {ensnared: true, ensnaredBy: 'g1'});
    state = beginNetEscapeWindow(state);
    expect(state.plotting.stage).toBe('netEscapeHandoff');
    expect(state.netEscape.handoff).toBe(true);
    expect(() => lockNetFree(state, 'g2', 4)).toThrow(/handoff/);
    state = acknowledgeNetEscapeHandoff(state);
    expect(state.netEscape.handoff).toBe(false);
    const locked = lockNetFree(state, 'g2', 12);
    expect(locked.log.some((entry) => entry.type === 'netEscapeResolved')).toBe(true);
  });

  it('keeps a free-hand grabbed net unkickable after it is dropped (17.6)', () => {
    let state = adjacentRetiarius();
    state.gladiators[0].net = {held: false, dropped: true};
    state.gladiators[1].net = {held: true, dropped: false, grabbed: true};
    state.gladiators[1].shield = {present: false, dropped: true, size: 'small'};
    const dropped = dropGrabbedNet(state, {gladiatorId: 'g2', direction: 1});
    const item = dropped.droppedItems.find((entry) => entry.kind === 'net');
    expect(item?.grabbed).toBe(true);
    expect(item?.noKick).toBe(true);
    expect(dropped.gladiators[1].net.held).toBe(false);

    const kickHex = item.position;
    dropped.gladiators[1].position = kickHex;
    dropped.pending = {
      recoveries: [],
      kicks: [{gladiatorId: 'g2', direction: 1, hex: kickHex, writtenActions: 1}],
      netActions: [],
      collisions: [],
    };
    resolveKicks(dropped, diceRng([6]));
    const kick = dropped.log.find((entry) => entry.type === 'itemKickResolved');
    expect(kick?.missed).toBe(true);
    expect(kick?.reason).toMatch(/grabbed nets may not be kicked/);
    expect(dropped.droppedItems.find((entry) => entry.id === item.id)?.position).toEqual(kickHex);
  });

  it('halves trident attacks when the net is gone and a shield is held (18.7)', () => {
    let state = adjacentRetiarius();
    state.gladiators[0].net = {held: false, dropped: true};
    state.gladiators[0].shield = {present: true, dropped: false, size: 'small'};
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1}],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 2, 3: 0, 4: 0, 5: 0},
    });
    state = resolveNextCombatAttack(state);
    expect(state.combat.results[0].allocatedCf).toBe(4);
    expect(state.combat.results[0].attackCf).toBe(2);
  });

  it('lets the original owner recover a dropped grabbed net as his own net (17.6, 12.6)', () => {
    let state = adjacentRetiarius();
    state.gladiators[0].net = {held: false, dropped: true};
    state.gladiators[1].net = {
      held: true,
      dropped: false,
      grabbed: true,
      ownerId: 'g1',
    };
    state.gladiators[1].shield = {present: false, dropped: true, size: 'small'};
    const dropped = dropGrabbedNet(state, {gladiatorId: 'g2', direction: 1});
    const item = dropped.droppedItems.find((entry) => entry.kind === 'net');
    expect(item?.ownerId).toBe('g1');
    expect(item?.grabbed).toBe(true);
    dropped.gladiators[0].position = item.position;
    const recovered = attemptRecovery(
      dropped,
      dropped.gladiators[0],
      item,
      diceRng([1]),
      {recoverHex: item.position, recoverMove: true},
    );
    expect(recovered.recovered).toBe(true);
    expect(dropped.gladiators[0].net).toEqual({held: true, dropped: false, grabbed: false});
    expect(() => dropGrabbedNet(dropped, {gladiatorId: 'g1', direction: 1})).toThrow(/grabbed net/);
  });

  it('allows abandoning the net at the end of a skipped combat phase (18.7)', () => {
    let state = startedMatch();
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', threeNorth, 3);
    const begun = beginCombatPhase(state);
    expect(begun.state.log.some((entry) => entry.type === 'combatSkipped')).toBe(true);
    expect(begun.state.combat?.stage).toBe('resolved');
    expect(begun.state.combat?.skipped).toBe(true);
    expect(() => abandonNet(state, 'g1')).toThrow(/end of combat/);
    const abandoned = abandonNet(begun.state, 'g1');
    expect(abandoned.gladiators[0].net.held).toBe(false);
    expect(abandoned.droppedItems.some((entry) => entry.kind === 'net')).toBe(true);
  });

  it('refuses to drop a grabbed net without an adjacent direction (17.6)', () => {
    let state = adjacentRetiarius();
    state.gladiators[0].net = {held: false, dropped: true};
    state.gladiators[1].net = {held: true, dropped: false, grabbed: true, ownerId: 'g1'};
    expect(() => dropGrabbedNet(state, {gladiatorId: 'g2'})).toThrow(/adjacent hex/);
    expect(() => dropGrabbedNet(state, {gladiatorId: 'g2', direction: 0})).toThrow(/adjacent hex/);
    expect(state.gladiators[1].net.held).toBe(true);
    expect(state.droppedItems ?? []).toHaveLength(0);
  });

  it('refuses abandonNet for a grabbed-net holder and keeps the net unkickable (17.6)', () => {
    let state = adjacentRetiarius();
    state.gladiators[0].net = {held: false, dropped: true};
    state.gladiators[1].net = {held: true, dropped: false, grabbed: true, ownerId: 'g1'};
    state.gladiators[1].shield = {present: false, dropped: true, size: 'small'};
    const ending = beginCombatPhase(state).state;
    ending.combat.stage = 'resolved';
    expect(() => abandonNet(ending, 'g2')).toThrow(/adjacent hex/);
    expect(ending.gladiators[1].net.held).toBe(true);
    expect(ending.gladiators[1].net.grabbed).toBe(true);
    expect(ending.droppedItems ?? []).toHaveLength(0);

    const dropped = dropGrabbedNet(ending, {gladiatorId: 'g2', direction: 1});
    const item = dropped.droppedItems.find((entry) => entry.kind === 'net');
    expect(item?.grabbed).toBe(true);
    expect(item?.noKick).toBe(true);
    dropped.gladiators[1].position = item.position;
    dropped.pending = {
      recoveries: [],
      kicks: [{gladiatorId: 'g2', direction: 1, hex: item.position, writtenActions: 1}],
      netActions: [],
      collisions: [],
    };
    resolveKicks(dropped, diceRng([6]));
    const kick = dropped.log.find((entry) => entry.type === 'itemKickResolved');
    expect(kick?.missed).toBe(true);
    expect(kick?.reason).toMatch(/grabbed nets may not be kicked/);
  });
});

describe('M8 Codex review regressions', () => {
  it('restores the resolution stage after an online net escape with no engagement', () => {
    let state = startedMatch(['retiarius', 'medium'], 'online');
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', threeNorth, 3, {ensnared: true, ensnaredBy: 'g1'});
    state.plotting = {...state.plotting, revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    state = lockNetFree(state, 'g2', 12);
    expect(state.gladiators[1].ensnared).toBe(false);
    expect(state.phaseStep).toBe('combat');
    expect(state.plotting.stage).toBe('resolution');
    expect(() => resolveNextPhase(state)).not.toThrow(/secret plots/);
  });

  it('rejects a second Net Free lock after the escape window advances to drag', () => {
    let state = adjacentRetiarius();
    state.playMode = 'online';
    state.gladiators[1].ensnared = true;
    state.gladiators[1].ensnaredBy = 'g1';
    state = beginNetEscapeWindow(state);
    state = lockNetFree(state, 'g2', 0);
    expect(state.netEscape?.stage).toBe('drag');
    expect(() => lockNetFree(state, 'g2', 0)).toThrow(/freeing|already locked|drag/i);
  });

  it('trips the leftmost swing target across both ranges (17.43)', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'retiarius', name: 'Retiarius', overrides: {armorRoll: 4, characteristics}},
        {type: 'medium', name: 'Right', overrides: {armorRoll: 4, characteristics}},
        {type: 'medium', name: 'Left', overrides: {armorRoll: 4, characteristics}},
      ],
    });
    const farLeft = cube(-2, 0, 2);
    const adjacentRight = cube(1, -1, 0);
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', adjacentRight, 3);
    state = placeFacing(state, 'g3', farLeft, 3);
    state = pendingNet(state, '(SN)', {
      executed: {
        g1: {1: {notation: 'X(SN)', startPosition: origin, position: origin, startFacing: 0, facing: 0, path: [origin]}},
        g2: {1: {notation: 'X', startPosition: adjacentRight, position: adjacentRight, startFacing: 3, facing: 3, path: [adjacentRight]}},
        g3: {1: {notation: 'X', startPosition: farLeft, position: farLeft, startFacing: 3, facing: 3, path: [farLeft]}},
      },
    });
    resolvePendingNetAttacks(state, diceRng([1, 1, 1]));
    const attack = state.log.find((entry) => entry.type === 'netAttackResolved' || entry.type === 'netAttackMissed');
    expect(attack?.targetId ?? attack?.gladiatorId).toBe('g3');
  });

  it('deducts spent net CFs from the escape allocation limit (17.351)', () => {
    let state = adjacentRetiarius();
    state.gladiators[1].ensnared = true;
    state.gladiators[1].ensnaredBy = 'g1';
    state.gladiators[1].cf = {current: 12, max: 12};
    state.gladiators[1].stun = 0;
    state.gladiators[1].netCfSpent = 6;
    state = beginNetEscapeWindow(state);
    expect(() => lockNetFree(state, 'g2', 12)).toThrow(/exceed/i);
    const locked = lockNetFree(state, 'g2', 6);
    expect(locked.netEscape?.allocations?.g2?.netFree ?? locked.gladiators[1].netFree).toBe(6);
  });

  it('does not let the solo AI lock a net escape while the human is the current actor', () => {
    let state = createMatch({
      seed: 1981,
      playMode: 'solo',
      gladiators: [
        {type: 'medium', name: 'Human', controller: 'human', overrides: {armorRoll: 4, characteristics}},
        {type: 'retiarius', name: 'AI Retiarius', controller: 'ai', overrides: {armorRoll: 4, characteristics}},
        {type: 'medium', name: 'AI Medium', controller: 'ai', overrides: {armorRoll: 4, characteristics}},
      ],
    });
    state.gladiators[0].ensnared = true;
    state.gladiators[0].ensnaredBy = 'g2';
    state.gladiators[2].ensnared = true;
    state.gladiators[2].ensnaredBy = 'g2';
    state.plotting = {...state.plotting, revealed: true, stage: 'resolution'};
    state = beginNetEscapeWindow(state);
    if (state.netEscape?.handoff) {
      state = acknowledgeNetEscapeHandoff(state);
    }
    expect(state.netEscape.currentGladiatorId).toBe('g1');
    expect(() => advanceAiControllers(state)).not.toThrow();
    const next = advanceAiControllers(state);
    expect(next.netEscape?.locked?.g1).not.toBe(true);
    expect(next.netEscape?.currentGladiatorId).toBe('g1');
  });

  it('does not let the AI plot a second toss while the net cooldown is active', () => {
    let state = startedMatch(['retiarius', 'medium'], 'solo');
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', threeNorth, 3);
    state.gladiators[0].controller = 'ai';
    const plot = chooseAiTurnPlot(state, 'g1');
    const notations = Object.values(plot.phases);
    let lastToss = -10;
    notations.forEach((notation, index) => {
      if (String(notation).includes('(TN)')) {
        expect(index - lastToss).toBeGreaterThanOrEqual(3);
        lastToss = index;
      }
    });
  });

  it('keeps a broken trident broken after it is thrown and recovered', () => {
    let state = adjacentRetiarius();
    state.gladiators[0].weapon = {
      ...state.gladiators[0].weapon,
      kind: 'trident',
      held: true,
      dropped: false,
      broken: true,
      damaged: true,
      useless: false,
    };
    state.gladiators[0].net = {held: false, dropped: true};
    state = beginCombatPhase(state).state;
    state.combat.revealed = true;
    state.combat.stage = 'revealed';
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const item = state.droppedItems.find((entry) => entry.kind === 'weapon');
    expect(item?.broken).toBe(true);
    expect(item?.weaponKind).toBe('trident');
    state.gladiators[0].position = item.position;
    const recovered = attemptRecovery(
      state,
      state.gladiators[0],
      item,
      diceRng([1]),
      {recoverHex: item.position, recoverMove: true},
    );
    expect(recovered.recovered).toBe(true);
    expect(state.gladiators[0].weapon.broken).toBe(true);
    expect(state.gladiators[0].weapon.kind).toBe('trident');
  });

  it('uses resolved travel, not plotted charge distance, for swing movement modifiers (17.45)', () => {
    let state = adjacentRetiarius();
    state.executed = {
      g1: {1: {notation: 'X(SN)', startPosition: origin, position: origin, startFacing: 0, facing: 0, path: [origin]}},
      g2: {
        1: {
          notation: 'C',
          startPosition: twoNorth,
          position: north,
          startFacing: 3,
          facing: 3,
          path: [twoNorth, north],
        },
      },
    };
    const modifiers = netAttackModifiers(state, state.gladiators[0], state.gladiators[1], 'SN');
    const forward = modifiers.find((entry) => /forwards/.test(entry.reason));
    expect(forward?.drm).toBe(1);
  });

  it('counts only facing changes made in the swing attack hex (17.45)', () => {
    let state = adjacentRetiarius();
    state.executed = {
      g1: {1: {notation: 'X(SN)', startPosition: origin, position: origin, startFacing: 0, facing: 0, path: [origin]}},
      g2: {
        1: {
          notation: '(L)F',
          startPosition: twoNorth,
          position: north,
          startFacing: 3,
          facing: 2,
          path: [twoNorth, north],
        },
      },
    };
    const moved = netAttackModifiers(state, state.gladiators[0], state.gladiators[1], 'SN');
    expect(moved.find((entry) => /facing/.test(entry.reason))).toBeUndefined();

    state.executed.g2[1] = {
      notation: 'X(L)',
      startPosition: north,
      position: north,
      startFacing: 3,
      facing: 2,
      path: [north],
    };
    const stayed = netAttackModifiers(state, state.gladiators[0], state.gladiators[1], 'SN');
    expect(stayed.find((entry) => /facing/.test(entry.reason))?.drm).toBe(2);
  });

  it('does not treat a useless trident as an armed opponent for prone escape (17.354)', () => {
    let state = adjacentRetiarius();
    state = withGladiator(state, 'g2', {ensnared: true, posture: 'prone', ensnaredBy: 'g1'});
    state = withGladiator(state, 'g1', {
      weapon: {kind: 'trident', held: true, dropped: false, broken: true, damaged: true, useless: true},
    });
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'freeing',
      allocations: {g2: {netFree: 0, locked: false}},
      locked: {g2: false},
      drag: {},
      revealed: false,
    };
    const escaped = lockNetFree(state, 'g2', 12);
    expect(escaped.log.some((entry) => entry.type === 'netEscapeBlocked')).toBe(false);
  });

  it('adds Net Loss to a thrown-weapon attack (17.351)', () => {
    let state = adjacentRetiarius();
    state.phaseStep = 'combat';
    state.combat = {stage: 'resolved', revealed: true, attacks: []};
    state = withGladiator(state, 'g2', {
      netLoss: 4,
      position: neighborInDirection(north, 3),
    });
    state = withGladiator(state, 'g1', {
      weapon: {kind: 'sword', held: true, dropped: false},
      position: north,
      facing: 3,
    });
    const thrown = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const hit = thrown.log.find((entry) => entry.type === 'thrownWeaponHit');
    expect(hit?.modifiedRoll).toBe((hit?.dice ?? 0) + (hit?.diceModifier ?? 0) + 4);
  });

  it('preserves captured-net provenance after a missed swing (17.9 / 17.6)', () => {
    let state = adjacentRetiarius();
    state = withGladiator(state, 'g1', {
      type: 'medium',
      net: {held: true, dropped: false, grabbed: true, ownerId: 'g2'},
    });
    state = pendingNet(state, '(SN)');
    resolvePendingNetAttacks(state, diceRng([1, 1, 1]));
    expect(state.gladiators[0].net.held).toBe(true);
    expect(state.gladiators[0].net.grabbed).toBe(true);
    expect(state.gladiators[0].net.ownerId).toBe('g2');
  });

  it('deducts Net Free from the drag allocation limit (17.352)', () => {
    let state = adjacentRetiarius();
    state = withGladiator(state, 'g1', {netFree: 3, cf: {current: 10, max: 10}, stun: 0, netCfSpent: 0});
    state.phaseStep = 'netEscape';
    state.netEscape = {stage: 'drag', drag: {}, allocations: {}, locked: {}};
    expect(() => allocateDragCf(state, 'g1', 8)).toThrow(/exceed remaining CFs 7/);
    expect(allocateDragCf(state, 'g1', 7).netEscape.drag.g1.cf).toBe(7);
  });

  it('adds the 9.34 negative-CF bonus to net CRT rolls', () => {
    let state = pendingNet(adjacentRetiarius(), '(TN)');
    state = withGladiator(state, 'g2', {cf: {current: -3, max: state.gladiators[1].cf.max}});
    resolvePendingNetAttacks(state, diceRng([1, 1, 1]));
    const resolved = state.log.find((entry) => entry.type === 'netAttackResolved');
    expect(resolved).toBeTruthy();
    expect(resolved.negativeCfBonus).toBe(3);
    expect(resolved.modifiedRoll).toBe(resolved.dice + resolved.drmTotal + 3);
  });

  it('uses 8.12 rotation context for net-attack positional modifiers', () => {
    const south = neighborInDirection(origin, 3);
    let open = startedMatch();
    open = placeFacing(open, 'g1', south, 0);
    open = placeFacing(open, 'g2', origin, 0);
    const rotated = {
      ...open,
      combat: {
        engagements: [{
          gladiatorIds: ['g1', 'g2'],
          rotated: {g1: true},
          preRotationFacing: {g2: 0},
        }],
      },
    };
    const openPa = netAttackModifiers(open, open.gladiators[0], open.gladiators[1], 'TN')
      .find((entry) => entry.reason.includes('positional'));
    const rotatedPa = netAttackModifiers(rotated, rotated.gladiators[0], rotated.gladiators[1], 'TN')
      .find((entry) => entry.reason.includes('positional'));
    expect(openPa?.drm ?? 0).toBeGreaterThan(0);
    expect(rotatedPa).toBeUndefined();
  });

  it('adds both 9.34 and Net Loss to thrown-weapon CRT rolls', () => {
    let state = adjacentRetiarius();
    state = {
      ...state,
      phaseStep: 'combat',
      combat: {
        revealed: true,
        stage: 'resolving',
        attacks: [],
        allocations: {g2: {defense: {2: 0}, attacks: [], hidden: false}},
        engagements: [{gladiatorIds: ['g1', 'g2']}],
      },
    };
    state = withGladiator(state, 'g2', {
      position: neighborInDirection(state.gladiators[0].position, state.gladiators[0].facing, 1),
      cf: {current: -2, max: state.gladiators[1].cf.max},
      netLoss: 2,
    });
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 1, area: 2});
    const hit = state.log.find((entry) => entry.type === 'thrownWeaponHit');
    expect(hit).toBeTruthy();
    expect(hit.negativeCfBonus).toBe(2);
    expect(hit.netLossBonus).toBe(2);
    expect(hit.modifiedRoll).toBe(hit.dice + hit.diceModifier + 4);
  });

  it('promotes a spare weapon after the held trident breaks', () => {
    const state = adjacentRetiarius();
    state.gladiators[0].spareWeapon = {kind: 'sword', held: true, dropped: false, recoveredThisPhase: false};
    state.gladiators[1].characteristics = {...characteristics, st: 6};
    const broken = resolveTridentBreakCheck(state, {
      attacker: state.gladiators[0],
      defender: state.gladiators[1],
      rng: diceRng([6, 6, 1, 1, 6]),
    });
    expect(broken.broken).toBe(true);
    expect(state.gladiators[0].weapon.kind).toBe('sword');
    expect(holdsWeapon(state.gladiators[0])).toBe(true);
    expect(state.droppedItems.some((item) => item.weaponKind === 'trident' && item.broken)).toBe(true);
  });

  it('treats a held spare weapon as armed for capture and 17.9 net use', () => {
    let state = adjacentRetiarius();
    state = withGladiator(state, 'g2', {
      weapon: {kind: 'sword', held: false, dropped: true},
      spareWeapon: {kind: 'sword', held: true, dropped: false},
      shield: {...state.gladiators[1].shield, present: true, dropped: false},
    });
    expect(holdsWeapon(state.gladiators[1])).toBe(true);
    expect(validateOrder(state, {...state.gladiators[1], type: 'medium', net: {held: true, dropped: false}}, 'X(TN)').ok).toBe(false);
  });
});

describe('fix-pass net and trident regressions', () => {
  it('keeps the phase-long attack ban after a successful net escape (17.35)', () => {
    let state = pendingNet(adjacentRetiarius(), '(TN)', {kneeling: true});
    resolvePendingNetAttacks(state, diceRng([6, 6, 6]));
    expect(state.gladiators[1].ensnared).toBe(true);
    state.phaseStep = 'netEscape';
    state.netEscape = {
      stage: 'freeing',
      allocations: {g2: {netFree: 0, locked: false}},
      locked: {g2: false},
      drag: {},
      revealed: false,
    };
    const escaped = lockNetFree(state, 'g2', 12);
    expect(escaped.gladiators[1].ensnared).toBe(false);
    expect(canAttackTarget(escaped.gladiators[1], escaped.gladiators[0])).toBe(false);
    const combat = beginCombatPhase(escaped).state;
    expect(() => lockCombatAllocation(combat, 'g2', {
      attacks: [{area: 2, cf: 2, order: 1}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    })).toThrow(/cannot attack/);
    expect(() => throwHeldItem({...combat, combat: {...combat.combat, revealed: true}}, {
      gladiatorId: 'g2',
      kind: 'weapon',
      direction: 1,
      area: 2,
    })).toThrow(/17\.35|ensnared|may not attack/);
  });

  it('halves trident CF when a spare weapon occupies the second hand (18.7)', () => {
    const attacker = {
      type: 'retiarius',
      weapon: {kind: 'trident', held: true, dropped: false},
      spareWeapon: {kind: 'sword', held: true, dropped: false},
      net: {held: false, dropped: true},
      shield: {present: false, dropped: true},
    };
    expect(tridentAttackCf(attacker, 10)).toBe(5);
  });

  it('counts stumble moves that include a turn for the net +2 (8.21)', () => {
    let state = adjacentRetiarius();
    state = {
      ...state,
      executed: {
        g1: {1: {notation: 'X(TN)', startPosition: origin, position: origin, startFacing: 0, facing: 0, path: [origin]}},
        g2: {1: {notation: 'X', startPosition: north, position: north, startFacing: 2, facing: 2, path: [north]}},
      },
    };
    state.gladiators[1].facing = 2;
    const standing = netAttackModifiers(state, state.gladiators[0], state.gladiators[1], 'TN');
    const standingPa = standing.find((entry) => /positional advantage/.test(entry.reason))?.drm ?? 0;

    state.executed.g2[1].notation = 'S(L)';
    const stumbled = netAttackModifiers(state, state.gladiators[0], state.gladiators[1], 'TN');
    const stumbledPa = stumbled.find((entry) => /positional advantage/.test(entry.reason))?.drm ?? 0;
    expect(stumbledPa).toBe(standingPa + 2);

    state.executed.g2[1].notation = '(L)S';
    const turnedFirst = netAttackModifiers(state, state.gladiators[0], state.gladiators[1], 'TN');
    const turnedPa = turnedFirst.find((entry) => /positional advantage/.test(entry.reason))?.drm ?? 0;
    expect(turnedPa).toBe(standingPa + 2);
  });

  it('keeps a promoted spare trident intact when the primary trident breaks (18.5 / 12.6)', () => {
    const state = adjacentRetiarius();
    state.gladiators[0].spareWeapon = {kind: 'trident', held: true, dropped: false, damaged: false, broken: false, recoveredThisPhase: false};
    state.gladiators[1].characteristics = {...characteristics, st: 6};
    const broken = resolveTridentBreakCheck(state, {
      attacker: state.gladiators[0],
      defender: state.gladiators[1],
      rng: diceRng([6, 6, 1, 1, 6]),
    });
    expect(broken.broken).toBe(true);
    expect(state.gladiators[0].weapon.kind).toBe('trident');
    expect(state.gladiators[0].weapon.held).toBe(true);
    expect(state.gladiators[0].weapon.broken).toBeFalsy();
    expect(state.gladiators[0].weapon.dropped).toBeFalsy();
    expect(holdsWeapon(state.gladiators[0])).toBe(true);
    expect(state.droppedItems.filter((item) => item.weaponKind === 'trident' && item.broken)).toHaveLength(1);
  });

  it('keeps unresolved melee attacks after throwing a trident while a spare weapon remains (12.5 / 12.6)', () => {
    let state = adjacentRetiarius();
    state.gladiators[0].net = {held: false, dropped: true};
    state.gladiators[0].spareWeapon = {kind: 'sword', held: true, dropped: false, recoveredThisPhase: false};
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 3, order: 1}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = throwHeldItem(state, {gladiatorId: 'g1', kind: 'weapon', direction: 4, area: 2});
    expect(holdsWeapon(state.gladiators[0])).toBe(true);
    expect(state.combat.attacks.find((attack) => attack.attackerId === 'g1')?.cancelled).toBeFalsy();
  });

  it('uses a usable spare weapon for range when the held primary is a useless trident fragment (18.6)', () => {
    let state = startedMatch();
    state = placeFacing(state, 'g1', origin, 0, {
      net: {held: false, dropped: true},
      weapon: {kind: 'trident', held: true, dropped: false, broken: true, damaged: true, useless: true},
      spareWeapon: {kind: 'trident', held: true, dropped: false, broken: false, damaged: false, useless: false},
    });
    state = placeFacing(state, 'g2', twoNorth, 3);
    expect(holdsWeapon(state.gladiators[0])).toBe(true);
    expect(attackRangeFor(state.gladiators[0])).toBe(2);
    expect(canAttackTarget(state.gladiators[0], state.gladiators[1])).toBe(true);

    state.gladiators[0].spareWeapon = {kind: 'sword', held: true, dropped: false};
    expect(attackRangeFor(state.gladiators[0])).toBe(1);
    expect(canAttackTarget(state.gladiators[0], state.gladiators[1])).toBe(false);
  });

  it('honors a chosen legal net-toss target and keeps the nearest default (17.3)', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'retiarius', name: 'Retiarius', overrides: {armorRoll: 4, characteristics}},
        {type: 'medium', name: 'Near', overrides: {armorRoll: 4, characteristics}},
        {type: 'medium', name: 'Far', overrides: {armorRoll: 4, characteristics}},
      ],
    });
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', twoNorth, 3);
    const toss = (source) => pendingNet(JSON.parse(JSON.stringify(source)), '(TN)', {
      executed: {
        g1: {1: {notation: 'X(TN)', startPosition: origin, position: origin, startFacing: 0, facing: 0, path: [origin]}},
        g2: {1: {notation: 'X', startPosition: north, position: north, startFacing: 3, facing: 3, path: [north]}},
        g3: {1: {notation: 'X', startPosition: twoNorth, position: twoNorth, startFacing: 3, facing: 3, path: [twoNorth]}},
      },
    });

    const chosen = toss(state);
    chosen.pending.netActions[0].targetId = 'g3';
    resolvePendingNetAttacks(chosen, diceRng([1, 1, 1]));
    expect(chosen.log.find((entry) => entry.type === 'netAttackResolved')?.targetId).toBe('g3');

    const nearest = toss(state);
    resolvePendingNetAttacks(nearest, diceRng([1, 1, 1]));
    expect(nearest.log.find((entry) => entry.type === 'netAttackResolved')?.targetId).toBe('g2');
  });

  it('cancels later two-hex attacks after a trident break promotes a spare sword (18.2)', () => {
    let state = startedMatch();
    state = placeFacing(state, 'g1', origin, 0, {
      net: {held: false, dropped: true},
      spareWeapon: {kind: 'sword', held: true, dropped: false, recoveredThisPhase: false},
    });
    state = placeFacing(state, 'g2', twoNorth, 3, {
      characteristics: {...characteristics, st: 6},
    });
    state = beginCombatPhase(state).state;
    state = lockCombatAllocation(state, 'g1', {
      attacks: [{area: 2, cf: 4, order: 1}, {area: 3, cf: 3, order: 2}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = {...state, rngState: 20};
    const first = resolveNextCombatAttack(state);
    expect(first.log.some((entry) => entry.type === 'tridentBreakChecked' && entry.broken)).toBe(true);
    expect(first.gladiators[0].weapon.kind).toBe('sword');
    expect(canAttackTarget(first.gladiators[0], first.gladiators[1])).toBe(false);
    const resolved = resolveNextCombatAttack(first);
    const later = resolved.combat.attacks.find((attack) => attack.attackerId === 'g1' && attack.order === 2);
    expect(later?.cancelled).toBe(true);
    expect(resolved.log.some((entry) => (
      entry.type === 'combatAttackResolved' && entry.attackerId === 'g1' && entry.order === 2
    ))).toBe(false);
  });
});


