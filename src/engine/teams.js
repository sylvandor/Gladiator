export const COMBAT_MODES = {
  FFA: 'ffa',
  TEAM: 'team',
};

export const TEAM_IDS = ['A', 'B'];

export const isTeamMatch = (state) =>
  state?.combatMode === COMBAT_MODES.TEAM && (state.gladiators?.length ?? 0) === 4;

export const isActiveFighter = (gladiator) =>
  Boolean(gladiator)
  && gladiator.alive !== false
  && !gladiator.leftArena;

export const sameTeam = (left, right) =>
  Boolean(left?.teamId && right?.teamId && left.teamId === right.teamId);

export const areEnemies = (state, left, right) => {
  if (!left || !right || left.id === right.id) {
    return false;
  }
  if (isTeamMatch(state) && sameTeam(left, right)) {
    return false;
  }
  return true;
};

export const defaultTeamId = (index, playerCount, combatMode) => {
  if (combatMode !== COMBAT_MODES.TEAM || playerCount !== 4) {
    return null;
  }
  return index < 2 ? 'A' : 'B';
};

export const livingFighters = (state) =>
  (state.gladiators ?? []).filter(isActiveFighter);

export const livingEnemiesOf = (state, gladiatorId) => {
  const self = (state.gladiators ?? []).find((gladiator) => gladiator.id === gladiatorId);
  return livingFighters(state).filter((gladiator) => areEnemies(state, self, gladiator));
};

export const remainingSides = (state) => {
  const active = livingFighters(state);
  if (isTeamMatch(state)) {
    return [...new Set(active.map((gladiator) => gladiator.teamId).filter(Boolean))];
  }
  return active.map((gladiator) => gladiator.id);
};

export const teamLabel = (teamId) => {
  if (teamId === 'A') {
    return 'Team A';
  }
  if (teamId === 'B') {
    return 'Team B';
  }
  return null;
};
