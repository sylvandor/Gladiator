importScripts('/sw-precache.js');

const CACHE = 'gladiator-static-v5';
const PRECACHE = [
  '/',
  '/index.html',
  '/sw-precache.js',
  '/manifest.webmanifest',
  '/img/icon.svg',
  '/img/icon-192.png',
  '/img/icon-512.png',
  '/img/apple-touch-icon.png',
  '/img/favicon.ico',
];

const SW_PRECACHE_FAILED = 'SW_PRECACHE_FAILED';

const logPrecacheFailure = (error) => {
  const errorClass = error?.name || error?.constructor?.name || 'Error';
  console.error(SW_PRECACHE_FAILED, errorClass);
};

const cacheUrl = async (cache, url) => {
  const response = await fetch(url, {cache: 'reload'});
  if (!response || !response.ok) {
    throw new Error('precache response was not ok');
  }
  await cache.put(url, response.clone());
  return response;
};

const discoverLinkedAssets = async (cache, urls, seen) => {
  const pending = [...urls];
  while (pending.length) {
    const url = pending.shift();
    if (!url || seen.has(url) || url.startsWith('/api/')) {
      continue;
    }
    seen.add(url);
    try {
      const response = await cacheUrl(cache, url);
      const type = response.headers.get('content-type') || '';
      const text = await response.text();
      let discovered = [];
      if (type.includes('javascript') || url.endsWith('.js') || url.endsWith('.mjs')) {
        discovered = self.SW_PRECACHE.assetUrlsFromJs(text, self.location.origin, url);
      } else if (type.includes('css') || url.endsWith('.css') || url.endsWith('.scss')) {
        discovered = self.SW_PRECACHE.assetUrlsFromCss(text, self.location.origin, url);
      } else if (type.includes('html') || url.endsWith('.html') || url === '/') {
        discovered = self.SW_PRECACHE.assetUrlsFromHtml(text, self.location.origin);
      }
      discovered.forEach((next) => {
        if (!seen.has(next)) {
          pending.push(next);
        }
      });
    } catch (error) {
      logPrecacheFailure(error);
      throw error;
    }
  }
};

const cacheAppShell = async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(PRECACHE);
  const response = await fetch('/index.html', {cache: 'reload'});
  if (!response || !response.ok) {
    throw new Error('precache response was not ok');
  }
  const html = await response.clone().text();
  await cache.put('/index.html', response);
  const seen = new Set(PRECACHE);
  const assets = self.SW_PRECACHE.assetUrlsFromHtml(html, self.location.origin);
  await discoverLinkedAssets(cache, assets, seen);
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    cacheAppShell()
      .catch(async (error) => {
        logPrecacheFailure(error);
        try {
          await caches.delete(CACHE);
        } catch (cleanupError) {
          logPrecacheFailure(cleanupError);
        }
        throw error;
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html')),
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request)),
  );
});
