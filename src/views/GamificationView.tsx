import { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  Award,
  CheckCircle2,
  Crown,
  Flame,
  Gift,
  History,
  Lock,
  Sparkles,
  Star,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import { OperationType, db, formatRelativeTime, handleFirestoreError } from '../lib/firebase';
import type {
  GalleryPost,
  GamificationProfile,
  GameScore,
  Profile,
  StoryItem,
  StudySession,
  WorkspaceTask,
  XpClaim,
} from '../types/ma2';
import { UNLOCKABLE_FRAMES, getFrameClass } from '../components/CustomAvatar';
import { MemberAvatar } from '../components/MemberAvatar';

interface GamificationViewProps {
  currentUser: Profile;
  friends: Profile[];
  gamificationProfiles: GamificationProfile[];
  myXpClaims: XpClaim[];
  posts: GalleryPost[];
  stories: StoryItem[];
  gameScores: GameScore[];
  studySessions: StudySession[];
  workspaceTasks: WorkspaceTask[];
}

function getDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`;
}

function getMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getWeekKey(): string {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const days = Math.floor((now.getTime() - start.getTime()) / 86400000);
  const week = Math.ceil((days + start.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

function computeLevel(xp: number): number {
  return Math.max(1, Math.min(200, Math.floor(xp / 250) + 1));
}

export function GamificationView({
  currentUser,
  friends,
  gamificationProfiles,
  myXpClaims,
  posts,
  stories,
  gameScores,
  studySessions,
  workspaceTasks,
}: GamificationViewProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const dateKey = useMemo(() => getDateKey(), []);
  const monthKey = useMemo(() => getMonthKey(), []);
  const weekKey = useMemo(() => getWeekKey(), []);

  const myGamification = useMemo(
    () => gamificationProfiles.find((g) => g.uid === currentUser.uid) || null,
    [gamificationProfiles, currentUser.uid],
  );

  // Auto-initialize gamification_profiles/{uid} on first visit (starts cleanly at 0 XP, Level 1)
  useEffect(() => {
    if (myGamification) return;
    let cancelled = false;
    const initProfile = async () => {
      try {
        await setDoc(doc(db, 'gamification_profiles', currentUser.uid), {
          uid: currentUser.uid,
          displayName: currentUser.displayName,
          username: currentUser.username,
          totalXp: 0,
          monthlyXp: 0,
          monthKey,
          level: 1,
          streakDays: 1,
          unlockedBadges: [],
          unlockedDecorations: ['classic'],
          lastClaimId: '',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (!cancelled) {
          console.warn('Gamification profile init deferred:', err);
        }
      }
    };
    void initProfile();
    return () => {
      cancelled = true;
    };
  }, [myGamification, currentUser.uid, currentUser.displayName, currentUser.username, monthKey]);

  const claimedKeys = useMemo(
    () => new Set(myXpClaims.map((c) => c.actionKey)),
    [myXpClaims],
  );

  // Real activity metrics for fair eligibility checks
  const myPostsToday = useMemo(
    () =>
      posts.filter(
        (p) =>
          p.authorId === currentUser.uid &&
          p.createdAt &&
          new Date(p.createdAt.toMillis()).toISOString().slice(0, 10) === dateKey,
      ).length,
    [posts, currentUser.uid, dateKey],
  );
  const myStoriesToday = useMemo(
    () =>
      stories.filter(
        (s) =>
          s.authorId === currentUser.uid &&
          s.createdAt &&
          new Date(s.createdAt.toMillis()).toISOString().slice(0, 10) === dateKey,
      ).length,
    [stories, currentUser.uid, dateKey],
  );
  const myStudyMinutesToday = useMemo(
    () =>
      studySessions
        .filter((s) => s.uid === currentUser.uid && s.dateKey === dateKey)
        .reduce((acc, s) => acc + s.minutes, 0),
    [studySessions, currentUser.uid, dateKey],
  );
  const myGameWinsOrPlays = useMemo(
    () => gameScores.filter((s) => s.uid === currentUser.uid).length,
    [gameScores, currentUser.uid],
  );
  const myDoneTasks = useMemo(
    () =>
      workspaceTasks.filter(
        (t) => (t.assigneeUid === currentUser.uid || t.creatorUid === currentUser.uid) && t.status === 'done',
      ).length,
    [workspaceTasks, currentUser.uid],
  );
  const myTotalPosts = useMemo(
    () => posts.filter((p) => p.authorId === currentUser.uid).length,
    [posts, currentUser.uid],
  );
  const myTotalStudyMinutes = useMemo(
    () =>
      studySessions
        .filter((s) => s.uid === currentUser.uid)
        .reduce((acc, s) => acc + s.minutes, 0),
    [studySessions, currentUser.uid],
  );

  const dailyChallenges = useMemo(
    () => [
      {
        actionKey: `daily_${dateKey}_checkin`,
        title: 'Daily Orbit Check-In',
        description: 'Log in to MA² Universe and claim today’s presence bonus.',
        xp: 40,
        eligible: true,
        progressLabel: 'Ready today',
      },
      {
        actionKey: `daily_${dateKey}_share`,
        title: 'Share a Moment or Story',
        description: 'Post a status/photo in Friendship Space or upload a 24h story today.',
        xp: 65,
        eligible: myPostsToday + myStoriesToday >= 1,
        progressLabel: `${myPostsToday + myStoriesToday}/1 shared today`,
      },
      {
        actionKey: `daily_${dateKey}_study`,
        title: 'Focused Study Sprint',
        description: 'Log at least 15 minutes in MA² Study Zone today.',
        xp: 80,
        eligible: myStudyMinutesToday >= 15,
        progressLabel: `${myStudyMinutesToday}/15 mins today`,
      },
    ],
    [dateKey, myPostsToday, myStoriesToday, myStudyMinutesToday],
  );

  const weeklyMissions = useMemo(
    () => [
      {
        actionKey: `weekly_${weekKey}_arena`,
        title: 'Gaming Arena Challenger',
        description: 'Record at least 3 scores in MA² Gaming Zone.',
        xp: 140,
        eligible: myGameWinsOrPlays >= 3,
        progressLabel: `${Math.min(3, myGameWinsOrPlays)}/3 games logged`,
      },
      {
        actionKey: `weekly_${weekKey}_workspace`,
        title: 'Circle Collaborator',
        description: 'Complete at least 1 assigned task in MA² Workspace.',
        xp: 120,
        eligible: myDoneTasks >= 1,
        progressLabel: `${Math.min(1, myDoneTasks)}/1 task completed`,
      },
      {
        actionKey: `weekly_${weekKey}_memory_keeper`,
        title: 'Storyteller of the Week',
        description: 'Publish at least 3 posts in Friendship Space or Gallery.',
        xp: 160,
        eligible: myTotalPosts >= 3,
        progressLabel: `${Math.min(3, myTotalPosts)}/3 posts shared`,
      },
    ],
    [weekKey, myGameWinsOrPlays, myDoneTasks, myTotalPosts],
  );

  const achievementBadges = useMemo(
    () => [
      {
        id: 'badge_pioneer',
        actionKey: 'badge_pioneer',
        title: 'MA² Pioneer',
        description: 'Joined the private circle and activated your Digital Universe.',
        xp: 100,
        earned: true,
      },
      {
        id: 'badge_chronicler',
        actionKey: 'badge_chronicler',
        title: 'Circle Chronicler',
        description: 'Share 5+ posts or memories with friends.',
        xp: 150,
        earned: myTotalPosts >= 5,
      },
      {
        id: 'badge_scholar',
        actionKey: 'badge_scholar',
        title: 'Deep Focus Scholar',
        description: 'Accumulate 120+ study minutes in Study Zone.',
        xp: 180,
        earned: myTotalStudyMinutes >= 120,
      },
      {
        id: 'badge_champion',
        actionKey: 'badge_champion',
        title: 'Arena Contender',
        description: 'Log 5+ mini-game scores in Gaming Zone.',
        xp: 150,
        earned: myGameWinsOrPlays >= 5,
      },
      {
        id: 'badge_architect',
        actionKey: 'badge_architect',
        title: 'Workspace Builder',
        description: 'Finish 2+ collaborative tasks in Workspace.',
        xp: 175,
        earned: myDoneTasks >= 2,
      },
    ],
    [myTotalPosts, myTotalStudyMinutes, myGameWinsOrPlays, myDoneTasks],
  );

  // Circle weekly/monthly competition goal
  const circleCompetitionTarget = 2500;
  const circleMonthlyXp = useMemo(
    () =>
      gamificationProfiles
        .filter((g) => g.monthKey === monthKey)
        .reduce((sum, g) => sum + (g.monthlyXp || 0), 0),
    [gamificationProfiles, monthKey],
  );
  const circleCompetitionPct = Math.min(
    100,
    Math.round((circleMonthlyXp / circleCompetitionTarget) * 100),
  );

  const handleClaimXp = async (params: {
    actionKey: string;
    category: XpClaim['category'];
    xp: number;
    title: string;
    periodKey: string;
    badgeId?: string;
  }) => {
    if (!myGamification) {
      setError('Initializing your XP profile—please try again in a moment.');
      return;
    }
    if (claimedKeys.has(params.actionKey)) {
      setError('You have already claimed this reward.');
      return;
    }

    setBusyAction(params.actionKey);
    setError('');
    setNotice('');

    const claimId = `${currentUser.uid}_${params.actionKey}`;
    const safeXp = Math.min(250, Math.max(5, params.xp));
    const newTotalXp = (myGamification.totalXp || 0) + safeXp;
    const isSameMonth = myGamification.monthKey === monthKey;
    const newMonthlyXp = (isSameMonth ? myGamification.monthlyXp || 0 : 0) + safeXp;
    const newLevel = computeLevel(newTotalXp);

    const nextBadges = params.badgeId
      ? Array.from(new Set([...(myGamification.unlockedBadges || []), params.badgeId]))
      : myGamification.unlockedBadges || [];

    const unlockedFrames = UNLOCKABLE_FRAMES.filter((f) => newLevel >= f.minLevel).map((f) => f.id);
    const nextDecorations = Array.from(
      new Set([...(myGamification.unlockedDecorations || ['classic']), ...unlockedFrames]),
    );

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'xp_claims', claimId), {
        uid: currentUser.uid,
        actionKey: params.actionKey,
        category: params.category,
        xpAwarded: safeXp,
        title: params.title,
        periodKey: params.periodKey,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'gamification_profiles', currentUser.uid), {
        displayName: currentUser.displayName,
        username: currentUser.username,
        totalXp: newTotalXp,
        monthlyXp: newMonthlyXp,
        monthKey,
        level: newLevel,
        streakDays:
          params.actionKey.endsWith('_checkin')
            ? (myGamification.streakDays || 0) + 1
            : myGamification.streakDays || 1,
        unlockedBadges: nextBadges,
        unlockedDecorations: nextDecorations,
        lastClaimId: claimId,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      // Also sync newly unlocked frames to main Profile document
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        unlockedFrames: nextDecorations,
        updatedAt: serverTimestamp(),
      });

      setNotice(`+${safeXp} XP awarded for "${params.title}"! Level ${newLevel}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim XP right now.');
      handleFirestoreError(err, OperationType.WRITE, `xp_claims/${claimId}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleEquipFrame = async (frameId: string) => {
    setError('');
    try {
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        activeFrame: frameId,
        updatedAt: serverTimestamp(),
      });
      setNotice(`Profile decoration "${frameId.replace(/_/g, ' ')}" equipped!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${currentUser.uid}`);
    }
  };

  const leaderboard = useMemo(
    () =>
      [...gamificationProfiles].sort(
        (a, b) => (b.monthlyXp || 0) - (a.monthlyXp || 0) || (b.totalXp || 0) - (a.totalXp || 0),
      ),
    [gamificationProfiles],
  );

  const currentXp = myGamification?.totalXp || 0;
  const currentLevel = myGamification?.level || computeLevel(currentXp);
  const xpIntoLevel = currentXp % 250;
  const levelProgressPct = Math.round((xpIntoLevel / 250) * 100);

  return (
    <div className="space-y-6">
      {/* Level & XP Command Header */}
      <div className="ma2-glass rounded-3xl p-5 sm:p-6 relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className={`p-1 rounded-2xl ${getFrameClass(currentUser.activeFrame)}`}>
              <MemberAvatar
                src={currentUser.avatarUrl}
                name={currentUser.displayName}
                size="lg"
                isOnline
                showPresence
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  Level {currentLevel} Explorer
                </h2>
                <span className="text-xs font-mono px-2.5 py-0.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 inline-flex items-center gap-1 tabular-nums">
                  <Flame className="w-3.5 h-3.5" />
                  {myGamification?.streakDays || 1}d streak
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                Verified deterministic XP claims prevent duplicates—every reward is tied to real circle participation.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:min-w-[320px]">
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/[0.04] p-3">
              <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">Total XP</p>
              <p className="font-display text-xl font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                {currentXp}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/[0.04] p-3">
              <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">Monthly</p>
              <p className="font-display text-xl font-bold text-violet-600 dark:text-violet-400 tabular-nums">
                {myGamification?.monthKey === monthKey ? myGamification?.monthlyXp || 0 : 0}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/[0.04] p-3">
              <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">Badges</p>
              <p className="font-display text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {myGamification?.unlockedBadges?.length || 0}/{achievementBadges.length}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Progress to Level {currentLevel + 1}
            </span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {xpIntoLevel} / 250 XP ({levelProgressPct}%)
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 via-violet-500 to-cyan-400 transition-all duration-500"
              style={{ width: `${levelProgressPct}%` }}
            />
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Daily Challenges & Weekly Missions */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="ma2-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" />
              Daily Challenges ({dateKey})
            </h3>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              1 claim / day
            </span>
          </div>
          <div className="space-y-3">
            {dailyChallenges.map((c) => {
              const claimed = claimedKeys.has(c.actionKey);
              return (
                <div
                  key={c.actionKey}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{c.title}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{c.description}</p>
                    <p className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                      {c.progressLabel} • +{c.xp} XP
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={claimed || !c.eligible || busyAction === c.actionKey}
                    onClick={() =>
                      void handleClaimXp({
                        actionKey: c.actionKey,
                        category: 'daily',
                        xp: c.xp,
                        title: c.title,
                        periodKey: dateKey,
                      })
                    }
                    className={`px-3.5 py-2 rounded-xl text-xs font-medium shrink-0 inline-flex items-center gap-1.5 min-h-[40px] ${
                      claimed
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : c.eligible
                          ? 'bg-blue-600 hover:bg-blue-500 text-white'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {claimed ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Claimed
                      </>
                    ) : busyAction === c.actionKey ? (
                      'Claiming...'
                    ) : c.eligible ? (
                      <>
                        <Gift className="w-3.5 h-3.5" />
                        Claim +{c.xp} XP
                      </>
                    ) : (
                      'In Progress'
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section className="ma2-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Target className="w-4 h-4 text-violet-500" />
              Weekly Missions ({weekKey})
            </h3>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Big XP boosts
            </span>
          </div>
          <div className="space-y-3">
            {weeklyMissions.map((m) => {
              const claimed = claimedKeys.has(m.actionKey);
              return (
                <div
                  key={m.actionKey}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{m.title}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{m.description}</p>
                    <p className="text-[11px] font-mono text-violet-600 dark:text-violet-400">
                      {m.progressLabel} • +{m.xp} XP
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={claimed || !m.eligible || busyAction === m.actionKey}
                    onClick={() =>
                      void handleClaimXp({
                        actionKey: m.actionKey,
                        category: 'weekly',
                        xp: m.xp,
                        title: m.title,
                        periodKey: weekKey,
                      })
                    }
                    className={`px-3.5 py-2 rounded-xl text-xs font-medium shrink-0 inline-flex items-center gap-1.5 min-h-[40px] ${
                      claimed
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : m.eligible
                          ? 'bg-violet-600 hover:bg-violet-500 text-white'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {claimed ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Claimed
                      </>
                    ) : busyAction === m.actionKey ? (
                      'Claiming...'
                    ) : m.eligible ? (
                      <>
                        <Gift className="w-3.5 h-3.5" />
                        Claim +{m.xp} XP
                      </>
                    ) : (
                      'In Progress'
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Achievement Badges + Unlockable Avatar/ID Frames */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="ma2-glass rounded-3xl p-5 space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Award className="w-4 h-4 text-blue-500" />
            Achievement Badges
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {achievementBadges.map((b) => {
              const claimed = claimedKeys.has(b.actionKey);
              return (
                <div
                  key={b.id}
                  className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 ${
                    claimed
                      ? 'border-emerald-500/35 bg-emerald-500/10'
                      : b.earned
                        ? 'border-blue-500/35 bg-blue-500/10'
                        : 'border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-white/[0.02] opacity-80'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        {b.title}
                      </span>
                      {claimed ? (
                        <Star className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                      {b.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={claimed || !b.earned || busyAction === b.actionKey}
                    onClick={() =>
                      void handleClaimXp({
                        actionKey: b.actionKey,
                        category: 'badge',
                        xp: b.xp,
                        title: `Badge: ${b.title}`,
                        periodKey: 'lifetime',
                        badgeId: b.id,
                      })
                    }
                    className={`w-full py-1.5 rounded-xl text-[11px] font-medium ${
                      claimed
                        ? 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-200'
                        : b.earned
                          ? 'bg-blue-600 hover:bg-blue-500 text-white'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                    }`}
                  >
                    {claimed ? 'Badge Unlocked' : b.earned ? `Unlock (+${b.xp} XP)` : 'Locked'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section className="ma2-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-500" />
              Unlockable Profile Decorations
            </h3>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Level unlocks
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {UNLOCKABLE_FRAMES.map((frame) => {
              const unlocked = currentLevel >= frame.minLevel;
              const active = (currentUser.activeFrame || 'classic') === frame.id;
              return (
                <div
                  key={frame.id}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl bg-slate-900 shrink-0 ${frame.className}`} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {frame.label}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Min Level {frame.minLevel}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!unlocked || active}
                    onClick={() => void handleEquipFrame(frame.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-medium shrink-0 ${
                      active
                        ? 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : unlocked
                          ? 'bg-blue-600 hover:bg-blue-500 text-white'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {active ? 'Equipped' : unlocked ? 'Equip' : `Lv.${frame.minLevel}`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Group Competition + Monthly Leaderboard + Personal XP History */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 ma2-glass rounded-3xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-500" />
                Monthly Leaderboard &amp; Circle Challenge ({monthKey})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Combined circle XP toward the monthly milestone ({circleMonthlyXp} / {circleCompetitionTarget} XP)
              </p>
            </div>
            {circleMonthlyXp >= 500 && !claimedKeys.has(`competition_${monthKey}_500`) && (
              <button
                type="button"
                disabled={busyAction === `competition_${monthKey}_500`}
                onClick={() =>
                  void handleClaimXp({
                    actionKey: `competition_${monthKey}_500`,
                    category: 'competition',
                    xp: 125,
                    title: `Circle Milestone (${monthKey})`,
                    periodKey: monthKey,
                  })
                }
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold shrink-0"
              >
                Claim Circle Bonus (+125 XP)
              </button>
            )}
          </div>

          <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 via-violet-500 to-blue-500 transition-all"
              style={{ width: `${circleCompetitionPct}%` }}
            />
          </div>

          <div className="space-y-2">
            {leaderboard.map((entry, idx) => {
              const member = friends.find((f) => f.uid === entry.uid);
              return (
                <div
                  key={entry.uid}
                  className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                    entry.uid === currentUser.uid
                      ? 'border-blue-500/40 bg-blue-500/10'
                      : 'border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-center font-mono text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      #{idx + 1}
                    </span>
                    <MemberAvatar
                      src={member?.avatarUrl || ''}
                      name={entry.displayName}
                      size="sm"
                      isOnline={member?.isOnline}
                      showPresence
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {entry.displayName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        Lv.{entry.level} • @{entry.username}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                      {entry.monthKey === monthKey ? entry.monthlyXp : 0} XP
                    </p>
                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Total: {entry.totalXp} XP
                    </p>
                  </div>
                </div>
              );
            })}
            {leaderboard.length === 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                Claim your first challenge to appear on the monthly leaderboard.
              </p>
            )}
          </div>
        </section>

        <section className="ma2-glass rounded-3xl p-5 space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-500" />
            Personal Achievement History
          </h3>
          <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
            {myXpClaims.map((claim) => (
              <div
                key={claim.id}
                className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/[0.03] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                    {claim.title}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {claim.category} • {formatRelativeTime(claim.createdAt)}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                  +{claim.xpAwarded}
                </span>
              </div>
            ))}
            {myXpClaims.length === 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                No XP claims recorded yet. Start with today’s Orbit Check-In!
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
