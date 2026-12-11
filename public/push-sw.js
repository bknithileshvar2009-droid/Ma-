/* MA² Service Worker Push & Deep-Link Extension */

const ALLOWED_TABS = new Set([
  'universe',
  'feed',
  'stories',
  'messages',
  'connect',
  'workspace',
  'rooms',
  'vibes',
  'celebrations',
  'map',
  'community',
  'activity',
  'games',
  'gamification',
  'study',
  'randomizer',
  'assistant',
  'archive',
  'home',
  'friends',
  'gallery',
  'events',
  'announcements',
  'digital_id',
  'notifications',
  'profile',
  'settings',
  'admin',
]);

function normalizeTargetTab(tab) {
  if (typeof tab === 'string' && ALLOWED_TABS.has(tab)) {
    return tab;
  }
  return 'notifications';
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'MA²',
    body: 'You have a new update inside MA².',
    tab: 'notifications',
    tag: 'ma2-update',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          ...payload,
          ...parsed,
        };
      }
    } catch {
      const txt = event.data.text();
      if (txt) {
        payload.body = txt.slice(0, 240);
      }
    }
  }

  const targetTab = normalizeTargetTab(payload.tab);
  const targetUrl =
    typeof payload.url === 'string' && payload.url.startsWith('/')
      ? payload.url
      : `/?tab=${encodeURIComponent(targetTab)}`;

  const options = {
    body: String(payload.body || 'New MA² notification').slice(0, 240),
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: String(payload.tag || `ma2-${targetTab}`).slice(0, 64),
    renotify: true,
    vibrate: [120, 50, 120],
    data: {
      tab: targetTab,
      url: targetUrl,
      category: payload.category || 'activity',
    },
  };

  event.waitUntil(
    self.registration.showNotification(String(payload.title || 'MA²').slice(0, 100), options),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const targetTab = normalizeTargetTab(data.tab);
  const targetUrl =
    typeof data.url === 'string' && data.url.startsWith('/')
      ? data.url
      : `/?tab=${encodeURIComponent(targetTab)}`;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            client.postMessage({
              type: 'MA2_NAVIGATE',
              tab: targetTab,
              url: targetUrl,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  const appServerKey =
    event.oldSubscription &&
    event.oldSubscription.options &&
    event.oldSubscription.options.applicationServerKey;

  if (!appServerKey) return;

  event.waitUntil(
    self.registration.pushManager
      .subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      })
      .then((newSub) =>
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
          for (const client of windowClients) {
            client.postMessage({
              type: 'MA2_PUSH_SUBSCRIPTION_CHANGED',
              subscription: newSub.toJSON(),
            });
          }
        }),
      )
      .catch(() => {}),
  );
});
