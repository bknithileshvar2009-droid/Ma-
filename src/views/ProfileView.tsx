import { useEffect, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Award,
  Ban,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  OperationType,
  db,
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

export function ProfileView({ profile, friends }: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [customBadge, setCustomBadge] = useState(profile.customBadge || '');
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [coverUrl, setCoverUrl] = useState(profile.coverUrl || '');
  const [visibility, setVisibility] = useState<ProfileVisibility>(profile.profileVisibility);

  const [birthday, setBirthday] = useState(profile.birthday || '');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [error, setError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  useEffect(() => {
    setAvatarUrl(profile.avatarUrl);
  }, [profile.avatarUrl]);

  useEffect(() => {
    setCoverUrl(profile.coverUrl || '');
  }, [profile.coverUrl]);

  const novaId = `NOVA-${profile.uid.slice(0, 8).toUpperCase()}`;

  const uploadAvatarFile = async (file: File) => {
    setUploadingMedia(true);
    setError('');
    setSavedMsg('');
    try {
      const uploaded = await uploadPrivateMedia(file, 'avatars', profile.uid);
      if (uploaded.mediaType !== 'image') throw new Error('Profile picture must be an image.');
      setAvatarUrl(uploaded.url);
      await updateDoc(doc(db, 'profiles', profile.uid), {
        avatarUrl: uploaded.url,
        updatedAt: serverTimestamp(),
      });
      setSavedMsg('Profile picture updated.');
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
    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        displayName: displayName.trim().slice(0, 64),
        bio: bio.trim().slice(0, 300),
        customBadge: customBadge.trim().slice(0, 40),
        birthday: birthday.trim().slice(0, 16),
        avatarUrl,
        coverUrl,
        profileVisibility: visibility,
        updatedAt: serverTimestamp(),
      });
      setSavedMsg('Profile saved.');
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
    : 'Member';

  const blockedProfiles = (profile.blockedUids || [])
    .map((uid) => friends.find((f) => f.uid === uid))
    .filter((f): f is Profile => Boolean(f));

  return (
    <div className="max-w-3xl mx-auto w-full space-y-6">
      {/* Profile Hero Card */}
      <div className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#0D1322]/90 backdrop-blur-xl overflow-hidden">
        <div className="relative h-36 sm:h-44 bg-gradient-to-r from-blue-600/35 via-indigo-600/30 to-slate-900 overflow-hidden">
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

        <div className="p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-5 -mt-12 relative">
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
                className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center cursor-pointer border-2 border-white dark:border-[#0D1322] shadow"
              >
                <Camera className="w-4 h-4" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
              </label>
            </div>
            <div className="pt-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  {profile.displayName}
                </h2>
                {customBadge && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                    <Sparkles className="w-3 h-3" />
                    {customBadge}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <p className="text-sm font-mono text-blue-600 dark:text-blue-400">
                  @{profile.username}
                </p>
                <span className="text-slate-400">·</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(`${novaId} (@${profile.username})`);
                    setCopiedId(true);
                    setTimeout(() => setCopiedId(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-mono text-slate-600 dark:text-slate-300 hover:text-blue-500"
                  title="Copy NOVA CHAT ID"
                >
                  <span>{novaId}</span>
                  {copiedId ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Joined {joinedLabel}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600/10 border border-blue-500/25 text-xs font-medium text-blue-700 dark:text-blue-300 cursor-pointer hover:bg-blue-600/15 transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                  {uploadingMedia ? 'Updating...' : 'Change Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarChange}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  disabled={uploadingMedia}
                  onClick={() => setCameraOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-500" />
                  Live Photo
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => void handleRemoveAvatar()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs text-slate-500 dark:text-slate-400 hover:text-rose-500 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Edit Profile Form */}
      <form
        onSubmit={handleSave}
        className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#0D1322]/90 backdrop-blur-xl p-6 space-y-5"
      >
        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Edit Profile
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
              Status Tag
            </label>
            <div className="relative">
              <Award className="w-4 h-4 text-blue-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={40}
                value={customBadge}
                onChange={(e) => setCustomBadge(e.target.value)}
                placeholder="e.g. Available, Busy, Traveling"
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            About / Bio
          </label>
          <textarea
            rows={3}
            maxLength={300}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Write a short bio..."
            className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Birthday (optional — for NOVA Birthdays)
          </label>
          <input
            type="date"
            value={birthday}
            onChange={(e) => setBirthday(e.target.value)}
            className="w-full sm:w-64 px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Bio Visibility
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setVisibility('circle')}
              className={`min-h-[42px] py-2 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                visibility === 'circle'
                  ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-white'
                  : 'bg-slate-100/70 dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              Show Bio
            </button>
            <button
              type="button"
              onClick={() => setVisibility('minimal')}
              className={`min-h-[42px] py-2 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                visibility === 'minimal'
                  ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-white'
                  : 'bg-slate-100/70 dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              Hide Bio
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving || uploadingMedia}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
        >
          <Save className="w-4 h-4" />
          {uploadingMedia ? 'Uploading...' : saving ? 'Saving...' : 'Save Changes'}
        </button>
      </form>

      {/* Blocked Contacts */}
      <section className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#0D1322]/90 backdrop-blur-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Ban className="w-4 h-4 text-slate-500" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Blocked Contacts ({blockedProfiles.length})
          </h3>
        </div>

        {blockedProfiles.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            You haven&apos;t blocked anyone.
          </p>
        ) : (
          <div className="space-y-2.5">
            {blockedProfiles.map((bp) => (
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
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <LiveCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => void uploadAvatarFile(file)}
        allowVideo={false}
        title="Take Profile Photo"
      />
    </div>
  );
}
