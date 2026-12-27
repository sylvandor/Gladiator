import {createMemoryStorage} from '../engine/persistence.js';

export const createBrowserSaveStorage = (storageLike = globalThis.localStorage) => {
  if (!storageLike || typeof storageLike.getItem !== 'function') {
    return createMemoryStorage();
  }
  return {
    getItem: (key) => {
      try {
        return storageLike.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      storageLike.setItem(key, value);
    },
    removeItem: (key) => {
      try {
        storageLike.removeItem(key);
      } catch {
        // Best-effort delete; a blocked store should not crash play.
      }
    },
  };
};
