import { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Ban,
  Check,
  Copy,
  Flag,
  MessageSquare,
  PhoneCall,
  Search,
  Share2,
  Sparkles,
  Users,
  Video,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError, toMillis } from '../lib/firebase';
import type { Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface FriendsViewProps {
  currentUser: Profile;
  friends: Profile[];
  onStartDirectChat: (friend: Profile) => Promise<void>;
  onStartCall?: (opts: {
    title: string;
    callType: 'voice' | 'video' | 'group';
    inviteeUids: string[];
  }) => Promise<void>;
}

type FilterMode = 'all' | 'online';

export function formatMa2MemberId(uid: string): string {
  return `MA2-${uid.slice(0, 8).toUpperCase()}`;
}

export function FriendsView({
  currentUser,
  friends,
  onStartDirectChat,
  onStartCall,
}: FriendsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [reportingMember, setReportingMember] = useState<Profile | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  const blockedSet = useMemo(() => new Set(currentUser.blockedUids || []), [currentUser.blockedUids]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return friends
      .filter((f) => {
        if (filter === 'online' && !f.isOnline) return false;
        if (!q) return true;
        const memberId = formatMa2MemberId(f.uid).toLowerCase();
        return (
          f.displayName.toLowerCase().includes(q) ||
          f.username.toLowerCase().includes(q) ||
          memberId.includes(q) ||
          f.bio.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.uid === currentUser.uid) return 1;
        if (b.uid === currentUser.uid) return -1;
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [friends, filter, search, currentUser.uid]);

  const copyText = (val: string, key: string) => {
    void navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleShareApp = async () => {
    const url = `${window.location.origin}/`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Join me on MA²',
          text: `Message and call me on MA² (@${currentUser.username})`,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    copyText(url, 'share_app');
  };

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

  const onlineCount = useMemo(() => friends.filter((f) => f.isOnline).length, [friends]);

  return (
    <div className="space-y-5">
      {/* Header & Search Controls */}
      <section className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#0D1322]/90 backdrop-blur-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              People
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {friends.length} people on MA² · {onlineCount} online now
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleShareApp()}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors self-start sm:self-auto"
          >
            {copiedKey === 'share_app' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
            <span>{copiedKey === 'share_app' ? 'App Link Copied' : 'Share MA² Link'}</span>
          </button>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, @username, or bio..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 self-start md:self-auto">
            {(
              [
                { id: 'all', label: `All (${friends.length})` },
                { id: 'online', label: `Online (${onlineCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* People Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/80 dark:bg-[#0D1322]/80 p-10 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No matching people found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Try a different search or share the MA² link to bring friends in.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((friend) => {
            const joinedDate = toMillis(friend.joinedAt)
              ? new Date(toMillis(friend.joinedAt)).toLocaleDateString(undefined, {
                  month: 'short',
                  year: 'numeric',
                })
              : 'Member';
            const isSelf = friend.uid === currentUser.uid;
            const isBlocked = blockedSet.has(friend.uid);

            return (
              <div
                key={friend.uid}
                className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#0D1322]/90 backdrop-blur-xl p-5 flex flex-col justify-between gap-4 hover:border-blue-500/30 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <MemberAvatar
                      src={friend.avatarUrl}
                      name={friend.displayName}
                      size="md"
                      isOnline={friend.isOnline}
                      showPresence
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                        {friend.displayName}
                        {isSelf && (
                          <span className="ml-1.5 text-xs font-normal text-slate-400">(You)</span>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => copyText(`@${friend.username}`, `handle_${friend.uid}`)}
                        className="inline-flex items-center gap-1 text-xs font-mono text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        title="Copy username"
                      >
                        <span className="truncate">@{friend.username}</span>
                        {copiedKey === `handle_${friend.uid}` ? (
                          <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                          <Copy className="w-3 h-3 opacity-60 shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>

                  {friend.customBadge && (
                    <p className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      <Sparkles className="w-3 h-3" />
                      {friend.customBadge}
                    </p>
                  )}

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed min-h-[32px]">
                    {friend.profileVisibility === 'minimal' && !isSelf
                      ? 'Available on MA².'
                      : friend.bio || 'Available on MA².'}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-200/80 dark:border-white/10 space-y-3">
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
                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Message
                      </button>
                      {onStartCall && !isBlocked && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void onStartCall({
                                title: `${currentUser.displayName.split(' ')[0]} & ${friend.displayName.split(' ')[0]}`,
                                callType: 'voice',
                                inviteeUids: [friend.uid],
                              })
                            }
                            aria-label={`Voice call ${friend.displayName}`}
                            title="Voice call"
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 transition-colors"
                          >
                            <PhoneCall className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onStartCall({
                                title: `${currentUser.displayName.split(' ')[0]} & ${friend.displayName.split(' ')[0]}`,
                                callType: 'video',
                                inviteeUids: [friend.uid],
                              })
                            }
                            aria-label={`Video call ${friend.displayName}`}
                            title="Video call"
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 transition-colors"
                          >
                            <Video className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void toggleBlock(friend.uid)}
                        aria-label={isBlocked ? `Unblock ${friend.displayName}` : `Block ${friend.displayName}`}
                        title={isBlocked ? 'Unblock user' : 'Block user'}
                        className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border transition-colors ${
                          isBlocked
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-400 hover:text-amber-500'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportingMember(friend)}
                        aria-label={`Report ${friend.displayName}`}
                        title="Report user"
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 hover:text-rose-500 transition-colors"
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

      {/* Report Modal */}
      {reportingMember && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setReportingMember(null)}
        >
          <form
            onSubmit={submitReport}
            onClick={(e) => e.stopPropagation()}
            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1322] p-6 max-w-md w-full space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Report @{reportingMember.username}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Let us know what happened so we can keep MA² safe.
            </p>
            {reportSent ? (
              <p className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">
                Report submitted. Thank you.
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
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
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
