import {clear, drawGladiator, drawGrid, gladiatorAtCanvasPoint} from '../../js/gladiator/grid.js';
import {gladiatorColor} from '../engine/index.js';

export const renderArena = (state, selectedIndex) => {
  clear();
  drawGrid();

  (state.droppedItems ?? []).forEach((item) => {
    if (item.position) {
      drawGladiator(item.kind === 'shield' ? 'S' : item.kind === 'net' ? 'N' : 'W', item.position, 0, {
        selected: false,
        color: '#6d5c4b',
      });
    }
  });

  state.gladiators.forEach((gladiator, index) => {
    drawGladiator(index + 1, gladiator.position, gladiator.facing, {
      selected: index === selectedIndex,
      color: gladiatorColor(index),
      posture: gladiator.posture,
      stun: gladiator.stun ?? 0,
      conscious: gladiator.conscious !== false,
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
