import { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Activity,
  Award,
  Ban,
  Cake,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Heart,
  Images,
  Music,
  QrCode,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  toMillis,
} from '../lib/firebase';
import { uploadPrivateMedia } from '../lib/media';
import { LiveCameraModal } from '../components/LiveCameraModal';
import type {
  CircleEvent,
  GalleryPost,
  GameScore,
  NavSection,
  Profile,
  ProfileVisibility,
  StudySession,
} from '../types/ma2';
import { UNLOCKABLE_FRAMES } from '../components/CustomAvatar';
import { MemberAvatar } from '../components/MemberAvatar';

interface ProfileViewProps {
  profile: Profile;
  friends: Profile[];
  posts: GalleryPost[];
  events: CircleEvent[];
  gameScores: GameScore[];
  studySessions: StudySession[];
  onNavigate?: (tab: NavSection) => void;
}

export function ProfileView({
  profile,
  friends,
  posts,
  events,
  gameScores,
  studySessions,
  onNavigate,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [customBadge, setCustomBadge] = useState(profile.customBadge || '');
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [coverUrl, setCoverUrl] = useState(profile.coverUrl || '');
  const [visibility, setVisibility] = useState<ProfileVisibility>(profile.profileVisibility);
  const [birthday, setBirthday] = useState(profile.birthday || '');
  const [anniversaryDate, setAnniversaryDate] = useState(profile.anniversaryDate || '');
  const [favoriteTrack, setFavoriteTrack] = useState(profile.favoriteTrack || '');
  const [musicTasteText, setMusicTasteText] = useState((profile.musicTaste || []).join(', '));
  const [activeFrame, setActiveFrame] = useState(profile.activeFrame || 'classic');

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [error, setError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'memories' | 'activity' | 'privacy'>('memories');

  useEffect(() => {
    setAvatarUrl(profile.avatarUrl);
  }, [profile.avatarUrl]);

  useEffect(() => {
    setCoverUrl(profile.coverUrl || '');
  }, [profile.coverUrl]);

  const ma2Id = `MA2-${profile.uid.slice(0, 8).toUpperCase()}`;

  const myPosts = useMemo(
    () =>
      posts
        .filter((p) => p.authorId === profile.uid)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
    [posts, profile.uid],
  );

  const myActivity = useMemo(() => {
    const list = [
      ...myPosts.map((p) => ({
        id: `p_${p.id}`,
        label: p.mediaType === 'status' ? 'Posted status update' : `Shared ${p.mediaType} memory`,
        detail: p.caption || 'Circle post',
        time: p.createdAt,
      })),
      ...events
        .filter((ev) => ev.creatorId === profile.uid)
        .map((ev) => ({
          id: `e_${ev.id}`,
          label: 'Created event',
          detail: ev.title,
          time: ev.createdAt,
        })),
      ...gameScores
        .filter((g) => g.uid === profile.uid)
        .map((g) => ({
          id: `g_${g.id}`,
          label: `Scored +${g.score} pts (${g.gameType})`,
          detail: g.details,
          time: g.createdAt,
        })),
      ...studySessions
        .filter((s) => s.uid === profile.uid)
        .map((s) => ({
          id: `s_${s.id}`,
          label: `Completed ${s.minutes}m study session`,
          detail: s.subject,
          time: s.createdAt,
        })),
    ];
    return list.sort((a, b) => toMillis(b.time) - toMillis(a.time)).slice(0, 12);
  }, [myPosts, events, gameScores, studySessions, profile.uid]);

  const uploadAvatarFile = async (file: File) => {
    setUploadingMedia(true);
    setError('');
    setSavedMsg('');
    try {
      const uploaded = await uploadPrivateMedia(file, 'avatars', profile.uid);
      if (uploaded.mediaType !== 'image') throw new Error('Profile picture must be an image.');
      setAvatarUrl(uploaded.url);
      // Persist immediately so avatar updates live across every view right away
      await updateDoc(doc(db, 'profiles', profile.uid), {
        avatarUrl: uploaded.url,
        updatedAt: serverTimestamp(),
      });
      setSavedMsg('Profile picture updated across MA².');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile picture.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadAvatarFile(file);
  };

  const handleRemoveAvatar = async () => {
    setUploadingMedia(true);
    setError('');
    setSavedMsg('');
    try {
      setAvatarUrl('');
      await updateDoc(doc(db, 'profiles', profile.uid), {
        avatarUrl: '',
        updatedAt: serverTimestamp(),
      });
      setSavedMsg('Profile picture removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove profile picture.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleCoverChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingMedia(true);
    setError('');
    setSavedMsg('');
    try {
      const uploaded = await uploadPrivateMedia(file, 'covers', profile.uid);
      if (uploaded.mediaType !== 'image') throw new Error('Cover banner must be an image.');
      setCoverUrl(uploaded.url);
      await updateDoc(doc(db, 'profiles', profile.uid), {
        coverUrl: uploaded.url,
        updatedAt: serverTimestamp(),
      });
      setSavedMsg('Cover banner updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update cover image.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSaving(true);
    setSavedMsg('');
    setError('');
    const tasteList = musicTasteText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        displayName: displayName.trim().slice(0, 64),
        bio: bio.trim().slice(0, 300),
        customBadge: customBadge.trim().slice(0, 40),
        avatarUrl,
        coverUrl,
        profileVisibility: visibility,
        birthday: birthday.trim().slice(0, 10),
        anniversaryDate: anniversaryDate.trim().slice(0, 10),
        favoriteTrack: favoriteTrack.trim().slice(0, 120),
        musicTaste: tasteList,
        activeFrame,
        updatedAt: serverTimestamp(),
      });
      setSavedMsg('Profile & Identity saved across the circle.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const unblockMember = async (targetUid: string) => {
    const next = (profile.blockedUids || []).filter((id) => id !== targetUid);
    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        blockedUids: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${profile.uid}`);
    }
  };

  const joinedLabel = toMillis(profile.joinedAt)
    ? new Date(toMillis(profile.joinedAt)).toLocaleDateString(undefined, {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Founding Member';

  const blockedProfiles = (profile.blockedUids || [])
    .map((uid) => friends.find((f) => f.uid === uid))
    .filter((f): f is Profile => Boolean(f));

  const unlockedFrames = profile.unlockedFrames?.length ? profile.unlockedFrames : ['classic'];

  return (
    <div className="max-w-4xl space-y-6">
      {/* Profile Hero Card */}
      <div className="ma2-glass rounded-3xl overflow-hidden">
        <div className="relative h-40 sm:h-52 bg-gradient-to-r from-blue-700/40 via-violet-700/40 to-slate-900 overflow-hidden">
          {coverUrl && (
            <img
              src={coverUrl}
              alt="Profile cover"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
          <label className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/60 hover:bg-black/80 text-white text-xs font-medium cursor-pointer border border-white/15 backdrop-blur-sm">
            <Camera className="w-3.5 h-3.5" />
            {uploadingMedia ? 'Uploading...' : 'Change Cover'}
            <input type="file" accept="image/*" onChange={handleCoverChange} className="hidden" />
          </label>
        </div>

        <div className="p-6 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-5 -mt-12 relative">
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            <div className="relative self-start">
              <MemberAvatar
                src={avatarUrl}
                name={displayName || profile.displayName}
                size="xl"
                isOnline
                showPresence
              />
              <label
                title="Upload profile picture"
                className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center cursor-pointer border-2 border-white dark:border-[#080C17] shadow"
              >
                <Camera className="w-4 h-4" />
                <input type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" />
              </label>
            </div>
            <div className="pt-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  {profile.displayName}
                </h2>
                {customBadge && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-violet-600/15 border border-violet-500/30 text-xs font-medium text-violet-700 dark:text-violet-200">
                    <Sparkles className="w-3 h-3" />
                    {customBadge}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <p className="text-sm font-mono text-blue-600 dark:text-blue-300">
                  @{profile.username}
                </p>
                <span className="text-slate-400">·</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(ma2Id);
                    setCopiedId(true);
                    setTimeout(() => setCopiedId(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-mono text-slate-600 dark:text-slate-300 hover:text-blue-500"
                  title="Copy MA² Member ID"
                >
                  <span>ID: {ma2Id}</span>
                  {copiedId ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {profile.role === 'admin' ? 'Administrator' : 'Approved Member'} · Joined {joinedLabel}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-600/15 border border-blue-500/30 text-xs font-medium text-blue-700 dark:text-blue-200 cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  {uploadingMedia ? 'Updating Photo...' : 'Change Photo'}
                  <input type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" />
                </label>
                <button
                  type="button"
                  disabled={uploadingMedia}
                  onClick={() => setCameraOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs font-medium text-emerald-700 dark:text-emerald-200"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-500" />
                  Take Live Photo
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => void handleRemoveAvatar()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 text-xs text-slate-600 dark:text-slate-300 hover:text-rose-500"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                )}
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('digital_id')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/40"
                  >
                    <QrCode className="w-3.5 h-3.5 text-blue-500" />
                    View Digital ID
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 text-left sm:text-right">
            <div>
              <p className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {myPosts.length}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Posts</p>
            </div>
            <div>
              <p className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {studySessions.filter((s) => s.uid === profile.uid).reduce((a, s) => a + s.minutes, 0)}m
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Study Focus</p>
            </div>
          </div>
        </div>
      </div>

      {/* Edit Form */}
      <form onSubmit={handleSave} className="ma2-glass rounded-3xl p-6 sm:p-7 space-y-5">
        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Customize Identity, Celebrations &amp; Vibes
        </h3>

        {error && <p className="text-xs text-rose-600 dark:text-rose-300">{error}</p>}
        {savedMsg && (
          <p className="text-xs text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            {savedMsg}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Display Name
            </label>
            <input
              type="text"
              required
              maxLength={64}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Custom Status Badge
            </label>
            <div className="relative">
              <Award className="w-4 h-4 text-violet-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={40}
                value={customBadge}
                onChange={(e) => setCustomBadge(e.target.value)}
                placeholder="e.g. Night Owl, Quiz Champ"
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Bio
          </label>
          <textarea
            rows={3}
            maxLength={300}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Share something with your friends..."
            className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              <Cake className="w-3.5 h-3.5 text-rose-500" />
              Birthday (shown in MA² Celebrations)
            </label>
            <input
              type="date"
              value={birthday}
              onChange={(e) => setBirthday(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              <Heart className="w-3.5 h-3.5 text-amber-500" />
              Friendship Anniversary Date
            </label>
            <input
              type="date"
              value={anniversaryDate}
              onChange={(e) => setAnniversaryDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              <Music className="w-3.5 h-3.5 text-blue-500" />
              Favorite Track / Anthem
            </label>
            <input
              type="text"
              maxLength={120}
              value={favoriteTrack}
              onChange={(e) => setFavoriteTrack(e.target.value)}
              placeholder="e.g. Midnight City — M83"
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Music Genres (comma-separated)
            </label>
            <input
              type="text"
              value={musicTasteText}
              onChange={(e) => setMusicTasteText(e.target.value)}
              placeholder="Lo-fi, Synthwave, Indie"
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Active Digital ID &amp; Avatar Frame (unlock more in XP &amp; Badges)
          </label>
          <div className="flex flex-wrap gap-2">
            {UNLOCKABLE_FRAMES.map((frame) => {
              const unlocked = unlockedFrames.includes(frame.id) || frame.id === 'classic';
              return (
                <button
                  key={frame.id}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => setActiveFrame(frame.id)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                    activeFrame === frame.id
                      ? 'bg-blue-600 text-white border-blue-600'
                      : unlocked
                        ? 'border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-700 dark:text-slate-200'
                        : 'border-slate-200 dark:border-white/5 text-slate-400 opacity-50 cursor-not-allowed'
                  }`}
                >
                  {frame.label} {!unlocked && `(Lv ${frame.minLevel})`}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Profile Visibility
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setVisibility('circle')}
              className={`flex-1 py-2.5 px-3 rounded-xl border text-xs font-medium transition-colors ${
                visibility === 'circle'
                  ? 'bg-blue-600/20 border-blue-500/40 text-slate-900 dark:text-white'
                  : 'bg-slate-100/70 dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              Full Circle Profile
            </button>
            <button
              type="button"
              onClick={() => setVisibility('minimal')}
              className={`flex-1 py-2.5 px-3 rounded-xl border text-xs font-medium transition-colors ${
                visibility === 'minimal'
                  ? 'bg-blue-600/20 border-blue-500/40 text-slate-900 dark:text-white'
                  : 'bg-slate-100/70 dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              Minimal Bio Hidden
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving || uploadingMedia}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
        >
          <Save className="w-4 h-4" />
          {uploadingMedia ? 'Uploading Media...' : saving ? 'Saving...' : 'Save Profile'}
        </button>
      </form>

      {/* Shared Memories, Recent Activity & Blocked Management */}
      <section className="ma2-glass rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('memories')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium ${
              activeTab === 'memories'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Images className="w-3.5 h-3.5" />
            Shared Memories ({myPosts.filter((p) => p.mediaType !== 'status').length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium ${
              activeTab === 'activity'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Recent Activity ({myActivity.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('privacy')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium ${
              activeTab === 'privacy'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Ban className="w-3.5 h-3.5" />
            Blocked ({blockedProfiles.length})
          </button>
        </div>

        {activeTab === 'memories' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {myPosts.filter((p) => p.mediaType !== 'status').length === 0 ? (
              <p className="col-span-full text-xs text-slate-500 dark:text-slate-400 py-4">
                No photos or videos shared yet.
              </p>
            ) : (
              myPosts
                .filter((p) => p.mediaType !== 'status')
                .map((p) => (
                  <div
                    key={p.id}
                    className="aspect-square rounded-xl overflow-hidden bg-black border border-slate-200 dark:border-white/10"
                  >
                    {p.mediaType === 'video' ? (
                      <video src={p.mediaUrl} className="w-full h-full object-cover" muted />
                    ) : (
                      <img
                        src={p.mediaUrl}
                        alt={p.caption || 'Memory'}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                ))
            )}
          </div>
        )}

        {activeTab === 'activity' && (
          <div className="divide-y divide-slate-200 dark:divide-white/10">
            {myActivity.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                No recent actions recorded yet.
              </p>
            ) : (
              myActivity.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">{item.label}</p>
                    <p className="text-slate-500 dark:text-slate-400 truncate">{item.detail}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {formatRelativeTime(item.time)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'privacy' && (
          <div className="space-y-3">
            {blockedProfiles.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                You haven&apos;t blocked any circle members.
              </p>
            ) : (
              blockedProfiles.map((bp) => (
                <div
                  key={bp.uid}
                  className="p-3 rounded-xl border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5">
                    <MemberAvatar src={bp.avatarUrl} name={bp.displayName} size="xs" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        {bp.displayName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">@{bp.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void unblockMember(bp.uid)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
                  >
                    Unblock
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </section>
      <LiveCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => void uploadAvatarFile(file)}
        allowVideo={false}
        title="Take Live Profile Photo"
      />
    </div>
  );
}
