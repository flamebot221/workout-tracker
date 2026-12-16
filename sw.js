// Service Worker for myfit PWA
// Version 3.19.0 - Release notifications
const CACHE_NAME = 'myfit-workout-v3.19.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './app.js?v=3.19.0',
  './routine.js?v=3.19.0',
  './goals.js?v=3.19.0',
  './overview.js?v=3.19.0',
  './overview.css?v=3.19.0',
  './training-ui.js?v=3.19.0',
  './training.css?v=3.19.0',
  './strava.js?v=3.19.0',
  './cloud.js?v=3.19.0',
  './manifest.json',
  './icon.svg',
  './hero_mountain_banner.jpg',
  './quote_card_banner.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => console.log('Cache pre-add warning:', err));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key.startsWith('myfit-workout-') && key !== CACHE_NAME) {
            console.log('Purging old service worker cache:', key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Network-First Strategy for HTML, JS, CSS, and API; Cache fallback for offline
self.addEventListener('fetch', (event) => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  const url = event.request.url;
  const host = new URL(url).hostname;
  if (new URL(url).pathname.endsWith('/strava-callback.html') || host.endsWith('.supabase.co') || host.endsWith('.googleusercontent.com') || new URL(url).searchParams.has('code')) return;

  // For app HTML and JS: Network First to prevent stale UI caching
  if (event.request.mode === 'navigate' || url.endsWith('.html') || url.includes('strava.js') || url.includes('app.js') || url.includes('overview.js') || url.includes('overview.css') || url.includes('training-ui.js') || url.includes('training.css') || url.includes('cloud.js') || url.includes('routine.js') || url.includes('goals.js') || url.endsWith('/')) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(() => {
          // If offline, serve from cache
          return caches.match(event.request).then((cached) => {
            return cached || caches.match('./index.html');
          });
        })
    );
    return;
  }

  // For media & remote fonts: Stale-While-Revalidate
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});

self.addEventListener('push', event => {
  let release;
  try { release = event.data?.json().release; } catch { return; }
  if (typeof release !== 'string' || !/^[a-f0-9]{40}$/.test(release)) return;
  event.waitUntil(self.registration.showNotification('myfit update available', {
    body: 'Open myfit and choose Sync now to back up your workouts and load the update.',
    icon: './icon.svg',
    tag: 'myfit-update-' + release,
    actions: [{action:'sync', title:'Sync now'}],
  }));
});

self.addEventListener('notificationclick', event => {
  if (!event.notification.tag.startsWith('myfit-update-')) return;
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL(self.registration.scope);
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const existing = windows.find(client => {
      const url = new URL(client.url);
      return url.origin === target.origin &&
        (url.pathname === target.pathname || url.pathname === target.pathname + 'index.html') &&
        !url.searchParams.has('code');
    });
    if (existing) {
      existing.postMessage({type:'MYFIT_UPDATE'});
      await existing.focus();
    } else {
      target.searchParams.set('app-update', '1');
      await self.clients.openWindow(target.href);
    }
  })());
});
