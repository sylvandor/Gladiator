const itemSeqFromId = (id) => {
  const match = /^item-(\d+)/.exec(id ?? '');
  return match ? Number(match[1]) : 0;
};

export const allocateDroppedItemId = (state) => {
  const used = (state.droppedItems ?? []).reduce(
    (max, item) => Math.max(max, itemSeqFromId(item.id)),
    0,
  );
  const next = Math.max(state.nextDroppedItemSeq ?? 0, used) + 1;
  state.nextDroppedItemSeq = next;
  return `item-${next}`;
};

export const removeDroppedItem = (state, item) => {
  const items = state.droppedItems ?? [];
  const byIdentity = items.findIndex((entry) => entry === item);
  const index = byIdentity >= 0
    ? byIdentity
    : items.findIndex((entry) => item?.id && entry.id === item.id);
  if (index < 0) {
    return false;
  }
  items.splice(index, 1);
  state.droppedItems = items;
  return true;
};
