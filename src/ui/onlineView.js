const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export const renderOnlineLobby = (root, lobby) => {
  if (!root) {
    return;
  }
  if (!lobby) {
    root.hidden = true;
    root.innerHTML = '';
    return;
  }

  root.hidden = false;
  const seats = (lobby.seats ?? []).map((seat) => `
    <li>${escapeHtml(seat.name ?? seat.gladiatorId)} · ${seat.joined ? 'joined' : 'waiting for friend'}</li>
  `).join('');

  if (lobby.mode === 'join') {
    root.innerHTML = `
      <section class="online-lobby" data-testid="online-lobby" aria-label="Join online match">
        <p class="eyebrow">Online invite</p>
        <h2>Join room ${escapeHtml(lobby.code)}</h2>
        <p>You will sit in the open seat on this device. Secret plots stay on the server until both players lock in.</p>
        <ul class="online-lobby__seats">${seats}</ul>
        <p class="order-hint" ${lobby.error ? '' : 'hidden'}>${escapeHtml(lobby.error ?? '')}</p>
        <div class="phase-actions">
          <button type="button" class="primary-btn" data-action="join-online" data-testid="join-online">Join Match</button>
          <button type="button" data-action="cancel-online" data-testid="cancel-online">Back to setup</button>
        </div>
      </section>
    `;
    return;
  }

  root.innerHTML = `
    <section class="online-lobby" data-testid="online-lobby" aria-label="Online invite lobby">
      <p class="eyebrow">Online · Invite a Friend</p>
      <h2>Room ${escapeHtml(lobby.code)}</h2>
      <p>Share this invite. Your friend opens it on their own phone or laptop — no pass-the-device curtain.</p>
      <label class="online-lobby__invite">
        Invite link
        <input type="text" readonly value="${escapeHtml(lobby.inviteUrl ?? '')}" data-testid="invite-link" />
      </label>
      <p class="online-lobby__code" data-testid="room-code">Room code: <strong>${escapeHtml(lobby.code)}</strong></p>
      <ul class="online-lobby__seats">${seats}</ul>
      <p>${lobby.waitingForOpponent || lobby.status === 'waiting'
        ? 'Waiting for your friend to join…'
        : 'Both players are seated. Entering the arena.'}</p>
      <p class="order-hint" ${lobby.error ? '' : 'hidden'}>${escapeHtml(lobby.error ?? '')}</p>
      <div class="phase-actions">
        <button type="button" class="primary-btn" data-action="copy-invite" data-testid="copy-invite">Copy Invite Link</button>
        <button type="button" data-action="cancel-online" data-testid="cancel-online">Cancel</button>
      </div>
    </section>
  `;
};

export const renderJoinCodeForm = () => `
  <form class="online-join-form" data-testid="join-code-form">
    <label>
      Have a room code?
      <input type="text" name="room-code" maxlength="9" placeholder="GLAD-4K9P" data-action="room-code" data-testid="room-code-input" />
    </label>
    <button type="submit" data-action="lookup-room" data-testid="lookup-room">Join with code</button>
  </form>
`;
