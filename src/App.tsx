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
  Announcement,
  AppNotification,
  AppreciationNote,
  AuditLog,
  BucketListItem,
  CallSession,
  CelebrationItem,
  CircleEvent,
  CirclePoll,
  CircleRoom,
  ContentReport,
  Conversation,
  GalleryPost,
  GameMatch,
  GameScore,
  GamificationProfile,
  Invitation,
  LoginLog,
  MemoryPin,
  MusicPlaylist,
  NavSection,
  PlatformSettings,
  Profile,
  StoryItem,
  StudyGoal,
  StudyScheduleSlot,
  StudySession,
  SuggestionItem,
  UniverseRoom,
  WorkspaceDoc,
  WorkspaceTask,
  XpClaim,
} from './types/ma2';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { AppShell } from './components/AppShell';
import { ChatAppShell } from './components/ChatAppShell';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { WelcomeSplash } from './components/WelcomeSplash';
import { AdminView } from './views/AdminView';
import { AnnouncementsView } from './views/AnnouncementsView';
import { ArchiveView } from './views/ArchiveView';
import { AssistantView } from './views/AssistantView';
import { CelebrationsView } from './views/CelebrationsView';
import { ConnectView } from './views/ConnectView';
import { DigitalIdView } from './views/DigitalIdView';
import { EventsView } from './views/EventsView';
import { FeedView } from './views/FeedView';
import { FriendsView } from './views/FriendsView';
import { GalleryView } from './views/GalleryView';
import { GamesView } from './views/GamesView';
import { GamificationView } from './views/GamificationView';
import { HomeView } from './views/HomeView';
import { LiveActivityView } from './views/LiveActivityView';
import { MemoryMapView } from './views/MemoryMapView';
import { MessagesView } from './views/MessagesView';
import { NotificationsView } from './views/NotificationsView';
import { ProfileView } from './views/ProfileView';
import { RandomizerView } from './views/RandomizerView';
import { RoomsView } from './views/RoomsView';
import { SettingsView } from './views/SettingsView';
import { SocialWallView } from './views/SocialWallView';
import { StoriesView } from './views/StoriesView';
import { StudyView } from './views/StudyView';
import { UniverseView } from './views/UniverseView';
import { VibesView } from './views/VibesView';
import { WorkspaceView } from './views/WorkspaceView';

function Ma2App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);

  const [activeTab, setActiveTab] = useState<NavSection>('feed');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [pendingCallId, setPendingCallId] = useState<string | null>(null);

  // V1 Live synced collections
  const [friends, setFriends] = useState<Profile[]>([]);
  const [allProfiles, setAllProfiles] = useState<Profile[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [events, setEvents] = useState<CircleEvent[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);

  // V2 Live synced collections
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [rooms, setRooms] = useState<CircleRoom[]>([]);
  const [polls, setPolls] = useState<CirclePoll[]>([]);
  const [gameScores, setGameScores] = useState<GameScore[]>([]);
  const [gameMatches, setGameMatches] = useState<GameMatch[]>([]);
  const [studySchedule, setStudySchedule] = useState<StudyScheduleSlot[]>([]);
  const [studyGoals, setStudyGoals] = useState<StudyGoal[]>([]);
  const [studySessions, setStudySessions] = useState<StudySession[]>([]);
  const [loginLogs, setLoginLogs] = useState<LoginLog[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // V3 Live synced collections
  const [universeRooms, setUniverseRooms] = useState<UniverseRoom[]>([]);
  const [calls, setCalls] = useState<CallSession[]>([]);
  const [dismissedCallIds, setDismissedCallIds] = useState<string[]>([]);
  const [liveCallId, setLiveCallId] = useState<string | null>(null);
  const [lastNonConnectTab, setLastNonConnectTab] = useState<NavSection>('universe');
  const [workspaces, setWorkspaces] = useState<WorkspaceDoc[]>([]);
  const [workspaceTasks, setWorkspaceTasks] = useState<WorkspaceTask[]>([]);
  const [gamificationProfiles, setGamificationProfiles] = useState<GamificationProfile[]>([]);
  const [myXpClaims, setMyXpClaims] = useState<XpClaim[]>([]);
  const [celebrations, setCelebrations] = useState<CelebrationItem[]>([]);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);
  const [memoryPins, setMemoryPins] = useState<MemoryPin[]>([]);
  const [appreciations, setAppreciations] = useState<AppreciationNote[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [bucketList, setBucketList] = useState<BucketListItem[]>([]);

  const seenNotifIdsRef = useRef<Set<string> | null>(null);

  // 1. Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthLoading(false);
      if (!user) {
        setProfile(null);
        setHasAdminDoc(false);
        seenNotifIdsRef.current = null;
      }
    });
    return unsub;
  }, []);

  // 2. Own profile + admin marker subscription + session revocation enforcement + settings check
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
  const isApproved = Boolean(
    firebaseUser?.emailVerified &&
      profile &&
      (profile.status === 'approved' || isAdmin) &&
      !maintenanceBlocked,
  );

  // Ensure bootstrapped admins always have synchronized admin records even if they registered earlier as a member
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
        } else {
          await setDoc(membershipRef, {
            uid: profile.uid,
            username: profile.username,
            displayName: profile.displayName,
            status: 'approved',
            role: 'admin',
            inviteCode: profile.inviteCode || 'FOUNDER',
            reviewedBy: profile.uid,
            createdAt: now,
            updatedAt: now,
          });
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
    profile?.username,
    profile?.displayName,
    profile?.inviteCode,
    hasAdminDoc,
  ]);

  // Redirect non-admins if an admin disables the currently active module
  useEffect(() => {
    if (!settings?.disabledModules?.length || isAdmin) return;
    const alwaysAllowed = new Set<NavSection>(['feed', 'profile', 'settings', 'notifications']);
    if (!alwaysAllowed.has(activeTab) && settings.disabledModules.includes(activeTab)) {
      setActiveTab('feed');
    }
  }, [settings?.disabledModules, activeTab, isAdmin]);

  // 3. Online/offline presence + once-per-session login log & notification
  useEffect(() => {
    if (!isApproved || !profile) return;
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
      if (!alreadyLogged) {
        sessionStorage.setItem(sessionKey, '1');
      }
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

      void addDoc(collection(db, 'notifications'), {
        recipientUid: profile.uid,
        senderUid: profile.uid,
        type: 'login',
        title: 'New Sign-In Detected',
        body: 'An active session started for your MA² account on this device.',
        linkTab: 'settings',
        read: false,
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
  }, [isApproved, profile?.uid]);

  // 4. Core real-time circle subscriptions (V1 + V2 + V3)
  useEffect(() => {
    if (!isApproved || !profile) return;

    const unsubs: (() => void)[] = [];

    // Approved friends directory
    unsubs.push(
      onSnapshot(
        query(collection(db, 'profiles'), where('status', '==', 'approved'), limit(100)),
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
          limit(50),
        ),
        (snap) => {
          setConversations(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'conversations'),
      ),
    );

    // Friendship Space & Media Gallery posts
    unsubs.push(
      onSnapshot(
        query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(80)),
        (snap) => {
          setPosts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GalleryPost, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'posts'),
      ),
    );

    // Announcements
    unsubs.push(
      onSnapshot(
        query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => {
          setAnnouncements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'announcements'),
      ),
    );

    // Events
    unsubs.push(
      onSnapshot(
        query(collection(db, 'events'), orderBy('eventDate', 'asc'), limit(60)),
        (snap) => {
          setEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CircleEvent, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'events'),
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
                // Ignore unsupported browser Notification calls
              }
            }
          }

          setNotifications(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
      ),
    );

    // V2: Stories
    unsubs.push(
      onSnapshot(
        query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          setStories(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoryItem, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'stories'),
      ),
    );

    // V2: Rooms
    unsubs.push(
      onSnapshot(
        query(collection(db, 'rooms'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => {
          setRooms(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CircleRoom, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'rooms'),
      ),
    );

    // V2: Polls
    unsubs.push(
      onSnapshot(
        query(collection(db, 'polls'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => {
          setPolls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CirclePoll, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'polls'),
      ),
    );

    // V2: Mini-Games
    unsubs.push(
      onSnapshot(
        query(collection(db, 'game_scores'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => {
          setGameScores(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GameScore, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'game_scores'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'game_matches'), orderBy('updatedAt', 'desc'), limit(25)),
        (snap) => {
          setGameMatches(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GameMatch, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'game_matches'),
      ),
    );

    // V2: Study Hub
    unsubs.push(
      onSnapshot(
        query(collection(db, 'study_schedule'), limit(60)),
        (snap) => {
          setStudySchedule(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyScheduleSlot, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'study_schedule'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'study_goals'), limit(100)),
        (snap) => {
          setStudyGoals(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyGoal, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'study_goals'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'study_sessions'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => {
          setStudySessions(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudySession, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'study_sessions'),
      ),
    );

    // V3: Universe Rooms
    unsubs.push(
      onSnapshot(
        query(collection(db, 'universe_rooms'), limit(60)),
        (snap) => {
          setUniverseRooms(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UniverseRoom, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'universe_rooms'),
      ),
    );

    // V3: Calls (Rule-aligned: Admins list all, members list calls where invitedUids contains self)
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

    // V3: Workspaces (Rule-aligned: Admins list all, members merge circle-wide + allowedUids docs)
    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'workspaces'), limit(60)),
          (snap) => {
            setWorkspaces(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceDoc, 'id'>) })),
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'workspaces'),
        ),
      );
    } else {
      let circleDocs: WorkspaceDoc[] = [];
      let restrictedDocs: WorkspaceDoc[] = [];
      const syncMerged = () => {
        const map = new Map<string, WorkspaceDoc>();
        for (const w of circleDocs) map.set(w.id, w);
        for (const w of restrictedDocs) map.set(w.id, w);
        setWorkspaces(Array.from(map.values()));
      };
      unsubs.push(
        onSnapshot(
          query(collection(db, 'workspaces'), where('visibility', '==', 'circle'), limit(50)),
          (snap) => {
            circleDocs = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<WorkspaceDoc, 'id'>),
            }));
            syncMerged();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'workspaces'),
        ),
      );
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'workspaces'),
            where('allowedUids', 'array-contains', profile.uid),
            limit(40),
          ),
          (snap) => {
            restrictedDocs = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<WorkspaceDoc, 'id'>),
            }));
            syncMerged();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'workspaces'),
        ),
      );
    }

    // V3: Workspace Tasks
    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspace_tasks'), limit(100)),
        (snap) => {
          setWorkspaceTasks(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceTask, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'workspace_tasks'),
      ),
    );

    // V3: Gamification Profiles & Personal XP Claims
    unsubs.push(
      onSnapshot(
        query(collection(db, 'gamification_profiles'), limit(100)),
        (snap) => {
          setGamificationProfiles(snap.docs.map((d) => d.data() as GamificationProfile));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'gamification_profiles'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'xp_claims'), where('uid', '==', profile.uid), limit(80)),
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<XpClaim, 'id'>) }))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setMyXpClaims(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'xp_claims'),
      ),
    );

    // V3: Celebrations
    unsubs.push(
      onSnapshot(
        query(collection(db, 'celebrations'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          setCelebrations(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CelebrationItem, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'celebrations'),
      ),
    );

    // V3: Vibes Playlists
    unsubs.push(
      onSnapshot(
        query(collection(db, 'playlists'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => {
          setPlaylists(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MusicPlaylist, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'playlists'),
      ),
    );

    // V3: Memory Map Pins
    unsubs.push(
      onSnapshot(
        query(collection(db, 'memory_pins'), orderBy('createdAt', 'desc'), limit(80)),
        (snap) => {
          setMemoryPins(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemoryPin, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'memory_pins'),
      ),
    );

    // V3: Social Experience Wall
    unsubs.push(
      onSnapshot(
        query(collection(db, 'appreciations'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          setAppreciations(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppreciationNote, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'appreciations'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'suggestions'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          setSuggestions(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SuggestionItem, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'suggestions'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'bucket_list'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          setBucketList(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BucketListItem, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'bucket_list'),
      ),
    );

    return () => {
      for (const u of unsubs) u();
    };
  }, [isApproved, profile?.uid, isAdmin]);

  // 5. Admin-only real-time subscriptions
  useEffect(() => {
    if (!isApproved || !isAdmin) {
      setAllProfiles([]);
      setInvitations([]);
      setReports([]);
      setLoginLogs([]);
      setAuditLogs([]);
      return;
    }

    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'profiles'), limit(150)),
        (snap) => setAllProfiles(snap.docs.map((d) => d.data() as Profile)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'profiles'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'invitations'), limit(100)),
        (snap) => setInvitations(snap.docs.map((d) => d.data() as Invitation)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'invitations'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'reports'), limit(100)),
        (snap) =>
          setReports(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ContentReport, 'id'>) })),
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'reports'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'login_logs'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) =>
          setLoginLogs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoginLog, 'id'>) })),
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'login_logs'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) =>
          setAuditLogs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) })),
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'audit_logs'),
      ),
    );

    return () => {
      for (const u of unsubs) u();
    };
  }, [isApproved, isAdmin]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );
  const unreadMessages = useMemo(
    () => notifications.filter((n) => !n.read && n.type === 'message').length,
    [notifications],
  );
  const pendingApprovalsCount = useMemo(
    () => allProfiles.filter((p) => p.status === 'pending').length,
    [allProfiles],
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
      setActiveTab('messages');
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
      setActiveTab('messages');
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
          body: `${profile.displayName} is calling you ("${title.trim().slice(0, 60) || 'MA² Connect'}")`,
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
      {!isApproved || !profile ? (
        <div className="min-h-screen relative">
          <AmbientBackdrop />
          <AuthGate
            firebaseUser={firebaseUser}
            profile={profile}
            authLoading={authLoading}
            profileLoading={profileLoading}
            settings={settings}
            maintenanceBlocked={maintenanceBlocked}
            onProfileCreated={() => setActiveTab('universe')}
          />
        </div>
      ) : (
        <div className="min-h-screen relative">
          <AmbientBackdrop />
          {['messages', 'connect', 'stories', 'settings'].includes(activeTab) ? (
            <ChatAppShell
              currentUser={profile}
              activeTab={activeTab}
              onSelectTab={(tab) => {
                if (tab !== 'connect') setLastNonConnectTab(tab);
                setActiveTab(tab);
              }}
              unreadMessages={unreadMessages}
              incomingCall={incomingCall}
              onJoinCall={(callId) => {
                setPendingCallId(callId);
                setActiveTab('connect');
              }}
              onDismissCall={handleDismissIncomingCall}
            >
              {activeTab === 'stories' && (
                <StoriesView
                  currentUser={profile}
                  isAdmin={isAdmin}
                  friends={friends}
                  stories={stories}
                  settings={settings}
                />
              )}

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

              {activeTab === 'settings' && <SettingsView profile={profile} />}
            </ChatAppShell>
          ) : (
            <AppShell
              profile={profile}
              isAdmin={isAdmin}
              activeTab={activeTab}
              onSelectTab={(tab) => {
                if (tab === 'admin' && !isAdmin) return;
                if (tab !== 'connect') setLastNonConnectTab(tab);
                setActiveTab(tab);
              }}
              unreadNotifications={unreadNotifications}
              unreadMessages={unreadMessages}
              pendingApprovalsCount={pendingApprovalsCount}
              settings={settings}
              incomingCall={incomingCall}
              onJoinCall={(callId) => {
                setPendingCallId(callId);
                setActiveTab('connect');
              }}
              onDismissCall={handleDismissIncomingCall}
            >
            {activeTab === 'universe' && (
              <UniverseView
                currentUser={profile}
                friends={friends}
                universeRooms={universeRooms}
                onStartDirectChat={handleStartDirectChat}
              />
            )}

            {activeTab === 'home' && (
              <HomeView
                profile={profile}
                settings={settings}
                approvedCount={friends.length}
                onlineCount={friends.filter((f) => f.isOnline).length}
                postsCount={posts.length}
                eventsCount={events.length}
                onNavigate={setActiveTab}
              />
            )}

            {activeTab === 'feed' && (
              <FeedView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                posts={posts}
                settings={settings}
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

            {activeTab === 'workspace' && (
              <WorkspaceView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                workspaces={workspaces}
                tasks={workspaceTasks}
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

            {activeTab === 'vibes' && (
              <VibesView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                playlists={playlists}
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

            {activeTab === 'map' && (
              <MemoryMapView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                memoryPins={memoryPins}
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

            {activeTab === 'activity' && (
              <LiveActivityView
                currentUser={profile}
                friends={friends}
                posts={posts}
                stories={stories}
                announcements={announcements}
                events={events}
                rooms={rooms}
                polls={polls}
                onNavigate={setActiveTab}
                onStartDirectChat={handleStartDirectChat}
              />
            )}

            {activeTab === 'friends' && (
              <FriendsView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                onStartDirectChat={handleStartDirectChat}
                onStartCall={handleStartCallShortcut}
                onNavigate={setActiveTab}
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

            {activeTab === 'announcements' && (
              <AnnouncementsView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                announcements={announcements}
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

            {activeTab === 'gamification' && (
              <GamificationView
                currentUser={profile}
                friends={friends}
                gamificationProfiles={gamificationProfiles}
                myXpClaims={myXpClaims}
                posts={posts}
                stories={stories}
                gameScores={gameScores}
                studySessions={studySessions}
                workspaceTasks={workspaceTasks}
              />
            )}

            {activeTab === 'games' && (
              <GamesView
                currentUser={profile}
                friends={friends}
                scores={gameScores}
                matches={gameMatches}
              />
            )}

            {activeTab === 'study' && (
              <StudyView
                currentUser={profile}
                isAdmin={isAdmin}
                friends={friends}
                schedule={studySchedule}
                goals={studyGoals}
                sessions={studySessions}
              />
            )}

            {activeTab === 'randomizer' && (
              <RandomizerView currentUser={profile} friends={friends} />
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

            {activeTab === 'archive' && (
              <ArchiveView
                currentUser={profile}
                isAdmin={isAdmin}
                posts={posts}
                announcements={announcements}
                workspaces={workspaces}
                events={events}
                memoryPins={memoryPins}
                studySessions={studySessions}
              />
            )}

            {activeTab === 'digital_id' && (
              <DigitalIdView currentUser={profile} friends={friends} />
            )}

            {activeTab === 'notifications' && (
              <NotificationsView notifications={notifications} onNavigate={setActiveTab} />
            )}

            {activeTab === 'profile' && (
              <ProfileView
                profile={profile}
                friends={friends}
                posts={posts}
                events={events}
                gameScores={gameScores}
                studySessions={studySessions}
                onNavigate={setActiveTab}
              />
            )}

            {activeTab === 'settings' && <SettingsView profile={profile} />}

            {activeTab === 'admin' && isAdmin && (
              <AdminView
                currentUser={profile}
                allProfiles={allProfiles}
                invitations={invitations}
                reports={reports}
                posts={posts}
                stories={stories}
                rooms={rooms}
                polls={polls}
                announcements={announcements}
                events={events}
                loginLogs={loginLogs}
                auditLogs={auditLogs}
                workspaces={workspaces}
                calls={calls}
                suggestions={suggestions}
                settings={settings}
                onNavigate={setActiveTab}
              />
            )}
          </AppShell>
          )}

          {/* Single stable ConnectView instance so active WebRTC calls survive shell transitions */}
          {(activeTab === 'connect' || liveCallId !== null) && (
            <div
              className={
                activeTab === 'connect'
                  ? 'fixed inset-x-0 top-14 sm:top-16 bottom-16 z-20 overflow-y-auto p-2.5 sm:p-5 lg:p-6'
                  : 'contents'
              }
            >
              <div className={activeTab === 'connect' ? 'max-w-6xl mx-auto' : 'contents'}>
                <ConnectView
                  currentUser={profile}
                  isAdmin={isAdmin}
                  friends={friends}
                  calls={calls}
                  initialCallId={pendingCallId}
                  onClearInitialCallId={() => setPendingCallId(null)}
                  isFloatingPip={activeTab !== 'connect'}
                  onActiveCallChange={setLiveCallId}
                  onMinimizeToPip={() => setActiveTab(lastNonConnectTab)}
                  onOpenConnect={() => setActiveTab('connect')}
                  onOpenArchive={() => setActiveTab('archive')}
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
