import { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Camera,
  Check,
  Edit3,
  Heart,
  ImagePlus,
  MessageCircle,
  Pin,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { LiveCameraModal } from '../components/LiveCameraModal';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  makeSafeId,
  toMillis,
} from '../lib/firebase';
import { uploadPrivateMedia } from '../lib/media';
import type { CommentItem, GalleryPost, PlatformSettings, Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface FeedViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  posts: GalleryPost[];
  settings: PlatformSettings | null;
}

const FEED_EMOJIS = ['❤️', '🔥', '😂', '👏', '✨'];

export function FeedView({
  currentUser,
  isAdmin,
  friends,
  posts,
  settings,
}: FeedViewProps) {
  const [caption, setCaption] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [postKind, setPostKind] = useState<'memory' | 'status'>('status');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  const [filter, setFilter] = useState<'all' | 'status' | 'memory'>('all');
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const canPost = isAdmin || settings?.allowMemberPosts !== false;
  const blockedSet = useMemo(() => new Set(currentUser.blockedUids || []), [currentUser.blockedUids]);

  const timelinePosts = useMemo(() => {
    return [...posts]
      .filter((p) => !blockedSet.has(p.authorId))
      .filter((p) => {
        if (filter === 'status') return p.mediaType === 'status';
        if (filter === 'memory') return p.mediaType !== 'status';
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return toMillis(b.createdAt) - toMillis(a.createdAt);
      });
  }, [posts, blockedSet, filter]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    let active = true;
    const checkLikes = async () => {
      const next: Record<string, boolean> = {};
      await Promise.all(
        posts.slice(0, 40).map(async (p) => {
          try {
            const snap = await getDoc(doc(db, 'posts', p.id, 'likes', currentUser.uid));
            next[p.id] = snap.exists();
          } catch {
            next[p.id] = false;
          }
        }),
      );
      if (active) setLikedMap(next);
    };
    if (posts.length > 0) void checkLikes();
    return () => {
      active = false;
    };
  }, [posts, currentUser.uid]);

  useEffect(() => {
    if (!openCommentsId) {
      setComments([]);
      return;
    }
    const path = `posts/${openCommentsId}/comments`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
    return unsub;
  }, [openCommentsId]);

  const applyCapturedFile = (file: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setPostKind('memory');
  };

  const handlePickMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    applyCapturedFile(file);
    e.target.value = '';
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPost) return;
    if (!selectedFile && !caption.trim()) {
      setError('Write a status update or attach a photo/video.');
      return;
    }

    setPosting(true);
    setError('');
    try {
      let mediaType: 'image' | 'video' | 'status' = 'status';
      let mediaUrl = '';

      if (selectedFile) {
        const uploaded = await uploadPrivateMedia(selectedFile, 'gallery', currentUser.uid);
        mediaType = uploaded.mediaType;
        mediaUrl = uploaded.url;
      }

      const postId = makeSafeId('post');
      const now = serverTimestamp();
      const batch = writeBatch(db);

      batch.set(doc(db, 'posts', postId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorUsername: currentUser.username,
        caption: caption.trim().slice(0, 1500),
        mediaType,
        mediaUrl,
        postKind: selectedFile ? 'memory' : 'status',
        pinned: false,
        reactions: {},
        likesCount: 0,
        commentsCount: 0,
        createdAt: now,
        updatedAt: now,
      });

      if (mediaType !== 'status' && mediaUrl) {
        batch.set(doc(db, 'media', makeSafeId('media')), {
          ownerId: currentUser.uid,
          postId,
          mediaType,
          url: mediaUrl,
          createdAt: now,
        });
      }

      await batch.commit();
      setCaption('');
      setSelectedFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl('');
      setPostKind('status');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish post.');
    } finally {
      setPosting(false);
    }
  };

  const toggleLike = async (post: GalleryPost) => {
    const currentlyLiked = Boolean(likedMap[post.id]);
    const delta = currentlyLiked ? (post.likesCount > 0 ? -1 : 0) : 1;
    setLikedMap((prev) => ({ ...prev, [post.id]: !currentlyLiked }));

    const batch = writeBatch(db);
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUser.uid);
    if (currentlyLiked) {
      batch.delete(likeRef);
    } else {
      batch.set(likeRef, { postId: post.id, userId: currentUser.uid, createdAt: serverTimestamp() });
    }
    if (delta !== 0) {
      batch.update(doc(db, 'posts', post.id), {
        likesCount: post.likesCount + delta,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      setLikedMap((prev) => ({ ...prev, [post.id]: currentlyLiked }));
      handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/likes`);
    }
  };

  const toggleReaction = async (post: GalleryPost, emoji: string) => {
    const current = { ...(post.reactions || {}) };
    const list = new Set(current[emoji] || []);
    if (list.has(currentUser.uid)) {
      list.delete(currentUser.uid);
    } else {
      list.add(currentUser.uid);
    }
    if (list.size === 0) {
      delete current[emoji];
    } else {
      current[emoji] = Array.from(list);
    }
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        reactions: current,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const saveEdit = async (post: GalleryPost) => {
    if (post.authorId !== currentUser.uid && !isAdmin) return;
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        caption: editDraft.trim().slice(0, 1500),
        editedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setEditingId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const togglePin = async (post: GalleryPost) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        pinned: !post.pinned,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const removePost = async (post: GalleryPost) => {
    if (!isAdmin && post.authorId !== currentUser.uid) return;
    try {
      await deleteDoc(doc(db, 'posts', post.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  const addComment = async (e: React.FormEvent, post: GalleryPost) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    const clean = commentText.trim().slice(0, 800);
    const batch = writeBatch(db);
    batch.set(doc(db, 'posts', post.id, 'comments', makeSafeId('cmt')), {
      targetType: 'post',
      targetId: post.id,
      authorId: currentUser.uid,
      authorName: currentUser.displayName,
      text: clean,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'posts', post.id), {
      commentsCount: post.commentsCount + 1,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      setCommentText('');
      if (post.authorId !== currentUser.uid) {
        void addDoc(collection(db, 'notifications'), {
          recipientUid: post.authorId,
          senderUid: currentUser.uid,
          type: 'comment',
          title: `${currentUser.displayName} commented on your post`,
          body: clean.slice(0, 200),
          linkTab: 'feed',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/comments`);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Composer */}
      {canPost && (
        <form onSubmit={handlePublish} className="ma2-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <MemberAvatar src={currentUser.avatarUrl} name={currentUser.displayName} size="md" isOnline showPresence />
            <div className="flex-1 space-y-3">
              <textarea
                rows={3}
                maxLength={1500}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={`What's happening in your world, ${currentUser.displayName.split(' ')[0]}?`}
                className="w-full px-3.5 py-2.5 rounded-2xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
              />

              {previewUrl && (
                <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-black max-h-64">
                  {selectedFile?.type.startsWith('video/') ? (
                    <video src={previewUrl} controls className="w-full max-h-64 object-contain" />
                  ) : (
                    <img src={previewUrl} alt="Post preview" className="w-full max-h-64 object-contain" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      URL.revokeObjectURL(previewUrl);
                      setPreviewUrl('');
                    }}
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {error && <p className="text-xs text-rose-500 dark:text-rose-300">{error}</p>}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-blue-500" />
                    Photo / Video
                    <input type="file" accept="image/*,video/*" onChange={handlePickMedia} className="hidden" />
                  </label>
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-medium text-emerald-700 dark:text-emerald-200"
                  >
                    <Camera className="w-4 h-4 text-emerald-500" />
                    Live Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => setPostKind(postKind === 'memory' ? 'status' : 'memory')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs text-slate-700 dark:text-slate-300"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-violet-500" />
                    {selectedFile ? 'Memory' : 'Status'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={posting || (!caption.trim() && !selectedFile)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium"
                >
                  <Send className="w-3.5 h-3.5" />
                  {posting ? 'Posting...' : 'Post to Circle'}
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      <LiveCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={applyCapturedFile}
        title="MA² Feed Live Camera"
      />

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
          {(
            [
              { id: 'all', label: `All (${timelinePosts.length})` },
              { id: 'status', label: 'Status Updates' },
              { id: 'memory', label: 'Photos & Videos' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Timeline */}
      {timelinePosts.length === 0 ? (
        <div className="ma2-glass rounded-3xl p-10 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-blue-500 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Friendship Space is Ready
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Share the first status update, photo, or memory above.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {timelinePosts.map((post) => {
            const author = friends.find((f) => f.uid === post.authorId);
            const liked = Boolean(likedMap[post.id]);
            const isOwner = post.authorId === currentUser.uid;
            const expanded = openCommentsId === post.id;

            return (
              <article key={post.id} className="ma2-glass rounded-3xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <MemberAvatar
                      src={author?.avatarUrl}
                      name={post.authorName}
                      size="md"
                      isOnline={author?.isOnline}
                      showPresence
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {post.authorName}
                        </p>
                        {post.pinned && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-blue-600 dark:text-blue-400">
                            <Pin className="w-3 h-3" />
                            Pinned
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        @{post.authorUsername} · {formatRelativeTime(post.createdAt)}
                        {post.editedAt ? ' · edited' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void togglePin(post)}
                        aria-label="Pin post"
                        className={`p-2 rounded-lg border border-slate-200 dark:border-white/10 ${
                          post.pinned
                            ? 'bg-blue-600/20 text-blue-600 dark:text-blue-300'
                            : 'text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(isOwner || isAdmin) && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(editingId === post.id ? null : post.id);
                            setEditDraft(post.caption);
                          }}
                          aria-label="Edit post"
                          className="p-2 rounded-lg border border-slate-200 dark:border-white/10 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removePost(post)}
                          aria-label="Delete post"
                          className="p-2 rounded-lg border border-slate-200 dark:border-white/10 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {editingId === post.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      maxLength={1500}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm resize-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-slate-500"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveEdit(post)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  post.caption && (
                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                      {post.caption}
                    </p>
                  )
                )}

                {post.mediaType !== 'status' && post.mediaUrl && (
                  <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-black">
                    {post.mediaType === 'video' ? (
                      <video src={post.mediaUrl} controls className="w-full max-h-[420px] object-contain" />
                    ) : (
                      <img
                        src={post.mediaUrl}
                        alt={post.caption || 'Shared memory'}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[460px] object-contain"
                      />
                    )}
                  </div>
                )}

                {/* Emoji Reactions + Actions */}
                <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => void toggleLike(post)}
                      className={`inline-flex items-center gap-1.5 text-xs font-mono tabular-nums ${
                        liked ? 'text-rose-500' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${liked ? 'fill-rose-500' : ''}`} />
                      {post.likesCount}
                    </button>

                    <button
                      type="button"
                      onClick={() => setOpenCommentsId(expanded ? null : post.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <MessageCircle className="w-4 h-4" />
                      {post.commentsCount}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {FEED_EMOJIS.map((emoji) => {
                      const voters = post.reactions?.[emoji] || [];
                      const reacted = voters.includes(currentUser.uid);
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => void toggleReaction(post, emoji)}
                          className={`px-2 py-1 rounded-lg text-xs border transition-colors ${
                            reacted
                              ? 'bg-blue-600/20 border-blue-500/40 text-slate-900 dark:text-white'
                              : 'bg-slate-100/80 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'
                          }`}
                        >
                          <span>{emoji}</span>
                          {voters.length > 0 && (
                            <span className="ml-1 font-mono text-[10px] tabular-nums">
                              {voters.length}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Inline Comments */}
                {expanded && (
                  <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-3">
                    {comments.length === 0 ? (
                      <p className="text-xs text-slate-500">No comments yet.</p>
                    ) : (
                      <div className="space-y-2">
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
                            <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{c.text}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <form onSubmit={(e) => void addComment(e, post)} className="flex gap-2">
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Write a comment..."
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
