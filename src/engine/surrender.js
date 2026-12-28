import {resumeExistingCombat} from './combat.js';
import {evaluateMatchEnd, finishMatch} from './damage.js';
import {cubeDistance} from './hex.js';
import {assertMomentOfTruthResolved, beginMomentOfTruth, isAdvancedGame} from './missus.js';
import {resumeNetEscapeAfterMissus} from './net.js';
import {isSecretPlayMode, reconcilePlottingAfterFighterRemoved} from './plotting.js';
import {livingEnemiesOf, livingFighters} from './teams.js';
import {holdsWeapon} from './possessions.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

export const voluntarySurrender = (state, gladiatorId) => {
  const next = clone(state);
  if (next.status === 'ended') {
    throw new Error('The match is already over.');
  }
  assertMomentOfTruthResolved(next);
  const gladiator = next.gladiators.find((entry) => entry.id === gladiatorId);
  if (!gladiator || gladiator.alive === false || gladiator.leftArena) {
    throw new Error('Only a living gladiator may surrender.');
  }
  const enemies = livingEnemiesOf(next, gladiator.id)
    .slice()
    .sort((left, right) => {
      const leftDistance = gladiator.position && left.position
        ? cubeDistance(gladiator.position, left.position)
        : 99;
      const rightDistance = gladiator.position && right.position
        ? cubeDistance(gladiator.position, right.position)
        : 99;
      return leftDistance - rightDistance;
    });
  const armed = enemies.find((entry) => holdsWeapon(entry)) ?? enemies[0] ?? null;
  next.log = [
    ...(next.log ?? []),
    {
      type: 'voluntarySurrender',
      loserId: gladiator.id,
      winnerId: armed?.id ?? null,
      rule: '15.6 voluntary',
    },
  ];

  if (isAdvancedGame(next) && armed) {
    gladiator.posture = 'prone';
    beginMomentOfTruth(next, {
      loserId: gladiator.id,
      winnerId: armed.id,
      rule: '19 / voluntary',
      reason: 'voluntary',
      resume: !next.plotting?.revealed
        ? 'plotting'
        : (next.phaseStep === 'netEscape' || next.netEscape)
          ? 'netEscape'
          : ((next.phaseStep === 'combat' || next.combat) ? 'combat' : 'movement'),
    });
    return next;
  }

  gladiator.alive = false;
  gladiator.conscious = false;
  const remaining = livingFighters(next);
  if (remaining.length <= 1) {
    finishMatch(next, remaining[0]?.id ?? null);
  } else {
    evaluateMatchEnd(next);
  }
  if (next.status !== 'ended' && next.phaseStep === 'combat' && next.combat) {
    return resumeExistingCombat(next).state;
  }
  if (next.status !== 'ended' && (next.phaseStep === 'netEscape' || next.netEscape)) {
    return resumeNetEscapeAfterMissus(next);
  }
  if (next.status !== 'ended' && isSecretPlayMode(next) && !next.plotting?.revealed) {
    return reconcilePlottingAfterFighterRemoved(next);
  }
  return next;
};
