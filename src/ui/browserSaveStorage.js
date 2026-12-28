import {createMemoryStorage} from '../engine/persistence.js';

const logStorageError = (code, error) => {
  console.error({
    code,
    errorClass: error?.name ?? 'Error',
  });
};

export const defaultBrowserStorage = () => {
  try {
    return globalThis.localStorage;
  } catch (error) {
    logStorageError('LOCAL_STORAGE_UNAVAILABLE', error);
    return null;
  }
};

const memoryFallback = () => {
  const memory = createMemoryStorage();
  memory.durable = false;
  return memory;
};

export const createBrowserSaveStorage = (storageLike = defaultBrowserStorage()) => {
  if (!storageLike || typeof storageLike.getItem !== 'function') {
    return memoryFallback();
  }
  return {
    durable: true,
    getItem: (key) => {
      try {
        return storageLike.getItem(key);
      } catch (error) {
        logStorageError('SAVE_STORAGE_READ_FAILED', error);
        return null;
      }
    },
    setItem: (key, value) => {
      storageLike.setItem(key, value);
    },
    removeItem: (key) => {
      try {
        storageLike.removeItem(key);
      } catch (error) {
        logStorageError('SAVE_STORAGE_DELETE_FAILED', error);
        throw error;
      }
    },
  };
};
