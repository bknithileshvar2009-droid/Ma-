import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BookOpen,
  DoorOpen,
  Film,
  Gamepad2,
  ImagePlus,
  Images,
  Lock,
  Mic,
  Pin,
  Plus,
  Send,
  Settings,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatClockTime,
  handleFirestoreError,
  makeSafeId,
} from '../lib/firebase';
import { uploadPrivateMedia, uploadVoiceNote } from '../lib/media';
import type { CircleRoom, PlatformSettings, Profile, RoomCategory, RoomMessage } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface RoomsViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  rooms: CircleRoom[];
  settings: PlatformSettings | null;
}

const ROOM_CATEGORY_META: Record<RoomCategory, { label: string; icon: typeof DoorOpen }> = {
  general: { label: 'General Room', icon: DoorOpen },
  study: { label: 'Study Room', icon: BookOpen },
  entertainment: { label: 'Entertainment', icon: Film },
  gaming: { label: 'Gaming Room', icon: Gamepad2 },
  memories: { label: 'Memories Room', icon: Images },
  private: { label: 'Private Room', icon: Lock },
};

const QUICK_REACTIONS = ['👍', '❤️', '🔥', '😂'];

export function RoomsView({
  currentUser,
  isAdmin,
  friends,
  rooms,
  settings,
}: RoomsViewProps) {
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [text, setText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'audio'>('none');
  const [sending, setSending] = useState(false);

  // Voice recording
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Create room modal
  const [createOpen, setCreateOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [category, setCategory] = useState<RoomCategory>('general');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);

  // Manage permissions modal
  const [manageOpen, setManageOpen] = useState(false);

  const visibleRooms = useMemo(() => {
    return rooms.filter(
      (r) =>
        !r.isPrivate ||
        r.memberIds.includes(currentUser.uid) ||
        r.creatorId === currentUser.uid ||
        isAdmin,
    );
  }, [rooms, currentUser.uid, isAdmin]);

  const activeRoom = useMemo(
    () => visibleRooms.find((r) => r.id === selectedRoomId) || visibleRooms[0] || null,
    [visibleRooms, selectedRoomId],
  );

  const isRoomManager = Boolean(
    activeRoom &&
      (isAdmin ||
        activeRoom.creatorId === currentUser.uid ||
        activeRoom.adminIds.includes(currentUser.uid)),
  );
  const canCreateRoom = isAdmin || settings?.allowRoomsCreation !== false;

  useEffect(() => {
    if (!activeRoom) {
      setMessages([]);
      return;
    }
    const path = `rooms/${activeRoom.id}/messages`;
    const unsub = onSnapshot(
      query(collection(db, path), orderBy('createdAt', 'asc'), limit(120)),
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RoomMessage, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
    return unsub;
  }, [activeRoom?.id]);

  const seedDefaultRooms = async () => {
    const defaults: Array<{ name: string; category: RoomCategory; description: string }> = [
      { name: 'General Lounge', category: 'general', description: 'Everyday banter and circle check-ins.' },
      { name: 'Study Hall', category: 'study', description: 'Focus sprints, notes, and homework help.' },
      { name: 'Entertainment Hub', category: 'entertainment', description: 'Movies, music drops, and memes.' },
      { name: 'Gaming Arena', category: 'gaming', description: 'Squad matches, trivia, and scores.' },
      { name: 'Memories Vault', category: 'memories', description: 'Throwbacks and inside-joke highlights.' },
    ];
    const batch = writeBatch(db);
    const now = serverTimestamp();
    const allMemberIds = friends.map((f) => f.uid);
    for (const def of defaults) {
      const id = `room_${def.category}`;
      batch.set(doc(db, 'rooms', id), {
        name: def.name,
        category: def.category,
        description: def.description,
        isPrivate: false,
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        adminIds: [currentUser.uid],
        memberIds: Array.from(new Set([currentUser.uid, ...allMemberIds])).slice(0, 100),
        allowMemberPosts: true,
        pinnedMessageText: '',
        createdAt: now,
        updatedAt: now,
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'rooms');
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    const roomId = makeSafeId('room');
    const now = serverTimestamp();
    try {
      await setDoc(doc(db, 'rooms', roomId), {
        name: roomName.trim().slice(0, 60),
        category,
        description: description.trim().slice(0, 240),
        isPrivate,
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        adminIds: [currentUser.uid],
        memberIds: [currentUser.uid],
        allowMemberPosts: true,
        pinnedMessageText: '',
        createdAt: now,
        updatedAt: now,
      });
      setRoomName('');
      setDescription('');
      setIsPrivate(false);
      setCreateOpen(false);
      setSelectedRoomId(roomId);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}`);
    }
  };

  const handleJoinRoom = async (room: CircleRoom) => {
    if (room.memberIds.includes(currentUser.uid)) return;
    try {
      await updateDoc(doc(db, 'rooms', room.id), {
        memberIds: [...room.memberIds, currentUser.uid].slice(0, 100),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${room.id}`);
    }
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const uploaded = await uploadPrivateMedia(file, 'rooms', currentUser.uid);
      if (uploaded.mediaType === 'image') {
        setMediaUrl(uploaded.url);
        setMediaType('image');
      }
    } catch {
      // Ignore invalid image
    } finally {
      e.target.value = '';
    }
  };

  const toggleVoiceRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) {
          const url = await uploadVoiceNote(blob, currentUser.uid);
          setMediaUrl(url);
          setMediaType('audio');
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      // Microphone permission declined
    }
  };

  const handleSendRoomMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;
    if (!activeRoom.allowMemberPosts && !isRoomManager) return;
    const clean = text.trim();
    if (!clean && mediaType === 'none') return;

    setSending(true);
    const msgId = makeSafeId('rmsg');
    const now = serverTimestamp();
    try {
      await setDoc(doc(db, 'rooms', activeRoom.id, 'messages', msgId), {
        roomId: activeRoom.id,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        text: clean.slice(0, 2000),
        mediaType,
        mediaUrl,
        pinned: false,
        reactions: {},
        deleted: false,
        createdAt: now,
        updatedAt: now,
      });
      setText('');
      setMediaUrl('');
      setMediaType('none');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rooms/${activeRoom.id}/messages`);
    } finally {
      setSending(false);
    }
  };

  const toggleReaction = async (msg: RoomMessage, emoji: string) => {
    if (!activeRoom) return;
    const next = { ...(msg.reactions || {}) };
    const set = new Set(next[emoji] || []);
    if (set.has(currentUser.uid)) set.delete(currentUser.uid);
    else set.add(currentUser.uid);
    if (set.size === 0) delete next[emoji];
    else next[emoji] = Array.from(set);

    await updateDoc(doc(db, 'rooms', activeRoom.id, 'messages', msg.id), {
      reactions: next,
      updatedAt: serverTimestamp(),
    });
  };

  const pinRoomMessage = async (msg: RoomMessage) => {
    if (!activeRoom || !isRoomManager) return;
    await updateDoc(doc(db, 'rooms', activeRoom.id), {
      pinnedMessageText: (msg.text || 'Pinned media').slice(0, 400),
      updatedAt: serverTimestamp(),
    });
  };

  const toggleMemberAccess = async (uid: string) => {
    if (!activeRoom || !isRoomManager || uid === activeRoom.creatorId) return;
    const exists = activeRoom.memberIds.includes(uid);
    const nextMembers = exists
      ? activeRoom.memberIds.filter((id) => id !== uid)
      : [...activeRoom.memberIds, uid];
    await updateDoc(doc(db, 'rooms', activeRoom.id), {
      memberIds: nextMembers,
      updatedAt: serverTimestamp(),
    });
  };

  const toggleMemberPostsPermission = async () => {
    if (!activeRoom || !isRoomManager) return;
    await updateDoc(doc(db, 'rooms', activeRoom.id), {
      allowMemberPosts: !activeRoom.allowMemberPosts,
      updatedAt: serverTimestamp(),
    });
  };

  const deleteRoom = async (room: CircleRoom) => {
    if (!isAdmin && room.creatorId !== currentUser.uid) return;
    await deleteDoc(doc(db, 'rooms', room.id));
    setSelectedRoomId(null);
    setManageOpen(false);
  };

  return (
    <div className="ma2-glass rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[580px] lg:h-[calc(100vh-140px)]">
      {/* Left Room Directory */}
      <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-white/10 flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              NOVA Rooms
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Topic & private friend spaces
            </p>
          </div>
          {canCreateRoom && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              New Room
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {visibleRooms.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <DoorOpen className="w-8 h-8 text-blue-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">No rooms yet</p>
              <button
                type="button"
                onClick={() => void seedDefaultRooms()}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium"
              >
                Create Default Circle Rooms
              </button>
            </div>
          ) : (
            visibleRooms.map((room) => {
              const MetaIcon = ROOM_CATEGORY_META[room.category]?.icon || DoorOpen;
              const selected = activeRoom?.id === room.id;
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => setSelectedRoomId(room.id)}
                  className={`w-full p-3 rounded-2xl text-left flex items-center gap-3 border transition-colors ${
                    selected
                      ? 'bg-blue-600/15 border-blue-500/40'
                      : 'border-transparent hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                    <MetaIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {room.name}
                      </p>
                      {room.isPrivate && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {ROOM_CATEGORY_META[room.category]?.label} · {room.memberIds.length} members
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Room */}
      <div className="lg:col-span-8 flex flex-col min-h-0">
        {!activeRoom ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
            <DoorOpen className="w-10 h-10 text-blue-500" />
            <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Select or Create a Room
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Join General, Study, Entertainment, Gaming, Memories, or Private friend rooms.
            </p>
          </div>
        ) : (
          <>
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {activeRoom.name}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeRoom.description || ROOM_CATEGORY_META[activeRoom.category]?.label}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!activeRoom.memberIds.includes(currentUser.uid) && !activeRoom.isPrivate && (
                  <button
                    type="button"
                    onClick={() => void handleJoinRoom(activeRoom)}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-medium"
                  >
                    Join Room
                  </button>
                )}
                {isRoomManager && (
                  <button
                    type="button"
                    onClick={() => setManageOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Manage
                  </button>
                )}
              </div>
            </div>

            {activeRoom.pinnedMessageText && (
              <div className="px-4 py-2 bg-blue-600/10 border-b border-blue-500/20 flex items-center justify-between gap-2 text-xs text-blue-700 dark:text-blue-200">
                <span className="flex items-center gap-1.5 truncate">
                  <Pin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{activeRoom.pinnedMessageText}</span>
                </span>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((msg) => {
                const mine = msg.senderId === currentUser.uid;
                return (
                  <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] sm:max-w-[72%] rounded-2xl px-4 py-2.5 space-y-1.5 border ${
                        mine
                          ? 'bg-blue-600/15 border-blue-500/35 text-slate-900 dark:text-white'
                          : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {!mine && (
                        <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-300">
                          {msg.senderName}
                        </p>
                      )}
                      {msg.mediaType === 'image' && msg.mediaUrl && (
                        <img src={msg.mediaUrl} alt="Room attachment" className="max-h-56 rounded-xl" />
                      )}
                      {msg.mediaType === 'audio' && msg.mediaUrl && (
                        <audio src={msg.mediaUrl} controls className="max-w-full h-9" />
                      )}
                      {msg.text && <p className="text-sm leading-relaxed break-words">{msg.text}</p>}

                      <div className="flex items-center justify-between gap-3 pt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-1">
                          {QUICK_REACTIONS.map((e) => {
                            const count = msg.reactions?.[e]?.length || 0;
                            return (
                              <button
                                key={e}
                                type="button"
                                onClick={() => void toggleReaction(msg, e)}
                                className="hover:scale-110 transition-transform"
                              >
                                {e}
                                {count > 0 ? count : ''}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-2">
                          <span>{formatClockTime(msg.createdAt)}</span>
                          {isRoomManager && (
                            <button
                              type="button"
                              onClick={() => void pinRoomMessage(msg)}
                              aria-label="Pin message"
                              className="hover:text-blue-500"
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {mediaUrl && (
              <div className="px-4 py-2 border-t border-slate-200 dark:border-white/10 flex items-center justify-between text-xs">
                <span>{mediaType === 'audio' ? 'Voice note ready' : 'Image ready'}</span>
                <button
                  type="button"
                  onClick={() => {
                    setMediaUrl('');
                    setMediaType('none');
                  }}
                  className="text-rose-500"
                >
                  Remove
                </button>
              </div>
            )}

            <form
              onSubmit={handleSendRoomMessage}
              className="p-3.5 border-t border-slate-200 dark:border-white/10 flex items-center gap-2"
            >
              <label className="min-w-[38px] min-h-[38px] rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shrink-0">
                <ImagePlus className="w-4 h-4" />
                <input type="file" accept="image/*" onChange={handlePickImage} className="hidden" />
              </label>

              <button
                type="button"
                onClick={() => void toggleVoiceRecording()}
                aria-label={recording ? 'Stop voice note' : 'Record voice note'}
                className={`min-w-[38px] min-h-[38px] rounded-xl border flex items-center justify-center shrink-0 ${
                  recording
                    ? 'bg-rose-600 border-rose-500 text-white animate-pulse'
                    : 'border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                }`}
              >
                {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-4 h-4" />}
              </button>

              <input
                type="text"
                disabled={!activeRoom.allowMemberPosts && !isRoomManager}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  !activeRoom.allowMemberPosts && !isRoomManager
                    ? 'Only room admins can post right now'
                    : `Message ${activeRoom.name}...`
                }
                className="flex-1 px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={sending || (!text.trim() && mediaType === 'none')}
                className="min-w-[42px] min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </div>

      {/* Create Room Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreateRoom}
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-3xl p-6 max-w-md w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Create NOVA Room
              </h3>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              maxLength={60}
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="Room name (e.g. Exam Cram / Movie Night)"
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as RoomCategory)}
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
            >
              {Object.entries(ROOM_CATEGORY_META).map(([id, meta]) => (
                <option key={id} value={id}>
                  {meta.label}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Room description..."
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm resize-none"
            />
            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
              <span>Private invite-only room</span>
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="accent-blue-500 w-4 h-4"
              />
            </label>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white text-sm font-medium">
              Create Room
            </button>
          </form>
        </div>
      )}

      {/* Room Permissions Modal */}
      {manageOpen && activeRoom && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setManageOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-3xl p-6 max-w-md w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Manage {activeRoom.name}
              </h3>
              <button type="button" onClick={() => setManageOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 p-3 rounded-xl border border-slate-200 dark:border-white/10">
              <span>Allow all room members to post messages</span>
              <input
                type="checkbox"
                checked={activeRoom.allowMemberPosts}
                onChange={() => void toggleMemberPostsPermission()}
                className="accent-blue-500 w-4 h-4"
              />
            </label>

            <div className="space-y-2 max-h-56 overflow-y-auto">
              <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                Members ({activeRoom.memberIds.length})
              </p>
              {friends.map((f) => {
                const inRoom = activeRoom.memberIds.includes(f.uid);
                const isCreator = f.uid === activeRoom.creatorId;
                return (
                  <div
                    key={f.uid}
                    className="flex items-center justify-between p-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <MemberAvatar src={f.avatarUrl} name={f.displayName} size="xs" />
                      <span className="text-slate-900 dark:text-white">{f.displayName}</span>
                    </span>
                    {isCreator ? (
                      <span className="font-mono text-blue-500">Creator</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void toggleMemberAccess(f.uid)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                          inRoom ? 'bg-rose-500/15 text-rose-500' : 'bg-blue-600/20 text-blue-500'
                        }`}
                      >
                        {inRoom ? 'Remove' : 'Add'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {(isAdmin || activeRoom.creatorId === currentUser.uid) && (
              <button
                type="button"
                onClick={() => void deleteRoom(activeRoom)}
                className="w-full py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Room
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
