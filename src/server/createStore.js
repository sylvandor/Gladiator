import {createMemoryRoomStore} from './roomStore.js';
import {createNetlifyBlobsRoomStore} from './netlifyBlobsRoomStore.js';

let fallbackStore = null;

export const getFallbackMemoryStore = () => {
  if (!fallbackStore) {
    fallbackStore = createMemoryRoomStore();
  }
  return fallbackStore;
};

export const createRoomStore = async ({preferMemory = false} = {}) => {
  if (preferMemory) {
    return getFallbackMemoryStore();
  }
  const blobs = await createNetlifyBlobsRoomStore();
  return blobs ?? getFallbackMemoryStore();
};
