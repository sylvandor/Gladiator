export const SERVICE_WORKER_REGISTER_FAILED = 'SW_REGISTER_FAILED';

export const logServiceWorkerRegistrationFailure = (error, log = console.error) => {
  const errorClass = error?.name || error?.constructor?.name || 'Error';
  log(SERVICE_WORKER_REGISTER_FAILED, errorClass);
};

export const registerAppServiceWorker = ({
  navigatorLike = globalThis.navigator,
  addLoadListener = globalThis.window?.addEventListener?.bind(globalThis.window),
  log = console.error,
} = {}) => {
  if (!navigatorLike || !('serviceWorker' in navigatorLike)) {
    return Promise.resolve();
  }

  const register = () => navigatorLike.serviceWorker.register('/sw.js').catch((error) => {
    logServiceWorkerRegistrationFailure(error, log);
  });

  if (typeof addLoadListener === 'function') {
    addLoadListener('load', register);
    return Promise.resolve();
  }

  return register();
};
