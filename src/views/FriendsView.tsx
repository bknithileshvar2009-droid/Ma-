import { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Ban,
  Check,
  Copy,
  DoorOpen,
  Flag,
  MessageSquare,
  PhoneCall,
  Search,
  Share2,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  toMillis,
} from '../lib/firebase';
import { dispatchPushActivity } from '../hooks/usePushNotifications';
import type { AppNotification, NavSection, Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface FriendsViewProps {
  currentUser: Profile;
  friends: Profile[];
  notifications?: AppNotification[];
  onStartDirectChat: (friend: Profile) => Promise<void>;
  onStartCall?: (opts: {
    title: string;
    callType: 'voice' | 'video' | 'group';
    inviteeUids: string[];
  }) => Promise<void>;
  onNavigate?: (tab: NavSection) => void;
}

type FilterMode = 'all' | 'online' | 'recent' | 'requests';

export function formatNovaMemberId(uid: string): string {
  return `NOVA-${uid.slice(0, 8).toUpperCase()}`;
}

export function formatMa2MemberId(uid: string): string {
  return formatNovaMemberId(uid);
}

export function FriendsView({
  currentUser,
  friends,
  notifications = [],
  onStartDirectChat,
  onStartCall,
  onNavigate,
}: FriendsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [reportingMember, setReportingMember] = useState<Profile | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [sentRequests, setSentRequests] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(`novachat_friend_reqs_${currentUser.uid}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const blockedSet = useMemo(() => new Set(currentUser.blockedUids || []), [currentUser.blockedUids]);

  const incomingRequests = useMemo(
    () =>
      notifications.filter(
        (n) => !n.read && n.title.toLowerCase().includes('friend request') && n.senderUid !== currentUser.uid,
      ),
    [notifications, currentUser.uid],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const recentCutoff = Date.now() - 24 * 60 * 60 * 1000;
    return friends
      .filter((f) => {
        if (filter === 'online' && !f.isOnline) return false;
        if (filter === 'recent' && !f.isOnline && toMillis(f.lastActiveAt) < recentCutoff) {
          return false;
        }
        if (!q) return true;
        const memberId = formatNovaMemberId(f.uid).toLowerCase();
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
        return toMillis(b.lastActiveAt) - toMillis(a.lastActiveAt);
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
          title: 'Join me on NOVA CHAT',
          text: `Message and call me on NOVA CHAT (@${currentUser.username})`,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    copyText(url, 'share_app');
  };

  const handleSendFriendRequest = async (target: Profile) => {
    if (target.uid === currentUser.uid || sentRequests.includes(target.uid)) return;
    try {
      await addDoc(collection(db, 'notifications'), {
        recipientUid: target.uid,
        senderUid: currentUser.uid,
        type: 'system',
        title: `Friend request from ${currentUser.displayName}`,
        body: `@${currentUser.username} wants to connect with you on NOVA CHAT.`,
        linkTab: 'friends',
        read: false,
        createdAt: serverTimestamp(),
      });
      void dispatchPushActivity({
        recipientUids: [target.uid],
        title: `Friend request from ${currentUser.displayName}`,
        body: `@${currentUser.username} wants to connect on NOVA CHAT.`,
        tab: 'friends',
        category: 'friend_request',
      });
      const next = [...sentRequests, target.uid].slice(0, 200);
      setSentRequests(next);
      try {
        window.localStorage.setItem(`novachat_friend_reqs_${currentUser.uid}`, JSON.stringify(next));
      } catch {
        // ignore
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notifications');
    }
  };

  const handleRespondFriendRequest = async (notif: AppNotification, accept: boolean) => {
    try {
      await updateDoc(doc(db, 'notifications', notif.id), { read: true });
      if (accept && notif.senderUid) {
        await addDoc(collection(db, 'notifications'), {
          recipientUid: notif.senderUid,
          senderUid: currentUser.uid,
          type: 'system',
          title: `${currentUser.displayName} accepted your friend request`,
          body: `You are now connected with @${currentUser.username} on NOVA CHAT.`,
          linkTab: 'friends',
          read: false,
          createdAt: serverTimestamp(),
        });
        void dispatchPushActivity({
          recipientUids: [notif.senderUid],
          title: `${currentUser.displayName} accepted your friend request`,
          body: `Start messaging @${currentUser.username} on NOVA CHAT.`,
          tab: 'friends',
          category: 'friend_accepted',
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.id}`);
    }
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
      <section className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#0D1324]/90 backdrop-blur-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              NOVA Friends
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {friends.length} members on NOVA CHAT · {onlineCount} online now
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('rooms')}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-blue-500/30 bg-blue-600/10 hover:bg-blue-600/20 text-blue-700 dark:text-sky-300 text-xs font-semibold transition-colors"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                NOVA Rooms
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleShareApp()}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-xs font-semibold transition-all shadow-md shadow-blue-900/25"
            >
              {copiedKey === 'share_app' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span>{copiedKey === 'share_app' ? 'Invite Link Copied' : 'Share NOVA Link'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, @username, NOVA ID, or bio..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 self-start md:self-auto overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: `All (${friends.length})` },
                { id: 'online', label: `Online (${onlineCount})` },
                { id: 'recent', label: 'Recent' },
                {
                  id: 'requests',
                  label: `Requests${incomingRequests.length > 0 ? ` (${incomingRequests.length})` : ''}`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Incoming Friend Requests View */}
      {filter === 'requests' ? (
        incomingRequests.length === 0 ? (
          <div className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/80 dark:bg-[#0D1324]/80 p-10 text-center space-y-2">
            <UserCheck className="w-8 h-8 text-blue-500 mx-auto" />
            <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
              No pending friend requests
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              When someone sends you a NOVA CHAT friend request, it will appear right here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {incomingRequests.map((req) => {
              const sender = friends.find((f) => f.uid === req.senderUid);
              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-blue-500/25 bg-white/90 dark:bg-[#0D1324]/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <MemberAvatar
                      src={sender?.avatarUrl || ''}
                      name={sender?.displayName || req.title}
                      size="sm"
                      isOnline={sender?.isOnline}
                      showPresence
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {req.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {req.body} · {formatRelativeTime(req.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleRespondFriendRequest(req, true)}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-xs font-semibold"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRespondFriendRequest(req, false)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/80 dark:bg-[#0D1324]/80 p-10 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No matching people found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Try a different search or share the NOVA CHAT link to invite friends.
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
            const requestSent = sentRequests.includes(friend.uid);

            return (
              <div
                key={friend.uid}
                className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#0D1324]/90 backdrop-blur-xl p-5 flex flex-col justify-between gap-4 hover:border-blue-500/35 transition-colors"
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
                        className="inline-flex items-center gap-1 text-xs font-mono text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-400 transition-colors"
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
                    <p className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-sky-400">
                      <Sparkles className="w-3 h-3" />
                      {friend.customBadge}
                    </p>
                  )}

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed min-h-[32px]">
                    {friend.profileVisibility === 'minimal' && !isSelf
                      ? 'Available on NOVA CHAT.'
                      : friend.bio || 'Available on NOVA CHAT.'}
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
                      {friend.isOnline
                        ? 'Online'
                        : friend.lastActiveAt
                          ? `Active ${formatRelativeTime(friend.lastActiveAt)}`
                          : 'Offline'}
                    </span>
                    <span className="font-mono tabular-nums">Joined {joinedDate}</span>
                  </div>

                  {!isSelf && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void onStartDirectChat(friend)}
                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-xs font-semibold transition-all"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Message
                      </button>
                      <button
                        type="button"
                        disabled={requestSent}
                        onClick={() => void handleSendFriendRequest(friend)}
                        title={requestSent ? 'Friend request sent' : 'Send friend request'}
                        aria-label={`Send friend request to ${friend.displayName}`}
                        className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border transition-colors ${
                          requestSent
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                            : 'border-violet-500/35 bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-300'
                        }`}
                      >
                        {requestSent ? (
                          <UserCheck className="w-4 h-4" />
                        ) : (
                          <UserPlus className="w-4 h-4" />
                        )}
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
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-sky-300 transition-colors"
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
            className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1324] p-6 max-w-md w-full space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Report @{reportingMember.username}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Let us know what happened so we can keep NOVA CHAT safe.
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
