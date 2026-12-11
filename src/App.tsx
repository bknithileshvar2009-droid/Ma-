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
import { dispatchPushActivity, showServiceWorkerNotification } from './hooks/usePushNotifications';
import type {
  Announcement,
  AppNotification,
  AppreciationNote,
  BucketListItem,
  CallSession,
  CelebrationItem,
  CircleEvent,
  CirclePoll,
  CircleRoom,
  Conversation,
  GalleryPost,
  NavSection,
  PlatformSettings,
  Profile,
  StoryItem,
  StudySession,
  SuggestionItem,
  WorkspaceDoc,
  WorkspaceTask,
} from './types/ma2';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { AuthGate } from './components/AuthGate';
import { ChatAppShell } from './components/ChatAppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { WelcomeSplash } from './components/WelcomeSplash';
import { AnnouncementsView } from './views/AnnouncementsView';
import { AssistantView } from './views/AssistantView';
import { CelebrationsView } from './views/CelebrationsView';
import { ConnectView } from './views/ConnectView';
import { EncryptedChatView } from './views/EncryptedChatView';
import { EventsView } from './views/EventsView';
import { FriendsView } from './views/FriendsView';
import { GalleryView } from './views/GalleryView';
import { MessagesView } from './views/MessagesView';
import { NotificationsView } from './views/NotificationsView';
import { ProfileView } from './views/ProfileView';
import { RoomsView } from './views/RoomsView';
import { SettingsView } from './views/SettingsView';
import { SocialWallView } from './views/SocialWallView';
import { StoriesView } from './views/StoriesView';
import { WorkspaceView } from './views/WorkspaceView';

const SUPPORTED_TABS = new Set<NavSection>([
  'messages',
  'e2ee',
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
]);

function NovaChatApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);

  const [activeTab, setActiveTab] = useState<NavSection>('messages');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [e2eeInConversation, setE2eeInConversation] = useState(false);
  const [pendingCallId, setPendingCallId] = useState<string | null>(null);

  // Core real-time collections for messaging, calling, stories & directory
  const [friends, setFriends] = useState<Profile[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [calls, setCalls] = useState<CallSession[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);

  // On-demand NOVA Hub collections
  const [rooms, setRooms] = useState<CircleRoom[]>([]);
  const [events, setEvents] = useState<CircleEvent[]>([]);
  const [polls, setPolls] = useState<CirclePoll[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [celebrations, setCelebrations] = useState<CelebrationItem[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceDoc[]>([]);
  const [workspaceTasks, setWorkspaceTasks] = useState<WorkspaceTask[]>([]);
  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [appreciations, setAppreciations] = useState<AppreciationNote[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [bucketList, setBucketList] = useState<BucketListItem[]>([]);
  const [studySessions, setStudySessions] = useState<StudySession[]>([]);

  const [dismissedCallIds, setDismissedCallIds] = useState<string[]>([]);
  const [liveCallId, setLiveCallId] = useState<string | null>(null);
  const [lastNonConnectTab, setLastNonConnectTab] = useState<NavSection>('messages');

  const seenNotifIdsRef = useRef<Set<string> | null>(null);

  const navigateTo = (tab: NavSection) => {
    const safeTab = SUPPORTED_TABS.has(tab) ? tab : 'messages';
    if (safeTab !== 'connect') setLastNonConnectTab(safeTab);
    setActiveTab(safeTab);
  };

  // Deep-link URL query parameters & Service Worker notification click routing
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab') as NavSection | null;
    const convParam = params.get('conv');
    const callParam = params.get('call');

    if (tabParam && SUPPORTED_TABS.has(tabParam)) {
      if (tabParam !== 'connect') setLastNonConnectTab(tabParam);
      setActiveTab(tabParam);
    }
    if (convParam) {
      setActiveConversationId(convParam);
      setActiveTab('messages');
    }
    if (callParam) {
      setPendingCallId(callParam);
      setActiveTab('connect');
    }

    if (tabParam || convParam || callParam) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    }

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        tab?: NavSection;
        conversationId?: string;
        callId?: string;
      };
      if (data?.type !== 'NOVA_NAVIGATE' && data?.type !== 'MA2_NAVIGATE') return;
      if (data.callId) {
        setPendingCallId(data.callId);
        setActiveTab('connect');
        return;
      }
      if (data.conversationId) {
        setActiveConversationId(data.conversationId);
        setActiveTab('messages');
        return;
      }
      if (data.tab && SUPPORTED_TABS.has(data.tab)) {
        if (data.tab !== 'connect') setLastNonConnectTab(data.tab);
        setActiveTab(data.tab);
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);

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

  // 3. Online/offline presence (respects NOVA CHAT privacy setting)
  useEffect(() => {
    if (!isAccountActive || !profile) return;
    const ref = doc(db, 'profiles', profile.uid);

    const isOnlineAllowed = () => {
      try {
        return window.localStorage.getItem(`novachat_privacy_online_${profile.uid}`) !== 'false';
      } catch {
        return true;
      }
    };

    const setOnline = (online: boolean) => {
      const effectiveOnline = online && isOnlineAllowed();
      void updateDoc(ref, {
        isOnline: effectiveOnline,
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };

    setOnline(true);

    const sessionKey = `novachat_login_logged_${profile.uid}`;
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

  // 4. Core real-time messaging subscriptions
  useEffect(() => {
    if (!isAccountActive || !profile) return;

    const unsubs: (() => void)[] = [];

    // People directory (includes both 'approved' and 'pending' active public accounts)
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

    // Notifications targeted to current user + foreground browser notification alerts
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
              typeof document !== 'undefined' &&
              document.visibilityState !== 'visible' &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              const latest = newlyArrived[0];
              const notifTab: NavSection =
                latest.linkTab && SUPPORTED_TABS.has(latest.linkTab as NavSection)
                  ? (latest.linkTab as NavSection)
                  : 'notifications';
              void showServiceWorkerNotification({
                title: latest.title || 'NOVA CHAT',
                body: latest.body,
                tab: notifTab,
                tag: `novachat-notif-${latest.id}`,
              });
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

  // 5. On-demand NOVA Hub subscriptions (loaded cleanly when user opens a NOVA Hub screen)
  useEffect(() => {
    if (!isAccountActive || !profile) return;
    const unsubs: (() => void)[] = [];

    if (activeTab === 'rooms') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'rooms'), orderBy('createdAt', 'desc'), limit(50)),
          (snap) =>
            setRooms(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CircleRoom, 'id'>) }))),
          () => {},
        ),
      );
    }

    if (activeTab === 'events' || activeTab === 'celebrations' || activeTab === 'assistant') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'events'), orderBy('createdAt', 'desc'), limit(50)),
          (snap) =>
            setEvents(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CircleEvent, 'id'>) })),
            ),
          () => {},
        ),
      );
    }

    if (activeTab === 'events' || activeTab === 'community') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'polls'), orderBy('createdAt', 'desc'), limit(40)),
          (snap) =>
            setPolls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CirclePoll, 'id'>) }))),
          () => {},
        ),
      );
    }

    if (activeTab === 'announcements' || activeTab === 'assistant') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(40)),
          (snap) =>
            setAnnouncements(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) })),
            ),
          () => {},
        ),
      );
    }

    if (activeTab === 'celebrations') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'celebrations'), orderBy('createdAt', 'desc'), limit(40)),
          (snap) =>
            setCelebrations(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CelebrationItem, 'id'>) })),
            ),
          () => {},
        ),
      );
    }

    if (activeTab === 'workspace' || activeTab === 'assistant') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'workspaces'), orderBy('updatedAt', 'desc'), limit(40)),
          (snap) =>
            setWorkspaces(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceDoc, 'id'>) })),
            ),
          () => {},
        ),
      );
    }

    if (activeTab === 'workspace') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'workspace_tasks'), orderBy('createdAt', 'desc'), limit(80)),
          (snap) =>
            setWorkspaceTasks(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceTask, 'id'>) })),
            ),
          () => {},
        ),
      );
    }

    if (activeTab === 'gallery' || activeTab === 'community' || activeTab === 'assistant' || activeTab === 'profile') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(50)),
          (snap) =>
            setPosts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GalleryPost, 'id'>) }))),
          () => {},
        ),
      );
    }

    if (activeTab === 'community') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'appreciations'), orderBy('createdAt', 'desc'), limit(40)),
          (snap) =>
            setAppreciations(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppreciationNote, 'id'>) })),
            ),
          () => {},
        ),
        onSnapshot(
          query(collection(db, 'suggestions'), orderBy('createdAt', 'desc'), limit(40)),
          (snap) =>
            setSuggestions(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SuggestionItem, 'id'>) })),
            ),
          () => {},
        ),
        onSnapshot(
          query(collection(db, 'bucket_list'), orderBy('createdAt', 'desc'), limit(40)),
          (snap) =>
            setBucketList(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BucketListItem, 'id'>) })),
            ),
          () => {},
        ),
        onSnapshot(
          query(collection(db, 'study_sessions'), orderBy('createdAt', 'desc'), limit(40)),
          (snap) =>
            setStudySessions(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudySession, 'id'>) })),
            ),
          () => {},
        ),
      );
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [isAccountActive, profile?.uid, activeTab]);

  const unreadMessages = useMemo(
    () => notifications.filter((n) => !n.read && n.type === 'message').length,
    [notifications],
  );

  const unreadAlerts = useMemo(
    () => notifications.filter((n) => !n.read).length,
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
          body: `${profile.displayName} is calling you on NOVA CHAT`,
          linkTab: 'connect',
          read: false,
          createdAt: now,
        });
      });

      await batch.commit();

      if (cleanInvitees.length > 0) {
        void dispatchPushActivity({
          recipientUids: cleanInvitees,
          title: `Incoming ${callType === 'video' ? 'video' : 'voice'} call`,
          body: `${profile.displayName} is calling you on NOVA CHAT`,
          tab: 'connect',
          category: 'incoming_call',
          callId,
        });
      }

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

      if (profile && targetCall.hostUid && targetCall.hostUid !== profile.uid) {
        const isVideo = targetCall.callType === 'video';
        void dispatchPushActivity({
          recipientUids: [targetCall.hostUid],
          title: isVideo ? 'Missed video call' : 'Missed voice call',
          body: `${profile.displayName} could not answer your ${isVideo ? 'video' : 'voice'} call`,
          tab: 'connect',
          category: isVideo ? 'missed_video_call' : 'missed_voice_call',
        });
      }
    }
  };

  return (
    <PersonalizationProvider profile={profile}>
      <WelcomeSplash />
      <OfflineIndicator />
      <PWAUpdateBanner />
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
        <div className="h-[100dvh] w-full overflow-hidden relative bg-[#F4F7FC] dark:bg-[#060913]">
          <ChatAppShell
            currentUser={profile}
            activeTab={activeTab}
            onSelectTab={navigateTo}
            unreadMessages={unreadMessages}
            unreadAlerts={unreadAlerts}
            inConversation={
              (activeTab === 'messages' && activeConversationId !== null) ||
              (activeTab === 'e2ee' && e2eeInConversation)
            }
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

            {activeTab === 'e2ee' && firebaseUser && (
              <EncryptedChatView
                firebaseUser={firebaseUser}
                displayName={profile.displayName}
                photoURL={profile.avatarUrl}
                onConversationOpenChange={setE2eeInConversation}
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
                notifications={notifications}
                onStartDirectChat={handleStartDirectChat}
                onStartCall={handleStartCallShortcut}
                onNavigate={navigateTo}
              />
            )}

            {activeTab === 'rooms' && (
              <RoomsView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                rooms={rooms}
                settings={settings}
              />
            )}

            {activeTab === 'assistant' && (
              <AssistantView
                currentUser={profile}
                announcements={announcements}
                posts={posts}
                events={events}
                workspaces={workspaces}
              />
            )}

            {activeTab === 'events' && (
              <EventsView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                events={events}
                polls={polls}
                settings={settings}
              />
            )}

            {activeTab === 'community' && (
              <SocialWallView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                appreciations={appreciations}
                suggestions={suggestions}
                bucketList={bucketList}
                polls={polls}
                posts={posts}
                studySessions={studySessions}
              />
            )}

            {activeTab === 'announcements' && (
              <AnnouncementsView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                announcements={announcements}
              />
            )}

            {activeTab === 'celebrations' && (
              <CelebrationsView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                celebrations={celebrations}
                events={events}
              />
            )}

            {activeTab === 'workspace' && (
              <WorkspaceView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                workspaces={workspaces}
                tasks={workspaceTasks}
              />
            )}

            {activeTab === 'gallery' && (
              <GalleryView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                posts={posts}
                settings={settings}
              />
            )}

            {activeTab === 'settings' && <SettingsView profile={profile} />}

            {activeTab === 'profile' && (
              <ProfileView
                profile={profile}
                friends={friends}
                posts={posts}
                events={events}
                gameScores={[]}
                studySessions={studySessions}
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
                    ? 'fixed inset-0 md:left-[64px] z-50 overflow-hidden bg-[#060913]'
                    : 'fixed inset-x-0 top-14 bottom-16 md:top-0 md:bottom-0 md:left-[64px] z-20 overflow-y-auto px-3 sm:px-6 py-4 bg-[#F4F7FC] dark:bg-[#060913]'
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
      <NovaChatApp />
    </ErrorBoundary>
  );
}
