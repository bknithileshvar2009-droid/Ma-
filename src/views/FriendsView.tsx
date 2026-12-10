import { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Ban, Flag, MessageSquare, Search, Shield, Sparkles, Users } from 'lucide-react';
import { OperationType, db, handleFirestoreError, toMillis } from '../lib/firebase';
import type { Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface FriendsViewProps {
  currentUser: Profile;
  friends: Profile[];
  onStartDirectChat: (friend: Profile) => Promise<void>;
}

type FilterMode = 'all' | 'online' | 'admins';

export function FriendsView({ currentUser, friends, onStartDirectChat }: FriendsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [reportingMember, setReportingMember] = useState<Profile | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState(false);

  const blockedSet = useMemo(() => new Set(currentUser.blockedUids || []), [currentUser.blockedUids]);

  const filtered = friends.filter((f) => {
    if (filter === 'online' && !f.isOnline) return false;
    if (filter === 'admins' && f.role !== 'admin') return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      f.displayName.toLowerCase().includes(q) ||
      f.username.toLowerCase().includes(q) ||
      f.bio.toLowerCase().includes(q)
    );
  });

  const toggleBlock = async (targetUid: string) => {
    if (targetUid === currentUser.uid) return;
    const existing = currentUser.blockedUids || [];
    const next = existing.includes(targetUid)
      ? existing.filter((id) => id !== targetUid)
      : [...existing, targetUid].slice(0, 100);
    try {
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        blockedUids: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${currentUser.uid}`);
    }
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingMember || reportReason.trim().length < 3) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: currentUser.uid,
        reporterName: currentUser.displayName,
        targetType: 'member',
        targetId: reportingMember.uid,
        reason: reportReason.trim().slice(0, 500),
        status: 'open',
        reviewedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportReason('');
      setReportSent(true);
      setTimeout(() => {
        setReportingMember(null);
        setReportSent(false);
      }, 1200);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'reports');
    }
  };

  return (
    <div className="space-y-6">
      <div className="ma2-glass rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search approved friends by name, @username, or bio..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10 self-start md:self-auto">
          {(
            [
              { id: 'all', label: `All (${friends.length})` },
              { id: 'online', label: `Online (${friends.filter((f) => f.isOnline).length})` },
              { id: 'admins', label: 'Admins' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="ma2-glass rounded-2xl p-10 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No matching friends found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Only administrator-approved members appear in the MA² directory.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((friend) => {
            const joinedDate = toMillis(friend.joinedAt)
              ? new Date(toMillis(friend.joinedAt)).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })
              : 'Founding';
            const isSelf = friend.uid === currentUser.uid;
            const isBlocked = blockedSet.has(friend.uid);
            return (
              <div
                key={friend.uid}
                className="ma2-glass rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <MemberAvatar
                        src={friend.avatarUrl}
                        name={friend.displayName}
                        size="md"
                        isOnline={friend.isOnline}
                        showPresence
                      />
                      <div className="min-w-0">
                        <p className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                          {friend.displayName}
                        </p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                          @{friend.username}
                        </p>
                      </div>
                    </div>

                    {friend.role === 'admin' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-blue-600 dark:text-blue-300 shrink-0">
                        <Shield className="w-3.5 h-3.5" />
                        Admin
                      </span>
                    )}
                  </div>

                  {friend.customBadge && (
                    <p className="inline-flex items-center gap-1 text-[11px] font-medium text-violet-600 dark:text-violet-300">
                      <Sparkles className="w-3 h-3" />
                      {friend.customBadge}
                    </p>
                  )}

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed min-h-[34px]">
                    {friend.profileVisibility === 'minimal' && !isSelf
                      ? 'Private circle member.'
                      : friend.bio || 'No bio added yet.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span
                      className={
                        friend.isOnline
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'text-slate-500'
                      }
                    >
                      {friend.isOnline ? 'Online' : 'Offline'}
                    </span>
                    <span className="font-mono tabular-nums">Joined {joinedDate}</span>
                  </div>

                  {!isSelf && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void onStartDirectChat(friend)}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Message
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleBlock(friend.uid)}
                        aria-label={isBlocked ? `Unblock ${friend.displayName}` : `Block ${friend.displayName}`}
                        title={isBlocked ? 'Unblock member' : 'Block member'}
                        className={`px-3 py-2 rounded-xl border transition-colors ${
                          isBlocked
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-white/10 bg-white/60 dark:bg-white/5 text-slate-500 dark:text-slate-400 hover:text-amber-500'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportingMember(friend)}
                        aria-label={`Report ${friend.displayName}`}
                        className="px-3 py-2 rounded-xl border border-slate-300 dark:border-white/10 bg-white/60 dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {reportingMember && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setReportingMember(null)}
        >
          <form
            onSubmit={submitReport}
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-2xl p-6 max-w-md w-full space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Report @{reportingMember.username}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Send a private moderation report to the MA² administrator.
            </p>
            {reportSent ? (
              <p className="text-sm text-emerald-500 font-medium">
                Report submitted to administrator.
              </p>
            ) : (
              <>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  maxLength={500}
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  placeholder="Describe the issue..."
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReportingMember(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white"
                  >
                    Submit Report
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
