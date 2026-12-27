import {bindDiceUi} from '../../js/gladiator/die.js';
import {
  applyAssignedSetupShield,
  canStartMatch,
  createEmptyState,
  createSetupDraft,
  matchOptionsFromDraft,
  reduce,
  remainingAllowance,
  rollSetupGladiator,
  setSetupPlayerCount,
  setSetupSeed,
  updateSetupGladiator,
  validateOrder,
  verifySetupShield,
} from '../engine/index.js';
import {bindArenaSelection, renderArena, syncGladiatorSelect} from './arenaView.js';
import {renderLogSheets} from './logSheetView.js';
import {gladiatorSelectOptions, setupChangeRequiresRender} from './format.js';
import {renderSetupView} from './setupView.js';

const emptyDraftOrder = () => ({
  standard: null,
  rollDirection: null,
  quick: false,
  turnsBefore: [],
  turnsAfter: [],
  kick: null,
  net: null,
  layHex: null,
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
  const matchRoot = document.getElementById('match-root');
  const logRoot = document.getElementById('log-sheets');
  const canvas = document.getElementById('canvas');
  const gladiatorSelect = document.getElementById('gladiator');
  const newMatchButton = document.getElementById('new-match');
  const hint = document.getElementById('order-hint');
  const preview = document.getElementById('order-preview');

  let draft = createSetupDraft({playerCount: 2});
  let game = createEmptyState();
  let selectedIndex = 0;
  let view = 'setup';
  let orderDraft = emptyDraftOrder();

  const selectedGladiator = () => game.gladiators[selectedIndex];

  const showHint = (message) => {
    hint.hidden = !message;
    hint.textContent = message ?? '';
  };

  const showView = () => {
    const inMatch = view === 'match';
    setupRoot.hidden = inMatch;
    matchRoot.hidden = !inMatch;
    newMatchButton.hidden = !inMatch;
  };

  const syncOrderButtons = () => {
    document.querySelectorAll('[data-standard]').forEach((button) => {
      button.classList.toggle('is-selected', button.dataset.standard === orderDraft.standard);
    });
    document.querySelectorAll('[data-roll]').forEach((button) => {
      button.classList.toggle('is-selected', button.dataset.roll === orderDraft.rollDirection);
    });
    document.getElementById('roll-directions').hidden = orderDraft.standard !== 'RO';
    document.getElementById('quick-move').classList.toggle('is-selected', orderDraft.quick);
    document.querySelectorAll('[data-turn-before]').forEach((button) => {
      const count = orderDraft.turnsBefore.filter((turn) => turn === button.dataset.turnBefore).length;
      button.classList.toggle('is-selected', count > 0);
    });
    document.querySelectorAll('[data-turn-after]').forEach((button) => {
      const count = orderDraft.turnsAfter.filter((turn) => turn === button.dataset.turnAfter).length;
      button.classList.toggle('is-selected', count > 0);
    });
    document.querySelectorAll('[data-kick]').forEach((button) => {
      button.classList.toggle('is-selected', Number(button.dataset.kick) === orderDraft.kick);
    });
    document.querySelectorAll('[data-special]').forEach((button) => {
      if (button.dataset.special === 'Q') {
        return;
      }
      button.classList.toggle('is-selected', button.dataset.special === orderDraft.net);
    });
    document.querySelectorAll('[data-lay]').forEach((button) => {
      button.classList.toggle('is-selected', orderDraft.net === 'LN' && Number(button.dataset.lay) === orderDraft.layHex);
    });
    preview.textContent = `Draft: ${notationFromDraft(orderDraft) || '—'}`;
  };

  const refreshDraftHint = () => {
    const gladiator = selectedGladiator();
    const notation = notationFromDraft(orderDraft);
    if (!gladiator || !notation) {
      showHint('');
      return;
    }
    const validation = validateOrder(game, gladiator, notation);
    showHint(validation.ok ? '' : validation.errors.join(' '));
  };

  const renderMatch = () => {
    if (view !== 'match') {
      return;
    }
    if (selectedIndex >= game.gladiators.length) {
      selectedIndex = 0;
    }
    const gladiator = selectedGladiator();
    syncGladiatorSelect(gladiatorSelect, game, selectedIndex);
    renderArena(game, selectedIndex);
    renderLogSheets(logRoot, game, selectedIndex);
    document.getElementById('turn-phase-label').textContent =
      `Turn ${game.turn} · Phase ${game.phase} / 8 · ${game.phaseStep ?? 'plot'}`;
    document.getElementById('allowance-label').textContent = gladiator
      ? `${gladiator.name}: ${remainingAllowance(gladiator)} of ${gladiator.moveAllowance} phases left`
      : 'Move left: —';
    const plotted = game.plots?.[gladiator?.id]?.[game.phase]?.notation;
    document.getElementById('plot-label').textContent = `Order: ${plotted || 'none'}`;
    document.getElementById('advance-phase').textContent =
      game.phase === 8 ? 'Advance Phase / Next Turn' : 'Advance Phase';
    syncOrderButtons();
  };

  const render = ({scrollTop = false} = {}) => {
    showView();
    if (view === 'setup') {
      renderSetupView(setupRoot, draft);
    } else {
      renderMatch();
    }
    if (scrollTop) {
      window.scrollTo(0, 0);
    }
  };

  const selectGladiator = (index) => {
    selectedIndex = index;
    orderDraft = emptyDraftOrder();
    showHint('');
    renderMatch();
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
      game = reduce(game, {
        type: 'SETUP_MATCH',
        payload: matchOptionsFromDraft(draft),
      });
      selectedIndex = 0;
      orderDraft = emptyDraftOrder();
      view = 'match';
      render({scrollTop: true});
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
  });

  setupRoot.addEventListener('input', (event) => {
    const field = event.target.closest('[data-action="name"]');
    if (!field) {
      return;
    }
    draft = updateSetupGladiator(draft, Number(field.dataset.index), {name: field.value});
  });

  newMatchButton.addEventListener('click', () => {
    draft = createSetupDraft({playerCount: draft.playerCount, seed: draft.seed});
    game = createEmptyState();
    selectedIndex = 0;
    orderDraft = emptyDraftOrder();
    view = 'setup';
    render({scrollTop: true});
  });

  gladiatorSelect.addEventListener('change', () => {
    selectGladiator(Number(gladiatorSelect.value));
  });

  matchRoot.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) {
      return;
    }

    if (button.dataset.standard) {
      orderDraft.standard = button.dataset.standard;
      if (orderDraft.standard !== 'RO') {
        orderDraft.rollDirection = null;
      }
      syncOrderButtons();
      refreshDraftHint();
      return;
    }
    if (button.dataset.roll) {
      orderDraft.standard = 'RO';
      orderDraft.rollDirection = button.dataset.roll;
      syncOrderButtons();
      refreshDraftHint();
      return;
    }
    if (button.dataset.special === 'Q') {
      orderDraft.quick = !orderDraft.quick;
      syncOrderButtons();
      refreshDraftHint();
      return;
    }
    if (button.dataset.turnBefore) {
      orderDraft.turnsBefore = [...orderDraft.turnsBefore, button.dataset.turnBefore];
      syncOrderButtons();
      refreshDraftHint();
      return;
    }
    if (button.dataset.turnAfter) {
      orderDraft.turnsAfter = [...orderDraft.turnsAfter, button.dataset.turnAfter];
      syncOrderButtons();
      refreshDraftHint();
      return;
    }
    if (button.dataset.kick) {
      const kick = Number(button.dataset.kick);
      orderDraft.kick = orderDraft.kick === kick ? null : kick;
      syncOrderButtons();
      refreshDraftHint();
      return;
    }
    if (button.dataset.lay) {
      orderDraft.net = 'LN';
      orderDraft.layHex = Number(button.dataset.lay);
      syncOrderButtons();
      refreshDraftHint();
      return;
    }
    if (button.dataset.special) {
      orderDraft.net = orderDraft.net === button.dataset.special ? null : button.dataset.special;
      if (orderDraft.net !== 'LN') {
        orderDraft.layHex = null;
      }
      syncOrderButtons();
      refreshDraftHint();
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
        payload: {gladiatorId: gladiator.id, notation},
      });
      showHint('');
      renderMatch();
    } catch (error) {
      showHint(error.message);
    }
  });

  document.getElementById('clear-order').addEventListener('click', () => {
    const gladiator = selectedGladiator();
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
    renderMatch();
  });

  document.getElementById('advance-phase').addEventListener('click', () => {
    try {
      game = reduce(game, {type: 'ADVANCE_PHASE'});
      orderDraft = emptyDraftOrder();
      showHint('');
      renderMatch();
    } catch (error) {
      showHint(error.message);
    }
  });

  logRoot.addEventListener('click', (event) => {
    const card = event.target.closest('[data-action="select-gladiator"]');
    if (card) {
      selectGladiator(Number(card.dataset.index));
    }
  });

  bindArenaSelection(canvas, () => game, selectGladiator);
  bindDiceUi();
  render();
};
