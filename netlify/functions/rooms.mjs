import {handleRoomsRequest} from '../../src/server/handler.js';
import {createRoomStore} from '../../src/server/createStore.js';

const queryFromUrl = (url) => Object.fromEntries(new URL(url).searchParams.entries());

const headersFromRequest = (request) => {
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return headers;
};

export default async (request) => {
  const store = await createRoomStore();
  let body = {};
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
    const text = await request.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        return new Response(JSON.stringify({error: 'Request body must be JSON.', code: 'invalid_json'}), {
          status: 400,
          headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'},
        });
      }
    }
  }

  const url = new URL(request.url);
  const result = await handleRoomsRequest({
    method: request.method,
    path: url.pathname,
    query: queryFromUrl(request.url),
    headers: headersFromRequest(request),
    body,
    store,
    origin: url.origin,
  });

  return new Response(result.status === 204 ? null : JSON.stringify(result.body ?? {}), {
    status: result.status,
    headers: result.headers,
  });
};

export const config = {
  path: ['/api/rooms', '/api/rooms/*'],
};
