import { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Cake,
  CalendarClock,
  Heart,
  PartyPopper,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { OperationType, db, formatRelativeTime, handleFirestoreError } from '../lib/firebase';
import type { CelebrationItem, CircleEvent, Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface CelebrationsViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  celebrations: CelebrationItem[];
  events: CircleEvent[];
}

const CARD_THEMES: Record<
  CelebrationItem['cardTheme'],
  { label: string; classes: string; accent: string }
> = {
  sapphire: {
    label: 'Sapphire',
    classes: 'from-blue-600/25 via-indigo-600/15 to-cyan-500/20 border-blue-500/35',
    accent: 'text-blue-500',
  },
  violet: {
    label: 'Violet',
    classes: 'from-violet-600/25 via-fuchsia-600/15 to-blue-500/20 border-violet-500/35',
    accent: 'text-violet-500',
  },
  gold: {
    label: 'Solar Gold',
    classes: 'from-amber-500/25 via-orange-500/15 to-yellow-500/20 border-amber-500/35',
    accent: 'text-amber-500',
  },
  rose: {
    label: 'Rose Glow',
    classes: 'from-rose-500/25 via-pink-500/15 to-violet-500/20 border-rose-500/35',
    accent: 'text-rose-500',
  },
  emerald: {
    label: 'Aurora Emerald',
    classes: 'from-emerald-500/25 via-teal-500/15 to-cyan-500/20 border-emerald-500/35',
    accent: 'text-emerald-500',
  },
};

function daysUntilAnnualDate(yyyyMmDd?: string): number | null {
  if (!yyyyMmDd || yyyyMmDd.length < 10) return null;
  const parts = yyyyMmDd.split('-').map(Number);
  if (parts.length < 3 || Number.isNaN(parts[1]) || Number.isNaN(parts[2])) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), parts[1] - 1, parts[2]);
  if (next < today) {
    next = new Date(now.getFullYear() + 1, parts[1] - 1, parts[2]);
  }
  return Math.round((next.getTime() - today.getTime()) / 86400000);
}

function daysUntilExactDate(yyyyMmDd?: string): number | null {
  if (!yyyyMmDd || yyyyMmDd.length < 10) return null;
  const target = new Date(`${yyyyMmDd.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function CelebrationsView({
  currentUser,
  isAdmin,
  friends,
  celebrations,
  events,
}: CelebrationsViewProps) {
  const [kind, setKind] = useState<CelebrationItem['kind']>('birthday');
  const [recipientUid, setRecipientUid] = useState(
    friends.find((f) => f.uid !== currentUser.uid)?.uid || currentUser.uid,
  );
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [cardTheme, setCardTheme] = useState<CelebrationItem['cardTheme']>('violet');
  const [targetDate, setTargetDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [myBirthday, setMyBirthday] = useState(currentUser.birthday || '');
  const [myAnniversary, setMyAnniversary] = useState(currentUser.anniversaryDate || '');
  const [savingDates, setSavingDates] = useState(false);
  const [notice, setNotice] = useState('');

  const upcomingBirthdays = useMemo(() => {
    return friends
      .filter((f) => Boolean(f.birthday))
      .map((f) => ({
        friend: f,
        daysLeft: daysUntilAnnualDate(f.birthday),
      }))
      .filter((item): item is { friend: Profile; daysLeft: number } => item.daysLeft !== null)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [friends]);

  const upcomingAnniversaries = useMemo(() => {
    return friends
      .filter((f) => Boolean(f.anniversaryDate))
      .map((f) => ({
        friend: f,
        daysLeft: daysUntilAnnualDate(f.anniversaryDate),
      }))
      .filter((item): item is { friend: Profile; daysLeft: number } => item.daysLeft !== null)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [friends]);

  const reminders = useMemo(
    () => [
      ...upcomingBirthdays
        .filter((b) => b.daysLeft <= 14)
        .map((b) => ({
          id: `bday_${b.friend.uid}`,
          label: `${b.friend.displayName}'s Birthday`,
          daysLeft: b.daysLeft,
          dateStr: b.friend.birthday || '',
        })),
      ...upcomingAnniversaries
        .filter((a) => a.daysLeft <= 14)
        .map((a) => ({
          id: `anniv_${a.friend.uid}`,
          label: `${a.friend.displayName}'s Friendship Anniversary`,
          daysLeft: a.daysLeft,
          dateStr: a.friend.anniversaryDate || '',
        })),
    ],
    [upcomingBirthdays, upcomingAnniversaries],
  );

  const handleSaveMyDates = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDates(true);
    setNotice('');
    try {
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        birthday: myBirthday.slice(0, 10),
        anniversaryDate: myAnniversary.slice(0, 10),
        updatedAt: serverTimestamp(),
      });
      setNotice('Your birthday & anniversary dates are saved to the circle calendar.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${currentUser.uid}`);
    } finally {
      setSavingDates(false);
    }
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setSubmitting(true);
    const recipient = friends.find((f) => f.uid === recipientUid);
    try {
      await addDoc(collection(db, 'celebrations'), {
        authorUid: currentUser.uid,
        authorName: currentUser.displayName,
        recipientUid: kind === 'countdown' || kind === 'milestone' ? '' : recipientUid,
        recipientName:
          kind === 'countdown' || kind === 'milestone'
            ? 'Whole NOVA Circle'
            : recipient?.displayName || 'Friend',
        kind,
        title: title.trim(),
        message: message.trim(),
        cardTheme,
        targetDate: targetDate.slice(0, 10),
        reactions: {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTitle('');
      setMessage('');
      setTargetDate('');
      setNotice('Celebration card published!');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'celebrations');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReact = async (item: CelebrationItem, emoji: string) => {
    const reactions = { ...(item.reactions || {}) };
    const list = reactions[emoji] || [];
    if (list.includes(currentUser.uid)) {
      reactions[emoji] = list.filter((id) => id !== currentUser.uid);
    } else {
      reactions[emoji] = [...list, currentUser.uid];
    }
    try {
      await updateDoc(doc(db, 'celebrations', item.id), {
        reactions,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `celebrations/${item.id}`);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'celebrations', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `celebrations/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Automatic Reminders Banner */}
      {reminders.length > 0 && (
        <div className="ma2-glass rounded-3xl p-4 sm:p-5 border border-amber-500/35 bg-gradient-to-r from-amber-500/15 via-violet-500/10 to-blue-500/15">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white mb-2">
            <PartyPopper className="w-4 h-4 text-amber-500" />
            Upcoming Circle Reminders (Next 14 Days)
          </div>
          <div className="flex flex-wrap gap-2">
            {reminders.map((r) => (
              <div
                key={r.id}
                className="px-3 py-1.5 rounded-xl bg-white/80 dark:bg-black/30 border border-amber-500/30 text-xs flex items-center gap-2"
              >
                <span className="font-semibold text-slate-900 dark:text-white">{r.label}</span>
                <span className="font-mono text-amber-600 dark:text-amber-300">
                  {r.daysLeft === 0 ? 'Today!' : `in ${r.daysLeft}d`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {notice && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Birthday & Event Countdowns Calendar */}
        <div className="space-y-6">
          <section className="ma2-glass rounded-3xl p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Cake className="w-4 h-4 text-rose-500" />
              Birthday &amp; Anniversary Calendar
            </h3>

            <form onSubmit={handleSaveMyDates} className="space-y-2.5 p-3.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10">
              <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">
                Your Special Dates
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Birthday</label>
                  <input
                    type="date"
                    value={myBirthday}
                    onChange={(e) => setMyBirthday(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl ma2-input text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Anniversary</label>
                  <input
                    type="date"
                    value={myAnniversary}
                    onChange={(e) => setMyAnniversary(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl ma2-input text-xs"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingDates}
                className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                {savingDates ? 'Saving...' : 'Update My Dates'}
              </button>
            </form>

            <div className="space-y-2">
              {upcomingBirthdays.map(({ friend, daysLeft }) => (
                <div
                  key={friend.uid}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MemberAvatar src={friend.avatarUrl} name={friend.displayName} size="xs" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {friend.displayName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">{friend.birthday}</p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-rose-500 tabular-nums shrink-0">
                    {daysLeft === 0 ? 'Today!' : `${daysLeft}d`}
                  </span>
                </div>
              ))}
              {upcomingBirthdays.length === 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No birthdays added yet—set yours above to kick off the calendar!
                </p>
              )}
            </div>
          </section>

          <section className="ma2-glass rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-blue-500" />
              Event Countdowns
            </h3>
            <div className="space-y-2">
              {events.slice(0, 5).map((ev) => {
                const days = daysUntilExactDate(ev.eventDate);
                return (
                  <div
                    key={ev.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {ev.title}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">{ev.eventDate}</p>
                    </div>
                    <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                      {days === null ? 'Scheduled' : days === 0 ? 'Today' : days > 0 ? `T-${days}d` : 'Passed'}
                    </span>
                  </div>
                );
              })}
              {events.length === 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Upcoming circle events will display live countdowns here.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Custom Greeting Card Creator & Greeting Feed */}
        <div className="xl:col-span-2 space-y-6">
          <form onSubmit={handleCreateCard} className="ma2-glass rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-violet-500" />
                Custom Greeting Card &amp; Celebration Creator
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-500 mb-1">Type</label>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as CelebrationItem['kind'])}
                  className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="birthday">Birthday Greeting</option>
                  <option value="anniversary">Anniversary Note</option>
                  <option value="milestone">Group Celebration Post</option>
                  <option value="countdown">Special Countdown</option>
                </select>
              </div>

              {(kind === 'birthday' || kind === 'anniversary') && (
                <div>
                  <label className="block text-[11px] font-mono uppercase text-slate-500 mb-1">
                    Recipient Friend
                  </label>
                  <select
                    value={recipientUid}
                    onChange={(e) => setRecipientUid(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                  >
                    {friends.map((f) => (
                      <option key={f.uid} value={f.uid}>
                        {f.displayName} (@{f.username})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-500 mb-1">
                  Target Date (Optional)
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                />
              </div>
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Card headline (e.g., Happy 21st Birthday, Maya!)"
              maxLength={120}
              required
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
            />

            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your personalized greeting message or celebration toast..."
              rows={3}
              maxLength={1200}
              required
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(Object.keys(CARD_THEMES) as CelebrationItem['cardTheme'][]).map((themeKey) => (
                  <button
                    key={themeKey}
                    type="button"
                    onClick={() => setCardTheme(themeKey)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-medium ${
                      cardTheme === themeKey
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {CARD_THEMES[themeKey].label}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting ? 'Publishing...' : 'Send Celebration Card'}
              </button>
            </div>
          </form>

          {/* Celebrations Feed */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {celebrations.map((item) => {
              const theme = CARD_THEMES[item.cardTheme] || CARD_THEMES.sapphire;
              const countdown = daysUntilExactDate(item.targetDate);
              return (
                <article
                  key={item.id}
                  className={`rounded-3xl p-5 border bg-gradient-to-br ${theme.classes} backdrop-blur-xl flex flex-col justify-between gap-4`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          {item.kind} • To {item.recipientName || 'NOVA Circle'}
                        </span>
                        <h4 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                          {item.title}
                        </h4>
                      </div>
                      {(item.authorUid === currentUser.uid || isAdmin) && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          aria-label="Delete celebration"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                      {item.message}
                    </p>

                    {item.targetDate && (
                      <p className="text-xs font-mono text-slate-700 dark:text-slate-300">
                        Target: {item.targetDate}
                        {countdown !== null &&
                          ` (${countdown === 0 ? 'Today!' : countdown > 0 ? `${countdown} days left` : 'Celebrated'})`}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">
                      From {item.authorName} • {formatRelativeTime(item.createdAt)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {['🎉', '🎂', '💜'].map((emoji) => {
                        const count = item.reactions?.[emoji]?.length || 0;
                        const active = item.reactions?.[emoji]?.includes(currentUser.uid);
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void handleReact(item, emoji)}
                            className={`px-2 py-1 rounded-lg border text-xs inline-flex items-center gap-1 ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white/60 dark:bg-black/30 border-black/10 dark:border-white/15 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            <span>{emoji}</span>
                            {count > 0 && <span className="font-mono text-[10px] tabular-nums">{count}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </article>
              );
            })}
            {celebrations.length === 0 && (
              <div className="md:col-span-2 ma2-glass rounded-3xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                <Heart className="w-8 h-8 mx-auto mb-2 text-rose-500 opacity-70" />
                Create the first custom greeting card or group celebration post above!
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
