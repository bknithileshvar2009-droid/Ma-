import { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Archive,
  Bookmark,
  BookmarkCheck,
  Calendar,
  Download,
  FileText,
  Film,
  Images,
  Lock,
  Megaphone,
  Search,
  Sparkles,
} from 'lucide-react';
import { OperationType, db, formatRelativeTime, handleFirestoreError } from '../lib/firebase';
import type {
  Announcement,
  CircleEvent,
  GalleryPost,
  MemoryPin,
  Profile,
  StudySession,
  WorkspaceDoc,
} from '../types/ma2';

interface ArchiveViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  posts: GalleryPost[];
  announcements: Announcement[];
  workspaces: WorkspaceDoc[];
  events: CircleEvent[];
  memoryPins: MemoryPin[];
  studySessions: StudySession[];
}

type ArchiveFilter =
  | 'all'
  | 'recordings'
  | 'favorites'
  | 'posts'
  | 'media'
  | 'announcements'
  | 'workspaces';

export function ArchiveView({
  currentUser,
  isAdmin,
  posts,
  announcements,
  workspaces,
  events,
  memoryPins,
  studySessions,
}: ArchiveViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ArchiveFilter>('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [notice, setNotice] = useState('');

  const favoriteIds = useMemo(() => new Set(currentUser.favoritePostIds || []), [currentUser.favoritePostIds]);

  const monthsAvailable = useMemo(() => {
    const set = new Set<string>();
    for (const p of posts) {
      if (p.createdAt) {
        set.add(new Date(p.createdAt.toMillis()).toISOString().slice(0, 7));
      }
    }
    return Array.from(set).sort().reverse();
  }, [posts]);

  const toggleFavorite = async (postId: string) => {
    const existing = currentUser.favoritePostIds || [];
    const next = existing.includes(postId)
      ? existing.filter((id) => id !== postId)
      : [...existing, postId].slice(-150);
    try {
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        favoritePostIds: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${currentUser.uid}`);
    }
  };

  const q = search.trim().toLowerCase();

  const isCallRecordingDoc = (w: WorkspaceDoc) =>
    w.docType === 'file' &&
    Boolean(w.sharedFileUrl) &&
    (w.sharedFileName.startsWith('ma2-call-') ||
      w.sharedFileUrl.startsWith('data:audio/') ||
      w.sharedFileUrl.startsWith('data:video/') ||
      w.sharedFileUrl.includes('call_recordings'));

  const filteredRecordings = useMemo(() => {
    if (filter !== 'all' && filter !== 'recordings') return [];
    return workspaces.filter((w) => {
      if (!isCallRecordingDoc(w)) return false;
      if (!q) return true;
      return `${w.title} ${w.content} ${w.ownerName} ${w.sharedFileName}`.toLowerCase().includes(q);
    });
  }, [workspaces, filter, q]);

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (filter === 'favorites' && !favoriteIds.has(p.id)) return false;
      if (filter === 'media' && p.mediaType === 'status') return false;
      if (filter === 'announcements' || filter === 'workspaces' || filter === 'recordings') {
        return false;
      }
      if (monthFilter !== 'all' && p.createdAt) {
        const ym = new Date(p.createdAt.toMillis()).toISOString().slice(0, 7);
        if (ym !== monthFilter) return false;
      }
      if (q) {
        const hay = `${p.authorName} ${p.authorUsername} ${p.caption}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [posts, filter, favoriteIds, monthFilter, q]);

  const filteredAnnouncements = useMemo(() => {
    if (filter !== 'all' && filter !== 'announcements') return [];
    return announcements.filter((a) => {
      if (!q) return true;
      return `${a.title} ${a.body} ${a.authorName}`.toLowerCase().includes(q);
    });
  }, [announcements, filter, q]);

  const filteredWorkspaces = useMemo(() => {
    if (filter !== 'all' && filter !== 'workspaces') return [];
    return workspaces.filter((w) => {
      if (isCallRecordingDoc(w)) return false;
      if (!q) return true;
      return `${w.title} ${w.content} ${w.ownerName}`.toLowerCase().includes(q);
    });
  }, [workspaces, filter, q]);

  const handleExportPersonalData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      memberCode: `MA2-${currentUser.uid.slice(0, 8).toUpperCase()}`,
      profile: currentUser,
      myPosts: posts.filter((p) => p.authorId === currentUser.uid),
      myFavorites: posts.filter((p) => favoriteIds.has(p.id)),
      myStudySessions: studySessions.filter((s) => s.uid === currentUser.uid),
      myMemoryPins: memoryPins.filter((m) => m.authorUid === currentUser.uid),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ma2-personal-archive-${currentUser.username}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice('Personal archive JSON exported.');
  };

  const handleExportCircleBackup = () => {
    if (!isAdmin) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: currentUser.username,
      postsCount: posts.length,
      announcementsCount: announcements.length,
      workspacesCount: workspaces.length,
      eventsCount: events.length,
      posts,
      announcements,
      workspaces,
      events,
      memoryPins,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ma2-authorized-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice('Authorized circle archive backup downloaded.');
  };

  return (
    <div className="space-y-6">
      {/* Archive Header & Controls */}
      <section className="ma2-glass rounded-3xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Archive className="w-5 h-5 text-blue-500" />
              MA² Memory &amp; Knowledge Archive
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Search historical posts, documents, announcements, organize photos by date, and export your data.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPersonalData}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-blue-500" />
              Export My Data (JSON)
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={handleExportCircleBackup}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Authorized Backup
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
            <Sparkles className="w-4 h-4" />
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search historical posts, announcements, workspace docs, or authors..."
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl ma2-input text-xs"
            />
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl ma2-input text-xs"
            >
              <option value="all">All Dates</option>
              {monthsAvailable.map((ym) => (
                <option key={ym} value={ym}>
                  {ym}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All Archive' },
              { id: 'recordings', label: 'Call Recordings' },
              { id: 'favorites', label: `Saved Favorites (${favoriteIds.size})` },
              { id: 'media', label: 'Photos & Videos' },
              { id: 'posts', label: 'Posts' },
              { id: 'announcements', label: 'Announcements' },
              { id: 'workspaces', label: 'Shared Docs' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-medium ${
                filter === item.id
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/* Private Call Recordings */}
      {filteredRecordings.length > 0 && (
        <section className="ma2-glass rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Film className="w-4 h-4 text-emerald-500" />
            Private Call Recordings ({filteredRecordings.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredRecordings.map((rec) => {
              const isAudio =
                rec.sharedFileName.includes('-audio-') ||
                rec.sharedFileUrl.startsWith('data:audio/');
              return (
                <div
                  key={rec.id}
                  className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {rec.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        Recorded by {rec.ownerName} · {formatRelativeTime(rec.createdAt)}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10px] font-mono shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      {rec.visibility === 'restricted' ? 'Private' : 'Circle'}
                    </span>
                  </div>

                  {isAudio ? (
                    <audio src={rec.sharedFileUrl} controls className="w-full" />
                  ) : (
                    <video
                      src={rec.sharedFileUrl}
                      controls
                      playsInline
                      className="w-full max-h-56 rounded-xl bg-black object-contain"
                    />
                  )}

                  {rec.content && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-line">
                      {rec.content}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[10px] font-mono text-slate-400 truncate">
                      {rec.sharedFileName}
                    </span>
                    <a
                      href={rec.sharedFileUrl}
                      download={rec.sharedFileName || 'ma2-recording.webm'}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/10 shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      Download
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Results Grid */}
      {filteredAnnouncements.length > 0 && (
        <section className="ma2-glass rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-amber-500" />
            Archived Announcements ({filteredAnnouncements.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredAnnouncements.map((a) => (
              <div
                key={a.id}
                className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02]"
              >
                <p className="text-xs font-semibold text-slate-900 dark:text-white">{a.title}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-3">
                  {a.body}
                </p>
                <p className="text-[11px] font-mono text-slate-500 mt-2">
                  By {a.authorName} • {formatRelativeTime(a.createdAt)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {filteredWorkspaces.length > 0 && (
        <section className="ma2-glass rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-4 h-4 text-violet-500" />
            Shared Workspace Documents ({filteredWorkspaces.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredWorkspaces.map((w) => (
              <div
                key={w.id}
                className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02]"
              >
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  {w.title} (v{w.version})
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-3">
                  {w.content || w.sharedFileName || 'Whiteboard / Workspace'}
                </p>
                <p className="text-[11px] font-mono text-slate-500 mt-2">
                  Owner: {w.ownerName} • {formatRelativeTime(w.updatedAt)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="ma2-glass rounded-3xl p-5 space-y-4">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Images className="w-4 h-4 text-blue-500" />
          Memories &amp; Timeline Archive ({filteredPosts.length})
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPosts.map((p) => {
            const isFav = favoriteIds.has(p.id);
            return (
              <article
                key={p.id}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {p.mediaType === 'image' && p.mediaUrl && (
                    <img src={p.mediaUrl} alt={p.caption || 'Memory'} className="w-full h-40 object-cover" />
                  )}
                  {p.mediaType === 'video' && p.mediaUrl && (
                    <video src={p.mediaUrl} controls className="w-full h-40 object-cover bg-black" />
                  )}
                  <div className="p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {p.authorName}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {formatRelativeTime(p.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-3">
                      {p.caption || 'Shared photo memory'}
                    </p>
                  </div>
                </div>
                <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-white/10 flex items-center justify-between">
                  <span className="text-[11px] font-mono text-slate-500">
                    {p.likesCount} likes • {p.commentsCount} comments
                  </span>
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(p.id)}
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      isFav ? 'text-amber-500' : 'text-slate-500 hover:text-blue-500'
                    }`}
                  >
                    {isFav ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                    {isFav ? 'Saved' : 'Save'}
                  </button>
                </div>
              </article>
            );
          })}
          {filteredPosts.length === 0 &&
            filteredRecordings.length === 0 &&
            filteredAnnouncements.length === 0 &&
            filteredWorkspaces.length === 0 && (
              <p className="sm:col-span-2 lg:col-span-3 text-center text-xs text-slate-500 py-8">
                No archived items matched your filters.
              </p>
            )}
        </div>
      </section>
    </div>
  );
}
