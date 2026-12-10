import { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Edit3, Megaphone, MessageCircle, Pin, Plus, Send, Trash2 } from 'lucide-react';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  toMillis,
} from '../lib/firebase';
import type { Announcement, CommentItem, Profile } from '../types/ma2';

interface AnnouncementsViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  announcements: Announcement[];
}

export function AnnouncementsView({
  currentUser,
  isAdmin,
  friends,
  announcements,
}: AnnouncementsViewProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pinned, setPinned] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [saving, setSaving] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');

  const sorted = [...announcements].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return toMillis(b.createdAt) - toMillis(a.createdAt);
  });

  useEffect(() => {
    if (!expandedId) {
      setComments([]);
      return;
    }
    const path = `announcements/${expandedId}/comments`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
    return unsub;
  }, [expandedId]);

  const openNew = () => {
    setEditing(null);
    setTitle('');
    setBody('');
    setPinned(false);
    setAllowComments(true);
    setComposerOpen(true);
  };

  const openEdit = (ann: Announcement) => {
    setEditing(ann);
    setTitle(ann.title);
    setBody(ann.body);
    setPinned(ann.pinned);
    setAllowComments(ann.allowComments);
    setComposerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !title.trim() || !body.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await updateDoc(doc(db, 'announcements', editing.id), {
          title: title.trim().slice(0, 140),
          body: body.trim().slice(0, 4000),
          pinned,
          allowComments,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'announcements'), {
          authorId: currentUser.uid,
          authorName: currentUser.displayName,
          title: title.trim().slice(0, 140),
          body: body.trim().slice(0, 4000),
          pinned,
          allowComments,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        for (const friend of friends) {
          if (friend.uid === currentUser.uid) continue;
          if (friend.notifyAnnouncements === false) continue;
          void addDoc(collection(db, 'notifications'), {
            recipientUid: friend.uid,
            senderUid: currentUser.uid,
            type: 'announcement',
            title: `Notice: ${title.trim().slice(0, 100)}`,
            body: body.trim().slice(0, 200),
            linkTab: 'announcements',
            read: false,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
      setComposerOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'announcements');
    } finally {
      setSaving(false);
    }
  };

  const togglePin = async (ann: Announcement) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'announcements', ann.id), {
        pinned: !ann.pinned,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `announcements/${ann.id}`);
    }
  };

  const handleDelete = async (ann: Announcement) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'announcements', ann.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `announcements/${ann.id}`);
    }
  };

  const handleComment = async (e: React.FormEvent, ann: Announcement) => {
    e.preventDefault();
    if (!ann.allowComments || !commentText.trim()) return;
    try {
      await addDoc(collection(db, 'announcements', ann.id, 'comments'), {
        targetType: 'announcement',
        targetId: ann.id,
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        text: commentText.trim().slice(0, 800),
        createdAt: serverTimestamp(),
      });
      setCommentText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `announcements/${ann.id}/comments`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="ma2-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Circle Announcements
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Official notices &amp; pinned updates from the administrator.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            Publish Announcement
          </button>
        )}
      </div>

      {composerOpen && isAdmin && (
        <form onSubmit={handleSave} className="ma2-glass rounded-2xl p-5 space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {editing ? 'Edit Announcement' : 'New Announcement'}
          </h3>
          <input
            type="text"
            required
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Announcement title"
            className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
          />
          <textarea
            rows={4}
            required
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write the full notice for all approved friends..."
            className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
          />
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="accent-blue-500"
              />
              Pin to top
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowComments}
                onChange={(e) => setAllowComments(e.target.checked)}
                className="accent-blue-500"
              />
              Allow member comments
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Publish Notice'}
            </button>
          </div>
        </form>
      )}

      {sorted.length === 0 ? (
        <div className="ma2-glass rounded-2xl p-10 text-center space-y-2">
          <Megaphone className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No announcements yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Important notices from the administrator will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sorted.map((ann) => {
            const expanded = expandedId === ann.id;
            return (
              <article key={ann.id} className="ma2-glass rounded-2xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {ann.pinned && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-blue-600 dark:text-blue-300">
                          <Pin className="w-3.5 h-3.5" />
                          Pinned
                        </span>
                      )}
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                        {ann.title}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Posted by {ann.authorName} · {formatRelativeTime(ann.createdAt)}
                    </p>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void togglePin(ann)}
                        aria-label="Toggle pin"
                        className={`p-2 rounded-lg border border-slate-300 dark:border-white/10 ${
                          ann.pinned
                            ? 'bg-blue-600/20 text-blue-600 dark:text-blue-300'
                            : 'bg-white/60 dark:bg-white/5 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(ann)}
                        aria-label="Edit announcement"
                        className="p-2 rounded-lg border border-slate-300 dark:border-white/10 bg-white/60 dark:bg-white/5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(ann)}
                        aria-label="Delete announcement"
                        className="p-2 rounded-lg border border-slate-300 dark:border-white/10 bg-white/60 dark:bg-white/5 text-slate-500 dark:text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {ann.body}
                </p>

                <div className="pt-2 border-t border-slate-200 dark:border-white/10 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  {ann.allowComments ? (
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : ann.id)}
                      className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-300 hover:underline font-medium"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {expanded ? 'Hide Comments' : 'View / Add Comments'}
                    </button>
                  ) : (
                    <span>Comments disabled for this notice</span>
                  )}
                </div>

                {expanded && ann.allowComments && (
                  <div className="pt-3 space-y-3 border-t border-slate-200 dark:border-white/10">
                    {comments.length === 0 ? (
                      <p className="text-xs text-slate-500">No comments yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {comments.map((c) => (
                          <div
                            key={c.id}
                            className="rounded-xl bg-slate-100/80 dark:bg-black/30 p-3 border border-slate-200 dark:border-white/5"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {c.authorName}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {formatRelativeTime(c.createdAt)}
                              </span>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                              {c.text}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <form onSubmit={(e) => handleComment(e, ann)} className="flex gap-2">
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Add a comment..."
                        maxLength={800}
                        className="flex-1 px-3 py-2 rounded-xl ma2-input text-xs focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={!commentText.trim()}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
