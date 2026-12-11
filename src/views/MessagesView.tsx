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
  ArrowLeft,
  Ban,
  Camera,
  Check,
  CheckCheck,
  Copy,
  Edit3,
  FileText,
  Flag,
  Forward,
  ImagePlus,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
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

const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥'];
const QUICK_EMOJIS = ['😊', '😂', '❤️', '👍', '🔥', '🎉', '🙏', '✨', '😍', '🤝', '👌', '💯'];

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
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [contextMenuMsg, setContextMenuMsg] = useState<ChatMessage | null>(null);
  const [mobileViewport, setMobileViewport] = useState<{
    height: number;
    offsetTop: number;
  } | null>(null);
  const [messageLimit, setMessageLimit] = useState(100);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);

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

  const feedRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const didInitialScrollRef = useRef(false);
  const isNearBottomRef = useRef(true);
  const pendingScrollAdjustRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(
    null,
  );
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const discardVoiceRef = useRef(false);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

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
    const lastSeenLabel = other?.lastActiveAt
      ? `Last seen ${formatRelativeTime(other.lastActiveAt)}`
      : 'Offline';
    return {
      title: other?.displayName || conv.title,
      subtitle: blockedSet.has(otherId)
        ? 'Blocked'
        : other
          ? other.isOnline
            ? 'Online'
            : lastSeenLabel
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
      if (isArchived) return false;

      if (chatTab === 'unread') return unreadCount > 0;
      if (chatTab === 'friends') return conv.type === 'direct';
      if (chatTab === 'groups') return conv.type === 'group';
      return true;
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
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // Lock mobile conversation strictly to visualViewport so keyboard never pushes header off-screen or clips composer
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (window.innerWidth < 768 && activeConversationId) {
        if (vv) {
          setMobileViewport({
            height: Math.round(vv.height),
            offsetTop: Math.max(0, Math.round(vv.offsetTop)),
          });
        } else {
          setMobileViewport({ height: window.innerHeight, offsetTop: 0 });
        }
      } else {
        setMobileViewport(null);
      }
    };
    syncViewport();
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, [activeConversationId]);

  // Reset per-conversation scroll & overlay state when switching chats
  useEffect(() => {
    setContextMenuMsg(null);
    setHeaderMenuOpen(false);
    setAttachMenuOpen(false);
    setEmojiPickerOpen(false);
    setMessageLimit(100);
    setHasMoreMessages(false);
    didInitialScrollRef.current = false;
    isNearBottomRef.current = true;
    pendingScrollAdjustRef.current = null;
  }, [activeConversationId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenuMsg(null);
        setHeaderMenuOpen(false);
        setAttachMenuOpen(false);
        setEmojiPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Auto-grow message composer textarea cleanly (1–5 lines)
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [text]);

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

  // Subscribe to newest N messages (descending query reversed to chronological) + member state
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      setMembersState([]);
      setHasMoreMessages(false);
      return;
    }

    const msgPath = `conversations/${activeConversationId}/messages`;
    const msgQuery = query(
      collection(db, msgPath),
      orderBy('createdAt', 'desc'),
      limit(messageLimit),
    );
    const unsubMessages = onSnapshot(
      msgQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .reverse();
        setMessages(list);
        setHasMoreMessages(snap.docs.length >= messageLimit);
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
  }, [activeConversationId, messageLimit, currentUser.uid, currentUser.displayName]);

  // Smart scroll: instant bottom on open, preserve scroll when loading older messages, smooth on new arrival near bottom
  useEffect(() => {
    const el = feedRef.current;
    if (!el || searchQuery.trim()) return;

    if (pendingScrollAdjustRef.current) {
      const { prevScrollHeight, prevScrollTop } = pendingScrollAdjustRef.current;
      pendingScrollAdjustRef.current = null;
      const delta = el.scrollHeight - prevScrollHeight;
      el.scrollTop = prevScrollTop + Math.max(0, delta);
      return;
    }

    if (!didInitialScrollRef.current) {
      if (messages.length > 0) {
        didInitialScrollRef.current = true;
        el.scrollTop = el.scrollHeight;
      }
      return;
    }

    const lastMsg = messages[messages.length - 1];
    const isOwnLatest = lastMsg?.senderId === currentUser.uid;
    if (isNearBottomRef.current || isOwnLatest) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, activeConversationId, searchQuery, currentUser.uid]);

  // Keep latest message visible when Android/iOS keyboard opens if user was already near bottom
  useEffect(() => {
    const el = feedRef.current;
    if (!el || !mobileViewport || !isNearBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [mobileViewport?.height]);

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

  const cancelVoiceRecording = () => {
    discardVoiceRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setRecording(false);
    if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    setRecordSeconds(0);
  };

  const toggleVoiceRecording = async () => {
    if (recording && recorderRef.current) {
      discardVoiceRef.current = false;
      recorderRef.current.stop();
      setRecording(false);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      setRecordSeconds(0);
      return;
    }

    setError('');
    discardVoiceRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (discardVoiceRef.current) {
          discardVoiceRef.current = false;
          chunksRef.current = [];
          return;
        }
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
      // Keep local archived state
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

  const startLongPress = (msg: ChatMessage, e: React.TouchEvent) => {
    if (msg.deleted) return;
    const touch = e.touches[0];
    touchStartPosRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      setContextMenuMsg(msg);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(15);
        } catch {
          // ignore
        }
      }
    }, 420);
  };

  const handleLongPressMove = (e: React.TouchEvent) => {
    const start = touchStartPosRef.current;
    const touch = e.touches[0];
    if (!start || !touch) {
      cancelLongPress();
      return;
    }
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 8) {
      cancelLongPress();
    }
  };

  const cancelLongPress = () => {
    touchStartPosRef.current = null;
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleLoadOlderMessages = () => {
    const el = feedRef.current;
    if (el) {
      pendingScrollAdjustRef.current = {
        prevScrollHeight: el.scrollHeight,
        prevScrollTop: el.scrollTop,
      };
    }
    setMessageLimit((prev) => prev + 100);
  };

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };

  const formatRecordTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const hasComposerContent = Boolean(text.trim() || mediaUrl);
  const activeDisplay = activeConversation ? getConversationDisplay(activeConversation) : null;

  return (
    <div className="h-full w-full max-w-full flex overflow-hidden bg-white dark:bg-[#111B21] relative">
      {/* Hidden native file pickers triggered by compact Attachment menu */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={(e) => void handlePickMedia(e, 'image')}
        className="hidden"
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.json,application/pdf"
        onChange={(e) => void handlePickMedia(e, 'document')}
        className="hidden"
      />

      {/* LEFT PANE: WhatsApp-Style Chat List */}
      <section
        aria-label="Conversations"
        className={`w-full md:w-[340px] lg:w-[380px] xl:w-[410px] shrink-0 flex flex-col min-h-0 bg-white dark:bg-[#111B21] md:border-r border-black/[0.08] dark:border-white/[0.07] relative ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Desktop Chat List Header (Mobile already shows compact MA² header in ChatAppShell) */}
        <div className="hidden md:flex h-14 px-4 items-center justify-between gap-2 shrink-0 border-b border-black/[0.06] dark:border-white/[0.06]">
          <h2 className="font-display text-xl font-bold tracking-tight text-[#111B21] dark:text-[#E9EDEF]">
            Chats
          </h2>
          <button
            type="button"
            onClick={() => setNewChatOpen(true)}
            title="New conversation"
            aria-label="New conversation"
            className="w-9 h-9 rounded-full hover:bg-black/5 dark:hover:bg-white/[0.08] text-[#54656F] dark:text-[#AEBAC1] flex items-center justify-center transition-colors"
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>
        </div>

        {/* Search Bar */}
        <div className="px-3 pt-2.5 pb-2 shrink-0">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[#54656F] dark:text-[#8696A0] absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={homeSearch}
              onChange={(e) => setHomeSearch(e.target.value)}
              placeholder="Search or start a new chat"
              className="w-full pl-10 pr-9 py-2 rounded-xl bg-[#F0F2F5] dark:bg-[#202C33] text-[13.5px] text-[#111B21] dark:text-[#E9EDEF] placeholder:text-[#667781] dark:placeholder:text-[#8696A0] focus:outline-none focus:ring-1 focus:ring-[#00A884]/60 transition-shadow"
            />
            {homeSearch && (
              <button
                type="button"
                onClick={() => setHomeSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 p-1 text-[#667781] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Row: All, Unread, Groups, Archived */}
        <div className="px-3 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 border-b border-black/[0.06] dark:border-white/[0.06]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'unread', label: 'Unread' },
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
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#D9FDD3] dark:bg-[#0A332C] text-[#008069] dark:text-[#00A884]'
                    : 'bg-[#F0F2F5] dark:bg-[#202C33] text-[#54656F] dark:text-[#8696A0] hover:bg-black/[0.07] dark:hover:bg-[#2A3942]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto">
          {sortedConversations.length === 0 ? (
            <div className="px-6 py-14 text-center space-y-2">
              <p className="text-sm font-medium text-[#111B21] dark:text-[#E9EDEF]">
                {chatTab === 'archived'
                  ? 'No archived chats'
                  : chatTab === 'unread'
                    ? 'All caught up'
                    : 'No conversations yet'}
              </p>
              <p className="text-xs text-[#667781] dark:text-[#8696A0] max-w-[240px] mx-auto">
                {chatTab === 'archived'
                  ? 'Archived conversations will appear here.'
                  : 'Tap the new message button to start chatting.'}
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
              const isLastFromSelf = conv.lastMessageSenderId === currentUser.uid;

              return (
                <div
                  key={conv.id}
                  className={`group flex items-center transition-colors ${
                    selected
                      ? 'bg-[#F0F2F5] dark:bg-[#2A3942]'
                      : 'hover:bg-[#F5F6F6] dark:hover:bg-[#202C33]/80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="flex-1 px-3.5 py-2.5 text-left flex items-center gap-3 min-w-0 min-h-[68px]"
                  >
                    {conv.type === 'group' ? (
                      info.avatarUrl ? (
                        <MemberAvatar src={info.avatarUrl} name={info.title} size="md" />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-[#00A884]/15 flex items-center justify-center shrink-0 text-[#008069] dark:text-[#00A884]">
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

                    <div className="min-w-0 flex-1 border-b border-black/[0.06] dark:border-white/[0.06] py-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[15px] font-medium text-[#111B21] dark:text-[#E9EDEF] truncate">
                          {info.title}
                        </p>
                        <span
                          className={`text-[11px] shrink-0 tabular-nums ${
                            unreadCount > 0 && !selected
                              ? 'text-[#008069] dark:text-[#00A884] font-semibold'
                              : 'text-[#667781] dark:text-[#8696A0]'
                          }`}
                        >
                          {formatRelativeTime(conv.lastMessageAt)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[13px] text-[#667781] dark:text-[#8696A0] truncate flex items-center gap-1 min-w-0">
                          {isLastFromSelf && !info.isBlocked && (
                            <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB] shrink-0" />
                          )}
                          <span className="truncate">
                            {info.isBlocked ? 'Contact blocked' : conv.lastMessageText || info.subtitle}
                          </span>
                        </p>
                        {unreadCount > 0 && !selected && (
                          <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#00A884] text-[#111B21] text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                            {unreadCount > 99 ? '99+' : unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleArchiveConversation(conv.id)}
                    title={isArchived ? 'Unarchive chat' : 'Archive chat'}
                    aria-label={isArchived ? 'Unarchive chat' : 'Archive chat'}
                    className="hidden md:flex p-2 opacity-0 group-hover:opacity-100 transition-opacity text-[#667781] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-white mr-1.5"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Floating New Conversation FAB */}
        <button
          type="button"
          onClick={() => setNewChatOpen(true)}
          aria-label="New conversation"
          title="New conversation"
          className="fixed md:absolute bottom-20 right-4 md:bottom-5 md:right-5 w-14 h-14 rounded-2xl bg-[#00A884] hover:bg-[#06CF9C] active:scale-95 text-[#111B21] shadow-lg shadow-black/25 flex items-center justify-center transition-all z-20"
        >
          <MessageSquarePlus className="w-6 h-6" />
        </button>
      </section>

      {/* RIGHT PANE: Dedicated Full-Screen Conversation (Strict Flex Column, Zero Overlap) */}
      <section
        aria-label="Active Conversation"
        style={
          activeConversationId && mobileViewport
            ? {
                top: `${mobileViewport.offsetTop}px`,
                height: `${mobileViewport.height}px`,
              }
            : undefined
        }
        className={
          activeConversationId
            ? 'fixed inset-x-0 top-0 z-40 h-[100dvh] w-full max-w-full flex flex-col overflow-hidden ma2-chat-bg md:static md:z-auto md:h-full md:flex-1 md:min-w-0 md:min-h-0'
            : 'hidden md:flex md:flex-1 md:min-w-0 md:min-h-0 md:flex-col md:overflow-hidden ma2-chat-bg relative'
        }
      >
        {!activeConversation || !activeDisplay ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-16 h-16 rounded-full bg-[#00A884]/15 text-[#008069] dark:text-[#00A884] flex items-center justify-center mb-4">
              <MessageSquarePlus className="w-7 h-7" />
            </div>
            <h3 className="font-display text-xl font-semibold text-[#111B21] dark:text-[#E9EDEF]">
              MA² Messenger
            </h3>
            <p className="text-sm text-[#667781] dark:text-[#8696A0] max-w-sm mt-1.5">
              Select a conversation to message, share media, or start an HD voice or video call.
            </p>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              className="mt-5 px-5 py-2.5 rounded-full bg-[#00A884] hover:bg-[#06CF9C] text-[#111B21] text-sm font-semibold transition-colors"
            >
              Start a conversation
            </button>
          </div>
        ) : (
          <>
            {/* 1. Compact Native Contact Header — ZERO global website clutter */}
            <header className="shrink-0 w-full max-w-full pt-safe bg-[#F0F2F5] dark:bg-[#202C33] border-b border-black/[0.08] dark:border-white/[0.06] z-20">
              <div className="h-14 px-1.5 sm:px-3.5 flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2.5 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectConversation(null)}
                    aria-label="Back to chats"
                    className="md:hidden w-9 h-9 rounded-full hover:bg-black/5 dark:hover:bg-white/[0.08] text-[#111B21] dark:text-[#E9EDEF] flex items-center justify-center shrink-0 transition-colors"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>

                  {activeConversation.type === 'group' ? (
                    activeDisplay.avatarUrl ? (
                      <MemberAvatar
                        src={activeDisplay.avatarUrl}
                        name={activeDisplay.title}
                        size="sm"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#00A884]/20 flex items-center justify-center shrink-0 text-[#008069] dark:text-[#00A884]">
                        <Users className="w-4 h-4" />
                      </div>
                    )
                  ) : (
                    <MemberAvatar
                      src={activeDisplay.avatarUrl}
                      name={activeDisplay.title}
                      size="sm"
                      isOnline={activeDisplay.isOnline}
                      showPresence
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-semibold text-[#111B21] dark:text-[#E9EDEF] truncate leading-tight">
                      {activeDisplay.title}
                    </h2>
                    <p
                      className={`text-[11.5px] truncate leading-tight mt-0.5 ${
                        activeTypingMembers.length > 0 || activeDisplay.isOnline
                          ? 'text-[#008069] dark:text-[#00A884] font-medium'
                          : 'text-[#667781] dark:text-[#8696A0]'
                      }`}
                    >
                      {activeTypingMembers.length > 0
                        ? activeTypingMembers.length === 1
                          ? 'typing...'
                          : `${activeTypingMembers.map((m) => m.displayName.split(' ')[0]).join(', ')} typing...`
                        : activeDisplay.subtitle}
                    </p>
                  </div>
                </div>

                {/* Compact Call + 3-Dot Actions */}
                <div className="flex items-center gap-0.5 shrink-0 relative">
                  {onStartCall && !activeDisplay.isBlocked && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void onStartCall({
                            title: activeDisplay.title,
                            callType: 'video',
                            inviteeUids: activeConversation.participantIds.filter(
                              (uid) => uid !== currentUser.uid,
                            ),
                          })
                        }
                        title="Video call"
                        aria-label="Start video call"
                        className="w-9 h-9 sm:w-10 sm:h-10 rounded-full hover:bg-black/5 dark:hover:bg-white/[0.08] text-[#54656F] dark:text-[#AEBAC1] hover:text-[#111B21] dark:hover:text-white flex items-center justify-center transition-colors"
                      >
                        <Video className="w-[19px] h-[19px] sm:w-5 sm:h-5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void onStartCall({
                            title: activeDisplay.title,
                            callType: 'voice',
                            inviteeUids: activeConversation.participantIds.filter(
                              (uid) => uid !== currentUser.uid,
                            ),
                          })
                        }
                        title="Voice call"
                        aria-label="Start voice call"
                        className="w-9 h-9 sm:w-10 sm:h-10 rounded-full hover:bg-black/5 dark:hover:bg-white/[0.08] text-[#54656F] dark:text-[#AEBAC1] hover:text-[#111B21] dark:hover:text-white flex items-center justify-center transition-colors"
                      >
                        <Phone className="w-[19px] h-[19px] sm:w-5 sm:h-5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setHeaderMenuOpen((v) => !v)}
                    title="More options"
                    aria-label="More options"
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full hover:bg-black/5 dark:hover:bg-white/[0.08] text-[#54656F] dark:text-[#AEBAC1] hover:text-[#111B21] dark:hover:text-white flex items-center justify-center transition-colors"
                  >
                    <MoreVertical className="w-[19px] h-[19px] sm:w-5 sm:h-5" />
                  </button>

                  {headerMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setHeaderMenuOpen(false)}
                      />
                      <div className="absolute right-0 top-12 w-52 rounded-xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-xl py-1.5 z-40">
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen((v) => !v);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Search className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                          {searchOpen ? 'Close search' : 'Search messages'}
                        </button>

                        {activeConversation.type === 'group' && isGroupAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              openGroupSettings();
                            }}
                            className="w-full px-4 py-2.5 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
                          >
                            <Settings className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                            Group info
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            void toggleArchiveConversation(activeConversation.id);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Archive className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                          {archivedSet.has(activeConversation.id) ? 'Unarchive chat' : 'Archive chat'}
                        </button>

                        {activeConversation.type === 'direct' && activeDisplay.otherId && (
                          <button
                            type="button"
                            onClick={() => {
                              void toggleBlockMember(activeDisplay.otherId);
                              setHeaderMenuOpen(false);
                            }}
                            className="w-full px-4 py-2.5 text-left text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-3"
                          >
                            <Ban className="w-4 h-4" />
                            {activeDisplay.isBlocked ? 'Unblock contact' : 'Block contact'}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* In-Chat Search Strip */}
              {searchOpen && (
                <div className="px-3 pb-2.5 flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#667781] dark:text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search in conversation..."
                      className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-white dark:bg-[#111B21] text-xs text-[#111B21] dark:text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#00A884]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8696A0]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      setSearchQuery('');
                    }}
                    className="text-xs font-medium text-[#008069] dark:text-[#00A884] px-2 py-1"
                  >
                    Done
                  </button>
                </div>
              )}

              {/* Compact Pinned Message Strip */}
              {activeConversation.pinnedMessageText && (
                <div className="px-4 py-1.5 bg-white/80 dark:bg-[#182229] border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0 text-[#111B21] dark:text-[#D1D7DB]">
                    <Pin className="w-3.5 h-3.5 text-[#00A884] shrink-0" />
                    <span className="truncate">{activeConversation.pinnedMessageText}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void updateDoc(doc(db, 'conversations', activeConversation.id), {
                        pinnedMessageId: '',
                        pinnedMessageText: '',
                        updatedAt: serverTimestamp(),
                      })
                    }
                    aria-label="Unpin message"
                    className="p-1 text-[#667781] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-white shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </header>

            {/* 2. Scrollable Messages Area (flex-1, min-h-0, natural top-down flow) */}
            <div
              ref={feedRef}
              onScroll={handleFeedScroll}
              className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain px-2.5 sm:px-6 md:px-10 py-2.5 flex flex-col gap-1.5"
            >
              {hasMoreMessages && !searchQuery.trim() && (
                <div className="flex justify-center py-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleLoadOlderMessages}
                    className="px-3.5 py-1 rounded-full bg-white/90 dark:bg-[#182229] text-[#54656F] dark:text-[#AEBAC1] hover:text-[#111B21] dark:hover:text-white text-xs font-medium shadow-xs transition-colors"
                  >
                    Load older messages
                  </button>
                </div>
              )}

              {messagesWithDates.length === 0 ? (
                <div className="my-auto flex items-center justify-center py-6">
                  <p className="px-4 py-2 rounded-xl bg-white/90 dark:bg-[#182229] text-xs text-[#667781] dark:text-[#8696A0] shadow-xs text-center">
                    {searchQuery
                      ? 'No messages match your search.'
                      : 'Send a message to start the conversation.'}
                  </p>
                </div>
              ) : (
                messagesWithDates.map((item, idx) => {
                  if (item.type === 'date') {
                    return (
                      <div
                        key={`date-${item.dateStr}-${idx}`}
                        className="flex justify-center py-1.5 shrink-0"
                      >
                        <span className="px-3 py-1 rounded-lg bg-white/90 dark:bg-[#182229] text-[#54656F] dark:text-[#8696A0] text-[11px] font-medium shadow-xs">
                          {item.dateStr}
                        </span>
                      </div>
                    );
                  }

                  const msg = item.message!;
                  const own = msg.senderId === currentUser.uid;
                  const msgTime = toMillis(msg.createdAt);
                  const isRead = own && latestOtherRead > 0 && msgTime > 0 && latestOtherRead >= msgTime;
                  const resolvedMediaType = msg.mediaType || (msg.imageUrl ? 'image' : 'none');
                  const resolvedMediaUrl = msg.mediaUrl || msg.imageUrl || '';
                  const isDocument =
                    resolvedMediaType === 'document' ||
                    (resolvedMediaType === 'none' &&
                      Boolean(resolvedMediaUrl) &&
                      resolvedMediaUrl.includes('/api/media/'));
                  const reactionEntries = Object.entries(msg.reactions || {}).filter(
                    ([, users]) => users.length > 0,
                  );
                  const isPinned = activeConversation.pinnedMessageId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`flex shrink-0 ${own ? 'justify-end' : 'justify-start'} ${
                        reactionEntries.length > 0 ? 'mb-3' : ''
                      }`}
                    >
                      <div
                        onContextMenu={(e) => {
                          if (msg.deleted) return;
                          e.preventDefault();
                          setContextMenuMsg(msg);
                        }}
                        onTouchStart={(e) => startLongPress(msg, e)}
                        onTouchMove={handleLongPressMove}
                        onTouchEnd={cancelLongPress}
                        onTouchCancel={cancelLongPress}
                        className={`relative w-fit max-w-[82%] sm:max-w-[68%] lg:max-w-[62%] px-3 py-1.5 rounded-2xl shadow-xs ma2-touch-no-select transition-colors ${
                          own
                            ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-[#111B21] dark:text-[#E9EDEF] rounded-tr-[4px]'
                            : 'bg-white dark:bg-[#202C33] text-[#111B21] dark:text-[#E9EDEF] rounded-tl-[4px]'
                        }`}
                      >
                        {/* Group sender name */}
                        {!own && activeConversation.type === 'group' && (
                          <p className="text-xs font-semibold text-[#008069] dark:text-[#00A884] mb-0.5">
                            {msg.senderName}
                          </p>
                        )}

                        {/* Forwarded label */}
                        {msg.forwardedFrom && !msg.deleted && (
                          <p className="text-[11px] italic text-[#667781] dark:text-[#8696A0] flex items-center gap-1 mb-0.5">
                            <Forward className="w-3 h-3 shrink-0" />
                            Forwarded
                          </p>
                        )}

                        {/* Quoted Reply Preview */}
                        {msg.replyToPreview && !msg.deleted && (
                          <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-black/[0.06] dark:bg-black/25 border-l-[3px] border-[#00A884] text-xs">
                            <p className="font-semibold text-[#008069] dark:text-[#00A884] text-[11px] truncate">
                              {msg.replyToSender}
                            </p>
                            <p className="text-[#54656F] dark:text-[#AEBAC1] truncate">
                              {msg.replyToPreview}
                            </p>
                          </div>
                        )}

                        {/* Inline Edit Mode (only when actively editing) */}
                        {editingMsgId === msg.id ? (
                          <div className="space-y-2 min-w-[210px] py-0.5">
                            <textarea
                              rows={2}
                              autoFocus
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  void handleSaveEdit(msg);
                                }
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-black/30 border border-black/15 dark:border-white/15 text-sm text-[#111B21] dark:text-[#E9EDEF] focus:outline-none resize-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="px-2.5 py-1 rounded-lg text-xs text-[#54656F] dark:text-[#AEBAC1] hover:bg-black/5 dark:hover:bg-white/10"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(msg)}
                                className="px-3 py-1 rounded-lg bg-[#00A884] text-[#111B21] text-xs font-semibold"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Media Attachments */}
                            {!msg.deleted && resolvedMediaUrl && resolvedMediaType === 'image' && (
                              <button
                                type="button"
                                onClick={() => setPreviewImage(resolvedMediaUrl)}
                                className="block mb-1.5 -mx-1 overflow-hidden rounded-xl"
                              >
                                <img
                                  src={resolvedMediaUrl}
                                  alt="Attachment"
                                  className="max-h-64 max-w-full rounded-xl object-cover"
                                />
                              </button>
                            )}

                            {!msg.deleted && resolvedMediaUrl && resolvedMediaType === 'video' && (
                              <video
                                src={resolvedMediaUrl}
                                controls
                                playsInline
                                className="max-h-64 w-full rounded-xl bg-black mb-1.5"
                              />
                            )}

                            {!msg.deleted && resolvedMediaUrl && resolvedMediaType === 'audio' && (
                              <div className="mb-1 min-w-[210px] sm:min-w-[240px]">
                                <audio
                                  src={resolvedMediaUrl}
                                  controls
                                  className="w-full h-9"
                                />
                              </div>
                            )}

                            {!msg.deleted && resolvedMediaUrl && isDocument && (
                              <a
                                href={resolvedMediaUrl}
                                target="_blank"
                                rel="noreferrer"
                                download={msg.mediaName || 'document'}
                                className="mb-1.5 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-black/25 hover:bg-black/10 dark:hover:bg-black/35 transition-colors"
                              >
                                <FileText className="w-5 h-5 text-[#008069] dark:text-[#00A884] shrink-0" />
                                <span className="text-xs font-medium truncate">
                                  {msg.mediaName || 'Document attachment'}
                                </span>
                              </a>
                            )}

                            {/* Message Text + Compact Inline Timestamp & Read Ticks */}
                            <div className="flex flex-wrap items-end justify-end gap-x-2 gap-y-0.5">
                              {msg.text && (
                                <p
                                  className={`text-[14.5px] leading-[1.38] whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full mr-auto ${
                                    msg.deleted
                                      ? 'italic text-[#667781] dark:text-[#8696A0] text-[13px]'
                                      : ''
                                  }`}
                                >
                                  {msg.text}
                                </p>
                              )}

                              <span className="inline-flex items-center gap-1 text-[10px] leading-none text-[#667781] dark:text-white/60 shrink-0 ml-auto pt-0.5 select-none tabular-nums">
                                {isPinned && <Pin className="w-2.5 h-2.5" />}
                                {msg.editedAt && !msg.deleted && <span>edited</span>}
                                {copiedMsgId === msg.id && (
                                  <span className="text-[#008069] dark:text-[#00A884] font-semibold">
                                    copied
                                  </span>
                                )}
                                <span>{formatClockTime(msg.createdAt)}</span>
                                {own && !msg.deleted && (
                                  isRead ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5 opacity-80" />
                                  )
                                )}
                              </span>
                            </div>
                          </>
                        )}

                        {/* Compact Reaction Chip tucked cleanly on bubble bottom edge (ONLY if reactions exist) */}
                        {reactionEntries.length > 0 && !msg.deleted && (
                          <button
                            type="button"
                            onClick={() => setContextMenuMsg(msg)}
                            className={`absolute -bottom-3 ${
                              own ? 'right-2' : 'left-2'
                            } px-1.5 py-0.5 rounded-full bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-sm flex items-center gap-1 text-[11px]`}
                          >
                            {reactionEntries.map(([emoji, users]) => (
                              <span key={emoji} className="inline-flex items-center gap-0.5">
                                <span>{emoji}</span>
                                {users.length > 1 && (
                                  <span className="text-[10px] text-[#667781] dark:text-[#8696A0] tabular-nums">
                                    {users.length}
                                  </span>
                                )}
                              </span>
                            ))}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* 3. Fixed-Bottom Responsive Message Composer (Zero Clipping down to 320px) */}
            <footer className="shrink-0 w-full max-w-full overflow-x-hidden pb-safe bg-[#F0F2F5] dark:bg-[#0B141A] px-2 sm:px-3 py-2 relative z-20">
              {error && (
                <div className="mb-2 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs flex items-center justify-between gap-2">
                  <span className="min-w-0 break-words">{error}</span>
                  <button type="button" onClick={() => setError('')} className="shrink-0">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Staged Reply Strip */}
              {replyTarget && (
                <div className="mb-2 px-3 py-2 rounded-xl bg-white dark:bg-[#202C33] border-l-[3px] border-[#00A884] flex items-center justify-between gap-2 text-xs shadow-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#008069] dark:text-[#00A884] truncate">
                      {replyTarget.senderName}
                    </p>
                    <p className="text-[#667781] dark:text-[#8696A0] truncate">
                      {replyTarget.text || replyTarget.mediaName || 'Media attachment'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply"
                    className="p-1 shrink-0 text-[#667781] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Staged Media Preview */}
              {(mediaUrl || uploadingMedia) && (
                <div className="mb-2 px-3 py-2 rounded-xl bg-white dark:bg-[#202C33] flex items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {uploadingMedia ? (
                      <span className="text-xs text-[#667781] dark:text-[#8696A0]">
                        Uploading attachment...
                      </span>
                    ) : mediaType === 'image' ? (
                      <img
                        src={mediaUrl}
                        alt="Staged"
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                    ) : mediaType === 'video' ? (
                      <video
                        src={mediaUrl}
                        className="w-14 h-11 rounded-lg bg-black object-cover shrink-0"
                      />
                    ) : mediaType === 'audio' ? (
                      <audio src={mediaUrl} controls className="h-8 max-w-[200px]" />
                    ) : (
                      <FileText className="w-5 h-5 text-[#00A884] shrink-0" />
                    )}
                    {!uploadingMedia && (
                      <span className="text-xs text-[#111B21] dark:text-[#E9EDEF] truncate">
                        {mediaName || 'Ready to send'}
                      </span>
                    )}
                  </div>
                  {!uploadingMedia && (
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrl('');
                        setMediaType('none');
                        setMediaName('');
                      }}
                      aria-label="Remove attachment"
                      className="p-1 shrink-0 text-[#667781] dark:text-[#8696A0] hover:text-rose-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {/* Compact Quick Emoji Popover */}
              {emojiPickerOpen && (
                <div className="mb-2 px-2 py-1.5 rounded-2xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-lg flex items-center gap-0.5 overflow-x-auto no-scrollbar">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        handleTextChange(`${text}${em}`);
                        composerRef.current?.focus();
                      }}
                      className="w-9 h-9 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-xl flex items-center justify-center shrink-0 transition-transform active:scale-90"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}

              {/* Compact Attachment Popover */}
              {attachMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setAttachMenuOpen(false)}
                  />
                  <div className="relative z-30 mb-2 p-2.5 rounded-2xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-xl grid grid-cols-3 gap-2 max-w-[300px]">
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        mediaInputRef.current?.click();
                      }}
                      className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="w-10 h-10 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-400 flex items-center justify-center">
                        <ImagePlus className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-medium text-[#111B21] dark:text-[#E9EDEF]">
                        Gallery
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        setCameraOpen(true);
                      }}
                      className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="w-10 h-10 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                        <Camera className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-medium text-[#111B21] dark:text-[#E9EDEF]">
                        Camera
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        docInputRef.current?.click();
                      }}
                      className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="w-10 h-10 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                        <FileText className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-medium text-[#111B21] dark:text-[#E9EDEF]">
                        Document
                      </span>
                    </button>
                  </div>
                </>
              )}

              {/* Voice Recording Bar OR Compact Pill Composer */}
              {recording ? (
                <div className="flex items-center gap-1.5 sm:gap-2 w-full min-w-0">
                  <div className="flex-1 min-w-0 h-11 px-3 sm:px-4 rounded-full bg-white dark:bg-[#2A3942] flex items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-2 min-w-0 text-sm font-medium text-rose-600 dark:text-rose-400">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                      <span className="font-mono tabular-nums shrink-0">
                        {formatRecordTimer(recordSeconds)}
                      </span>
                      <span className="text-xs text-[#667781] dark:text-[#8696A0] truncate">
                        Recording voice...
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={cancelVoiceRecording}
                      aria-label="Discard voice recording"
                      className="p-1.5 shrink-0 text-[#667781] dark:text-[#8696A0] hover:text-rose-500 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleVoiceRecording()}
                    aria-label="Finish voice recording"
                    className="w-11 h-11 rounded-full bg-[#00A884] hover:bg-[#06CF9C] text-[#111B21] flex items-center justify-center shrink-0 shadow transition-colors"
                  >
                    <Square className="w-4 h-4 fill-current" />
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSendMessage}
                  className="flex items-end gap-1.5 sm:gap-2 w-full min-w-0"
                >
                  <div className="flex-1 min-w-0 w-0 bg-white dark:bg-[#2A3942] rounded-[24px] px-1 sm:px-1.5 py-1 flex items-end gap-0.5 shadow-xs overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setEmojiPickerOpen((v) => !v);
                        setAttachMenuOpen(false);
                      }}
                      aria-label="Emoji"
                      className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        emojiPickerOpen
                          ? 'text-[#00A884]'
                          : 'text-[#54656F] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-[#E9EDEF]'
                      }`}
                    >
                      <Smile className="w-[19px] h-[19px] sm:w-5 sm:h-5" />
                    </button>

                    <textarea
                      ref={composerRef}
                      rows={1}
                      maxLength={2000}
                      value={text}
                      onChange={(e) => handleTextChange(e.target.value)}
                      onFocus={() => {
                        setAttachMenuOpen(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (hasComposerContent) {
                            void handleSendMessage();
                          }
                        }
                      }}
                      placeholder="Message"
                      className="w-0 flex-1 min-w-0 bg-transparent py-1.5 sm:py-2 px-1 text-[15px] leading-[1.35] text-[#111B21] dark:text-[#E9EDEF] placeholder:text-[#667781] dark:placeholder:text-[#8696A0] focus:outline-none resize-none max-h-[112px]"
                    />

                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen((v) => !v);
                        setEmojiPickerOpen(false);
                      }}
                      aria-label="Attach file"
                      className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        attachMenuOpen
                          ? 'text-[#00A884]'
                          : 'text-[#54656F] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-[#E9EDEF]'
                      }`}
                    >
                      <Paperclip className="w-[19px] h-[19px] sm:w-5 sm:h-5" />
                    </button>

                    {!hasComposerContent && (
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          setEmojiPickerOpen(false);
                          setCameraOpen(true);
                        }}
                        aria-label="Open camera"
                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 text-[#54656F] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-[#E9EDEF] transition-colors"
                      >
                        <Camera className="w-[19px] h-[19px] sm:w-5 sm:h-5" />
                      </button>
                    )}
                  </div>

                  {/* Smart Send / Mic Primary Action Button (Guaranteed visible at 320px+) */}
                  <button
                    type="submit"
                    disabled={sending || uploadingMedia}
                    aria-label={hasComposerContent ? 'Send message' : 'Record voice message'}
                    className="w-11 h-11 rounded-full bg-[#00A884] hover:bg-[#06CF9C] active:scale-95 disabled:opacity-50 text-[#111B21] flex items-center justify-center shrink-0 shadow transition-all"
                  >
                    {hasComposerContent ? (
                      <Send className="w-5 h-5 translate-x-[1px]" />
                    ) : (
                      <Mic className="w-5 h-5" />
                    )}
                  </button>
                </form>
              )}
            </footer>
          </>
        )}
      </section>

      {/* ON-DEMAND MESSAGE CONTEXT MENU (Long Press Mobile / Right-Click Desktop / Hover Chevron) */}
      {contextMenuMsg && activeConversation && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setContextMenuMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] space-y-2.5 pb-safe"
          >
            {/* Quick Emoji Reaction Bar */}
            <div className="px-2.5 py-2 rounded-full bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-2xl flex items-center justify-between gap-1">
              {CHAT_REACTIONS.map((emoji) => {
                const reacted = (contextMenuMsg.reactions?.[emoji] || []).includes(currentUser.uid);
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      void handleToggleReaction(contextMenuMsg, emoji);
                      setContextMenuMsg(null);
                    }}
                    className={`w-10 h-10 rounded-full text-xl flex items-center justify-center transition-transform active:scale-90 ${
                      reacted
                        ? 'bg-[#D9FDD3] dark:bg-[#00A884]/25 scale-105'
                        : 'hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>

            {/* Clean Action Sheet */}
            <div className="rounded-2xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setReplyTarget(contextMenuMsg);
                  setContextMenuMsg(null);
                  composerRef.current?.focus();
                }}
                className="w-full px-4 py-3 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
              >
                <Reply className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                Reply
              </button>

              {(contextMenuMsg.text || contextMenuMsg.mediaName) && (
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyMessage(contextMenuMsg);
                    setContextMenuMsg(null);
                  }}
                  className="w-full px-4 py-3 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
                >
                  <Copy className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                  Copy
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setForwardingMsg(contextMenuMsg);
                  setContextMenuMsg(null);
                }}
                className="w-full px-4 py-3 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
              >
                <Forward className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                Forward
              </button>

              <button
                type="button"
                onClick={() => {
                  void handlePinToggle(contextMenuMsg);
                  setContextMenuMsg(null);
                }}
                className="w-full px-4 py-3 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
              >
                {activeConversation.pinnedMessageId === contextMenuMsg.id ? (
                  <>
                    <PinOff className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                    Unpin
                  </>
                ) : (
                  <>
                    <Pin className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                    Pin
                  </>
                )}
              </button>

              {contextMenuMsg.senderId === currentUser.uid && contextMenuMsg.text && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMsgId(contextMenuMsg.id);
                    setEditDraft(contextMenuMsg.text);
                    setContextMenuMsg(null);
                  }}
                  className="w-full px-4 py-3 text-left text-sm text-[#111B21] dark:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center gap-3"
                >
                  <Edit3 className="w-4 h-4 text-[#667781] dark:text-[#8696A0]" />
                  Edit
                </button>
              )}

              {contextMenuMsg.senderId === currentUser.uid ? (
                <button
                  type="button"
                  onClick={() => {
                    void handleDeleteOwnMessage(contextMenuMsg);
                    setContextMenuMsg(null);
                  }}
                  className="w-full px-4 py-3 text-left text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-3"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setReportingMsg(contextMenuMsg);
                    setContextMenuMsg(null);
                  }}
                  className="w-full px-4 py-3 text-left text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-3"
                >
                  <Flag className="w-4 h-4" />
                  Report
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* New Chat / Group Modal */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setNewChatOpen(false)}
        >
          <form
            onSubmit={handleCreateConversation}
            onClick={(e) => e.stopPropagation()}
            className="rounded-2xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#111B21] dark:text-[#E9EDEF]">
                New Conversation
              </h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="p-1 text-[#667781] dark:text-[#8696A0] hover:text-[#111B21] dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] p-1">
              <button
                type="button"
                onClick={() => {
                  setNewChatMode('direct');
                  setSelectedUids((prev) => prev.slice(0, 1));
                }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  newChatMode === 'direct'
                    ? 'bg-[#00A884] text-[#111B21]'
                    : 'text-[#667781] dark:text-[#8696A0]'
                }`}
              >
                Direct Chat
              </button>
              <button
                type="button"
                onClick={() => setNewChatMode('group')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  newChatMode === 'group'
                    ? 'bg-[#00A884] text-[#111B21]'
                    : 'text-[#667781] dark:text-[#8696A0]'
                }`}
              >
                New Group
              </button>
            </div>

            {newChatMode === 'group' && (
              <div>
                <label className="block text-xs text-[#667781] dark:text-[#8696A0] mb-1">
                  Group Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="Enter group name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] text-sm text-[#111B21] dark:text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#00A884]"
                />
              </div>
            )}

            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              <p className="text-xs text-[#667781] dark:text-[#8696A0]">Select contacts:</p>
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
                          ? 'bg-[#00A884]/15 border-[#00A884]/50 text-[#111B21] dark:text-white'
                          : 'bg-[#F0F2F5]/70 dark:bg-[#111B21]/60 border-transparent text-[#111B21] dark:text-[#E9EDEF]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <MemberAvatar
                          src={f.avatarUrl}
                          name={f.displayName}
                          size="xs"
                          isOnline={f.isOnline}
                          showPresence
                        />
                        <span className="text-sm font-medium truncate">{f.displayName}</span>
                      </span>
                      <span className="font-mono text-xs text-[#667781] dark:text-[#8696A0] shrink-0">
                        @{f.username}
                      </span>
                    </button>
                  );
                })}
            </div>

            {newChatError && (
              <p className="text-xs px-3 py-2 rounded-xl bg-rose-500/15 text-rose-500">
                {newChatError}
              </p>
            )}

            <button
              type="submit"
              disabled={creatingChat || selectedUids.length === 0}
              className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] disabled:opacity-40 text-[#111B21] text-sm font-semibold transition-colors"
            >
              {creatingChat ? 'Opening...' : 'Start Chat'}
            </button>
          </form>
        </div>
      )}

      {/* Group Settings Modal */}
      {groupSettingsOpen && activeConversation && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setGroupSettingsOpen(false)}
        >
          <form
            onSubmit={handleSaveGroupSettings}
            onClick={(e) => e.stopPropagation()}
            className="rounded-2xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#111B21] dark:text-[#E9EDEF]">
                Group Info
              </h3>
              <button
                type="button"
                onClick={() => setGroupSettingsOpen(false)}
                className="p-1 text-[#667781] dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="relative">
                <MemberAvatar
                  src={groupAvatarDraft}
                  name={groupTitleDraft || activeConversation.title}
                  size="lg"
                />
                <label className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#00A884] text-[#111B21] flex items-center justify-center cursor-pointer border-2 border-white dark:border-[#233138]">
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
                <label className="block text-xs text-[#667781] dark:text-[#8696A0] mb-1">
                  Group Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={groupTitleDraft}
                  onChange={(e) => setGroupTitleDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] text-sm text-[#111B21] dark:text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#00A884]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[#667781] dark:text-[#8696A0]">
                Members &amp; Admins
              </p>
              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {friends.map((f) => {
                  const isCreator = f.uid === activeConversation.createdBy;
                  const inGroup = groupParticipantsDraft.includes(f.uid);
                  const isGrpAdmin = groupAdminsDraft.includes(f.uid);
                  return (
                    <div
                      key={f.uid}
                      className="flex items-center justify-between p-2 rounded-xl bg-[#F0F2F5]/70 dark:bg-[#111B21]/60"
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
                        <span className="text-xs font-medium text-[#111B21] dark:text-[#E9EDEF] truncate">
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
                                ? 'bg-[#00A884] text-[#111B21] font-semibold'
                                : 'bg-black/10 dark:bg-white/10 text-[#54656F] dark:text-[#AEBAC1]'
                            }`}
                          >
                            <Shield className="w-3 h-3" />
                            Admin
                          </button>
                        )}
                        <span
                          className={`text-[11px] font-mono ${
                            inGroup ? 'text-[#008069] dark:text-[#00A884]' : 'text-[#8696A0]'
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
              className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] text-[#111B21] text-sm font-semibold"
            >
              {groupUploadingAvatar ? 'Uploading Icon...' : savingGroup ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardingMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setForwardingMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-2xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-2xl p-5 max-w-sm w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">
                Forward to...
              </h3>
              <button
                type="button"
                onClick={() => setForwardingMsg(null)}
                className="p-1 text-[#667781] dark:text-[#8696A0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#667781] dark:text-[#8696A0] truncate">
              &ldquo;{forwardingMsg.text || forwardingMsg.mediaName || 'Media attachment'}&rdquo;
            </p>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {conversations.map((conv) => {
                const info = getConversationDisplay(conv);
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => void handleForwardTo(conv)}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl bg-[#F0F2F5]/70 dark:bg-[#111B21]/60 hover:bg-[#00A884]/15 text-left transition-colors"
                  >
                    <span className="text-sm font-medium text-[#111B21] dark:text-[#E9EDEF] truncate">
                      {info.title}
                    </span>
                    <Forward className="w-4 h-4 text-[#00A884] shrink-0" />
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
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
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
            className="rounded-2xl bg-white dark:bg-[#233138] border border-black/10 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-[#111B21] dark:text-[#E9EDEF]">
              Report Message
            </h3>
            <p className="text-xs text-[#667781] dark:text-[#8696A0]">
              Submit this message for review.
            </p>
            <textarea
              rows={3}
              required
              minLength={3}
              maxLength={500}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain the issue..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] text-sm text-[#111B21] dark:text-[#E9EDEF] resize-none focus:outline-none focus:ring-1 focus:ring-[#00A884]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="px-4 py-2 rounded-xl text-xs text-[#667781] dark:text-[#8696A0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-semibold text-white"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImage(null)}
            aria-label="Close preview"
            className="absolute top-4 right-4 pt-safe w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImage}
            alt="Full size attachment"
            className="max-h-[88dvh] max-w-full rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}

      <LiveCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => void uploadStagedChatFile(file, 'image')}
        title="MA² Camera"
      />
    </div>
  );
}
