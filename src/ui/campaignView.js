import {
  campaignPurchaseCatalog,
  eligibleGladiatorsFor,
  isEligibleGladiator,
  minimumBetForOdds,
} from '../engine/index.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const PURCHASE_LABELS = {
  training: 'Training',
  agility: 'Agility',
  strength: 'Strength',
  constitution: 'Constitution',
  woundFactors: 'Wound factors',
};

const money = (amount) => Number(amount ?? 0).toLocaleString('en-US');
const victoryLabel = (count) => `${count} ${count === 1 ? 'victory' : 'victories'}`;
const ownerName = (campaign, ownerId) =>
  campaign.players.find((player) => player.id === ownerId)?.name ?? ownerId;

const AREA_NAMES = {1: 'Head', 2: 'Chest', 3: 'Groin', 4: 'Arms', 5: 'Legs'};

const statsLine = (gladiator) => {
  const c = gladiator.characteristics ?? {};
  return `TR ${c.tr} · ST ${c.st} · AG ${c.ag} · CON ${c.con} · W ${c.w} · CF ${gladiator.cf} · NF ${gladiator.nf}`;
};

const woundLine = (gladiator) => {
  const wounds = gladiator.lastMatchWounds ?? {};
  const parts = [1, 2, 3, 4, 5]
    .filter((area) => (wounds[area] ?? 0) > 0)
    .map((area) => `${AREA_NAMES[area]} ${wounds[area]}`);
  return parts.length ? parts.join(', ') : 'none';
};

const statusLabel = (gladiator) => {
  if (gladiator.freed) {
    return 'Freed champion';
  }
  if (gladiator.dead || gladiator.alive === false) {
    return gladiator.mortal ? 'Died of mortal wounds' : 'Dead';
  }
  if (gladiator.pendingHealing) {
    return 'Needs healing';
  }
  return 'Eligible';
};

const gladiatorCard = (gladiator, extras = '') => `
  <article class="campaign-glad${isEligibleGladiator(gladiator) ? '' : ' is-inactive'}">
    <header>
      <strong>${escapeHtml(gladiator.name)}</strong>
      <span>${escapeHtml(gladiator.type)} · ${escapeHtml(statusLabel(gladiator))}</span>
    </header>
    <p>${escapeHtml(statsLine(gladiator))}</p>
    <p>EP ${gladiator.experience ?? 0} · Victories ${gladiator.victories ?? 0} · Last wounds: ${escapeHtml(woundLine(gladiator))}</p>
    ${extras}
  </article>
`;

const purchaseButtons = (gladiator) => {
  if (!isEligibleGladiator(gladiator)) {
    return '';
  }
  return `
    <div class="campaign-actions">
      ${campaignPurchaseCatalog().map((item) => `
        <button type="button" data-campaign="spend" data-gladiator="${gladiator.id}" data-purchase="${item.key}" ${gladiator.experience >= item.cost ? '' : 'disabled'}>
          +1 ${PURCHASE_LABELS[item.key] ?? item.key} (${item.cost} EP)
        </button>
      `).join('')}
    </div>
  `;
};

const experienceLog = (campaign) => {
  const awards = campaign.lastExperience ?? [];
  if (!awards.length) {
    return '';
  }
  return `
    <section class="campaign-panel">
      <h2>Last match experience</h2>
      <ul>
        ${awards.map((award) => {
          const glad = campaign.gladiators.find((entry) => entry.id === award.gladiatorId);
          const bonuses = (award.bonuses ?? []).map((bonus) => `${bonus.label} +${bonus.points}`).join(', ');
          return `<li>${escapeHtml(glad?.name ?? award.gladiatorId)}: ${award.survived ? `${award.total} EP (base ${award.base}${bonuses ? `; ${bonuses}` : ''})` : 'did not survive — no EP'}</li>`;
        }).join('')}
      </ul>
    </section>
  `;
};

const healingLog = (campaign) => {
  if (!campaign.lastHealing?.results?.length) {
    return '';
  }
  const glad = campaign.gladiators.find((entry) => entry.id === campaign.lastHealing.gladiatorId);
  return `
    <section class="campaign-panel">
      <h2>Healing · ${escapeHtml(glad?.name ?? '')}</h2>
      <ul>
        ${campaign.lastHealing.results.map((entry) => `
          <li>${AREA_NAMES[entry.area]}: 2d6 ${entry.dice.join('+')} − ${entry.woundsHealed} = ${entry.result}${entry.failed ? ` · failed by ${entry.amountFailed} (${entry.rating})` : ' · healed cleanly'}</li>
        `).join('')}
      </ul>
    </section>
  `;
};

const pairingPanel = (campaign) => {
  if (campaign.mode !== 'owning') {
    return '';
  }
  if (campaign.phase === 'pairing') {
    return `
      <section class="campaign-panel">
        <h2>Arrange the next match (22.3)</h2>
        <p>Each owner rolls three dice. The two highest totals send a gladiator to the arena.</p>
        <button type="button" class="primary-btn" data-campaign="roll-pairing" data-testid="campaign-roll-pairing">Roll pairing dice</button>
      </section>
    `;
  }
  if (!campaign.selection) {
    return '';
  }
  const firstOwner = campaign.players.find((player) => player.id === campaign.selection.firstOwnerId);
  const secondOwner = campaign.players.find((player) => player.id === campaign.selection.secondOwnerId);
  const rolls = (campaign.pairing?.rolls ?? []).map((entry) => {
    const owner = campaign.players.find((player) => player.id === entry.playerId);
    return `<li>${escapeHtml(owner?.name ?? entry.playerId)}: ${entry.dice.join('+')} = ${entry.total}</li>`;
  }).join('');

  const pickButtons = (ownerId, selectedId) => eligibleGladiatorsFor(campaign, ownerId).map((gladiator) => `
    <button type="button" class="count-btn${selectedId === gladiator.id ? ' is-selected' : ''}" data-campaign="select-fighter" data-owner="${ownerId}" data-gladiator="${gladiator.id}">
      ${escapeHtml(gladiator.name)}
    </button>
  `).join('');

  if (campaign.phase !== 'select') {
    const firstGlad = campaign.gladiators.find((entry) => entry.id === campaign.selection.firstGladiatorId);
    const secondGlad = campaign.gladiators.find((entry) => entry.id === campaign.selection.secondGladiatorId);
    return `
      <section class="campaign-panel">
        <h2>This pairing</h2>
        <p>${escapeHtml(firstOwner?.name)}: ${escapeHtml(firstGlad?.name ?? '—')} · ${escapeHtml(campaign.selection.firstArmament ?? '—')}</p>
        <p>${escapeHtml(secondOwner?.name)}: ${escapeHtml(secondGlad?.name ?? '—')} · ${escapeHtml(campaign.selection.secondArmament ?? '—')}</p>
      </section>
    `;
  }

  return `
    <section class="campaign-panel">
      <h2>Pairing</h2>
      <ul>${rolls}</ul>
      <p>${escapeHtml(firstOwner?.name)} chooses first and picks armament. ${escapeHtml(secondOwner?.name)} takes the refused armament or the short sword. Two Retiarii never meet.</p>
      <h3>${escapeHtml(firstOwner?.name)}</h3>
      <div class="campaign-actions">${pickButtons(firstOwner.id, campaign.selection.firstGladiatorId)}</div>
      <div class="campaign-actions">
        <button type="button" class="count-btn${campaign.selection.firstArmament === 'sword' ? ' is-selected' : ''}" data-campaign="armament" data-owner="${firstOwner.id}" data-armament="sword" ${campaign.selection.firstGladiatorId ? '' : 'disabled'}>Sword</button>
        <button type="button" class="count-btn${campaign.selection.firstArmament === 'trident' ? ' is-selected' : ''}" data-campaign="armament" data-owner="${firstOwner.id}" data-armament="trident" ${campaign.selection.firstGladiatorId ? '' : 'disabled'}>Trident</button>
      </div>
      <h3>${escapeHtml(secondOwner?.name)}</h3>
      <div class="campaign-actions">${pickButtons(secondOwner.id, campaign.selection.secondGladiatorId)}</div>
      <div class="campaign-actions">
        <button type="button" class="count-btn${campaign.selection.secondArmament === 'sword' ? ' is-selected' : ''}" data-campaign="armament" data-owner="${secondOwner.id}" data-armament="sword" ${campaign.selection.firstArmament && campaign.selection.secondGladiatorId ? '' : 'disabled'}>Sword</button>
        <button type="button" class="count-btn${campaign.selection.secondArmament === 'trident' ? ' is-selected' : ''}" data-campaign="armament" data-owner="${secondOwner.id}" data-armament="trident" ${campaign.selection.firstArmament === 'sword' && campaign.selection.secondGladiatorId ? '' : 'disabled'}>Trident</button>
      </div>
    </section>
  `;
};

const bettingPanel = (campaign) => {
  if (campaign.mode !== 'owning' || campaign.phase !== 'betting' || !campaign.selection) {
    return '';
  }
  const owners = [campaign.selection.firstOwnerId, campaign.selection.secondOwnerId]
    .map((id) => campaign.players.find((player) => player.id === id));
  const odds = campaign.bets?.odds ?? 1;
  return `
    <section class="campaign-panel">
      <h2>Betting (22.5)</h2>
      <p>Minimum even wager is 100 sesterces. Better odds raise the opponent's forced bet: 2-1 → 200, 3-1 → 400, 4-1 → 800, 5-1 → 1,600.</p>
      ${owners.map((owner) => `
      <div class="campaign-actions">
        <span>${escapeHtml(owner.name)} offers odds</span>
        ${[1, 2, 3, 4, 5].map((value) => `
          <button type="button" class="count-btn${odds === value && campaign.bets?.oddsOfferedBy === owner.id ? ' is-selected' : ''}" data-campaign="odds" data-owner="${owner.id}" data-odds="${value}">${value}-1 · min ${money(minimumBetForOdds(value))}</button>
        `).join('')}
      </div>
      `).join('')}
      ${owners.map((owner) => {
        const placed = (campaign.bets?.mandatory ?? []).find((bet) => bet.ownerId === owner.id);
        return `
        <div class="campaign-actions">
          <button type="button" class="primary-btn${placed ? ' is-selected' : ''}" data-campaign="mandatory-bet" data-owner="${owner.id}">
            ${placed ? `${escapeHtml(owner.name)} staked ${money(placed.amount)}` : `${escapeHtml(owner.name)} bets the mandatory stake`}
          </button>
        </div>
      `;
      }).join('')}
      <p>Placed: ${(campaign.bets?.mandatory ?? []).map((bet) => `${escapeHtml(ownerName(campaign, bet.ownerId))} ${money(bet.amount)}`).join(' · ') || 'none yet'}</p>
      ${campaign.bets?.oddsOfferedBy ? `<p>${escapeHtml(ownerName(campaign, campaign.bets.oddsOfferedBy))} offers ${campaign.bets.odds}-1 and stakes 100. The opponent must stake at least ${money(minimumBetForOdds(campaign.bets.odds))}.</p>` : ''}
      <details>
        <summary>Side bet</summary>
        <label>Backer
          <select data-side="backer">${campaign.players.filter((player) => !player.eliminated).map((player) => `<option value="${player.id}">${escapeHtml(player.name)}</option>`).join('')}</select>
        </label>
        <label>Layer
          <select data-side="layer">${campaign.players.filter((player) => !player.eliminated).map((player) => `<option value="${player.id}">${escapeHtml(player.name)}</option>`).join('')}</select>
        </label>
        <label>On gladiator
          <select data-side="gladiator">
            ${[campaign.selection.firstGladiatorId, campaign.selection.secondGladiatorId].map((id) => {
              const glad = campaign.gladiators.find((entry) => entry.id === id);
              return `<option value="${id}">${escapeHtml(glad?.name ?? id)}</option>`;
            }).join('')}
          </select>
        </label>
        <label>Amount <input type="number" min="1" value="50" data-side="amount" /></label>
        <label>Odds <input type="number" min="1" max="5" value="1" data-side="odds" /></label>
        <button type="button" data-campaign="side-bet">Place side bet</button>
      </details>
    </section>
  `;
};

const auctionPanel = (campaign) => {
  if (campaign.phase !== 'auction' || !campaign.auction?.open) {
    return '';
  }
  return `
    <section class="campaign-panel">
      <h2>Replacement auction (22.4)</h2>
      ${campaign.auction.lots.map((lot) => `
        <article class="campaign-glad">
          <header><strong>${escapeHtml(lot.gladiator.name)}</strong><span>${escapeHtml(lot.gladiator.type)}</span></header>
          <p>${escapeHtml(statsLine(lot.gladiator))}</p>
          ${campaign.players.filter((player) => !player.eliminated).map((player) => `
            <label>${escapeHtml(player.name)} bid
              <input class="campaign-bid" type="number" min="1" data-bid-owner="${player.id}" data-bid-lot="${lot.id}" value="${lot.bids[player.id] ?? ''}" />
            </label>
          `).join('')}
        </article>
      `).join('')}
      <button type="button" class="primary-btn" data-campaign="resolve-auction" data-testid="campaign-resolve-auction">Sell to the highest bidder</button>
    </section>
  `;
};

const launchPanel = (campaign) => {
  if (campaign.status === 'ended') {
    return `
      <section class="campaign-panel">
        <h2>Campaign over</h2>
        <p>${escapeHtml(campaign.victory?.winnerName ?? 'No winner')} wins (${escapeHtml(campaign.victory?.reason ?? '')}).</p>
      </section>
    `;
  }
  const canLaunch = campaign.mode === 'experience'
    ? campaign.phase === 'between'
    : campaign.phase === 'betting'
      && (campaign.bets?.mandatory ?? []).length >= 2;
  if (!canLaunch) {
    return '';
  }
  return `
    <section class="campaign-panel">
      <button type="button" class="primary-btn" data-campaign="launch-match" data-testid="campaign-launch-match">Enter the arena</button>
    </section>
  `;
};

export const campaignGuidedStep = (campaign) => {
  if (!campaign) {
    return {step: 'Campaign', prompt: 'Start an Experience or Owning Gladiators campaign.', primary: '[data-action="start-campaign-experience"]'};
  }
  if (campaign.status === 'ended') {
    return {step: 'Campaign Over', prompt: `${campaign.victory?.winnerName ?? 'A lanista'} wins the campaign.`, primary: '[data-action="leave-campaign"]'};
  }
  if (campaign.phase === 'pairing') {
    return {step: 'Pairing', prompt: 'Roll three dice for each owner to see whose gladiators fight.', primary: '[data-testid="campaign-roll-pairing"]'};
  }
  if (campaign.phase === 'select') {
    return {step: 'Select Fighters', prompt: 'The highest roller chooses a gladiator and armament first.', primary: '[data-campaign="select-fighter"]'};
  }
    if (campaign.phase === 'betting') {
      const placed = campaign.bets?.mandatory?.length ?? 0;
      return placed >= 2
        ? {step: 'Enter the Arena', prompt: 'Wagers are posted. Enter the arena with the paired gladiators.', primary: '[data-testid="campaign-launch-match"]'}
        : {step: 'Betting', prompt: 'Place the mandatory wagers, then enter the arena.', primary: '[data-campaign="mandatory-bet"]'};
    }
  if (campaign.phase === 'auction') {
    return {step: 'Auction', prompt: 'Bid on the replacement gladiators offered by the school.', primary: '[data-testid="campaign-resolve-auction"]'};
  }
  return {step: 'Campaign', prompt: 'Spend experience, review the stables, then enter the arena with the persistent gladiators.', primary: '[data-testid="campaign-launch-match"]'};
};

const campaignErrorBanner = (error) => (
  error
    ? `<p class="order-hint campaign-error" id="campaign-error" role="alert">${escapeHtml(error)}</p>`
    : ''
);

export const renderCampaignView = (root, campaign, setup = {}, error = '') => {
  if (!root) {
    return;
  }
  if (!campaign) {
    root.innerHTML = `
      <section class="setup-screen campaign-screen">
        <div class="setup-hero">
          <p class="eyebrow">1981 Avalon Hill · Campaign Game</p>
          <h1>Campaign Setup</h1>
          <p>Experience campaigns follow one persistent gladiator to ten victories. Owning campaigns run a stable, treasury, pairing, and betting.</p>
        </div>
        ${campaignErrorBanner(error)}
        <div class="setup-toolbar">
          <fieldset>
            <legend>Campaign</legend>
            <div class="count-toggle">
              <button type="button" class="count-btn${setup.mode !== 'owning' ? ' is-selected' : ''}" data-campaign="setup-mode" data-mode="experience">Experience (21)</button>
              <button type="button" class="count-btn${setup.mode === 'owning' ? ' is-selected' : ''}" data-campaign="setup-mode" data-mode="owning">Owning Gladiators (22)</button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Players</legend>
            <div class="count-toggle">
              ${[2, 3, 4].map((count) => `
                <button type="button" class="count-btn${(setup.playerCount ?? 2) === count ? ' is-selected' : ''}" data-campaign="setup-count" data-count="${count}" ${setup.mode !== 'owning' && count > 2 ? 'disabled' : ''}>${count}</button>
              `).join('')}
              <button type="button" class="count-btn${setup.playMode === 'solo' ? ' is-selected' : ''}" data-campaign="setup-solo">Solo vs Arena</button>
            </div>
          </fieldset>
          <label>Seed <input type="number" value="${setup.seed ?? 1981}" data-campaign-seed /></label>
          ${setup.mode === 'owning' ? `<label>Match limit <input type="number" min="1" value="${setup.matchLimit ?? 10}" data-campaign-limit /></label>` : ''}
        </div>
        <footer class="setup-footer">
          <button type="button" data-action="leave-campaign">Back to Match Setup</button>
          <button type="button" class="primary-btn" data-campaign="start" data-testid="campaign-start">Start Campaign</button>
        </footer>
      </section>
    `;
    return;
  }

  root.innerHTML = `
    <section class="setup-screen campaign-screen" data-testid="campaign-screen">
      <div class="setup-hero">
        <p class="eyebrow">1981 Campaign · ${campaign.mode === 'owning' ? 'Owning Gladiators' : 'Experience'}</p>
        <h1>${campaign.status === 'ended' ? 'Campaign Complete' : 'Ludus'}</h1>
        <p>Match ${campaign.matchCount}${campaign.matchLimit ? ` / ${campaign.matchLimit}` : ''} · ${escapeHtml(campaign.phase)}</p>
      </div>
      ${campaignErrorBanner(error)}
      <div class="campaign-owners">
        ${campaign.players.map((player) => `
          <article class="setup-card">
            <header class="setup-card__header">
              <h2>${escapeHtml(player.name)}${player.eliminated ? ' · eliminated' : ''}</h2>
            </header>
            <p>${campaign.mode === 'owning' ? `${money(player.sesterces)} sesterces` : victoryLabel(player.victories)}</p>
            <div class="campaign-stable">
              ${(() => {
                const roster = campaign.gladiators.filter((gladiator) => gladiator.ownerId === player.id);
                const living = roster.filter((gladiator) => isEligibleGladiator(gladiator));
                const fallen = roster.filter((gladiator) => !isEligibleGladiator(gladiator));
                const spend = campaign.phase === 'between' || campaign.phase === 'pairing' || campaign.status === 'ended';
                return `
                  ${living.map((gladiator) => gladiatorCard(gladiator, spend ? purchaseButtons(gladiator) : '')).join('')}
                  ${fallen.length ? `<details><summary>${fallen.length} fallen or freed</summary>${fallen.map((gladiator) => gladiatorCard(gladiator, '')).join('')}</details>` : ''}
                `;
              })()}
            </div>
          </article>
        `).join('')}
      </div>
      ${experienceLog(campaign)}
      ${healingLog(campaign)}
      ${pairingPanel(campaign)}
      ${bettingPanel(campaign)}
      ${auctionPanel(campaign)}
      ${launchPanel(campaign)}
      <footer class="setup-footer">
        <button type="button" data-action="leave-campaign">Leave Campaign</button>
      </footer>
    </section>
  `;
};
