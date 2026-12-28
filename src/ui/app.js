import {bindDiceUi} from '../../js/gladiator/die.js';
import {
  applyAssignedSetupShield,
  advanceAiControllers,
  canStartMatch,
  applyCampaignMatchResult,
  submitAuctionBids,
  campaignMatchOptions,
  chooseCampaignArmament,
  createCampaign,
  createEmptyState,
  createSetupDraft,
  healPendingGladiators,
  isAiControlled,
  matchOptionsFromDraft,
  offerCampaignOdds,
  placeMandatoryBet,
  placeSideBet,
  prepareCampaignMatch,
  reduce,
  resolveCampaignAuction,
  rollCampaignPairing,
  selectCampaignFighter,
  spendExperience,
  remainingAllowance,
  remainingTurnPlotAllowance,
  itemsReachableOnPath,
  poseAfterEarlierPlots,
  previewOrderGeometry,
  rollSetupGladiator,
  setSetupPlayerCount,
  setSetupPlayMode,
  setSetupAdvancedGame,
  setSetupCombatMode,
  setSetupSeed,
  updateSetupGladiator,
  validateOrder,
  validateTurnPlot,
  verifySetupShield,
  cubeDistance,
  isInCombatFront,
  areEnemies,
} from '../engine/index.js';
import {bindArenaSelection, renderArena, syncGladiatorSelect} from './arenaView.js';
import {
  applyCombatDraftAdjust,
  applyCombatDraftDrm,
  applyCombatDraftOrder,
  combatActor,
  defaultCombatDraft,
  renderCombatPanel,
} from './combatView.js';
import {renderLogSheets} from './logSheetView.js';
import {combatResolutionActorId, escapeHtml, logAiProgressFailure, onlineSelectedIndexAfterRender, reactionTimerAction, recoverImpliedByNotation, restoredPlotAssignment, selectionAfterBodyAreaFocus, setupChangeRequiresRender, victoryBannerHtml} from './format.js';
import {
  currentPlotter,
  isSecretPlay,
  renderModeBar,
  renderPlotStrip,
  renderPrivacyCurtain,
  renderResolutionBar,
  matchActionActorId,
  soloActorId,
  viewerState,
} from './plotView.js';
import {renderSetupView} from './setupView.js';
import {renderCampaignView} from './campaignView.js';
import {renderGuidedStepBanner} from './guideView.js';
import {renderMissusPanel} from './missusView.js';
import {netEscapeActor, renderNetEscapePanel} from './netView.js';
import {
  createOnlineRoomRequest,
  inviteLinkFor,
  joinOnlineRoomRequest,
  loadSeatSession,
  newActionId,
  pollOnlineRoomRequest,
  roomCodeFromLocation,
  saveSeatSession,
  onlineResponseIsCurrent,
  shouldApplyOnlinePayload,
  submitOnlineActionRequest,
  writeRoomQuery,
} from './onlineClient.js';
import {renderOnlineLobby} from './onlineView.js';
import {setOnlineViewerId} from './plotView.js';
import {createSaveStore} from '../engine/persistence.js';
import {createBrowserSaveStorage} from './browserSaveStorage.js';
import {renderResumeBanner, renderSavePanel} from './saveLoadView.js';
import {renderCombatLog} from './combatLogView.js';
import {renderRulesDrawer} from './rulesDrawerView.js';
import {
  actionButtonLabel,
  selectedActionExplanation,
  shouldClearSelectedAction,
  formatOrderPlain,
  plainOrderHint,
  visibleActionControls,
} from './actionCatalog.js';

let recoverDraft = false;
let recoverItemDraft = null;
let netEscapeDraft = {netFree: 0, cf: 0};

const emptyDraftOrder = () => ({
  standard: null,
  rollDirection: null,
  quick: false,
  turnsBefore: [],
  turnsAfter: [],
  kick: null,
  net: null,
  layHex: null,
  targetId: null,
});

const notationFromDraft = (draft) => {
  const tokens = [];
  draft.turnsBefore.forEach((turn) => tokens.push(`(${turn})`));
  if (draft.quick) {
    tokens.push('(Q)');
  }
  if (draft.standard === 'RO' && draft.rollDirection) {
    tokens.push(`RO-${draft.rollDirection}`);
  } else if (draft.standard) {
    tokens.push(draft.standard);
  }
  draft.turnsAfter.forEach((turn) => tokens.push(`(${turn})`));
  if (draft.kick) {
    tokens.push(`(K${draft.kick})`);
  }
  if (draft.net === 'LN' && draft.layHex) {
    tokens.push(`(LN${draft.layHex})`);
  } else if (draft.net) {
    tokens.push(`(${draft.net})`);
  }
  return tokens.join('');
};

export const startApp = () => {
  const setupRoot = document.getElementById('setup-root');
  const campaignRoot = document.getElementById('campaign-root');
  const lobbyRoot = document.getElementById('online-lobby-root');
  const matchRoot = document.getElementById('match-root');
  const logRoot = document.getElementById('log-sheets');
  const canvas = document.getElementById('canvas');
  const gladiatorSelect = document.getElementById('gladiator');
  const newMatchButton = document.getElementById('new-match');
  const hint = document.getElementById('order-hint');
  const preview = document.getElementById('order-preview');
  const modeBarRoot = document.getElementById('mode-bar-root');
  const curtainRoot = document.getElementById('privacy-curtain');
  const plotStripRoot = document.getElementById('plot-strip-root');
  const resolutionRoot = document.getElementById('resolution-root');
  const combatRoot = document.getElementById('combat-root');
  const actionLogRoot = document.getElementById('action-log-root');
  const victoryRoot = document.getElementById('victory-root');
  const guidedRoot = document.getElementById('guided-step-root');
  const resumeRoot = document.getElementById('resume-banner-root');
  const savePanelRoot = document.getElementById('save-panel-root');
  const rulesRoot = document.getElementById('rules-drawer-root');
  const saveStore = createSaveStore({storage: createBrowserSaveStorage()});
  const sandboxActions = document.getElementById('sandbox-phase-actions');
  const gladiatorPicker = document.getElementById('gladiator-picker');
  const arenaControls = matchRoot.querySelector('.arena-controls');

  let draft = createSetupDraft({playerCount: 2});
  let game = createEmptyState();
  let campaign = null;
  let campaignError = '';
  let campaignSetup = {
    mode: 'experience',
    playerCount: 2,
    playMode: 'hotseat',
    seed: 1981,
    matchLimit: 10,
  };
  let selectedIndex = 0;
  let inspectingOtherSheet = false;
  let onlineEpoch = 0;
  let scrollLogSheet = false;
  let view = 'setup';
  let orderDraft = emptyDraftOrder();
  let lastSelectedAction = null;
  let lastExplanationContext = null;
  let explanationMatchSerial = 0;
  let explanationLoadId = 0;
  let selectedPhase = 1;
  let plotHistory = [];
  let autoPlayTimer = null;
  let reactionTimer = null;
  let reactionDeadline = null;
  let reactionPlotterId = null;
  let combatDraft = null;
  let combatDraftOwner = null;
  let savePanelOpen = false;
  let saveStatus = '';
  let rulesOpen = false;
  let rulesQuery = '';
  let rulesSection = 'sequence';
  let combatLogFilter = 'all';
  let combatLogOpen = typeof window === 'undefined' ? true : window.innerWidth > 430;
  let online = null;
  let lobby = null;
  let pollTimer = null;
  let pollInFlight = false;
  let focusedArea = null;

  const selectedGladiator = () => game.gladiators[selectedIndex];

  const refreshArenaPreview = () => {
    if (view === 'match') {
      renderMatch();
    }
  };

  const showHint = (message) => {
    const text = plainOrderHint(message ?? '');
    hint.hidden = !text;
    hint.textContent = text;
  };

  const showView = () => {
    const inMatch = view === 'match';
    setupRoot.hidden = view !== 'setup';
    if (campaignRoot) {
      campaignRoot.hidden = view !== 'campaign';
    }
    if (lobbyRoot) {
      lobbyRoot.hidden = view !== 'lobby';
    }
    matchRoot.hidden = !inMatch;
    newMatchButton.hidden = !inMatch;
  };

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const applyOnlinePayload = (payload, {enterMatch = false} = {}) => {
    if (!shouldApplyOnlinePayload(online, payload)) {
      return;
    }
    if (!payload || payload.unchanged) {
      if (payload?.waitingForOpponent != null && online) {
        online.waitingForOpponent = payload.waitingForOpponent;
        online.version = payload.version ?? online.version;
        online.status = payload.status ?? online.status;
      }
      return;
    }
    online = {
      ...(online ?? {}),
      code: payload.code,
      version: payload.version,
      status: payload.status,
      waitingForOpponent: payload.waitingForOpponent,
      inviteUrl: payload.inviteUrl ?? inviteLinkFor(payload.code),
      seats: payload.seats,
      seatToken: payload.seatToken ?? online?.seatToken,
      gladiatorId: payload.seat?.gladiatorId ?? online?.gladiatorId,
      playerId: payload.seat?.playerId ?? online?.playerId,
    };
    if (online.seatToken) {
      saveSeatSession(online);
    }
    setOnlineViewerId(online.gladiatorId);
    if (payload.state) {
      game = payload.state;
    }
    lobby = {
      mode: 'host',
      code: online.code,
      inviteUrl: online.inviteUrl,
      seats: online.seats,
      status: online.status,
      waitingForOpponent: online.waitingForOpponent,
    };
    writeRoomQuery(online.code);
    if (enterMatch || online.status === 'playing' || online.status === 'ended') {
      view = 'match';
      lobby = null;
    } else if (online.status === 'waiting') {
      view = 'lobby';
    }
  };

  const pollOnline = async () => {
    if (!online?.code || !online?.seatToken || pollInFlight) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    pollInFlight = true;
    const startedEpoch = onlineEpoch;
    try {
      const payload = await pollOnlineRoomRequest(online.code, online.seatToken, online.version);
      if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
        return;
      }
      const previousVersion = online.version;
      applyOnlinePayload(payload);
      if (!payload.unchanged || payload.version !== previousVersion) {
        render();
      } else if (view === 'lobby') {
        render();
      }
    } catch (error) {
      if (onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
        showHint(error.message);
      }
    } finally {
      pollInFlight = false;
    }
  };

  const startPolling = () => {
    stopPolling();
    pollTimer = setInterval(pollOnline, 1200);
  };

  const submitOnline = async (action) => {
    if (!online?.code || !online?.seatToken) {
      throw new Error('You are not seated in an online room.');
    }
    const startedEpoch = onlineEpoch;
    const payload = await submitOnlineActionRequest(online.code, online.seatToken, {
      expectedVersion: online.version,
      actionId: newActionId(),
      action: {
        ...action,
        gladiatorId: action.gladiatorId ?? online.gladiatorId,
      },
    });
    if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
      return payload;
    }
    applyOnlinePayload(payload, {enterMatch: true});
    orderDraft = emptyDraftOrder();
    recoverDraft = false;
    recoverItemDraft = null;
    showHint('');
    renderMatch();
    return payload;
  };

  const stopAutoPlay = () => {
    if (autoPlayTimer) {
      clearTimeout(autoPlayTimer);
      autoPlayTimer = null;
    }
  };

  const stopReactionTimer = () => {
    if (reactionTimer) {
      clearInterval(reactionTimer);
      reactionTimer = null;
    }
    reactionDeadline = null;
    reactionPlotterId = null;
    const clock = document.getElementById('reaction-clock');
    if (clock) {
      clock.hidden = true;
      clock.textContent = '';
    }
  };

  const tickReactionClock = () => {
    const clock = document.getElementById('reaction-clock');
    if (!clock || reactionDeadline == null) {
      return;
    }
    const left = Math.max(0, Math.ceil((reactionDeadline - Date.now()) / 1000));
    clock.hidden = false;
    clock.textContent = `${left}s`;
    if (left <= 0) {
      stopReactionTimer();
      showHint('Reaction time elapsed (6.5). Finish the plot and lock in.');
    }
  };

  const startReactionTimer = () => {
    const seconds = game.plotting?.reactionTimeSeconds;
    const plotter = currentPlotter(game);
    const action = reactionTimerAction({
      timerActive: Boolean(reactionTimer),
      plotterId: reactionPlotterId,
      currentGladiatorId: game.plotting?.currentGladiatorId,
      stage: game.plotting?.stage,
      playMode: game.playMode,
      seconds,
    });
    if (plotter && isAiControlled(plotter)) {
      stopReactionTimer();
      return;
    }
    if (action === 'keep') {
      tickReactionClock();
      return;
    }
    stopReactionTimer();
    if (action === 'stop') {
      return;
    }
    reactionPlotterId = game.plotting.currentGladiatorId;
    reactionDeadline = Date.now() + seconds * 1000;
    tickReactionClock();
    reactionTimer = setInterval(tickReactionClock, 250);
  };

  const applyActionButtonLabels = () => {
    document.querySelectorAll('[data-standard]').forEach((button) => {
      button.textContent = actionButtonLabel({standard: button.dataset.standard});
    });
    document.querySelectorAll('[data-roll]').forEach((button) => {
      button.textContent = actionButtonLabel({roll: button.dataset.roll});
    });
    document.querySelectorAll('[data-special]').forEach((button) => {
      button.textContent = actionButtonLabel({special: button.dataset.special});
    });
    document.querySelectorAll('[data-turn-before]').forEach((button) => {
      button.textContent = actionButtonLabel({turnBefore: button.dataset.turnBefore});
    });
    document.querySelectorAll('[data-turn-after]').forEach((button) => {
      button.textContent = actionButtonLabel({turnAfter: button.dataset.turnAfter});
    });
    document.querySelectorAll('[data-kick]').forEach((button) => {
      button.textContent = actionButtonLabel({kick: Number(button.dataset.kick)});
    });
    document.querySelectorAll('[data-lay]').forEach((button) => {
      button.textContent = actionButtonLabel({lay: Number(button.dataset.lay)});
    });
  };

  const plottingActor = () => {
    if (isSecretPlay(game) && game.plotting?.stage === 'plotting') {
      return currentPlotter(game) ?? selectedGladiator();
    }
    return selectedGladiator();
  };

  const currentActionVisibility = () => {
    const actor = plottingActor();
    const fullTurnPlot = isSecretPlay(game)
      && game.plotting?.stage === 'plotting'
      && !game.plotting?.replot;
    return visibleActionControls(game, actor, {
      fullTurnPlot,
      replot: Boolean(game.plotting?.replot),
      selectedStandard: orderDraft.standard,
    });
  };

  const currentExplanationContext = () => {
    const actor = plottingActor();
    return {
      plotterId: actor?.id ?? null,
      locked: Boolean(actor?.id && game.plotting?.locked?.[actor.id]),
      matchKey: `${explanationMatchSerial}:${view}:${game?.seed ?? ''}`,
      loadId: explanationLoadId,
    };
  };

  const syncActionExplanation = () => {
    const node = document.getElementById('action-explanation');
    if (!node) {
      return;
    }
    const context = currentExplanationContext();
    if (shouldClearSelectedAction(lastExplanationContext, context)) {
      lastSelectedAction = null;
    }
    lastExplanationContext = context;
    node.textContent = lastSelectedAction
      ? selectedActionExplanation(lastSelectedAction)
      : 'Select an action to see what it does.';
  };

  const syncChromeOffset = () => {
    const chrome = document.querySelector('.app-chrome');
    if (chrome) {
      document.documentElement.style.setProperty('--app-chrome-height', `${chrome.offsetHeight}px`);
    }
  };

  const syncOrderButtons = () => {
    applyActionButtonLabels();
    const visible = currentActionVisibility();
    document.querySelectorAll('[data-standard]').forEach((button) => {
      const allowed = visible.standards.includes(button.dataset.standard);
      button.hidden = !allowed;
      button.classList.toggle('is-selected', button.dataset.standard === orderDraft.standard);
    });
    document.querySelectorAll('[data-roll]').forEach((button) => {
      button.hidden = !visible.roll;
      button.classList.toggle('is-selected', button.dataset.roll === orderDraft.rollDirection);
    });
    document.getElementById('roll-directions').hidden = !visible.roll || orderDraft.standard !== 'RO';
    const quickMove = document.getElementById('quick-move');
    if (quickMove) {
      quickMove.hidden = !visible.quick;
      quickMove.classList.toggle('is-selected', orderDraft.quick);
    }
    document.querySelectorAll('[data-turn-before]').forEach((button) => {
      button.hidden = !visible.turns;
      const count = orderDraft.turnsBefore.filter((turn) => turn === button.dataset.turnBefore).length;
      button.classList.toggle('is-selected', count > 0);
    });
    document.querySelectorAll('[data-turn-after]').forEach((button) => {
      button.hidden = !visible.turns;
      const count = orderDraft.turnsAfter.filter((turn) => turn === button.dataset.turnAfter).length;
      button.classList.toggle('is-selected', count > 0);
    });
    const kickDirections = document.getElementById('kick-directions');
    if (kickDirections) {
      kickDirections.hidden = !visible.kick;
    }
    document.querySelectorAll('[data-kick]').forEach((button) => {
      button.hidden = !visible.kick;
      button.classList.toggle('is-selected', Number(button.dataset.kick) === orderDraft.kick);
    });
    document.querySelectorAll('[data-special]').forEach((button) => {
      if (button.dataset.special === 'Q') {
        return;
      }
      const show = button.dataset.special === 'RN' ? visible.repel : visible.nets;
      button.hidden = !show;
      button.classList.toggle('is-selected', button.dataset.special === orderDraft.net);
    });
    document.querySelectorAll('[data-lay]').forEach((button) => {
      button.hidden = !visible.lay;
      button.classList.toggle('is-selected', orderDraft.net === 'LN' && Number(button.dataset.lay) === orderDraft.layHex);
    });
    const actor = plottingActor();
    const canNet = Boolean(actor?.net?.held && !actor.net?.dropped && !actor.ensnared);
    document.querySelectorAll('[data-special="TN"], [data-special="SN"], [data-lay]').forEach((button) => {
      button.disabled = !canNet;
    });
    const rn = document.querySelector('[data-special="RN"]');
    if (rn) {
      rn.disabled = Boolean(actor?.ensnared);
    }
    const tossRoot = document.getElementById('net-toss-targets');
    if (tossRoot) {
      const tossActor = isSecretPlay(game) ? currentPlotter(game) : actor;
      const targets = tossActor?.position
        ? (game.gladiators ?? [])
          .filter((gladiator) =>
            gladiator.id !== tossActor.id
            && areEnemies(game, tossActor, gladiator)
            && gladiator.alive !== false
            && !gladiator.leftArena
            && !gladiator.appealSitOut
            && gladiator.position
            && isInCombatFront(tossActor, gladiator, 3),
          )
          .sort((left, right) =>
            cubeDistance(tossActor.position, left.position) - cubeDistance(tossActor.position, right.position),
          )
        : [];
      const showTargets = orderDraft.net === 'TN' && targets.length > 1;
      tossRoot.hidden = !showTargets;
      if (showTargets) {
        if (!targets.some((target) => target.id === orderDraft.targetId)) {
          orderDraft.targetId = targets[0].id;
        }
        tossRoot.innerHTML = targets.map((target) => `
          <button type="button" data-toss-target="${escapeHtml(target.id)}" class="${target.id === orderDraft.targetId ? 'is-selected' : ''}">
            Toss at ${escapeHtml(target.name)}
          </button>
        `).join('');
      } else {
        tossRoot.innerHTML = '';
        orderDraft.targetId = orderDraft.net === 'TN' ? (targets[0]?.id ?? null) : null;
      }
    }
    const draftNotation = notationFromDraft(orderDraft);
    preview.textContent = `Draft: ${draftNotation ? formatOrderPlain(draftNotation) : '—'}`;
    syncActionExplanation();
  };

  const refreshDraftHint = () => {
    const gladiator = selectedGladiator();
    const notation = notationFromDraft(orderDraft);
    if (!gladiator || !notation) {
      showHint('');
      return;
    }
    const validation = validateOrder(game, gladiator, notation);
    if (isSecretPlay(game) && selectedPhase !== game.phase) {
      showHint('');
      return;
    }
    showHint(validation.ok ? '' : validation.errors.join(' '));
  };

  let lastPlotterId = null;
  const syncSelectedToPlotter = () => {
    const combatResolving = Boolean(game.combat?.revealed) && game.combat?.stage !== 'resolved';
    if (game.playMode === 'solo') {
      const viewerId = soloActorId(game);
      if (viewerId) {
        selectedIndex = game.gladiators.findIndex((gladiator) => gladiator.id === viewerId);
      }
    } else {
      const plotter = currentPlotter(game);
      if (isSecretPlay(game) && plotter && plotter.id !== lastPlotterId && !combatResolving) {
        selectedIndex = game.gladiators.findIndex((gladiator) => gladiator.id === plotter.id);
        lastPlotterId = plotter.id;
      }
    }
    if (selectedIndex < 0 || selectedIndex >= game.gladiators.length) {
      selectedIndex = 0;
    }
  };

  const localNetActor = () => {
    const actorId = currentActorId();
    return (game.gladiators ?? []).find((gladiator) => gladiator.id === actorId) ?? null;
  };

  const netHolder = () => {
    const self = localNetActor();
    return self?.alive !== false && self?.net?.held && !self.net?.dropped && !self.net?.grabbed ? self : null;
  };

  const grabbedNetHolder = () => {
    const self = localNetActor();
    return self?.alive !== false && self?.net?.held && self.net?.grabbed ? self : null;
  };

  const renderMatch = () => {
    if (view !== 'match') {
      return;
    }
    if (game.playMode === 'online' && online?.gladiatorId) {
      const onlineIndex = game.gladiators.findIndex((entry) => entry.id === online.gladiatorId);
      selectedIndex = onlineSelectedIndexAfterRender({
        selectedIndex,
        onlineIndex,
        inspectingOtherSheet,
      });
    } else {
      syncSelectedToPlotter();
    }
    const visible = viewerState(game);
    const hotseat = isSecretPlay(game);
    const onlinePlay = game.playMode === 'online';
    const plotting = hotseat && game.plotting?.stage === 'plotting'
      && game.phaseStep !== 'missus'
      && !(onlinePlay && game.plotting?.locked?.[online?.gladiatorId]);
    const gladiator = plotting ? (currentPlotter(game) ?? selectedGladiator()) : selectedGladiator();
    const resolving = hotseat && game.plotting?.stage === 'resolution' && game.phaseStep !== 'missus';
    const handoff = hotseat && !onlinePlay && (
      game.plotting?.stage === 'handoff'
      || game.plotting?.stage === 'combatHandoff'
      || game.plotting?.stage === 'netEscapeHandoff'
      || game.combat?.stage === 'handoff'
      || Boolean(game.netEscape?.handoff)
    );
    const onlineWaiting = onlinePlay && (
      (game.plotting?.locked?.[online?.gladiatorId] && !game.plotting?.revealed)
      || (game.combat && !game.combat.revealed && game.combat.locked?.[online?.gladiatorId])
    );
    const netEscaping = game.phaseStep === 'netEscape' && game.netEscape;
    const combatAllocating = netEscaping || (game.phaseStep === 'combat' && game.combat && game.combat.stage !== 'resolved');
    const combatActorNow = combatAllocating ? combatActor(game) : null;
    if (combatAllocating && combatActorNow && combatDraftOwner !== combatActorNow.id) {
      combatDraft = defaultCombatDraft(visible, combatActorNow.id);
      combatDraftOwner = combatActorNow.id;
    }
    if (!combatAllocating) {
      combatDraft = null;
      combatDraftOwner = null;
    }

    if (game.plotting?.replot) {
      selectedPhase = game.phase;
    }
    renderModeBar(modeBarRoot, game);
    renderPrivacyCurtain(curtainRoot, game);
    const recoverChoice = recoverChoiceModel();
    renderPlotStrip(plotStripRoot, game, selectedPhase, recoverDraft, recoverChoice);
    const recoverToggle = document.getElementById('attempt-recovery');
    if (recoverToggle) {
      recoverToggle.checked = recoverDraft;
    }
    syncRecoverItemChoice();
    renderResolutionBar(resolutionRoot, game);
    if (!renderMissusPanel(combatRoot, game) && !renderNetEscapePanel(combatRoot, game, {
      ...netEscapeDraft,
      viewerId: game.playMode === 'online' ? online?.gladiatorId : null,
    })) {
      renderCombatPanel(combatRoot, game, combatDraft);
    }
    renderCombatLog(actionLogRoot, viewerState(game), {
      filter: combatLogFilter,
      open: combatLogOpen,
    });
    renderVictory(victoryRoot, game);
    renderGuidedStepBanner(guidedRoot, game, 'match');
    if (game.phaseStep === 'missus') {
      combatRoot?.scrollIntoView({block: 'start'});
    }
    if (game.status === 'ended') {
      victoryRoot?.scrollIntoView({block: 'nearest'});
    }

    const combatResolving = Boolean(game.combat?.revealed) && game.combat?.stage !== 'resolved';
    syncGladiatorSelect(gladiatorSelect, visible, selectedIndex);
    renderArena(visible, selectedIndex, {canvas, orderDraft, selectedPhase});
    const teamLegend = game.combatMode === 'team';
    const teamA = document.getElementById('legend-team-a');
    const teamB = document.getElementById('legend-team-b');
    if (teamA) {
      teamA.hidden = !teamLegend;
    }
    if (teamB) {
      teamB.hidden = !teamLegend;
    }
    renderLogSheets(logRoot, visible, selectedIndex, focusedArea, {
      pinSelected: combatResolving,
      scrollSelected: scrollLogSheet,
    });
    scrollLogSheet = false;
    if (focusedArea) {
      combatRoot.querySelectorAll(`[data-combat-area="${focusedArea}"]`).forEach((row) => {
        row.classList.add('is-focused');
      });
    }

    document.getElementById('turn-phase-label').textContent = game.status === 'ended'
      ? `Match ended · ${game.victory?.winnerName ?? game.gladiators.find((gladiator) => gladiator.id === game.winnerId)?.name ?? 'No winner'}`
      : combatAllocating
        ? `Turn ${game.turn} · Phase ${game.phase} / 8 · combat`
        : hotseat && !resolving
          ? `Turn ${game.turn} · Secret plotting`
          : `Turn ${game.turn} · Phase ${game.phase} / 8 · ${game.phaseStep ?? 'plot'}`;

    if (plotting && gladiator) {
      const allowance = remainingTurnPlotAllowance(game, gladiator.id);
      document.getElementById('allowance-label').textContent =
        `${gladiator.name}: ${allowance.remaining}/${allowance.allowance} ${gladiator.type}`;
      const plotted = game.plots?.[gladiator.id]?.[selectedPhase]?.notation;
      document.getElementById('plot-label').textContent = `Phase ${selectedPhase}: ${formatOrderPlain(plotted || '')}`;
    } else {
      document.getElementById('allowance-label').textContent = gladiator
        ? `${gladiator.name}: ${remainingAllowance(gladiator)} of ${gladiator.moveAllowance} phases left`
        : 'Move left: —';
      const plotted = visible.plots?.[gladiator?.id]?.[game.phase];
      document.getElementById('plot-label').textContent = plotted?.hidden
        ? 'Order: hidden'
        : `Order: ${plotted?.notation ? formatOrderPlain(plotted.notation) : 'none'}`;
    }

    document.getElementById('advance-phase').textContent =
      game.phase === 8 ? 'Advance Phase / Next Turn' : 'Advance Phase';

    arenaControls.hidden = handoff || onlineWaiting || game.phaseStep === 'missus' || game.status === 'ended' || ((resolving || combatAllocating) && !combatResolving);
    if (modeBarRoot) {
      modeBarRoot.hidden = game.status === 'ended';
    }
    if (plotStripRoot) {
      plotStripRoot.hidden = game.status === 'ended';
    }
    if (resolutionRoot) {
      resolutionRoot.hidden = game.status === 'ended';
    }
    arenaControls.querySelectorAll('fieldset').forEach((fieldset) => {
      fieldset.hidden = combatResolving;
    });
    ['plot-helper', 'order-preview', 'action-explanation', 'open-action-guide'].forEach((id) => {
      const node = document.getElementById(id);
      if (node) {
        node.hidden = combatResolving;
      }
    });
    const orderHint = document.getElementById('order-hint');
    if (orderHint && combatResolving) {
      orderHint.hidden = true;
    }
    const recoverWrap = document.getElementById('recover-toggle-wrap');
    if (recoverWrap) {
      recoverWrap.hidden = plotting || combatResolving;
    }
    const extraActions = document.getElementById('match-extra-actions');
    const inCombatResolution = Boolean(game.combat?.revealed);
    if (extraActions) {
      extraActions.hidden = handoff || onlineWaiting || game.status === 'ended' || game.phaseStep === 'missus';
    }
    const abandonNet = document.getElementById('abandon-net');
    if (abandonNet) {
      abandonNet.hidden = !(netHolder() && game.combat?.stage === 'resolved');
    }
    const grabbedHolder = grabbedNetHolder();
    const dropGrabbed = document.getElementById('drop-grabbed-net');
    if (dropGrabbed) {
      dropGrabbed.hidden = !grabbedHolder;
    }
    ['throw-weapon', 'throw-shield', 'throw-area', 'throw-at-head'].forEach((id) => {
      const node = document.getElementById(id);
      if (node) {
        node.hidden = !inCombatResolution;
        if (node.closest) {
          const label = node.closest('label');
          if (label) {
            label.hidden = !inCombatResolution;
          }
        }
      }
    });
    const throwDirection = document.getElementById('throw-direction');
    if (throwDirection) {
      const showDirection = inCombatResolution || Boolean(grabbedHolder);
      throwDirection.hidden = !showDirection;
      const label = throwDirection.closest('label');
      if (label) {
        label.hidden = !showDirection;
      }
    }
    sandboxActions.hidden = hotseat || combatResolving;
    gladiatorPicker.hidden = game.playMode === 'solo'
      ? true
      : (combatResolving ? false : (hotseat || combatAllocating));
    matchRoot.classList.toggle('is-handoff', handoff);
    matchRoot.classList.toggle('is-plotting', plotting);
    matchRoot.classList.toggle('is-resolving', resolving || Boolean(game.combat));
    syncChromeOffset();
    syncOrderButtons();
    if (plotting) {
      startReactionTimer();
    } else {
      stopReactionTimer();
    }
  };

  const currentSession = () => ({
    kind: campaign && view !== 'match' ? 'campaign' : (campaign ? 'session' : 'match'),
    match: game?.status && game.status !== 'empty' ? game : null,
    campaign,
    view,
    selectedIndex,
    campaignSetup,
  });

  const persistAutosave = () => {
    if (game?.playMode === 'online' || view === 'lobby') {
      return;
    }
    if ((!game || game.status === 'empty') && !campaign) {
      return;
    }
    const result = saveStore.autosave(currentSession());
    if (!result.ok && (result.code === 'quota' || result.code === 'unavailable')) {
      showHint(result.message);
    }
  };

  const restoreEnvelope = (envelope) => {
    stopAutoPlay();
    stopReactionTimer();
    stopPolling();
    onlineEpoch += 1;
    online = null;
    lobby = null;
    setOnlineViewerId(null);
    writeRoomQuery(null);
    campaign = envelope.campaign ?? null;
    campaignError = '';
    campaignSetup = envelope.campaignSetup ?? campaignSetup;
    game = envelope.match ?? createEmptyState();
    selectedIndex = envelope.selectedIndex ?? 0;
    selectedPhase = game.phase || 1;
    plotHistory = [];
    orderDraft = emptyDraftOrder();
    lastSelectedAction = null;
    lastExplanationContext = null;
    explanationLoadId += 1;
    combatDraft = null;
    combatDraftOwner = null;
    view = envelope.view ?? (campaign && (!game || game.status === 'empty') ? 'campaign' : 'match');
    if (view === 'match' && (!game || game.status === 'empty')) {
      view = campaign ? 'campaign' : 'setup';
    }
    render({scrollTop: true});
  };

  const renderChrome = () => {
    const autosave = saveStore.list().find((slot) => slot.id === 'autosave');
    renderResumeBanner(resumeRoot, view === 'setup' ? autosave : null);
    renderSavePanel(savePanelRoot, {
      open: savePanelOpen,
      slots: saveStore.list(),
      status: saveStatus,
    });
    renderRulesDrawer(rulesRoot, {
      open: rulesOpen,
      query: rulesQuery,
      sectionId: rulesSection,
    });
    syncChromeOffset();
  };

  const render = ({scrollTop = false} = {}) => {
    showView();
    if (view === 'setup') {
      renderSetupView(setupRoot, draft);
      renderGuidedStepBanner(guidedRoot, game, 'setup');
    } else if (view === 'campaign') {
      renderCampaignView(campaignRoot, campaign, campaignSetup, campaignError);
      renderGuidedStepBanner(guidedRoot, game, 'campaign', campaign);
    } else if (view === 'lobby') {
      renderOnlineLobby(lobbyRoot, lobby);
      renderGuidedStepBanner(guidedRoot, game, 'lobby');
    } else {
      renderMatch();
    }
    renderChrome();
    if (scrollTop) {
      window.scrollTo(0, 0);
    }
  };

  const selectGladiator = (index) => {
    const combatResolving = Boolean(game.combat?.revealed) && game.combat?.stage !== 'resolved';
    if (game.playMode === 'solo') {
      const target = game.gladiators[index];
      if (!target || isAiControlled(target)) {
        return;
      }
    }
    if (isSecretPlay(game) && game.plotting?.stage !== 'resolution' && !combatResolving) {
      return;
    }
    selectedIndex = index;
    inspectingOtherSheet = game.playMode === 'online';
    scrollLogSheet = true;
    orderDraft = emptyDraftOrder();
    showHint('');
    renderMatch();
  };

  const focusBodyArea = (index, areaId) => {
    focusedArea = Number(areaId);
    const combatResolving = Boolean(game.combat?.revealed) && game.combat?.stage !== 'resolved';
    const canSwitchFighter = !(isSecretPlay(game) && game.plotting?.stage !== 'resolution' && !combatResolving);
    const next = selectionAfterBodyAreaFocus(selectedIndex, index, {canSwitchFighter});
    if (next.switched) {
      if (game.playMode === 'solo') {
        const target = game.gladiators[next.selectedIndex];
        if (!target || isAiControlled(target)) {
          renderMatch();
          return;
        }
      }
      selectedIndex = next.selectedIndex;
      orderDraft = emptyDraftOrder();
      showHint('');
    }
    renderMatch();
    const combatRow = combatRoot.querySelector(`[data-combat-area="${focusedArea}"]`);
    combatRow?.scrollIntoView({block: 'nearest', inline: 'nearest'});
    const woundRow = logRoot.querySelector(`.log-sheet.is-active .wound-row[data-area="${focusedArea}"]`);
    woundRow?.scrollIntoView({block: 'nearest'});
  };

  const applyAiProgress = () => {
    if (game.playMode === 'online') {
      return;
    }
    try {
      game = advanceAiControllers(game);
    } catch (error) {
      logAiProgressFailure(error);
      showHint(error.message);
    }
  };

  const recoverItemLabel = (item) => {
    if (item?.kind === 'shield') {
      return `${item.shieldSize === 'small' ? 'Small' : 'Large'} shield`;
    }
    if (item?.kind === 'net') {
      return 'Net';
    }
    return item?.weaponKind === 'trident' ? 'Trident' : 'Sword';
  };

  const reachableRecoveryItems = () => {
    const gladiator = isSecretPlay(game) ? currentPlotter(game) : selectedGladiator();
    if (!gladiator?.position) {
      return [];
    }
    const pose = (isSecretPlay(game) && !game.plotting?.revealed)
      ? poseAfterEarlierPlots(gladiator, game.plots?.[gladiator.id], selectedPhase)
      : {position: gladiator.position, facing: gladiator.facing};
    const notation = notationFromDraft(orderDraft);
    let path = [pose.position].filter(Boolean);
    if (notation) {
      try {
        path = previewOrderGeometry({...gladiator, ...pose}, notation).path ?? path;
      } catch {
        path = [pose.position].filter(Boolean);
      }
    }
    return itemsReachableOnPath(game, path);
  };

  const recoverChoiceModel = () => {
    const items = reachableRecoveryItems();
    const wantsRecover = recoverDraft || recoverImpliedByNotation(notationFromDraft(orderDraft));
    if (recoverItemDraft && !items.some((item) => item.id === recoverItemDraft)) {
      recoverItemDraft = items[0]?.id ?? null;
    }
    if (wantsRecover && items.length >= 1 && !recoverItemDraft) {
      recoverItemDraft = items[0].id;
    }
    return {
      items,
      show: wantsRecover && items.length > 1,
      selectedId: recoverItemDraft,
    };
  };

  const syncRecoverItemChoice = () => {
    const choice = recoverChoiceModel();
    const wrap = document.getElementById('recover-item-wrap');
    const select = document.getElementById('recover-item');
    if (!wrap || !select) {
      return choice;
    }
    const plotting = isSecretPlay(game)
      && game.plotting?.stage === 'plotting'
      && !game.plotting?.revealed;
    wrap.hidden = plotting || !choice.show;
    select.replaceChildren();
    choice.items.forEach((item) => {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = recoverItemLabel(item);
      select.appendChild(option);
    });
    if (choice.selectedId) {
      select.value = choice.selectedId;
    }
    return choice;
  };

  const applyGame = (next) => {
    game = next;
    applyAiProgress();
    orderDraft = emptyDraftOrder();
    recoverDraft = false;
    recoverItemDraft = null;
    showHint('');
    persistAutosave();
    renderMatch();
    renderChrome();
  };

  const assignSelectedPhase = (notation) => {
    const gladiator = currentPlotter(game);
    if (!gladiator) {
      return;
    }
    plotHistory.push({
      phase: selectedPhase,
      previous: game.plots?.[gladiator.id]?.[selectedPhase] ?? null,
    });
    const recover = recoverDraft || recoverImpliedByNotation(notation);
    const recoverItemId = recover ? (recoverItemDraft ?? recoverChoiceModel().selectedId ?? null) : null;
    if (game.playMode === 'online') {
      submitOnline({
        type: 'plotPhase',
        gladiatorId: gladiator.id,
        phase: selectedPhase,
        notation,
        recover,
        recoverItemId,
        targetId: orderDraft.targetId,
      }).catch((error) => {
        plotHistory.pop();
        showHint(error.message);
      });
      return;
    }
    try {
      applyGame(reduce(game, {
        type: 'PLOT_TURN_PHASE_ORDER',
        payload: {
          gladiatorId: gladiator.id,
          phase: selectedPhase,
          notation,
          recover,
          recoverItemId,
          targetId: orderDraft.targetId,
        },
      }));
    } catch (error) {
      plotHistory.pop();
      showHint(error.message);
    }
  };

  const onlineAdvanceStep = () => submitOnline({
    type: 'advanceStep',
    collisionChoices: game.collisionChoices ?? {},
  });

  const resolvePhase = () => {
    if (game.playMode === 'online') {
      onlineAdvanceStep().catch((error) => {
        stopAutoPlay();
        showHint(error.message);
      });
      return;
    }
    try {
      applyGame(reduce(game, {type: 'RESOLVE_NEXT_PHASE'}));
    } catch (error) {
      stopAutoPlay();
      showHint(error.message);
    }
  };

  const maybeAutoResolveSolo = () => {
    if (game.playMode !== 'solo' || game.status === 'ended') {
      return;
    }
    if (game.phaseStep === 'missus') {
      return;
    }
    if (game.plotting?.stage === 'resolution' && game.phaseStep !== 'combat' && game.phaseStep !== 'netEscape' && !game.combat) {
      autoPlayTurn();
    }
  };

  const autoPlayTurn = () => {
    stopAutoPlay();
    const step = () => {
      if (!isSecretPlay(game) || game.status === 'ended' || game.plotting?.stage !== 'resolution') {
        stopAutoPlay();
        return;
      }
      resolvePhase();
      if (
        game.status !== 'ended'
        && isSecretPlay(game)
        && game.plotting?.stage === 'resolution'
        && game.phaseStep !== 'combat'
        && game.phaseStep !== 'netEscape'
        && game.phaseStep !== 'missus'
      ) {
        autoPlayTimer = setTimeout(step, 650);
      }
    };
    step();
  };

  setupRoot.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || button.matches('input, select')) {
      return;
    }

    const action = button.dataset.action;
    const index = Number(button.dataset.index);

    if (action === 'player-count') {
      draft = setSetupPlayerCount(draft, Number(button.dataset.count));
      render();
      return;
    }
    if (action === 'play-mode') {
      draft = setSetupPlayMode(draft, button.dataset.mode);
      render();
      return;
    }
    if (action === 'start-campaign-experience' || action === 'start-campaign-owning') {
      campaign = null;
      campaignError = '';
      campaignSetup = {
        mode: action === 'start-campaign-owning' ? 'owning' : 'experience',
        playerCount: 2,
        playMode: 'hotseat',
        seed: draft.seed ?? 1981,
        matchLimit: 10,
      };
      view = 'campaign';
      render({scrollTop: true});
      return;
    }
    if (action === 'game-rules') {
      draft = setSetupAdvancedGame(draft, button.dataset.advanced === 'true');
      render();
      return;
    }
    if (action === 'combat-mode') {
      draft = setSetupCombatMode(draft, button.dataset.mode);
      render();
      return;
    }
    if (action === 'controller') {
      draft = updateSetupGladiator(draft, index, {controller: button.dataset.controller});
      render();
      return;
    }
    if (action === 'apply-seed') {
      const input = setupRoot.querySelector('[data-action="seed"]');
      draft = setSetupSeed(draft, input.value);
      render();
      return;
    }
    if (action === 'roll-all') {
      draft = rollSetupGladiator(draft, index, {armor: true, characteristics: true});
      render();
      return;
    }
    if (action === 'reroll-armor') {
      draft = rollSetupGladiator(draft, index, {armor: true, characteristics: false});
      render();
      return;
    }
    if (action === 'reroll-traits') {
      draft = rollSetupGladiator(draft, index, {armor: false, characteristics: true});
      render();
      return;
    }
    if (action === 'shield') {
      draft = updateSetupGladiator(draft, index, {shieldSize: button.dataset.size});
      render();
      return;
    }
    if (action === 'verify-shield') {
      draft = verifySetupShield(draft, index);
      render();
      return;
    }
    if (action === 'table-shield') {
      draft = applyAssignedSetupShield(draft, index);
      render();
      return;
    }
    if (action === 'start-match') {
      if (!canStartMatch(draft)) {
        return;
      }
      if (draft.playMode === 'solo' && !draft.gladiators.some((entry) => entry.controller === 'ai')) {
        return;
      }
      const options = matchOptionsFromDraft(draft);
      if (draft.playMode === 'online') {
        const startedEpoch = onlineEpoch;
        createOnlineRoomRequest(options).then((payload) => {
          if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
            return;
          }
          applyOnlinePayload(payload);
          selectedIndex = 0;
          inspectingOtherSheet = false;
          selectedPhase = 1;
          plotHistory = [];
          orderDraft = emptyDraftOrder();
          lastSelectedAction = null;
          lastExplanationContext = null;
          explanationMatchSerial += 1;
          startPolling();
          render({scrollTop: true});
        }).catch((error) => {
          if (onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
            showHint(error.message);
          }
        });
        return;
      }
      try {
        game = reduce(game, {
          type: 'SETUP_MATCH',
          payload: {
            ...options,
            playMode: options.playMode === 'solo' ? 'solo' : 'hotseat',
          },
        });
      } catch (error) {
        showHint(error.message);
        return;
      }
      applyAiProgress();
      selectedIndex = 0;
      inspectingOtherSheet = false;
      selectedPhase = 1;
      plotHistory = [];
      orderDraft = emptyDraftOrder();
      lastSelectedAction = null;
      lastExplanationContext = null;
      explanationMatchSerial += 1;
      view = 'match';
      persistAutosave();
      render({scrollTop: true});
      maybeAutoResolveSolo();
    }
  });

  setupRoot.addEventListener('change', (event) => {
    const field = event.target.closest('[data-action]');
    if (!field) {
      return;
    }
    const index = Number(field.dataset.index);
    if (field.dataset.action === 'name') {
      draft = updateSetupGladiator(draft, index, {name: field.value});
      if (setupChangeRequiresRender('name')) {
        render();
      }
      return;
    }
    if (field.dataset.action === 'type') {
      draft = updateSetupGladiator(draft, index, {type: field.value});
      render();
    }
    if (field.dataset.action === 'ai-style') {
      draft = updateSetupGladiator(draft, index, {aiStyle: field.value});
      render();
    }
  });

  setupRoot.addEventListener('input', (event) => {
    const field = event.target.closest('[data-action="name"]');
    if (!field) {
      return;
    }
    draft = updateSetupGladiator(draft, Number(field.dataset.index), {name: field.value});
  });

  newMatchButton.addEventListener('click', () => {
    stopAutoPlay();
    stopReactionTimer();
    stopPolling();
    online = null;
    lobby = null;
    setOnlineViewerId(null);
    writeRoomQuery(null);
    draft = createSetupDraft({
      playerCount: draft.playerCount,
      seed: draft.seed,
      playMode: draft.playMode ?? 'hotseat',
    });
    game = createEmptyState();
    campaign = null;
    selectedIndex = 0;
    inspectingOtherSheet = false;
    selectedPhase = 1;
    plotHistory = [];
    orderDraft = emptyDraftOrder();
    lastSelectedAction = null;
    lastExplanationContext = null;
    explanationMatchSerial += 1;
    view = 'setup';
    render({scrollTop: true});
  });

  gladiatorSelect.addEventListener('change', () => {
    selectGladiator(Number(gladiatorSelect.value));
  });

  modeBarRoot.addEventListener('click', (event) => {
    const button = event.target.closest('[data-play-mode]');
    if (!button) {
      return;
    }
    stopAutoPlay();
    plotHistory = [];
    selectedPhase = 1;
    try {
      let next = reduce(game, {
        type: 'SET_PLAY_MODE',
        payload: {playMode: button.dataset.playMode},
      });
      if (next.playMode === 'solo') {
        next = {
          ...next,
          gladiators: next.gladiators.map((gladiator, index) => ({
            ...gladiator,
            controller: index === 0 ? 'human' : 'ai',
            aiStyle: gladiator.aiStyle ?? 'balanced',
          })),
        };
      }
      if (next.playMode === 'hotseat') {
        next = {
          ...next,
          gladiators: next.gladiators.map((gladiator) => ({
            ...gladiator,
            controller: 'human',
          })),
        };
      }
      applyGame(next);
    } catch (error) {
      showHint(error.message);
    }
  });

  modeBarRoot.addEventListener('change', (event) => {
    if (event.target.id !== 'reaction-time') {
      return;
    }
    applyGame(reduce(game, {
      type: 'SET_REACTION_TIME_LIMIT',
      payload: {seconds: event.target.checked ? 10 : null},
    }));
  });

  curtainRoot.addEventListener('click', (event) => {
    if (event.target.closest('#combat-handoff-ready')) {
      try {
        applyGame(reduce(game, {type: 'ACKNOWLEDGE_COMBAT_HANDOFF'}));
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    if (event.target.closest('#net-escape-handoff-ready')) {
      try {
        applyGame(reduce(game, {type: 'ACKNOWLEDGE_NET_ESCAPE_HANDOFF'}));
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    if (!event.target.closest('#handoff-ready')) {
      return;
    }
    plotHistory = [];
    selectedPhase = 1;
    try {
      applyGame(reduce(game, {type: 'ACKNOWLEDGE_HANDOFF'}));
    } catch (error) {
      showHint(error.message);
    }
  });

  combatRoot.addEventListener('click', (event) => {
    const missusAppeal = event.target.closest('#missus-appeal');
    const missusDispatch = event.target.closest('#missus-dispatch');
    const missusContinue = event.target.closest('#missus-continue');
    if (missusAppeal || missusDispatch || missusContinue) {
      const type = missusAppeal ? 'MISSUS_APPEAL' : missusDispatch ? 'MISSUS_DISPATCH' : 'ACKNOWLEDGE_MISSUS';
      if (game.playMode === 'online') {
        const onlineType = missusAppeal ? 'missusAppeal' : missusDispatch ? 'missusDispatch' : 'acknowledgeMissus';
        submitOnline({type: missusContinue ? 'continueAfterMissus' : onlineType}).catch((error) => showHint(error.message));
        return;
      }
      try {
        applyGame(reduce(game, {type: type === 'ACKNOWLEDGE_MISSUS' ? 'CONTINUE_AFTER_MISSUS' : type}));
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    const netAdjust = event.target.closest('[data-net-adjust]');
    if (netAdjust) {
      const kind = netAdjust.dataset.netAdjust;
      const delta = Number(netAdjust.dataset.delta);
      netEscapeDraft = {
        ...netEscapeDraft,
        [kind]: Math.max(0, Number(netEscapeDraft[kind] ?? 0) + delta),
      };
      renderMatch();
      return;
    }
    const netLock = event.target.closest('#net-escape-lock');
    if (netLock) {
      const actor = netEscapeActor(game, game.playMode === 'online' ? online?.gladiatorId : null);
      if (!actor) {
        return;
      }
      try {
        if (game.netEscape?.stage === 'drag') {
          if (game.playMode === 'online') {
            submitOnline({type: 'lockDragCf', gladiatorId: actor.id, cf: netEscapeDraft.cf ?? 0})
              .catch((error) => showHint(error.message));
            return;
          }
          applyGame(reduce(game, {
            type: 'LOCK_DRAG_CF',
            payload: {gladiatorId: actor.id, cf: netEscapeDraft.cf ?? 0},
          }));
        } else if (game.playMode === 'online') {
          submitOnline({type: 'lockNetFree', gladiatorId: actor.id, netFree: netEscapeDraft.netFree ?? 0})
            .catch((error) => showHint(error.message));
          return;
        } else {
          applyGame(reduce(game, {
            type: 'LOCK_NET_FREE',
            payload: {gladiatorId: actor.id, netFree: netEscapeDraft.netFree ?? 0},
          }));
        }
        netEscapeDraft = {netFree: 0, cf: 0};
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    const adjust = event.target.closest('[data-combat-adjust]');
    if (adjust) {
      combatDraft = applyCombatDraftAdjust(
        combatDraft ?? defaultCombatDraft(game, combatActor(game)?.id),
        adjust.dataset.combatAdjust,
        adjust.dataset.area,
        Number(adjust.dataset.delta),
        adjust.dataset.target || null,
      );
      renderMatch();
      return;
    }
    const drm = event.target.closest('[data-combat-drm]');
    if (drm && drm.dataset.combatDrm) {
      combatDraft = applyCombatDraftDrm(
        combatDraft ?? defaultCombatDraft(game, combatActor(game)?.id),
        drm.dataset.combatDrm,
      );
      renderMatch();
      return;
    }

    const button = event.target.closest('button');
    if (!button) {
      return;
    }
    const actor = combatActor(game);
    if (button.id === 'combat-clear') {
      combatDraft = defaultCombatDraft({...game, combat: {...game.combat, allocations: {}}}, actor?.id);
      renderMatch();
      return;
    }
    if (button.id === 'combat-lock' && actor) {
      if (game.playMode === 'online') {
        submitOnline({
          type: 'submitCombatAllocation',
          gladiatorId: actor.id,
          allocation: combatDraft,
        }).catch((error) => showHint(error.message));
        return;
      }
      try {
        applyGame(reduce(game, {
          type: 'LOCK_COMBAT_ALLOCATION',
          payload: {gladiatorId: actor.id, allocation: combatDraft},
        }));
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    if (button.id === 'combat-resolve') {
      if (game.playMode === 'online') {
        onlineAdvanceStep().catch((error) => showHint(error.message));
        return;
      }
      try {
        applyGame(reduce(game, {type: 'RESOLVE_COMBAT_PHASE'}));
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    if (button.id === 'combat-continue') {
      if (game.playMode === 'online') {
        onlineAdvanceStep().catch((error) => showHint(error.message));
        return;
      }
      try {
        applyGame(reduce(game, {
          type: isSecretPlay(game) ? 'RESOLVE_NEXT_PHASE' : 'ADVANCE_PHASE',
        }));
      } catch (error) {
        showHint(error.message);
      }
    }
  });

  combatRoot.addEventListener('change', (event) => {
    const orderInput = event.target.closest('[data-combat-order]');
    if (!orderInput) {
      return;
    }
    combatDraft = applyCombatDraftOrder(
      combatDraft ?? defaultCombatDraft(game, combatActor(game)?.id),
      orderInput.dataset.combatOrder,
      orderInput.value,
      orderInput.dataset.target || null,
    );
    renderMatch();
  });

  const syncRecoverDraft = (checked) => {
    recoverDraft = Boolean(checked);
    if (!recoverDraft) {
      recoverItemDraft = null;
    }
    const sandboxToggle = document.getElementById('attempt-recovery');
    const plotToggle = document.getElementById('attempt-recovery-plot');
    if (sandboxToggle) {
      sandboxToggle.checked = recoverDraft;
    }
    if (plotToggle) {
      plotToggle.checked = recoverDraft;
    }
    renderMatch();
  };

  document.getElementById('attempt-recovery')?.addEventListener('change', (event) => {
    syncRecoverDraft(event.target.checked);
  });

  document.getElementById('recover-item')?.addEventListener('change', (event) => {
    recoverItemDraft = event.target.value || null;
  });

  plotStripRoot.addEventListener('change', (event) => {
    if (event.target?.id === 'attempt-recovery-plot') {
      syncRecoverDraft(event.target.checked);
    }
    if (event.target?.id === 'recover-item-plot') {
      recoverItemDraft = event.target.value || null;
    }
  });

  plotStripRoot.addEventListener('click', (event) => {
    const phaseButton = event.target.closest('[data-plot-phase]');
    if (phaseButton) {
      selectedPhase = Number(phaseButton.dataset.plotPhase);
      renderMatch();
      return;
    }

    const button = event.target.closest('button');
    if (!button) {
      return;
    }

    if (button.id === 'assign-phase') {
      const notation = notationFromDraft(orderDraft);
      if (!notation) {
        showHint('Choose a standard action, or use Rest / Wait for a blank phase.');
        return;
      }
      assignSelectedPhase(notation);
      return;
    }
    if (button.id === 'rest-phase' || button.id === 'clear-phase') {
      assignSelectedPhase('');
      return;
    }
    if (button.id === 'undo-plot') {
      const last = plotHistory.pop();
      const gladiator = currentPlotter(game);
      if (!last || !gladiator) {
        return;
      }
      selectedPhase = last.phase;
      if (game.playMode === 'online') {
        const restored = restoredPlotAssignment(last.previous);
        submitOnline({
          type: 'plotPhase',
          gladiatorId: gladiator.id,
          phase: last.phase,
          notation: restored.notation,
          recover: restored.recover,
          recoverItemId: restored.recoverItemId,
          targetId: restored.targetId,
        }).catch((error) => showHint(error.message));
        return;
      }
      try {
        const restored = restoredPlotAssignment(last.previous);
        game = reduce(game, {
          type: 'PLOT_TURN_PHASE_ORDER',
          payload: {
            gladiatorId: gladiator.id,
            phase: last.phase,
            notation: restored.notation,
            recover: restored.recover,
            recoverItemId: restored.recoverItemId,
            targetId: restored.targetId,
          },
        });
        recoverDraft = restored.recover;
        recoverItemDraft = restored.recoverItemId;
        orderDraft = emptyDraftOrder();
        showHint('');
        persistAutosave();
        renderMatch();
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    if (button.id === 'clear-plot') {
      const gladiator = currentPlotter(game);
      if (!gladiator) {
        return;
      }
      plotHistory = [];
      if (game.playMode === 'online') {
        submitOnline({type: 'clearPlot', gladiatorId: gladiator.id}).catch((error) => showHint(error.message));
        return;
      }
      try {
        applyGame(reduce(game, {
          type: 'CLEAR_TURN_PLOT',
          payload: {gladiatorId: gladiator.id},
        }));
      } catch (error) {
        showHint(error.message);
      }
      return;
    }
    if (button.id === 'lock-plot') {
      const gladiator = currentPlotter(game);
      if (!gladiator) {
        return;
      }
      const validation = validateTurnPlot(game, gladiator.id);
      if (!validation.ok) {
        showHint(validation.errors.join(' '));
        return;
      }
      plotHistory = [];
      if (game.playMode === 'online') {
        submitOnline({type: 'submitPlot', gladiatorId: gladiator.id}).catch((error) => showHint(error.message));
        return;
      }
      try {
        applyGame(reduce(game, {
          type: 'LOCK_TURN_PLOT',
          payload: {gladiatorId: gladiator.id},
        }));
        maybeAutoResolveSolo();
      } catch (error) {
        showHint(error.message);
      }
    }
  });

  resolutionRoot.addEventListener('click', (event) => {
    if (event.target.closest('#resolve-phase')) {
      stopAutoPlay();
      resolvePhase();
      return;
    }
    if (event.target.closest('#auto-play-turn')) {
      autoPlayTurn();
    }
  });

  resolutionRoot.addEventListener('click', (event) => {
    const choiceButton = event.target.closest('[data-collision-choice]');
    if (!choiceButton) {
      return;
    }
    game = {
      ...game,
      collisionChoices: {default: choiceButton.dataset.collisionChoice},
    };
    renderMatch();
  });

  matchRoot.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) {
      return;
    }

    if (button.id === 'open-action-guide') {
      rulesOpen = true;
      savePanelOpen = false;
      rulesSection = 'action-guide';
      rulesQuery = '';
      renderChrome();
      rulesRoot?.querySelector('.rules-section')?.scrollIntoView({block: 'start'});
      return;
    }
    if (button.dataset.standard) {
      orderDraft.standard = button.dataset.standard;
      lastSelectedAction = {standard: button.dataset.standard};
      if (orderDraft.standard !== 'RO') {
        orderDraft.rollDirection = null;
      }
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.roll) {
      orderDraft.standard = 'RO';
      orderDraft.rollDirection = button.dataset.roll;
      lastSelectedAction = {roll: button.dataset.roll};
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.special === 'Q') {
      orderDraft.quick = !orderDraft.quick;
      lastSelectedAction = {special: 'Q'};
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.turnBefore) {
      orderDraft.turnsBefore = [...orderDraft.turnsBefore, button.dataset.turnBefore];
      lastSelectedAction = {turnBefore: button.dataset.turnBefore};
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.turnAfter) {
      orderDraft.turnsAfter = [...orderDraft.turnsAfter, button.dataset.turnAfter];
      lastSelectedAction = {turnAfter: button.dataset.turnAfter};
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.kick) {
      const kick = Number(button.dataset.kick);
      orderDraft.kick = orderDraft.kick === kick ? null : kick;
      lastSelectedAction = {kick};
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.lay) {
      orderDraft.net = 'LN';
      orderDraft.layHex = Number(button.dataset.lay);
      lastSelectedAction = {lay: Number(button.dataset.lay)};
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.tossTarget) {
      orderDraft.targetId = button.dataset.tossTarget;
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
      return;
    }
    if (button.dataset.special) {
      orderDraft.net = orderDraft.net === button.dataset.special ? null : button.dataset.special;
      lastSelectedAction = {special: button.dataset.special};
      if (orderDraft.net !== 'LN') {
        orderDraft.layHex = null;
      }
      if (orderDraft.net !== 'TN') {
        orderDraft.targetId = null;
      }
      syncOrderButtons();
      refreshDraftHint();
      refreshArenaPreview();
    }
  });

  document.getElementById('plot-order').addEventListener('click', () => {
    const gladiator = selectedGladiator();
    const notation = notationFromDraft(orderDraft);
    if (!gladiator) {
      return;
    }
    if (!notation) {
      showHint('Choose a standard action before plotting the phase order.');
      return;
    }
    const validation = validateOrder(game, gladiator, notation);
    if (!validation.ok) {
      showHint(validation.errors.join(' '));
      return;
    }
    try {
      game = reduce(game, {
        type: 'PLOT_PHASE_ORDER',
        payload: {
          gladiatorId: gladiator.id,
          notation,
          recover: recoverDraft || recoverImpliedByNotation(notation),
          recoverItemId: (recoverDraft || recoverImpliedByNotation(notation))
            ? (recoverItemDraft ?? recoverChoiceModel().selectedId ?? null)
            : null,
          targetId: orderDraft.targetId,
        },
      });
      showHint('');
      persistAutosave();
      renderMatch();
    } catch (error) {
      showHint(error.message);
    }
  });

  document.getElementById('clear-order').addEventListener('click', () => {
    const gladiator = isSecretPlay(game) ? currentPlotter(game) : selectedGladiator();
    if (!gladiator) {
      return;
    }
    const validation = validateOrder(game, gladiator, '');
    if (!validation.ok) {
      showHint(validation.errors.join(' '));
      return;
    }
    game = reduce(game, {
      type: 'CLEAR_PHASE_ORDER',
      payload: {gladiatorId: gladiator.id},
    });
    orderDraft = emptyDraftOrder();
    showHint('');
    persistAutosave();
    renderMatch();
  });

  const livingActorId = (gladiatorId) => {
    const gladiator = game.gladiators.find((entry) => entry.id === gladiatorId);
    return gladiator && gladiator.alive !== false && !gladiator.leftArena ? gladiator.id : null;
  };

  const currentActorId = () => {
    if (game.playMode === 'online') {
      return livingActorId(online?.gladiatorId) ?? livingActorId(selectedGladiator()?.id);
    }
    if (game.playMode === 'solo') {
      return livingActorId(matchActionActorId(game, selectedGladiator()?.id));
    }
    if (game.combat?.revealed && game.combat.stage !== 'resolved') {
      return livingActorId(selectedGladiator()?.id)
        ?? livingActorId(matchActionActorId(game, selectedGladiator()?.id));
    }
    if (isSecretPlay(game)) {
      return livingActorId(game.combat?.currentGladiatorId)
        ?? livingActorId(game.plotting?.currentGladiatorId)
        ?? livingActorId(selectedGladiator()?.id)
        ?? game.gladiators.find((entry) => entry.alive !== false && !entry.leftArena)?.id
        ?? null;
    }
    return livingActorId(selectedGladiator()?.id)
      ?? game.gladiators.find((entry) => entry.alive !== false && !entry.leftArena)?.id
      ?? null;
  };

  document.getElementById('surrender-match')?.addEventListener('click', () => {
    const gladiatorId = currentActorId();
    if (!gladiatorId) {
      return;
    }
    if (game.playMode === 'online') {
      submitOnline({type: 'surrender', gladiatorId}).catch((error) => showHint(error.message));
      return;
    }
    try {
      applyGame(reduce(game, {type: 'SURRENDER', payload: {gladiatorId}}));
    } catch (error) {
      showHint(error.message);
    }
  });

  const throwItem = (kind) => {
    const gladiatorId = currentActorId();
    const direction = Number(document.getElementById('throw-direction')?.value ?? 1);
    const area = Number(document.getElementById('throw-area')?.value ?? 2);
    const atHead = Boolean(document.getElementById('throw-at-head')?.checked);
    if (!gladiatorId) {
      return;
    }
    if (game.playMode === 'online') {
      submitOnline({type: 'throwItem', gladiatorId, kind, direction, area, atHead}).catch((error) => showHint(error.message));
      return;
    }
    try {
      applyGame(reduce(game, {type: 'THROW_ITEM', payload: {gladiatorId, kind, direction, area, atHead}}));
    } catch (error) {
      showHint(error.message);
    }
  };
  document.getElementById('throw-weapon')?.addEventListener('click', () => throwItem('weapon'));
  document.getElementById('throw-shield')?.addEventListener('click', () => throwItem('shield'));
  document.getElementById('abandon-net')?.addEventListener('click', () => {
    const gladiatorId = netHolder()?.id;
    if (!gladiatorId) {
      return;
    }
    if (game.playMode === 'online') {
      submitOnline({type: 'abandonNet', gladiatorId}).catch((error) => showHint(error.message));
      return;
    }
    try {
      applyGame(reduce(game, {type: 'ABANDON_NET', payload: {gladiatorId}}));
    } catch (error) {
      showHint(error.message);
    }
  });
  document.getElementById('drop-grabbed-net')?.addEventListener('click', () => {
    const gladiatorId = grabbedNetHolder()?.id;
    if (!gladiatorId) {
      return;
    }
    const direction = Number(document.getElementById('throw-direction')?.value ?? 1);
    if (game.playMode === 'online') {
      submitOnline({type: 'dropGrabbedNet', gladiatorId, direction}).catch((error) => showHint(error.message));
      return;
    }
    try {
      applyGame(reduce(game, {type: 'DROP_GRABBED_NET', payload: {gladiatorId, direction}}));
    } catch (error) {
      showHint(error.message);
    }
  });

  document.getElementById('advance-phase').addEventListener('click', () => {
    try {
      game = reduce(game, {type: 'ADVANCE_PHASE', payload: {collisionChoices: game.collisionChoices ?? {}}});
      orderDraft = emptyDraftOrder();
      showHint('');
      persistAutosave();
      renderMatch();
      renderChrome();
    } catch (error) {
      showHint(error.message);
    }
  });

  logRoot.addEventListener('click', (event) => {
    const areaTarget = event.target.closest('[data-action="focus-area"]');
    if (areaTarget) {
      const card = areaTarget.closest('[data-index]');
      focusBodyArea(Number(card?.dataset.index ?? areaTarget.dataset.index), areaTarget.dataset.area);
      return;
    }
    const card = event.target.closest('[data-action="select-gladiator"]');
    if (card) {
      focusedArea = null;
      selectGladiator(Number(card.dataset.index));
    }
  });

  logRoot.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    const areaTarget = event.target.closest('[data-action="focus-area"]');
    if (!areaTarget) {
      return;
    }
    event.preventDefault();
    const card = areaTarget.closest('[data-index]');
    focusBodyArea(Number(card?.dataset.index ?? areaTarget.dataset.index), areaTarget.dataset.area);
  });

  const openJoinLobby = async (code) => {
    const startedEpoch = onlineEpoch;
    const saved = loadSeatSession(code);
    try {
      if (saved?.seatToken) {
        const payload = await joinOnlineRoomRequest(code, saved.seatToken);
        if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
          return;
        }
        applyOnlinePayload(payload, {enterMatch: payload.status !== 'waiting'});
        startPolling();
        render({scrollTop: true});
        return;
      }
      const preview = await pollOnlineRoomRequest(code, null);
      if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
        return;
      }
      lobby = {
        mode: 'join',
        code: preview.code,
        seats: preview.seats,
        status: preview.status,
      };
      view = 'lobby';
      writeRoomQuery(code);
      render({scrollTop: true});
    } catch (error) {
      if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
        return;
      }
      lobby = {mode: 'join', code, seats: [], error: error.message};
      view = 'lobby';
      render({scrollTop: true});
    }
  };

  setupRoot.addEventListener('submit', (event) => {
    const form = event.target.closest('[data-testid="join-code-form"]');
    if (!form) {
      return;
    }
    event.preventDefault();
    const input = form.querySelector('[data-action="room-code"]');
    const code = String(input?.value ?? '').trim().toUpperCase();
    if (code) {
      openJoinLobby(code);
    }
  });

  lobbyRoot?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) {
      return;
    }
    if (button.dataset.action === 'copy-invite') {
      const link = lobby?.inviteUrl ?? inviteLinkFor(online?.code);
      try {
        await navigator.clipboard.writeText(link);
        button.textContent = 'Copied!';
      } catch (error) {
        console.error({
          code: 'INVITE_COPY_FAILED',
          errorClass: error?.name ?? 'Error',
        });
        const input = lobbyRoot.querySelector('[data-testid="invite-link"]');
        input?.select();
      }
      return;
    }
    if (button.dataset.action === 'cancel-online') {
      stopPolling();
      online = null;
      lobby = null;
      setOnlineViewerId(null);
      writeRoomQuery(null);
      view = 'setup';
      render({scrollTop: true});
      return;
    }
    if (button.dataset.action === 'join-online' && lobby?.code) {
      const startedEpoch = onlineEpoch;
      try {
        const saved = loadSeatSession(lobby.code);
        const payload = await joinOnlineRoomRequest(lobby.code, saved?.seatToken);
        if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
          return;
        }
        applyOnlinePayload(payload, {enterMatch: payload.status !== 'waiting'});
        startPolling();
        render({scrollTop: true});
      } catch (error) {
        if (!onlineResponseIsCurrent(startedEpoch, onlineEpoch)) {
          return;
        }
        lobby = {...lobby, error: error.message};
        render();
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      pollOnline();
    }
  });

  bindArenaSelection(canvas, () => game, selectGladiator, () => {
    if (view === 'match') {
      renderArena(viewerState(game), selectedIndex, {canvas, orderDraft, selectedPhase});
    }
  });
  bindDiceUi();
  const returnToCampaign = () => {
    try {
      campaign = applyCampaignMatchResult(campaign, game);
      campaign = healPendingGladiators(campaign);
    } catch (error) {
      showHint(error.message);
      return;
    }
    game = createEmptyState();
    campaignError = '';
    view = 'campaign';
    persistAutosave();
    render({scrollTop: true});
  };

  victoryRoot?.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="play-again"]')) {
      if (campaign && game.campaignMatch) {
        returnToCampaign();
        return;
      }
      newMatchButton.click();
    }
  });

  const launchCampaignMatch = () => {
    campaign = prepareCampaignMatch(campaign);
    const options = campaignMatchOptions(campaign);
    game = reduce(createEmptyState(), {
      type: 'SETUP_MATCH',
      payload: options,
    });
    game.campaignMatch = true;
    applyAiProgress();
    selectedIndex = 0;
    selectedPhase = 1;
    plotHistory = [];
    orderDraft = emptyDraftOrder();
    lastSelectedAction = null;
    lastExplanationContext = null;
    explanationMatchSerial += 1;
    view = 'match';
    persistAutosave();
    render({scrollTop: true});
    maybeAutoResolveSolo();
  };

  campaignRoot?.addEventListener('click', (event) => {
    const leave = event.target.closest('[data-action="leave-campaign"]');
    if (leave) {
      campaign = null;
      campaignError = '';
      view = 'setup';
      render({scrollTop: true});
      return;
    }
    const button = event.target.closest('[data-campaign]');
    if (!button) {
      return;
    }
    const action = button.dataset.campaign;
    try {
      if (action === 'setup-mode') {
        campaignSetup = {
          ...campaignSetup,
          mode: button.dataset.mode,
          playerCount: button.dataset.mode === 'experience' ? 2 : campaignSetup.playerCount,
          playMode: button.dataset.mode === 'owning' ? 'hotseat' : campaignSetup.playMode,
        };
      } else if (action === 'setup-count') {
        campaignSetup = {...campaignSetup, playerCount: Number(button.dataset.count), playMode: 'hotseat'};
      } else if (action === 'setup-solo') {
        campaignSetup = {...campaignSetup, mode: 'experience', playerCount: 1, playMode: 'solo'};
      } else if (action === 'start') {
        const seedInput = campaignRoot.querySelector('[data-campaign-seed]');
        const limitInput = campaignRoot.querySelector('[data-campaign-limit]');
        campaignSetup = {
          ...campaignSetup,
          seed: Number(seedInput?.value ?? campaignSetup.seed) || 1981,
          matchLimit: Number(limitInput?.value ?? campaignSetup.matchLimit) || 10,
        };
        campaign = createCampaign({
          seed: campaignSetup.seed,
          mode: campaignSetup.mode,
          playerCount: campaignSetup.playerCount,
          playMode: campaignSetup.playMode,
          matchLimit: campaignSetup.matchLimit,
          advancedGame: campaignSetup.mode === 'owning',
        });
      } else if (action === 'spend') {
        campaign = spendExperience(campaign, button.dataset.gladiator, button.dataset.purchase);
      } else if (action === 'roll-pairing') {
        campaign = rollCampaignPairing(campaign);
      } else if (action === 'select-fighter') {
        campaign = selectCampaignFighter(campaign, button.dataset.owner, button.dataset.gladiator);
      } else if (action === 'armament') {
        campaign = chooseCampaignArmament(campaign, button.dataset.owner, button.dataset.armament);
      } else if (action === 'odds') {
        campaign = offerCampaignOdds(campaign, button.dataset.owner, Number(button.dataset.odds));
      } else if (action === 'mandatory-bet') {
        campaign = placeMandatoryBet(campaign, button.dataset.owner);
      } else if (action === 'side-bet') {
        campaign = placeSideBet(campaign, {
          backerId: campaignRoot.querySelector('[data-side="backer"]')?.value,
          layerId: campaignRoot.querySelector('[data-side="layer"]')?.value,
          gladiatorId: campaignRoot.querySelector('[data-side="gladiator"]')?.value,
          amount: Number(campaignRoot.querySelector('[data-side="amount"]')?.value ?? 0),
          odds: Number(campaignRoot.querySelector('[data-side="odds"]')?.value ?? 1),
        });
      } else if (action === 'resolve-auction') {
        const bids = [];
        campaignRoot.querySelectorAll('[data-bid-lot]').forEach((input) => {
          const amount = Number(input.value);
          if (amount > 0) {
            bids.push({
              ownerId: input.dataset.bidOwner,
              lotId: input.dataset.bidLot,
              amount,
            });
          }
        });
        campaign = resolveCampaignAuction(submitAuctionBids(campaign, bids));
      } else if (action === 'launch-match') {
        campaignError = '';
        launchCampaignMatch();
        return;
      }
      campaignError = '';
    } catch (error) {
      campaignError = error.message;
    }
    persistAutosave();
    render();
  });

  const handleSaveAction = (action, slotId) => {
    if (action === 'close') {
      savePanelOpen = false;
      saveStatus = '';
      renderChrome();
      return;
    }
    if (action === 'save') {
      if ((!game || game.status === 'empty') && !campaign) {
        saveStatus = 'Start a match or campaign before saving.';
        renderChrome();
        return;
      }
      const result = saveStore.save(slotId, currentSession());
      saveStatus = result.ok ? `Saved to ${slotId}.` : result.message;
      renderChrome();
      return;
    }
    if (action === 'load' || action === 'resume') {
      const result = saveStore.load(slotId);
      if (!result.ok) {
        saveStatus = result.message;
        savePanelOpen = true;
        renderChrome();
        return;
      }
      savePanelOpen = false;
      saveStatus = '';
      restoreEnvelope(result.envelope);
      return;
    }
    if (action === 'delete') {
      const result = saveStore.remove(slotId);
      saveStatus = result.ok ? `Deleted ${slotId}.` : result.message;
      renderChrome();
    }
  };

  document.getElementById('open-saves')?.addEventListener('click', () => {
    savePanelOpen = true;
    rulesOpen = false;
    renderChrome();
  });
  document.getElementById('open-rules')?.addEventListener('click', () => {
    rulesOpen = true;
    savePanelOpen = false;
    renderChrome();
  });
  document.getElementById('open-action-guide')?.addEventListener('click', () => {
    rulesOpen = true;
    savePanelOpen = false;
    rulesSection = 'action-guide';
    rulesQuery = '';
    renderChrome();
    rulesRoot?.querySelector('.rules-section')?.scrollIntoView({block: 'start'});
  });

  document.addEventListener('click', (event) => {
    const saveButton = event.target.closest('[data-save-action]');
    if (saveButton) {
      handleSaveAction(saveButton.dataset.saveAction, saveButton.dataset.slot);
      return;
    }
    if (event.target.closest('[data-rules-action="close"]')) {
      rulesOpen = false;
      renderChrome();
      return;
    }
    const jump = event.target.closest('[data-rules-jump]');
    if (jump) {
      rulesSection = jump.dataset.rulesJump;
      rulesQuery = '';
      renderChrome();
      rulesRoot?.querySelector('.rules-section')?.scrollIntoView({block: 'start'});
      return;
    }
    const filter = event.target.closest('[data-log-filter]');
    if (filter) {
      combatLogFilter = filter.dataset.logFilter;
      renderMatch();
      return;
    }
    if (event.target.closest('[data-log-toggle]')) {
      combatLogOpen = !combatLogOpen;
      renderMatch();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') {
      return;
    }
    if (rulesOpen || savePanelOpen) {
      rulesOpen = false;
      savePanelOpen = false;
      saveStatus = '';
      renderChrome();
    }
  });

  document.addEventListener('input', (event) => {
    const search = event.target.closest('[data-rules-search]');
    if (!search) {
      return;
    }
    rulesQuery = search.value;
    const cursor = search.selectionStart;
    renderChrome();
    const next = rulesRoot?.querySelector('[data-rules-search]');
    if (next) {
      next.focus();
      next.setSelectionRange(cursor, cursor);
    }
  });

  window.addEventListener('resize', syncChromeOffset);

  const bootRoom = roomCodeFromLocation();
  if (bootRoom) {
    openJoinLobby(bootRoom);
  } else {
    render();
  }
};

export const renderVictory = (root, state) => {
  if (!root) {
    return;
  }
  if (state.status !== 'ended' || !state.victory) {
    root.hidden = true;
    root.innerHTML = '';
    return;
  }
  const winner = escapeHtml(state.victory.winnerName ?? 'No winner');
  const rows = (state.victory.summary ?? []).map((entry) => {
    const fate = entry.missus === 'spared' || entry.leftArena
      ? 'Missus — spared'
      : entry.missus === 'polliceVerso'
        ? 'Pollice Verso'
        : (entry.alive ? (entry.conscious ? 'standing' : 'unconscious') : 'dead');
    return `<li>${escapeHtml(entry.name)}${entry.teamId ? ` · Team ${escapeHtml(entry.teamId)}` : ''}: ${fate} · CF ${entry.cf} · stun ${entry.stun}</li>`;
  }).join('');
  const missusRows = (state.victory.missus ?? []).map((entry) => {
    const loser = state.gladiators.find((gladiator) => gladiator.id === entry.loserId)?.name ?? entry.loserId;
    return `<li>${escapeHtml(loser)}: ${entry.spared ? 'Missus' : 'Pollice Verso'}${entry.dieRoll != null ? ` · die ${entry.dieRoll}` : ''} · net CF ${entry.netCf ?? 0}</li>`;
  }).join('');
  root.hidden = false;
  root.innerHTML = `
    <section class="victory-banner" data-testid="victory-banner" role="dialog" aria-label="Match over">
      <h2>Match Over</h2>
      <p>${state.victory.draw ? 'No remaining side holds the arena.' : `${winner} wins the match.`}</p>
      ${missusRows ? `<h3>Moment of Truth</h3><ul>${missusRows}</ul>` : ''}
      <ul>${rows}</ul>
      <button type="button" class="primary-btn" data-action="play-again">${state.campaignMatch ? 'Return to Campaign' : 'Play Again / New Match'}</button>
    </section>
  `;
};
