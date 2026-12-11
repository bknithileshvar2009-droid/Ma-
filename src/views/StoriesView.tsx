import { useEffect, useMemo, useState } from 'react';
import {
  Timestamp,
  addDoc,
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
import {
  Camera,
  Check,
  CircleDot,
  Eye,
  Image as ImageIcon,
  Lock,
  Plus,
  Send,
  Trash2,
  Type,
  Users,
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
import { uploadPrivateMedia } from '../lib/media';
import { dispatchPushActivity } from '../hooks/usePushNotifications';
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

const STORY_GRADIENTS = [
  { id: 'nova', label: 'Nova Midnight', stops: ['#060913', '#1D4ED8', '#7C3AED'] },
  { id: 'aurora', label: 'Aurora Cyan', stops: ['#041C2C', '#0284C7', '#06B6D4'] },
  { id: 'nebula', label: 'Cosmic Violet', stops: ['#1E1B4B', '#6D28D9', '#EC4899'] },
  { id: 'sunset', label: 'Solar Flame', stops: ['#1C1917', '#EA580C', '#DB2777'] },
  { id: 'emerald', label: 'Deep Emerald', stops: ['#022C22', '#059669', '#0EA5E9'] },
  { id: 'obsidian', label: 'Obsidian Gold', stops: ['#09090B', '#27272A', '#D97706'] },
];

const STORY_REACTIONS = ['🔥', '❤️', '😍', '👏', '😂', '😮'];

async function renderTextStoryToFile(text: string, stops: string[]): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');

  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.55, stops[1]);
  grad.addColorStop(1, stops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle decorative glow orbs
  const orb = ctx.createRadialGradient(540, 260, 20, 540, 260, 320);
  orb.addColorStop(0, 'rgba(255,255,255,0.22)');
  orb.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Word-wrap story text cleanly
  const clean = text.trim().slice(0, 240);
  const fontSize = clean.length > 140 ? 40 : clean.length > 70 ? 50 : 60;
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 16;

  const maxWidth = 590;
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const lineHeight = Math.round(fontSize * 1.32);
  const startY = canvas.height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((l, idx) => {
    ctx.fillText(l, canvas.width / 2, startY + idx * lineHeight);
  });

  // Subtle NOVA CHAT watermark at bottom
  ctx.shadowBlur = 0;
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText('NOVA CHAT STORY', canvas.width / 2, canvas.height - 64);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to render story card.'))), 'image/png', 0.92);
  });
  return new File([blob], `nova-text-story-${Date.now()}.png`, { type: 'image/png' });
}

export function StoriesView({
  currentUser,
  isAdmin,
  friends,
  stories,
  settings,
}: StoriesViewProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'media' | 'text'>('media');
  const [textStoryBody, setTextStoryBody] = useState('');
  const [selectedGradient, setSelectedGradient] = useState(STORY_GRADIENTS[0]);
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
  const [storyReply, setStoryReply] = useState('');
  const [replyStatus, setReplyStatus] = useState('');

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
    setStoryReply('');
    setReplyStatus('');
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
    if (composerMode === 'media' && !selectedFile) {
      setError('Select a photo or short video clip for your 24h story.');
      return;
    }
    if (composerMode === 'text' && !textStoryBody.trim()) {
      setError('Write something for your text story.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const fileToUpload =
        composerMode === 'text'
          ? await renderTextStoryToFile(textStoryBody, selectedGradient.stops)
          : selectedFile!;
      const uploaded = await uploadPrivateMedia(fileToUpload, 'stories', currentUser.uid);
      const storyId = makeSafeId('story');
      const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
      const finalCaption =
        composerMode === 'text'
          ? textStoryBody.trim().slice(0, 240)
          : caption.trim().slice(0, 240);

      await setDoc(doc(db, 'stories', storyId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorUsername: currentUser.username,
        authorAvatar: currentUser.avatarUrl || '',
        mediaType: uploaded.mediaType,
        mediaUrl: uploaded.url,
        caption: finalCaption,
        visibility,
        allowedUids: visibility === 'close' ? allowedUids : [],
        viewsCount: 0,
        expiresAt,
        createdAt: serverTimestamp(),
      });

      setCaption('');
      setTextStoryBody('');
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

  const handleStoryInteraction = async (story: StoryItem, messageBody: string, label: string) => {
    if (story.authorId === currentUser.uid) return;
    try {
      await addDoc(collection(db, 'notifications'), {
        recipientUid: story.authorId,
        senderUid: currentUser.uid,
        type: 'story',
        title: `${currentUser.displayName} ${label}`,
        body: messageBody.slice(0, 200),
        linkTab: 'stories',
        read: false,
        createdAt: serverTimestamp(),
      });
      void dispatchPushActivity({
        recipientUids: [story.authorId],
        title: `${currentUser.displayName} ${label}`,
        body: messageBody.slice(0, 200),
        tab: 'stories',
        category: 'private_message',
      });
      setReplyStatus(`Sent: ${messageBody}`);
      window.setTimeout(() => setReplyStatus(''), 2500);
    } catch {
      setReplyStatus('Could not send reaction.');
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
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            NOVA Stories
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            24-hour photo, video &amp; text stories · Exact viewer list, reactions &amp; private replies
          </p>
        </div>
        {canUpload && (
          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-xs font-semibold shadow-md shadow-blue-900/25 self-start sm:self-auto"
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
        title="NOVA Story Camera"
      />

      {composerOpen && canUpload && (
        <form onSubmit={handlePublishStory} className="ma2-glass rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Create a 24-Hour Story
            </h3>
            <div className="flex items-center gap-2">
              <div className="flex rounded-xl bg-slate-100 dark:bg-[#141D35] p-1">
                <button
                  type="button"
                  onClick={() => setComposerMode('media')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                    composerMode === 'media'
                      ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Photo / Video
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMode('text')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                    composerMode === 'text'
                      ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  Text Story
                </button>
              </div>
              <button type="button" onClick={() => setComposerOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          </div>

          {error && <p className="text-xs text-rose-500">{error}</p>}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {composerMode === 'media' ? (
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
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 text-xs font-medium text-blue-700 dark:text-sky-300 transition-colors"
                >
                  <Camera className="w-4 h-4 text-blue-500" />
                  Capture with Live Camera
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div
                  style={{
                    background: `linear-gradient(135deg, ${selectedGradient.stops[0]}, ${selectedGradient.stops[1]}, ${selectedGradient.stops[2]})`,
                  }}
                  className="aspect-[9/12] max-h-64 w-full rounded-2xl p-6 flex flex-col items-center justify-center text-center shadow-lg border border-white/15"
                >
                  <textarea
                    rows={4}
                    maxLength={240}
                    value={textStoryBody}
                    onChange={(e) => setTextStoryBody(e.target.value)}
                    placeholder="Type a thought, update, or quote..."
                    className="w-full bg-transparent text-center text-white placeholder:text-white/60 text-lg font-display font-bold focus:outline-none resize-none"
                  />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {STORY_GRADIENTS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGradient(g)}
                      title={g.label}
                      style={{
                        background: `linear-gradient(135deg, ${g.stops[0]}, ${g.stops[1]}, ${g.stops[2]})`,
                      }}
                      className={`w-8 h-8 rounded-full border-2 transition-transform ${
                        selectedGradient.id === g.id
                          ? 'border-white scale-110 ring-2 ring-blue-500'
                          : 'border-white/20'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-4">
              {composerMode === 'media' && (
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
              )}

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
                    All Friends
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
                disabled={
                  uploading ||
                  (composerMode === 'media' ? !selectedFile : !textStoryBody.trim())
                }
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-40 text-white text-xs font-semibold shadow-md shadow-blue-900/25"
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
            Stories shared on NOVA CHAT appear here for 24 hours before expiring automatically.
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
                className="group relative aspect-[9/14] rounded-3xl overflow-hidden border-2 border-blue-500/60 bg-black text-left shadow-lg"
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
                    <p className="text-[10px] font-mono text-sky-300 flex items-center gap-1 tabular-nums">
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
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      React to Story
                    </p>
                    <div className="flex items-center justify-between gap-1">
                      {STORY_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() =>
                            void handleStoryInteraction(
                              activeStory,
                              `${emoji} reacted to your story`,
                              'reacted to your story',
                            )
                          }
                          className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-blue-600/20 text-lg flex items-center justify-center transition-transform active:scale-90"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!storyReply.trim()) return;
                        void handleStoryInteraction(
                          activeStory,
                          storyReply.trim(),
                          'replied to your story',
                        );
                        setStoryReply('');
                      }}
                      className="flex items-center gap-2 pt-1"
                    >
                      <input
                        type="text"
                        maxLength={180}
                        value={storyReply}
                        onChange={(e) => setStoryReply(e.target.value)}
                        placeholder={`Reply to ${activeStory.authorName.split(' ')[0]}...`}
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl ma2-input text-xs focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={!storyReply.trim()}
                        aria-label="Send story reply"
                        className="w-9 h-9 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 disabled:opacity-40 text-white flex items-center justify-center shrink-0"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>

                    {replyStatus && (
                      <p className="text-[11px] text-emerald-500 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        {replyStatus}
                      </p>
                    )}
                  </div>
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
