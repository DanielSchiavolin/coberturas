// Service worker de RETIRADA: só use se a versão instalável tiver que sair do ar.
// Copie este conteúdo por cima de sw.js e publique. Em cada aparelho ele apaga o cache,
// se desregistra e manda a tela para a versão normal do site (coberturas/).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(new URL('../', self.registration.scope).href);
  })());
});
