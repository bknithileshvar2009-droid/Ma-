import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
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
  Archive,
  Ban,
  Camera,
  Check,
  CheckCheck,
  Copy,
  Edit3,
  FileText,
  Film,
  Flag,
  Forward,
  ImagePlus,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Paperclip,
  PhoneCall,
  Pin,
  PinOff,
  Reply,
  Search,
  Send,
  Settings,
  Shield,
  Smile,
  Square,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatClockTime,
  formatRelativeTime,
  handleFirestoreError,
  makeSafeId,
  toMillis,
} from '../lib/firebase';
import { uploadChatDocument, uploadPrivateMedia, uploadVoiceNote } from '../lib/media';
import { LiveCameraModal } from '../components/LiveCameraModal';
import type {
  AppNotification,
  ChatMessage,
  Conversation,
  ConversationMember,
  Profile,
} from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface MessagesViewProps {
  currentUser: Profile;
  friends: Profile[];
  conversations: Conversation[];
  notifications: AppNotification[];
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onStartCall?: (opts: {
    title: string;
    callType: 'voice' | 'video' | 'group';
    inviteeUids: string[];
  }) => Promise<void>;
}

const CHAT_REACTIONS = ['👍', '❤️', '🔥', '😂', '✨', '🎉', '🚀', '💜'];
const QUICK_EMOJIS = ['😊', '😂', '❤️', '👍', '🔥', '🎉', '🙏', '✨'];

export function MessagesView({
  currentUser,
  friends,
  conversations,
  notifications,
  activeConversationId,
  onSelectConversation,
  onStartCall,
}: MessagesViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [membersState, setMembersState] = useState<ConversationMember[]>([]);
  const [text, setText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'video' | 'audio' | 'document'>('none');
  const [mediaName, setMediaName] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);

  // Home chat tabs & search
  const [chatTab, setChatTab] = useState<'all' | 'unread' | 'friends' | 'groups' | 'archived'>('all');
  const [homeSearch, setHomeSearch] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [localArchivedIds, setLocalArchivedIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(`ma2_archived_chats_${currentUser.uid}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  // Voice recording
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Search & editing
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [reportingMsg, setReportingMsg] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState('');

  // Group settings modal
  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [groupAvatarDraft, setGroupAvatarDraft] = useState('');
  const [groupUploadingAvatar, setGroupUploadingAvatar] = useState(false);
  const [groupParticipantsDraft, setGroupParticipantsDraft] = useState<string[]>([]);
  const [groupAdminsDraft, setGroupAdminsDraft] = useState<string[]>([]);
  const [savingGroup, setSavingGroup] = useState(false);

  // New chat modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatMode, setNewChatMode] = useState<'direct' | 'group'>('direct');
  const [groupTitle, setGroupTitle] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [creatingChat, setCreatingChat] = useState(false);
  const [newChatError, setNewChatError] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const blockedSet = useMemo(() => new Set(currentUser.blockedUids || []), [currentUser.blockedUids]);
  const archivedSet = useMemo(
    () => new Set([...(currentUser.archivedConversationIds || []), ...localArchivedIds]),
    [currentUser.archivedConversationIds, localArchivedIds],
  );

  const friendMap = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const f of friends) map.set(f.uid, f);
    return map;
  }, [friends]);

  const unreadBySender = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notifications) {
      if (!n.read && n.type === 'message') {
        map.set(n.senderUid, (map.get(n.senderUid) || 0) + 1);
      }
    }
    return map;
  }, [notifications]);

  const getConversationDisplay = (conv: Conversation) => {
    if (conv.type === 'group') {
      return {
        title: conv.title,
        subtitle: `${conv.participantIds.length} members`,
        avatarUrl: conv.avatarUrl || '',
        otherId: '',
        isBlocked: false,
        isOnline: conv.participantIds.some(
          (id) => id !== currentUser.uid && friendMap.get(id)?.isOnline,
        ),
      };
    }
    const otherId = conv.participantIds.find((id) => id !== currentUser.uid) || currentUser.uid;
    const other = friendMap.get(otherId);
    return {
      title: other?.displayName || conv.title,
      subtitle: blockedSet.has(otherId)
        ? 'Blocked'
        : other
          ? other.isOnline
            ? 'Online'
            : 'Offline'
          : 'Member',
      avatarUrl: other?.avatarUrl || '',
      otherId,
      isBlocked: blockedSet.has(otherId),
      isOnline: Boolean(other?.isOnline) && !blockedSet.has(otherId),
    };
  };

  const sortedConversations = useMemo(() => {
    const q = homeSearch.trim().toLowerCase();
    const list = [...conversations].sort(
      (a, b) => toMillis(b.lastMessageAt || b.updatedAt) - toMillis(a.lastMessageAt || a.updatedAt),
    );
    return list.filter((conv) => {
      const isArchived = archivedSet.has(conv.id);
      const info = getConversationDisplay(conv);
      const unreadCount =
        conv.type === 'direct' && info.otherId ? unreadBySender.get(info.otherId) || 0 : 0;

      if (q) {
        const matchesSearch =
          info.title.toLowerCase().includes(q) ||
          (conv.lastMessageText || '').toLowerCase().includes(q);
        if (!matchesSearch) return false;
      }

      if (chatTab === 'archived') return isArchived;
      if (isArchived) return false; // hide archived from other tabs

      if (chatTab === 'unread') return unreadCount > 0;
      if (chatTab === 'friends') return conv.type === 'direct';
      if (chatTab === 'groups') return conv.type === 'group';
      return true; // 'all'
    });
  }, [conversations, archivedSet, chatTab, homeSearch, unreadBySender, friendMap, blockedSet]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId],
  );

  // Clean up timers and active voice recorder on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // Support Android/browser back button returning from conversation to chat list
  useEffect(() => {
    if (!activeConversationId) return;
    const stateKey = { ma2ChatConv: activeConversationId };
    try {
      if ((window.history.state as { ma2ChatConv?: string } | null)?.ma2ChatConv !== activeConversationId) {
        window.history.pushState(stateKey, '');
      }
    } catch {
      // ignore history errors inside sandboxed iframes
    }
    const handlePop = () => {
      onSelectConversation(null);
    };
    window.addEventListener('popstate', handlePop);
    return () => {
      window.removeEventListener('popstate', handlePop);
    };
  }, [activeConversationId, onSelectConversation]);

  // Clear unread message notifications for the active conversation
  useEffect(() => {
    if (!activeConversation) return;
    const otherIds = new Set(
      activeConversation.participantIds.filter((id) => id !== currentUser.uid),
    );
    const toMarkRead = notifications.filter(
      (n) => !n.read && n.type === 'message' && otherIds.has(n.senderUid),
    );
    if (toMarkRead.length === 0) return;
    const batch = writeBatch(db);
    toMarkRead.slice(0, 25).forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { read: true });
    });
    void batch.commit().catch(() => {});
  }, [activeConversation, notifications, currentUser.uid]);

  // Subscribe to messages & member typing/read state
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      setMembersState([]);
      return;
    }

    const msgPath = `conversations/${activeConversationId}/messages`;
    const msgQuery = query(collection(db, msgPath), orderBy('createdAt', 'asc'), limit(200));
    const unsubMessages = onSnapshot(
      msgQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }));
        setMessages(list);
        const memberRef = doc(db, 'conversations', activeConversationId, 'members', currentUser.uid);
        void getDoc(memberRef)
          .then((memberSnap) => {
            if (memberSnap.exists()) {
              return updateDoc(memberRef, {
                displayName: currentUser.displayName,
                isTyping: false,
                typingAt: serverTimestamp(),
                lastReadAt: serverTimestamp(),
              });
            }
            return setDoc(memberRef, {
              uid: currentUser.uid,
              displayName: currentUser.displayName,
              isTyping: false,
              typingAt: serverTimestamp(),
              lastReadAt: serverTimestamp(),
              joinedAt: serverTimestamp(),
            });
          })
          .catch(() => {});
      },
      (err) => {
        setError(err instanceof Error ? err.message : 'Unable to load conversation messages.');
      },
    );

    const memPath = `conversations/${activeConversationId}/members`;
    const unsubMembers = onSnapshot(
      collection(db, memPath),
      (snap) => {
        setMembersState(snap.docs.map((d) => d.data() as ConversationMember));
      },
      () => {},
    );

    return () => {
      unsubMessages();
      unsubMembers();
    };
  }, [activeConversationId, currentUser.uid, currentUser.displayName]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeConversationId, searchQuery]);

  const updateTypingState = (isTyping: boolean) => {
    if (!activeConversationId) return;
    void updateDoc(doc(db, 'conversations', activeConversationId, 'members', currentUser.uid), {
      isTyping,
      typingAt: serverTimestamp(),
      displayName: currentUser.displayName,
    }).catch(() => {});
  };

  const handleTextChange = (val: string) => {
    setText(val);
    if (!activeConversationId) return;
    updateTypingState(Boolean(val.trim()));
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    if (val.trim()) {
      typingTimerRef.current = window.setTimeout(() => {
        updateTypingState(false);
      }, 3000);
    }
  };

  const uploadStagedChatFile = async (file: File, kind: 'image' | 'video' | 'audio' | 'document') => {
    setError('');
    setUploadingMedia(true);
    try {
      if (kind === 'document') {
        const uploadedDoc = await uploadChatDocument(file, currentUser.uid);
        setMediaUrl(uploadedDoc.url);
        setMediaType('document');
        setMediaName(uploadedDoc.fileName);
      } else {
        const uploaded = await uploadPrivateMedia(file, 'chat', currentUser.uid);
        setMediaUrl(uploaded.url);
        setMediaType(uploaded.mediaType);
        setMediaName(file.name.slice(0, 160));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach media.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handlePickMedia = async (e: React.ChangeEvent<HTMLInputElement>, kind: 'image' | 'video' | 'document') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadStagedChatFile(file, kind);
  };

  const toggleVoiceRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      setRecordSeconds(0);
      return;
    }

    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size < 200) return;
        setUploadingMedia(true);
        try {
          const url = await uploadVoiceNote(blob, currentUser.uid);
          setMediaUrl(url);
          setMediaType('audio');
          setMediaName('Voice Message.webm');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Voice upload failed.');
        } finally {
          setUploadingMedia(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission is required for voice messages.');
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConversation) return;
    const cleanText = text.trim();
    if (!cleanText && !mediaUrl) {
      // If text and media are empty, trigger voice record toggle!
      void toggleVoiceRecording();
      return;
    }

    const activeInfo = getConversationDisplay(activeConversation);
    if (activeConversation.type === 'direct' && activeInfo.isBlocked) {
      setError('Unblock this member to send direct messages.');
      return;
    }

    setSending(true);
    setError('');
    try {
      const msgId = makeSafeId('msg');
      const now = serverTimestamp();
      const resolvedType = mediaUrl ? mediaType : 'none';
      const legacyImageUrl = resolvedType === 'image' ? mediaUrl : '';
      const cleanDocName = (mediaName || 'Document').slice(0, 160);
      const fallbackSummary =
        resolvedType === 'audio'
          ? 'Sent a voice message'
          : resolvedType === 'video'
            ? 'Shared a video'
            : resolvedType === 'image'
              ? 'Shared an image'
              : resolvedType === 'document'
                ? `Shared file: ${cleanDocName}`
                : 'New message';

      const buildBatch = (useCompatDocument: boolean) => {
        const b = writeBatch(db);
        const msgPayload: Record<string, unknown> = {
          conversationId: activeConversation.id,
          senderId: currentUser.uid,
          senderName: currentUser.displayName,
          text:
            useCompatDocument && resolvedType === 'document'
              ? (cleanText ? `${cleanText}\n📎 ${cleanDocName}` : `📎 ${cleanDocName}`).slice(0, 2000)
              : cleanText,
          imageUrl: legacyImageUrl,
          mediaType: useCompatDocument && resolvedType === 'document' ? 'none' : resolvedType,
          mediaUrl: mediaUrl || '',
          replyToId: replyTarget?.id || '',
          replyToPreview: replyTarget
            ? (replyTarget.text || 'Media attachment').slice(0, 180)
            : '',
          replyToSender: replyTarget?.senderName || '',
          reactions: {},
          deleted: false,
          createdAt: now,
          updatedAt: now,
        };
        if (!useCompatDocument && resolvedType === 'document') {
          msgPayload.mediaName = cleanDocName;
        }

        b.set(doc(db, 'conversations', activeConversation.id, 'messages', msgId), msgPayload);

        b.update(doc(db, 'conversations', activeConversation.id), {
          lastMessageText: (cleanText || fallbackSummary).slice(0, 400),
          lastMessageSenderId: currentUser.uid,
          lastMessageAt: now,
          updatedAt: now,
        });

        const ownMemberRef = doc(db, 'conversations', activeConversation.id, 'members', currentUser.uid);
        if (membersState.some((m) => m.uid === currentUser.uid)) {
          b.update(ownMemberRef, {
            displayName: currentUser.displayName,
            isTyping: false,
            typingAt: now,
            lastReadAt: now,
          });
        } else {
          b.set(ownMemberRef, {
            uid: currentUser.uid,
            displayName: currentUser.displayName,
            isTyping: false,
            typingAt: now,
            lastReadAt: now,
            joinedAt: now,
          });
        }
        return b;
      };

      try {
        await buildBatch(false).commit();
      } catch (commitErr) {
        if (resolvedType === 'document') {
          await buildBatch(true).commit();
        } else {
          throw commitErr;
        }
      }

      const recipients = activeConversation.participantIds.filter((id) => id !== currentUser.uid);
      for (const recipientUid of recipients) {
        const recipientProfile = friendMap.get(recipientUid);
        if (recipientProfile && recipientProfile.notifyMessages === false) continue;
        if (recipientProfile?.blockedUids?.includes(currentUser.uid)) continue;
        void addDoc(collection(db, 'notifications'), {
          recipientUid,
          senderUid: currentUser.uid,
          type: 'message',
          title:
            activeConversation.type === 'group'
              ? `${currentUser.displayName} in ${activeConversation.title}`
              : `New message from ${currentUser.displayName}`,
          body: (cleanText || fallbackSummary).slice(0, 200),
          linkTab: 'messages',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      setText('');
      setMediaUrl('');
      setMediaType('none');
      setMediaName('');
      setReplyTarget(null);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `conversations/${activeConversation.id}/messages`,
      );
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (msg: ChatMessage, emoji: string) => {
    if (!activeConversation || msg.deleted) return;
    const reactions = { ...(msg.reactions || {}) };
    const users = new Set(reactions[emoji] || []);
    if (users.has(currentUser.uid)) {
      users.delete(currentUser.uid);
    } else {
      users.add(currentUser.uid);
    }
    if (users.size === 0) {
      delete reactions[emoji];
    } else {
      reactions[emoji] = Array.from(users);
    }

    try {
      await updateDoc(doc(db, 'conversations', activeConversation.id, 'messages', msg.id), {
        reactions,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `conversations/${activeConversation.id}/messages/${msg.id}`,
      );
    }
  };

  const handleSaveEdit = async (msg: ChatMessage) => {
    if (!activeConversation || msg.senderId !== currentUser.uid) return;
    const clean = editDraft.trim().slice(0, 2000);
    if (!clean) return;
    try {
      await updateDoc(doc(db, 'conversations', activeConversation.id, 'messages', msg.id), {
        text: clean,
        editedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setEditingMsgId(null);
      setEditDraft('');
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `conversations/${activeConversation.id}/messages/${msg.id}`,
      );
    }
  };

  const handlePinToggle = async (msg: ChatMessage) => {
    if (!activeConversation || msg.deleted) return;
    const alreadyPinned = activeConversation.pinnedMessageId === msg.id;
    try {
      await updateDoc(doc(db, 'conversations', activeConversation.id), {
        pinnedMessageId: alreadyPinned ? '' : msg.id,
        pinnedMessageText: alreadyPinned
          ? ''
          : `${msg.senderName}: ${msg.text || 'Media attachment'}`.slice(0, 380),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `conversations/${activeConversation.id}`);
    }
  };

  const handleDeleteOwnMessage = async (msg: ChatMessage) => {
    if (!activeConversation || msg.senderId !== currentUser.uid) return;
    const payload: Record<string, unknown> = {
      deleted: true,
      text: 'This message was deleted.',
      imageUrl: '',
      mediaType: 'none',
      mediaUrl: '',
      updatedAt: serverTimestamp(),
    };
    if (msg.mediaName) {
      payload.mediaName = '';
    }
    try {
      await updateDoc(doc(db, 'conversations', activeConversation.id, 'messages', msg.id), payload);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `conversations/${activeConversation.id}/messages/${msg.id}`,
      );
    }
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    const content = msg.text || msg.mediaName || '';
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msg.id);
      window.setTimeout(() => {
        setCopiedMsgId((curr) => (curr === msg.id ? null : curr));
      }, 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleForwardTo = async (targetConv: Conversation) => {
    if (!forwardingMsg) return;
    const msgId = makeSafeId('msg');
    const now = serverTimestamp();
    const resolvedType =
      forwardingMsg.mediaType || (forwardingMsg.imageUrl ? 'image' : 'none');
    const resolvedUrl = forwardingMsg.mediaUrl || forwardingMsg.imageUrl || '';

    const buildForwardBatch = (useCompatDoc: boolean) => {
      const b = writeBatch(db);
      const payload: Record<string, unknown> = {
        conversationId: targetConv.id,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        text: forwardingMsg.text,
        imageUrl: resolvedType === 'image' ? resolvedUrl : '',
        mediaType: useCompatDoc && resolvedType === 'document' ? 'none' : resolvedType,
        mediaUrl: resolvedUrl,
        replyToId: '',
        replyToPreview: '',
        replyToSender: '',
        forwardedFrom: forwardingMsg.senderName,
        reactions: {},
        deleted: false,
        createdAt: now,
        updatedAt: now,
      };
      if (!useCompatDoc && resolvedType === 'document' && forwardingMsg.mediaName) {
        payload.mediaName = forwardingMsg.mediaName.slice(0, 160);
      }
      b.set(doc(db, 'conversations', targetConv.id, 'messages', msgId), payload);
      b.update(doc(db, 'conversations', targetConv.id), {
        lastMessageText: (forwardingMsg.text || 'Forwarded media').slice(0, 400),
        lastMessageSenderId: currentUser.uid,
        lastMessageAt: now,
        updatedAt: now,
      });
      return b;
    };

    try {
      try {
        await buildForwardBatch(false).commit();
      } catch (commitErr) {
        if (resolvedType === 'document') {
          await buildForwardBatch(true).commit();
        } else {
          throw commitErr;
        }
      }
      setForwardingMsg(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${targetConv.id}/messages`);
    }
  };

  const toggleArchiveConversation = async (convId: string) => {
    const merged = Array.from(archivedSet);
    const next = merged.includes(convId)
      ? merged.filter((id) => id !== convId)
      : [...merged, convId].slice(0, 200);
    setLocalArchivedIds(next);
    try {
      window.localStorage.setItem(`ma2_archived_chats_${currentUser.uid}`, JSON.stringify(next));
    } catch {
      // ignore storage quota issues
    }
    try {
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        archivedConversationIds: next,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Keep local archived state even if Firestore rules have not been redeployed yet
    }
  };

  const toggleBlockMember = async (targetUid: string) => {
    if (!targetUid || targetUid === currentUser.uid) return;
    const current = currentUser.blockedUids || [];
    const next = current.includes(targetUid)
      ? current.filter((id) => id !== targetUid)
      : [...current, targetUid].slice(0, 100);
    try {
      await updateDoc(doc(db, 'profiles', currentUser.uid), {
        blockedUids: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${currentUser.uid}`);
    }
  };

  const openGroupSettings = () => {
    if (!activeConversation) return;
    setGroupTitleDraft(activeConversation.title);
    setGroupAvatarDraft(activeConversation.avatarUrl || '');
    setGroupParticipantsDraft(activeConversation.participantIds);
    setGroupAdminsDraft(
      activeConversation.adminIds && activeConversation.adminIds.length > 0
        ? activeConversation.adminIds
        : [activeConversation.createdBy],
    );
    setGroupSettingsOpen(true);
  };

  const handleGroupAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGroupUploadingAvatar(true);
    try {
      const uploaded = await uploadPrivateMedia(file, 'avatars', currentUser.uid);
      if (uploaded.mediaType === 'image') {
        setGroupAvatarDraft(uploaded.url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Group icon upload failed.');
    } finally {
      setGroupUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSaveGroupSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversation) return;
    setSavingGroup(true);
    try {
      const nextParticipants = Array.from(
        new Set([activeConversation.createdBy, ...groupParticipantsDraft]),
      );
      const nextAdmins = Array.from(
        new Set([
          activeConversation.createdBy,
          ...groupAdminsDraft.filter((id) => nextParticipants.includes(id)),
        ]),
      );
      await updateDoc(doc(db, 'conversations', activeConversation.id), {
        title: groupTitleDraft.trim().slice(0, 80) || activeConversation.title,
        avatarUrl: groupAvatarDraft,
        participantIds: nextParticipants,
        adminIds: nextAdmins,
        updatedAt: serverTimestamp(),
      });
      setGroupSettingsOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `conversations/${activeConversation.id}`);
    } finally {
      setSavingGroup(false);
    }
  };

  const handleCreateConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUids.length === 0) return;
    setNewChatError('');

    if (newChatMode === 'direct' && selectedUids.length === 1) {
      const targetUid = selectedUids[0];
      const existing = conversations.find(
        (c) =>
          c.type === 'direct' &&
          c.participantIds.length === 2 &&
          c.participantIds.includes(currentUser.uid) &&
          c.participantIds.includes(targetUid),
      );
      if (existing) {
        onSelectConversation(existing.id);
        setNewChatOpen(false);
        setSelectedUids([]);
        return;
      }
    }

    setCreatingChat(true);
    const participantIds = Array.from(new Set([currentUser.uid, ...selectedUids]));
    const firstFriend = friendMap.get(selectedUids[0]);
    const title =
      newChatMode === 'group'
        ? groupTitle.trim() || 'MA² Group Chat'
        : firstFriend?.displayName || 'Direct Chat';

    const convId = makeSafeId('conv');
    const now = serverTimestamp();

    try {
      await setDoc(doc(db, 'conversations', convId), {
        type: newChatMode,
        title: title.slice(0, 80),
        avatarUrl: '',
        createdBy: currentUser.uid,
        participantIds,
        adminIds: [currentUser.uid],
        lastMessageText: '',
        lastMessageSenderId: '',
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      });

      const memberBatch = writeBatch(db);
      for (const uid of participantIds) {
        const p = uid === currentUser.uid ? currentUser : friendMap.get(uid);
        memberBatch.set(doc(db, 'conversations', convId, 'members', uid), {
          uid,
          displayName: p?.displayName || 'Member',
          isTyping: false,
          typingAt: now,
          lastReadAt: now,
          joinedAt: now,
        });
      }
      await memberBatch.commit();

      setNewChatOpen(false);
      setGroupTitle('');
      setSelectedUids([]);
      onSelectConversation(convId);
    } catch (err) {
      setNewChatError(
        err instanceof Error ? err.message : 'Unable to open conversation. Please try again.',
      );
    } finally {
      setCreatingChat(false);
    }
  };

  const activeTypingMembers = membersState.filter(
    (m) => m.uid !== currentUser.uid && m.isTyping && Date.now() - toMillis(m.typingAt) < 8000,
  );

  const otherReadTimes = membersState
    .filter((m) => m.uid !== currentUser.uid)
    .map((m) => toMillis(m.lastReadAt));
  const latestOtherRead = otherReadTimes.length > 0 ? Math.max(...otherReadTimes) : 0;

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (blockedSet.has(m.senderId)) return false;
      if (!q) return true;
      return (
        m.text.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q)
      );
    });
  }, [messages, blockedSet, searchQuery]);

  const isGroupAdmin = Boolean(
    activeConversation &&
      activeConversation.type === 'group' &&
      (activeConversation.createdBy === currentUser.uid ||
        activeConversation.adminIds?.includes(currentUser.uid) ||
        currentUser.role === 'admin'),
  );

  // Group messages by date for date separators
  const messagesWithDates = useMemo(() => {
    const result: Array<{ type: 'date' | 'message'; dateStr?: string; message?: ChatMessage }> = [];
    let lastDateStr = '';

    for (const msg of visibleMessages) {
      const millis = toMillis(msg.createdAt);
      const d = millis > 0 ? new Date(millis) : new Date();
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);

      let dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      if (d.toDateString() === today.toDateString()) {
        dateStr = 'Today';
      } else if (d.toDateString() === yesterday.toDateString()) {
        dateStr = 'Yesterday';
      }

      if (dateStr !== lastDateStr) {
        result.push({ type: 'date', dateStr });
        lastDateStr = dateStr;
      }
      result.push({ type: 'message', message: msg });
    }
    return result;
  }, [visibleMessages]);

  return (
    <div className="ma2-glass rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[620px] lg:h-[calc(100vh-135px)]">
      {/* Left Chat Home & Conversation List */}
      <div
        className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-white/10 flex flex-col ${
          activeConversationId ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {/* Top Header */}
        <div className="p-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 bg-white/40 dark:bg-black/20">
          <div className="flex items-center gap-3">
            <MemberAvatar
              src={currentUser.avatarUrl}
              name={currentUser.displayName}
              size="sm"
              isOnline
              showPresence
            />
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                MA² Chats
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Direct &amp; group messaging</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setNewChatOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors shadow-lg shadow-blue-600/25"
          >
            <MessageSquarePlus className="w-4 h-4" />
            New
          </button>
        </div>

        {/* Real-time Conversation Search */}
        <div className="px-3 pt-2.5 pb-1 bg-slate-100/50 dark:bg-black/10">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={homeSearch}
              onChange={(e) => setHomeSearch(e.target.value)}
              placeholder="Search chats or friends..."
              className="w-full pl-8 pr-8 py-2 rounded-xl ma2-input text-xs focus:outline-none focus:border-blue-500"
            />
            {homeSearch && (
              <button
                type="button"
                onClick={() => setHomeSearch('')}
                aria-label="Clear chat search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs: All, Unread, Friends, Groups, Archived */}
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/10 flex items-center gap-1 overflow-x-auto no-scrollbar bg-slate-100/50 dark:bg-black/10">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'unread', label: 'Unread' },
              { id: 'friends', label: 'Friends' },
              { id: 'groups', label: 'Groups' },
              { id: 'archived', label: 'Archived' },
            ] as const
          ).map((t) => {
            const active = chatTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setChatTab(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-white/50 dark:bg-white/5'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Conversations Stream */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/60 dark:divide-white/5">
          {sortedConversations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-900 dark:text-white">No chats found</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {chatTab === 'archived'
                  ? 'No archived conversations.'
                  : 'Start a direct message or group chat with anyone on MA².'}
              </p>
            </div>
          ) : (
            sortedConversations.map((conv) => {
              const info = getConversationDisplay(conv);
              const selected = conv.id === activeConversationId;
              const unreadCount =
                conv.type === 'direct' && info.otherId
                  ? unreadBySender.get(info.otherId) || 0
                  : 0;
              const isArchived = archivedSet.has(conv.id);

              return (
                <div
                  key={conv.id}
                  className={`w-full group flex items-center transition-colors ${
                    selected
                      ? 'bg-blue-600/15 dark:bg-blue-600/20'
                      : 'hover:bg-slate-100/80 dark:hover:bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="flex-1 p-3.5 text-left flex items-center gap-3 min-w-0"
                  >
                    {conv.type === 'group' ? (
                      info.avatarUrl ? (
                        <MemberAvatar src={info.avatarUrl} name={info.title} size="md" />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-violet-600/20 border border-violet-500/30 flex items-center justify-center shrink-0 text-violet-600 dark:text-violet-300">
                          <Users className="w-5 h-5" />
                        </div>
                      )
                    ) : (
                      <MemberAvatar
                        src={info.avatarUrl}
                        name={info.title}
                        size="md"
                        isOnline={info.isOnline}
                        showPresence
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {info.title}
                        </p>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                          {formatRelativeTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {info.isBlocked ? 'Member blocked' : conv.lastMessageText || info.subtitle}
                        </p>
                        {unreadCount > 0 && !selected && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white font-mono text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                            {unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleArchiveConversation(conv.id)}
                    title={isArchived ? 'Unarchive chat' : 'Archive chat'}
                    className="p-2 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400 hover:text-slate-900 dark:hover:text-white mr-2"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Conversation Screen */}
      <div
        className={`lg:col-span-8 flex flex-col min-h-0 bg-white/30 dark:bg-black/30 ${
          activeConversationId ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {!activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <div className="w-16 h-16 rounded-2xl border border-blue-500/30 bg-blue-600/10 flex items-center justify-center text-blue-500 shadow-xl">
              <MessageSquarePlus className="w-8 h-8" />
            </div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              MA² Messaging Studio
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              Select a conversation to start messaging, sharing media, voice notes, documents, and secure real-time calls.
            </p>
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 bg-white/85 dark:bg-[#080C17]/90 backdrop-blur-md">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectConversation(null)}
                  className="lg:hidden px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-slate-200"
                >
                  Back
                </button>
                {(() => {
                  const info = getConversationDisplay(activeConversation);
                  return (
                    <>
                      <MemberAvatar
                        src={info.avatarUrl}
                        name={info.title}
                        size="sm"
                        isOnline={info.isOnline}
                        showPresence={activeConversation.type === 'direct'}
                      />
                      <div className="min-w-0">
                        <p className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                          {info.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {activeTypingMembers.length > 0
                            ? `${activeTypingMembers.map((m) => m.displayName.split(' ')[0]).join(', ')} typing...`
                            : info.subtitle}
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onStartCall && (() => {
                  const info = getConversationDisplay(activeConversation);
                  const invitees = activeConversation.participantIds.filter(
                    (id) => id !== currentUser.uid,
                  );
                  if (invitees.length === 0 || info.isBlocked) return null;
                  const callTitle =
                    activeConversation.type === 'group'
                      ? activeConversation.title
                      : `${currentUser.displayName.split(' ')[0]} & ${info.title.split(' ')[0]}`;
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void onStartCall({
                            title: callTitle,
                            callType: 'voice',
                            inviteeUids: invitees,
                          })
                        }
                        title="Voice Call"
                        aria-label="Voice Call"
                        className="p-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 transition-colors"
                      >
                        <PhoneCall className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onStartCall({
                            title: callTitle,
                            callType: activeConversation.type === 'group' ? 'group' : 'video',
                            inviteeUids: invitees,
                          })
                        }
                        title="Video Call"
                        aria-label="Video Call"
                        className="p-2 rounded-xl border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 transition-colors"
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </>
                  );
                })()}

                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen((v) => !v);
                    if (searchOpen) setSearchQuery('');
                  }}
                  aria-label="Search messages"
                  className={`p-2 rounded-xl border transition-colors ${
                    searchOpen
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setHeaderMenuOpen((v) => !v)}
                    aria-label="More options"
                    className="p-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {headerMenuOpen && (
                    <div
                      className="absolute right-0 mt-2 w-48 rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0E1526] shadow-xl p-1.5 z-50 space-y-1"
                      onClick={() => setHeaderMenuOpen(false)}
                    >
                      {activeConversation.type === 'direct' && (() => {
                        const info = getConversationDisplay(activeConversation);
                        if (!info.otherId || info.otherId === currentUser.uid) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => void toggleBlockMember(info.otherId)}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-left"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            {info.isBlocked ? 'Unblock user' : 'Block user'}
                          </button>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => void toggleArchiveConversation(activeConversation.id)}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 text-left"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        {archivedSet.has(activeConversation.id) ? 'Unarchive chat' : 'Archive chat'}
                      </button>

                      {isGroupAdmin && (
                        <button
                          type="button"
                          onClick={openGroupSettings}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 text-left"
                        >
                          <Settings className="w-3.5 h-3.5" />
                          Group Settings
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Message Search Bar */}
            {searchOpen && (
              <div className="px-4 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-black/40 flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search in conversation..."
                  className="flex-1 bg-transparent text-xs text-slate-900 dark:text-white focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {/* Pinned Message Banner */}
            {activeConversation.pinnedMessageText && (
              <div className="px-4 py-2 border-b border-blue-500/30 bg-blue-600/10 flex items-center justify-between gap-2 text-xs text-blue-800 dark:text-blue-200">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                  <span className="truncate">{activeConversation.pinnedMessageText}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void updateDoc(doc(db, 'conversations', activeConversation.id), {
                      pinnedMessageId: '',
                      pinnedMessageText: '',
                      updatedAt: serverTimestamp(),
                    })
                  }
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
                  aria-label="Unpin banner"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Messages Stream with Date Separators */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messagesWithDates.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-12">
                  {searchQuery
                    ? 'No messages match your search.'
                    : 'No messages yet. Send a message to start conversation.'}
                </p>
              ) : (
                messagesWithDates.map((item, idx) => {
                  if (item.type === 'date') {
                    return (
                      <div key={`date_${idx}`} className="flex justify-center my-3">
                        <span className="px-3 py-1 rounded-full bg-slate-200/70 dark:bg-white/10 font-mono text-[10px] text-slate-600 dark:text-slate-300 shadow-sm">
                          {item.dateStr}
                        </span>
                      </div>
                    );
                  }

                  const msg = item.message!;
                  const mine = msg.senderId === currentUser.uid;
                  const seen =
                    mine &&
                    latestOtherRead >= toMillis(msg.createdAt) &&
                    toMillis(msg.createdAt) > 0;
                  const effectiveType = msg.mediaType || (msg.imageUrl ? 'image' : 'none');
                  const effectiveUrl = msg.mediaUrl || msg.imageUrl || '';
                  const isPinned = activeConversation.pinnedMessageId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[72%] rounded-2xl px-4 py-2.5 space-y-1.5 border shadow-sm ${
                          mine
                            ? 'bg-blue-600/15 dark:bg-blue-600/25 border-blue-500/40 text-slate-900 dark:text-white rounded-br-xs'
                            : 'bg-white/90 dark:bg-white/[0.05] border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 rounded-bl-xs'
                        }`}
                      >
                        {!mine && activeConversation.type === 'group' && (
                          <p className="text-[11px] font-bold text-blue-600 dark:text-blue-300">
                            {msg.senderName}
                          </p>
                        )}

                        {msg.forwardedFrom && !msg.deleted && (
                          <p className="text-[10px] font-mono text-violet-600 dark:text-violet-300 flex items-center gap-1">
                            <Forward className="w-3 h-3" />
                            Forwarded from {msg.forwardedFrom}
                          </p>
                        )}

                        {msg.replyToId && !msg.deleted && (
                          <div className="rounded-xl bg-slate-100/90 dark:bg-black/40 border border-slate-200 dark:border-white/10 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                            <p className="font-semibold text-blue-600 dark:text-blue-300">
                              {msg.replyToSender}
                            </p>
                            <p className="truncate">{msg.replyToPreview}</p>
                          </div>
                        )}

                        {effectiveUrl && !msg.deleted && (
                          <>
                            {effectiveType === 'image' && (
                              <button
                                type="button"
                                onClick={() => setPreviewImage(effectiveUrl)}
                                className="block rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 max-w-xs"
                              >
                                <img
                                  src={effectiveUrl}
                                  alt="Attachment"
                                  referrerPolicy="no-referrer"
                                  className="max-h-60 w-auto object-cover"
                                />
                              </button>
                            )}
                            {effectiveType === 'video' && (
                              <video
                                src={effectiveUrl}
                                controls
                                className="max-h-64 rounded-xl border border-slate-200 dark:border-white/10 w-full max-w-xs bg-black"
                              />
                            )}
                            {effectiveType === 'audio' && (
                              <audio src={effectiveUrl} controls className="max-w-full h-9" />
                            )}
                            {(effectiveType === 'document' || (effectiveType === 'none' && Boolean(effectiveUrl))) &&
                              /^(https?:|data:|blob:)/i.test(effectiveUrl) && (
                              <a
                                href={effectiveUrl}
                                target={effectiveUrl.startsWith('data:') ? undefined : '_blank'}
                                download={effectiveUrl.startsWith('data:') ? (msg.mediaName || 'document') : undefined}
                                rel="noopener noreferrer"
                                className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-100 dark:bg-black/35 border border-slate-200 dark:border-white/10 text-xs font-medium text-blue-600 dark:text-blue-300 hover:underline"
                              >
                                <FileText className="w-5 h-5 shrink-0" />
                                <span className="truncate">
                                  {msg.mediaName ||
                                    (msg.text.includes('📎 ')
                                      ? msg.text.split('📎 ').pop()
                                      : 'Shared Document')}
                                </span>
                              </a>
                            )}
                          </>
                        )}

                        {editingMsgId === msg.id ? (
                          <div className="space-y-2 pt-1">
                            <input
                              type="text"
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              maxLength={2000}
                              className="w-full px-3 py-1.5 rounded-lg ma2-input text-xs focus:outline-none focus:border-blue-500"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="text-[11px] text-slate-500"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(msg)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px]"
                              >
                                <Check className="w-3 h-3" />
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          msg.text && (
                            <p
                              className={`text-sm leading-relaxed break-words ${
                                msg.deleted ? 'italic text-slate-400' : ''
                              }`}
                            >
                              {msg.text}
                            </p>
                          )
                        )}

                        {/* Reactions */}
                        {!msg.deleted &&
                          msg.reactions &&
                          Object.keys(msg.reactions).length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {Object.entries(msg.reactions).map(([emoji, uids]) => {
                                const reacted = uids.includes(currentUser.uid);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => void handleToggleReaction(msg, emoji)}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-mono tabular-nums ${
                                      reacted
                                        ? 'bg-blue-600/20 border-blue-500/40 text-blue-700 dark:text-blue-200'
                                        : 'bg-slate-100/70 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    <span>{emoji}</span>
                                    <span>{uids.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                        {/* Message Metadata & Quick Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          <div className="flex items-center gap-1">
                            {!msg.deleted &&
                              CHAT_REACTIONS.slice(0, 4).map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => void handleToggleReaction(msg, emoji)}
                                  className="hover:scale-125 transition-transform px-0.5"
                                  title={`React ${emoji}`}
                                >
                                  {emoji}
                                </button>
                              ))}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {msg.editedAt && !msg.deleted && <span>(edited)</span>}
                            <span className="tabular-nums">{formatClockTime(msg.createdAt)}</span>
                            {mine && !msg.deleted && (
                              <span className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-300">
                                <CheckCheck className="w-3 h-3" />
                                {seen ? 'Seen' : 'Sent'}
                              </span>
                            )}
                            {!msg.deleted && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(msg)}
                                  aria-label="Copy message"
                                  title={copiedMsgId === msg.id ? 'Copied!' : 'Copy'}
                                  className={
                                    copiedMsgId === msg.id
                                      ? 'text-emerald-500'
                                      : 'hover:text-slate-900 dark:hover:text-white'
                                  }
                                >
                                  {copiedMsgId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setReplyTarget(msg)}
                                  aria-label="Reply"
                                  className="hover:text-slate-900 dark:hover:text-white"
                                >
                                  <Reply className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setForwardingMsg(msg)}
                                  aria-label="Forward"
                                  className="hover:text-slate-900 dark:hover:text-white"
                                >
                                  <Forward className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handlePinToggle(msg)}
                                  aria-label={isPinned ? 'Unpin' : 'Pin'}
                                  className={
                                    isPinned
                                      ? 'text-blue-600 dark:text-blue-300'
                                      : 'hover:text-slate-900 dark:hover:text-white'
                                  }
                                >
                                  {isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
                                </button>
                              </>
                            )}
                            {mine && !msg.deleted && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(msg.id);
                                    setEditDraft(msg.text);
                                  }}
                                  aria-label="Edit message"
                                  className="hover:text-slate-900 dark:hover:text-white"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteOwnMessage(msg)}
                                  aria-label="Delete message"
                                  className="hover:text-rose-500"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                            {!mine && !msg.deleted && (
                              <button
                                type="button"
                                onClick={() => setReportingMsg(msg)}
                                aria-label="Report message"
                                className="hover:text-rose-500"
                              >
                                <Flag className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Reply / Media Staging Bar */}
            {(replyTarget || mediaUrl || error || recording) && (
              <div className="px-4 py-2 border-t border-slate-200 dark:border-white/10 bg-slate-100/90 dark:bg-black/50 backdrop-blur-md space-y-2">
                {error && <p className="text-xs text-rose-600 dark:text-rose-300">{error}</p>}
                {recording && (
                  <div className="flex items-center justify-between gap-2 text-xs text-rose-500 animate-pulse font-mono">
                    <span>🔴 Recording voice message ({recordSeconds}s)... Speak clearly.</span>
                    <button
                      type="button"
                      onClick={() => void toggleVoiceRecording()}
                      className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px]"
                    >
                      Stop &amp; Send
                    </button>
                  </div>
                )}
                {replyTarget && (
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="truncate">
                      Replying to <strong>{replyTarget.senderName}</strong>:{' '}
                      {replyTarget.text || 'Media attachment'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTarget(null)}
                      className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {mediaUrl && (
                  <div className="flex items-center gap-3">
                    {mediaType === 'image' && (
                      <img
                        src={mediaUrl}
                        alt="Staged"
                        className="w-12 h-12 rounded-lg object-cover border border-slate-300 dark:border-white/15"
                      />
                    )}
                    {mediaType === 'video' && (
                      <div className="w-12 h-12 rounded-lg bg-slate-900 text-blue-400 flex items-center justify-center">
                        <Film className="w-5 h-5" />
                      </div>
                    )}
                    {mediaType === 'audio' && (
                      <audio src={mediaUrl} controls className="h-8 max-w-[220px]" />
                    )}
                    {mediaType === 'document' && (
                      <div className="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-300 font-medium">
                        <FileText className="w-5 h-5" />
                        <span className="truncate">{mediaName || 'Document'}</span>
                      </div>
                    )}
                    <span className="text-xs text-slate-600 dark:text-slate-300 capitalize">
                      {mediaType} ready
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrl('');
                        setMediaType('none');
                        setMediaName('');
                      }}
                      className="text-xs text-rose-600 dark:text-rose-300 ml-auto"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Emoji Picker Popup */}
            {emojiPickerOpen && (
              <div className="px-4 py-2 border-t border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0B101D]/95 flex flex-wrap gap-2">
                {QUICK_EMOJIS.map((emo) => (
                  <button
                    key={emo}
                    type="button"
                    onClick={() => {
                      setText((t) => t + emo);
                      setEmojiPickerOpen(false);
                    }}
                    className="w-9 h-9 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-blue-600/20 text-base flex items-center justify-center transition-colors"
                  >
                    {emo}
                  </button>
                ))}
              </div>
            )}

            {/* Advanced Message Composer */}
            <form
              onSubmit={handleSendMessage}
              className="p-3.5 border-t border-slate-200 dark:border-white/10 flex items-center gap-2 bg-white/85 dark:bg-[#080C17]/90 backdrop-blur-md"
            >
              <button
                type="button"
                onClick={() => setEmojiPickerOpen((v) => !v)}
                title="Insert emoji"
                className="min-w-[40px] min-h-[40px] rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-300 shrink-0 transition-colors"
              >
                <Smile className="w-4 h-4 text-amber-500" />
              </button>

              <label
                title="Attach photo or video"
                className="min-w-[40px] min-h-[40px] rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-300 cursor-pointer shrink-0 transition-colors"
              >
                <ImagePlus className="w-4 h-4 text-blue-500" />
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={(e) => handlePickMedia(e, 'image')}
                  disabled={uploadingMedia}
                  className="hidden"
                />
              </label>

              <label
                title="Attach document or file"
                className="min-w-[40px] min-h-[40px] rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-300 cursor-pointer shrink-0 transition-colors"
              >
                <Paperclip className="w-4 h-4 text-violet-500" />
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
                  onChange={(e) => handlePickMedia(e, 'document')}
                  disabled={uploadingMedia}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                disabled={uploadingMedia}
                title="Live camera snap"
                className="min-w-[40px] min-h-[40px] rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-300 shrink-0 transition-colors disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
              </button>

              <textarea
                rows={1}
                value={text}
                onChange={(e) => handleTextChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) {
                    e.preventDefault();
                    if (text.trim() || mediaUrl) {
                      void handleSendMessage();
                    }
                  }
                }}
                placeholder={
                  recording
                    ? `Recording voice note (${recordSeconds}s)...`
                    : uploadingMedia
                      ? 'Preparing attachment...'
                      : 'Type a message...'
                }
                maxLength={2000}
                className="flex-1 px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500 resize-none max-h-28 leading-snug"
              />

              <button
                type={text.trim() || mediaUrl ? 'submit' : 'button'}
                onClick={text.trim() || mediaUrl ? undefined : () => void toggleVoiceRecording()}
                disabled={uploadingMedia}
                className={`min-w-[42px] min-h-[42px] px-4 rounded-xl text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors ${
                  text.trim() || mediaUrl
                    ? 'bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-600/30'
                    : recording
                      ? 'bg-rose-600 hover:bg-rose-500 animate-pulse'
                      : 'bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/25'
                }`}
              >
                {text.trim() || mediaUrl ? (
                  <Send className="w-4 h-4" />
                ) : recording ? (
                  <Square className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            </form>
          </>
        )}
      </div>

      {/* New Chat Modal */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setNewChatOpen(false)}
        >
          <form
            onSubmit={handleCreateConversation}
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-3xl p-6 max-w-md w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                New Conversation
              </h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
              <button
                type="button"
                onClick={() => {
                  setNewChatMode('direct');
                  setSelectedUids((prev) => prev.slice(0, 1));
                }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold ${
                  newChatMode === 'direct'
                    ? 'bg-blue-600 text-white shadow'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Direct Message
              </button>
              <button
                type="button"
                onClick={() => setNewChatMode('group')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold ${
                  newChatMode === 'group'
                    ? 'bg-blue-600 text-white shadow'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Group Circle
              </button>
            </div>

            {newChatMode === 'group' && (
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Group Circle Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="Weekend Vanguard"
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            )}

            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              <p className="text-xs text-slate-500 dark:text-slate-400">Select people to chat with:</p>
              {friends
                .filter((f) => f.uid !== currentUser.uid)
                .map((f) => {
                  const checked = selectedUids.includes(f.uid);
                  return (
                    <button
                      key={f.uid}
                      type="button"
                      onClick={() => {
                        if (newChatMode === 'direct') {
                          setSelectedUids([f.uid]);
                        } else {
                          setSelectedUids((prev) =>
                            prev.includes(f.uid)
                              ? prev.filter((id) => id !== f.uid)
                              : [...prev, f.uid],
                          );
                        }
                      }}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-left transition-colors ${
                        checked
                          ? 'bg-blue-600/20 border-blue-500/40 text-slate-900 dark:text-white'
                          : 'bg-slate-100/70 dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <MemberAvatar src={f.avatarUrl} name={f.displayName} size="xs" />
                        <span className="text-sm font-medium">{f.displayName}</span>
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        @{f.username}
                      </span>
                    </button>
                  );
                })}
            </div>

            {newChatError && (
              <p className="text-xs px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-500">
                {newChatError}
              </p>
            )}

            <button
              type="submit"
              disabled={creatingChat || selectedUids.length === 0}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-semibold shadow-lg shadow-blue-600/30"
            >
              {creatingChat ? 'Opening Conversation...' : 'Open Conversation'}
            </button>
          </form>
        </div>
      )}

      {/* Group Settings Modal */}
      {groupSettingsOpen && activeConversation && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setGroupSettingsOpen(false)}
        >
          <form
            onSubmit={handleSaveGroupSettings}
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-3xl p-6 max-w-md w-full space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Group Settings
              </h3>
              <button
                type="button"
                onClick={() => setGroupSettingsOpen(false)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="relative">
                <MemberAvatar
                  src={groupAvatarDraft}
                  name={groupTitleDraft || activeConversation.title}
                  size="lg"
                />
                <label className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center cursor-pointer border-2 border-white dark:border-slate-950">
                  <Camera className="w-3.5 h-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleGroupAvatarUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="flex-1">
                <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Group Circle Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={groupTitleDraft}
                  onChange={(e) => setGroupTitleDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl ma2-input text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Members &amp; Group Admins
              </p>
              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {friends.map((f) => {
                  const isCreator = f.uid === activeConversation.createdBy;
                  const inGroup = groupParticipantsDraft.includes(f.uid);
                  const isGrpAdmin = groupAdminsDraft.includes(f.uid);
                  return (
                    <div
                      key={f.uid}
                      className="flex items-center justify-between p-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-white/[0.02]"
                    >
                      <button
                        type="button"
                        disabled={isCreator}
                        onClick={() =>
                          setGroupParticipantsDraft((prev) =>
                            prev.includes(f.uid)
                              ? prev.filter((id) => id !== f.uid)
                              : [...prev, f.uid],
                          )
                        }
                        className="flex items-center gap-2 text-left min-w-0"
                      >
                        <MemberAvatar src={f.avatarUrl} name={f.displayName} size="xs" />
                        <span className="text-xs font-medium text-slate-900 dark:text-white truncate">
                          {f.displayName} {isCreator && '(Creator)'}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {inGroup && !isCreator && (
                          <button
                            type="button"
                            onClick={() =>
                              setGroupAdminsDraft((prev) =>
                                prev.includes(f.uid)
                                  ? prev.filter((id) => id !== f.uid)
                                  : [...prev, f.uid],
                              )
                            }
                            className={`px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 ${
                              isGrpAdmin
                                ? 'bg-violet-600 text-white'
                                : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <Shield className="w-3 h-3" />
                            Admin
                          </button>
                        )}
                        <span
                          className={`text-[11px] font-mono ${
                            inGroup ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                          }`}
                        >
                          {inGroup ? 'In' : 'Out'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingGroup || groupUploadingAvatar}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-lg shadow-blue-600/30"
            >
              {groupUploadingAvatar ? 'Uploading Icon...' : savingGroup ? 'Saving...' : 'Save Group'}
            </button>
          </form>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardingMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setForwardingMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-3xl p-6 max-w-sm w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Forward Message
              </h3>
              <button
                type="button"
                onClick={() => setForwardingMsg(null)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              &ldquo;{forwardingMsg.text || 'Media attachment'}&rdquo;
            </p>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {conversations.map((conv) => {
                const info = getConversationDisplay(conv);
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => void handleForwardTo(conv)}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-blue-600/15 text-left"
                  >
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {info.title}
                    </span>
                    <Forward className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Report Message Modal */}
      {reportingMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setReportingMsg(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!reportingMsg || reportReason.trim().length < 3) return;
              try {
                await addDoc(collection(db, 'reports'), {
                  reporterId: currentUser.uid,
                  reporterName: currentUser.displayName,
                  targetType: 'message',
                  targetId: reportingMsg.id,
                  reason: reportReason.trim().slice(0, 500),
                  status: 'open',
                  reviewedBy: '',
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                setReportingMsg(null);
                setReportReason('');
              } catch (err) {
                handleFirestoreError(err, OperationType.CREATE, 'reports');
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="ma2-glass rounded-2xl p-6 max-w-md w-full space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Report Message
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Send this message reference to the circle administrator for review.
            </p>
            <textarea
              rows={3}
              required
              minLength={3}
              maxLength={500}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain the issue..."
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-medium text-white shadow"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <img
            src={previewImage}
            alt="Full size attachment"
            className="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}

      <LiveCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => void uploadStagedChatFile(file, 'image')}
        title="MA² Chat Live Camera"
      />
    </div>
  );
}
