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
  KeyRound,
  LogOut,
  MousePointer2,
  Palette,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { OperationType, auth, db, handleFirestoreError, makeSafeId } from '../lib/firebase';
import { usePersonalization } from '../lib/personalization';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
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

interface SettingsViewProps {
  profile: Profile;
}

export function SettingsView({ profile }: SettingsViewProps) {
  const {
    theme,
    accentColor,
    wallpaper,
    animationIntensity,
    customCursor,
    setTheme,
    setAccentColor,
    setWallpaper,
    setAnimationIntensity,
    setCustomCursor,
  } = usePersonalization();

  const [notifyMessages, setNotifyMessages] = useState(profile.notifyMessages);
  const [notifyAnnouncements, setNotifyAnnouncements] = useState(profile.notifyAnnouncements);
  const [notifyEvents, setNotifyEvents] = useState(profile.notifyEvents);
  const [notifyComments, setNotifyComments] = useState(profile.notifyComments);
  const [visibility, setVisibility] = useState<ProfileVisibility>(profile.profileVisibility);

  const pwa = usePWAInstall();
  const push = usePushNotifications(profile.uid);

  const [reminders, setReminders] = useState<
    Array<{ id: string; title: string; body: string; targetTab: string; remindAtMs: number; sent: boolean }>
  >([]);
  const [remTitle, setRemTitle] = useState('');
  const [remBody, setRemBody] = useState('');
  const [remTab, setRemTab] = useState<NavSection>('universe');
  const [remMinutes, setRemMinutes] = useState<number>(15);
  const [savingRem, setSavingRem] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const usesPasswordProvider = Boolean(
    auth.currentUser?.providerData.some((p) => p.providerId === 'password'),
  );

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
            body: cleanBody || 'Tap to open inside MA².',
            targetTab: remTab,
            delayMs,
          }),
        }).catch(() => {});
      }

      if (delayMs === 0 && push.permission === 'granted') {
        await showServiceWorkerNotification({
          title: `Reminder: ${cleanTitle}`,
          body: cleanBody || 'Tap to open inside MA².',
          tab: remTab,
          tag: `ma2-rem-${reminderId}`,
        });
      } else if (delayMs > 0 && delayMs <= 3600 * 1000) {
        window.setTimeout(() => {
          if (Notification.permission === 'granted') {
            void showServiceWorkerNotification({
              title: `Reminder: ${cleanTitle}`,
              body: cleanBody || 'Tap to open inside MA².',
              tab: remTab,
              tag: `ma2-rem-${reminderId}`,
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

  const savePreferences = async () => {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        notifyMessages,
        notifyAnnouncements,
        notifyEvents,
        notifyComments,
        profileVisibility: visibility,
        updatedAt: serverTimestamp(),
      });
      setNotice('Notification and privacy preferences saved.');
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

      {/* Installation & Push Status Dashboard */}
      <section className="ma2-glass rounded-3xl p-6 space-y-5 border border-blue-500/20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600/20 to-violet-600/20 border border-blue-500/30 flex items-center justify-center text-blue-500">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                MA² App Installation &amp; Push Dashboard
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Standalone PWA status, VAPID push subscription, and device diagnostics
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 bg-slate-100/80 dark:bg-white/5 text-slate-700 dark:text-slate-300">
            App v{pwa.appVersion}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 p-3.5 space-y-1">
            <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              App Installation
            </p>
            <p
              className={`text-sm font-semibold ${
                pwa.isInstalled
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-blue-600 dark:text-blue-300'
              }`}
            >
              {pwa.isInstalled
                ? 'Installed (Standalone)'
                : pwa.canInstallNative
                  ? 'Ready for 1-Tap Install'
                  : pwa.isIOS
                    ? 'iOS Safari Add to Home'
                    : 'Web Browser Mode'}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 p-3.5 space-y-1">
            <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Notification Permission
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
              Push Subscription
            </p>
            <p
              className={`text-sm font-semibold ${
                push.subscribed
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {push.subscribed
                ? `Subscribed (${Math.max(1, push.backendDeviceCount)} device)`
                : push.vapidConfigured === false
                  ? 'Awaiting Server VAPID Keys'
                  : 'Not Subscribed'}
            </p>
          </div>
        </div>

        {push.vapidConfigured === false && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            <strong>Backend Web Push setup needed:</strong> Add{' '}
            <code className="font-mono">VAPID_PUBLIC_KEY</code> and{' '}
            <code className="font-mono">VAPID_PRIVATE_KEY</code> in AI Studio Secrets (generated via{' '}
            <code className="font-mono">npx web-push generate-vapid-keys</code>) to enable background
            push delivery while MA² is closed.
          </div>
        )}

        {push.isIOS && !push.isStandalone && (
          <div className="rounded-xl border border-blue-500/30 bg-blue-600/10 p-3 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
            <strong>iPhone / iPad Push Requirement:</strong> On iOS Safari, tap{' '}
            <strong>Share → Add to Home Screen</strong> first, then open MA² from your Home Screen
            to enable Web Push notifications (iOS 16.4+).
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <PWAInstallButton showInstalledStatus />

          {!push.subscribed ? (
            <button
              type="button"
              disabled={push.busy || push.permission === 'unsupported'}
              onClick={() => void push.enableNotifications()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              {push.busy ? 'Enabling...' : 'Enable Notifications'}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={push.busy}
                onClick={() => void push.sendTestPush()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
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
                Unsubscribe Push
              </button>
            </>
          )}
        </div>
      </section>

      {/* Personalization Suite (§16) */}
      <section className="ma2-glass rounded-3xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-blue-500" />
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              MA² Personalization Studio
            </h2>
          </div>
        </div>

        {/* Light / Dark Theme */}
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
            Interface Theme
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                { id: 'dark', label: 'Obsidian Dark' },
                { id: 'light', label: 'Silver Light' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`py-2.5 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 ${
                  theme === t.id
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Accent Color */}
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
            Accent Lighting
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                { id: 'sapphire', label: 'Electric Blue', dot: 'bg-blue-500' },
                { id: 'violet', label: 'Neon Violet', dot: 'bg-violet-500' },
                { id: 'silver', label: 'Metallic Silver', dot: 'bg-slate-400' },
                { id: 'emerald', label: 'Cyber Mint', dot: 'bg-emerald-500' },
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

        {/* Dynamic Wallpaper */}
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
            Dynamic Wallpaper
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                { id: 'nebula', label: 'Particle Nebula' },
                { id: 'aurora', label: 'Dual Aurora' },
                { id: 'grid', label: 'Cyber Matrix' },
                { id: 'minimal', label: 'Clean Studio' },
              ] as Array<{ id: WallpaperPreset; label: string }>
            ).map((wp) => (
              <button
                key={wp.id}
                type="button"
                onClick={() => setWallpaper(wp.id)}
                className={`py-2 px-3 rounded-xl border text-xs font-medium ${
                  wallpaper === wp.id
                    ? 'border-blue-500 bg-blue-600/15 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 text-slate-600 dark:text-slate-300'
                }`}
              >
                {wp.label}
              </button>
            ))}
          </div>
        </div>

        {/* Animation Intensity + Custom Cursor */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-violet-500" />
              Animation Intensity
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

          <div className="flex items-end">
            <label className="w-full py-2 px-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <MousePointer2 className="w-3.5 h-3.5 text-blue-500" />
                Desktop MA² Cursor Aura
              </span>
              <input
                type="checkbox"
                checked={customCursor}
                onChange={(e) => setCustomCursor(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Notification & Privacy Preferences */}
      <section className="ma2-glass rounded-3xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Notifications &amp; Privacy
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Control circle alerts, personal push reminders, and directory visibility.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-white/10">
          {(
            [
              { label: 'New Messages', checked: notifyMessages, set: setNotifyMessages },
              {
                label: 'Circle Announcements',
                checked: notifyAnnouncements,
                set: setNotifyAnnouncements,
              },
              { label: 'Event Invitations', checked: notifyEvents, set: setNotifyEvents },
              { label: 'Comments on Memories', checked: notifyComments, set: setNotifyComments },
            ] as const
          ).map((item) => (
            <label
              key={item.label}
              className="py-3 flex items-center justify-between gap-4 text-sm text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => item.set(e.target.checked)}
                className="w-4 h-4 accent-blue-500"
              />
            </label>
          ))}
        </div>

        <div className="pt-2">
          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-2">
            Directory Bio Visibility
          </label>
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
              Show Bio to Circle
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
              Minimal Mode
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={savePreferences}
          disabled={busy}
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
        >
          Save Notification &amp; Privacy Settings
        </button>
      </section>

      {/* Personal Reminders */}
      <section className="ma2-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <AlarmClock className="w-4 h-4 text-violet-500" />
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Personal Push Reminders
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Schedule a personal reminder alert that opens directly to your chosen MA² screen.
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
            placeholder="Reminder title (e.g. Join study sprint)"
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
            <option value="universe">Open MA² Universe</option>
            <option value="messages">Open Chat 2.0</option>
            <option value="connect">Open MA² Connect</option>
            <option value="events">Open Events &amp; Polls</option>
            <option value="announcements">Open Announcements</option>
            <option value="study">Open Study Zone</option>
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
              className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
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

      {/* Password Security */}
      <section className="ma2-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-500" />
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Password Security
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
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
            >
              Update Password
            </button>
          </form>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Your account is authenticated via Google Sign-In. Manage your password directly through
            your Google Account security settings.
          </p>
        )}
      </section>

      {/* Session Controls */}
      <section className="ma2-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-violet-500" />
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Session Management
          </h2>
        </div>
        <div className="flex flex-wrap gap-3">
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
            <LogOut className="w-4 h-4" />
            Log Out From All Devices
          </button>
        </div>
      </section>
    </div>
  );
}
