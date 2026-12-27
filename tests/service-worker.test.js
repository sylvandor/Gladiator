import {describe, expect, it} from 'vitest';
import {registerAppServiceWorker} from '../js/registerServiceWorker.js';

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
