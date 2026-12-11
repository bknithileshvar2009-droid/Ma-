import { useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged, signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isBootstrappedAdminEmail,
  makeSafeId,
  toMillis,
} from './lib/firebase';
import { PersonalizationProvider } from './lib/personalization';
import type {
  AppNotification,
  CallSession,
  Conversation,
  NavSection,
  PlatformSettings,
  Profile,
  StoryItem,
} from './types/ma2';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { AuthGate } from './components/AuthGate';
import { ChatAppShell } from './components/ChatAppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { WelcomeSplash } from './components/WelcomeSplash';
import { ConnectView } from './views/ConnectView';
import { FriendsView } from './views/FriendsView';
import { MessagesView } from './views/MessagesView';
import { NotificationsView } from './views/NotificationsView';
import { ProfileView } from './views/ProfileView';
import { SettingsView } from './views/SettingsView';
import { StoriesView } from './views/StoriesView';

const SUPPORTED_TABS = new Set<NavSection>([
  'messages',
  'connect',
  'stories',
  'friends',
  'settings',
  'profile',
  'notifications',
]);

function Ma2App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);

  const [activeTab, setActiveTab] = useState<NavSection>('messages');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [pendingCallId, setPendingCallId] = useState<string | null>(null);

  // Focused real-time collections for messaging, calling, status & directory
  const [friends, setFriends] = useState<Profile[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [calls, setCalls] = useState<CallSession[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);

  const [dismissedCallIds, setDismissedCallIds] = useState<string[]>([]);
  const [liveCallId, setLiveCallId] = useState<string | null>(null);
  const [lastNonConnectTab, setLastNonConnectTab] = useState<NavSection>('messages');

  const seenNotifIdsRef = useRef<Set<string> | null>(null);

  const navigateTo = (tab: NavSection) => {
    const safeTab = SUPPORTED_TABS.has(tab) ? tab : 'messages';
    if (safeTab !== 'connect') setLastNonConnectTab(safeTab);
    setActiveTab(safeTab);
  };

  // 1. Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && user.emailVerified) {
        setProfileLoading(true);
      } else {
        setProfile(null);
        setProfileLoading(false);
        setHasAdminDoc(false);
        seenNotifIdsRef.current = null;
      }
      setFirebaseUser(user);
      setAuthLoading(false);
    });
    return unsub;
  }, []);

  // 2. Own profile + admin marker + session revocation enforcement + platform settings
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setProfile(null);
      setProfileLoading(false);
      return;
    }

    setProfileLoading(true);
    const profilePath = `profiles/${firebaseUser.uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'profiles', firebaseUser.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Profile;
          const revokedAt = toMillis(data.sessionRevokedBefore);
          const signInAt = firebaseUser.metadata.lastSignInTime
            ? new Date(firebaseUser.metadata.lastSignInTime).getTime()
            : 0;
          if (revokedAt > 0 && signInAt > 0 && revokedAt > signInAt + 2000) {
            void signOut(auth);
            return;
          }
          setProfile(data);
        } else {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, profilePath);
      },
    );

    const unsubAdmin = onSnapshot(
      doc(db, 'admins', firebaseUser.uid),
      (snap) => {
        setHasAdminDoc(snap.exists());
      },
      () => setHasAdminDoc(false),
    );

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'platform'),
      (snap) => {
        if (snap.exists()) setSettings(snap.data() as PlatformSettings);
      },
      () => {},
    );

    return () => {
      unsubProfile();
      unsubAdmin();
      unsubSettings();
    };
  }, [firebaseUser]);

  const isBootstrappedAdmin =
    Boolean(firebaseUser?.emailVerified) &&
    isBootstrappedAdminEmail(firebaseUser?.email);

  const isAdmin = Boolean(
    profile && (profile.role === 'admin' || hasAdminDoc || isBootstrappedAdmin),
  );

  const maintenanceBlocked = Boolean(
    settings?.maintenanceMode &&
      firebaseUser?.emailVerified &&
      !isBootstrappedAdmin &&
      !profileLoading &&
      !isAdmin,
  );

  // Open public access: both 'approved' and newly registered 'pending' accounts enter immediately.
  // Only explicitly suspended or rejected accounts are restricted.
  const isAccountActive = Boolean(
    firebaseUser?.emailVerified &&
      profile &&
      (profile.status === 'approved' || profile.status === 'pending' || isAdmin) &&
      !maintenanceBlocked,
  );

  // Ensure bootstrapped admin marker stays synchronized if applicable
  useEffect(() => {
    if (!isBootstrappedAdmin || !firebaseUser?.emailVerified || !profile) return;
    if (profile.role === 'admin' && profile.status === 'approved' && hasAdminDoc) return;

    let cancelled = false;
    const syncAdminRights = async () => {
      try {
        const now = serverTimestamp();
        if (!hasAdminDoc) {
          await setDoc(doc(db, 'admins', profile.uid), {
            uid: profile.uid,
            grantedBy: profile.uid,
            createdAt: now,
          });
        }
        if (profile.role !== 'admin' || profile.status !== 'approved') {
          await updateDoc(doc(db, 'profiles', profile.uid), {
            role: 'admin',
            status: 'approved',
            updatedAt: now,
          });
        }
        const membershipRef = doc(db, 'memberships', profile.uid);
        const membershipSnap = await getDoc(membershipRef);
        if (membershipSnap.exists()) {
          const mData = membershipSnap.data() as { role?: string; status?: string };
          if (mData.role !== 'admin' || mData.status !== 'approved') {
            await updateDoc(membershipRef, {
              role: 'admin',
              status: 'approved',
              reviewedBy: profile.uid,
              updatedAt: now,
            });
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.warn('Bootstrapped admin sync skipped:', err);
        }
      }
    };

    void syncAdminRights();
    return () => {
      cancelled = true;
    };
  }, [
    isBootstrappedAdmin,
    firebaseUser?.emailVerified,
    profile?.uid,
    profile?.role,
    profile?.status,
    hasAdminDoc,
  ]);

  // 3. Online/offline presence
  useEffect(() => {
    if (!isAccountActive || !profile) return;
    const ref = doc(db, 'profiles', profile.uid);

    const setOnline = (online: boolean) => {
      void updateDoc(ref, {
        isOnline: online,
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };

    setOnline(true);

    const sessionKey = `ma2_login_logged_${profile.uid}`;
    let alreadyLogged = false;
    try {
      alreadyLogged = sessionStorage.getItem(sessionKey) === '1';
      if (!alreadyLogged) sessionStorage.setItem(sessionKey, '1');
    } catch {
      alreadyLogged = true;
    }

    if (!alreadyLogged) {
      const deviceInfo =
        typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 190) : 'Web Browser';
      void addDoc(collection(db, 'login_logs'), {
        uid: profile.uid,
        displayName: profile.displayName,
        username: profile.username,
        deviceInfo,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }

    const handleVisibility = () => {
      setOnline(document.visibilityState === 'visible');
    };
    const handleUnload = () => {
      setOnline(false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
      setOnline(false);
    };
  }, [isAccountActive, profile?.uid]);

  // 4. Core real-time messaging subscriptions (only what the app actually uses)
  useEffect(() => {
    if (!isAccountActive || !profile) return;

    const unsubs: (() => void)[] = [];

    // Public people directory (includes both 'approved' and 'pending' active public accounts)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'profiles'), where('status', 'in', ['approved', 'pending']), limit(150)),
        (snap) => {
          setFriends(snap.docs.map((d) => d.data() as Profile));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'profiles'),
      ),
    );

    // Conversations where user is a participant
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'conversations'),
          where('participantIds', 'array-contains', profile.uid),
          limit(60),
        ),
        (snap) => {
          setConversations(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'conversations'),
      ),
    );

    // Notifications targeted to current user + browser notification alerts
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('recipientUid', '==', profile.uid), limit(80)),
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

          if (seenNotifIdsRef.current === null) {
            seenNotifIdsRef.current = new Set(items.map((n) => n.id));
          } else {
            const newlyArrived = items.filter(
              (n) => !n.read && !seenNotifIdsRef.current?.has(n.id),
            );
            for (const n of items) {
              seenNotifIdsRef.current.add(n.id);
            }
            if (
              newlyArrived.length > 0 &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              const latest = newlyArrived[0];
              try {
                new Notification(latest.title, {
                  body: latest.body,
                  icon: '/pwa-192x192.png',
                });
              } catch {
                // Ignore unsupported Notification calls
              }
            }
          }

          setNotifications(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
      ),
    );

    // Status / Stories
    unsubs.push(
      onSnapshot(
        query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          setStories(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoryItem, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'stories'),
      ),
    );

    // Real-Time Voice & Video Calls
    unsubs.push(
      onSnapshot(
        isAdmin
          ? query(collection(db, 'calls'), limit(50))
          : query(
              collection(db, 'calls'),
              where('invitedUids', 'array-contains', profile.uid),
              limit(50),
            ),
        (snap) => {
          setCalls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CallSession, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'calls'),
      ),
    );

    return () => {
      for (const u of unsubs) u();
    };
  }, [isAccountActive, profile?.uid, isAdmin]);

  const unreadMessages = useMemo(
    () => notifications.filter((n) => !n.read && n.type === 'message').length,
    [notifications],
  );

  const incomingCall = useMemo(() => {
    if (!profile) return null;
    return (
      calls.find(
        (c) =>
          c.status === 'ringing' &&
          c.hostUid !== profile.uid &&
          !c.participantIds.includes(profile.uid) &&
          c.invitedUids.includes(profile.uid) &&
          !dismissedCallIds.includes(c.id),
      ) || null
    );
  }, [calls, profile, dismissedCallIds]);

  const handleStartDirectChat = async (friend: Profile) => {
    if (!profile) return;
    const existing = conversations.find(
      (c) =>
        c.type === 'direct' &&
        c.participantIds.length === 2 &&
        c.participantIds.includes(profile.uid) &&
        c.participantIds.includes(friend.uid),
    );
    if (existing) {
      setActiveConversationId(existing.id);
      navigateTo('messages');
      return;
    }

    const convId = makeSafeId('conv');
    const now = serverTimestamp();

    try {
      await setDoc(doc(db, 'conversations', convId), {
        type: 'direct',
        title: friend.displayName,
        createdBy: profile.uid,
        participantIds: [profile.uid, friend.uid],
        adminIds: [profile.uid],
        lastMessageText: '',
        lastMessageSenderId: '',
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'conversations', convId, 'members', profile.uid), {
        uid: profile.uid,
        displayName: profile.displayName,
        isTyping: false,
        typingAt: now,
        lastReadAt: now,
        joinedAt: now,
      });
      batch.set(doc(db, 'conversations', convId, 'members', friend.uid), {
        uid: friend.uid,
        displayName: friend.displayName,
        isTyping: false,
        typingAt: now,
        lastReadAt: now,
        joinedAt: now,
      });
      await batch.commit();

      setActiveConversationId(convId);
      navigateTo('messages');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
    }
  };

  const handleStartCallShortcut = async ({
    title,
    callType,
    inviteeUids,
  }: {
    title: string;
    callType: 'voice' | 'video' | 'group';
    inviteeUids: string[];
  }) => {
    if (!profile) return;
    const callId = makeSafeId('call');
    const now = serverTimestamp();
    const cleanInvitees = Array.from(
      new Set(inviteeUids.filter((uid) => uid && uid !== profile.uid)),
    ).slice(0, 40);

    try {
      await setDoc(doc(db, 'calls', callId), {
        title: title.trim().slice(0, 80) || `${callType === 'voice' ? 'Voice' : 'Video'} Call`,
        callType,
        hostUid: profile.uid,
        hostName: profile.displayName,
        participantIds: [profile.uid],
        invitedUids: Array.from(new Set([profile.uid, ...cleanInvitees])).slice(0, 50),
        participantNames: [profile.displayName],
        screenShareUid: '',
        status: cleanInvitees.length > 0 ? 'ringing' : 'active',
        startedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'calls', callId, 'participants', profile.uid), {
        uid: profile.uid,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl || '',
        muted: false,
        cameraOff: callType === 'voice',
        screenSharing: false,
        joinedAt: now,
        updatedAt: now,
      });

      cleanInvitees.slice(0, 12).forEach((uid) => {
        batch.set(doc(db, 'notifications', makeSafeId('notif')), {
          recipientUid: uid,
          senderUid: profile.uid,
          type: 'call',
          title: `Incoming ${callType} call`,
          body: `${profile.displayName} is calling you`,
          linkTab: 'connect',
          read: false,
          createdAt: now,
        });
      });

      await batch.commit();
      setPendingCallId(callId);
      setActiveTab('connect');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `calls/${callId}`);
    }
  };

  const handleDismissIncomingCall = (callId: string) => {
    setDismissedCallIds((prev) => (prev.includes(callId) ? prev : [...prev, callId]));
    const targetCall = calls.find((c) => c.id === callId);
    if (
      targetCall &&
      targetCall.status === 'ringing' &&
      targetCall.invitedUids.length <= 2
    ) {
      void updateDoc(doc(db, 'calls', callId), {
        status: 'ended',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  return (
    <PersonalizationProvider profile={profile}>
      <WelcomeSplash />
      <OfflineIndicator />
      {!isAccountActive || !profile ? (
        <div className="min-h-screen relative">
          <AmbientBackdrop />
          <AuthGate
            firebaseUser={firebaseUser}
            profile={profile}
            authLoading={authLoading}
            profileLoading={profileLoading}
            settings={settings}
            maintenanceBlocked={maintenanceBlocked}
            onProfileCreated={() => navigateTo('messages')}
          />
        </div>
      ) : (
        <div className="h-[100dvh] w-full overflow-hidden relative bg-[#F0F2F5] dark:bg-[#0B141A]">
          <ChatAppShell
            currentUser={profile}
            activeTab={activeTab}
            onSelectTab={navigateTo}
            unreadMessages={unreadMessages}
            inConversation={activeTab === 'messages' && activeConversationId !== null}
            incomingCall={incomingCall}
            incomingCallerAvatar={
              incomingCall
                ? friends.find((f) => f.uid === incomingCall.hostUid)?.avatarUrl
                : undefined
            }
            onJoinCall={(callId) => {
              setPendingCallId(callId);
              setActiveTab('connect');
            }}
            onDismissCall={handleDismissIncomingCall}
          >
            {activeTab === 'messages' && (
              <MessagesView
                currentUser={profile}
                friends={friends}
                conversations={conversations}
                notifications={notifications}
                activeConversationId={activeConversationId}
                onSelectConversation={setActiveConversationId}
                onStartCall={handleStartCallShortcut}
              />
            )}

            {activeTab === 'stories' && (
              <StoriesView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                stories={stories}
                settings={settings}
              />
            )}

            {activeTab === 'friends' && (
              <FriendsView
                currentUser={profile}
                friends={friends}
                onStartDirectChat={handleStartDirectChat}
                onStartCall={handleStartCallShortcut}
              />
            )}

            {activeTab === 'settings' && <SettingsView profile={profile} />}

            {activeTab === 'profile' && (
              <ProfileView
                profile={profile}
                friends={friends}
                posts={[]}
                events={[]}
                gameScores={[]}
                studySessions={[]}
                onNavigate={navigateTo}
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsView notifications={notifications} onNavigate={navigateTo} />
            )}
          </ChatAppShell>

          {/* Single stable ConnectView instance so active WebRTC calls survive tab navigation */}
          {(activeTab === 'connect' || liveCallId !== null) && (
            <div
              className={
                activeTab === 'connect'
                  ? liveCallId !== null
                    ? 'fixed inset-0 md:left-[64px] z-50 overflow-hidden bg-[#0B141A]'
                    : 'fixed inset-x-0 top-14 bottom-16 md:top-0 md:bottom-0 md:left-[64px] z-20 overflow-y-auto px-3 sm:px-6 py-4 bg-[#F0F2F5] dark:bg-[#0B141A]'
                  : 'contents'
              }
            >
              <div
                className={
                  activeTab === 'connect'
                    ? liveCallId !== null
                      ? 'h-full w-full'
                      : 'max-w-5xl mx-auto'
                    : 'contents'
                }
              >
                <ConnectView
                  currentUser={profile}
                  isAdmin={isAdmin}
                  friends={friends}
                  calls={calls}
                  initialCallId={pendingCallId}
                  onClearInitialCallId={() => setPendingCallId(null)}
                  isFloatingPip={activeTab !== 'connect'}
                  onActiveCallChange={setLiveCallId}
                  onMinimizeToPip={() => navigateTo(lastNonConnectTab)}
                  onOpenConnect={() => setActiveTab('connect')}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </PersonalizationProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Ma2App />
    </ErrorBoundary>
  );
}
