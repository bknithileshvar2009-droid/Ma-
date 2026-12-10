import { useCallback, useEffect, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type { NavSection } from '../types/ma2';

export type PushPermissionState = NotificationPermission | 'unsupported';

interface PushStatusResponse {
  ok: boolean;
  appVersion?: string;
  vapidConfigured: boolean;
  vapidError?: string | null;
  publicKey?: string | null;
  deviceCountForUser?: number;
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return buffer;
}

async function hashEndpointClient(endpoint: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(endpoint);
    const hash = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sub_${hex.slice(0, 24)}`;
  }
  return `sub_${endpoint.slice(-24).replace(/[^a-zA-Z0-9]/g, '')}`;
}

export async function showServiceWorkerNotification(opts: {
  title: string;
  body: string;
  tab?: NavSection;
  tag?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  const tab = opts.tab || 'notifications';
  const payload = {
    body: opts.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: opts.tag || `ma2-${tab}`,
    data: {
      tab,
      url: `/?tab=${encodeURIComponent(tab)}`,
    },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(opts.title, payload);
        return true;
      }
    }
  } catch {
    // Fallback below
  }

  try {
    new Notification(opts.title, { body: opts.body, icon: '/pwa-192x192.png' });
    return true;
  } catch {
    return false;
  }
}

export async function dispatchPushActivity(params: {
  recipientUids: string[];
  title: string;
  body: string;
  tab: NavSection;
  category?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || params.recipientUids.length === 0) return;
  try {
    const token = await user.getIdToken();
    await fetch('/api/push/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-blocking background push dispatch
  }
}

export function usePushNotifications(uid?: string | null) {
  const supported =
    typeof window !== 'undefined' &&
    typeof Notification !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);

  const [permission, setPermission] = useState<PushPermissionState>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const [subscribed, setSubscribed] = useState(false);
  const [subscriptionEndpoint, setSubscriptionEndpoint] = useState<string | null>(null);
  const [vapidConfigured, setVapidConfigured] = useState<boolean | null>(null);
  const [vapidError, setVapidError] = useState<string | null>(null);
  const [backendDeviceCount, setBackendDeviceCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const syncState = useCallback(async () => {
    if (typeof Notification !== 'undefined') {
      setPermission(Notification.permission);
    } else {
      setPermission('unsupported');
    }

    const user = auth.currentUser;
    if (!user) return;

    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/push/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as PushStatusResponse;
        setVapidConfigured(Boolean(data.vapidConfigured));
        setVapidError(data.vapidError || null);
        setBackendDeviceCount(data.deviceCountForUser || 0);

        if (supported && Notification.permission === 'granted') {
          const reg = await navigator.serviceWorker.ready;
          const existing = await reg.pushManager.getSubscription();
          if (existing) {
            setSubscribed(true);
            setSubscriptionEndpoint(existing.endpoint);
            if (data.vapidConfigured) {
              await fetch('/api/push/subscribe', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  subscription: existing.toJSON(),
                  platform: isIOS ? 'ios-pwa' : /Android/i.test(ua) ? 'android-web' : 'desktop-web',
                  deviceLabel: navigator.platform || 'Browser',
                }),
              }).catch(() => {});
            }
          } else {
            setSubscribed(false);
            setSubscriptionEndpoint(null);
          }
        }
      }
    } catch {
      // Non-fatal background check
    }
  }, [supported, isIOS, ua]);

  useEffect(() => {
    void syncState();
  }, [uid, syncState]);

  useEffect(() => {
    if (!supported) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'MA2_PUSH_SUBSCRIPTION_CHANGED') {
        void syncState();
      }
    };
    navigator.serviceWorker.addEventListener('message', handleMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleMessage);
    };
  }, [supported, syncState]);

  const enableNotifications = async (): Promise<boolean> => {
    setError('');
    setNotice('');

    if (isIOS && !isStandalone) {
      setError(
        'On iPhone and iPad, install MA² to your Home Screen first (Share → Add to Home Screen), then open the Home Screen app to enable Web Push.',
      );
      return false;
    }

    if (!supported) {
      setError('Push notifications are not supported in this browser.');
      return false;
    }

    const user = auth.currentUser;
    if (!user) {
      setError('Please sign in first to enable push notifications.');
      return false;
    }

    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setError(
          perm === 'denied'
            ? 'Notifications are blocked in your browser/device settings. Enable notifications in site permissions to receive alerts.'
            : 'Notification permission was not granted.',
        );
        return false;
      }

      const token = await user.getIdToken();
      const keyRes = await fetch('/api/push/vapid-public-key', {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!keyRes.ok) {
        const keyErr = (await keyRes.json().catch(() => ({}))) as { error?: string };
        setVapidConfigured(false);
        setVapidError(
          keyErr.error ||
            'Backend VAPID keys are not configured yet. Device alerts are enabled while MA² is open.',
        );
        setNotice(
          'Browser notification permission granted for active sessions. Configure VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY on the server for background Web Push.',
        );
        return true;
      }

      const { publicKey } = (await keyRes.json()) as { publicKey: string };
      const reg = await navigator.serviceWorker.ready;
      let subscription = await reg.pushManager.getSubscription();
      if (!subscription) {
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const subJson = subscription.toJSON();
      const subRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          subscription: subJson,
          platform: isIOS ? 'ios-pwa' : /Android/i.test(ua) ? 'android-web' : 'desktop-web',
          deviceLabel: navigator.platform || 'Browser',
        }),
      });

      if (!subRes.ok) {
        const errBody = (await subRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Failed to register push subscription on server.');
      }

      const subData = (await subRes.json()) as { deviceCount?: number };
      const subId = await hashEndpointClient(subscription.endpoint);
      await setDoc(doc(db, 'push_subscriptions', subId), {
        id: subId,
        uid: user.uid,
        endpoint: subscription.endpoint.slice(0, 2000),
        platform: isIOS ? 'ios-pwa' : /Android/i.test(ua) ? 'android-web' : 'desktop-web',
        userAgent: ua.slice(0, 240),
        enabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      setSubscribed(true);
      setSubscriptionEndpoint(subscription.endpoint);
      setVapidConfigured(true);
      setBackendDeviceCount(subData.deviceCount || 1);
      setNotice('Push notifications enabled and registered with MA² backend.');
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable push notifications.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const unsubscribeNotifications = async (): Promise<void> => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const user = auth.currentUser;
      let endpointToRemove = subscriptionEndpoint;

      if (supported) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          endpointToRemove = sub.endpoint;
          await sub.unsubscribe();
        }
      }

      if (user) {
        const token = await user.getIdToken();
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            endpoint: endpointToRemove || '',
            all: !endpointToRemove,
          }),
        }).catch(() => {});

        if (endpointToRemove) {
          const subId = await hashEndpointClient(endpointToRemove);
          await deleteDoc(doc(db, 'push_subscriptions', subId)).catch(() => {});
        }
      }

      setSubscribed(false);
      setSubscriptionEndpoint(null);
      setBackendDeviceCount(0);
      setNotice('Unsubscribed from MA² Web Push notifications on this device.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unsubscribe push notifications.');
    } finally {
      setBusy(false);
    }
  };

  const sendTestPush = async (): Promise<boolean> => {
    setError('');
    setNotice('');
    const user = auth.currentUser;
    if (!user) return false;
    setBusy(true);
    try {
      const reg = supported ? await navigator.serviceWorker.ready : null;
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const token = await user.getIdToken();
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          subscription: sub ? sub.toJSON() : undefined,
          tab: 'settings',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sent?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not send test push notification.');
        return false;
      }
      setNotice(`Real Web Push test dispatched to ${data.sent || 1} device(s).`);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test push failed.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return {
    supported,
    isIOS,
    isStandalone,
    iosPushReady: !isIOS || isStandalone,
    permission,
    subscribed,
    vapidConfigured,
    vapidError,
    backendDeviceCount,
    busy,
    error,
    notice,
    enableNotifications,
    unsubscribeNotifications,
    sendTestPush,
    refreshStatus: syncState,
  };
}
