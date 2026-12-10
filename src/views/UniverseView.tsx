import { useMemo, useState } from 'react';
import { doc, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  DoorOpen,
  Globe,
  MessageSquare,
  Music,
  Palette,
  Save,
  Sparkles,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  AvatarConfig,
  Profile,
  UniverseEnvironment,
  UniverseRoom,
} from '../types/ma2';
import {
  CustomAvatar,
  DEFAULT_AVATAR_CONFIG,
} from '../components/CustomAvatar';
import { MemberAvatar } from '../components/MemberAvatar';

interface UniverseViewProps {
  currentUser: Profile;
  friends: Profile[];
  universeRooms: UniverseRoom[];
  onStartDirectChat: (friend: Profile) => Promise<void>;
}

const ENVIRONMENTS: Array<{
  id: UniverseEnvironment;
  label: string;
  gradient: string;
  accent: string;
  description: string;
}> = [
  {
    id: 'nebula',
    label: 'Sapphire Nebula',
    gradient: 'from-blue-950 via-indigo-950 to-slate-950',
    accent: 'text-blue-300',
    description: 'Deep space stars with electric blue orbital glow',
  },
  {
    id: 'cyberloft',
    label: 'Cyber Loft',
    gradient: 'from-slate-950 via-violet-950 to-slate-900',
    accent: 'text-violet-300',
    description: 'Neon glass terrace overlooking a midnight grid',
  },
  {
    id: 'aurora_cabin',
    label: 'Aurora Cabin',
    gradient: 'from-emerald-950 via-teal-950 to-slate-950',
    accent: 'text-emerald-300',
    description: 'Northern lights shimmering above a quiet retreat',
  },
  {
    id: 'zen_garden',
    label: 'Zen Sanctuary',
    gradient: 'from-slate-900 via-sky-950 to-indigo-950',
    accent: 'text-sky-300',
    description: 'Calm minimalist reflections and soft moonlight',
  },
  {
    id: 'obsidian_lounge',
    label: 'Obsidian Lounge',
    gradient: 'from-zinc-950 via-slate-950 to-blue-950',
    accent: 'text-amber-300',
    description: 'Metallic obsidian studio with warm amber rim light',
  },
];

const SKIN_TONES = ['#FCE0C8', '#F2C6A0', '#D99B6C', '#AD734A', '#73482E', '#4C2E1E'];
const HAIR_COLORS = ['#0F172A', '#3B2820', '#7C3AED', '#2563EB', '#D97706', '#E2E8F0'];
const OUTFIT_COLORS = ['#2563EB', '#7C3AED', '#059669', '#E11D48', '#334155', '#D97706'];
const AURA_COLORS = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#38BDF8'];

export function UniverseView({
  currentUser,
  friends,
  universeRooms,
  onStartDirectChat,
}: UniverseViewProps) {
  const myRoom = useMemo(
    () => universeRooms.find((r) => r.ownerUid === currentUser.uid) || null,
    [universeRooms, currentUser.uid],
  );

  const [avatarConfig, setAvatarConfig] = useState<AvatarConfig>(
    currentUser.avatarConfig || DEFAULT_AVATAR_CONFIG,
  );
  const [environment, setEnvironment] = useState<UniverseEnvironment>(
    myRoom?.environment || currentUser.universeTheme || 'nebula',
  );
  const [roomTitle, setRoomTitle] = useState(
    myRoom?.title || `${currentUser.displayName}'s Space`,
  );
  const [ambientMood, setAmbientMood] = useState(myRoom?.ambientMood || 'Focused & Chill');
  const [welcomeNote, setWelcomeNote] = useState(
    myRoom?.welcomeNote || 'Welcome to my corner of MA²! Feel free to drop by.',
  );
  const [musicLabel, setMusicLabel] = useState(
    myRoom?.musicLabel || currentUser.favoriteTrack || 'Midnight Lo-Fi',
  );
  const [statusIndicator, setStatusIndicator] = useState(
    currentUser.universeStatus || 'Exploring the circle',
  );
  const [isOpen, setIsOpen] = useState(myRoom?.isOpen ?? true);

  const [selectedRoomId, setSelectedRoomId] = useState<string>(currentUser.uid);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [visitedIds, setVisitedIds] = useState<string[]>([]);

  const inspectedRoom = useMemo(() => {
    if (selectedRoomId === currentUser.uid) {
      return {
        id: currentUser.uid,
        ownerUid: currentUser.uid,
        ownerName: currentUser.displayName,
        title: roomTitle,
        environment,
        ambientMood,
        welcomeNote,
        musicLabel,
        visitorCount: myRoom?.visitorCount || 0,
        isOpen,
      };
    }
    return universeRooms.find((r) => r.id === selectedRoomId || r.ownerUid === selectedRoomId) || null;
  }, [
    selectedRoomId,
    currentUser.uid,
    currentUser.displayName,
    roomTitle,
    environment,
    ambientMood,
    welcomeNote,
    musicLabel,
    myRoom?.visitorCount,
    isOpen,
    universeRooms,
  ]);

  const inspectedOwner = useMemo(() => {
    const uid = inspectedRoom?.ownerUid || currentUser.uid;
    return friends.find((f) => f.uid === uid) || currentUser;
  }, [inspectedRoom?.ownerUid, friends, currentUser]);

  const envMeta =
    ENVIRONMENTS.find((e) => e.id === (inspectedRoom?.environment || environment)) ||
    ENVIRONMENTS[0];

  const handleSaveUniverse = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      const now = serverTimestamp();
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        avatarConfig,
        universeTheme: environment,
        universeStatus: statusIndicator.trim().slice(0, 48),
        universeQuote: welcomeNote.trim().slice(0, 140),
        updatedAt: now,
      });

      const roomRef = doc(db, 'universe_rooms', currentUser.uid);
      if (myRoom) {
        await updateDoc(roomRef, {
          title: roomTitle.trim().slice(0, 80) || `${currentUser.displayName}'s Space`,
          environment,
          ambientMood: ambientMood.trim().slice(0, 48),
          welcomeNote: welcomeNote.trim().slice(0, 240),
          musicLabel: musicLabel.trim().slice(0, 80),
          isOpen,
          updatedAt: now,
        });
      } else {
        await setDoc(roomRef, {
          ownerUid: currentUser.uid,
          ownerName: currentUser.displayName,
          title: roomTitle.trim().slice(0, 80) || `${currentUser.displayName}'s Space`,
          environment,
          ambientMood: ambientMood.trim().slice(0, 48),
          welcomeNote: welcomeNote.trim().slice(0, 240),
          musicLabel: musicLabel.trim().slice(0, 80),
          visitorCount: 0,
          isOpen,
          createdAt: now,
          updatedAt: now,
        });
      }
      setSavedMsg('Your digital home & avatar are synced live.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `universe_rooms/${currentUser.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleVisitFriendRoom = async (room: UniverseRoom) => {
    setSelectedRoomId(room.ownerUid);
    if (room.ownerUid === currentUser.uid || !room.isOpen || visitedIds.includes(room.id)) return;
    setVisitedIds((prev) => [...prev, room.id]);
    try {
      await updateDoc(doc(db, 'universe_rooms', room.id), {
        visitorCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore visitor count errors silently if room closed concurrently
    }
  };

  return (
    <div className="space-y-6">
      {/* Interactive Virtual Room Viewport */}
      <section
        className={`relative rounded-3xl overflow-hidden border border-white/15 bg-gradient-to-br ${envMeta.gradient} p-6 sm:p-8 text-white shadow-2xl`}
      >
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-blue-500/20 blur-3xl ma2-aurora-drift pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-violet-500/20 blur-3xl ma2-aurora-drift pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <CustomAvatar
              config={
                selectedRoomId === currentUser.uid
                  ? avatarConfig
                  : inspectedOwner.avatarConfig || DEFAULT_AVATAR_CONFIG
              }
              frameId={inspectedOwner.activeFrame || 'classic'}
              size={108}
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className={`uppercase tracking-wider ${envMeta.accent}`}>
                  {envMeta.label}
                </span>
                <span className="text-white/40">·</span>
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  {selectedRoomId === currentUser.uid
                    ? statusIndicator || 'Online'
                    : inspectedOwner.universeStatus || (inspectedOwner.isOnline ? 'Online' : 'Offline')}
                </span>
                <span className="text-white/40">·</span>
                <span className="text-slate-300 tabular-nums">
                  {inspectedRoom?.visitorCount ?? 0} visits
                </span>
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                {inspectedRoom?.title || `${inspectedOwner.displayName}'s Space`}
              </h2>

              <p className="text-sm text-slate-200 max-w-xl leading-relaxed">
                &ldquo;{inspectedRoom?.welcomeNote || 'Hanging out in the private MA² Universe.'}&rdquo;
              </p>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  Mood: {inspectedRoom?.ambientMood || 'Chill'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-blue-300" />
                  Playing: {inspectedRoom?.musicLabel || 'Ambient Synth'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {selectedRoomId !== currentUser.uid ? (
              <>
                <button
                  type="button"
                  onClick={() => void onStartDirectChat(inspectedOwner)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                >
                  <MessageSquare className="w-4 h-4" />
                  Message {inspectedOwner.displayName}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRoomId(currentUser.uid)}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-medium"
                >
                  Return to My Space
                </button>
              </>
            ) : (
              <span className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15 text-xs font-mono">
                {isOpen ? 'Visitors Welcome' : 'Private Mode'}
              </span>
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Personal Space + Avatar Studio */}
        <form
          onSubmit={handleSaveUniverse}
          className="lg:col-span-7 ma2-glass rounded-3xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-blue-500" />
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Customize My Digital Home &amp; Avatar
              </h3>
            </div>
            {savedMsg && (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {savedMsg}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Virtual Space Title
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={roomTitle}
                onChange={(e) => setRoomTitle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Live Status Indicator
              </label>
              <input
                type="text"
                maxLength={48}
                value={statusIndicator}
                onChange={(e) => setStatusIndicator(e.target.value)}
                placeholder="e.g. Studying Physics, Gaming"
                className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Ambient Mood
              </label>
              <input
                type="text"
                maxLength={48}
                value={ambientMood}
                onChange={(e) => setAmbientMood(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Soundtrack Label
              </label>
              <input
                type="text"
                maxLength={80}
                value={musicLabel}
                onChange={(e) => setMusicLabel(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Welcome Message for Visiting Friends
            </label>
            <input
              type="text"
              maxLength={240}
              value={welcomeNote}
              onChange={(e) => setWelcomeNote(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl ma2-input text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Animated Environment Theme
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {ENVIRONMENTS.map((env) => (
                <button
                  key={env.id}
                  type="button"
                  onClick={() => setEnvironment(env.id)}
                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                    environment === env.id
                      ? 'border-blue-500 bg-blue-600/15 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold">{env.label}</p>
                  <p className="text-[11px] opacity-75 line-clamp-1">{env.description}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Avatar Builder */}
          <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-3">
            <div className="flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-violet-500" />
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avatar Studio
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Hair Style</label>
                <select
                  value={avatarConfig.hairStyle}
                  onChange={(e) =>
                    setAvatarConfig((p) => ({
                      ...p,
                      hairStyle: e.target.value as AvatarConfig['hairStyle'],
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="wave">Wave</option>
                  <option value="spiky">Spiky</option>
                  <option value="bob">Bob</option>
                  <option value="buzz">Buzz</option>
                  <option value="ponytail">Ponytail</option>
                  <option value="hoodie">Cyber Hoodie</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Accessory</label>
                <select
                  value={avatarConfig.accessory}
                  onChange={(e) =>
                    setAvatarConfig((p) => ({
                      ...p,
                      accessory: e.target.value as AvatarConfig['accessory'],
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="none">None</option>
                  <option value="visor">Neon Visor</option>
                  <option value="glasses">Studio Glasses</option>
                  <option value="headphones">Headphones</option>
                  <option value="halo">Solar Halo</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Mood Expression</label>
                <select
                  value={avatarConfig.mood}
                  onChange={(e) =>
                    setAvatarConfig((p) => ({
                      ...p,
                      mood: e.target.value as AvatarConfig['mood'],
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="chill">Chill</option>
                  <option value="happy">Happy</option>
                  <option value="focused">Focused</option>
                  <option value="cosmic">Cosmic Eyes</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Skin', list: SKIN_TONES, key: 'skinTone' as const },
                { label: 'Hair', list: HAIR_COLORS, key: 'hairColor' as const },
                { label: 'Outfit', list: OUTFIT_COLORS, key: 'outfitColor' as const },
                { label: 'Aura', list: AURA_COLORS, key: 'auraColor' as const },
              ].map((group) => (
                <div key={group.key}>
                  <p className="text-[11px] text-slate-500 mb-1">{group.label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {group.list.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setAvatarConfig((p) => ({ ...p, [group.key]: hex }))}
                        style={{ backgroundColor: hex }}
                        aria-label={`Set ${group.label} color ${hex}`}
                        className={`w-5 h-5 rounded-full border-2 ${
                          avatarConfig[group.key] === hex
                            ? 'border-white ring-2 ring-blue-500'
                            : 'border-transparent'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isOpen}
                onChange={(e) => setIsOpen(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              Open virtual room for friends to visit
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Syncing...' : 'Save Universe Space'}
            </button>
          </div>
        </form>

        {/* Explore Circle Virtual Spaces */}
        <section className="lg:col-span-5 ma2-glass rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-500" />
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Explore Circle Homes
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-500">
              <Users className="w-3.5 h-3.5 inline mr-1" />
              {friends.filter((f) => f.isOnline).length} online
            </span>
          </div>

          <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
            {friends.map((friend) => {
              const room = universeRooms.find((r) => r.ownerUid === friend.uid);
              const active = selectedRoomId === friend.uid;
              return (
                <div
                  key={friend.uid}
                  className={`p-3.5 rounded-2xl border transition-colors flex items-center justify-between gap-3 ${
                    active
                      ? 'border-blue-500 bg-blue-600/10'
                      : 'border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <MemberAvatar
                      src={friend.avatarUrl}
                      name={friend.displayName}
                      size="sm"
                      isOnline={friend.isOnline}
                      showPresence
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {room?.title || `${friend.displayName}'s Space`}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        @{friend.username} · {friend.universeStatus || (friend.isOnline ? 'Online' : 'Away')}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (room) {
                        void handleVisitFriendRoom(room);
                      } else {
                        setSelectedRoomId(friend.uid);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shrink-0"
                  >
                    <DoorOpen className="w-3.5 h-3.5" />
                    Visit
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
