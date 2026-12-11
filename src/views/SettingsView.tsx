import { useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlarmClock,
  Bell,
  BellOff,
  CheckCircle2,
  EyeOff,
  KeyRound,
  LogOut,
  Moon,
  Palette,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
} from 'lucide-react';
import { OperationType, auth, db, handleFirestoreError, makeSafeId } from '../lib/firebase';
import { usePersonalization } from '../lib/personalization';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  type NotificationPrefs,
  type PushCategoryKey,
  loadNotificationPrefs,
  saveNotificationPrefs,
  showServiceWorkerNotification,
  usePushNotifications,
} from '../hooks/usePushNotifications';
import type {
  AccentPreset,
  AnimationIntensity,
  NavSection,
  Profile,
  ProfileVisibility,
  WallpaperPreset,
} from '../types/ma2';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { WallpaperCustomizer } from '../components/WallpaperCustomizer';

interface SettingsViewProps {
  profile: Profile;
}

const PUSH_CATEGORY_LIST: Array<{ key: PushCategoryKey; label: string }> = [
  { key: 'private_message', label: 'New Private Messages' },
  { key: 'group_message', label: 'New Group Messages' },
  { key: 'incoming_call', label: 'Incoming Call Alerts' },
  { key: 'missed_voice_call', label: 'Missed Voice Calls' },
  { key: 'missed_video_call', label: 'Missed Video Calls' },
  { key: 'friend_request', label: 'Friend Requests' },
  { key: 'friend_accepted', label: 'Friend Request Accepted' },
  { key: 'group_invite', label: 'Group Invitations' },
  { key: 'group_announcement', label: 'Group Announcements' },
  { key: 'event_reminder', label: 'Event Reminders' },
  { key: 'mention', label: 'Mentions (@you)' },
  { key: 'admin_announcement', label: 'Admin Announcements' },
];

export function SettingsView({ profile }: SettingsViewProps) {
  const {
    theme,
    accentColor,
    animationIntensity,
    setTheme,
    setAccentColor,
    setAnimationIntensity,
  } = usePersonalization();

  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() =>
    loadNotificationPrefs(profile.uid),
  );
  const [visibility, setVisibility] = useState<ProfileVisibility>(profile.profileVisibility);
  const [showOnlineStatus, setShowOnlineStatus] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(`novachat_privacy_online_${profile.uid}`) !== 'false';
    } catch {
      return true;
    }
  });
  const [sendReadReceipts, setSendReadReceipts] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(`novachat_privacy_receipts_${profile.uid}`) !== 'false';
    } catch {
      return true;
    }
  });

  const pwa = usePWAInstall();
  const push = usePushNotifications(profile.uid);

  const [reminders, setReminders] = useState<
    Array<{ id: string; title: string; body: string; targetTab: string; remindAtMs: number; sent: boolean }>
  >([]);
  const [remTitle, setRemTitle] = useState('');
  const [remBody, setRemBody] = useState('');
  const [remTab, setRemTab] = useState<NavSection>('messages');
  const [remMinutes, setRemMinutes] = useState<number>(15);
  const [savingRem, setSavingRem] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const usesPasswordProvider = Boolean(
    auth.currentUser?.providerData.some((p) => p.providerId === 'password'),
  );

  // Sync saved notification preferences to server on open
  useEffect(() => {
    void saveNotificationPrefs(profile.uid, notifPrefs);
  }, [profile.uid]);

  useEffect(() => {
    const q = query(
      collection(db, 'personal_reminders'),
      where('uid', '==', profile.uid),
      limit(25),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map(
            (d) =>
              d.data() as {
                id: string;
                title: string;
                body: string;
                targetTab: string;
                remindAtMs: number;
                sent: boolean;
              },
          )
          .sort((a, b) => b.remindAtMs - a.remindAtMs);
        setReminders(list);
      },
      () => {},
    );
    return unsub;
  }, [profile.uid]);

  const updateNotifPrefs = (updater: (prev: NotificationPrefs) => NotificationPrefs) => {
    setNotifPrefs((prev) => {
      const next = updater(prev);
      void saveNotificationPrefs(profile.uid, next);
      return next;
    });
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setNotice('');
    try {
      const hasUpdate = await pwa.checkForUpdates();
      setNotice(
        hasUpdate
          ? 'An update is ready! Tap Update in the top banner to refresh.'
          : `NOVA CHAT v${pwa.appVersion} is up to date.`,
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = remTitle.trim().slice(0, 100);
    if (!cleanTitle) return;
    setSavingRem(true);
    setError('');
    setNotice('');

    const reminderId = makeSafeId('rem');
    const delayMs = Math.max(0, remMinutes) * 60 * 1000;
    const remindAtMs = Date.now() + delayMs;
    const cleanBody = remBody.trim().slice(0, 240);

    try {
      await setDoc(doc(db, 'personal_reminders', reminderId), {
        id: reminderId,
        uid: profile.uid,
        title: cleanTitle,
        body: cleanBody,
        targetTab: remTab,
        remindAtMs,
        sent: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const token = await auth.currentUser?.getIdToken();
      if (token) {
        await fetch('/api/push/reminder', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            id: reminderId,
            title: cleanTitle,
            body: cleanBody || 'Tap to open inside NOVA CHAT.',
            targetTab: remTab,
            delayMs,
          }),
        }).catch(() => {});
      }

      if (delayMs === 0 && push.permission === 'granted') {
        await showServiceWorkerNotification({
          title: `Reminder: ${cleanTitle}`,
          body: cleanBody || 'Tap to open inside NOVA CHAT.',
          tab: remTab,
          tag: `novachat-rem-${reminderId}`,
        });
      } else if (delayMs > 0 && delayMs <= 3600 * 1000) {
        window.setTimeout(() => {
          if (Notification.permission === 'granted') {
            void showServiceWorkerNotification({
              title: `Reminder: ${cleanTitle}`,
              body: cleanBody || 'Tap to open inside NOVA CHAT.',
              tab: remTab,
              tag: `novachat-rem-${reminderId}`,
            });
          }
          void updateDoc(doc(db, 'personal_reminders', reminderId), {
            sent: true,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }, delayMs);
      }

      setRemTitle('');
      setRemBody('');
      setNotice(
        remMinutes === 0
          ? 'Instant reminder triggered.'
          : `Personal reminder scheduled for ${remMinutes} minute(s) from now.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reminder.');
    } finally {
      setSavingRem(false);
    }
  };

  const handleDeleteReminder = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'personal_reminders', id));
    } catch {
      // Ignore cleanup errors
    }
  };

  const saveAllPreferences = async () => {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await saveNotificationPrefs(profile.uid, notifPrefs);
      try {
        window.localStorage.setItem(
          `novachat_privacy_online_${profile.uid}`,
          String(showOnlineStatus),
        );
        window.localStorage.setItem(
          `novachat_privacy_receipts_${profile.uid}`,
          String(sendReadReceipts),
        );
      } catch {
        // ignore
      }
      await updateDoc(doc(db, 'profiles', profile.uid), {
        notifyMessages: notifPrefs.enabled && (notifPrefs.categories.private_message || notifPrefs.categories.group_message),
        notifyAnnouncements: notifPrefs.enabled && (notifPrefs.categories.group_announcement || notifPrefs.categories.admin_announcement),
        notifyEvents: notifPrefs.enabled && notifPrefs.categories.event_reminder,
        notifyComments: notifPrefs.enabled && notifPrefs.categories.mention,
        profileVisibility: visibility,
        isOnline: showOnlineStatus,
        updatedAt: serverTimestamp(),
      });
      setNotice('NOVA CHAT notification and privacy preferences saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${profile.uid}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user || !user.email) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Password updated securely.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutAllDevices = async () => {
    setBusy(true);
    setError('');
    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        isOnline: false,
        lastActiveAt: serverTimestamp(),
        sessionRevokedBefore: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await signOut(auth);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${profile.uid}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        isOnline: false,
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore presence failure on sign out
    }
    await signOut(auth);
  };

  return (
    <div className="max-w-3xl space-y-6">
      {(notice || push.notice) && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice || push.notice}</span>
        </div>
      )}
      {(error || push.error) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-200">
          {error || push.error}
        </div>
      )}

      {/* Installable PWA & Real Web Push Dashboard */}
      <section className="ma2-glass rounded-3xl p-6 space-y-5 border border-blue-500/20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600/20 to-violet-600/20 border border-blue-500/30 flex items-center justify-center text-blue-500">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                NOVA CHAT App &amp; Web Push
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Direct PWA install without Play Store, VAPID push alerts &amp; updates
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 bg-slate-100/80 dark:bg-white/5 text-slate-700 dark:text-slate-300">
            v{pwa.appVersion}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 p-3.5 space-y-1">
            <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              PWA Mode
            </p>
            <p
              className={`text-sm font-semibold ${
                pwa.isInstalled
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-blue-600 dark:text-sky-400'
              }`}
            >
              {pwa.isInstalled
                ? 'Installed (Standalone)'
                : pwa.canInstallNative
                  ? 'Ready to Install'
                  : pwa.isIOS
                    ? 'iOS Add to Home'
                    : 'Web Browser'}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 p-3.5 space-y-1">
            <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Permission
            </p>
            <p
              className={`text-sm font-semibold capitalize ${
                push.permission === 'granted'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : push.permission === 'denied'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-300'
              }`}
            >
              {push.permission === 'default' ? 'Not Requested' : push.permission}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 p-3.5 space-y-1">
            <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Push Delivery
            </p>
            <p
              className={`text-sm font-semibold ${
                push.subscribed
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {push.subscribed
                ? `Active (${Math.max(1, push.backendDeviceCount)} device)`
                : push.vapidConfigured === false
                  ? 'Awaiting VAPID Keys'
                  : 'Not Subscribed'}
            </p>
          </div>
        </div>

        {push.vapidConfigured === false && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            <strong>Server VAPID setup required for background push:</strong> Configure{' '}
            <code className="font-mono">VAPID_PUBLIC_KEY</code> and{' '}
            <code className="font-mono">VAPID_PRIVATE_KEY</code> in server environment variables
            (generated via <code className="font-mono">npx web-push generate-vapid-keys</code>).
          </div>
        )}

        {push.isIOS && !push.isStandalone && (
          <div className="rounded-xl border border-blue-500/30 bg-blue-600/10 p-3 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
            <strong>iOS Home Screen Requirement:</strong> On iPhone/iPad, tap{' '}
            <strong>Share → Add to Home Screen</strong> first, then open the installed NOVA CHAT app
            for iOS 16.4+ Web Push support.
          </div>
        )}

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Note: Web Push delivers background alerts when supported by your OS/browser. Standard Web
          Push cannot guarantee native full-screen incoming call ringing if the browser or PWA has
          been force-closed by the OS.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <PWAInstallButton showInstalledStatus />

          {!push.subscribed ? (
            <button
              type="button"
              disabled={push.busy || push.permission === 'unsupported'}
              onClick={() => void push.enableNotifications()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold transition-all"
            >
              <Bell className="w-3.5 h-3.5" />
              {push.busy ? 'Enabling...' : 'Enable Push Alerts'}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={push.busy}
                onClick={() => void push.sendTestPush()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold transition-all"
              >
                <Send className="w-3.5 h-3.5" />
                Send Test Push
              </button>
              <button
                type="button"
                disabled={push.busy}
                onClick={() => void push.unsubscribeNotifications()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-200 text-xs font-medium transition-colors"
              >
                <BellOff className="w-3.5 h-3.5" />
                Unsubscribe
              </button>
            </>
          )}

          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdates()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
            Check for Updates
          </button>
        </div>

        {/* Registered Push Devices */}
        {push.devices.length > 0 && (
          <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Active Push Devices ({push.devices.length})
            </p>
            <div className="space-y-1.5">
              {push.devices.map((dev) => (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-white truncate">
                      {dev.deviceLabel} · <span className="font-mono text-[11px]">{dev.platform}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Updated {new Date(dev.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void push.removeDevice(dev.id)}
                    aria-label="Remove device"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Granular Notification Controls (12 Types + Sound + Vibration + Quiet Hours + Preview Privacy) */}
      <section className="ma2-glass rounded-3xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-blue-500" />
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Notification Controls
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fine-tune alerts, quiet hours, sound, vibration, and lock-screen privacy.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer">
            <span>All Alerts</span>
            <input
              type="checkbox"
              checked={notifPrefs.enabled}
              onChange={(e) =>
                updateNotifPrefs((p) => ({ ...p, enabled: e.target.checked }))
              }
              className="w-4 h-4 accent-blue-600"
            />
          </label>
        </div>

        {/* Sound, Vibration & Preview Privacy */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 flex items-center justify-between gap-2 text-xs cursor-pointer">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
              <Volume2 className="w-3.5 h-3.5 text-blue-500" />
              Sound
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.sound}
              onChange={(e) => updateNotifPrefs((p) => ({ ...p, sound: e.target.checked }))}
              className="w-4 h-4 accent-blue-600"
            />
          </label>

          <label className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 flex items-center justify-between gap-2 text-xs cursor-pointer">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
              <Smartphone className="w-3.5 h-3.5 text-violet-500" />
              Vibration
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.vibration}
              onChange={(e) => updateNotifPrefs((p) => ({ ...p, vibration: e.target.checked }))}
              className="w-4 h-4 accent-blue-600"
            />
          </label>

          <label className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 flex items-center justify-between gap-2 text-xs cursor-pointer">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
              <EyeOff className="w-3.5 h-3.5 text-sky-500" />
              Hide Previews
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.previewPrivacy}
              onChange={(e) =>
                updateNotifPrefs((p) => ({ ...p, previewPrivacy: e.target.checked }))
              }
              className="w-4 h-4 accent-blue-600"
            />
          </label>
        </div>

        {/* Quiet Hours */}
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 space-y-3">
          <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
            <span className="inline-flex items-center gap-2">
              <Moon className="w-3.5 h-3.5 text-violet-400" />
              Quiet Hours (mute non-call alerts during sleep hours)
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.quietHoursEnabled}
              onChange={(e) =>
                updateNotifPrefs((p) => ({ ...p, quietHoursEnabled: e.target.checked }))
              }
              className="w-4 h-4 accent-violet-600"
            />
          </label>
          {notifPrefs.quietHoursEnabled && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Start</label>
                <input
                  type="time"
                  value={notifPrefs.quietHoursStart}
                  onChange={(e) =>
                    updateNotifPrefs((p) => ({ ...p, quietHoursStart: e.target.value }))
                  }
                  className="w-full px-3 py-1.5 rounded-xl ma2-input text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">End</label>
                <input
                  type="time"
                  value={notifPrefs.quietHoursEnd}
                  onChange={(e) =>
                    updateNotifPrefs((p) => ({ ...p, quietHoursEnd: e.target.value }))
                  }
                  className="w-full px-3 py-1.5 rounded-xl ma2-input text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* 12 Notification Type Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 divide-y sm:divide-y-0 divide-slate-200 dark:divide-white/10">
          {PUSH_CATEGORY_LIST.map((item) => (
            <label
              key={item.key}
              className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-slate-700 dark:text-slate-200 cursor-pointer border-b border-slate-200/70 dark:border-white/[0.06]"
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                disabled={!notifPrefs.enabled}
                checked={notifPrefs.categories[item.key]}
                onChange={(e) =>
                  updateNotifPrefs((p) => ({
                    ...p,
                    categories: { ...p.categories, [item.key]: e.target.checked },
                  }))
                }
                className="w-4 h-4 accent-blue-600"
              />
            </label>
          ))}
        </div>

        {/* Privacy Controls */}
        <div className="pt-2 space-y-3 border-t border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Privacy &amp; Visibility
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 flex items-center justify-between gap-2 text-xs cursor-pointer">
              <span className="text-slate-700 dark:text-slate-200">Show Online &amp; Last Seen</span>
              <input
                type="checkbox"
                checked={showOnlineStatus}
                onChange={(e) => setShowOnlineStatus(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
            </label>

            <label className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 flex items-center justify-between gap-2 text-xs cursor-pointer">
              <span className="text-slate-700 dark:text-slate-200">Send Read Receipts</span>
              <input
                type="checkbox"
                checked={sendReadReceipts}
                onChange={(e) => setSendReadReceipts(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
            </label>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setVisibility('circle')}
              className={`flex-1 py-2 rounded-xl border text-xs font-medium ${
                visibility === 'circle'
                  ? 'bg-blue-600/20 border-blue-500/40 text-slate-900 dark:text-white'
                  : 'bg-slate-100/70 dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              Show Bio to Friends
            </button>
            <button
              type="button"
              onClick={() => setVisibility('minimal')}
              className={`flex-1 py-2 rounded-xl border text-xs font-medium ${
                visibility === 'minimal'
                  ? 'bg-blue-600/20 border-blue-500/40 text-slate-900 dark:text-white'
                  : 'bg-slate-100/70 dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              Minimal Bio Mode
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void saveAllPreferences()}
          disabled={busy}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-xs font-semibold shadow-md"
        >
          Save Notification &amp; Privacy Settings
        </button>
      </section>

      {/* Theme, Accent & Chat Wallpaper */}
      <section className="ma2-glass rounded-3xl p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-blue-500" />
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            NOVA CHAT Appearance
          </h2>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
            Theme Mode
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                { id: 'dark', label: 'Midnight Dark' },
                { id: 'light', label: 'Daylight Crisp' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 ${
                  theme === t.id
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white border-transparent'
                    : 'border-slate-300 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 text-slate-700 dark:text-slate-300'
                }`}
              >
                {t.id === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
            Accent Color
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                { id: 'sapphire', label: 'Nova Blue', dot: 'bg-blue-500' },
                { id: 'violet', label: 'Cosmic Violet', dot: 'bg-violet-500' },
                { id: 'silver', label: 'Polar Silver', dot: 'bg-slate-400' },
                { id: 'emerald', label: 'Aurora Mint', dot: 'bg-emerald-500' },
              ] as Array<{ id: AccentPreset; label: string; dot: string }>
            ).map((ac) => (
              <button
                key={ac.id}
                type="button"
                onClick={() => setAccentColor(ac.id)}
                className={`py-2.5 px-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                  accentColor === ac.id
                    ? 'border-blue-500 bg-blue-600/15 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 text-slate-600 dark:text-slate-300'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${ac.dot}`} />
                {ac.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-white/10">
          <WallpaperCustomizer />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-violet-500" />
            Motion Intensity
          </label>
          <div className="flex gap-1.5">
            {(['full', 'subtle', 'reduced'] as AnimationIntensity[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setAnimationIntensity(lvl)}
                className={`flex-1 py-2 rounded-xl border text-xs font-medium capitalize ${
                  animationIntensity === lvl
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 text-slate-600 dark:text-slate-300'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Personal Push Reminders */}
      <section className="ma2-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <AlarmClock className="w-4 h-4 text-violet-500" />
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Personal Push Reminders
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Schedule a push reminder that opens directly to your chosen NOVA CHAT screen.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateReminder} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            required
            maxLength={100}
            value={remTitle}
            onChange={(e) => setRemTitle(e.target.value)}
            placeholder="Reminder title (e.g. Join group call)"
            className="px-3.5 py-2.5 rounded-xl ma2-input text-xs focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            maxLength={240}
            value={remBody}
            onChange={(e) => setRemBody(e.target.value)}
            placeholder="Optional note..."
            className="px-3.5 py-2.5 rounded-xl ma2-input text-xs focus:outline-none focus:border-blue-500"
          />
          <select
            value={remTab}
            onChange={(e) => setRemTab(e.target.value as NavSection)}
            aria-label="Reminder target screen"
            className="px-3.5 py-2.5 rounded-xl ma2-input text-xs"
          >
            <option value="messages">Open Chats</option>
            <option value="connect">Open Calls</option>
            <option value="stories">Open Stories</option>
            <option value="friends">Open Friends</option>
            <option value="rooms">Open NOVA Rooms</option>
          </select>
          <div className="flex gap-2">
            <select
              value={remMinutes}
              onChange={(e) => setRemMinutes(Number(e.target.value))}
              aria-label="Reminder timing"
              className="flex-1 px-3.5 py-2.5 rounded-xl ma2-input text-xs"
            >
              <option value={0}>Send Now</option>
              <option value={1}>In 1 minute</option>
              <option value={15}>In 15 minutes</option>
              <option value={60}>In 1 hour</option>
              <option value={180}>In 3 hours</option>
            </select>
            <button
              type="submit"
              disabled={savingRem || !remTitle.trim()}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
            >
              {savingRem ? 'Saving...' : 'Schedule'}
            </button>
          </div>
        </form>

        {reminders.length > 0 && (
          <div className="space-y-2 pt-1">
            {reminders.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate">{r.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {new Date(r.remindAtMs).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · Opens {r.targetTab}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteReminder(r.id)}
                  aria-label="Delete reminder"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Password & Session Security */}
      <section className="ma2-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-500" />
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Account Security
          </h2>
        </div>

        {usesPasswordProvider ? (
          <form onSubmit={handlePasswordChange} className="space-y-3">
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (minimum 8 characters)"
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
            >
              Update Password
            </button>
          </form>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Your NOVA CHAT account uses Google Sign-In. Manage password and 2FA settings through your
            Google Account.
          </p>
        )}

        <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <LogOut className="w-4 h-4" />
            Log Out This Device
          </button>

          <button
            type="button"
            onClick={() => void handleLogoutAllDevices()}
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-700 dark:text-rose-200"
          >
            <ShieldAlert className="w-4 h-4" />
            Log Out All Devices
          </button>
        </div>
      </section>
    </div>
  );
}
