import { useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  signOut,
  updatePassword,
} from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Bell,
  CheckCircle2,
  KeyRound,
  LogOut,
  MousePointer2,
  Palette,
  ShieldAlert,
  Sparkles,
  Sun,
} from 'lucide-react';
import { OperationType, auth, db, handleFirestoreError } from '../lib/firebase';
import { usePersonalization } from '../lib/personalization';
import type {
  AccentPreset,
  AnimationIntensity,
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

  const [browserPushState, setBrowserPushState] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const usesPasswordProvider = Boolean(
    auth.currentUser?.providerData.some((p) => p.providerId === 'password'),
  );

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setBrowserPushState('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPushState(perm);
    if (perm === 'granted') {
      setNotice('Browser alerts enabled! Live MA² notifications will also alert your device.');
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
      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Personalization Suite (§16) */}
      <section className="ma2-glass rounded-3xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-blue-500" />
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              MA² Personalization Studio
            </h2>
          </div>
          <PWAInstallButton showInstalledStatus />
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
              Control circle alerts, browser notifications, and directory visibility.
            </p>
          </div>

          {browserPushState !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void requestBrowserNotifications()}
              disabled={browserPushState === 'granted'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium whitespace-nowrap ${
                browserPushState === 'granted'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-800 dark:text-slate-200'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              {browserPushState === 'granted' ? 'Browser Alerts Active' : 'Enable Browser Alerts'}
            </button>
          )}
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
