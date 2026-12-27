import {
  availableCombatFactors,
  canAttackTarget,
  opponentOf,
  remainingTurnPlotAllowance,
} from '../engine/index.js';
import {combatActor} from './combatView.js';
import {currentPlotter, isSecretPlay} from './plotView.js';
import {lastAiSummary} from '../engine/index.js';
import {escapeHtml} from './format.js';

const nameOf = (gladiator) => gladiator?.name ?? 'Gladiator';

export const guidedStepModel = (state, view = 'match', campaign = null) => {
  if (view === 'campaign') {
    if (!campaign) {
      return {
        step: 'Campaign Setup',
        prompt: 'Choose Experience or Owning Gladiators, then tap Start Campaign.',
        primary: '[data-testid="campaign-start"]',
      };
    }
    if (campaign.status === 'ended') {
      return {
        step: 'Campaign Over',
        prompt: `${campaign.victory?.winnerName ?? 'A lanista'} wins the campaign.`,
        primary: '[data-action="leave-campaign"]',
      };
    }
    if (campaign.phase === 'pairing') {
      return {
        step: 'Pairing',
        prompt: 'Roll three dice for each owner to see whose gladiators fight.',
        primary: '[data-testid="campaign-roll-pairing"]',
      };
    }
    if (campaign.phase === 'select') {
      return {
        step: 'Select Fighters',
        prompt: 'The highest roller chooses a gladiator and armament first.',
        primary: '[data-campaign="select-fighter"]',
      };
    }
    if (campaign.phase === 'betting') {
      const placed = campaign.bets?.mandatory?.length ?? 0;
      return placed >= 2
        ? {
          step: 'Enter the Arena',
          prompt: 'Wagers are posted. Enter the arena with the paired gladiators.',
          primary: '[data-testid="campaign-launch-match"]',
        }
        : {
          step: 'Betting',
          prompt: 'Place the mandatory wagers, then enter the arena.',
          primary: '[data-campaign="mandatory-bet"]',
        };
    }
    if (campaign.phase === 'auction') {
      return {
        step: 'Auction',
        prompt: 'Bid on the replacement gladiators offered by the school.',
        primary: '[data-testid="campaign-resolve-auction"]',
      };
    }
    return {
      step: 'Campaign',
      prompt: 'Spend experience on surviving gladiators, then enter the arena.',
      primary: '[data-testid="campaign-launch-match"]',
    };
  }
  if (view === 'lobby') {
    return {
      step: 'Online Lobby',
      prompt: 'Copy the invite link and send it to your friend. The match starts when they join on their own device.',
      primary: '[data-testid="copy-invite"]',
    };
  }
  if (view === 'setup' || state.status === 'empty' || !state.gladiators?.length) {
    const start = typeof document !== 'undefined'
      ? document.querySelector('[data-action="start-match"]')
      : null;
    const ready = Boolean(start && !start.disabled);
    return {
      step: 'Setup',
      prompt: ready
        ? 'Shields are verified. Tap Start Match to enter the arena.'
        : 'Choose Hotseat, Solo vs. AI, or Online, roll armor and traits, verify each shield, then start.',
      primary: '[data-action="start-match"]',
    };
  }
  if (state.phaseStep === 'missus' && state.missus) {
    const loser = state.gladiators.find((gladiator) => gladiator.id === state.missus.loserId);
    if (state.missus.stage === 'choice') {
      return {
        step: 'Moment of Truth',
        prompt: `${loser?.name ?? 'The downed gladiator'} is helpless. Another enemy remains, so the victor may dispatch or allow a Missus appeal (19.24).`,
        primary: '#missus-appeal',
      };
    }
    return {
      step: 'Moment of Truth',
      prompt: state.missus.spared
        ? `${loser?.name ?? 'The downed gladiator'} received Missus and may leave the arena alive (19.23).`
        : `${loser?.name ?? 'The downed gladiator'} received Pollice Verso and is dispatched (19.22).`,
      primary: '#missus-continue',
    };
  }

  if (state.status === 'ended') {
    const winner = state.victory?.winnerName ?? 'No winner';
    return {
      step: 'Match Over',
      prompt: state.campaignMatch
        ? (state.victory?.draw
          ? 'No living gladiator remains. Return to the campaign to apply experience, healing, and payouts.'
          : `${winner} wins. Return to the campaign to apply experience, healing, and payouts.`)
        : (state.victory?.draw
          ? 'No living gladiator remains. Tap Play Again to start a new match.'
          : `${winner} wins. Tap Play Again to start a new match.`),
      primary: '[data-action="play-again"]',
    };
  }

  const hotseat = isSecretPlay(state);
  const online = state.playMode === 'online';
  const plotHandoff = hotseat && !online && state.plotting?.stage === 'handoff';
  const combatHandoff = hotseat && !online && (
    state.plotting?.stage === 'combatHandoff' || state.combat?.stage === 'handoff'
  );
  const netEscapeHandoff = hotseat && !online && (
    state.plotting?.stage === 'netEscapeHandoff' || Boolean(state.netEscape?.handoff)
  );
  if (plotHandoff || combatHandoff || netEscapeHandoff) {
    const gladiator = currentPlotter(state);
    const replot = Boolean(state.plotting?.replot);
    return {
      step: replot ? 'Prone Rewrite' : 'Pass Device',
      prompt: replot
        ? `Pass the device to ${nameOf(gladiator)}, then tap Ready to rewrite Phase ${state.phase} as kneel or roll.`
        : `Pass the device to ${nameOf(gladiator)}, then tap Ready.`,
      primary: netEscapeHandoff
        ? '#net-escape-handoff-ready'
        : combatHandoff ? '#combat-handoff-ready' : '#handoff-ready',
    };
  }

  if (hotseat && state.plotting?.stage === 'plotting') {
    const gladiator = currentPlotter(state);
    if (online && gladiator && state.plotting?.locked?.[gladiator.id]) {
      return {
        step: `Plot Turn ${state.turn}`,
        prompt: 'Waiting for Opponent to lock their move…',
        primary: null,
      };
    }
    if (state.plotting?.replot) {
      return {
        step: `Rewrite Phase ${state.phase}`,
        prompt: `${nameOf(gladiator)} fell prone and survived. Rewrite Phase ${state.phase} as kneel or roll with a direction, then tap Lock in kneel or roll.`,
        primary: '#lock-plot',
      };
    }
    const allowance = remainingTurnPlotAllowance(state, gladiator.id);
    return {
      step: `Plot Turn ${state.turn}`,
      prompt: online
        ? `Your turn — plot Turn ${state.turn}. Pick up to ${allowance.allowance} actions across Phases 1–8, then tap Lock In Plot.`
        : `${nameOf(gladiator)}: pick up to ${allowance.allowance} actions across Phases 1–8 (one extra 16.4 phase is allowed), then tap Lock In Plot.`,
      primary: '#lock-plot',
    };
  }

  if (state.phaseStep === 'netEscape' && state.netEscape) {
    if (state.netEscape.stage === 'drag') {
      return {
        step: 'Drag Prone',
        prompt: 'The escape failed. The Retiarius may spend remaining CFs to drag the ensnared gladiator prone (17.352), then lock.',
        primary: '#net-escape-lock',
      };
    }
    return {
      step: 'Escape the Net',
      prompt: 'Allocate Net Free CFs and lock. 3 dice − NF ≤ 6 escapes; any result above 0 is Net Loss this phase (17.351).',
      primary: '#net-escape-lock',
    };
  }

  if (state.phaseStep === 'combat' && state.combat) {
    if (state.combat.stage === 'resolved') {
      return {
        step: `Resolve Phase ${state.phase}/8`,
        prompt: 'Combat is resolved. You may still throw a held weapon or shield, abandon a held net for two-handed trident use next combat (18.7), then tap Continue to next phase.',
        primary: '#combat-continue',
      };
    }
    if (state.combat.revealed) {
      return {
        step: `Resolve Phase ${state.phase}/8`,
        prompt: 'Allocations are revealed. You may throw a held weapon or shield, then tap Resolve attacks to run the Attack Sequence Chart.',
        primary: '#combat-resolve',
      };
    }
    const actor = combatActor(state);
    if (online && actor && state.combat.locked?.[actor.id]) {
      return {
        step: 'Combat Allocation',
        prompt: 'Waiting for Opponent to lock their combat factors…',
        primary: null,
      };
    }
    const pool = actor ? availableCombatFactors(state, actor.id) : {available: 0, positional: 0, zeroCfAttackOnly: false};
    const opponent = actor ? opponentOf(state, actor.id) : null;
    const canAttack = actor ? canAttackTarget(actor, opponent) : false;
    const bonus = pool.zeroCfAttackOnly && pool.positional > 0 ? ` Your +${pool.positional} positional bonus must go to Attack.` : '';
    const unarmed = actor && (!actor.weapon?.held || actor.weapon?.dropped)
      ? ' You have no weapon, so you cannot attack (12.2).'
      : '';
    return {
      step: 'Combat Allocation',
      prompt: canAttack
        ? `${nameOf(actor)}: Engaged! Split your ${pool.available} CFs between Attack target(s) and Defense.${bonus}${pool.zeroCfAttackOnly ? ' Positional CFs at 0 CF are attack-only.' : ''}`
        : `${nameOf(actor)}: allocate CFs to Defense this phase.${unarmed}${actor?.ensnared ? ' Ensnared: you cannot attack (17.35).' : ''}${actor?.weapon?.kind === 'trident' && actor?.net?.held ? ' Holding the net halves trident attack CFs; defense is not halved (18.3 / errata).' : ''}`,
      primary: '#combat-lock',
    };
  }

  if (hotseat && state.plotting?.stage === 'resolution') {
    const summary = lastAiSummary(state);
    const aiNote = summary.plotted
      ? ` ${state.gladiators.find((gladiator) => gladiator.id === summary.plotted.gladiatorId)?.name ?? 'AI'} plotted as ${summary.plotted.style} AI.`
      : '';
    return {
      step: `Resolve Phase ${state.phase}/8`,
      prompt: `Orders are locked.${aiNote} Tap Resolve Next Phase to run movement, recovery, kicks, and combat for phase ${state.phase}.`,
      primary: '#resolve-phase',
    };
  }

  return {
    step: `Phase ${state.phase}/8`,
    prompt: 'Sandbox: choose a gladiator, plot this phase, then tap Advance Phase. Use Recover for a nearby item and Kick when a dropped item is in the hex.',
    primary: '#advance-phase',
  };
};

export const renderGuidedStepBanner = (root, state, view = 'match', campaign = null) => {
  if (!root) {
    return;
  }
  const model = guidedStepModel(state, view, campaign);
  root.hidden = false;
  root.innerHTML = `
    <section class="guided-step" data-testid="guided-step" aria-live="polite">
      <span class="guided-step__pill" data-testid="guided-step-pill">${escapeHtml(model.step)}</span>
      <p class="guided-step__prompt" data-testid="guided-step-prompt">${escapeHtml(model.prompt)}</p>
    </section>
  `;
  document.querySelectorAll('.is-guided').forEach((node) => node.classList.remove('is-guided'));
  const primary = model.primary ? document.querySelector(model.primary) : null;
  if (primary) {
    primary.classList.add('is-guided');
  }
};
