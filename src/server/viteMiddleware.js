import {handleRoomsRequest} from './handler.js';
import {getFallbackMemoryStore} from './createStore.js';

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    if (chunks.length === 0) {
      resolve({});
      return;
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) {
      resolve({});
      return;
    }
    try {
      resolve(JSON.parse(raw));
    } catch (error) {
      reject(error);
    }
  });
  req.on('error', reject);
});

const queryFromUrl = (url) => {
  const parsed = new URL(url, 'http://localhost');
  return Object.fromEntries(parsed.searchParams.entries());
};

export const attachRoomsMiddleware = (middlewares, {store = getFallbackMemoryStore()} = {}) => {
  middlewares.use(async (req, res, next) => {
    const url = req.url ?? '';
    if (!url.startsWith('/api/rooms') && !url.startsWith('/api/')) {
      next();
      return;
    }
    if (!url.startsWith('/api/rooms')) {
      next();
      return;
    }

    try {
      const body = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS'
        ? {}
        : await readBody(req);
      const result = await handleRoomsRequest({
        method: req.method,
        path: url.split('?')[0],
        query: queryFromUrl(url),
        headers: req.headers,
        body,
        store,
        origin: `http://${req.headers.host ?? 'localhost'}`,
      });
      res.statusCode = result.status;
      Object.entries(result.headers ?? {}).forEach(([key, value]) => {
        res.setHeader(key, value);
      });
      res.end(result.status === 204 ? '' : JSON.stringify(result.body ?? {}));
    } catch (error) {
      res.statusCode = 400;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({error: error.message, code: 'bad_request'}));
    }
  });
};

export const createRoomsPlugin = (options = {}) => ({
  name: 'gladiator-online-rooms',
  configureServer(server) {
    attachRoomsMiddleware(server.middlewares, options);
  },
  configurePreviewServer(server) {
    attachRoomsMiddleware(server.middlewares, options);
  },
});
