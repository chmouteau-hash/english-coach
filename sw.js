// sw.js : le « service worker ». Il garde une copie des fichiers de l'application
// sur le téléphone, ce qui permet de l'installer et de l'ouvrir sans réseau.
// Il ne touche jamais aux échanges avec l'IA.

const VERSION = 'v2.2.0'; // à changer à chaque mise à jour pour renouveler la copie
const CACHE = `english-coach-${VERSION}`;
const FILES = [
  './', 'index.html', 'css/style.css',
  'js/app.js', 'js/ai.js', 'js/azure.js', 'js/chat.js', 'js/content.js', 'js/help.js', 'js/phonemes.js', 'js/pronounce.js',
  'js/recorder.js', 'js/reglages.js', 'js/speech.js', 'js/store.js', 'js/suivi.js', 'js/ui.js', 'js/voice.js',
  'lib/speech-sdk.min.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  // On ne supprime que NOS anciennes copies : Palier et Matin clair partagent la même adresse.
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(n => n.startsWith('english-coach-') && n !== CACHE).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  // Seuls les fichiers de l'application sont concernés ; les appels à l'IA passent tels quels.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // Réseau d'abord (pour recevoir les mises à jour), copie locale en secours hors connexion.
  event.respondWith(
    fetch(request, { cache: 'no-cache' }) // demande toujours au serveur s'il existe une version plus récente
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true }).then(hit => hit || caches.match('index.html')))
  );
});
