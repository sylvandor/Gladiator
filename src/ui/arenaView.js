import {clear, drawGladiator, drawGrid, gladiatorAtCanvasPoint} from '../../js/gladiator/grid.js';
import {gladiatorColor} from '../engine/index.js';

export const renderArena = (state, selectedIndex) => {
  clear();
  drawGrid();

  state.gladiators.forEach((gladiator, index) => {
    drawGladiator(index + 1, gladiator.position, gladiator.facing, {
      selected: index === selectedIndex,
      color: gladiatorColor(index),
    });
  });
};

export const bindArenaSelection = (canvas, getState, onSelect) => {
  canvas.addEventListener('click', (event) => {
    const state = getState();
    if (!state?.gladiators?.length) {
      return;
    }
    const index = gladiatorAtCanvasPoint(state.gladiators, event.clientX, event.clientY);
    if (index != null) {
      onSelect(index);
    }
  });
};

export const syncGladiatorSelect = (select, state, selectedIndex) => {
  const current = String(selectedIndex);
  select.innerHTML = state.gladiators.map((gladiator, index) =>
    `<option value="${index}">${index + 1} · ${gladiator.name}</option>`,
  ).join('');
  select.value = current;
};
