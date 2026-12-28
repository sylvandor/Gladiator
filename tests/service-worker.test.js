import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {describe, expect, it} from 'vitest';
import {registerAppServiceWorker} from '../js/registerServiceWorker.js';

const ORIGIN = 'https://gladiator.local';

const createCacheStorage = (fetchImpl = (...args) => globalThis.fetch(...args)) => {
  const stores = new Map();
  const openStore = (name) => {
    if (!stores.has(name)) {
      stores.set(name, new Map());
    }
    const entries = stores.get(name);
    return {
      async put(request, response) {
        const url = typeof request === 'string' ? request : request.url;
        entries.set(url, response);
      },
      async addAll(urls) {
        for (const url of urls) {
          const response = await fetchImpl(url);
          if (!response?.ok) {
            throw new Error(`precache failed for ${url}`);
          }
          entries.set(url, response);
        }
      },
      async match(request) {
        const url = typeof request === 'string' ? request : request.url;
        return entries.get(url) ?? entries.get(new URL(url, ORIGIN).pathname);
      },
    };
  };
  return {
    stores,
    async open(name) {
      return openStore(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
    async match(request) {
      for (const store of stores.values()) {
        const url = typeof request === 'string' ? request : request.url;
        if (store.has(url) || store.has(new URL(url, ORIGIN).pathname)) {
          return store.get(url) ?? store.get(new URL(url, ORIGIN).pathname);
        }
      }
      return undefined;
    },
  };
};

const htmlResponse = (body) => ({
  ok: true,
  status: 200,
  headers: {get: (name) => (name.toLowerCase() === 'content-type' ? 'text/html' : '')},
  clone() {
    return htmlResponse(body);
  },
  async text() {
    return body;
  },
});

const assetResponse = (body, type) => ({
  ok: true,
  status: 200,
  headers: {get: (name) => (name.toLowerCase() === 'content-type' ? type : '')},
  clone() {
    return assetResponse(body, type);
  },
  async text() {
    return body;
  },
});

const loadWorker = ({failPath = null} = {}) => {
  const listeners = {};
  const logs = [];
  let cacheStorage;
  const html = `
    <link rel="stylesheet" href="/css/app.css">
    <script type="module" src="/js/main.js"></script>
  `;
  const fetchImpl = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    const path = url.startsWith('http') ? new URL(url).pathname : url;
    if (failPath && path === failPath) {
      throw new TypeError(`failed to fetch ${path} from /secret/cdn`);
    }
    if (path === '/' || path === '/index.html') {
      return htmlResponse(html);
    }
    if (path.endsWith('.css')) {
      return assetResponse('body{}', 'text/css');
    }
    if (path.endsWith('.js')) {
      return assetResponse('export const start = true;', 'text/javascript');
    }
    return assetResponse('ok', 'application/octet-stream');
  };
  cacheStorage = createCacheStorage(fetchImpl);
  const skipped = {waiting: false, claimed: false};
  const context = {
    URL,
    Set,
    Promise,
    console: {
      error: (...args) => logs.push(args),
    },
    location: {origin: ORIGIN, href: `${ORIGIN}/sw.js`},
    caches: cacheStorage,
    fetch: fetchImpl,
    skipWaiting: () => {
      skipped.waiting = true;
    },
    clients: {
      claim: async () => {
        skipped.claimed = true;
      },
    },
    addEventListener: (type, handler) => {
      listeners[type] = handler;
    },
    importScripts: (path) => {
      if (path !== '/sw-precache.js') {
        throw new Error(`unexpected import ${path}`);
      }
      vm.runInNewContext(readFileSync(new URL('../public/sw-precache.js', import.meta.url), 'utf8'), context);
    },
  };
  context.self = context;
  context.globalThis = context;
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context);
  return {listeners, logs, cacheStorage, skipped, fetchImpl};
};

const dispatch = async (listeners, type) => {
  let pending = Promise.resolve();
  listeners[type]({
    waitUntil(promise) {
      pending = Promise.resolve(promise);
    },
  });
  await pending;
};

describe('service worker registration', () => {
  it('logs registration failure with a stable code and the error class', async () => {
    const logs = [];
    const error = new TypeError('registration exploded with /secret/path');
    await registerAppServiceWorker({
      navigatorLike: {
        serviceWorker: {
          register: () => Promise.reject(error),
        },
      },
      addLoadListener: (_event, handler) => handler(),
      log: (...args) => logs.push(args),
    });
    expect(logs).toEqual([['SW_REGISTER_FAILED', 'TypeError']]);
    expect(JSON.stringify(logs)).not.toContain('secret');
    expect(JSON.stringify(logs)).not.toContain('exploded');
  });
});

describe('service worker precache install', () => {
  it('does not replace a working cache when a required linked asset fails to precache', async () => {
    const worker = loadWorker({failPath: '/js/main.js'});
    await worker.cacheStorage.open('gladiator-static-v4');
    worker.cacheStorage.stores.get('gladiator-static-v4').set('/index.html', htmlResponse('previous-shell'));

    let installed = false;
    try {
      await dispatch(worker.listeners, 'install');
      installed = true;
    } catch {
      installed = false;
    }
    expect(installed).toBe(false);
    expect(worker.skipped.waiting).toBe(false);
    expect(worker.logs.some((entry) => entry[0] === 'SW_PRECACHE_FAILED')).toBe(true);
    expect(JSON.stringify(worker.logs)).not.toContain('secret');
    expect(JSON.stringify(worker.logs)).not.toContain('/js/main.js');

    if (installed) {
      await dispatch(worker.listeners, 'activate');
    }
    const remaining = worker.cacheStorage.stores.get('gladiator-static-v4')?.get('/index.html');
    expect(remaining).toBeTruthy();
    expect(await remaining.text()).toBe('previous-shell');
    expect(worker.cacheStorage.stores.has('gladiator-static-v4')).toBe(true);
  });
});
