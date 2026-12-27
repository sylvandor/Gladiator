const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const SLOT_LABELS = {
  autosave: 'Autosave',
  'slot-1': 'Slot 1',
  'slot-2': 'Slot 2',
  'slot-3': 'Slot 3',
};

const formatSavedAt = (savedAt) => {
  if (!savedAt) {
    return '';
  }
  try {
    return new Date(savedAt).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  } catch (error) {
    console.error({
      code: 'SAVE_TIMESTAMP_FORMAT_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    return '';
  }
};

export const renderResumeBanner = (root, slot) => {
  if (!root) {
    return;
  }
  if (!slot?.occupied || slot.corrupt) {
    root.hidden = true;
    root.innerHTML = '';
    return;
  }
  root.hidden = false;
  root.innerHTML = `
    <section class="resume-banner" data-testid="resume-banner">
      <p>Saved game ready: ${escapeHtml(slot.label || 'Autosave')}</p>
      <button type="button" class="primary-btn" data-save-action="resume" data-slot="autosave" data-testid="resume-save">Resume</button>
    </section>
  `;
};

export const renderSavePanel = (root, {open = false, slots = [], status = ''} = {}) => {
  if (!root) {
    return;
  }
  root.hidden = !open;
  if (!open) {
    root.innerHTML = '';
    return;
  }
  const rows = slots.map((slot) => {
    const title = SLOT_LABELS[slot.id] ?? slot.id;
    const detail = slot.corrupt
      ? 'Unreadable save — delete this slot'
      : slot.occupied
        ? `${escapeHtml(slot.label || slot.kind || 'Saved')} · ${escapeHtml(formatSavedAt(slot.savedAt))}`
        : 'Empty';
    return `
      <article class="save-slot${slot.occupied ? ' is-occupied' : ''}" data-testid="save-slot-${slot.id}">
        <div>
          <strong>${escapeHtml(title)}</strong>
          <p>${detail}</p>
        </div>
        <div class="save-slot__actions">
          <button type="button" data-save-action="save" data-slot="${slot.id}" data-testid="save-${slot.id}">Save</button>
          <button type="button" data-save-action="load" data-slot="${slot.id}" data-testid="load-${slot.id}" ${slot.occupied && !slot.corrupt ? '' : 'disabled'}>Load</button>
          <button type="button" data-save-action="delete" data-slot="${slot.id}" data-testid="delete-${slot.id}" ${slot.occupied ? '' : 'disabled'}>Delete</button>
        </div>
      </article>
    `;
  }).join('');

  root.innerHTML = `
    <div class="drawer-backdrop" data-save-action="close"></div>
    <section class="save-panel" data-testid="save-panel" role="dialog" aria-label="Save and load">
      <header>
        <h2>Save / Load</h2>
        <button type="button" data-save-action="close" aria-label="Close save panel">Close</button>
      </header>
      <p class="inline-helper">Saves stay in this browser. Reload the page, then Resume or Load to continue identically.</p>
      ${status ? `<p class="order-hint" data-testid="save-status">${escapeHtml(status)}</p>` : ''}
      <div class="save-slot-list">${rows}</div>
    </section>
  `;
};
