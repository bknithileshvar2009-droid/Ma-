import { useMemo, useState } from 'react';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Database,
  DoorOpen,
  Download,
  HardDrive,
  KeyRound,
  Link2,
  QrCode,
  RotateCcw,
  Shield,
  ShieldOff,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Wrench,
  X,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  makeSafeId,
  toMillis,
} from '../lib/firebase';
import type {
  Announcement,
  AuditLog,
  CallSession,
  CircleEvent,
  CirclePoll,
  CircleRoom,
  ContentReport,
  GalleryPost,
  Invitation,
  LoginLog,
  MemberStatus,
  NavSection,
  PlatformSettings,
  Profile,
  StoryItem,
  SuggestionItem,
  WorkspaceDoc,
} from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface AdminViewProps {
  currentUser: Profile;
  allProfiles: Profile[];
  invitations: Invitation[];
  reports: ContentReport[];
  posts: GalleryPost[];
  stories: StoryItem[];
  rooms: CircleRoom[];
  polls: CirclePoll[];
  announcements: Announcement[];
  events: CircleEvent[];
  loginLogs: LoginLog[];
  auditLogs: AuditLog[];
  workspaces?: WorkspaceDoc[];
  calls?: CallSession[];
  suggestions?: SuggestionItem[];
  settings: PlatformSettings | null;
  onNavigate: (tab: NavSection) => void;
}

type AdminTab = 'members' | 'invites' | 'moderation' | 'rooms' | 'security' | 'settings';

const V3_MODULE_TOGGLES: Array<{ id: string; label: string }> = [
  { id: 'universe', label: 'MA² Universe' },
  { id: 'connect', label: 'MA² Connect (Calls)' },
  { id: 'workspace', label: 'MA² Workspace' },
  { id: 'vibes', label: 'MA² Vibes (Music)' },
  { id: 'celebrations', label: 'MA² Celebrations' },
  { id: 'map', label: 'MA² Memory Map' },
  { id: 'community', label: 'MA² Social Wall' },
  { id: 'gamification', label: 'Gamification & XP' },
  { id: 'randomizer', label: 'Randomizer Tools' },
  { id: 'assistant', label: 'MA² AI Control' },
  { id: 'archive', label: 'MA² Archive' },
  { id: 'games', label: 'Gaming Zone' },
  { id: 'study', label: 'Study Zone' },
];

export function AdminView({
  currentUser,
  allProfiles,
  invitations,
  reports,
  posts,
  stories,
  rooms,
  polls,
  announcements,
  events,
  loginLogs,
  auditLogs,
  workspaces = [],
  calls = [],
  suggestions = [],
  settings,
  onNavigate,
}: AdminViewProps) {
  const [tab, setTab] = useState<AdminTab>('members');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState('');
  const [backupPreview, setBackupPreview] = useState('');

  // Invite form
  const [inviteNote, setInviteNote] = useState('');
  const [intendedEmail, setIntendedEmail] = useState('');
  const [maxUses, setMaxUses] = useState(1);
  const [expiryHours, setExpiryHours] = useState<number>(168); // 7 days default, 0 = never

  // Settings form
  const [circleName, setCircleName] = useState(settings?.circleName || 'MA²');
  const [tagline, setTagline] = useState(settings?.tagline || 'Only Us. Our Own World.');
  const [allowMemberPosts, setAllowMemberPosts] = useState(settings?.allowMemberPosts ?? true);
  const [allowMemberEvents, setAllowMemberEvents] = useState(settings?.allowMemberEvents ?? true);
  const [strictEmailMatch, setStrictEmailMatch] = useState(
    settings?.requireStrictInviteEmailMatch ?? false,
  );
  const [maintenanceMode, setMaintenanceMode] = useState(settings?.maintenanceMode ?? false);
  const [allowStoryUploads, setAllowStoryUploads] = useState(
    settings?.allowStoryUploads ?? true,
  );
  const [allowRoomsCreation, setAllowRoomsCreation] = useState(
    settings?.allowRoomsCreation ?? true,
  );
  const [disabledModules, setDisabledModules] = useState<string[]>(
    settings?.disabledModules || [],
  );
  const [settingsSaved, setSettingsSaved] = useState('');

  const recordAudit = (action: string, target: string, details: string) => {
    void addDoc(collection(db, 'audit_logs'), {
      actorUid: currentUser.uid,
      actorName: currentUser.displayName,
      action: action.slice(0, 80),
      target: target.slice(0, 128),
      details: details.slice(0, 400),
      createdAt: serverTimestamp(),
    }).catch(() => {});
  };

  const pendingProfiles = allProfiles.filter((p) => p.status === 'pending');
  const sortedProfiles = [...allProfiles].sort(
    (a, b) => toMillis(b.createdAt) - toMillis(a.createdAt),
  );
  const sortedInvites = [...invitations].sort(
    (a, b) => toMillis(b.createdAt) - toMillis(a.createdAt),
  );
  const sortedReports = [...reports].sort(
    (a, b) => toMillis(b.createdAt) - toMillis(a.createdAt),
  );
  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  // Storage meter estimation across embedded/linked media
  const storageStats = useMemo(() => {
    const postBytes = posts.reduce((acc, p) => acc + (p.mediaUrl?.length || 0), 0);
    const storyBytes = stories.reduce((acc, s) => acc + (s.mediaUrl?.length || 0), 0);
    const profileBytes = allProfiles.reduce(
      (acc, p) => acc + (p.avatarUrl?.length || 0) + (p.coverUrl?.length || 0),
      0,
    );
    const totalKb = Math.round((postBytes + storyBytes + profileBytes) / 1024);
    return {
      totalKb,
      postsKb: Math.round(postBytes / 1024),
      storiesKb: Math.round(storyBytes / 1024),
      profilesKb: Math.round(profileBytes / 1024),
    };
  }, [posts, stories, allProfiles]);

  const generateInviteCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'MA2-';
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = generateInviteCode();
    setBusyId('create-invite');
    try {
      const expiresAt =
        expiryHours > 0
          ? Timestamp.fromMillis(Date.now() + expiryHours * 3600 * 1000)
          : null;
      await setDoc(doc(db, 'invitations', code), {
        code,
        createdBy: currentUser.uid,
        note: inviteNote.trim().slice(0, 120),
        intendedEmail: intendedEmail.trim().toLowerCase().slice(0, 160),
        maxUses: Math.min(50, Math.max(1, Number(maxUses) || 1)),
        usesCount: 0,
        revoked: false,
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordAudit(
        'create_invite',
        code,
        `Max uses: ${maxUses} · Expiry: ${expiryHours > 0 ? `${expiryHours}h` : 'Never'} · ${inviteNote || 'General'}`,
      );
      setInviteNote('');
      setIntendedEmail('');
      setMaxUses(1);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `invitations/${code}`);
    } finally {
      setBusyId(null);
    }
  };

  const toggleRevokeInvite = async (inv: Invitation) => {
    setBusyId(inv.code);
    try {
      await updateDoc(doc(db, 'invitations', inv.code), {
        revoked: !inv.revoked,
        updatedAt: serverTimestamp(),
      });
      recordAudit(inv.revoked ? 'restore_invite' : 'revoke_invite', inv.code, 'Updated status');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `invitations/${inv.code}`);
    } finally {
      setBusyId(null);
    }
  };

  const deleteInvite = async (code: string) => {
    setBusyId(code);
    try {
      await deleteDoc(doc(db, 'invitations', code));
      recordAudit('delete_invite', code, 'Permanently removed invitation code');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `invitations/${code}`);
    } finally {
      setBusyId(null);
    }
  };

  const updateMemberStatus = async (target: Profile, nextStatus: MemberStatus) => {
    if (target.uid === currentUser.uid && nextStatus !== 'approved') return;
    setBusyId(target.uid);
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.update(doc(db, 'profiles', target.uid), {
      status: nextStatus,
      updatedAt: now,
    });
    batch.update(doc(db, 'memberships', target.uid), {
      status: nextStatus,
      reviewedBy: currentUser.uid,
      updatedAt: now,
    });

    if (nextStatus === 'approved') {
      batch.set(doc(db, 'notifications', makeSafeId('notif')), {
        recipientUid: target.uid,
        senderUid: currentUser.uid,
        type: 'approval',
        title: 'Welcome to MA²',
        body: 'Your membership has been approved by the administrator.',
        linkTab: 'feed',
        read: false,
        createdAt: now,
      });
    }

    try {
      await batch.commit();
      recordAudit('member_status', target.username, `Changed status to ${nextStatus}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `profiles/${target.uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const toggleMemberAdminRole = async (target: Profile) => {
    if (target.uid === currentUser.uid) return;
    const nextRole = target.role === 'admin' ? 'member' : 'admin';
    setBusyId(target.uid);
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.update(doc(db, 'profiles', target.uid), {
      role: nextRole,
      updatedAt: now,
    });
    batch.update(doc(db, 'memberships', target.uid), {
      role: nextRole,
      reviewedBy: currentUser.uid,
      updatedAt: now,
    });
    if (nextRole === 'admin') {
      batch.set(doc(db, 'admins', target.uid), {
        uid: target.uid,
        grantedBy: currentUser.uid,
        createdAt: now,
      });
    } else {
      batch.delete(doc(db, 'admins', target.uid));
    }

    try {
      await batch.commit();
      recordAudit('member_role', target.username, `Changed role to ${nextRole}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${target.uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const removeMember = async (target: Profile) => {
    if (target.uid === currentUser.uid) return;
    setBusyId(target.uid);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'profiles', target.uid));
    batch.delete(doc(db, 'memberships', target.uid));
    batch.delete(doc(db, 'usernames', target.username));
    if (target.role === 'admin') {
      batch.delete(doc(db, 'admins', target.uid));
    }
    try {
      await batch.commit();
      recordAudit('remove_member', target.username, 'Deleted profile & username claim');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `profiles/${target.uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveReport = async (
    report: ContentReport,
    nextStatus: 'resolved' | 'dismissed',
  ) => {
    setBusyId(report.id);
    try {
      await updateDoc(doc(db, 'reports', report.id), {
        status: nextStatus,
        reviewedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      recordAudit('moderation_report', report.id, `Marked ${nextStatus}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports/${report.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteReportedPost = async (postId: string, reportId: string) => {
    setBusyId(reportId);
    try {
      await deleteDoc(doc(db, 'posts', postId));
      await updateDoc(doc(db, 'reports', reportId), {
        status: 'resolved',
        reviewedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      recordAudit('delete_reported_post', postId, `Resolved report ${reportId}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('settings');
    setSettingsSaved('');
    try {
      await setDoc(doc(db, 'settings', 'platform'), {
        circleName: circleName.trim().slice(0, 64) || 'MA²',
        tagline: tagline.trim().slice(0, 140) || 'Only Us. Our Own World.',
        allowMemberPosts,
        allowMemberEvents,
        requireStrictInviteEmailMatch: strictEmailMatch,
        maintenanceMode,
        allowStoryUploads,
        allowRoomsCreation,
        disabledModules,
        lastBackupAt: settings?.lastBackupAt || null,
        lastBackupBy: settings?.lastBackupBy || '',
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      recordAudit(
        'update_settings',
        'platform',
        `Maintenance: ${maintenanceMode}, Disabled modules: ${disabledModules.length}`,
      );
      setSettingsSaved('Platform settings & module controls saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/platform');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadBackup = async () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      exportedBy: currentUser.username,
      counts: {
        profiles: allProfiles.length,
        invitations: invitations.length,
        posts: posts.length,
        stories: stories.length,
        rooms: rooms.length,
        polls: polls.length,
        announcements: announcements.length,
        events: events.length,
        workspaces: workspaces.length,
        calls: calls.length,
        suggestions: suggestions.length,
      },
      data: {
        profiles: allProfiles,
        invitations,
        announcements,
        events,
        rooms,
        polls,
        workspaces,
        suggestions,
        settings,
      },
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ma2-v3-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    try {
      await updateDoc(doc(db, 'settings', 'platform'), {
        lastBackupAt: serverTimestamp(),
        lastBackupBy: currentUser.username,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Optional metadata update
    }
    recordAudit('export_backup', 'circle_snapshot', `Exported V3 snapshot (${allProfiles.length} profiles)`);
  };

  const handleInspectBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { exportedAt?: string; counts?: Record<string, number> };
      setBackupPreview(
        `Valid backup from ${parsed.exportedAt || 'unknown date'} (${JSON.stringify(parsed.counts || {})})`,
      );
    } catch {
      setBackupPreview('Invalid JSON backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const copyText = (value: string, key: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedCode(key);
    setTimeout(() => setCopiedCode(''), 1500);
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="ma2-glass rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
          {(
            [
              { id: 'members', label: `Members (${pendingProfiles.length})` },
              { id: 'invites', label: `Invites (${invitations.length})` },
              { id: 'moderation', label: `Moderation (${openReportsCount})` },
              { id: 'rooms', label: `Rooms & Media (${rooms.length})` },
              { id: 'security', label: `Security Logs (${auditLogs.length})` },
              { id: 'settings', label: 'Controls & Backup' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
          <Shield className="w-4 h-4 text-blue-500" />
          <span>Admin Control V3</span>
        </div>
      </div>

      {/* Security Alert Banner */}
      {(openReportsCount > 0 || allProfiles.some((p) => p.status === 'suspended')) && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            Security Attention: {openReportsCount} open content report(s) ·{' '}
            {allProfiles.filter((p) => p.status === 'suspended').length} suspended member(s).
          </span>
          <button
            type="button"
            onClick={() => setTab(openReportsCount > 0 ? 'moderation' : 'members')}
            className="underline font-semibold"
          >
            Review Now
          </button>
        </div>
      )}

      {/* TAB 1: MEMBERS & APPROVALS */}
      {tab === 'members' && (
        <div className="space-y-6">
          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Pending Approval Queue ({pendingProfiles.length})
            </h2>
            {pendingProfiles.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No pending registrations awaiting approval.
              </p>
            ) : (
              <div className="space-y-3">
                {pendingProfiles.map((p) => (
                  <div
                    key={p.uid}
                    className="p-4 rounded-xl bg-slate-100/70 dark:bg-white/[0.03] border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MemberAvatar src={p.avatarUrl} name={p.displayName} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {p.displayName}
                        </p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          @{p.username} · Invite: {p.inviteCode}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === p.uid}
                        onClick={() => void updateMemberStatus(p, 'approved')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === p.uid}
                        onClick={() => void updateMemberStatus(p, 'rejected')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-200 text-xs font-medium"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              All Members ({sortedProfiles.length})
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-white/10">
              {sortedProfiles.map((m) => {
                const isSelf = m.uid === currentUser.uid;
                return (
                  <div
                    key={m.uid}
                    className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MemberAvatar
                        src={m.avatarUrl}
                        name={m.displayName}
                        size="sm"
                        isOnline={m.isOnline}
                        showPresence
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {m.displayName} {isSelf && '(You)'}
                        </p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          ID: MA2-{m.uid.slice(0, 8).toUpperCase()} · @{m.username} · Role: {m.role} · Status: {m.status}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyText(`MA2-${m.uid.slice(0, 8).toUpperCase()}`, `id_${m.uid}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs font-mono text-blue-600 dark:text-blue-300"
                      >
                        {copiedCode === `id_${m.uid}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <QrCode className="w-3.5 h-3.5" />
                        )}
                        Copy ID
                      </button>
                      {!isSelf && (
                        <>
                        {m.status === 'approved' ? (
                          <button
                            type="button"
                            disabled={busyId === m.uid}
                            onClick={() => void updateMemberStatus(m, 'suspended')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-200 text-xs"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === m.uid}
                            onClick={() => void updateMemberStatus(m, 'approved')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200 text-xs"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore / Approve
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busyId === m.uid}
                          onClick={() => void toggleMemberAdminRole(m)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-700 dark:text-slate-200 text-xs"
                        >
                          {m.role === 'admin' ? (
                            <>
                              <ShieldOff className="w-3.5 h-3.5" />
                              Revoke Admin
                            </>
                          ) : (
                            <>
                              <Shield className="w-3.5 h-3.5 text-blue-500" />
                              Make Admin
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={busyId === m.uid}
                          onClick={() => void removeMember(m)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200 text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: INVITATIONS */}
      {tab === 'invites' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateInvite} className="ma2-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Generate Revocable Invitation
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                maxLength={120}
                value={inviteNote}
                onChange={(e) => setInviteNote(e.target.value)}
                placeholder="Friend's name or note"
                className="px-3.5 py-2.5 rounded-xl ma2-input text-sm"
              />
              <input
                type="email"
                maxLength={160}
                value={intendedEmail}
                onChange={(e) => setIntendedEmail(e.target.value)}
                placeholder="Lock to email (optional)"
                className="px-3.5 py-2.5 rounded-xl ma2-input text-sm"
              />
              <select
                value={expiryHours}
                onChange={(e) => setExpiryHours(Number(e.target.value))}
                aria-label="Invite expiration"
                className="px-3.5 py-2.5 rounded-xl ma2-input text-sm"
              >
                <option value={24}>Expires in 24h</option>
                <option value={168}>Expires in 7 days</option>
                <option value={720}>Expires in 30 days</option>
                <option value={0}>No Expiration</option>
              </select>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={maxUses}
                  onChange={(e) => setMaxUses(Number(e.target.value))}
                  className="w-20 px-3 py-2.5 rounded-xl ma2-input text-sm font-mono"
                  title="Max uses"
                />
                <button
                  type="submit"
                  disabled={busyId === 'create-invite'}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap"
                >
                  Generate
                </button>
              </div>
            </div>
          </form>

          <section className="ma2-glass rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Issued Invitation Codes
            </h3>
            {sortedInvites.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No invitation codes created yet. Generate one above to invite a friend.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-white/10">
                {sortedInvites.map((inv) => {
                  const inviteLink = `${window.location.origin}/?invite=${inv.code}`;
                  const expired = Boolean(inv.expiresAt && inv.expiresAt.toMillis() < Date.now());
                  return (
                    <div
                      key={inv.code}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="font-mono text-sm font-semibold text-blue-600 dark:text-blue-300">
                            {inv.code}
                          </span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {inv.usesCount}/{inv.maxUses} used
                          </span>
                          <span
                            className={`text-xs font-mono ${
                              inv.revoked || expired ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {inv.revoked ? 'Revoked' : expired ? 'Expired' : 'Active'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {inv.note || 'General circle invite'}
                          {inv.intendedEmail ? ` · Reserved for ${inv.intendedEmail}` : ''}
                          {inv.expiresAt
                            ? ` · Expires ${new Date(inv.expiresAt.toMillis()).toLocaleDateString()}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => copyText(inv.code, `code_${inv.code}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs text-slate-800 dark:text-slate-200"
                        >
                          {copiedCode === `code_${inv.code}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          Code
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(inviteLink, `link_${inv.code}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs text-slate-800 dark:text-slate-200"
                        >
                          {copiedCode === `link_${inv.code}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" />
                          )}
                          Invite Link
                        </button>
                        <button
                          type="button"
                          disabled={busyId === inv.code}
                          onClick={() => void toggleRevokeInvite(inv)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs text-amber-700 dark:text-amber-200"
                        >
                          {inv.revoked ? 'Restore' : 'Revoke'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === inv.code}
                          onClick={() => void deleteInvite(inv.code)}
                          aria-label={`Delete invite ${inv.code}`}
                          className="p-1.5 rounded-lg border border-rose-500/30 text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: MODERATION & REPORTS */}
      {tab === 'moderation' && (
        <section className="ma2-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Reported Content Queue
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onNavigate('announcements')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-slate-200"
              >
                Announcements
              </button>
              <button
                type="button"
                onClick={() => onNavigate('gallery')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-slate-200"
              >
                Gallery
              </button>
            </div>
          </div>

          {sortedReports.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No content reports submitted.</p>
          ) : (
            <div className="space-y-3">
              {sortedReports.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className="uppercase text-blue-600 dark:text-blue-300">
                        {r.targetType}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">Status: {r.status}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatRelativeTime(r.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-900 dark:text-white">{r.reason}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Reported by {r.reporterName} · Target ID: {r.targetId}
                    </p>
                  </div>

                  {r.status === 'open' && (
                    <div className="flex flex-wrap gap-2 shrink-0">
                      {r.targetType === 'post' && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void handleDeleteReportedPost(r.targetId, r.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Post
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void handleResolveReport(r, 'resolved')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Resolve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void handleResolveReport(r, 'dismissed')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300 text-xs"
                      >
                        <X className="w-3.5 h-3.5" />
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: ROOMS & STORIES MANAGEMENT */}
      {tab === 'rooms' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <DoorOpen className="w-4 h-4 text-blue-500" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Circle Rooms ({rooms.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('rooms')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Open Rooms
              </button>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-white/10">
              {rooms.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No rooms created yet.</p>
              ) : (
                rooms.map((r) => (
                  <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {r.name}
                      </p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {r.category} · {r.memberIds.length} members · {r.isPrivate ? 'Private' : 'Open'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteDoc(doc(db, 'rooms', r.id));
                        recordAudit('delete_room', r.id, `Removed room ${r.name}`);
                      }}
                      className="p-2 rounded-lg border border-rose-500/30 text-rose-500"
                      aria-label="Delete room"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Active Stories ({stories.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('stories')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                View Stories
              </button>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-white/10">
              {stories.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No stories stored.</p>
              ) : (
                stories.map((st) => (
                  <div key={st.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        @{st.authorUsername} · {st.mediaType}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {st.caption || 'No caption'} · {st.viewsCount} views
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteDoc(doc(db, 'stories', st.id));
                        recordAudit('delete_story', st.id, `Removed story by @${st.authorUsername}`);
                      }}
                      className="p-2 rounded-lg border border-rose-500/30 text-rose-500"
                      aria-label="Delete story"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: SECURITY LOGS & LOGIN ACTIVITY */}
      {tab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="ma2-glass rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Recent Member Logins ({loginLogs.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-white/10 max-h-96 overflow-y-auto">
              {loginLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No login events recorded yet.</p>
              ) : (
                [...loginLogs]
                  .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
                  .map((log) => (
                    <div key={log.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {log.displayName} (@{log.username})
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {formatRelativeTime(log.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {log.deviceInfo}
                      </p>
                    </div>
                  ))
              )}
            </div>
          </section>

          <section className="ma2-glass rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-violet-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Admin Security Audit Trail ({auditLogs.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-white/10 max-h-96 overflow-y-auto">
              {auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No admin audit actions logged yet.</p>
              ) : (
                [...auditLogs]
                  .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
                  .map((a) => (
                    <div key={a.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-300">
                          {a.action} → {a.target}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {formatRelativeTime(a.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {a.actorName}: {a.details}
                      </p>
                    </div>
                  ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 6: CONTROLS, STORAGE MONITOR & BACKUP */}
      {tab === 'settings' && (
        <div className="space-y-6">
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="ma2-glass rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Approved Friends</p>
              <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {allProfiles.filter((p) => p.status === 'approved').length}
              </p>
            </div>
            <div className="ma2-glass rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Posts &amp; Stories</p>
              <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {posts.length + stories.length}
              </p>
            </div>
            <div className="ma2-glass rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Events &amp; Polls</p>
              <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {events.length + polls.length}
              </p>
            </div>
            <div className="ma2-glass rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Media Footprint</span>
                <HardDrive className="w-3.5 h-3.5 text-blue-500" />
              </div>
              <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {storageStats.totalKb} KB
              </p>
            </div>
          </section>

          <form onSubmit={handleSaveSettings} className="ma2-glass rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Platform Controls &amp; Maintenance
            </h2>
            {settingsSaved && (
              <p className="text-xs text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {settingsSaved}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Circle Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={circleName}
                  onChange={(e) => setCircleName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Brand Tagline
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <span>Allow approved members to share posts &amp; gallery uploads</span>
                <input
                  type="checkbox"
                  checked={allowMemberPosts}
                  onChange={(e) => setAllowMemberPosts(e.target.checked)}
                  className="w-4 h-4 accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <span>Allow approved members to create 24h stories</span>
                <input
                  type="checkbox"
                  checked={allowStoryUploads}
                  onChange={(e) => setAllowStoryUploads(e.target.checked)}
                  className="w-4 h-4 accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <span>Allow approved members to create custom MA² rooms</span>
                <input
                  type="checkbox"
                  checked={allowRoomsCreation}
                  onChange={(e) => setAllowRoomsCreation(e.target.checked)}
                  className="w-4 h-4 accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <span>Allow approved members to schedule calendar events</span>
                <input
                  type="checkbox"
                  checked={allowMemberEvents}
                  onChange={(e) => setAllowMemberEvents(e.target.checked)}
                  className="w-4 h-4 accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <span>Enforce strict invitation email matching by default</span>
                <input
                  type="checkbox"
                  checked={strictEmailMatch}
                  onChange={(e) => setStrictEmailMatch(e.target.checked)}
                  className="w-4 h-4 accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm font-medium text-amber-700 dark:text-amber-300 cursor-pointer pt-2 border-t border-slate-200 dark:border-white/10">
                <span className="inline-flex items-center gap-1.5">
                  <Wrench className="w-4 h-4" />
                  Maintenance Mode (pauses non-admin access safely)
                </span>
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-2.5">
              <p className="text-xs font-mono uppercase text-slate-500 dark:text-slate-400">
                Module Visibility Controls (Toggle enabled modules for members)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {V3_MODULE_TOGGLES.map((mod) => {
                  const enabled = !disabledModules.includes(mod.id);
                  return (
                    <label
                      key={mod.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white/50 dark:bg-white/[0.02] text-xs cursor-pointer"
                    >
                      <span className="text-slate-700 dark:text-slate-200">{mod.label}</span>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setDisabledModules((prev) => prev.filter((x) => x !== mod.id));
                          } else {
                            setDisabledModules((prev) => Array.from(new Set([...prev, mod.id])));
                          }
                        }}
                        className="w-4 h-4 accent-blue-500"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={busyId === 'settings'}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
            >
              Save Platform Controls
            </button>
          </form>

          {/* Backup & Recovery Snapshot */}
          <section className="ma2-glass rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-violet-500" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Backup &amp; Recovery Export
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Export a JSON snapshot of profiles, invitations, announcements, events, rooms, polls, and platform settings, or inspect an existing backup archive.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
              >
                <Download className="w-4 h-4" />
                Download Circle Backup (JSON)
              </button>

              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <Upload className="w-4 h-4" />
                Verify Backup Archive
                <input
                  type="file"
                  accept="application/json"
                  onChange={handleInspectBackup}
                  className="hidden"
                />
              </label>
            </div>
            {backupPreview && (
              <p className="text-xs font-mono text-emerald-600 dark:text-emerald-300">
                {backupPreview}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
