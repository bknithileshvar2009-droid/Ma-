import { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Ban,
  Check,
  Copy,
  Flag,
  Link2,
  MessageSquare,
  PhoneCall,
  QrCode,
  Search,
  Shield,
  Sparkles,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError, toMillis } from '../lib/firebase';
import type { NavSection, Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface FriendsViewProps {
  currentUser: Profile;
  isAdmin?: boolean;
  friends: Profile[];
  onStartDirectChat: (friend: Profile) => Promise<void>;
  onStartCall?: (opts: {
    title: string;
    callType: 'voice' | 'video' | 'group';
    inviteeUids: string[];
  }) => Promise<void>;
  onNavigate?: (tab: NavSection) => void;
}

type FilterMode = 'all' | 'online' | 'admins';

export function formatMa2MemberId(uid: string): string {
  return `MA2-${uid.slice(0, 8).toUpperCase()}`;
}

export function FriendsView({
  currentUser,
  isAdmin = false,
  friends,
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
  const [quickInviteNote, setQuickInviteNote] = useState('');
  const [generatedLink, setGeneratedLink] = useState('');
  const [generatingInvite, setGeneratingInvite] = useState(false);

  const blockedSet = useMemo(() => new Set(currentUser.blockedUids || []), [currentUser.blockedUids]);

  const filtered = friends.filter((f) => {
    if (filter === 'online' && !f.isOnline) return false;
    if (filter === 'admins' && f.role !== 'admin') return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const memberId = formatMa2MemberId(f.uid).toLowerCase();
    return (
      f.displayName.toLowerCase().includes(q) ||
      f.username.toLowerCase().includes(q) ||
      memberId.includes(q) ||
      f.bio.toLowerCase().includes(q)
    );
  });

  const copyText = (val: string, key: string) => {
    void navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1600);
  };

  const handleQuickCreateInviteLink = async () => {
    if (!isAdmin) return;
    setGeneratingInvite(true);
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'MA2-';
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    try {
      await setDoc(doc(db, 'invitations', code), {
        code,
        createdBy: currentUser.uid,
        note: quickInviteNote.trim().slice(0, 120) || `Shared by ${currentUser.displayName}`,
        intendedEmail: '',
        maxUses: 1,
        usesCount: 0,
        revoked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const url = `${window.location.origin}/?invite=${code}`;
      setGeneratedLink(url);
      setQuickInviteNote('');
      copyText(url, 'quick_invite');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `invitations/${code}`);
    } finally {
      setGeneratingInvite(false);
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

  const portalLink = `${window.location.origin}/`;

  return (
    <div className="space-y-6">
      {/* Invite Link Bar */}
      <section className="ma2-glass rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Invite Friends to MA²
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isAdmin
              ? 'Generate a one-click invitation link with a verified code to onboard a new friend.'
              : 'Share the private MA² portal link with invited friends or open Digital IDs to view member passes.'}
          </p>
        </div>

        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              maxLength={80}
              value={quickInviteNote}
              onChange={(e) => setQuickInviteNote(e.target.value)}
              placeholder="Friend's name (optional)"
              className="px-3 py-2 rounded-xl ma2-input text-xs w-44"
            />
            <button
              type="button"
              disabled={generatingInvite}
              onClick={() => void handleQuickCreateInviteLink()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {generatingInvite ? 'Creating...' : 'Create & Copy Invite Link'}
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-slate-200"
              >
                Manage All Invites
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => copyText(portalLink, 'portal_link')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
            >
              {copiedKey === 'portal_link' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'portal_link' ? 'Portal Link Copied' : 'Copy Circle Link'}
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('digital_id')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <QrCode className="w-3.5 h-3.5 text-blue-500" />
                Digital IDs
              </button>
            )}
          </div>
        )}
      </section>

      {generatedLink && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              Active Invite Link Created &amp; Copied
            </p>
            <p className="text-xs font-mono text-slate-700 dark:text-slate-200 truncate">
              {generatedLink}
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText(generatedLink, 'quick_invite')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
          >
            {copiedKey === 'quick_invite' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            Copy Link
          </button>
        </div>
      )}

      {/* Search & Filter */}
      <div className="ma2-glass rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, @username, MA2 ID, or bio..."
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
            const memberId = formatMa2MemberId(friend.uid);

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
                          {friend.displayName} {isSelf && '(You)'}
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

                  {/* Publicly visible MA² ID inside circle */}
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-100/80 dark:bg-black/30 border border-slate-200 dark:border-white/10">
                    <span className="text-[11px] font-mono text-blue-600 dark:text-blue-300 font-semibold">
                      ID: {memberId}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(memberId, `id_${friend.uid}`)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      aria-label={`Copy ${friend.displayName} ID`}
                    >
                      {copiedKey === `id_${friend.uid}` ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedKey === `id_${friend.uid}` ? 'Copied' : 'Copy'}</span>
                    </button>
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
                            className="px-3 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 transition-colors"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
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
                            className="px-3 py-2 rounded-xl border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 transition-colors"
                          >
                            <Video className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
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
