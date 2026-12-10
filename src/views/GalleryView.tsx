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
  Film,
  Flag,
  Heart,
  Image as ImageIcon,
  ImagePlus,
  MessageCircle,
  Send,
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
} from '../lib/firebase';
import { uploadPrivateMedia } from '../lib/media';
import type { CommentItem, GalleryPost, PlatformSettings, Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface GalleryViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  posts: GalleryPost[];
  settings: PlatformSettings | null;
}

type GalleryFilter = 'all' | 'image' | 'video' | 'mine';

export function GalleryView({
  currentUser,
  isAdmin,
  friends,
  posts,
  settings,
}: GalleryViewProps) {
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [caption, setCaption] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [editingCaption, setEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState('');

  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [reportPost, setReportPost] = useState<GalleryPost | null>(null);
  const [reportReason, setReportReason] = useState('');

  const canUpload = isAdmin || settings?.allowMemberPosts !== false;

  const mediaPosts = useMemo(
    () => posts.filter((p) => p.mediaType === 'image' || p.mediaType === 'video'),
    [posts],
  );

  const activePost = useMemo(
    () => mediaPosts.find((p) => p.id === activePostId) || null,
    [mediaPosts, activePostId],
  );

  const filteredPosts = useMemo(() => {
    return mediaPosts.filter((p) => {
      if (filter === 'image') return p.mediaType === 'image';
      if (filter === 'video') return p.mediaType === 'video';
      if (filter === 'mine') return p.authorId === currentUser.uid;
      return true;
    });
  }, [mediaPosts, filter, currentUser.uid]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!activePostId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePostId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePostId]);

  useEffect(() => {
    let active = true;
    const checkLikes = async () => {
      const next: Record<string, boolean> = {};
      await Promise.all(
        mediaPosts.slice(0, 40).map(async (p) => {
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
    if (mediaPosts.length > 0) void checkLikes();
    return () => {
      active = false;
    };
  }, [mediaPosts, currentUser.uid]);

  useEffect(() => {
    if (!activePostId) {
      setComments([]);
      return;
    }
    const path = `posts/${activePostId}/comments`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
    return unsub;
  }, [activePostId]);

  const applyCapturedFile = (file: File) => {
    setError('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    applyCapturedFile(file);
    e.target.value = '';
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Select a photo or video to share.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadPrivateMedia(selectedFile, 'gallery', currentUser.uid);
      const postId = makeSafeId('post');
      const mediaId = makeSafeId('media');
      const now = serverTimestamp();

      const batch = writeBatch(db);
      batch.set(doc(db, 'posts', postId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorUsername: currentUser.username,
        caption: caption.trim().slice(0, 1000),
        mediaType: uploaded.mediaType,
        mediaUrl: uploaded.url,
        postKind: 'media',
        likesCount: 0,
        commentsCount: 0,
        createdAt: now,
        updatedAt: now,
      });

      batch.set(doc(db, 'media', mediaId), {
        ownerId: currentUser.uid,
        postId,
        mediaType: uploaded.mediaType,
        url: uploaded.url,
        createdAt: now,
      });

      await batch.commit();
      setCaption('');
      setSelectedFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleLike = async (post: GalleryPost) => {
    const currentlyLiked = Boolean(likedMap[post.id]);
    const delta = currentlyLiked ? (post.likesCount > 0 ? -1 : 0) : 1;
    const nextLikes = post.likesCount + delta;
    setLikedMap((prev) => ({ ...prev, [post.id]: !currentlyLiked }));

    const batch = writeBatch(db);
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUser.uid);
    const postRef = doc(db, 'posts', post.id);
    if (currentlyLiked) {
      batch.delete(likeRef);
    } else {
      batch.set(likeRef, {
        postId: post.id,
        userId: currentUser.uid,
        createdAt: serverTimestamp(),
      });
    }
    if (delta !== 0) {
      batch.update(postRef, {
        likesCount: nextLikes,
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

  const handleSaveCaption = async (post: GalleryPost) => {
    if (post.authorId !== currentUser.uid && !isAdmin) return;
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        caption: captionDraft.trim().slice(0, 1000),
        editedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setEditingCaption(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePost || !commentText.trim()) return;
    const clean = commentText.trim().slice(0, 800);
    const commentId = makeSafeId('cmt');
    const batch = writeBatch(db);
    batch.set(doc(db, 'posts', activePost.id, 'comments', commentId), {
      targetType: 'post',
      targetId: activePost.id,
      authorId: currentUser.uid,
      authorName: currentUser.displayName,
      text: clean,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'posts', activePost.id), {
      commentsCount: activePost.commentsCount + 1,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      setCommentText('');
      if (activePost.authorId !== currentUser.uid) {
        const owner = friends.find((f) => f.uid === activePost.authorId);
        if (!owner || owner.notifyComments !== false) {
          void addDoc(collection(db, 'notifications'), {
            recipientUid: activePost.authorId,
            senderUid: currentUser.uid,
            type: 'comment',
            title: `${currentUser.displayName} commented on your memory`,
            body: clean.slice(0, 200),
            linkTab: 'gallery',
            read: false,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `posts/${activePost.id}/comments`);
    }
  };

  const handleDeletePost = async (post: GalleryPost) => {
    if (!isAdmin && post.authorId !== currentUser.uid) return;
    try {
      await deleteDoc(doc(db, 'posts', post.id));
      if (activePostId === post.id) setActivePostId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportPost || reportReason.trim().length < 3) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: currentUser.uid,
        reporterName: currentUser.displayName,
        targetType: 'post',
        targetId: reportPost.id,
        reason: reportReason.trim().slice(0, 500),
        status: 'open',
        reviewedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportPost(null);
      setReportReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'reports');
    }
  };

  return (
    <div className="space-y-6">
      {/* Upload Composer + Filter Controls */}
      <div className="ma2-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Private Media Gallery
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Share photos and short clips exclusively with approved MA² friends.
            </p>
          </div>

          {canUpload ? (
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-medium text-emerald-700 dark:text-emerald-200 transition-colors"
              >
                <Camera className="w-4 h-4 text-emerald-500" />
                Live Camera
              </button>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer transition-colors">
                <ImagePlus className="w-4 h-4" />
                {selectedFile ? 'Choose Different Media' : 'Upload Photo / Video'}
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleFilePick}
                  className="hidden"
                />
              </label>
            </div>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Uploads paused by administrator
            </span>
          )}
        </div>

        <LiveCameraModal
          open={cameraOpen}
          onClose={() => setCameraOpen(false)}
          onCapture={applyCapturedFile}
          title="MA² Gallery Live Camera"
        />

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10 w-fit">
          {(
            [
              { id: 'all', label: `All (${mediaPosts.length})` },
              { id: 'image', label: 'Photos', icon: ImageIcon },
              { id: 'video', label: 'Videos', icon: Film },
              { id: 'mine', label: 'My Uploads' },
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

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200">
            {error}
          </div>
        )}

        {previewUrl && (
          <form
            onSubmit={handleCreatePost}
            className="pt-3 border-t border-slate-200 dark:border-white/10 flex flex-col sm:flex-row gap-4 items-start"
          >
            <div className="w-full sm:w-52 aspect-[4/3] rounded-xl overflow-hidden border border-slate-300 dark:border-white/15 bg-black shrink-0">
              {selectedFile?.type.startsWith('video/') ? (
                <video src={previewUrl} controls className="w-full h-full object-cover" />
              ) : (
                <img src={previewUrl} alt="Upload preview" className="w-full h-full object-cover" />
              )}
            </div>
            <div className="flex-1 w-full space-y-3">
              <textarea
                rows={3}
                maxLength={1000}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Write a caption for the circle..."
                className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl('');
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white"
                >
                  {uploading ? 'Publishing...' : 'Publish to Gallery'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Gallery Grid */}
      {filteredPosts.length === 0 ? (
        <div className="ma2-glass rounded-2xl p-10 text-center space-y-2">
          <ImagePlus className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No matching memories
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mediaPosts.length === 0
              ? 'Upload the first photo or video for the circle above.'
              : 'Try switching the gallery filter to view other shared media.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPosts.map((post) => {
            const author = friends.find((f) => f.uid === post.authorId);
            const liked = Boolean(likedMap[post.id]);
            const canDelete = isAdmin || post.authorId === currentUser.uid;
            return (
              <article
                key={post.id}
                className="ma2-glass rounded-2xl overflow-hidden flex flex-col justify-between"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActivePostId(post.id);
                    setEditingCaption(false);
                    setCaptionDraft(post.caption);
                  }}
                  className="aspect-[4/3] w-full bg-black overflow-hidden block text-left relative"
                >
                  {post.mediaType === 'video' ? (
                    <video src={post.mediaUrl} className="w-full h-full object-cover" muted />
                  ) : (
                    <img
                      src={post.mediaUrl}
                      alt={post.caption || 'Shared memory'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                    />
                  )}
                </button>

                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MemberAvatar src={author?.avatarUrl} name={post.authorName} size="xs" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {post.authorName}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            @{post.authorUsername}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {formatRelativeTime(post.createdAt)}
                      </span>
                    </div>

                    {post.caption && (
                      <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed line-clamp-2">
                        {post.caption}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => void handleToggleLike(post)}
                        className={`inline-flex items-center gap-1.5 text-xs font-mono tabular-nums transition-colors ${
                          liked
                            ? 'text-rose-500'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${liked ? 'fill-rose-500' : ''}`} />
                        {post.likesCount}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActivePostId(post.id);
                          setEditingCaption(false);
                          setCaptionDraft(post.caption);
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        {post.commentsCount}
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {post.authorId !== currentUser.uid && (
                        <button
                          type="button"
                          onClick={() => setReportPost(post)}
                          aria-label="Report post"
                          className="text-slate-400 hover:text-rose-500 p-1"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePost(post)}
                          aria-label="Delete upload"
                          className="text-slate-400 hover:text-rose-500 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Lightbox + Comments Modal */}
      {activePost && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setActivePostId(null)}
        >
          <div
            className="max-w-4xl w-full ma2-glass rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lg:col-span-7 bg-black flex items-center justify-center max-h-[50vh] lg:max-h-[85vh]">
              {activePost.mediaType === 'video' ? (
                <video
                  src={activePost.mediaUrl}
                  controls
                  autoPlay
                  className="max-h-full w-full object-contain"
                />
              ) : (
                <img
                  src={activePost.mediaUrl}
                  alt={activePost.caption || 'Memory'}
                  referrerPolicy="no-referrer"
                  className="max-h-full w-auto object-contain"
                />
              )}
            </div>

            <div className="lg:col-span-5 flex flex-col border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-white/10 max-h-[40vh] lg:max-h-[85vh]">
              <div className="p-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {activePost.authorName}
                  </p>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    @{activePost.authorUsername}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {(activePost.authorId === currentUser.uid || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCaption((v) => !v);
                        setCaptionDraft(activePost.caption);
                      }}
                      aria-label="Edit caption"
                      className="w-8 h-8 rounded-lg border border-slate-300 dark:border-white/10 bg-white/60 dark:bg-white/5 flex items-center justify-center text-slate-600 dark:text-slate-300"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActivePostId(null)}
                    aria-label="Close lightbox"
                    className="w-8 h-8 rounded-lg border border-slate-300 dark:border-white/10 bg-white/60 dark:bg-white/5 flex items-center justify-center text-slate-600 dark:text-slate-300"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {editingCaption ? (
                  <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-white/10">
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={captionDraft}
                      onChange={(e) => setCaptionDraft(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl ma2-input text-xs resize-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingCaption(false)}
                        className="text-xs text-slate-500 px-2 py-1"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveCaption(activePost)}
                        className="inline-flex items-center gap-1 text-xs bg-blue-600 text-white px-3 py-1 rounded-lg"
                      >
                        <Check className="w-3 h-3" />
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  activePost.caption && (
                    <p className="text-sm text-slate-700 dark:text-slate-200 pb-3 border-b border-slate-200 dark:border-white/10">
                      {activePost.caption}
                    </p>
                  )
                )}

                {comments.length === 0 ? (
                  <p className="text-xs text-slate-500">No comments yet. Start the conversation.</p>
                ) : (
                  comments.map((c) => (
                    <div key={c.id} className="space-y-0.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {c.authorName}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {formatRelativeTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {c.text}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={handleAddComment}
                className="p-3 border-t border-slate-200 dark:border-white/10 flex gap-2"
              >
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
                  className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Report Post Modal */}
      {reportPost && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setReportPost(null)}
        >
          <form
            onSubmit={handleSubmitReport}
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-2xl p-6 max-w-md w-full space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Report Gallery Post
            </h3>
            <textarea
              rows={3}
              required
              minLength={3}
              maxLength={500}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain why this upload needs admin review..."
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportPost(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-medium text-white"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
