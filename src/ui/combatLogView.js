import {COMBAT_LOG_FILTERS, combatLogEntries, formatCombatLogEntry} from '../engine/combatLog.js';
import {parseOrder} from '../engine/index.js';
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

const ORDER_TOKEN = String.raw`(?:\((?:LN[123]|K[1-6]|TN|SN|RN|Q|L|R)\)|RO-(?:FL|FR|BL|BR)|SFL|SFR|SBL|SBR|KN|[FBCXSR])`;
const ORDER_RUN = new RegExp(`${ORDER_TOKEN}(?:${ORDER_TOKEN})*`, 'g');

const isOrderBoundary = (character) => character == null || !/[A-Za-z0-9]/.test(character);

const translateCompleteOrders = (text) =>
  String(text).replace(ORDER_RUN, (chunk, offset, source) => {
    const before = source[offset - 1];
    const after = source[offset + chunk.length];
    if (!isOrderBoundary(before) || !isOrderBoundary(after)) {
      return chunk;
    }
    try {
      const order = parseOrder(chunk);
      if (order.empty) {
        return chunk;
      }
      return formatOrderPlain(chunk);
    } catch {
      return chunk;
    }
  });

const replaceExactNotation = (text, notation) => {
  if (!notation) {
    return text;
  }
  const plain = formatOrderPlain(notation);
  const escaped = String(notation).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${escaped}(?=$|[^A-Za-z0-9])`, 'g');
  return String(text).replace(pattern, (_, prefix) => `${prefix}${plain}`);
};

const notationsFromEntry = (entry) => {
  if (!entry || entry.hidden) {
    return [];
  }
  if (entry.notation) {
    return [entry.notation];
  }
  if (entry.orders && typeof entry.orders === 'object') {
    return Object.values(entry.orders).filter(Boolean);
  }
  if (entry.phases && typeof entry.phases === 'object') {
    return Object.values(entry.phases).filter(Boolean);
  }
  return [];
};

export const plainCombatLogText = (formatted, entry = null) => {
  if (!formatted || (formatted.category !== 'orders' && formatted.category !== 'movement')) {
    return formatted;
  }
  let text = String(formatted.text);
  notationsFromEntry(entry)
    .slice()
    .sort((left, right) => String(right).length - String(left).length)
    .forEach((notation) => {
      text = replaceExactNotation(text, notation);
    });
  return {
    ...formatted,
    text: translateCompleteOrders(text),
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
  const formattedEntries = combatLogEntries(state, {filter, viewer: true});
  const rawEntries = (state?.log ?? [])
    .map((entry) => ({entry, formatted: formatCombatLogEntry(entry, state)}))
    .filter((item) => item.formatted);
  const entries = formattedEntries.map((formatted) => {
    const match = rawEntries.find((item) =>
      item.formatted.category === formatted.category && item.formatted.text === formatted.text,
    );
    const redacted = match?.entry?.hidden ? null : match?.entry ?? null;
    return plainCombatLogText(formatted, redacted);
  });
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
