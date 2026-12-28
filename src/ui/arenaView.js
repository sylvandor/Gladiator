import {previewOrderGeometry} from '../engine/index.js';
import {
  arenaShowCoords,
  gladiatorAtCanvasPoint as hitGladiator,
  hexAtCanvasPoint,
  renderArenaCanvas,
  setArenaHoverHex,
  setArenaShowCoords,
} from './arenaRenderer.js';
import {gladiatorSelectOptions} from './format.js';

const notationFromDraft = (draft) => {
  if (!draft) {
    return '';
  }
  const tokens = [];
  (draft.turnsBefore ?? []).forEach((turn) => tokens.push(`(${turn})`));
  if (draft.quick) {
    tokens.push('(Q)');
  }
  if (draft.standard === 'RO' && draft.rollDirection) {
    tokens.push(`RO-${draft.rollDirection}`);
  } else if (draft.standard) {
    tokens.push(draft.standard);
  }
  (draft.turnsAfter ?? []).forEach((turn) => tokens.push(`(${turn})`));
  return tokens.join('');
};

const pathPreviewFor = (state, selectedIndex, orderDraft) => {
  const gladiator = state.gladiators?.[selectedIndex];
  const notation = notationFromDraft(orderDraft);
  if (!gladiator?.position || !notation) {
    return [];
  }
  try {
    return previewOrderGeometry(gladiator, notation).path ?? [];
  } catch (error) {
    console.error({
      code: 'ORDER_PREVIEW_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return [];
  }
};

export const renderArena = (state, selectedIndex, options = {}) => {
  const canvas = options.canvas ?? document.getElementById('canvas');
  if (!canvas) {
    return;
  }
  renderArenaCanvas(canvas, state, selectedIndex, {
    path: pathPreviewFor(state, selectedIndex, options.orderDraft),
  });
};

export const bindArenaSelection = (canvas, getState, onSelect, onRender) => {
  const redraw = () => {
    if (typeof onRender === 'function') {
      onRender();
    }
  };

  canvas.addEventListener('click', (event) => {
    const state = getState();
    if (!state?.gladiators?.length) {
      return;
    }
    const index = hitGladiator(canvas, state.gladiators, event.clientX, event.clientY);
    if (index != null) {
      onSelect(index);
    }
  });

  let lastHoverKey = '';
  canvas.addEventListener('pointermove', (event) => {
    const hex = hexAtCanvasPoint(canvas, event.clientX, event.clientY);
    const key = hex ? `${hex.q},${hex.r},${hex.s}` : '';
    if (key === lastHoverKey) {
      return;
    }
    lastHoverKey = key;
    setArenaHoverHex(hex);
    redraw();
  });

  canvas.addEventListener('pointerleave', () => {
    setArenaHoverHex(null);
    redraw();
  });

  const toggle = document.getElementById('toggle-hex-coords');
  toggle?.addEventListener('click', () => {
    setArenaShowCoords(!arenaShowCoords());
    toggle.classList.toggle('is-selected', arenaShowCoords());
    toggle.setAttribute('aria-pressed', arenaShowCoords() ? 'true' : 'false');
    redraw();
  });

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => redraw());
    observer.observe(canvas);
  }
  window.addEventListener('resize', redraw);
};

export const syncGladiatorSelect = (select, state, selectedIndex) => {
  const current = String(selectedIndex);
  select.replaceChildren();
  for (const option of gladiatorSelectOptions(state.gladiators)) {
    const element = document.createElement('option');
    element.value = option.value;
    element.textContent = option.label;
    select.appendChild(element);
  }
  select.value = current;
};

export {gladiatorAtCanvasPoint} from './arenaRenderer.js';
