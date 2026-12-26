import {startApp} from '../src/ui/app.js';

startApp();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Offline caching is best-effort; play still works online.
    });
  });
}
