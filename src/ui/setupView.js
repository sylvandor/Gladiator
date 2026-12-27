import {canStartMatch} from '../engine/index.js';
import {AI_STYLE_OPTIONS, CLASS_OPTIONS, PLAYER_COUNT_OPTIONS, setupPreviewModel, startMatchHint} from './format.js';
import {renderJoinCodeForm} from './onlineView.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const areaCells = (areas) =>
  areas.map((area) => `
    <div class="armor-cell">
      <span class="armor-cell__id">${area.id}</span>
      <span class="armor-cell__name">${escapeHtml(area.name)}</span>
      <strong>${escapeHtml(area.armor.code)}</strong>
      <small>${escapeHtml(area.armor.rating)}</small>
    </div>
  `).join('');

const shieldControls = (preview, index) => {
  if (preview.type === 'retiarius') {
    return `
      <fieldset class="shield-fieldset">
        <legend>Shield (3.13 / 17.1)</legend>
        <p class="shield-note is-ok">Retiarius starts with no shield. Medium armor table. Move 5.</p>
      </fieldset>
    `;
  }
  const assigned = preview.assignedShield;
  const selected = preview.shieldSize;
  const mismatch = selected && assigned && selected !== assigned;

  return `
    <fieldset class="shield-fieldset">
      <legend>Shield (3.13)</legend>
      <div class="shield-toggle" role="group" aria-label="Shield size">
        <button type="button" class="shield-btn${selected === 'small' ? ' is-selected' : ''}" data-action="shield" data-index="${index}" data-size="small">Small (S)</button>
        <button type="button" class="shield-btn${selected === 'large' ? ' is-selected' : ''}" data-action="shield" data-index="${index}" data-size="large">Large (L)</button>
      </div>
      <p class="shield-note ${preview.shieldVerified ? 'is-ok' : 'is-warn'}">
        ${preview.armorRoll == null
          ? 'Roll armor to assign the shield.'
          : preview.shieldVerified
            ? `Verified: armor table assigns a ${assigned} shield.`
            : mismatch
              ? `Selected ${selected}, but the armor table assigns ${assigned}.`
              : `Check ${assigned === 'large' ? 'L' : 'S'} as determined by the armor table.`}
      </p>
      <div class="setup-actions">
        <button type="button" data-action="verify-shield" data-index="${index}">Verify Shield</button>
        <button type="button" data-action="table-shield" data-index="${index}">Use Table Shield</button>
      </div>
    </fieldset>
  `;
};

const gladiatorCard = (draft, index) => {
  const entry = draft.gladiators[index];
  const preview = setupPreviewModel(draft, index);
  const characteristics = preview.characteristics;

  return `
    <article class="setup-card" data-setup-card="${index}">
      <header class="setup-card__header">
        <span class="color-badge" style="background:${['#9b2c2c', '#1f4e79', '#1f7a4d', '#6b3fa0'][index]}"></span>
        <h2>Gladiator ${index + 1}${draft.combatMode === 'team' && draft.playerCount === 4 ? ` · Team ${index < 2 ? 'A' : 'B'}` : ''}</h2>
      </header>
      <label>
        Name
        <input type="text" maxlength="24" value="${escapeHtml(entry.name)}" data-action="name" data-index="${index}" />
      </label>
      <label>
        Class
        <select data-action="type" data-index="${index}">
          ${CLASS_OPTIONS.map((option) => `
            <option value="${option.value}" ${entry.type === option.value ? 'selected' : ''} ${option.value === 'retiarius' && !draft.advancedGame ? 'disabled' : ''}>
              ${option.label}
            </option>
          `).join('')}
        </select>
      </label>
      <fieldset class="controller-fieldset">
        <legend>Controller</legend>
        <div class="count-toggle" role="group" aria-label="Gladiator ${index + 1} controller">
          <button type="button" class="count-btn${entry.controller !== 'ai' ? ' is-selected' : ''}" data-action="controller" data-index="${index}" data-controller="human">Human</button>
          <button type="button" class="count-btn${entry.controller === 'ai' ? ' is-selected' : ''}" data-action="controller" data-index="${index}" data-controller="ai">AI</button>
        </div>
        <label>
          AI style
          <select data-action="ai-style" data-index="${index}" ${entry.controller === 'ai' ? '' : 'disabled'}>
            ${AI_STYLE_OPTIONS.map((option) => `
              <option value="${option.value}" ${entry.aiStyle === option.value ? 'selected' : ''}>${option.label}</option>
            `).join('')}
          </select>
        </label>
      </fieldset>
      <div class="setup-actions">
        <button type="button" data-action="roll-all" data-index="${index}">Roll Random</button>
        <button type="button" data-action="reroll-armor" data-index="${index}">Re-roll Armor</button>
        <button type="button" data-action="reroll-traits" data-index="${index}">Re-roll Characteristics</button>
      </div>
      <p class="roll-line">${escapeHtml(preview.rollsLine)}</p>
      <div class="armor-grid">${areaCells(preview.areas)}</div>
      ${shieldControls(preview, index)}
      <dl class="stat-grid">
        <div><dt>TR</dt><dd>${characteristics ? characteristics.tr : '—'}</dd></div>
        <div><dt>ST</dt><dd>${characteristics ? characteristics.st : '—'}</dd></div>
        <div><dt>AG</dt><dd>${characteristics ? characteristics.ag : '—'}</dd></div>
        <div><dt>CON</dt><dd>${characteristics ? characteristics.con : '—'}</dd></div>
        <div><dt>W</dt><dd>${characteristics ? characteristics.w : '—'}</dd></div>
        <div><dt>CF</dt><dd>${preview.cf ?? '—'}</dd></div>
        <div><dt>NF</dt><dd>${preview.nf ?? '—'}</dd></div>
        <div><dt>Move</dt><dd>${preview.moveAllowance}</dd></div>
      </dl>
    </article>
  `;
};

export const renderSetupView = (root, draft) => {
  root.innerHTML = `
    <section class="setup-screen" aria-labelledby="setup-title">
      <div class="setup-hero">
        <p class="eyebrow">1981 Avalon Hill · ${draft.advancedGame ? 'Advanced Game' : 'Basic Game'}</p>
        <h1 id="setup-title">Match Setup</h1>
        <p>Choose 2–4 gladiators, roll armor and characteristics from the canonical tables, then enter the arena. Advanced Game adds the Retiarius, Moment of Truth, and 3–4 player or 2v2 team combat.</p>
      </div>
      <div class="setup-toolbar">
        <fieldset>
          <legend>Campaign Game</legend>
          <div class="count-toggle" role="group" aria-label="Campaign Game">
            <button type="button" class="count-btn" data-action="start-campaign-experience" data-testid="setup-campaign-experience">Experience Campaign</button>
            <button type="button" class="count-btn" data-action="start-campaign-owning" data-testid="setup-campaign-owning">Owning Gladiators</button>
          </div>
        </fieldset>
        <fieldset>
          <legend>Match mode</legend>
          <div class="count-toggle" role="group" aria-label="Match mode">
            <button type="button" class="count-btn${(draft.playMode ?? 'hotseat') === 'hotseat' ? ' is-selected' : ''}" data-action="play-mode" data-mode="hotseat" data-testid="setup-hotseat">Hotseat (Pass Device)</button>
            <button type="button" class="count-btn${draft.playMode === 'solo' ? ' is-selected' : ''}" data-action="play-mode" data-mode="solo" data-testid="setup-solo">Solo vs. AI</button>
            <button type="button" class="count-btn${draft.playMode === 'online' ? ' is-selected' : ''}" data-action="play-mode" data-mode="online" data-testid="setup-online">Online (Invite a Friend)</button>
          </div>
        </fieldset>
        <fieldset>
          <legend>Game</legend>
          <div class="count-toggle" role="group" aria-label="Game rules">
            <button type="button" class="count-btn${!draft.advancedGame ? ' is-selected' : ''}" data-action="game-rules" data-advanced="false" data-testid="setup-basic">Basic Game</button>
            <button type="button" class="count-btn${draft.advancedGame ? ' is-selected' : ''}" data-action="game-rules" data-advanced="true" data-testid="setup-advanced">Advanced · Retiarius</button>
          </div>
        </fieldset>
        <fieldset>
          <legend>Player count</legend>
          <div class="count-toggle">
            ${PLAYER_COUNT_OPTIONS.map((option) => `
              <button type="button" class="count-btn${draft.playerCount === option.value ? ' is-selected' : ''}" data-action="player-count" data-count="${option.value}">
                ${option.label}
              </button>
            `).join('')}
          </div>
        </fieldset>
        <fieldset>
          <legend>Combat</legend>
          <div class="count-toggle" role="group" aria-label="Combat mode">
            <button type="button" class="count-btn${(draft.combatMode ?? 'ffa') !== 'team' ? ' is-selected' : ''}" data-action="combat-mode" data-mode="ffa" data-testid="setup-ffa">Free-for-All</button>
            <button type="button" class="count-btn${draft.combatMode === 'team' ? ' is-selected' : ''}" data-action="combat-mode" data-mode="team" data-testid="setup-team" ${draft.playerCount === 4 ? '' : 'disabled'}>2v2 Team</button>
          </div>
        </fieldset>
        ${renderJoinCodeForm()}
        <details class="seed-panel">
          <summary>Deterministic seed</summary>
          <label>
            Seed
            <input type="number" inputmode="numeric" value="${draft.seed}" data-action="seed" />
          </label>
          <button type="button" data-action="apply-seed">Apply seed &amp; re-roll</button>
        </details>
      </div>
      <div class="setup-grid">
        ${draft.gladiators.map((_, index) => gladiatorCard(draft, index)).join('')}
      </div>
      <footer class="setup-footer">
        <p>${escapeHtml(startMatchHint(draft))}</p>
        <button type="button" class="primary-btn" data-action="start-match" ${canStartMatch(draft) && !(draft.playMode === 'solo' && !draft.gladiators.some((entry) => entry.controller === 'ai')) ? '' : 'disabled'}>
          ${draft.playMode === 'online' ? 'Create Invite Room' : 'Start Match'}
        </button>
      </footer>
    </section>
  `;
};
