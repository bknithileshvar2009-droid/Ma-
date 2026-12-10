import { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BarChart2,
  BellRing,
  Calendar,
  Check,
  Clock,
  Lock,
  MapPin,
  Plus,
  Trash2,
  Users,
  Vote,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError, toMillis } from '../lib/firebase';
import type { CircleEvent, CirclePoll, PlatformSettings, PollVote, Profile } from '../types/ma2';

interface EventsViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  events: CircleEvent[];
  polls: CirclePoll[];
  settings: PlatformSettings | null;
}

export function EventsView({
  currentUser,
  isAdmin,
  friends,
  events,
  polls,
  settings,
}: EventsViewProps) {
  const [section, setSection] = useState<'events' | 'polls' | 'calendar'>('events');

  // Event composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventTime, setEventTime] = useState('19:00');
  const [reminderNote, setReminderNote] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'upcoming' | 'all'>('upcoming');

  // Poll composer state
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollAnonymous, setPollAnonymous] = useState(false);
  const [pollClosesAt, setPollClosesAt] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [myVotes, setMyVotes] = useState<Record<string, PollVote>>({});

  const today = new Date().toISOString().slice(0, 10);
  const canCreate = isAdmin || settings?.allowMemberEvents !== false;

  const visibleEvents = useMemo(
    () =>
      [...events]
        .filter((ev) => (filter === 'upcoming' ? ev.eventDate >= today : true))
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate)),
    [events, filter, today],
  );

  const sortedPolls = useMemo(
    () => [...polls].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
    [polls],
  );

  // Check current user's vote for each poll
  useEffect(() => {
    let active = true;
    const loadVotes = async () => {
      const next: Record<string, PollVote> = {};
      await Promise.all(
        polls.slice(0, 30).map(async (p) => {
          try {
            const snap = await getDoc(doc(db, 'polls', p.id, 'votes', currentUser.uid));
            if (snap.exists()) next[p.id] = snap.data() as PollVote;
          } catch {
            // Ignore missing vote
          }
        }),
      );
      if (active) setMyVotes(next);
    };
    if (polls.length > 0) void loadVotes();
    return () => {
      active = false;
    };
  }, [polls, currentUser.uid]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !eventDate) return;
    setSaving(true);
    try {
      await addDoc(collection(db, 'events'), {
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        title: title.trim().slice(0, 120),
        description: description.trim().slice(0, 1500),
        location: location.trim().slice(0, 160),
        eventDate,
        eventTime: eventTime.slice(0, 16),
        reminderNote: reminderNote.trim().slice(0, 200),
        attendeeIds: [currentUser.uid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const friend of friends) {
        if (friend.uid === currentUser.uid) continue;
        if (friend.notifyEvents === false) continue;
        void addDoc(collection(db, 'notifications'), {
          recipientUid: friend.uid,
          senderUid: currentUser.uid,
          type: 'event',
          title: `New Event: ${title.trim().slice(0, 90)}`,
          body: `${eventDate}${eventTime ? ` at ${eventTime}` : ''} · ${location.trim() || 'Circle hangout'}`,
          linkTab: 'events',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      setTitle('');
      setLocation('');
      setDescription('');
      setReminderNote('');
      setComposerOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'events');
    } finally {
      setSaving(false);
    }
  };

  const toggleRsvp = async (ev: CircleEvent) => {
    const attending = ev.attendeeIds.includes(currentUser.uid);
    const nextIds = attending
      ? ev.attendeeIds.filter((id) => id !== currentUser.uid)
      : [...ev.attendeeIds, currentUser.uid].slice(0, 50);

    try {
      await updateDoc(doc(db, 'events', ev.id), {
        attendeeIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `events/${ev.id}`);
    }
  };

  const handleDeleteEvent = async (ev: CircleEvent) => {
    if (!isAdmin && ev.creatorId !== currentUser.uid) return;
    try {
      await deleteDoc(doc(db, 'events', ev.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `events/${ev.id}`);
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOptions = pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 8);
    if (!pollQuestion.trim() || cleanOptions.length < 2) return;
    setSaving(true);
    try {
      await addDoc(collection(db, 'polls'), {
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        question: pollQuestion.trim().slice(0, 200),
        options: cleanOptions,
        optionCounts: cleanOptions.map(() => 0),
        anonymous: pollAnonymous,
        closed: false,
        totalVotes: 0,
        closesAt: pollClosesAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const friend of friends) {
        if (friend.uid === currentUser.uid) continue;
        void addDoc(collection(db, 'notifications'), {
          recipientUid: friend.uid,
          senderUid: currentUser.uid,
          type: 'poll',
          title: `New Poll: ${pollQuestion.trim().slice(0, 90)}`,
          body: `${cleanOptions.length} choices · Cast your vote`,
          linkTab: 'events',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      setPollQuestion('');
      setPollOptions(['', '']);
      setPollAnonymous(false);
      setPollOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'polls');
    } finally {
      setSaving(false);
    }
  };

  const handleVote = async (poll: CirclePoll, optionIndex: number) => {
    if (poll.closed || myVotes[poll.id]) return;
    const nextCounts = [...poll.optionCounts];
    nextCounts[optionIndex] = (nextCounts[optionIndex] || 0) + 1;

    const batch = writeBatch(db);
    batch.set(doc(db, 'polls', poll.id, 'votes', currentUser.uid), {
      pollId: poll.id,
      uid: currentUser.uid,
      voterName: poll.anonymous ? '' : currentUser.displayName,
      optionIndex,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'polls', poll.id), {
      optionCounts: nextCounts,
      totalVotes: poll.totalVotes + 1,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      setMyVotes((prev) => ({
        ...prev,
        [poll.id]: {
          pollId: poll.id,
          uid: currentUser.uid,
          voterName: poll.anonymous ? '' : currentUser.displayName,
          optionIndex,
          createdAt: null,
        },
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `polls/${poll.id}/votes/${currentUser.uid}`);
    }
  };

  // Build simple current month calendar grid
  const monthDays = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ day: number | null; dateStr: string }> = [];
    for (let i = 0; i < firstDay; i += 1) cells.push({ day: null, dateStr: '' });
    for (let d = 1; d <= totalDays; d += 1) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, dateStr });
    }
    return {
      monthLabel: now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      cells,
    };
  }, []);

  return (
    <div className="space-y-6">
      {/* Top Switcher Bar */}
      <div className="ma2-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10 self-start">
          <button
            type="button"
            onClick={() => setSection('events')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              section === 'events'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Events ({events.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('polls')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              section === 'polls'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Voting Polls ({polls.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('calendar')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              section === 'calendar'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Shared Calendar
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {section !== 'polls' && canCreate && (
            <button
              type="button"
              onClick={() => {
                setSection('events');
                setComposerOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Schedule Event
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSection('polls');
              setPollOpen((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium whitespace-nowrap"
          >
            <Vote className="w-4 h-4" />
            Create Poll
          </button>
        </div>
      </div>

      {/* EVENTS SECTION */}
      {section === 'events' && (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilter('upcoming')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                filter === 'upcoming'
                  ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-blue-200'
                  : 'border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              Upcoming
            </button>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                filter === 'all'
                  ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-blue-200'
                  : 'border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              All History
            </button>
          </div>

          {composerOpen && canCreate && (
            <form onSubmit={handleCreateEvent} className="ma2-glass rounded-2xl p-5 space-y-4">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Create Circle Event
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Event title"
                  className="sm:col-span-1 px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
                <input
                  type="date"
                  required
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl ma2-input text-sm font-mono focus:outline-none focus:border-blue-500"
                />
                <input
                  type="time"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl ma2-input text-sm font-mono focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  maxLength={160}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Location or room link"
                  className="px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
                <input
                  type="text"
                  maxLength={200}
                  value={reminderNote}
                  onChange={(e) => setReminderNote(e.target.value)}
                  placeholder="Reminder note (e.g. 30m before)"
                  className="px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <textarea
                rows={3}
                maxLength={1500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Plan details & notes..."
                className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                >
                  {saving ? 'Scheduling...' : 'Create Event'}
                </button>
              </div>
            </form>
          )}

          {visibleEvents.length === 0 ? (
            <div className="ma2-glass rounded-2xl p-10 text-center space-y-2">
              <Calendar className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
                No scheduled events
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Plan a meetup, watch party, or study sprint with the circle.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleEvents.map((ev) => {
                const going = ev.attendeeIds.includes(currentUser.uid);
                const canDelete = isAdmin || ev.creatorId === currentUser.uid;
                const attendeeNames = ev.attendeeIds
                  .map((uid) => friends.find((f) => f.uid === uid)?.displayName.split(' ')[0])
                  .filter(Boolean);

                return (
                  <div
                    key={ev.id}
                    className="ma2-glass rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 font-mono text-xs text-blue-600 dark:text-blue-300">
                            <span>{ev.eventDate}</span>
                            {ev.eventTime && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {ev.eventTime}
                              </span>
                            )}
                          </div>
                          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white mt-0.5">
                            {ev.title}
                          </h3>
                        </div>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteEvent(ev)}
                            aria-label="Delete event"
                            className="p-2 rounded-lg border border-slate-300 dark:border-white/10 text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {ev.location && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                          {ev.location}
                        </p>
                      )}

                      {ev.reminderNote && (
                        <p className="text-xs text-amber-600 dark:text-amber-300 flex items-center gap-1.5">
                          <BellRing className="w-3.5 h-3.5 shrink-0" />
                          {ev.reminderNote}
                        </p>
                      )}

                      {ev.description && (
                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                          {ev.description}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
                        <Users className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {ev.attendeeIds.length} going
                          {attendeeNames.length > 0
                            ? ` · ${attendeeNames.slice(0, 3).join(', ')}`
                            : ''}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void toggleRsvp(ev)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors shrink-0 ${
                          going
                            ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-blue-600 hover:bg-blue-500 text-white'
                        }`}
                      >
                        {going && <Check className="w-3.5 h-3.5" />}
                        {going ? 'Going' : 'RSVP'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* VOTING POLLS SECTION */}
      {section === 'polls' && (
        <div className="space-y-6">
          {pollOpen && (
            <form onSubmit={handleCreatePoll} className="ma2-glass rounded-2xl p-5 space-y-4">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Create Circle Poll
              </h3>
              <input
                type="text"
                required
                maxLength={200}
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder="Ask the circle a question..."
                className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
              />
              <div className="space-y-2">
                {pollOptions.map((opt, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      type="text"
                      required={idx < 2}
                      maxLength={100}
                      value={opt}
                      onChange={(e) =>
                        setPollOptions((prev) =>
                          prev.map((v, i) => (i === idx ? e.target.value : v)),
                        )
                      }
                      placeholder={`Option ${idx + 1}`}
                      className="flex-1 px-3.5 py-2 rounded-xl ma2-input text-xs"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="px-2.5 text-rose-500 text-xs"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="text-xs text-blue-600 dark:text-blue-400 font-medium"
                  >
                    + Add another option
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pollAnonymous}
                    onChange={(e) => setPollAnonymous(e.target.checked)}
                    className="accent-violet-600"
                  />
                  Anonymous voting mode
                </label>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Closes:</span>
                  <input
                    type="date"
                    value={pollClosesAt}
                    onChange={(e) => setPollClosesAt(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg ma2-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPollOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
                >
                  Publish Poll
                </button>
              </div>
            </form>
          )}

          {sortedPolls.length === 0 ? (
            <div className="ma2-glass rounded-2xl p-10 text-center space-y-2">
              <BarChart2 className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
                No polls created yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Launch a standard or anonymous poll for movie night, trips, or study times.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {sortedPolls.map((poll) => {
                const userVote = myVotes[poll.id];
                const canManage = isAdmin || poll.creatorId === currentUser.uid;
                return (
                  <div key={poll.id} className="ma2-glass rounded-2xl p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span>{poll.creatorName}</span>
                          {poll.anonymous && (
                            <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300">
                              <Lock className="w-3 h-3" />
                              Anonymous
                            </span>
                          )}
                          <span>· {poll.closed ? 'Closed' : `Closes ${poll.closesAt}`}</span>
                        </div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mt-1">
                          {poll.question}
                        </h3>
                      </div>

                      {canManage && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void updateDoc(doc(db, 'polls', poll.id), {
                                closed: !poll.closed,
                                updatedAt: serverTimestamp(),
                              })
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/10 text-[11px] text-slate-600 dark:text-slate-300"
                          >
                            {poll.closed ? 'Reopen' : 'Close'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteDoc(doc(db, 'polls', poll.id))}
                            className="p-1.5 rounded-lg border border-slate-300 dark:border-white/10 text-slate-400 hover:text-rose-500"
                            aria-label="Delete poll"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      {poll.options.map((opt, idx) => {
                        const count = poll.optionCounts[idx] || 0;
                        const pct =
                          poll.totalVotes > 0 ? Math.round((count / poll.totalVotes) * 100) : 0;
                        const picked = userVote?.optionIndex === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={poll.closed || Boolean(userVote)}
                            onClick={() => void handleVote(poll, idx)}
                            className={`w-full text-left p-3 rounded-xl border relative overflow-hidden transition-colors ${
                              picked
                                ? 'border-blue-500 bg-blue-600/15'
                                : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/[0.03] hover:border-blue-500/40'
                            }`}
                          >
                            {(Boolean(userVote) || poll.closed) && (
                              <div
                                className="absolute inset-y-0 left-0 bg-blue-600/15 transition-all duration-500"
                                style={{ width: `${pct}%` }}
                              />
                            )}
                            <div className="relative flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-900 dark:text-white flex items-center gap-1.5">
                                {picked && <Check className="w-3.5 h-3.5 text-blue-500" />}
                                {opt}
                              </span>
                              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                {count} ({pct}%)
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Total votes: {poll.totalVotes}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SHARED CALENDAR VIEW */}
      {section === 'calendar' && (
        <section className="ma2-glass rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              {monthDays.monthLabel}
            </h3>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              Circle Shared Schedule
            </span>
          </div>

          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-mono text-slate-500">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {monthDays.cells.map((cell, idx) => {
              if (!cell.day) {
                return <div key={idx} className="min-h-[68px]" />;
              }
              const dayEvents = events.filter((e) => e.eventDate === cell.dateStr);
              const isToday = cell.dateStr === today;
              return (
                <div
                  key={cell.dateStr}
                  className={`min-h-[68px] p-2 rounded-xl border text-left space-y-1 ${
                    isToday
                      ? 'border-blue-500 bg-blue-600/10'
                      : 'border-slate-200 dark:border-white/10 bg-slate-100/50 dark:bg-white/[0.02]'
                  }`}
                >
                  <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                    {cell.day}
                  </span>
                  {dayEvents.slice(0, 2).map((ev) => (
                    <p
                      key={ev.id}
                      title={ev.title}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-blue-600 text-white truncate"
                    >
                      {ev.title}
                    </p>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
