import { useEffect, useState } from 'react';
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
  Camera,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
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
  toMillis,
} from '../lib/firebase';
import { uploadPrivateMedia } from '../lib/media';
import { usePersonalization } from '../lib/personalization';
import type { Invitation, PlatformSettings, Profile } from '../types/ma2';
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
  const [tab, setTab] = useState<AuthTab>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite') ? 'register' : 'signin';
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').toUpperCase();
  });
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [onboardingAvatar, setOnboardingAvatar] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [suggestSignup, setSuggestSignup] = useState(false);

  useEffect(() => {
    if (firebaseUser) {
      if (!displayName && firebaseUser.displayName) {
        setDisplayName(firebaseUser.displayName);
      }
      if (!username && firebaseUser.email) {
        const prefix = firebaseUser.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '_');
        setUsername(prefix.slice(0, 20));
      }
      if (!onboardingAvatar && firebaseUser.photoURL) {
        setOnboardingAvatar(firebaseUser.photoURL);
      }
    }
  }, [firebaseUser, displayName, username, onboardingAvatar]);

  const isFounder =
    Boolean(firebaseUser?.emailVerified) &&
    isBootstrappedAdminEmail(firebaseUser?.email);

  const normalizeUsername = (val: string) =>
    val.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');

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
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). You can enable it there or use Google Sign-In below.',
        );
      } else if (code === 'auth/user-not-found') {
        setError('No account exists for this email yet.');
        setSuggestSignup(true);
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password'
      ) {
        setError('Invalid email or password. If you do not have an account yet, try Sign Up.');
        setSuggestSignup(true);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to log in.');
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
      if (code !== 'auth/popup-closed-by-user') {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSuggestSignup(false);
    if (!email.trim()) {
      setError('Enter your registered email address.');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('Password reset instructions sent. Check your inbox and spam folder.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setBusy(false);
    }
  };

  const completeInviteRegistration = async (
    user: User,
    codeRaw: string,
    unameRaw: string,
    dNameRaw: string,
    bioRaw: string,
  ) => {
    const cleanCode = codeRaw.trim().toUpperCase();
    const cleanUsername = normalizeUsername(unameRaw);
    const cleanDisplay = dNameRaw.trim();

    if (cleanUsername.length < 3 || cleanUsername.length > 32) {
      throw new Error('Username must be 3–32 characters (letters, numbers, underscores).');
    }
    if (!cleanDisplay) {
      throw new Error('Display name is required.');
    }

    const founderMode = isBootstrappedAdminEmail(user.email);

    if (!founderMode && !cleanCode) {
      throw new Error('A valid invitation code from the administrator is required.');
    }

    let usernameSnap;
    try {
      usernameSnap = await getDoc(doc(db, 'usernames', cleanUsername));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `usernames/${cleanUsername}`);
    }
    if (usernameSnap.exists() && usernameSnap.data()?.uid !== user.uid) {
      throw new Error(`Username @${cleanUsername} is already taken.`);
    }

    let inviteData: Invitation | null = null;
    if (!founderMode) {
      if (cleanCode.length < 3 || cleanCode.length > 40 || !/^[A-Z0-9_-]+$/.test(cleanCode)) {
        throw new Error(
          'Please enter a valid invitation or room code (letters, numbers, and dashes only, without spaces).',
        );
      }
      let inviteSnap;
      try {
        inviteSnap = await getDoc(doc(db, 'invitations', cleanCode));
      } catch {
        throw new Error('Could not verify invitation code. Confirm the exact code with the administrator.');
      }
      if (!inviteSnap || !inviteSnap.exists()) {
        throw new Error('Invitation code not found. Confirm the exact code with the administrator.');
      }
      inviteData = inviteSnap.data() as Invitation;
      if (inviteData.revoked) {
        throw new Error('This invitation code has been revoked by the administrator.');
      }
      const expMs = toMillis(inviteData.expiresAt);
      if (expMs > 0 && expMs <= Date.now()) {
        throw new Error('This invitation code has expired. Request a new invite from the administrator.');
      }
      if (inviteData.usesCount >= inviteData.maxUses) {
        throw new Error('This invitation code has reached its maximum number of uses.');
      }
      if (
        inviteData.intendedEmail &&
        inviteData.intendedEmail.toLowerCase() !== (user.email || '').toLowerCase()
      ) {
        throw new Error(`This invitation is reserved for ${inviteData.intendedEmail}.`);
      }
    }

    const batch = writeBatch(db);
    const now = serverTimestamp();
    const assignedInvite = founderMode ? 'FOUNDER' : cleanCode;

    if (!usernameSnap.exists()) {
      batch.set(doc(db, 'usernames', cleanUsername), {
        uid: user.uid,
        username: cleanUsername,
        createdAt: now,
      });
    }

    if (founderMode) {
      batch.set(doc(db, 'admins', user.uid), {
        uid: user.uid,
        grantedBy: user.uid,
        createdAt: now,
      });

      const settingsRef = doc(db, 'settings', 'platform');
      const settingsSnap = await getDoc(settingsRef);
      if (!settingsSnap.exists()) {
        batch.set(settingsRef, {
          circleName: 'MA²',
          tagline: 'Only Us. Our Own World.',
          allowMemberPosts: true,
          allowMemberEvents: true,
          requireStrictInviteEmailMatch: false,
          maintenanceMode: false,
          allowStoryUploads: true,
          allowRoomsCreation: true,
          disabledModules: [],
          updatedBy: user.uid,
          updatedAt: now,
        });
      }
    } else if (inviteData) {
      batch.update(doc(db, 'invitations', cleanCode), {
        usesCount: inviteData.usesCount + 1,
        updatedAt: now,
      });
    }

    batch.set(doc(db, 'profiles', user.uid), {
      uid: user.uid,
      username: cleanUsername,
      displayName: cleanDisplay.slice(0, 64),
      bio: bioRaw.trim().slice(0, 300),
      avatarUrl: onboardingAvatar || user.photoURL || '',
      role: founderMode ? 'admin' : 'member',
      status: founderMode ? 'approved' : 'pending',
      inviteCode: assignedInvite,
      profileVisibility: 'circle',
      isOnline: true,
      lastActiveAt: now,
      notifyMessages: true,
      notifyAnnouncements: true,
      notifyEvents: true,
      notifyComments: true,
      universeTheme: 'nebula',
      unlockedFrames: ['classic'],
      activeFrame: 'classic',
      joinedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'profiles', user.uid, 'private', 'account'), {
      uid: user.uid,
      email: (user.email || '').toLowerCase(),
      invitedBy: inviteData?.createdBy || user.uid,
      createdAt: now,
    });

    batch.set(doc(db, 'memberships', user.uid), {
      uid: user.uid,
      username: cleanUsername,
      displayName: cleanDisplay.slice(0, 64),
      status: founderMode ? 'approved' : 'pending',
      role: founderMode ? 'admin' : 'member',
      inviteCode: assignedInvite,
      reviewedBy: founderMode ? user.uid : '',
      createdAt: now,
      updatedAt: now,
    });

    try {
      await batch.commit();
      onProfileCreated();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `profiles/${user.uid}`);
    }
  };

  const handleRegisterWithEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSuggestSignup(false);

    const cleanEmail = email.trim();
    const isFounderEmail = isBootstrappedAdminEmail(cleanEmail);
    const cleanCode = inviteCode.trim().toUpperCase();
    const cleanUsername = normalizeUsername(username);

    if (!isFounderEmail && !cleanCode) {
      setError('An invitation code is required to sign up for MA².');
      return;
    }
    if (cleanUsername.length < 3) {
      setError('Username must be at least 3 characters (letters, numbers, underscores).');
      return;
    }
    if (!displayName.trim()) {
      setError('Please enter your display name.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      await sendEmailVerification(cred.user);
      setNotice('Account created! Please verify your email address using the link we just sent.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        // Account already exists: attempt direct login with supplied credentials, or route to Login tab
        try {
          await signInWithEmailAndPassword(auth, cleanEmail, password);
          setNotice('Your account already existed — logged you in!');
        } catch {
          setTab('signin');
          setPassword('');
          setNotice(
            `An account for ${cleanEmail} already exists. Please log in below with your password or Google.`,
          );
        }
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password signup is not yet enabled in Firebase Console (Authentication → Sign-in method). Please enable it or use Google below.',
        );
      } else {
        setError(err instanceof Error ? err.message : 'Sign up failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOnboardingAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser) return;
    setUploadingAvatar(true);
    setError('');
    try {
      const uploaded = await uploadPrivateMedia(file, 'avatars', firebaseUser.uid);
      if (uploaded.mediaType !== 'image') throw new Error('Profile picture must be an image.');
      setOnboardingAvatar(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process profile picture.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCompleteOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await completeInviteRegistration(firebaseUser, inviteCode, username, displayName, bio);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit registration.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    setError('');
    try {
      await reload(firebaseUser);
      if (auth.currentUser?.emailVerified) {
        setNotice('Email verified. Complete your invitation registration below.');
      } else {
        setError(
          'Email is not verified yet. Open the verification link in your inbox, then tap refresh.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh verification state.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    setError('');
    try {
      await sendEmailVerification(firebaseUser);
      setNotice('Verification link resent to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setBusy(false);
    }
  };

  if (maintenanceBlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 relative z-10">
        <div className="ma2-glass rounded-3xl p-8 max-w-md w-full text-center space-y-5">
          <div className="flex justify-center">
            <BrandMark size="md" animated3d />
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider px-3 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300">
            <Wrench className="w-3.5 h-3.5" />
            <span>Maintenance Mode Active</span>
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              MA² is Under Scheduled Care
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {settings?.circleName || 'MA²'} is temporarily paused by the administrator for maintenance. Your records and messages remain completely safe.
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  if (authLoading || (firebaseUser && profileLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 relative z-10">
        <div className="ma2-glass rounded-3xl p-8 flex flex-col items-center gap-4 max-w-sm w-full text-center">
          <BrandMark size="md" animated3d />
          <div className="space-y-1">
            <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">MA²</p>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Verifying private circle credentials...
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Case 1: Signed in, email not verified yet
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 relative z-10">
        <div className="ma2-glass rounded-3xl p-7 max-w-md w-full space-y-5">
          <div className="flex items-center gap-4">
            <BrandMark size="sm" animated3d />
            <div>
              <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                Verify Your Email
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400">{firebaseUser.email}</p>
            </div>
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            MA² requires a verified email before checking your invitation and submitting your profile for administrator approval.
          </p>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 text-xs text-blue-700 dark:text-blue-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleRefreshVerification}
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              I&apos;ve Verified
            </button>
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/50 dark:bg-white/5 hover:bg-white/80 dark:hover:bg-white/10 text-slate-800 dark:text-slate-200 text-sm font-medium transition-colors"
            >
              <Mail className="w-4 h-4" />
              Resend Link
            </button>
          </div>

          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Case 2: Signed in + verified, no profile yet
  if (firebaseUser && firebaseUser.emailVerified && !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 relative z-10">
        <div className="ma2-glass rounded-3xl p-7 max-w-lg w-full space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <BrandMark size="sm" animated3d />
              <div>
                <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  {isFounder ? 'Initialize Administrator Profile' : 'Complete Your Profile'}
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400">{firebaseUser.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/10"
            >
              Sign out
            </button>
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {isFounder
              ? 'Your account is recognized as the founding MA² administrator. Set your handle and profile photo to open the private circle.'
              : 'Enter the invitation code provided by the administrator and set up your MA² profile to join the approval queue.'}
          </p>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleCompleteOnboarding} className="space-y-4">
            <div className="flex items-center gap-4">
              <MemberAvatar
                src={onboardingAvatar}
                name={displayName || firebaseUser.email || 'M'}
                size="lg"
              />
              <div>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                  <Camera className="w-3.5 h-3.5 text-blue-500" />
                  {uploadingAvatar ? 'Uploading photo...' : 'Upload Profile Picture'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleOnboardingAvatar}
                    className="hidden"
                  />
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Optional · JPG, PNG, or WebP
                </p>
              </div>
            </div>

            {!isFounder && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Invitation Code
                </label>
                <input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="MA2-XXXXXX"
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input font-mono text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Unique Username
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                  placeholder="alex_m"
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input font-mono text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Mercer"
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Short Bio (optional)
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="A quick note for the circle..."
                className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy || uploadingAvatar}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              {busy
                ? 'Submitting...'
                : isFounder
                  ? 'Initialize MA² Circle'
                  : 'Submit for Admin Approval'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Case 3: Pending / Rejected / Suspended
  if (firebaseUser && profile && profile.status !== 'approved') {
    const isPending = profile.status === 'pending';
    const isRejected = profile.status === 'rejected';
    return (
      <div className="min-h-screen flex items-center justify-center p-6 relative z-10">
        <div className="ma2-glass rounded-3xl p-8 max-w-md w-full text-center space-y-5">
          <div className="flex justify-center">
            <BrandMark size="md" animated3d />
          </div>

          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/10 bg-white/50 dark:bg-white/5 text-slate-800 dark:text-slate-200">
            {isPending ? (
              <>
                <Clock className="w-3.5 h-3.5 text-amber-500" />
                <span>Status: Pending Approval</span>
              </>
            ) : isRejected ? (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                <span>Status: Registration Declined</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-rose-500" />
                <span>Status: Account Suspended</span>
              </>
            )}
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
              {isPending
                ? 'Awaiting Circle Approval'
                : isRejected
                  ? 'Access Not Approved'
                  : 'Membership Suspended'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {isPending
                ? `Welcome, ${profile.displayName} (@${profile.username}). Your invitation (${profile.inviteCode}) was verified. This screen unlocks automatically as soon as the administrator approves your membership.`
                : isRejected
                  ? 'Your registration request was declined by the administrator. Private circle resources remain locked.'
                  : 'Your MA² access has been temporarily suspended by the administrator.'}
            </p>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-white/10 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono">@{profile.username}</span>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 4: Signed out — Private Landing & Entry Portal
  return (
    <div className="min-h-screen flex flex-col justify-center px-4 py-8 sm:px-8 relative z-10">
      <div className="max-w-5xl w-full mx-auto flex justify-end items-center gap-2 mb-4">
        <PWAInstallButton compact />
        <button
          type="button"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark', false)}
          aria-label="Toggle Light/Dark theme"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl ma2-glass text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          {theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-blue-600" />
          )}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 ma2-glass rounded-3xl p-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="flex items-center gap-3 text-xs font-mono tracking-wider text-blue-600 dark:text-blue-300">
              <Lock className="w-3.5 h-3.5" />
              <span>PRIVATE · EXCLUSIVE · CONNECTED</span>
            </div>

            <div className="flex justify-center py-2">
              <BrandMark size="hero" animated3d className="ma2-float" />
            </div>

            <div className="space-y-3 text-center lg:text-left">
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight ma2-metallic-text balance-text">
                MA² — Only Us. Our Own World.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                A next-generation, invitation-only digital universe exclusively for our circle. Virtual spaces, live voice &amp; video calls, collaborative workspaces, shared vibes, and private memories.
              </p>
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-200 dark:border-white/10 grid grid-cols-3 gap-4 text-center">
            <div>
              <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">Invite Only</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Verified Codes</p>
            </div>
            <div>
              <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">Admin Gated</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Strict Approval</p>
            </div>
            <div>
              <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">MA² V3</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Digital Universe</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 ma2-glass rounded-3xl p-7 sm:p-8 flex flex-col justify-center">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10 mb-6">
            <button
              type="button"
              onClick={() => {
                setTab('signin');
                setError('');
                setNotice('');
                setSuggestSignup(false);
              }}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                tab === 'signin'
                  ? 'bg-blue-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError('');
                setNotice('');
                setSuggestSignup(false);
              }}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                tab === 'register'
                  ? 'bg-blue-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('reset');
                setError('');
                setNotice('');
                setSuggestSignup(false);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'reset'
                  ? 'bg-blue-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Reset
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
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
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-medium"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Go to Sign Up
                </button>
              )}
            </div>
          )}

          {notice && (
            <div className="mb-4 rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 text-xs text-blue-700 dark:text-blue-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {tab === 'signin' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  Member Login
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Already have an account? Log in with your email or Google account.
                </p>
              </div>

              <form onSubmit={handleSignInEmail} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    required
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
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
                >
                  {busy ? 'Logging in...' : 'Login with Email'}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-white/10" />
                <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-slate-500">
                  or continue with
                </span>
                <div className="flex-grow border-t border-slate-200 dark:border-white/10" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-slate-900 dark:text-slate-100 text-sm font-medium transition-colors flex items-center justify-center gap-2.5"
              >
                <ShieldCheck className="w-4 h-4 text-blue-500 dark:text-blue-400" />
                Continue with Google
              </button>

              <p className="text-center text-xs text-slate-600 dark:text-slate-400 pt-1">
                New to MA²?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setError('');
                    setNotice('');
                    setSuggestSignup(false);
                  }}
                  className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                >
                  Sign Up with an Invite
                </button>
              </p>
            </div>
          )}

          {tab === 'register' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  Create Account (Sign Up)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Invitation required. If your account already exists, we&apos;ll log you straight in.
                </p>
              </div>

              <form onSubmit={handleRegisterWithEmail} className="space-y-3">
                {!isBootstrappedAdminEmail(email) && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Invitation Code
                    </label>
                    <input
                      type="text"
                      required
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                      placeholder="MA2-XXXXXX"
                      className="w-full px-3.5 py-2 rounded-xl ma2-input font-mono text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                      placeholder="unique_handle"
                      className="w-full px-3.5 py-2 rounded-xl ma2-input font-mono text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your Name"
                      className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  {busy ? 'Creating Account...' : 'Sign Up & Join Circle'}
                </button>
              </form>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-slate-900 dark:text-slate-100 text-sm font-medium transition-colors flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 text-violet-500 dark:text-violet-400" />
                Sign Up with Google
              </button>

              <p className="text-center text-xs text-slate-600 dark:text-slate-400 pt-1">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setTab('signin');
                    setError('');
                    setNotice('');
                  }}
                  className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                >
                  Login instead
                </button>
              </p>
            </div>
          )}

          {tab === 'reset' && (
            <form onSubmit={handlePasswordReset} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  Reset Password
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Enter your account email to receive a secure password reset link.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
              >
                <KeyRound className="w-4 h-4" />
                {busy ? 'Sending...' : 'Send Reset Link'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
