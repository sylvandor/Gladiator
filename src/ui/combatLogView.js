import {COMBAT_LOG_FILTERS, combatLogEntries} from '../engine/combatLog.js';
import {formatOrderPlain} from './actionCatalog.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export const nextCombatLogScroll = ({
  previousScrollTop = 0,
  previousScrollHeight = 0,
  previousClientHeight = 0,
  nextScrollHeight = 0,
  nextClientHeight = 0,
} = {}) => {
  const atBottom = previousScrollHeight - previousScrollTop - previousClientHeight <= 8;
  if (atBottom) {
    return Math.max(0, nextScrollHeight - nextClientHeight);
  }
  return Math.max(0, previousScrollTop);
};

const ORDER_TEXT = /\b(?:(?:\((?:LN[123]|K[1-6]|TN|SN|RN|Q|L|R)\))+|(?:(?:\((?:LN[123]|K[1-6]|TN|SN|RN|Q|L|R)\))*)(?:RO-(?:FL|FR|BL|BR)|SFL|SFR|SBL|SBR|KN|[FBCXSR])(?:\((?:LN[123]|K[1-6]|TN|SN|RN|Q|L|R)\))*)\b/g;

export const plainCombatLogText = (formatted) => {
  if (!formatted || (formatted.category !== 'orders' && formatted.category !== 'movement')) {
    return formatted;
  }
  return {
    ...formatted,
    text: String(formatted.text).replace(ORDER_TEXT, (chunk) => formatOrderPlain(chunk)),
  };
};

export const renderCombatLog = (root, state, {filter = 'all', open = true} = {}) => {
  if (!root) {
    return;
  }
  const previousList = root.querySelector?.('.combat-log__list');
  const previousScroll = previousList
    ? {
      previousScrollTop: previousList.scrollTop,
      previousScrollHeight: previousList.scrollHeight,
      previousClientHeight: previousList.clientHeight,
    }
    : null;
  const entries = combatLogEntries(state, {filter, viewer: true}).map(plainCombatLogText);
  const filters = COMBAT_LOG_FILTERS.map((item) => `
    <button type="button" class="count-btn${filter === item.id ? ' is-selected' : ''}" data-log-filter="${item.id}" data-testid="log-filter-${item.id}">
      ${escapeHtml(item.label)}
    </button>
  `).join('');
  const lines = entries.map((entry) => `
    <li data-log-category="${escapeHtml(entry.category)}">
      <span class="combat-log__cat">${escapeHtml(entry.category)}</span>
      <span class="combat-log__text">${escapeHtml(entry.text)}</span>
    </li>
  `).join('');

  root.innerHTML = `
    <section class="combat-log action-log${open ? ' is-open' : ''}" data-testid="combat-log" aria-label="Combat log">
      <header class="combat-log__header">
        <h2>Combat Log</h2>
        <button type="button" data-log-toggle data-testid="combat-log-toggle" aria-expanded="${open ? 'true' : 'false'}">
          ${open ? 'Hide log' : 'Show log'}
        </button>
      </header>
      <div class="combat-log__body" ${open ? '' : 'hidden'}>
        <div class="count-toggle combat-log__filters" role="group" aria-label="Combat log filters">${filters}</div>
        <p class="action-log-legacy" hidden data-testid="action-log">Turn / Phase Action Log</p>
        ${entries.length === 0
          ? '<p>No matching events yet.</p>'
          : `<ol class="combat-log__list" data-testid="combat-log-list">${lines}</ol>`}
      </div>
    </section>
  `;
  const nextList = root.querySelector?.('.combat-log__list');
  if (nextList && previousScroll) {
    nextList.scrollTop = nextCombatLogScroll({
      ...previousScroll,
      nextScrollHeight: nextList.scrollHeight,
      nextClientHeight: nextList.clientHeight,
    });
  } else if (nextList) {
    nextList.scrollTop = nextList.scrollHeight;
  }
};
