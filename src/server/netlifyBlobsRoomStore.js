import {RoomStoreConflictError} from './roomStore.js';

const STORE_NAME = 'gladiator-rooms';

const blobsAvailable = () =>
  Boolean(
    globalThis.netlifyBlobsContext
    || process.env.NETLIFY_BLOBS_CONTEXT
    || process.env.NETLIFY
    || process.env.BLOBS_TOKEN
    || process.env.NETLIFY_BLOBS_TOKEN,
  );

export class NetlifyBlobsRoomStore {
  constructor(store) {
    this.store = store;
  }

  async getRoom(code) {
    const result = await this.store.getWithMetadata(code, {type: 'json'});
    if (!result?.data) {
      return null;
    }
    return {
      room: result.data,
      etag: result.etag ?? String(result.data.version),
      version: result.data.version,
    };
  }

  async putRoom(code, room, {expectedVersion, etag} = {}) {
    const current = await this.getRoom(code);
    if (expectedVersion != null && current && Number(current.room.version) !== Number(expectedVersion)) {
      throw new RoomStoreConflictError();
    }
    if (!current) {
      const created = await this.store.setJSON(code, room, {onlyIfNew: true});
      if (created?.modified === false) {
        throw new RoomStoreConflictError();
      }
      return {room, etag: created?.etag ?? String(room.version), version: room.version};
    }

    const match = etag ?? current.etag;
    const written = await this.store.setJSON(code, room, match ? {onlyIfMatch: match} : undefined);
    if (written?.modified === false) {
      throw new RoomStoreConflictError();
    }
    return {room, etag: written?.etag ?? String(room.version), version: room.version};
  }

  async deleteRoom(code) {
    await this.store.delete(code);
  }
}

export const createNetlifyBlobsRoomStore = async () => {
  if (!blobsAvailable()) {
    return null;
  }
  try {
    const {getStore} = await import('@netlify/blobs');
    const store = getStore({name: STORE_NAME, consistency: 'strong'});
    return new NetlifyBlobsRoomStore(store);
  } catch (error) {
    console.error({
      code: 'NETLIFY_BLOBS_INIT_FAILED',
      errorClass: error?.name ?? 'Error',
    });
    throw error;
  }
};
