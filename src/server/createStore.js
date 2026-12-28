import {createMemoryRoomStore} from './roomStore.js';
import {createNetlifyBlobsRoomStore} from './netlifyBlobsRoomStore.js';

let fallbackStore = null;

export const getFallbackMemoryStore = () => {
  if (!fallbackStore) {
    fallbackStore = createMemoryRoomStore();
  }
  return fallbackStore;
};

const productionStoreRequired = () =>
  Boolean(process.env.NETLIFY || process.env.NODE_ENV === 'production');

export const createRoomStore = async ({preferMemory = false} = {}) => {
  if (preferMemory) {
    return getFallbackMemoryStore();
  }
  const blobs = await createNetlifyBlobsRoomStore();
  if (blobs) {
    return blobs;
  }
  if (productionStoreRequired()) {
    console.error({
      code: 'ROOM_STORE_UNAVAILABLE',
      errorClass: 'Error',
    });
    throw new Error('Persistent room storage is unavailable.');
  }
  return getFallbackMemoryStore();
};
