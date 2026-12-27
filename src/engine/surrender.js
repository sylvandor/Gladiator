import {finishMatch} from './damage.js';

const clone = (state) => JSON.parse(JSON.stringify(state));

export const voluntarySurrender = (state, gladiatorId) => {
  const next = clone(state);
  if (next.status === 'ended') {
    throw new Error('The match is already over.');
  }
  const gladiator = next.gladiators.find((entry) => entry.id === gladiatorId);
  if (!gladiator || gladiator.alive === false) {
    throw new Error('Only a living gladiator may surrender.');
  }
  const remaining = next.gladiators.filter((entry) => entry.id !== gladiator.id && entry.alive !== false);
  const winner = remaining.length === 1 ? remaining[0] : null;
  next.log = [
    ...(next.log ?? []),
    {
      type: 'voluntarySurrender',
      loserId: gladiator.id,
      winnerId: winner?.id ?? null,
      rule: 'voluntary surrender',
    },
  ];
  finishMatch(next, winner?.id ?? null);
  return next;
};
