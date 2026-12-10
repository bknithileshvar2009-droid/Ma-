import { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  CheckSquare,
  HeartHandshake,
  Lightbulb,
  MessageSquareHeart,
  Send,
  Sparkles,
  Square,
  ThumbsUp,
  Trash2,
  Trophy,
} from 'lucide-react';
import { OperationType, db, formatRelativeTime, handleFirestoreError } from '../lib/firebase';
import type {
  AppreciationNote,
  BucketListItem,
  CirclePoll,
  GalleryPost,
  Profile,
  StudySession,
  SuggestionItem,
} from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface SocialWallViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  appreciations: AppreciationNote[];
  suggestions: SuggestionItem[];
  bucketList: BucketListItem[];
  polls: CirclePoll[];
  posts: GalleryPost[];
  studySessions: StudySession[];
}

export function SocialWallView({
  currentUser,
  isAdmin,
  friends,
  appreciations,
  suggestions,
  bucketList,
  polls,
  posts,
  studySessions,
}: SocialWallViewProps) {
  // Appreciation form
  const [toUid, setToUid] = useState(
    friends.find((f) => f.uid !== currentUser.uid)?.uid || currentUser.uid,
  );
  const [badge, setBadge] = useState('Always Has Your Back');
  const [noteText, setNoteText] = useState('');

  // Suggestion box form
  const [sugCategory, setSugCategory] = useState<SuggestionItem['category']>('event');
  const [sugText, setSugText] = useState('');
  const [sugAnonymous, setSugAnonymous] = useState(false);

  // Bucket list form
  const [bucketTitle, setBucketTitle] = useState('');
  const [bucketCategory, setBucketCategory] = useState('Travel');
  const [bucketTargetDate, setBucketTargetDate] = useState('');

  const topPostThisWeek = useMemo(
    () => [...posts].sort((a, b) => b.likesCount - a.likesCount)[0] || null,
    [posts],
  );
  const totalStudyHours = useMemo(
    () => Math.round(studySessions.reduce((acc, s) => acc + s.minutes, 0) / 60),
    [studySessions],
  );

  const handleSendAppreciation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    const target = friends.find((f) => f.uid === toUid) || currentUser;
    try {
      await addDoc(collection(db, 'appreciations'), {
        fromUid: currentUser.uid,
        fromName: currentUser.displayName,
        toUid: target.uid,
        toName: target.displayName,
        badge,
        message: noteText.trim(),
        reactions: {},
        createdAt: serverTimestamp(),
      });
      setNoteText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'appreciations');
    }
  };

  const handleSubmitSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sugText.trim().length < 3) return;
    try {
      await addDoc(collection(db, 'suggestions'), {
        authorUid: currentUser.uid,
        displayAuthor: sugAnonymous ? 'Anonymous Friend' : currentUser.displayName,
        anonymous: sugAnonymous,
        category: sugCategory,
        text: sugText.trim(),
        upvotes: 0,
        upvoterUids: [],
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSugText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'suggestions');
    }
  };

  const handleToggleUpvote = async (item: SuggestionItem) => {
    const upvoted = item.upvoterUids.includes(currentUser.uid);
    const nextUids = upvoted
      ? item.upvoterUids.filter((id) => id !== currentUser.uid)
      : [...item.upvoterUids, currentUser.uid];
    try {
      await updateDoc(doc(db, 'suggestions', item.id), {
        upvoterUids: nextUids,
        upvotes: nextUids.length,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `suggestions/${item.id}`);
    }
  };

  const handleAddBucketItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bucketTitle.trim().length < 2) return;
    try {
      await addDoc(collection(db, 'bucket_list'), {
        creatorUid: currentUser.uid,
        creatorName: currentUser.displayName,
        title: bucketTitle.trim(),
        category: bucketCategory,
        completed: false,
        supporterUids: [currentUser.uid],
        targetDate: bucketTargetDate.slice(0, 10),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setBucketTitle('');
      setBucketTargetDate('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'bucket_list');
    }
  };

  const handleToggleBucketDone = async (item: BucketListItem) => {
    try {
      await updateDoc(doc(db, 'bucket_list', item.id), {
        completed: !item.completed,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `bucket_list/${item.id}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Weekly Circle Highlights & Milestones */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="ma2-glass rounded-2xl p-4">
          <p className="text-[11px] font-mono uppercase text-slate-500">Circle Milestones</p>
          <p className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {friends.length} Friends • {posts.length} Memories
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {totalStudyHours} shared study hours logged
          </p>
        </div>
        <div className="ma2-glass rounded-2xl p-4">
          <p className="text-[11px] font-mono uppercase text-slate-500">Weekly Highlight</p>
          <p className="text-sm font-semibold text-slate-900 dark:text-white mt-1 truncate">
            {topPostThisWeek ? topPostThisWeek.caption || `Photo by ${topPostThisWeek.authorName}` : 'Share a moment to feature here'}
          </p>
          <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
            {topPostThisWeek ? `${topPostThisWeek.likesCount} likes` : 'Community spotlight'}
          </p>
        </div>
        <div className="ma2-glass rounded-2xl p-4">
          <p className="text-[11px] font-mono uppercase text-slate-500">Bucket List Progress</p>
          <p className="font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {bucketList.filter((b) => b.completed).length} / {bucketList.length} Done
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Shared friendship adventures
          </p>
        </div>
      </div>

      {/* Appreciation Wall + Suggestion Box */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="ma2-glass rounded-3xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquareHeart className="w-4 h-4 text-rose-500" />
            Member Appreciation Wall
          </h2>

          <form onSubmit={handleSendAppreciation} className="space-y-2.5 p-3.5 rounded-2xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={toUid}
                onChange={(e) => setToUid(e.target.value)}
                className="px-3 py-2 rounded-xl ma2-input text-xs"
              >
                {friends.map((f) => (
                  <option key={f.uid} value={f.uid}>
                    Shoutout: {f.displayName}
                  </option>
                ))}
              </select>
              <select
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
                className="px-3 py-2 rounded-xl ma2-input text-xs"
              >
                <option value="Always Has Your Back">Always Has Your Back</option>
                <option value="Clutch Study Partner">Clutch Study Partner</option>
                <option value="Best Storyteller">Best Storyteller</option>
                <option value="Vibe Curator">Vibe Curator</option>
                <option value="Pure Positive Energy">Pure Positive Energy</option>
              </select>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Write a genuine appreciation note..."
                maxLength={500}
                required
                className="flex-1 px-3 py-2 rounded-xl ma2-input text-xs"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </div>
          </form>

          <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
            {appreciations.map((note) => {
              const recipient = friends.find((f) => f.uid === note.toUid);
              return (
                <div
                  key={note.id}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <MemberAvatar src={recipient?.avatarUrl || ''} name={note.toName} size="xs" />
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        To {note.toName}
                      </p>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 shrink-0">
                        {note.badge}
                      </span>
                    </div>
                    {(note.fromUid === currentUser.uid || isAdmin) && (
                      <button
                        type="button"
                        onClick={() => void deleteDoc(doc(db, 'appreciations', note.id))}
                        aria-label="Delete appreciation"
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200">{note.message}</p>
                  <p className="text-[10px] font-mono text-slate-500">
                    From {note.fromName} • {formatRelativeTime(note.createdAt)}
                  </p>
                </div>
              );
            })}
            {appreciations.length === 0 && (
              <p className="text-xs text-slate-500 text-center py-6">
                Be the first to appreciate a friend on the wall!
              </p>
            )}
          </div>
        </section>

        {/* Anonymous / Named Suggestion Box */}
        <section className="ma2-glass rounded-3xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-amber-500" />
            Circle Suggestion Box
          </h2>

          <form onSubmit={handleSubmitSuggestion} className="space-y-2.5 p-3.5 rounded-2xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={sugCategory}
                onChange={(e) => setSugCategory(e.target.value as SuggestionItem['category'])}
                className="px-3 py-1.5 rounded-xl ma2-input text-xs"
              >
                <option value="event">Event Idea</option>
                <option value="feature">Platform Feature</option>
                <option value="vibe">Vibe / Game</option>
                <option value="other">Other</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sugAnonymous}
                  onChange={(e) => setSugAnonymous(e.target.checked)}
                  className="accent-blue-600"
                />
                Post Anonymously
              </label>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={sugText}
                onChange={(e) => setSugText(e.target.value)}
                placeholder="Drop an idea for our circle..."
                maxLength={600}
                required
                className="flex-1 px-3 py-2 rounded-xl ma2-input text-xs"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
              >
                Submit
              </button>
            </div>
          </form>

          <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
            {suggestions.map((s) => {
              const upvoted = s.upvoterUids.includes(currentUser.uid);
              return (
                <div
                  key={s.id}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300">
                        {s.category}
                      </span>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-300">
                        {s.status}
                      </span>
                      <span className="text-[11px] text-slate-500">{s.displayAuthor}</span>
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-100">{s.text}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleUpvote(s)}
                      className={`px-2.5 py-1.5 rounded-xl border text-xs font-mono inline-flex items-center gap-1 tabular-nums ${
                        upvoted
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" />
                      {s.upvotes}
                    </button>
                    {isAdmin && (
                      <select
                        value={s.status}
                        onChange={(e) =>
                          void updateDoc(doc(db, 'suggestions', s.id), {
                            status: e.target.value,
                            updatedAt: serverTimestamp(),
                          })
                        }
                        aria-label="Update suggestion status"
                        className="px-2 py-1 rounded-lg ma2-input text-[10px]"
                      >
                        <option value="open">Open</option>
                        <option value="planned">Planned</option>
                        <option value="done">Done</option>
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Shared Bucket List & Live Community Polls Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 ma2-glass rounded-3xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Trophy className="w-4 h-4 text-emerald-500" />
            Shared Bucket List &amp; Group Goals
          </h2>

          <form onSubmit={handleAddBucketItem} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              value={bucketTitle}
              onChange={(e) => setBucketTitle(e.target.value)}
              placeholder="Goal or adventure (e.g. Watch Northern Lights)"
              maxLength={120}
              required
              className="sm:col-span-2 px-3 py-2 rounded-xl ma2-input text-xs"
            />
            <select
              value={bucketCategory}
              onChange={(e) => setBucketCategory(e.target.value)}
              className="px-3 py-2 rounded-xl ma2-input text-xs"
            >
              <option value="Travel">Travel</option>
              <option value="Skill">Skill</option>
              <option value="Fitness">Fitness</option>
              <option value="Fun">Fun</option>
              <option value="Milestone">Milestone</option>
            </select>
            <button
              type="submit"
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
            >
              Add Goal
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {bucketList.map((item) => (
              <div
                key={item.id}
                className={`p-3.5 rounded-2xl border flex items-start justify-between gap-2 ${
                  item.completed
                    ? 'border-emerald-500/35 bg-emerald-500/10'
                    : 'border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleToggleBucketDone(item)}
                  className="flex items-start gap-2.5 text-left flex-1 min-w-0"
                >
                  {item.completed ? (
                    <CheckSquare className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold ${
                        item.completed
                          ? 'line-through text-slate-500'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {item.category} • By {item.creatorName}
                    </p>
                  </div>
                </button>
                {(item.creatorUid === currentUser.uid || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => void deleteDoc(doc(db, 'bucket_list', item.id))}
                    aria-label="Delete bucket item"
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="ma2-glass rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-blue-500" />
            Active Circle Polls ({polls.length})
          </h3>
          <div className="space-y-2.5">
            {polls.slice(0, 4).map((poll) => (
              <div
                key={poll.id}
                className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02] space-y-1.5"
              >
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  {poll.question}
                </p>
                <p className="text-[11px] font-mono text-slate-500">
                  {poll.totalVotes} votes • {poll.closed ? 'Closed' : 'Open in Events & Polls'}
                </p>
              </div>
            ))}
            {polls.length === 0 && (
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                Create polls inside the Events &amp; Polls tab.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
