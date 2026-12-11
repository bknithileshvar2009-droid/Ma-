import { useCallback, useEffect, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
  UserPlus,
  Wrench,
} from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  isBootstrappedAdminEmail,
} from '../lib/firebase';
import { uploadPrivateMedia } from '../lib/media';
import { usePersonalization } from '../lib/personalization';
import type { PlatformSettings, Profile } from '../types/ma2';
import { BrandMark } from './BrandMark';
import { MemberAvatar } from './MemberAvatar';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  firebaseUser: User | null;
  profile: Profile | null;
  authLoading: boolean;
  profileLoading: boolean;
  settings?: PlatformSettings | null;
  maintenanceBlocked?: boolean;
  onProfileCreated: () => void;
}

type AuthTab = 'signin' | 'register' | 'reset';

const DRAFT_KEY_PREFIX = 'ma2_signup_draft_';

function isPermissionDenied(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code || '';
  const msg = (err as { message?: string }).message || '';
  return (
    code.includes('permission-denied') ||
    msg.toLowerCase().includes('missing or insufficient permissions')
  );
}

export function AuthGate({
  firebaseUser,
  profile,
  authLoading,
  profileLoading,
  settings,
  maintenanceBlocked = false,
  onProfileCreated,
}: AuthGateProps) {
  const { theme, setTheme } = usePersonalization();
  const [tab, setTab] = useState<AuthTab>('signin');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [onboardingAvatar, setOnboardingAvatar] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [busy, setBusy] = useState(false);
  const [autoProvisioning, setAutoProvisioning] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [suggestSignup, setSuggestSignup] = useState(false);
  const autoTriedUidRef = useRef<string | null>(null);

  const normalizeUsername = useCallback(
    (val: string) => val.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''),
    [],
  );

  const deriveSafeUsername = useCallback(
    (raw: string, uid: string) => {
      let clean = normalizeUsername(raw);
      if (clean.length < 3) {
        clean = `nova_${clean}${uid.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)}`;
      }
      return clean.slice(0, 24);
    },
    [normalizeUsername],
  );

  useEffect(() => {
    if (!firebaseUser) {
      autoTriedUidRef.current = null;
      return;
    }
    let draft: { username?: string; displayName?: string } = {};
    try {
      const raw = sessionStorage.getItem(`${DRAFT_KEY_PREFIX}${firebaseUser.uid}`);
      if (raw) draft = JSON.parse(raw) as { username?: string; displayName?: string };
    } catch {
      // ignore storage errors
    }

    if (!displayName) {
      if (draft.displayName) {
        setDisplayName(draft.displayName);
      } else if (firebaseUser.displayName) {
        setDisplayName(firebaseUser.displayName);
      } else if (firebaseUser.email) {
        setDisplayName(firebaseUser.email.split('@')[0]);
      }
    }
    if (!username) {
      if (draft.username) {
        setUsername(deriveSafeUsername(draft.username, firebaseUser.uid));
      } else if (firebaseUser.email) {
        setUsername(deriveSafeUsername(firebaseUser.email.split('@')[0], firebaseUser.uid));
      } else {
        setUsername(deriveSafeUsername('', firebaseUser.uid));
      }
    }
    if (!onboardingAvatar && firebaseUser.photoURL) {
      setOnboardingAvatar(firebaseUser.photoURL);
    }
  }, [firebaseUser, displayName, username, onboardingAvatar, deriveSafeUsername]);

  const isFounder =
    Boolean(firebaseUser?.emailVerified) &&
    isBootstrappedAdminEmail(firebaseUser?.email);

  const handleSignInEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSuggestSignup(false);
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials'
      ) {
        setError('Incorrect email or password, or no account exists yet.');
        setSuggestSignup(true);
      } else if (code === 'auth/wrong-password') {
        setError('Incorrect password. Try again or use Reset to recover access.');
      } else if (code === 'auth/too-many-requests') {
        setError('Too many attempts. Please wait a moment and try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setSuggestSignup(false);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in was cancelled.');
      } else if (code === 'auth/popup-blocked') {
        setError('Pop-up was blocked by your browser. Please allow pop-ups and try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignUpEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSuggestSignup(false);

    const cleanUsername = normalizeUsername(username);
    if (cleanUsername.length < 3 || cleanUsername.length > 24) {
      setError('Username must be 3–24 characters using letters, numbers, or underscores.');
      return;
    }
    if (displayName.trim().length < 2) {
      setError('Please enter your display name.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      try {
        sessionStorage.setItem(
          `${DRAFT_KEY_PREFIX}${cred.user.uid}`,
          JSON.stringify({
            username: cleanUsername,
            displayName: displayName.trim().slice(0, 64),
          }),
        );
      } catch {
        // ignore storage errors
      }
      await sendEmailVerification(cred.user);
      setNotice('Verification link sent! Open your inbox to verify your email and enter NOVA CHAT.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setError('An account with this email already exists. Switch to Sign In.');
        setTab('signin');
      } else if (code === 'auth/weak-password') {
        setError('Please choose a stronger password (at least 6 characters).');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to create account.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('Password reset link sent. Check your inbox and spam folder.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await sendEmailVerification(firebaseUser);
      setNotice('Verification link resent. Please check your inbox.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend verification email.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    setError('');
    try {
      await reload(firebaseUser);
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
        window.location.reload();
      } else {
        setError('Email is not verified yet. Click the link in your inbox, then tap again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh verification status.');
    } finally {
      setBusy(false);
    }
  };

  // Auto-detect email verification when user switches back from their inbox
  useEffect(() => {
    if (!firebaseUser || firebaseUser.emailVerified) return;
    const checkOnReturn = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        await reload(firebaseUser);
        if (auth.currentUser?.emailVerified) {
          await auth.currentUser.getIdToken(true);
          window.location.reload();
        }
      } catch {
        // ignore transient refresh errors
      }
    };
    window.addEventListener('focus', checkOnReturn);
    document.addEventListener('visibilitychange', checkOnReturn);
    return () => {
      window.removeEventListener('focus', checkOnReturn);
      document.removeEventListener('visibilitychange', checkOnReturn);
    };
  }, [firebaseUser]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser) return;
    setUploadingAvatar(true);
    setError('');
    try {
      const uploaded = await uploadPrivateMedia(file, 'avatars', firebaseUser.uid);
      if (uploaded.mediaType !== 'image') {
        throw new Error('Please choose an image file.');
      }
      setOnboardingAvatar(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const provisionAccountProfile = useCallback(
    async ({
      user,
      rawUsername,
      rawDisplayName,
      rawBio,
      avatarUrl,
      allowAutoSuffix,
    }: {
      user: User;
      rawUsername: string;
      rawDisplayName: string;
      rawBio: string;
      avatarUrl: string;
      allowAutoSuffix: boolean;
    }): Promise<void> => {
      // Force-refresh ID token so Firestore rules see email_verified == true immediately
      await user.getIdToken(true);

      let cleanUsername = normalizeUsername(rawUsername);
      if (cleanUsername.length < 3 || cleanUsername.length > 24) {
        if (!allowAutoSuffix) {
          throw new Error(
            'Username must be 3–24 characters using letters, numbers, or underscores.',
          );
        }
        cleanUsername = deriveSafeUsername(rawUsername, user.uid);
      }

      const cleanName = rawDisplayName.trim().slice(0, 64) || cleanUsername;
      if (cleanName.length < 2) {
        throw new Error('Display name must be at least 2 characters.');
      }

      // Check username availability (and pick a unique suffix automatically during 1-tap auto-setup)
      let usernameRef = doc(db, 'usernames', cleanUsername);
      let existingUsername = await getDoc(usernameRef);
      let shouldCreateUsername = true;

      if (existingUsername.exists()) {
        const owner = (existingUsername.data() as { uid?: string }).uid;
        if (owner === user.uid) {
          shouldCreateUsername = false;
        } else if (allowAutoSuffix) {
          const suffix = user.uid.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
          cleanUsername = `${cleanUsername.slice(0, 18)}_${suffix}`;
          usernameRef = doc(db, 'usernames', cleanUsername);
          existingUsername = await getDoc(usernameRef);
          if (existingUsername.exists()) {
            const owner2 = (existingUsername.data() as { uid?: string }).uid;
            if (owner2 === user.uid) {
              shouldCreateUsername = false;
            } else {
              throw new Error(`@${cleanUsername} is already taken. Choose a custom handle below.`);
            }
          }
        } else {
          throw new Error(`@${cleanUsername} is already taken. Try adding a number or underscore.`);
        }
      }

      const existingMembership = await getDoc(doc(db, 'memberships', user.uid)).catch(() => null);
      const shouldCreateMembership = !existingMembership?.exists();
      const founderAccount =
        Boolean(user.emailVerified) && isBootstrappedAdminEmail(user.email);

      const commitBatch = async (memberStatus: 'approved' | 'pending') => {
        const now = serverTimestamp();
        const role = founderAccount ? 'admin' : 'member';
        const status = founderAccount ? 'approved' : memberStatus;
        const code = founderAccount ? 'FOUNDER' : 'PUBLIC';

        const batch = writeBatch(db);
        batch.set(doc(db, 'profiles', user.uid), {
          uid: user.uid,
          username: cleanUsername,
          displayName: cleanName,
          bio: rawBio.trim().slice(0, 300),
          avatarUrl: avatarUrl || user.photoURL || '',
          coverUrl: '',
          role,
          status,
          inviteCode: code,
          isOnline: true,
          lastActiveAt: now,
          joinedAt: now,
          profileVisibility: 'circle',
          notifyMessages: true,
          notifyAnnouncements: true,
          notifyEvents: true,
          notifyComments: true,
          customBadge: '',
          blockedUids: [],
          themePreference: theme,
          accentColor: 'sapphire',
          wallpaper: 'nebula',
          animationIntensity: 'full',
          customCursor: true,
          createdAt: now,
          updatedAt: now,
        });

        if (shouldCreateMembership) {
          batch.set(doc(db, 'memberships', user.uid), {
            uid: user.uid,
            username: cleanUsername,
            displayName: cleanName,
            status,
            role,
            inviteCode: code,
            reviewedBy: founderAccount ? user.uid : '',
            createdAt: now,
            updatedAt: now,
          });
        }

        if (shouldCreateUsername) {
          batch.set(usernameRef, {
            uid: user.uid,
            username: cleanUsername,
            createdAt: now,
          });
        }

        if (founderAccount) {
          const existingAdmin = await getDoc(doc(db, 'admins', user.uid)).catch(() => null);
          if (!existingAdmin?.exists()) {
            batch.set(doc(db, 'admins', user.uid), {
              uid: user.uid,
              grantedBy: user.uid,
              createdAt: now,
            });
          }
        }

        await batch.commit();
      };

      try {
        await commitBatch('approved');
      } catch (firstErr) {
        if (!founderAccount && isPermissionDenied(firstErr)) {
          await commitBatch('pending');
        } else {
          throw firstErr;
        }
      }

      try {
        sessionStorage.removeItem(`${DRAFT_KEY_PREFIX}${user.uid}`);
      } catch {
        // ignore
      }

      onProfileCreated();
    },
    [deriveSafeUsername, normalizeUsername, onProfileCreated, theme],
  );

  // Instant zero-friction onboarding for new verified sign-ins (Google or Email) so new users enter MA² directly
  useEffect(() => {
    if (
      authLoading ||
      profileLoading ||
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      profile ||
      maintenanceBlocked
    ) {
      return;
    }
    if (autoTriedUidRef.current === firebaseUser.uid) return;
    autoTriedUidRef.current = firebaseUser.uid;

    let cancelled = false;
    const runAutoSetup = async () => {
      setAutoProvisioning(true);
      setError('');
      try {
        let draft: { username?: string; displayName?: string } = {};
        try {
          const raw = sessionStorage.getItem(`${DRAFT_KEY_PREFIX}${firebaseUser.uid}`);
          if (raw) draft = JSON.parse(raw) as { username?: string; displayName?: string };
        } catch {
          // ignore
        }

        const fallbackName =
          draft.displayName ||
          firebaseUser.displayName ||
          firebaseUser.email?.split('@')[0] ||
          'NOVA Member';
        const fallbackUsername =
          draft.username ||
          firebaseUser.email?.split('@')[0] ||
          firebaseUser.displayName ||
          `member_${firebaseUser.uid.slice(0, 6)}`;

        await provisionAccountProfile({
          user: firebaseUser,
          rawUsername: fallbackUsername,
          rawDisplayName: fallbackName,
          rawBio: '',
          avatarUrl: firebaseUser.photoURL || '',
          allowAutoSuffix: true,
        });
      } catch (err) {
        if (!cancelled) {
          console.error('Auto profile setup fell back to manual form:', err);
          if (isPermissionDenied(err)) {
            setError(
              'Could not complete automatic setup due to permissions. Tap Enter NOVA CHAT below to retry.',
            );
          } else {
            setError(err instanceof Error ? err.message : 'Finish setting up your profile below.');
          }
        }
      } finally {
        if (!cancelled) {
          setAutoProvisioning(false);
        }
      }
    };

    void runAutoSetup();
    return () => {
      cancelled = true;
    };
  }, [
    authLoading,
    profileLoading,
    firebaseUser,
    profile,
    maintenanceBlocked,
    provisionAccountProfile,
  ]);

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.emailVerified) return;

    setBusy(true);
    setError('');

    try {
      await provisionAccountProfile({
        user: firebaseUser,
        rawUsername: username,
        rawDisplayName: displayName,
        rawBio: bio,
        avatarUrl: onboardingAvatar,
        allowAutoSuffix: false,
      });
    } catch (err) {
      if (isPermissionDenied(err)) {
        console.error('Profile creation permission error:', err);
        setError(
          'Permission denied while creating your profile. Please sign out and sign in again, or try a different username.',
        );
        try {
          handleFirestoreError(err, OperationType.WRITE, `profiles/${firebaseUser.uid}`);
        } catch {
          // Error already surfaced cleanly in the UI banner above
        }
      } else {
        setError(err instanceof Error ? err.message : 'Could not create your profile.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (authLoading || profileLoading || autoProvisioning) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 gap-4 bg-[#F4F7FC] dark:bg-[#060913]">
        <BrandMark size="md" variant="lockup" animated3d />
        <p className="text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400">
          {autoProvisioning ? 'Signing you into NOVA CHAT...' : 'Opening NOVA CHAT...'}
        </p>
      </div>
    );
  }

  // Maintenance mode gate
  if (maintenanceBlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#F4F7FC] dark:bg-[#060913]">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#0D1324]/90 backdrop-blur-xl p-8 text-center space-y-5 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-600 dark:text-amber-400">
            <Wrench className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Scheduled Maintenance
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              NOVA CHAT is undergoing a brief update and will be back shortly.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Case 1: Signed in via Email/Password, awaiting email verification
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0D1322]/95 backdrop-blur-xl p-7 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex items-center justify-between">
            <BrandMark size="sm" animated3d />
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>

          <div className="space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-blue-600/10 border border-blue-500/25 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Mail className="w-5 h-5" />
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Verify your email
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              We sent a quick verification link to{' '}
              <span className="font-medium text-slate-900 dark:text-white">
                {firebaseUser.email}
              </span>
              . Confirm it to unlock your account right away.
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheckVerified()}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              I&apos;ve Verified — Continue
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResendVerification()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-transparent hover:bg-slate-100 dark:hover:bg-white/5 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors"
            >
              Resend Verification Email
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: Verified user with no profile yet — instant 1-step public profile setup
  if (firebaseUser && firebaseUser.emailVerified && !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0D1322]/95 backdrop-blur-xl p-7 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex items-center justify-between">
            <BrandMark size="sm" animated3d />
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Switch account
            </button>
          </div>

          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Set up your profile
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Pick a handle and name so friends can find and message you immediately.
            </p>
          </div>

          <form onSubmit={handleCompleteProfile} className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <MemberAvatar
                  src={onboardingAvatar}
                  name={displayName || firebaseUser.email || 'MA2'}
                  size="lg"
                />
                <label
                  title="Upload profile picture"
                  className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center cursor-pointer border-2 border-white dark:border-[#0D1322] shadow"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                <p className="font-medium text-slate-900 dark:text-white">
                  {uploadingAvatar ? 'Uploading photo...' : 'Profile photo (optional)'}
                </p>
                <p>You can update your photo or bio anytime in Profile.</p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={64}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Username
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">
                  @
                </span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  value={username}
                  onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                  placeholder="your_handle"
                  className="w-full pl-8 pr-3.5 py-2.5 rounded-xl ma2-input text-sm font-mono focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Short Bio (optional)
              </label>
              <input
                type="text"
                maxLength={140}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Say hello..."
                className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || uploadingAvatar}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-600/25"
            >
              <span>{busy ? 'Creating Account...' : 'Enter NOVA CHAT'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Case 3: Suspended / rejected account
  if (profile && (profile.status === 'suspended' || profile.status === 'rejected')) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-rose-500/30 bg-white/95 dark:bg-[#0D1322]/95 backdrop-blur-xl p-8 text-center space-y-5 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-600 dark:text-rose-400">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Account Restricted
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              This account is currently {profile.status}. Sign in with another account if needed.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Case 4: Public Landing & Direct Auth
  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7FC] dark:bg-[#060913] relative overflow-x-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_15%_15%,rgba(59,130,246,0.14),transparent_42%),radial-gradient(circle_at_85%_80%,rgba(124,58,237,0.16),transparent_45%)]"
      />
      {/* Minimal Top Utility Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
        <BrandMark size="xs" showWordmark animated3d />
        <div className="flex items-center gap-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-blue-600" />
            )}
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-5 sm:px-8 py-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Editorial Left Column */}
          <div className="lg:col-span-6 space-y-6 text-center lg:text-left">
            <div className="flex justify-center lg:justify-start">
              <BrandMark size="lg" variant="lockup" animated3d />
            </div>
            <div className="space-y-3">
              <p className="text-xs font-mono uppercase tracking-[0.2em] text-blue-600 dark:text-sky-400">
                NOVA CHAT · Private Messaging Platform
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]">
                Direct chat, HD calls &amp; stories — effortlessly fast.
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-400 max-w-md mx-auto lg:mx-0 leading-relaxed">
                Message friends, share 24-hour stories, join NOVA Rooms, and connect with live
                WebRTC voice and video calls from any installed device.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-white/10 max-w-md mx-auto lg:mx-0 text-left">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Installable PWA</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Direct browser install
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">HD Calls</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Live WebRTC audio &amp; video
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Web Push</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Instant message alerts
                </p>
              </div>
            </div>
          </div>

          {/* Auth Card */}
          <div className="lg:col-span-6 w-full max-w-md mx-auto">
            <div className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/95 dark:bg-[#0D1324]/95 backdrop-blur-xl p-6 sm:p-8 shadow-2xl shadow-slate-900/10 dark:shadow-black/60 space-y-5">
              {/* Primary 1-Tap Google Sign-In */}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-white/[0.06] hover:bg-slate-50 dark:hover:bg-white/10 text-slate-900 dark:text-white text-sm font-semibold flex items-center justify-center gap-3 transition-colors shadow-sm"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  or with email
                </span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
              </div>

              {/* Clean Segmented Mode Switcher */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200/80 dark:border-white/10">
                {(
                  [
                    { id: 'signin', label: 'Sign In' },
                    { id: 'register', label: 'Create Account' },
                    { id: 'reset', label: 'Reset' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setError('');
                      setNotice('');
                      setSuggestSignup(false);
                    }}
                    className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      tab === item.id
                        ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  {suggestSignup && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab('register');
                        setError('');
                        setSuggestSignup(false);
                      }}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      New here? Create an account now →
                    </button>
                  )}
                </div>
              )}

              {notice && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              {tab === 'signin' && (
                <form onSubmit={handleSignInEmail} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-600/20"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                  </button>
                </form>
              )}

              {tab === 'register' && (
                <form onSubmit={handleSignUpEmail} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Display Name
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={64}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Username
                      </label>
                      <input
                        type="text"
                        required
                        minLength={3}
                        maxLength={24}
                        value={username}
                        onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                        placeholder="alex_r"
                        className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-600/20"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{busy ? 'Creating Account...' : 'Create Free Account'}</span>
                  </button>
                </form>
              )}

              {tab === 'reset' && (
                <form onSubmit={handlePasswordReset} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Account Email
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{busy ? 'Sending...' : 'Send Reset Link'}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
