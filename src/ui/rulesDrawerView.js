import {
  RULES_REFERENCE,
  findRulesSection,
  rulesReferenceTables,
  searchRulesReference,
} from '../data/rulesReference.js';
import {ACTION_GUIDE, actionButtonLabel} from './actionCatalog.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const tableHtml = (caption, headers, rows) => `
  <div class="rules-table-wrap">
    <table class="rules-table">
      <caption>${escapeHtml(caption)}</caption>
      <thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead>
      <tbody>
        ${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table>
  </div>
`;

const SPECIALS_ALLOWED_PLAIN = {
  All: 'All special actions',
  'No (K#)': 'No kick',
  None: 'None',
  'No (Q)': 'No Quick Move',
  'Only one (L) or (R)': 'Only one left or right turn',
  'Only (L) or (R)': 'Only left or right turns',
  'No (Q) or (K#)': 'No Quick Move or kick',
  'Only (Q)': 'Only Quick Move',
};

const tablesForSection = (sectionId) => {
  const data = rulesReferenceTables();
  if (sectionId === 'actions') {
    return tableHtml(
      'Standard actions',
      ['1981 notation', 'Action', 'Specials allowed'],
      data.actions.rows.map((row) => [
        row.code,
        actionButtonLabel({standard: row.code}) || row.name,
        SPECIALS_ALLOWED_PLAIN[row.specialAllowed] ?? row.specialAllowed,
      ]),
    );
  }
  if (sectionId === 'action-guide') {
    return tableHtml(
      'Movement actions',
      ['Action', 'What it does', '1981 notation'],
      ACTION_GUIDE.map((entry) => [entry.name, entry.meaning, entry.notation]),
    );
  }
  if (sectionId === 'crt') {
    return tableHtml(
      'Combat Results Table',
      ['Dice', '0', '1', '2', '3', '4', '5'],
      data.crt.rows.map((row) => [row.key, ...row.results]),
    );
  }
  if (sectionId === 'hit-location') {
    return tableHtml(
      'Hit locations',
      ['#', 'Area'],
      data.hitLocation.map((area) => [area.id, area.name]),
    );
  }
  if (sectionId === 'wounds') {
    return tableHtml(
      'Wound & Stun Severity',
      ['Dice', 'Wounds', 'Stun'],
      data.wounds.rows.map((row) => [row.key, row.wounds, row.stun]),
    );
  }
  if (sectionId === 'retiarius') {
    return tableHtml(
      'Net costs and checks',
      ['Action', 'Rule'],
      [
        ['Toss net', `${data.retiarius.netCosts.toss} CF`],
        ['Swing net', `${data.retiarius.netCosts.swing} CF`],
        ['Lay net', `${data.retiarius.netCosts.lay} CF`],
        ['Escape', data.retiarius.escape],
        ['Drag prone', data.retiarius.drag],
      ],
    );
  }
  if (sectionId === 'missus') {
    return tableHtml(
      'Missus Chart',
      ['Die', ...data.missus.columnsAttackCfMinusDefenseCf],
      Object.entries(data.missus.table).map(([die, row]) => [die, ...row]),
    );
  }
  if (sectionId === 'campaign') {
    return tableHtml(
      'Experience purchases',
      ['Purchase', 'Cost'],
      Object.entries(data.campaign.purchases).map(([key, cost]) => [key, cost]),
    );
  }
  return '';
};

export const renderRulesDrawer = (root, {open = false, query = '', sectionId = 'sequence'} = {}) => {
  if (!root) {
    return;
  }
  root.hidden = !open;
  if (!open) {
    root.innerHTML = '';
    return;
  }
  const matches = searchRulesReference(query);
  const active = findRulesSection(sectionId) && matches.some((entry) => entry.id === sectionId)
    ? findRulesSection(sectionId)
    : (matches[0] ?? null);
  const jumps = RULES_REFERENCE.sections.map((entry) => `
    <button type="button" class="count-btn${active?.id === entry.id ? ' is-selected' : ''}" data-rules-jump="${entry.id}">
      ${escapeHtml(entry.title)}
    </button>
  `).join('');
  const body = active
    ? `
      <article class="rules-section" id="rules-${escapeHtml(active.id)}" data-testid="rules-section">
        <h3>${escapeHtml(active.title)}</h3>
        <p>${escapeHtml(active.body)}</p>
        ${tablesForSection(active.id)}
      </article>
    `
    : '<p>No rules sections match that search.</p>';

  root.innerHTML = `
    <div class="drawer-backdrop" data-rules-action="close"></div>
    <aside class="rules-drawer" data-testid="rules-drawer" role="dialog" aria-label="Rules reference">
      <header>
        <div>
          <p class="eyebrow">${escapeHtml(RULES_REFERENCE.baseline)}</p>
          <h2>Rules Reference</h2>
        </div>
        <button type="button" data-rules-action="close" aria-label="Close rules">Close</button>
      </header>
      <label class="rules-search">
        Search
        <input type="search" value="${escapeHtml(query)}" data-rules-search data-testid="rules-search" placeholder="Net, CRT, campaign…" />
      </label>
      <nav class="rules-jumps" aria-label="Rules sections">${jumps}</nav>
      <div class="rules-drawer__body">${body}</div>
    </aside>
  `;
};
