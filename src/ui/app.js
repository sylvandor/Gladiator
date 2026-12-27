import {bindDiceUi} from '../../js/gladiator/die.js';
import {
  applyAssignedSetupShield,
  canStartMatch,
  createEmptyState,
  createSetupDraft,
  matchOptionsFromDraft,
  reduce,
  rollSetupGladiator,
  setSetupPlayerCount,
  setSetupSeed,
  updateSetupGladiator,
  verifySetupShield,
} from '../engine/index.js';
import {bindArenaSelection, renderArena, syncGladiatorSelect} from './arenaView.js';
import {renderLogSheets} from './logSheetView.js';
import {gladiatorSelectOptions, setupChangeRequiresRender} from './format.js';
import {renderSetupView} from './setupView.js';

const MOVE_ACTIONS = new Set(['forward', 'backward', 'charge', 'fsl', 'fsr', 'bsl', 'bsr']);

export const startApp = () => {
  const setupRoot = document.getElementById('setup-root');
  const matchRoot = document.getElementById('match-root');
  const logRoot = document.getElementById('log-sheets');
  const canvas = document.getElementById('canvas');
  const gladiatorSelect = document.getElementById('gladiator');
  const newMatchButton = document.getElementById('new-match');

  let draft = createSetupDraft({playerCount: 2});
  let game = createEmptyState();
  let selectedIndex = 0;
  let view = 'setup';

  const selectedGladiator = () => game.gladiators[selectedIndex];

  const showView = () => {
    const inMatch = view === 'match';
    setupRoot.hidden = inMatch;
    matchRoot.hidden = !inMatch;
    newMatchButton.hidden = !inMatch;
  };

  const renderMatch = () => {
    if (view !== 'match') {
      return;
    }
    if (selectedIndex >= game.gladiators.length) {
      selectedIndex = 0;
    }
    syncGladiatorSelect(gladiatorSelect, game, selectedIndex);
    renderArena(game, selectedIndex);
    renderLogSheets(logRoot, game, selectedIndex);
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
    view = 'setup';
    render({scrollTop: true});
  });

  gladiatorSelect.addEventListener('change', () => {
    selectGladiator(Number(gladiatorSelect.value));
  });

  document.getElementById('action-click').addEventListener('click', () => {
    const gladiator = selectedGladiator();
    const action = document.getElementById('action').value;
    if (!gladiator || !MOVE_ACTIONS.has(action)) {
      return;
    }
    game = reduce(game, {
      type: 'MOVE_GLADIATOR',
      payload: {gladiatorId: gladiator.id, action},
    });
    renderMatch();
  });

  document.getElementById('sa-click').addEventListener('click', () => {
    const gladiator = selectedGladiator();
    const direction = document.getElementById('special-action').value;
    if (!gladiator) {
      return;
    }
    game = reduce(game, {
      type: 'TURN_GLADIATOR',
      payload: {gladiatorId: gladiator.id, direction},
    });
    renderMatch();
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
