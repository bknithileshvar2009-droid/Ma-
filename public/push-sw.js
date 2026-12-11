/* NOVA CHAT Service Worker Push, Deep-Link Routing & Offline Fallback Extension */

const ALLOWED_TABS = new Set([
  'messages',
  'connect',
  'stories',
  'friends',
  'settings',
  'profile',
  'notifications',
  'rooms',
  'assistant',
  'events',
  'community',
  'announcements',
  'celebrations',
  'workspace',
  'gallery',
  'archive',
]);

function normalizeTargetTab(tab) {
  if (typeof tab === 'string' && ALLOWED_TABS.has(tab)) {
    return tab;
  }
  return 'notifications';
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'NOVA CHAT',
    body: 'You have a new update inside NOVA CHAT.',
    tab: 'notifications',
    tag: 'novachat-update',
    conversationId: '',
    callId: '',
    silent: false,
    vibrate: [120, 50, 120],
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
  const qs = new URLSearchParams({ tab: targetTab });
  if (typeof payload.conversationId === 'string' && payload.conversationId) {
    qs.set('conv', payload.conversationId);
  }
  if (typeof payload.callId === 'string' && payload.callId) {
    qs.set('call', payload.callId);
  }
  const targetUrl =
    typeof payload.url === 'string' && payload.url.startsWith('/')
      ? payload.url
      : `/?${qs.toString()}`;

  const options = {
    body: String(payload.body || 'New NOVA CHAT notification').slice(0, 240),
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: String(payload.tag || `novachat-${targetTab}`).slice(0, 64),
    renotify: true,
    silent: Boolean(payload.silent),
    vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [120, 50, 120],
    data: {
      tab: targetTab,
      url: targetUrl,
      conversationId: typeof payload.conversationId === 'string' ? payload.conversationId : '',
      callId: typeof payload.callId === 'string' ? payload.callId : '',
      category: payload.category || 'activity',
    },
  };

  event.waitUntil(
    self.registration.showNotification(String(payload.title || 'NOVA CHAT').slice(0, 100), options),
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
              type: 'NOVA_NAVIGATE',
              tab: targetTab,
              url: targetUrl,
              conversationId: data.conversationId || '',
              callId: data.callId || '',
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
              type: 'NOVA_PUSH_SUBSCRIPTION_CHANGED',
              subscription: newSub.toJSON(),
            });
          }
        }),
      )
      .catch(() => {}),
  );
});

/* Offline navigation fallback to /offline.html when network is unavailable */
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(async () => {
      const cached = await caches.match('/index.html');
      if (cached) return cached;
      const offlinePage = await caches.match('/offline.html');
      if (offlinePage) return offlinePage;
      return fetch('/offline.html');
    }),
  );
});
