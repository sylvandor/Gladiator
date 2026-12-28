import {COMBAT_LOG_FILTERS, combatLogEntries, formatCombatLogEntry} from '../engine/combatLog.js';
import {formatOrderPlain} from './actionCatalog.js';
import {getOnlineViewerId} from './plotView.js';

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

const nameOf = (state, id) =>
  state?.gladiators?.find((gladiator) => gladiator.id === id)?.name ?? id ?? 'Gladiator';

const plainOrder = (notation, emptyLabel) =>
  notation ? formatOrderPlain(notation) : emptyLabel;

const plainOrderLogText = (entry, state) => {
  if (!entry || entry.hidden) {
    return null;
  }
  const name = nameOf(state, entry.gladiatorId);
  switch (entry.type) {
    case 'turnPhasePlotted':
      return `${name} plotted phase ${entry.phase}: ${plainOrder(entry.notation, 'Wait')}.`;
    case 'phaseOrderPlotted':
      return `${name} plotted ${plainOrder(entry.notation, 'no movement')}.`;
    case 'phaseOrdersRevealed': {
      const parts = Object.entries(entry.orders ?? {}).map(([id, notation]) =>
        `${nameOf(state, id)}: ${plainOrder(notation, 'Wait')}`,
      );
      return `Phase ${entry.phase} revealed — ${parts.join(' · ')}`;
    }
    case 'aiTurnPlotted': {
      const phases = Object.entries(entry.phases ?? {})
        .filter(([, notation]) => notation)
        .map(([phase, notation]) => `Phase ${phase}: ${formatOrderPlain(notation)}`)
        .join(', ');
      if (!phases) {
        return null;
      }
      return `${name} (${entry.style ?? 'balanced'} AI) plotted Turn orders: ${phases}.`;
    }
    case 'movementExecuted':
      return `${name} executed ${plainOrder(entry.notation, 'no movement')}.`;
    case 'illegalOrderTreatedAsNoMovement':
      return `${name} wrote an illegal order (${plainOrder(entry.notation, 'no movement')}); treated as no movement (6.6).`;
    case 'proneReplotLocked':
      return entry.hidden
        ? `${name} locked a secret prone rewrite.`
        : `${name} rewrote phase ${entry.phase} as ${plainOrder(entry.notation, 'Wait')} (15.7).`;
    case 'proneReplotStarted':
      return `Phase ${entry.phase}: a prone gladiator must rewrite the phase as kneel or roll (15.7).`;
    case 'proneReplotCompleted':
      return `Phase ${entry.phase}: prone rewrite locked. Orders can be resolved.`;
    default:
      return null;
  }
};

export const plainCombatLogText = (formatted, entry = null, state = {}) => {
  if (!formatted || (formatted.category !== 'orders' && formatted.category !== 'movement')) {
    return formatted;
  }
  const rebuilt = plainOrderLogText(entry, state);
  return {
    ...formatted,
    text: rebuilt ?? formatted.text,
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
  const viewerId = state?.playMode === 'online'
    ? getOnlineViewerId()
    : (state?.plotting?.currentGladiatorId ?? state?.combat?.currentGladiatorId ?? null);
  const formattedEntries = combatLogEntries(state, {filter, viewer: true, viewerId});
  const sourceByLine = new Map();
  (state?.log ?? []).forEach((entry) => {
    const formatted = formatCombatLogEntry(entry, state);
    if (!formatted) {
      return;
    }
    const key = `${formatted.category}\0${formatted.text}`;
    const bucket = sourceByLine.get(key);
    if (bucket) {
      bucket.push(entry);
    } else {
      sourceByLine.set(key, [entry]);
    }
  });
  const entries = formattedEntries.map((formatted) => {
    const bucket = sourceByLine.get(`${formatted.category}\0${formatted.text}`);
    const match = bucket?.length ? bucket.shift() : null;
    const redacted = match?.hidden ? null : match;
    return plainCombatLogText(formatted, redacted, state);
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
