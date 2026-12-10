import { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  ExternalLink,
  Headphones,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError, makeSafeId } from '../lib/firebase';
import type { MusicPlaylist, MusicTrack, Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface VibesViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  playlists: MusicPlaylist[];
}

const SYNTH_PRESETS: Record<
  MusicTrack['synthPreset'],
  { label: string; freqs: number[]; tempoMs: number }
> = {
  lofi: { label: 'Lo-Fi Warm Chords', freqs: [220, 261.63, 329.63, 392.0], tempoMs: 950 },
  synthwave: { label: 'Electric Synthwave', freqs: [196, 246.94, 293.66, 392], tempoMs: 650 },
  rain: { label: 'Ambient Midnight Pad', freqs: [174.61, 220, 261.63, 349.23], tempoMs: 1200 },
  cosmic: { label: 'Cosmic Space Drift', freqs: [246.94, 311.13, 369.99, 493.88], tempoMs: 1100 },
  arcade: { label: 'Retro Arcade Pulse', freqs: [261.63, 329.63, 392, 523.25], tempoMs: 420 },
};

const TASTE_TAGS = ['Lo-Fi', 'Synthwave', 'Indie', 'Pop', 'Hip-Hop', 'Rock', 'Acoustic', 'Ambient', 'Classical'];

export function VibesView({ currentUser, isAdmin, friends, playlists }: VibesViewProps) {
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>(playlists[0]?.id || '');
  const [newTitle, setNewTitle] = useState('');
  const [newMood, setNewMood] = useState('Late Night Chill');
  const [creating, setCreating] = useState(false);

  const [trackTitle, setTrackTitle] = useState('');
  const [trackArtist, setTrackArtist] = useState('');
  const [trackService, setTrackService] = useState<MusicTrack['service']>('ambient');
  const [trackUrl, setTrackUrl] = useState('');
  const [trackPreset, setTrackPreset] = useState<MusicTrack['synthPreset']>('lofi');

  const [myFavoriteTrack, setMyFavoriteTrack] = useState(currentUser.favoriteTrack || '');
  const [myTaste, setMyTaste] = useState<string[]>(currentUser.musicTaste || ['Lo-Fi']);
  const [savingTaste, setSavingTaste] = useState(false);

  const [localPlaying, setLocalPlaying] = useState(false);
  const [volume, setVolume] = useState(0.25);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!selectedPlaylistId && playlists.length > 0) {
      setSelectedPlaylistId(playlists[0].id);
    }
  }, [playlists, selectedPlaylistId]);

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || playlists[0] || null,
    [playlists, selectedPlaylistId],
  );

  const currentTrack =
    activePlaylist && activePlaylist.tracks.length > 0
      ? activePlaylist.tracks[activePlaylist.nowPlayingIndex % activePlaylist.tracks.length]
      : null;

  // Cleanup Web Audio synthesizer on unmount or pause
  const stopSynth = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    const shouldPlay = Boolean(localPlaying || (activePlaylist?.isListeningRoom && activePlaylist?.isPlaying));
    if (!shouldPlay || !currentTrack) {
      stopSynth();
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    const preset = SYNTH_PRESETS[currentTrack.synthPreset] || SYNTH_PRESETS.lofi;
    let step = 0;

    const playNote = () => {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = currentTrack.synthPreset === 'arcade' ? 'triangle' : 'sine';
      osc.frequency.value = preset.freqs[step % preset.freqs.length];
      step += 1;

      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.02, volume * 0.35), now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + preset.tempoMs / 1000);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + preset.tempoMs / 1000);
    };

    playNote();
    timerRef.current = window.setInterval(playNote, preset.tempoMs);

    return () => {
      stopSynth();
    };
  }, [
    localPlaying,
    activePlaylist?.isListeningRoom,
    activePlaylist?.isPlaying,
    currentTrack?.id,
    currentTrack?.synthPreset,
    volume,
  ]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const ref = await addDoc(collection(db, 'playlists'), {
        title: newTitle.trim(),
        mood: newMood.trim() || 'Chill',
        creatorUid: currentUser.uid,
        creatorName: currentUser.displayName,
        tracks: [
          {
            id: makeSafeId('trk'),
            title: 'Midnight Nebula Session',
            artist: 'MA² Ambient Synth',
            service: 'ambient',
            externalUrl: '',
            synthPreset: 'lofi',
            addedByName: currentUser.displayName,
          },
        ],
        isListeningRoom: false,
        nowPlayingIndex: 0,
        isPlaying: false,
        updatedByUid: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSelectedPlaylistId(ref.id);
      setNewTitle('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'playlists');
    } finally {
      setCreating(false);
    }
  };

  const handleAddTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlaylist || !trackTitle.trim()) return;
    const cleanUrl = trackUrl.trim();
    const safeUrl =
      cleanUrl && (cleanUrl.startsWith('https://') || cleanUrl.startsWith('http://'))
        ? cleanUrl
        : '';

    const nextTrack: MusicTrack = {
      id: makeSafeId('trk'),
      title: trackTitle.trim(),
      artist: trackArtist.trim() || 'Unknown Artist',
      service: trackService,
      externalUrl: safeUrl,
      synthPreset: trackPreset,
      addedByName: currentUser.displayName,
    };

    try {
      await updateDoc(doc(db, 'playlists', activePlaylist.id), {
        tracks: [...activePlaylist.tracks, nextTrack].slice(0, 40),
        updatedByUid: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      setTrackTitle('');
      setTrackArtist('');
      setTrackUrl('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `playlists/${activePlaylist.id}`);
    }
  };

  const handleSyncToggle = async (patch: Partial<MusicPlaylist>) => {
    if (!activePlaylist) return;
    try {
      await updateDoc(doc(db, 'playlists', activePlaylist.id), {
        ...patch,
        updatedByUid: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `playlists/${activePlaylist.id}`);
    }
  };

  const handleSaveTaste = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTaste(true);
    try {
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        favoriteTrack: myFavoriteTrack.trim().slice(0, 120),
        musicTaste: myTaste.slice(0, 8),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${currentUser.uid}`);
    } finally {
      setSavingTaste(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Left: Shared Playlists & Music Preferences */}
        <div className="space-y-6">
          <section className="ma2-glass rounded-3xl p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Music className="w-4 h-4 text-violet-500" />
              Shared Circle Playlists
            </h3>

            <form onSubmit={handleCreatePlaylist} className="space-y-2">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="New playlist name..."
                maxLength={80}
                required
                className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newMood}
                  onChange={(e) => setNewMood(e.target.value)}
                  placeholder="Mood (e.g. Focus, Roadtrip)"
                  maxLength={40}
                  className="flex-1 px-3 py-2 rounded-xl ma2-input text-xs"
                />
                <button
                  type="submit"
                  disabled={creating}
                  className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setSelectedPlaylistId(pl.id)}
                  className={`w-full p-3 rounded-2xl border text-left transition-colors flex items-center justify-between gap-2 ${
                    activePlaylist?.id === pl.id
                      ? 'bg-violet-600/15 border-violet-500/40 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{pl.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {pl.mood} • {pl.tracks.length} tracks
                    </p>
                  </div>
                  {pl.isListeningRoom && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-500 shrink-0">
                      LIVE
                    </span>
                  )}
                </button>
              ))}
              {playlists.length === 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Create your circle’s first shared playlist above!
                </p>
              )}
            </div>
          </section>

          <section className="ma2-glass rounded-3xl p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-500" />
              My Music Preferences
            </h3>
            <form onSubmit={handleSaveTaste} className="space-y-3">
              <input
                type="text"
                value={myFavoriteTrack}
                onChange={(e) => setMyFavoriteTrack(e.target.value)}
                placeholder="Current favorite song & artist..."
                maxLength={120}
                className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
              />
              <div className="flex flex-wrap gap-1.5">
                {TASTE_TAGS.map((tag) => {
                  const selected = myTaste.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setMyTaste((prev) =>
                          prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 8),
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                        selected
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <button
                type="submit"
                disabled={savingTaste}
                className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                {savingTaste ? 'Saving...' : 'Save My Taste'}
              </button>
            </form>
          </section>
        </div>

        {/* Right: Group Listening Room + Tracklist + Recommendations */}
        <div className="xl:col-span-2 space-y-6">
          {activePlaylist ? (
            <section className="ma2-glass rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Headphones className="w-5 h-5 text-violet-500" />
                    <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {activePlaylist.title}
                    </h2>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Mood: {activePlaylist.mood} • Curated by {activePlaylist.creatorName}. Royalty-free built-in ambient synth + official licensed links.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleSyncToggle({
                        isListeningRoom: !activePlaylist.isListeningRoom,
                      })
                    }
                    className={`px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${
                      activePlaylist.isListeningRoom
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    {activePlaylist.isListeningRoom ? 'Synced Room ON' : 'Start Listening Room'}
                  </button>
                  {(activePlaylist.creatorUid === currentUser.uid || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => void deleteDoc(doc(db, 'playlists', activePlaylist.id))}
                      aria-label="Delete playlist"
                      className="p-2 rounded-xl border border-rose-500/30 text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Player Bar */}
              <div className="p-4 rounded-2xl border border-violet-500/30 bg-gradient-to-r from-violet-600/15 to-blue-600/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-[11px] font-mono uppercase text-violet-500">
                    {activePlaylist.isListeningRoom ? 'Group Synced Deck' : 'Personal Deck'}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {currentTrack ? `${currentTrack.title} — ${currentTrack.artist}` : 'No tracks yet'}
                  </p>
                  {currentTrack && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Soundscape: {SYNTH_PRESETS[currentTrack.synthPreset]?.label || 'Ambient'}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/60 dark:bg-black/30">
                    <Volume2 className="w-3.5 h-3.5 text-slate-500" />
                    <input
                      type="range"
                      min={0.05}
                      max={0.8}
                      step={0.05}
                      value={volume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      aria-label="Synth Volume"
                      className="w-20 accent-blue-600"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={!currentTrack}
                    onClick={() => {
                      if (activePlaylist.isListeningRoom) {
                        void handleSyncToggle({ isPlaying: !activePlaylist.isPlaying });
                      } else {
                        setLocalPlaying((p) => !p);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    {(activePlaylist.isListeningRoom ? activePlaylist.isPlaying : localPlaying) ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pause Synth
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Play Ambient
                      </>
                    )}
                  </button>

                  {activePlaylist.tracks.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleSyncToggle({
                          nowPlayingIndex:
                            (activePlaylist.nowPlayingIndex + 1) % activePlaylist.tracks.length,
                        })
                      }
                      aria-label="Next Track"
                      className="p-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 text-slate-700 dark:text-slate-200"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Add Track Form */}
              <form onSubmit={handleAddTrack} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <input
                  type="text"
                  value={trackTitle}
                  onChange={(e) => setTrackTitle(e.target.value)}
                  placeholder="Track title..."
                  required
                  className="sm:col-span-2 px-3 py-2 rounded-xl ma2-input text-xs"
                />
                <input
                  type="text"
                  value={trackArtist}
                  onChange={(e) => setTrackArtist(e.target.value)}
                  placeholder="Artist..."
                  className="px-3 py-2 rounded-xl ma2-input text-xs"
                />
                <select
                  value={trackService}
                  onChange={(e) => setTrackService(e.target.value as MusicTrack['service'])}
                  className="px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="ambient">Ambient Synth</option>
                  <option value="spotify">Spotify Link</option>
                  <option value="youtube_music">YouTube Music</option>
                  <option value="apple_music">Apple Music</option>
                </select>
                <select
                  value={trackPreset}
                  onChange={(e) => setTrackPreset(e.target.value as MusicTrack['synthPreset'])}
                  className="px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="lofi">Lo-Fi Pad</option>
                  <option value="synthwave">Synthwave</option>
                  <option value="rain">Midnight Pad</option>
                  <option value="cosmic">Cosmic Drift</option>
                  <option value="arcade">Arcade Pulse</option>
                </select>
                <input
                  type="url"
                  value={trackUrl}
                  onChange={(e) => setTrackUrl(e.target.value)}
                  placeholder="Official Spotify / YouTube / Apple Music link (optional)"
                  className="sm:col-span-4 px-3 py-2 rounded-xl ma2-input text-xs"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
                >
                  Add Track
                </button>
              </form>

              {/* Tracks List */}
              <div className="space-y-2">
                {activePlaylist.tracks.map((track, idx) => (
                  <div
                    key={track.id}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                      idx === activePlaylist.nowPlayingIndex % Math.max(1, activePlaylist.tracks.length)
                        ? 'border-blue-500/40 bg-blue-500/10'
                        : 'border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        void handleSyncToggle({ nowPlayingIndex: idx, isPlaying: true })
                      }
                      className="flex items-center gap-3 min-w-0 text-left flex-1"
                    >
                      <span className="font-mono text-xs text-slate-400 w-5">{idx + 1}.</span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {track.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {track.artist} • Added by {track.addedByName}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                        {track.service.replace('_', ' ')}
                      </span>
                      {track.externalUrl && (
                        <a
                          href={track.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10"
                          aria-label="Open licensed music service link"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <div className="ma2-glass rounded-3xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Create a shared playlist on the left to unlock the MA² Group Listening Room.
            </div>
          )}

          {/* Circle Music Recommendations & Favorites */}
          <section className="ma2-glass rounded-3xl p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Friends’ Favorite Tracks &amp; Recommendations
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {friends.map((friend) => (
                <div
                  key={friend.uid}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02] flex items-center gap-3"
                >
                  <MemberAvatar
                    src={friend.avatarUrl}
                    name={friend.displayName}
                    size="sm"
                    isOnline={friend.isOnline}
                    showPresence
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {friend.displayName}
                    </p>
                    <p className="text-xs text-violet-600 dark:text-violet-300 truncate">
                      {friend.favoriteTrack || 'No favorite track set yet'}
                    </p>
                    {friend.musicTaste && friend.musicTaste.length > 0 && (
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        {friend.musicTaste.join(' • ')}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
