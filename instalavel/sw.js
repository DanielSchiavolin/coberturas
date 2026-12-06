// Service worker da versão instalável (pasta instalavel/). O escopo é só esta pasta:
// a versão normal do site (coberturas/) nunca é controlada por ele.
// Sempre busca a versão nova na internet; o cache só é usado quando estiver sem internet.
// Nunca guarda version.json (é ele que avisa que há versão nova) nem nada fora do site
// (Firebase, fontes).
// Para RETIRAR esta versão de vez: troque este arquivo pelo sw-desligar.js (ver LEIAME).
const CACHE = 'coberturas-instalavel-1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('/version.json')) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok && !url.search) {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error()))
  );
});
