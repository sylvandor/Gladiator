import {matchLogSheets} from '../engine/index.js';
import {renderBodySilhouette} from './silhouetteView.js';
import {display8Categories} from './visualMap.js';
import {logSheetsForDisplay} from './format.js';
import {formatOrderPlain} from './actionCatalog.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const woundPips = (wounds, capacity) => {
  const total = Math.max(capacity ?? 0, wounds, 1);
  return Array.from({length: total}, (_, index) =>
    `<span class="wound-pip${index < wounds ? ' is-hit' : ''}"></span>`,
  ).join('');
};

const display8Strip = (area, capacity) => {
  const categories = display8Categories(area.id, area.wounds, capacity);
  if (!categories.length) {
    return '';
  }
  return `<div class="display8-strip" aria-label="Display 8 ${escapeHtml(area.name)} categories">${
    categories.map((category) =>
      `<span class="display8-cell${category.checked ? ' is-hit' : ''}">${escapeHtml(category.label)}</span>`,
    ).join('')
  }</div>`;
};

const logSheetCard = (sheet, selected, focusedArea) => `
  <article class="log-sheet${selected ? ' is-active' : ''}" data-action="select-gladiator" data-index="${sheet.index}" tabindex="0">
    <header class="log-sheet__header">
      <span class="color-badge" style="background:${sheet.color}"></span>
      <div>
        <h2>${escapeHtml(sheet.name)}${sheet.teamLabel ? ` · ${escapeHtml(sheet.teamLabel)}` : ''}</h2>
        <p>${escapeHtml(sheet.typeLabel)} · ID ${sheet.counterId} · Move ${sheet.moveAllowance} · Left ${sheet.remainingAllowance}</p>
      </div>
    </header>
    <p class="log-sheet__place">Hex ${escapeHtml(sheet.hex)} · Facing ${escapeHtml(sheet.facingLabel)}</p>
    <p class="status-badge status-badge--${escapeHtml((sheet.statusBadge ?? 'Fighting').toLowerCase())}">${escapeHtml(sheet.statusBadge ?? 'Fighting')}</p>
    ${sheet.injuries?.length ? `<p class="injury-list">Injuries: ${sheet.injuries.map((injury) => escapeHtml(injury)).join(', ')}${sheet.helmetLost ? ' · helmet lost' : ''}${sheet.mortal ? ' · mortal' : ''}</p>` : (sheet.helmetLost || sheet.mortal ? `<p class="injury-list">${sheet.helmetLost ? 'Helmet lost' : ''}${sheet.mortal ? ' Mortal wound' : ''}</p>` : '')}
    <p class="shield-track">Shield boxes checked: ${sheet.shieldChecked ?? 0}${sheet.shieldRuined ? ' · ruined' : ''}</p>
    ${sheet.shieldTrack?.length ? `<div class="shield-boxes" aria-label="Shield display">${sheet.shieldTrack.map((box) => `<span class="shield-box${box.checked ? ' is-hit' : ''}">${escapeHtml(box.label)}</span>`).join('')}</div>` : ''}
    <dl class="stat-grid">
      <div><dt>CF</dt><dd>${sheet.cfCurrent} / ${sheet.cfMax}</dd></div>
      <div><dt>NF</dt><dd>${sheet.nf}</dd></div>
      <div><dt>TR</dt><dd>${sheet.tr}</dd></div>
      <div><dt>ST</dt><dd>${sheet.st}</dd></div>
      <div><dt>AG</dt><dd>${sheet.ag}</dd></div>
      <div><dt>CON</dt><dd>${sheet.con}</dd></div>
      <div><dt>W</dt><dd>${sheet.w}</dd></div>
      <div><dt>Move</dt><dd>${sheet.remainingAllowance}/${sheet.moveAllowance}</dd></div>
    </dl>
    <ul class="status-list">
      <li><span>Posture</span><strong>${escapeHtml(sheet.postureLabel)}</strong></li>
      <li><span>Stun</span><strong>${escapeHtml(sheet.stunLabel)}</strong></li>
      <li><span>Stumble</span><strong>${sheet.mustStumble ? 'Next phase' : 'None'}</strong></li>
      <li><span>Weapon</span><strong>${escapeHtml(sheet.weaponLabel)}</strong></li>
      <li><span>Net</span><strong>${escapeHtml(sheet.netLabel ?? 'No net')}</strong></li>
      <li><span>Net Free</span><strong>${sheet.netFree ?? 0}</strong></li>
      <li><span>Net Loss</span><strong>${sheet.netLoss ?? 0}</strong></li>
      <li><span>Shield</span><strong>${escapeHtml(sheet.shieldLabel)}</strong></li>
    </ul>
    <div class="log-sheet__wounds">
      ${renderBodySilhouette(sheet, selected ? focusedArea : null)}
      <table class="wound-table">
        <thead>
          <tr>
            <th>Area</th>
            <th>Armor</th>
            <th>Wounds</th>
          </tr>
        </thead>
        <tbody>
          ${sheet.areas.map((area) => `
            <tr class="wound-row${selected && Number(focusedArea) === area.id ? ' is-focused' : ''}"
                data-action="focus-area"
                data-area="${area.id}"
                data-index="${sheet.index}">
              <td>${area.id} ${escapeHtml(area.name)}</td>
              <td>
                <strong>${escapeHtml(area.armor.code)}</strong>
                <small>${escapeHtml(area.armor.rating)}</small>
              </td>
              <td>
                <span>${area.wounds} / ${sheet.woundCapacity}</span>
                <div class="wound-pips">${woundPips(area.wounds, sheet.woundCapacity)}</div>
                ${display8Strip(area, sheet.woundCapacity)}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <section class="plot-block">
      <h3>Attack &amp; Defense</h3>
      <div class="alloc-row"><span>Attack</span>${[1, 2, 3, 4, 5].map((n) => `<i>${sheet.attackAlloc?.[n] ?? n}</i>`).join('')}</div>
      <div class="alloc-row"><span>Defense</span>${[1, 2, 3, 4, 5].map((n) => `<i>${sheet.defenseAlloc?.[n] ?? n}</i>`).join('')}</div>
    </section>
    <section class="plot-block">
      <h3>Turn Plot</h3>
      <div class="plot-row">${(sheet.turnPlot ?? [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({phase: n, notation: ''}))).map((entry) => {
        const plain = entry.hidden ? 'Hidden' : (entry.notation ? formatOrderPlain(entry.notation) : String(entry.phase));
        return `
        <i class="${entry.current ? 'is-current' : ''}${entry.hidden ? ' is-hidden' : ''}" title="Phase ${entry.phase}: ${escapeHtml(plain)}">${escapeHtml(plain)}</i>
      `;
      }).join('')}</div>
    </section>
  </article>
`;

export const renderLogSheets = (root, state, selectedIndex, focusedArea = null, {pinSelected = false, scrollSelected = false} = {}) => {
  const sheets = logSheetsForDisplay(matchLogSheets(state), selectedIndex, {pinSelected});
  const tabs = sheets.length > 2
    ? `<div class="log-sheet-tabs" data-testid="log-sheet-tabs">${sheets.map((sheet) => `
        <button type="button" class="log-sheet-tab${sheet.index === selectedIndex ? ' is-selected' : ''}" data-action="select-gladiator" data-index="${sheet.index}">
          <span class="color-badge" style="background:${sheet.color}"></span>
          ${escapeHtml(sheet.name)}${sheet.teamLabel ? ` · ${escapeHtml(sheet.teamLabel)}` : ''}
        </button>
      `).join('')}</div>`
    : '';
  root.dataset.count = String(sheets.length);
  root.innerHTML = `${tabs}${sheets.map((sheet) => logSheetCard(sheet, sheet.index === selectedIndex, focusedArea)).join('')}`;
  if (scrollSelected) {
    root.querySelector('.log-sheet.is-active')?.scrollIntoView({block: 'nearest'});
  }
};
