import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {describe, expect, it} from 'vitest';
import {
  acknowledgeHandoff,
  advancePhase,
  applyOnlineAction,
  applyWounds,
  beginCombatPhase,
  buildMovementTrace,
  chooseAiPhasePlot,
  chooseCampaignArmament,
  createCampaign,
  createMatch,
  createOnlineRoom,
  createSeededRng,
  cube,
  cubeEquals,
  deserializeGameState,
  dropItem,
  executeMovementStep,
  isInCombatFront,
  joinOnlineRoom,
  lockCombatAllocation,
  neighborInDirection,
  plotPhaseOrder,
  plotTurnPhaseOrder,
  positionalAdvantageForGladiator,
  prepareCampaignMatch,
  prepareCombatSequence,
  redactRoomForSeat,
  resolveCampaignAuction,
  resolveCollisions,
  resolveCombatPhase,
  rollCampaignPairing,
  rolld6,
  selectCampaignFighter,
  serializeGameState,
  applyCampaignMatchResult,
  placeMandatoryBet,
  submitAuctionBids,
} from '../src/engine/index.js';
import {applySeveredArteries} from '../src/engine/damage.js';
import {choosePreferredRecoveryItem} from '../src/engine/equipment.js';
import {pathPreviewFor, previewPoseForPhase} from '../src/ui/arenaView.js';
import {droppedItemVisual} from '../src/ui/visualMap.js';
import {restoredPlotAssignment} from '../src/ui/format.js';

const origin = cube(0, 0, 0);
const south = neighborInDirection(origin, 3);
const north = neighborInDirection(origin, 0);

const withGladiator = (state, id, patch) => ({
  ...state,
  gladiators: state.gladiators.map((gladiator) => (
    gladiator.id === id ? {...gladiator, ...patch} : gladiator
  )),
});

const placeFacing = (state, id, position, facing, extra = {}) =>
  withGladiator(state, id, {position, facing, ...extra});

const rngStateForFirstFace = (face) => {
  for (let candidate = 1; candidate < 200000; candidate += 1) {
    const rng = createSeededRng(0);
    rng.setState(candidate);
    if (rolld6(rng) === face) {
      return candidate;
    }
  }
  throw new Error(`No rng state for face ${face}`);
};

const loadPrecacheHelpers = () => {
  const context = {self: {}, URL, Set};
  vm.runInNewContext(readFileSync(new URL('../public/sw-precache.js', import.meta.url), 'utf8'), context);
  return context.self.SW_PRECACHE;
};

const startedMatch = (types = ['medium', 'heavy']) => createMatch({
  seed: 1981,
  gladiators: types.map((type, index) => ({
    type,
    name: `G${index + 1}`,
    overrides: {
      armorRoll: 4,
      characteristicRolls: [6, 1],
      characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14},
    },
  })),
});

describe('minor backlog issues', () => {
  it('places a queued swap winner as the attacker after an earlier pushback (#41)', () => {
    let state = createMatch({
      seed: 1981,
      gladiators: [
        {type: 'light', name: 'G1', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 4, st: -2, ag: -2, con: 4, w: 10}}},
        {type: 'medium', name: 'G2', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 10, st: 1, ag: 1, con: 4, w: 12}}},
        {type: 'heavy', name: 'G3', overrides: {armorRoll: 4, characteristicRolls: [6, 1], characteristics: {tr: 16, st: 5, ag: 4, con: 4, w: 18}}},
      ],
    });
    state = placeFacing(state, 'g1', origin, 3);
    state = placeFacing(state, 'g2', south, 0);
    state = placeFacing(state, 'g3', north, 3);
    Object.entries({g1: 'F', g2: 'F', g3: 'F'}).forEach(([id, notation]) => {
      state = plotPhaseOrder(state, id, notation);
    });
    state = executeMovementStep(state);
    const swap = state.log.find((entry) => entry.type === 'collisionResolved' && entry.kind === 'swap');
    expect(swap).toBeTruthy();
    expect(swap.attackerId).toBe('g2');
    expect(swap.defenderDisplaced).toBe(true);
    expect(cubeEquals(swap.attackerEntry, south)).toBe(true);
    const g1 = state.gladiators.find((entry) => entry.id === 'g1');
    expect(cubeEquals(g1.position, origin)).toBe(false);
    const stackedAtOrigin = state.gladiators.filter((gladiator) => cubeEquals(gladiator.position, origin));
    expect(stackedAtOrigin.length).toBeLessThan(3);
  });

  it('sets prone facing from the last movement direction after a collision (#42)', () => {
    const high = () => 0.999;
    let advanced = startedMatch(['light', 'heavy']);
    advanced = placeFacing(advanced, 'g1', south, 0, {cf: {current: 1, max: 10}});
    advanced = placeFacing(advanced, 'g2', origin, 3);
    resolveCollisions(
      advanced,
      [
        buildMovementTrace(advanced.gladiators[0], 'F', {position: south, facing: 0}),
        buildMovementTrace(advanced.gladiators[1], 'X', {position: origin, facing: 3}),
      ],
      high,
      {default: 'vacate'},
    );
    const fallen = advanced.gladiators.find((entry) => entry.id === 'g1');
    expect(fallen.posture).toBe('prone');
    expect(cubeEquals(fallen.position, origin)).toBe(true);
    expect(fallen.facing).toBe(3);
    expect(advanced.gladiators.find((entry) => entry.id === 'g2').facing).toBe(3);

    let backward = startedMatch(['light', 'heavy']);
    backward = placeFacing(backward, 'g1', origin, 0, {cf: {current: 1, max: 10}});
    backward = placeFacing(backward, 'g2', south, 0);
    resolveCollisions(
      backward,
      [
        buildMovementTrace(backward.gladiators[0], 'B', {position: origin, facing: 0}),
        buildMovementTrace(backward.gladiators[1], 'X', {position: south, facing: 0}),
      ],
      high,
      {default: 'vacate'},
    );
    const backed = backward.gladiators.find((entry) => entry.id === 'g1');
    expect(backed.posture).toBe('prone');
    expect(cubeEquals(backed.position, south)).toBe(true);
    expect(backed.facing).toBe(3);
  });

  it('keeps 7.51 placement facing when a collision pushback causes prone', () => {
    const high = () => 0.999;
    const entry = neighborInDirection(origin, 1);
    const pushback = neighborInDirection(origin, 4);
    for (let startFacing = 0; startFacing < 6; startFacing += 1) {
      let state = startedMatch(['light', 'heavy']);
      state = placeFacing(state, 'g1', origin, startFacing, {cf: {current: 1, max: 10}});
      state = placeFacing(state, 'g2', entry, 4);
      resolveCollisions(
        state,
        [
          buildMovementTrace(state.gladiators[0], 'X', {position: origin, facing: startFacing}),
          buildMovementTrace(state.gladiators[1], 'F', {position: entry, facing: 4}),
        ],
        high,
        {default: 'occupy'},
      );
      const fallen = state.gladiators.find((item) => item.id === 'g1');
      const attacker = state.gladiators.find((item) => item.id === 'g2');
      expect(fallen.posture).toBe('prone');
      expect(cubeEquals(fallen.position, pushback)).toBe(true);
      expect(fallen.facing).toBe(1);
      expect(attacker.facing).toBe(4);
    }
  });

  it('applies 15.1 from the 7.51 placement facing on every collision-prone path', () => {
    const high = () => 0.999;
    const entry = neighborInDirection(origin, 1);
    const pushback = neighborInDirection(origin, 4);
    const southwest = neighborInDirection(origin, 4);
    const southeast = neighborInDirection(origin, 2);

    let stationaryStay = startedMatch(['light', 'heavy']);
    stationaryStay = placeFacing(stationaryStay, 'g1', origin, 0, {cf: {current: 1, max: 10}});
    stationaryStay = placeFacing(stationaryStay, 'g2', entry, 4);
    resolveCollisions(
      stationaryStay,
      [
        buildMovementTrace(stationaryStay.gladiators[0], 'X', {position: origin, facing: 0}),
        buildMovementTrace(stationaryStay.gladiators[1], 'F', {position: entry, facing: 4}),
      ],
      high,
      {default: 'vacate'},
    );
    const stayed = stationaryStay.gladiators.find((item) => item.id === 'g1');
    expect(stayed.posture).toBe('prone');
    expect(cubeEquals(stayed.position, origin)).toBe(true);
    expect(stayed.facing).toBe(1);

    let forwardPush = startedMatch(['light', 'heavy']);
    forwardPush = placeFacing(forwardPush, 'g1', south, 0, {cf: {current: 1, max: 10}});
    forwardPush = placeFacing(forwardPush, 'g2', origin, 3);
    resolveCollisions(
      forwardPush,
      [
        buildMovementTrace(forwardPush.gladiators[0], 'F', {position: south, facing: 0}),
        buildMovementTrace(forwardPush.gladiators[1], 'X', {position: origin, facing: 3}),
      ],
      high,
      {default: 'occupy'},
    );
    const pushedForward = forwardPush.gladiators.find((item) => item.id === 'g1');
    expect(pushedForward.posture).toBe('prone');
    expect(cubeEquals(pushedForward.position, south)).toBe(true);
    expect(pushedForward.facing).toBe(0);

    let backwardPush = startedMatch(['light', 'heavy']);
    backwardPush = placeFacing(backwardPush, 'g1', origin, 0, {cf: {current: 1, max: 10}});
    backwardPush = placeFacing(backwardPush, 'g2', south, 0);
    resolveCollisions(
      backwardPush,
      [
        buildMovementTrace(backwardPush.gladiators[0], 'B', {position: origin, facing: 0}),
        buildMovementTrace(backwardPush.gladiators[1], 'X', {position: south, facing: 0}),
      ],
      high,
      {default: 'occupy'},
    );
    const pushedBack = backwardPush.gladiators.find((item) => item.id === 'g1');
    expect(pushedBack.posture).toBe('prone');
    expect(cubeEquals(pushedBack.position, origin)).toBe(true);
    expect(pushedBack.facing).toBe(3);

    let bothOccupy = startedMatch(['medium', 'heavy']);
    bothOccupy = placeFacing(bothOccupy, 'g1', southwest, 1, {cf: {current: 1, max: 10}});
    bothOccupy = placeFacing(bothOccupy, 'g2', southeast, 5);
    resolveCollisions(
      bothOccupy,
      [
        buildMovementTrace(bothOccupy.gladiators[0], 'F', {position: southwest, facing: 1}),
        buildMovementTrace(bothOccupy.gladiators[1], 'F', {position: southeast, facing: 5}),
      ],
      high,
      {default: 'occupy'},
    );
    const occupyFallen = bothOccupy.gladiators.find((item) => item.id === 'g1');
    expect(occupyFallen.posture).toBe('prone');
    expect(cubeEquals(occupyFallen.position, neighborInDirection(origin, 5))).toBe(true);
    expect(occupyFallen.facing).toBe(2);

    let bothVacate = startedMatch(['medium', 'heavy']);
    bothVacate = placeFacing(bothVacate, 'g1', southwest, 1, {cf: {current: 1, max: 10}});
    bothVacate = placeFacing(bothVacate, 'g2', southeast, 5);
    resolveCollisions(
      bothVacate,
      [
        buildMovementTrace(bothVacate.gladiators[0], 'F', {position: southwest, facing: 1}),
        buildMovementTrace(bothVacate.gladiators[1], 'F', {position: southeast, facing: 5}),
      ],
      high,
      {default: 'vacate'},
    );
    const vacateFallen = bothVacate.gladiators.find((item) => item.id === 'g1');
    expect(vacateFallen.posture).toBe('prone');
    expect(cubeEquals(vacateFallen.position, origin)).toBe(true);
    expect(vacateFallen.facing).toBe(5);

    let movingAttacker = startedMatch(['heavy', 'light']);
    movingAttacker = placeFacing(movingAttacker, 'g1', entry, 4);
    movingAttacker = placeFacing(movingAttacker, 'g2', origin, 2, {cf: {current: 1, max: 10}});
    resolveCollisions(
      movingAttacker,
      [
        buildMovementTrace(movingAttacker.gladiators[0], 'F', {position: entry, facing: 4}),
        buildMovementTrace(movingAttacker.gladiators[1], 'X', {position: origin, facing: 2}),
      ],
      high,
      {default: 'occupy'},
    );
    const lightDefender = movingAttacker.gladiators.find((item) => item.id === 'g2');
    expect(lightDefender.posture).toBe('prone');
    expect(cubeEquals(lightDefender.position, pushback)).toBe(true);
    expect(lightDefender.facing).toBe(1);
    expect(movingAttacker.gladiators.find((item) => item.id === 'g1').facing).toBe(4);
  });

  it('precaches linked app assets and never caches API responses (#43)', () => {
    const helpers = loadPrecacheHelpers();
    const html = `
      <link rel="stylesheet" href="/css/app.scss">
      <script type="module" src="/js/main.js"></script>
      <script src="/api/rooms"></script>
      <script src="https://cdn.example/x.js"></script>
    `;
    expect(helpers.assetUrlsFromHtml(html, 'https://gladiator.local')).toEqual([
      '/css/app.scss',
      '/js/main.js',
    ]);
    expect(helpers.assetUrlsFromJs(
      'import {startApp} from "../src/ui/app.js";\nimport("/assets/chunk.js");',
      'https://gladiator.local',
      '/js/main.js',
    )).toEqual(['/src/ui/app.js', '/assets/chunk.js']);
    expect(helpers.sameOriginPath('/api/rooms', 'https://gladiator.local')).toBeNull();

    const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
    expect(worker).toContain("fetch('/index.html'");
    expect(worker).toContain('assetUrlsFromHtml');
    expect(worker).toContain("url.pathname.startsWith('/api/')");
    expect(worker).toContain('skipWaiting');
    expect(worker).toMatch(/fetch\(request\)[\s\S]*caches\.match/);
    expect(worker).toContain("console.error(SW_PRECACHE_FAILED, errorClass)");
    expect(worker).not.toMatch(/cache\.put\([^)]*\/api\//);
  });

  it('lets the recoverer choose which reachable dropped item to pick up (#44)', () => {
    let state = startedMatch(['light', 'medium']);
    state = withGladiator(state, 'g1', {
      position: origin,
      facing: 0,
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      shield: {...state.gladiators[0].shield, present: false, dropped: true},
      characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12},
    });
    state = withGladiator(state, 'g2', {position: neighborInDirection(origin, 0, 4), facing: 3});
    state = dropItem(state, {id: 'drop-shield', kind: 'shield', ownerId: 'g1', position: origin, shieldSize: 'small'});
    state = dropItem(state, {id: 'drop-sword', kind: 'weapon', ownerId: 'g1', position: origin, weaponKind: 'sword'});
    const sword = state.droppedItems.find((item) => item.id === 'drop-sword');
    const shield = state.droppedItems.find((item) => item.id === 'drop-shield');
    expect(choosePreferredRecoveryItem(state.gladiators[0], [shield, sword]).id).toBe('drop-sword');

    state = plotPhaseOrder(state, 'g1', {notation: 'R', recover: true, recoverItemId: 'drop-sword'});
    state = plotPhaseOrder(state, 'g2', 'X');
    state = {...state, rngState: rngStateForFirstFace(1)};
    state = advancePhase(state);
    const attempt = state.log.find((entry) => entry.type === 'itemRecoveryAttempted' && entry.gladiatorId === 'g1');
    expect(attempt).toBeTruthy();
    expect(attempt.itemId).toBe('drop-sword');
    if (attempt.recovered) {
      expect(state.gladiators[0].weapon.held).toBe(true);
      expect(state.droppedItems.some((item) => item.id === 'drop-sword')).toBe(false);
      expect(state.droppedItems.some((item) => item.id === 'drop-shield')).toBe(true);
    }

    let plotted = createMatch({
      seed: 1981,
      playMode: 'hotseat',
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    plotted = acknowledgeHandoff(plotted);
    plotted = plotTurnPhaseOrder(plotted, 'g1', 1, {notation: 'X', recover: true, recoverItemId: 'drop-sword'});
    expect(plotted.plots.g1[1]).toMatchObject({recover: true, recoverItemId: 'drop-sword'});
    const restored = deserializeGameState(serializeGameState(plotted));
    expect(restored.plots.g1[1].recoverItemId).toBe('drop-sword');
    const undone = restoredPlotAssignment(plotted.plots.g1[1]);
    expect(undone.recoverItemId).toBe('drop-sword');

    let aiState = createMatch({
      seed: 7,
      playMode: 'solo',
      gladiators: [
        {type: 'medium', name: 'Human', controller: 'human', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'AI', controller: 'ai', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 6, con: 4, w: 12}}},
      ],
    });
    aiState = withGladiator(aiState, 'g2', {
      weapon: {kind: 'sword', held: false, dropped: true, recoveredThisPhase: false},
      shield: {...aiState.gladiators[1].shield, present: false, dropped: true},
    });
    aiState = dropItem(aiState, {id: 'ai-shield', kind: 'shield', ownerId: 'g2', position: aiState.gladiators[1].position, shieldSize: 'large'});
    aiState = dropItem(aiState, {id: 'ai-sword', kind: 'weapon', ownerId: 'g2', position: aiState.gladiators[1].position, weaponKind: 'sword'});
    const choice = chooseAiPhasePlot(aiState, 'g2', {rng: createSeededRng(2), style: 'balanced'});
    expect(choice.recover || String(choice.notation).includes('R')).toBe(true);
    expect(choice.recoverItemId).toBe('ai-sword');
  });

  it('restores the Attempt recovery flag when undoing an online plot (#45)', () => {
    const created = createOnlineRoom({
      code: 'GLAD-4K9P',
      origin: 'https://example.test',
      matchOptions: {
        seed: 1981,
        gladiators: [
          {id: 'g1', playerId: 'p1', name: 'Spartacus', type: 'medium', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
          {id: 'g2', playerId: 'p2', name: 'Crixus', type: 'medium', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        ],
      },
    });
    const joined = joinOnlineRoom(created);
    let room = joined.room;
    const host = created.seats[0];
    room = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      action: {type: 'plotPhase', gladiatorId: 'g1', phase: 1, notation: 'X', recover: true, recoverItemId: 'drop-sword'},
    }).room;
    const previous = room.state.plots.g1[1];
    expect(previous).toMatchObject({notation: 'X', recover: true, recoverItemId: 'drop-sword'});
    room = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      action: {type: 'plotPhase', gladiatorId: 'g1', phase: 1, notation: 'F', recover: false},
    }).room;
    expect(room.state.plots.g1[1].recover).toBe(false);

    room = applyOnlineAction(room, {
      seatToken: host.seatToken,
      expectedVersion: room.version,
      action: {type: 'plotPhase', gladiatorId: 'g1', phase: 1, notation: previous},
    }).room;
    expect(room.state.plots.g1[1]).toMatchObject({notation: 'X', recover: true, recoverItemId: 'drop-sword'});

    const guestView = redactRoomForSeat(room, joined.seat);
    expect(guestView.state.plots.g1[1]).toEqual({hidden: true});
    expect(JSON.stringify(guestView)).not.toContain('drop-sword');
  });

  it('draws a dropped shield from shieldSize after a spare of another size is promoted (#46)', () => {
    expect(droppedItemVisual(
      {kind: 'shield', shieldSize: 'small'},
      {shield: {size: 'large', present: true}},
    )).toMatchObject({kind: 'shield', shieldSize: 'small'});
    expect(droppedItemVisual(
      {kind: 'shield', size: 'small'},
      {shield: {size: 'large'}},
    ).shieldSize).toBe('small');
  });

  it('previews a later plotted phase from the pose after earlier orders (#47)', () => {
    let state = createMatch({
      seed: 1981,
      playMode: 'hotseat',
      gladiators: [
        {type: 'medium', name: 'A', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'B', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    state = acknowledgeHandoff(state);
    state = placeFacing(state, 'g1', origin, 0);
    state = plotTurnPhaseOrder(state, 'g1', 1, 'F');
    const afterFirst = neighborInDirection(origin, 0);
    const pose = previewPoseForPhase(state, state.gladiators[0], 2);
    expect(cubeEquals(pose.position, afterFirst)).toBe(true);
    const path = pathPreviewFor(state, 0, {standard: 'F'}, 2);
    expect(path.length).toBeGreaterThan(1);
    expect(cubeEquals(path[0], afterFirst)).toBe(true);
    expect(cubeEquals(path[0], origin)).toBe(false);

    const hidden = {
      ...state,
      plots: {
        ...state.plots,
        g2: {1: {hidden: true}, 2: {hidden: true}},
      },
    };
    const hiddenPose = previewPoseForPhase(hidden, hidden.gladiators[1], 2);
    expect(cubeEquals(hiddenPose.position, hidden.gladiators[1].position)).toBe(true);

    const afterResolved = {
      ...state,
      phase: 2,
      plotting: {
        ...(state.plotting ?? {}),
        revealed: false,
        replot: {phase: 2, gladiatorIds: ['g1']},
      },
      gladiators: state.gladiators.map((gladiator) => (
        gladiator.id === 'g1' ? {...gladiator, position: afterFirst, facing: 0, posture: 'prone'} : gladiator
      )),
    };
    const replotPose = previewPoseForPhase(afterResolved, afterResolved.gladiators[0], 2);
    expect(cubeEquals(replotPose.position, afterFirst)).toBe(true);
    expect(cubeEquals(replotPose.position, neighborInDirection(afterFirst, 0))).toBe(false);
    const replotPath = pathPreviewFor(afterResolved, 0, {standard: 'KN'}, 2);
    expect(replotPath.length).toBeGreaterThan(0);
    expect(cubeEquals(replotPath[0], afterFirst)).toBe(true);
  });

  it('keeps a converted 20.5 DRM after the other attacker’s pending attacks are cancelled (#49)', () => {
    let state = createMatch({
      seed: 1981,
      playerCount: 3,
      gladiators: [
        {type: 'medium', name: 'G1', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'G2', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
        {type: 'medium', name: 'G3', overrides: {armorRoll: 4, characteristics: {tr: 8, st: 2, ag: 3, con: 4, w: 12}}},
      ],
    });
    state = placeFacing(state, 'g1', origin, 0);
    state = placeFacing(state, 'g2', north, 3);
    state = placeFacing(state, 'g3', south, 0);
    state = beginCombatPhase(state).state;
    const single = state.gladiators.find((entry) => entry.id === 'g1');
    const outsider = ['g2', 'g3']
      .map((id) => state.gladiators.find((entry) => entry.id === id))
      .find((entry) => !isInCombatFront(single, entry, 1));
    const insider = ['g2', 'g3'].find((id) => id !== outsider.id);
    state = withGladiator(state, outsider.id, {cf: {current: 10, max: 10}});
    const pa = positionalAdvantageForGladiator(state, outsider.id, 'g1');
    expect(pa.total).toBeGreaterThan(0);
    state = lockCombatAllocation(state, outsider.id, {
      attacks: [
        {area: 1, cf: 1, order: 1, targetId: 'g1'},
        {area: 2, cf: 5, order: 2, targetId: 'g1'},
      ],
      defense: {1: 0, 2: 4, 3: 0, 4: 0, 5: 0},
      twentyFiveDrmOrder: 2,
    });
    state = lockCombatAllocation(state, insider, {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g1'}],
      defense: {1: 1, 2: 1, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g1', {
      attacks: [],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    expect(state.combat.allocations[outsider.id].twentyFiveApplied).toBe(true);
    state = prepareCombatSequence(state);
    state.combat.attacks
      .filter((attack) => attack.attackerId === insider)
      .forEach((attack) => {
        attack.cancelled = true;
      });
    state = resolveCombatPhase(state);
    const marked = (state.combat.results ?? []).find((entry) =>
      entry.attackerId === outsider.id && entry.order === 2,
    );
    expect(marked).toBeTruthy();
    expect(marked.positionalDrm).toBe(pa.total);
  });

  it('applies a converted 20.5 DRM only against the defender it was converted for', () => {
    let state = createMatch({
      seed: 1981,
      advancedGame: true,
      gladiators: [
        {type: 'retiarius', name: 'G1', overrides: {armorRoll: 4, characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14}}},
        {type: 'medium', name: 'G2', overrides: {armorRoll: 4, characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14}}},
        {type: 'medium', name: 'G3', overrides: {armorRoll: 4, characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14}}},
        {type: 'medium', name: 'G4', overrides: {armorRoll: 4, characteristics: {tr: 12, st: 2, ag: 1, con: 4, w: 14}}},
      ],
    });
    state = placeFacing(state, 'g1', cube(-1, -1, 2), 3);
    state = placeFacing(state, 'g2', origin, 0);
    state = placeFacing(state, 'g3', north, 3);
    state = placeFacing(state, 'g4', cube(-3, 1, 2), 5);
    state.executed = {
      g1: {1: {notation: 'X'}},
      g2: {1: {notation: 'X'}},
      g3: {1: {notation: 'X'}},
      g4: {1: {notation: 'S'}},
    };
    state.phase = 1;
    state = beginCombatPhase(state).state;
    const convertedPa = positionalAdvantageForGladiator(state, 'g1', 'g2');
    const lonePa = positionalAdvantageForGladiator(state, 'g1', 'g4');
    expect(convertedPa.total).toBeGreaterThan(0);
    expect(lonePa.total).toBe(6);
    expect(isInCombatFront(state.gladiators.find((entry) => entry.id === 'g4'), state.gladiators.find((entry) => entry.id === 'g1'), 1)).toBe(false);
    state = lockCombatAllocation(state, 'g1', {
      attacks: [
        {area: 2, cf: 2, order: 1, targetId: 'g2'},
        {area: 2, cf: 2, order: 2, targetId: 'g4'},
      ],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
      twentyFiveDrmOrder: 2,
    });
    state = lockCombatAllocation(state, 'g3', {
      attacks: [{area: 2, cf: 2, order: 1, targetId: 'g2'}],
      defense: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0},
    });
    state = lockCombatAllocation(state, 'g2', {attacks: [], defense: {}});
    state = lockCombatAllocation(state, 'g4', {attacks: [], defense: {}});
    expect(state.combat.allocations.g1.twentyFiveApplied).toBe(true);
    state = prepareCombatSequence(state);
    state.combat.attacks
      .filter((attack) => attack.attackerId === 'g3')
      .forEach((attack) => {
        attack.cancelled = true;
      });
    state = resolveCombatPhase(state);
    const vsSingle = (state.combat.results ?? []).find((entry) =>
      entry.attackerId === 'g1' && entry.defenderId === 'g2',
    );
    const vsLone = (state.combat.results ?? []).find((entry) =>
      entry.attackerId === 'g1' && entry.defenderId === 'g4',
    );
    expect(vsSingle).toBeTruthy();
    expect(vsLone).toBeTruthy();
    expect(vsSingle.positionalDrm).toBe(convertedPa.total);
    expect(vsLone.positionalDrm).toBe(0);
    expect(vsLone.rule).toBe('8.5');
  });

  it('does not record a later severed-artery bleed kill as a fast kill (#50)', () => {
    let state = startedMatch();
    const defender = state.gladiators[1];
    defender.woundCapacity = 4;
    defender.wounds = {1: 0, 2: 3, 3: 0, 4: 0, 5: 0};
    defender.woundHits = {1: 0, 2: 1, 3: 0, 4: 0, 5: 0};
    defender.severedArteries = [{area: 2, turn: 1, phase: 1}];
    state.turn = 1;
    state.phase = 2;
    applySeveredArteries(state);
    expect(state.gladiators[1].alive).toBe(false);
    expect(state.gladiators[1].campaignKill.hits).toBe(1);
    expect(state.gladiators[1].campaignKill.kind).not.toBe('fast');
    expect(state.gladiators[1].campaignKill.kind).toBeNull();

    let slow = startedMatch();
    slow.gladiators[1].woundCapacity = 4;
    applyWounds(slow, slow.gladiators[1], 2, 1);
    applyWounds(slow, slow.gladiators[1], 2, 1);
    slow.gladiators[1].wounds[2] = 3;
    slow.gladiators[1].severedArteries = [{area: 2, turn: 1, phase: 1}];
    slow.phase = 2;
    applySeveredArteries(slow);
    expect(slow.gladiators[1].campaignKill.kind).toBe('slow');
  });

  it('applies a multi-lot auction submission only when every bid is legal (#51)', () => {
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
    campaign = applyCampaignMatchResult(prepared, {
      status: 'ended',
      turn: 1,
      winnerId: null,
      victory: {winnerId: null, draw: true, missus: []},
      gladiators: [
        {id: 'g1', alive: false, wounds: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}, woundHits: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}},
        {id: 'g2', alive: false, wounds: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}, woundHits: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}},
      ],
    });
    expect(campaign.auction.lots).toHaveLength(2);
    campaign.players.find((player) => player.id === firstOwner).sesterces = 10000;
    const [lotA, lotB] = campaign.auction.lots;
    expect(() => submitAuctionBids(campaign, [
      {ownerId: firstOwner, lotId: lotA.id, amount: 7000},
      {ownerId: firstOwner, lotId: lotB.id, amount: 7000},
    ])).toThrow(/treasury/);
    expect(campaign.auction.lots[0].bids[firstOwner]).toBeUndefined();
    expect(campaign.auction.lots[1].bids[firstOwner]).toBeUndefined();

    const accepted = submitAuctionBids(campaign, [
      {ownerId: firstOwner, lotId: lotA.id, amount: 4000},
      {ownerId: firstOwner, lotId: lotB.id, amount: 4000},
    ]);
    expect(accepted.auction.lots[0].bids[firstOwner]).toBe(4000);
    expect(accepted.auction.lots[1].bids[firstOwner]).toBe(4000);
    const resolved = resolveCampaignAuction(accepted);
    expect(resolved.auction?.open).not.toBe(true);
  });
});
