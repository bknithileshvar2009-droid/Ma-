import { useEffect, useMemo, useState } from 'react';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Camera, CircleDot, Eye, Lock, Plus, Trash2, Users, X } from 'lucide-react';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  makeSafeId,
  toMillis,
} from '../lib/firebase';
import { uploadPrivateMedia } from '../lib/media';
import type { PlatformSettings, Profile, StoryItem, StoryView } from '../types/ma2';
import { LiveCameraModal } from '../components/LiveCameraModal';
import { MemberAvatar } from '../components/MemberAvatar';

interface StoriesViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  stories: StoryItem[];
  settings: PlatformSettings | null;
}

export function StoriesView({
  currentUser,
  isAdmin,
  friends,
  stories,
  settings,
}: StoriesViewProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<'circle' | 'close'>('circle');
  const [allowedUids, setAllowedUids] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [viewers, setViewers] = useState<StoryView[]>([]);

  const canUpload = isAdmin || settings?.allowStoryUploads !== false;
  const nowMs = Date.now();

  const activeStories = useMemo(() => {
    return [...stories]
      .filter((s) => toMillis(s.expiresAt) > nowMs)
      .filter(
        (s) =>
          s.visibility === 'circle' ||
          s.authorId === currentUser.uid ||
          s.allowedUids.includes(currentUser.uid) ||
          isAdmin,
      )
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }, [stories, nowMs, currentUser.uid, isAdmin]);

  const activeStory = useMemo(
    () => activeStories.find((s) => s.id === activeStoryId) || null,
    [activeStories, activeStoryId],
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Record story view + load viewers for story owner
  useEffect(() => {
    if (!activeStory) {
      setViewers([]);
      return;
    }

    const recordView = async () => {
      if (activeStory.authorId === currentUser.uid) return;
      try {
        const viewRef = doc(db, 'stories', activeStory.id, 'views', currentUser.uid);
        const snap = await getDoc(viewRef);
        if (!snap.exists()) {
          const batch = writeBatch(db);
          batch.set(viewRef, {
            storyId: activeStory.id,
            uid: currentUser.uid,
            viewerName: currentUser.displayName,
            viewerAvatar: currentUser.avatarUrl || '',
            viewedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'stories', activeStory.id), {
            viewsCount: activeStory.viewsCount + 1,
          });
          await batch.commit();
        }
      } catch {
        // Ignore silent tracking failure
      }
    };
    void recordView();

    const unsub = onSnapshot(
      query(collection(db, 'stories', activeStory.id, 'views'), orderBy('viewedAt', 'desc')),
      (snap) => {
        setViewers(snap.docs.map((d) => d.data() as StoryView));
      },
      () => {},
    );
    return unsub;
  }, [activeStory?.id, currentUser.uid, currentUser.displayName, currentUser.avatarUrl]);

  const applyCapturedFile = (file: File) => {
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

  const handlePublishStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Select a photo or short video clip for your 24h story.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadPrivateMedia(selectedFile, 'stories', currentUser.uid);
      const storyId = makeSafeId('story');
      const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);

      await setDoc(doc(db, 'stories', storyId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorUsername: currentUser.username,
        authorAvatar: currentUser.avatarUrl || '',
        mediaType: uploaded.mediaType,
        mediaUrl: uploaded.url,
        caption: caption.trim().slice(0, 240),
        visibility,
        allowedUids: visibility === 'close' ? allowedUids : [],
        viewsCount: 0,
        expiresAt,
        createdAt: serverTimestamp(),
      });

      setCaption('');
      setSelectedFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl('');
      setAllowedUids([]);
      setComposerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish story.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteStory = async (story: StoryItem) => {
    if (!isAdmin && story.authorId !== currentUser.uid) return;
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      if (activeStoryId === story.id) setActiveStoryId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stories/${story.id}`);
    }
  };

  const updateStoryPrivacy = async (story: StoryItem, nextVisibility: 'circle' | 'close') => {
    if (story.authorId !== currentUser.uid) return;
    try {
      await updateDoc(doc(db, 'stories', story.id), {
        visibility: nextVisibility,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stories/${story.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="ma2-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            MA² 24-Hour Stories
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Moments disappear automatically after 24 hours · Owner sees exact viewers
          </p>
        </div>
        {canUpload && (
          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            Add Story
          </button>
        )}
      </div>

      <LiveCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={applyCapturedFile}
        title="MA² Story Live Camera"
      />

      {composerOpen && canUpload && (
        <form onSubmit={handlePublishStory} className="ma2-glass rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Share a 24-Hour Story
            </h3>
            <button type="button" onClick={() => setComposerOpen(false)}>
              <X className="w-4 h-4 text-slate-400" />
            </button>
          </div>

          {error && <p className="text-xs text-rose-500">{error}</p>}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-3">
              <label className="block border-2 border-dashed border-slate-300 dark:border-white/15 rounded-2xl p-6 text-center cursor-pointer hover:border-blue-500/60">
                <input type="file" accept="image/*,video/*" onChange={handleFilePick} className="hidden" />
                {previewUrl ? (
                  selectedFile?.type.startsWith('video/') ? (
                    <video src={previewUrl} controls className="max-h-56 mx-auto rounded-xl" />
                  ) : (
                    <img src={previewUrl} alt="Story preview" className="max-h-56 mx-auto rounded-xl object-contain" />
                  )
                ) : (
                  <div className="space-y-2 py-6">
                    <CircleDot className="w-8 h-8 text-blue-500 mx-auto" />
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      Click to upload photo or short video
                    </p>
                  </div>
                )}
              </label>
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-medium text-emerald-700 dark:text-emerald-200 transition-colors"
              >
                <Camera className="w-4 h-4 text-emerald-500" />
                Capture with Live Camera
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Caption
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Quick story caption..."
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Story Privacy
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibility('circle')}
                    className={`flex-1 py-2 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      visibility === 'circle'
                        ? 'bg-blue-600/20 border-blue-500/40 text-blue-700 dark:text-white'
                        : 'border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    All Approved Friends
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibility('close')}
                    className={`flex-1 py-2 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      visibility === 'close'
                        ? 'bg-violet-600/20 border-violet-500/40 text-violet-700 dark:text-white'
                        : 'border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Selected Friends
                  </button>
                </div>
              </div>

              {visibility === 'close' && (
                <div className="max-h-36 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-slate-100/80 dark:bg-black/30 border border-slate-200 dark:border-white/10">
                  {friends
                    .filter((f) => f.uid !== currentUser.uid)
                    .map((f) => {
                      const checked = allowedUids.includes(f.uid);
                      return (
                        <button
                          key={f.uid}
                          type="button"
                          onClick={() =>
                            setAllowedUids((prev) =>
                              prev.includes(f.uid) ? prev.filter((id) => id !== f.uid) : [...prev, f.uid],
                            )
                          }
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${
                            checked ? 'bg-blue-600/20 text-blue-700 dark:text-white' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <span>{f.displayName}</span>
                          <span className="font-mono">{checked ? 'Selected' : 'Add'}</span>
                        </button>
                      );
                    })}
                </div>
              )}

              <button
                type="submit"
                disabled={uploading || !selectedFile}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium"
              >
                {uploading ? 'Publishing Story...' : 'Publish 24h Story'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Active Stories Grid */}
      {activeStories.length === 0 ? (
        <div className="ma2-glass rounded-3xl p-10 text-center space-y-2">
          <CircleDot className="w-8 h-8 text-blue-500 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No active stories right now
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stories shared by friends appear here for 24 hours before expiring automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {activeStories.map((story) => {
            const hrsLeft = Math.max(
              1,
              Math.ceil((toMillis(story.expiresAt) - nowMs) / (1000 * 60 * 60)),
            );
            return (
              <button
                key={story.id}
                type="button"
                onClick={() => setActiveStoryId(story.id)}
                className="group relative aspect-[9/14] rounded-3xl overflow-hidden border-2 border-blue-500/50 bg-black text-left shadow-lg"
              >
                {story.mediaType === 'video' ? (
                  <video src={story.mediaUrl} className="w-full h-full object-cover" muted />
                ) : (
                  <img
                    src={story.mediaUrl}
                    alt={story.caption || 'Friend story'}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/40 p-3.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <MemberAvatar src={story.authorAvatar} name={story.authorName} size="xs" />
                    <span className="font-mono text-[10px] text-white/90 bg-black/50 px-2 py-0.5 rounded-md tabular-nums">
                      {hrsLeft}h left
                    </span>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-white truncate">{story.authorName}</p>
                    {story.caption && (
                      <p className="text-[11px] text-slate-200 line-clamp-2">{story.caption}</p>
                    )}
                    <p className="text-[10px] font-mono text-blue-300 flex items-center gap-1 tabular-nums">
                      <Eye className="w-3 h-3" />
                      {story.viewsCount} · {story.visibility === 'close' ? 'Private' : 'Circle'}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Story Viewer Lightbox */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setActiveStoryId(null)}
        >
          <div
            className="max-w-3xl w-full ma2-glass rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12 max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="md:col-span-7 bg-black flex items-center justify-center relative max-h-[55vh] md:max-h-[82vh]">
              {activeStory.mediaType === 'video' ? (
                <video src={activeStory.mediaUrl} controls autoPlay className="max-h-full w-full object-contain" />
              ) : (
                <img
                  src={activeStory.mediaUrl}
                  alt={activeStory.caption || 'Story'}
                  className="max-h-full w-auto object-contain"
                />
              )}
              {activeStory.caption && (
                <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/90 to-transparent text-white text-sm">
                  {activeStory.caption}
                </div>
              )}
            </div>

            <div className="md:col-span-5 p-5 flex flex-col justify-between space-y-4 border-t md:border-t-0 md:border-l border-slate-200 dark:border-white/10">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MemberAvatar src={activeStory.authorAvatar} name={activeStory.authorName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {activeStory.authorName}
                      </p>
                      <p className="text-xs font-mono text-slate-500">
                        {formatRelativeTime(activeStory.createdAt)}
                      </p>
                    </div>
                  </div>
                  <button type="button" onClick={() => setActiveStoryId(null)}>
                    <X className="w-4 h-4 text-slate-400" />
                  </button>
                </div>

                {activeStory.authorId === currentUser.uid && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Story Privacy
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void updateStoryPrivacy(activeStory, 'circle')}
                        className={`flex-1 py-1.5 rounded-lg text-xs border ${
                          activeStory.visibility === 'circle'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Circle
                      </button>
                      <button
                        type="button"
                        onClick={() => void updateStoryPrivacy(activeStory, 'close')}
                        className={`flex-1 py-1.5 rounded-lg text-xs border ${
                          activeStory.visibility === 'close'
                            ? 'bg-violet-600 text-white border-violet-600'
                            : 'border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Private
                      </button>
                    </div>
                  </div>
                )}

                {activeStory.authorId === currentUser.uid ? (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-blue-500" />
                      Story Viewers ({viewers.length})
                    </p>
                    <div className="max-h-52 overflow-y-auto space-y-2">
                      {viewers.length === 0 ? (
                        <p className="text-xs text-slate-500">No viewers recorded yet.</p>
                      ) : (
                        viewers.map((v) => (
                          <div key={v.uid} className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-2">
                              <MemberAvatar src={v.viewerAvatar} name={v.viewerName} size="xs" />
                              <span className="text-slate-800 dark:text-slate-200">{v.viewerName}</span>
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {formatRelativeTime(v.viewedAt)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Only the story owner can inspect the full viewer list.
                  </p>
                )}
              </div>

              {(activeStory.authorId === currentUser.uid || isAdmin) && (
                <button
                  type="button"
                  onClick={() => void handleDeleteStory(activeStory)}
                  className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Story
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
