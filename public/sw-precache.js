const swRoot = typeof self !== 'undefined' ? self : globalThis;

const sameOriginPath = (value, origin) => {
  if (!value) {
    return null;
  }
  try {
    const base = new URL(origin);
    const url = new URL(value, base);
    if (url.origin !== base.origin) {
      return null;
    }
    if (url.pathname.startsWith('/api/')) {
      return null;
    }
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
};

const collectMatches = (text, pattern, origin, urls) => {
  let match = pattern.exec(text);
  while (match) {
    const path = sameOriginPath(match[1], origin);
    if (path) {
      urls.add(path);
    }
    match = pattern.exec(text);
  }
};

const assetUrlsFromHtml = (html, origin = 'https://gladiator.local') => {
  const urls = new Set();
  collectMatches(String(html ?? ''), /\b(?:src|href)=["']([^"']+)["']/gi, origin, urls);
  return [...urls];
};

const assetUrlsFromJs = (source, origin = 'https://gladiator.local', fromPath = '/') => {
  const urls = new Set();
  const base = new URL(fromPath, origin).href;
  collectMatches(String(source ?? ''), /\bfrom\s*["']([^"']+)["']/gi, base, urls);
  collectMatches(String(source ?? ''), /\bimport\s*\(\s*["']([^"']+)["']\s*\)/gi, base, urls);
  collectMatches(String(source ?? ''), /["'](\/assets\/[^"']+)["']/gi, origin, urls);
  return [...urls];
};

const assetUrlsFromCss = (source, origin = 'https://gladiator.local', fromPath = '/') => {
  const urls = new Set();
  const base = new URL(fromPath, origin).href;
  collectMatches(String(source ?? ''), /url\(\s*["']?([^"')]+)["']?\s*\)/gi, base, urls);
  collectMatches(String(source ?? ''), /@import\s+["']([^"']+)["']/gi, base, urls);
  return [...urls];
};

swRoot.SW_PRECACHE = {
  assetUrlsFromHtml,
  assetUrlsFromJs,
  assetUrlsFromCss,
  sameOriginPath,
};
