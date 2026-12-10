import { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flame,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type { Profile, StudyGoal, StudyScheduleSlot, StudySession } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface StudyViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  schedule: StudyScheduleSlot[];
  goals: StudyGoal[];
  sessions: StudySession[];
}

const DAYS: StudyScheduleSlot['dayOfWeek'][] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function StudyView({
  currentUser,
  isAdmin,
  friends,
  schedule,
  goals,
  sessions,
}: StudyViewProps) {
  const todayKey = new Date().toISOString().slice(0, 10);

  // Study Focus Timer
  const [presetMinutes, setPresetMinutes] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [focusSubject, setFocusSubject] = useState('Deep Focus');
  const [activeGoalId, setActiveGoalId] = useState('');
  const [timerNotice, setTimerNotice] = useState('');

  // Shared Timetable Form
  const [slotFormOpen, setSlotFormOpen] = useState(false);
  const [slotDay, setSlotDay] = useState<StudyScheduleSlot['dayOfWeek']>('Mon');
  const [slotSubject, setSlotSubject] = useState('');
  const [slotStart, setSlotStart] = useState('18:00');
  const [slotEnd, setSlotEnd] = useState('19:30');
  const [slotNote, setSlotNote] = useState('');

  // Daily Goal Form
  const [goalSubject, setGoalSubject] = useState('');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalMinutes, setGoalMinutes] = useState(60);

  // Timer tick
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          void logStudyMinutes(presetMinutes, focusSubject || 'Focus Sprint');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, presetMinutes, focusSubject]);

  const logStudyMinutes = async (minutes: number, subject: string) => {
    if (minutes < 1) return;
    try {
      await addDoc(collection(db, 'study_sessions'), {
        uid: currentUser.uid,
        displayName: currentUser.displayName,
        subject: subject.trim().slice(0, 64) || 'Focus',
        minutes: Math.min(480, Math.max(1, Math.round(minutes))),
        dateKey: todayKey,
        sharedGroup: true,
        createdAt: serverTimestamp(),
      });

      if (activeGoalId) {
        const g = goals.find((item) => item.id === activeGoalId && item.uid === currentUser.uid);
        if (g) {
          const nextDone = g.completedMinutes + minutes;
          await updateDoc(doc(db, 'study_goals', g.id), {
            completedMinutes: nextDone,
            completed: nextDone >= g.targetMinutes,
            updatedAt: serverTimestamp(),
          });
        }
      }

      setTimerNotice(`Logged ${minutes} study minutes for ${subject}!`);
      setTimeout(() => setTimerNotice(''), 4000);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'study_sessions');
    }
  };

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotSubject.trim()) return;
    try {
      await addDoc(collection(db, 'study_schedule'), {
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        subject: slotSubject.trim().slice(0, 80),
        dayOfWeek: slotDay,
        startTime: slotStart,
        endTime: slotEnd,
        roomNote: slotNote.trim().slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSlotSubject('');
      setSlotNote('');
      setSlotFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'study_schedule');
    }
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim() || !goalSubject.trim()) return;
    try {
      await addDoc(collection(db, 'study_goals'), {
        uid: currentUser.uid,
        displayName: currentUser.displayName,
        subject: goalSubject.trim().slice(0, 64),
        title: goalTitle.trim().slice(0, 140),
        targetMinutes: Math.min(1440, Math.max(5, Number(goalMinutes) || 30)),
        completedMinutes: 0,
        completed: false,
        dateKey: todayKey,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setGoalTitle('');
      setGoalSubject('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'study_goals');
    }
  };

  const toggleGoalComplete = async (goal: StudyGoal) => {
    if (goal.uid !== currentUser.uid && !isAdmin) return;
    try {
      await updateDoc(doc(db, 'study_goals', goal.id), {
        completed: !goal.completed,
        completedMinutes: !goal.completed
          ? Math.max(goal.completedMinutes, goal.targetMinutes)
          : goal.completedMinutes,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `study_goals/${goal.id}`);
    }
  };

  // Compute user's study streak (consecutive days ending today or yesterday)
  const myStreak = useMemo(() => {
    const daySet = new Set(
      sessions.filter((s) => s.uid === currentUser.uid).map((s) => s.dateKey),
    );
    let streak = 0;
    const cursor = new Date();
    if (!daySet.has(cursor.toISOString().slice(0, 10))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (daySet.has(cursor.toISOString().slice(0, 10))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }, [sessions, currentUser.uid]);

  // Group Productivity Stats
  const groupStats = useMemo(() => {
    const map = new Map<string, { uid: string; displayName: string; minutes: number }>();
    for (const s of sessions) {
      const existing = map.get(s.uid) || {
        uid: s.uid,
        displayName: s.displayName,
        minutes: 0,
      };
      existing.minutes += s.minutes;
      map.set(s.uid, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.minutes - a.minutes);
  }, [sessions]);

  const myGoals = useMemo(
    () => goals.filter((g) => g.uid === currentUser.uid),
    [goals, currentUser.uid],
  );

  const totalFocusMinutes = sessions
    .filter((s) => s.uid === currentUser.uid)
    .reduce((acc, s) => acc + s.minutes, 0);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const pct =
    presetMinutes > 0
      ? Math.max(0, Math.min(100, Math.round(((presetMinutes * 60 - secondsLeft) / (presetMinutes * 60)) * 100)))
      : 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="ma2-glass rounded-2xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Your Study Streak</p>
            <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {myStreak} {myStreak === 1 ? 'day' : 'days'}
            </p>
          </div>
          <Flame className="w-6 h-6 text-amber-500" />
        </div>
        <div className="ma2-glass rounded-2xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Your Total Focus</p>
            <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {totalFocusMinutes} min
            </p>
          </div>
          <Clock className="w-6 h-6 text-blue-500" />
        </div>
        <div className="ma2-glass rounded-2xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Circle Study Total</p>
            <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {sessions.reduce((acc, s) => acc + s.minutes, 0)} min
            </p>
          </div>
          <Trophy className="w-6 h-6 text-violet-500" />
        </div>
      </section>

      {timerNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{timerNotice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Focus Timer & Goals */}
        <div className="lg:col-span-5 space-y-6">
          <section className="ma2-glass rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-500" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Focus &amp; Pomodoro Timer
                </h3>
              </div>
              <div className="flex gap-1">
                {[15, 25, 45, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={running}
                    onClick={() => {
                      setPresetMinutes(m);
                      setSecondsLeft(m * 60);
                    }}
                    className={`px-2 py-1 rounded-lg font-mono text-[11px] ${
                      presetMinutes === m
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>

            <div className="relative w-44 h-44 mx-auto flex items-center justify-center">
              <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  stroke="currentColor"
                  strokeWidth="8"
                  fill="none"
                  className="text-slate-200 dark:text-white/10"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  stroke="#3b82f6"
                  strokeWidth="8"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={`${(pct / 100) * 326.7} 326.7`}
                  className="transition-all duration-500"
                />
              </svg>
              <div className="absolute text-center">
                <p className="font-mono text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[120px]">
                  {focusSubject}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={focusSubject}
                onChange={(e) => setFocusSubject(e.target.value)}
                placeholder="Subject (e.g. Math)"
                maxLength={64}
                className="px-3 py-2 rounded-xl ma2-input text-xs"
              />
              <select
                value={activeGoalId}
                onChange={(e) => setActiveGoalId(e.target.value)}
                className="px-3 py-2 rounded-xl ma2-input text-xs"
              >
                <option value="">Link to goal (optional)</option>
                {myGoals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.subject}: {g.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setRunning((r) => !r)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {running ? 'Pause' : 'Start Focus'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setSecondsLeft(presetMinutes * 60);
                }}
                className="p-2.5 rounded-xl border border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300"
                aria-label="Reset timer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void logStudyMinutes(presetMinutes, focusSubject || 'Quick Log')}
                className="px-3.5 py-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-medium"
              >
                Log +{presetMinutes}m
              </button>
            </div>
          </section>

          {/* Daily Goals */}
          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-violet-500" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Daily Subject Goals
              </h3>
            </div>

            <form onSubmit={handleAddGoal} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={goalSubject}
                  onChange={(e) => setGoalSubject(e.target.value)}
                  placeholder="Subject"
                  maxLength={64}
                  className="px-3 py-2 rounded-xl ma2-input text-xs"
                />
                <input
                  type="text"
                  required
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder="Goal task..."
                  maxLength={140}
                  className="col-span-2 px-3 py-2 rounded-xl ma2-input text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={goalMinutes}
                  onChange={(e) => setGoalMinutes(Number(e.target.value))}
                  className="w-24 px-3 py-2 rounded-xl ma2-input font-mono text-xs"
                />
                <span className="text-xs text-slate-500 dark:text-slate-400">target minutes</span>
                <button
                  type="submit"
                  className="ml-auto inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Goal
                </button>
              </div>
            </form>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {myGoals.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add your first study goal for today.
                </p>
              ) : (
                myGoals.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 rounded-xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => void toggleGoalComplete(g)}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                    >
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          g.completed ? 'text-emerald-500' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-semibold truncate ${
                            g.completed
                              ? 'line-through text-slate-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {g.subject}: {g.title}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {g.completedMinutes}/{g.targetMinutes} min
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteDoc(doc(db, 'study_goals', g.id))}
                      className="text-slate-400 hover:text-rose-500 p-1"
                      aria-label="Delete goal"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Shared Timetable & Group Productivity */}
        <div className="lg:col-span-7 space-y-6">
          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-blue-500" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Shared Circle Timetable
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSlotFormOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Study Block
              </button>
            </div>

            {slotFormOpen && (
              <form
                onSubmit={handleAddSlot}
                className="p-4 rounded-xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={slotDay}
                    onChange={(e) => setSlotDay(e.target.value as StudyScheduleSlot['dayOfWeek'])}
                    className="px-3 py-2 rounded-xl ma2-input text-xs"
                  >
                    {DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    value={slotStart}
                    onChange={(e) => setSlotStart(e.target.value)}
                    className="px-3 py-2 rounded-xl ma2-input font-mono text-xs"
                  />
                  <input
                    type="time"
                    value={slotEnd}
                    onChange={(e) => setSlotEnd(e.target.value)}
                    className="px-3 py-2 rounded-xl ma2-input font-mono text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={slotSubject}
                    onChange={(e) => setSlotSubject(e.target.value)}
                    placeholder="Subject or course"
                    maxLength={80}
                    className="px-3 py-2 rounded-xl ma2-input text-xs"
                  />
                  <input
                    type="text"
                    value={slotNote}
                    onChange={(e) => setSlotNote(e.target.value)}
                    placeholder="Study Room / link note"
                    maxLength={160}
                    className="px-3 py-2 rounded-xl ma2-input text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSlotFormOpen(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-500"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
                  >
                    Save Block
                  </button>
                </div>
              </form>
            )}

            {schedule.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                No timetable slots yet. Add group study blocks so friends can join your sprint.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {schedule.map((slot) => (
                  <div
                    key={slot.id}
                    className="p-3.5 rounded-xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-300">
                        {slot.dayOfWeek} · {slot.startTime}–{slot.endTime}
                      </span>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                        {slot.subject}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {slot.creatorName}
                        {slot.roomNote ? ` · ${slot.roomNote}` : ''}
                      </p>
                    </div>
                    {(isAdmin || slot.creatorId === currentUser.uid) && (
                      <button
                        type="button"
                        onClick={() => void deleteDoc(doc(db, 'study_schedule', slot.id))}
                        className="text-slate-400 hover:text-rose-500 p-1 shrink-0"
                        aria-label="Delete slot"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Group Productivity Leaderboard */}
          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Group Study Productivity
            </h3>
            {groupStats.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Complete or log a focus session to appear in the group study stats.
              </p>
            ) : (
              <div className="space-y-3">
                {groupStats.map((st) => {
                  const friend = friends.find((f) => f.uid === st.uid);
                  const maxMins = Math.max(1, groupStats[0].minutes);
                  const widthPct = Math.max(8, Math.round((st.minutes / maxMins) * 100));
                  return (
                    <div key={st.uid} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 font-medium text-slate-900 dark:text-white">
                          <MemberAvatar src={friend?.avatarUrl} name={st.displayName} size="xs" />
                          {st.displayName}
                        </span>
                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-300 tabular-nums">
                          {st.minutes} min
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500 transition-all duration-500"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
