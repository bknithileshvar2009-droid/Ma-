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
  Bookmark,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  Edit3,
  FileText,
  Flag,
  Forward,
  ImagePlus,
  Images,
  Languages,
  Loader2,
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
  auth,
  db,
  formatClockTime,
  formatRelativeTime,
  handleFirestoreError,
  makeSafeId,
  toMillis,
} from '../lib/firebase';
import { uploadChatDocument, uploadPrivateMedia, uploadVoiceNote } from '../lib/media';
import { usePersonalization } from '../lib/personalization';
import { dispatchPushActivity } from '../hooks/usePushNotifications';
import { BrandMark } from '../components/BrandMark';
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
const TRANSLATE_LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'Hindi',
  'Tamil',
  'Arabic',
  'German',
  'Japanese',
];

interface SavedMessageBookmark {
  id: string;
  conversationId: string;
  conversationTitle: string;
  senderName: string;
  text: string;
  mediaUrl?: string;
  mediaType?: string;
  savedAt: number;
}

interface ScheduledMessageItem {
  id: string;
  conversationId: string;
  text: string;
  sendAt: number;
}

export function MessagesView({
  currentUser,
  friends,
  conversations,
  notifications,
  activeConversationId,
  onSelectConversation,
  onStartCall,
}: MessagesViewProps) {
  const { wallpaper } = usePersonalization();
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
  const [chatTab, setChatTab] = useState<'all' | 'unread' | 'friends' | 'groups' | 'pinned' | 'archived'>('all');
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
  const [pinnedChatIds, setPinnedChatIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(`novachat_pinned_chats_${currentUser.uid}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [savedMessages, setSavedMessages] = useState<SavedMessageBookmark[]>(() => {
    try {
      const raw = window.localStorage.getItem(`novachat_saved_msgs_${currentUser.uid}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as SavedMessageBookmark[]) : [];
    } catch {
      return [];
    }
  });
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [sharedMediaOpen, setSharedMediaOpen] = useState(false);
  const [sharedMediaTab, setSharedMediaTab] = useState<'media' | 'docs' | 'voice'>('media');
  const [translations, setTranslations] = useState<Record<string, { lang: string; text: string }>>({});
  const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);
  const [translateLang, setTranslateLang] = useState('English');
  const [scheduledMessages, setScheduledMessages] = useState<ScheduledMessageItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(`novachat_scheduled_${currentUser.uid}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as ScheduledMessageItem[]) : [];
    } catch {
      return [];
    }
  });
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDraft, setScheduleDraft] = useState('');
  const [scheduleDelayMin, setScheduleDelayMin] = useState(5);
  const [scheduleCustomTime, setScheduleCustomTime] = useState('');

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

  const pinnedSet = useMemo(() => new Set(pinnedChatIds), [pinnedChatIds]);

  const sortedConversations = useMemo(() => {
    const q = homeSearch.trim().toLowerCase();
    const list = [...conversations].sort((a, b) => {
      const aPin = pinnedSet.has(a.id) ? 1 : 0;
      const bPin = pinnedSet.has(b.id) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return toMillis(b.lastMessageAt || b.updatedAt) - toMillis(a.lastMessageAt || a.updatedAt);
    });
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

      if (chatTab === 'pinned') return pinnedSet.has(conv.id);
      if (chatTab === 'unread') return unreadCount > 0;
      if (chatTab === 'friends') return conv.type === 'direct';
      if (chatTab === 'groups') return conv.type === 'group';
      return true;
    });
  }, [conversations, archivedSet, pinnedSet, chatTab, homeSearch, unreadBySender, friendMap, blockedSet]);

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
        let allowReadReceipts = true;
        try {
          allowReadReceipts =
            window.localStorage.getItem(`novachat_privacy_receipts_${currentUser.uid}`) !== 'false';
        } catch {
          allowReadReceipts = true;
        }
        if (allowReadReceipts) {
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
        }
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
      const hasMention = /@[a-zA-Z0-9._-]+/.test(cleanText);
      const pushTitle =
        activeConversation.type === 'group'
          ? `${currentUser.displayName} in ${activeConversation.title}`
          : currentUser.displayName;
      const pushBody = (cleanText || fallbackSummary).slice(0, 200);
      const eligiblePushRecipients: string[] = [];

      for (const recipientUid of recipients) {
        const recipientProfile = friendMap.get(recipientUid);
        if (recipientProfile && recipientProfile.notifyMessages === false) continue;
        if (recipientProfile?.blockedUids?.includes(currentUser.uid)) continue;
        eligiblePushRecipients.push(recipientUid);
        void addDoc(collection(db, 'notifications'), {
          recipientUid,
          senderUid: currentUser.uid,
          type: 'message',
          title:
            activeConversation.type === 'group'
              ? `${currentUser.displayName} in ${activeConversation.title}`
              : `New message from ${currentUser.displayName}`,
          body: pushBody,
          linkTab: 'messages',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      if (eligiblePushRecipients.length > 0) {
        void dispatchPushActivity({
          recipientUids: eligiblePushRecipients,
          title: pushTitle,
          body: pushBody,
          tab: 'messages',
          conversationId: activeConversation.id,
          category: hasMention
            ? 'mention'
            : activeConversation.type === 'group'
              ? 'group_message'
              : 'private_message',
        });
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

  // Auto-dispatch due scheduled messages while NOVA CHAT is open
  useEffect(() => {
    if (scheduledMessages.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const due = scheduledMessages.filter((item) => item.sendAt <= now);
      if (due.length === 0) return;
      const remaining = scheduledMessages.filter((item) => item.sendAt > now);
      setScheduledMessages(remaining);
      try {
        window.localStorage.setItem(`novachat_scheduled_${currentUser.uid}`, JSON.stringify(remaining));
      } catch {
        // ignore
      }
      for (const item of due) {
        const targetConv = conversations.find((c) => c.id === item.conversationId);
        if (!targetConv) continue;
        const msgId = makeSafeId('msg');
        const ts = serverTimestamp();
        const b = writeBatch(db);
        b.set(doc(db, 'conversations', targetConv.id, 'messages', msgId), {
          conversationId: targetConv.id,
          senderId: currentUser.uid,
          senderName: currentUser.displayName,
          text: item.text.slice(0, 2000),
          imageUrl: '',
          mediaType: 'none',
          mediaUrl: '',
          replyToId: '',
          replyToPreview: '',
          replyToSender: '',
          reactions: {},
          deleted: false,
          createdAt: ts,
          updatedAt: ts,
        });
        b.update(doc(db, 'conversations', targetConv.id), {
          lastMessageText: item.text.slice(0, 400),
          lastMessageSenderId: currentUser.uid,
          lastMessageAt: ts,
          updatedAt: ts,
        });
        void b.commit().then(() => {
          const recipients = targetConv.participantIds.filter((id) => id !== currentUser.uid);
          if (recipients.length > 0) {
            void dispatchPushActivity({
              recipientUids: recipients,
              title:
                targetConv.type === 'group'
                  ? `${currentUser.displayName} in ${targetConv.title}`
                  : currentUser.displayName,
              body: item.text.slice(0, 200),
              tab: 'messages',
              conversationId: targetConv.id,
              category: targetConv.type === 'group' ? 'group_message' : 'private_message',
            });
          }
        }).catch(() => {});
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [scheduledMessages, conversations, currentUser.uid, currentUser.displayName]);

  const togglePinConversation = (convId: string) => {
    setPinnedChatIds((prev) => {
      const next = prev.includes(convId) ? prev.filter((id) => id !== convId) : [convId, ...prev].slice(0, 20);
      try {
        window.localStorage.setItem(`novachat_pinned_chats_${currentUser.uid}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleSaveMessage = (msg: ChatMessage) => {
    if (!activeConversation) return;
    const convTitle = getConversationDisplay(activeConversation).title;
    setSavedMessages((prev) => {
      const exists = prev.some((m) => m.id === msg.id);
      const next = exists
        ? prev.filter((m) => m.id !== msg.id)
        : [
            {
              id: msg.id,
              conversationId: activeConversation.id,
              conversationTitle: convTitle,
              senderName: msg.senderName,
              text: msg.text || msg.mediaName || 'Media attachment',
              mediaUrl: msg.mediaUrl || msg.imageUrl || '',
              mediaType: msg.mediaType || (msg.imageUrl ? 'image' : 'none'),
              savedAt: Date.now(),
            },
            ...prev,
          ].slice(0, 200);
      try {
        window.localStorage.setItem(`novachat_saved_msgs_${currentUser.uid}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleTranslateMessage = async (msg: ChatMessage, targetLanguage: string) => {
    if (!msg.text?.trim()) return;
    setTranslatingMsgId(msg.id);
    setError('');
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Sign in required to translate messages.');
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          mode: 'translate',
          prompt: msg.text,
          targetLanguage,
          consentGranted: true,
        }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok || !data.text) {
        throw new Error(data.error || 'Translation is temporarily unavailable.');
      }
      setTranslations((prev) => ({
        ...prev,
        [msg.id]: { lang: targetLanguage, text: data.text!.trim() },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to translate message.');
    } finally {
      setTranslatingMsgId(null);
    }
  };

  const handleScheduleMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversation || !scheduleDraft.trim()) return;
    let sendAt = Date.now() + scheduleDelayMin * 60 * 1000;
    if (scheduleCustomTime) {
      const parsed = new Date(scheduleCustomTime).getTime();
      if (!Number.isNaN(parsed) && parsed > Date.now()) {
        sendAt = parsed;
      }
    }
    const item: ScheduledMessageItem = {
      id: makeSafeId('sched'),
      conversationId: activeConversation.id,
      text: scheduleDraft.trim().slice(0, 2000),
      sendAt,
    };
    const next = [...scheduledMessages, item].sort((a, b) => a.sendAt - b.sendAt);
    setScheduledMessages(next);
    try {
      window.localStorage.setItem(`novachat_scheduled_${currentUser.uid}`, JSON.stringify(next));
    } catch {
      // ignore
    }
    setScheduleDraft('');
    setScheduleCustomTime('');
    setScheduleOpen(false);
  };

  const cancelScheduledMessage = (id: string) => {
    const next = scheduledMessages.filter((item) => item.id !== id);
    setScheduledMessages(next);
    try {
      window.localStorage.setItem(`novachat_scheduled_${currentUser.uid}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleExportChat = (format: 'txt' | 'json') => {
    if (!activeConversation) return;
    const title = getConversationDisplay(activeConversation).title;
    const safeName = title.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 40) || 'novachat';
    const content =
      format === 'json'
        ? JSON.stringify(
            {
              app: 'NOVA CHAT',
              conversation: title,
              exportedAt: new Date().toISOString(),
              messages: messages.map((m) => ({
                id: m.id,
                sender: m.senderName,
                text: m.text,
                mediaType: m.mediaType || 'none',
                createdAt: toMillis(m.createdAt) ? new Date(toMillis(m.createdAt)).toISOString() : null,
              })),
            },
            null,
            2,
          )
        : [
            `NOVA CHAT Transcript — ${title}`,
            `Exported: ${new Date().toLocaleString()}`,
            '----------------------------------------',
            ...messages.map((m) => {
              const dt = toMillis(m.createdAt)
                ? new Date(toMillis(m.createdAt)).toLocaleString()
                : '';
              return `[${dt}] ${m.senderName}: ${m.text || m.mediaName || `[${m.mediaType || 'media'}]`}`;
            }),
          ].join('\n');

    const blob = new Blob([content], {
      type: format === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novachat_${safeName}.${format}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
        ? groupTitle.trim() || 'NOVA Group'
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
  const activeScheduled = useMemo(
    () =>
      activeConversationId
        ? scheduledMessages.filter((s) => s.conversationId === activeConversationId)
        : [],
    [scheduledMessages, activeConversationId],
  );
  const savedIdSet = useMemo(() => new Set(savedMessages.map((s) => s.id)), [savedMessages]);
  const wallpaperClass = 'nova-custom-wallpaper';

  return (
    <div className="h-full w-full max-w-full flex overflow-hidden bg-[#F4F7FC] dark:bg-[#060913] relative">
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

      {/* LEFT PANE: NOVA CHAT Conversation List */}
      <section
        aria-label="Conversations"
        className={`w-full md:w-[340px] lg:w-[380px] xl:w-[410px] shrink-0 flex flex-col min-h-0 bg-white dark:bg-[#0B1020] md:border-r border-slate-200/80 dark:border-white/[0.07] relative ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Desktop Chat List Header (Mobile shows compact NOVA CHAT header in ChatAppShell) */}
        <div className="hidden md:flex h-14 px-4 items-center justify-between gap-2 shrink-0 border-b border-slate-200/70 dark:border-white/[0.06]">
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Chats
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSavedModalOpen(true)}
              title="Saved messages"
              aria-label="Saved messages"
              className="relative w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors"
            >
              <Bookmark className="w-4 h-4" />
              {savedMessages.length > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-violet-500" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              title="New conversation"
              aria-label="New conversation"
              className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
            >
              <MessageSquarePlus className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="px-3 pt-2.5 pb-2 shrink-0 flex items-center gap-2">
          <div className="relative flex-1 flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={homeSearch}
              onChange={(e) => setHomeSearch(e.target.value)}
              placeholder="Search chats or messages..."
              className="w-full pl-10 pr-9 py-2 rounded-xl bg-slate-100 dark:bg-[#141D35] text-[13.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/70 transition-shadow"
            />
            {homeSearch && (
              <button
                type="button"
                onClick={() => setHomeSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSavedModalOpen(true)}
            title="Saved messages"
            aria-label="Saved messages"
            className="md:hidden relative w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#141D35] text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <Bookmark className="w-4 h-4" />
            {savedMessages.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-violet-500" />
            )}
          </button>
        </div>

        {/* Filter Row: All, Unread, Pinned, Groups, Archived */}
        <div className="px-3 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 border-b border-slate-200/70 dark:border-white/[0.06]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'unread', label: 'Unread' },
              { id: 'pinned', label: 'Pinned' },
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
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all ${
                  active
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm shadow-blue-600/25'
                    : 'bg-slate-100 dark:bg-[#141D35] text-slate-600 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-[#1C2847]'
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
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                {chatTab === 'archived'
                  ? 'No archived chats'
                  : chatTab === 'pinned'
                    ? 'No pinned chats yet'
                    : chatTab === 'unread'
                      ? 'All caught up'
                      : 'No conversations yet'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[240px] mx-auto">
                {chatTab === 'archived'
                  ? 'Archived conversations will appear here.'
                  : chatTab === 'pinned'
                    ? 'Pin favorite chats from the conversation menu.'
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
              const isPinned = pinnedSet.has(conv.id);
              const isLastFromSelf = conv.lastMessageSenderId === currentUser.uid;

              return (
                <div
                  key={conv.id}
                  className={`group flex items-center transition-colors ${
                    selected
                      ? 'bg-blue-50/90 dark:bg-[#141D35]'
                      : 'hover:bg-slate-50 dark:hover:bg-[#10182E]'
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
                        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-blue-600/20 to-violet-600/25 border border-blue-500/25 flex items-center justify-center shrink-0 text-blue-600 dark:text-sky-400">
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

                    <div className="min-w-0 flex-1 border-b border-slate-200/70 dark:border-white/[0.06] py-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                          <span className="truncate">{info.title}</span>
                          {isPinned && (
                            <Pin className="w-3 h-3 text-blue-500 dark:text-sky-400 shrink-0" />
                          )}
                        </p>
                        <span
                          className={`text-[11px] shrink-0 tabular-nums ${
                            unreadCount > 0 && !selected
                              ? 'text-blue-600 dark:text-sky-400 font-semibold'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {formatRelativeTime(conv.lastMessageAt)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[13px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 min-w-0">
                          {isLastFromSelf && !info.isBlocked && (
                            <CheckCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          )}
                          <span className="truncate">
                            {info.isBlocked ? 'Contact blocked' : conv.lastMessageText || info.subtitle}
                          </span>
                        </p>
                        {unreadCount > 0 && !selected && (
                          <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums shadow-sm">
                            {unreadCount > 99 ? '99+' : unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="hidden md:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity mr-1.5">
                    <button
                      type="button"
                      onClick={() => togglePinConversation(conv.id)}
                      title={isPinned ? 'Unpin chat' : 'Pin chat'}
                      aria-label={isPinned ? 'Unpin chat' : 'Pin chat'}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500 dark:hover:text-sky-400"
                    >
                      {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleArchiveConversation(conv.id)}
                      title={isArchived ? 'Unarchive chat' : 'Archive chat'}
                      aria-label={isArchived ? 'Unarchive chat' : 'Archive chat'}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  </div>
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
          className="fixed md:absolute bottom-20 right-4 md:bottom-5 md:right-5 w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 hover:brightness-110 active:scale-95 text-white shadow-lg shadow-blue-900/40 flex items-center justify-center transition-all z-20"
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
            ? `fixed inset-x-0 top-0 z-40 h-[100dvh] w-full max-w-full flex flex-col overflow-hidden ${wallpaperClass} md:static md:z-auto md:h-full md:flex-1 md:min-w-0 md:min-h-0`
            : `hidden md:flex md:flex-1 md:min-w-0 md:min-h-0 md:flex-col md:overflow-hidden ${wallpaperClass} relative`
        }
      >
        {!activeConversation || !activeDisplay ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="mb-4">
              <BrandMark size="md" />
            </div>
            <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              NOVA <span className="ma2-metallic-text">CHAT</span>
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mt-1.5">
              Select a conversation to message, translate, share files, or start an HD voice or video call.
            </p>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              className="mt-5 px-5 py-2.5 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-sm font-semibold shadow-lg shadow-blue-900/30 transition-all"
            >
              Start a conversation
            </button>
          </div>
        ) : (
          <>
            {/* 1. Compact Native Contact Header — ZERO global website clutter */}
            <header className="shrink-0 w-full max-w-full pt-safe bg-white/95 dark:bg-[#0B1020]/95 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.07] z-20">
              <div className="h-14 px-1.5 sm:px-3.5 flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2.5 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectConversation(null)}
                    aria-label="Back to chats"
                    className="md:hidden w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-900 dark:text-white flex items-center justify-center shrink-0 transition-colors"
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
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-600/20 to-violet-600/25 border border-blue-500/25 flex items-center justify-center shrink-0 text-blue-600 dark:text-sky-400">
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
                    <h2 className="text-[15px] font-semibold text-slate-900 dark:text-white truncate leading-tight">
                      {activeDisplay.title}
                    </h2>
                    <p
                      className={`text-[11.5px] truncate leading-tight mt-0.5 ${
                        activeTypingMembers.length > 0 || activeDisplay.isOnline
                          ? 'text-blue-600 dark:text-sky-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400'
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
                        className="w-9 h-9 sm:w-10 sm:h-10 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-sky-400 flex items-center justify-center transition-colors"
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
                        className="w-9 h-9 sm:w-10 sm:h-10 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-sky-400 flex items-center justify-center transition-colors"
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
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors"
                  >
                    <MoreVertical className="w-[19px] h-[19px] sm:w-5 sm:h-5" />
                  </button>

                  {headerMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setHeaderMenuOpen(false)}
                      />
                      <div className="absolute right-0 top-12 w-56 rounded-2xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-white/10 shadow-2xl py-1.5 z-40">
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen((v) => !v);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Search className="w-4 h-4 text-slate-400" />
                          {searchOpen ? 'Close search' : 'Search messages'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSharedMediaOpen(true);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Images className="w-4 h-4 text-slate-400" />
                          Shared media &amp; files
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSavedModalOpen(true);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Bookmark className="w-4 h-4 text-slate-400" />
                          Saved messages
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setScheduleDraft(text);
                            setScheduleOpen(true);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Clock className="w-4 h-4 text-slate-400" />
                          Schedule message
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            togglePinConversation(activeConversation.id);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          {pinnedSet.has(activeConversation.id) ? (
                            <>
                              <PinOff className="w-4 h-4 text-slate-400" />
                              Unpin chat
                            </>
                          ) : (
                            <>
                              <Pin className="w-4 h-4 text-slate-400" />
                              Pin chat to top
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            handleExportChat('txt');
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Download className="w-4 h-4 text-slate-400" />
                          Export chat (.txt)
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            handleExportChat('json');
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Download className="w-4 h-4 text-slate-400" />
                          Backup chat (.json)
                        </button>

                        {activeConversation.type === 'group' && isGroupAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              openGroupSettings();
                            }}
                            className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                          >
                            <Settings className="w-4 h-4 text-slate-400" />
                            Group info
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            void toggleArchiveConversation(activeConversation.id);
                            setHeaderMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                        >
                          <Archive className="w-4 h-4 text-slate-400" />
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
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search in conversation..."
                      className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-slate-100 dark:bg-[#141D35] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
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
                    className="text-xs font-medium text-blue-600 dark:text-sky-400 px-2 py-1"
                  >
                    Done
                  </button>
                </div>
              )}

              {/* Compact Pinned Message Strip */}
              {activeConversation.pinnedMessageText && (
                <div className="px-4 py-1.5 bg-slate-50/90 dark:bg-[#10182E] border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0 text-slate-800 dark:text-slate-200">
                    <Pin className="w-3.5 h-3.5 text-blue-500 shrink-0" />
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
                    className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Compact Scheduled Messages Strip */}
              {activeScheduled.length > 0 && (
                <div className="px-4 py-1.5 bg-blue-500/10 border-t border-blue-500/20 flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0 text-blue-700 dark:text-sky-300">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {activeScheduled.length} scheduled · next at{' '}
                      {new Date(activeScheduled[0].sendAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      : &ldquo;{activeScheduled[0].text}&rdquo;
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => cancelScheduledMessage(activeScheduled[0].id)}
                    className="text-[11px] font-semibold text-rose-500 hover:underline shrink-0"
                  >
                    Cancel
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
                    className="px-3.5 py-1 rounded-full bg-white/90 dark:bg-[#10182E]/90 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-xs font-medium shadow-xs transition-colors"
                  >
                    Load older messages
                  </button>
                </div>
              )}

              {messagesWithDates.length === 0 ? (
                <div className="my-auto flex items-center justify-center py-6">
                  <p className="px-4 py-2 rounded-xl bg-white/90 dark:bg-[#10182E]/90 border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-500 dark:text-slate-400 shadow-xs text-center">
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
                        <span className="px-3 py-1 rounded-lg bg-white/90 dark:bg-[#10182E]/90 border border-slate-200/70 dark:border-white/[0.06] text-slate-500 dark:text-slate-400 text-[11px] font-medium shadow-xs">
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
                  const isSaved = savedIdSet.has(msg.id);
                  const translation = translations[msg.id];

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
                        className={`relative w-fit max-w-[82%] sm:max-w-[68%] lg:max-w-[62%] px-3 py-1.5 rounded-2xl shadow-sm ma2-touch-no-select transition-colors ${
                          own
                            ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white rounded-tr-[4px]'
                            : 'bg-white dark:bg-[#141D35] text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.06] rounded-tl-[4px]'
                        }`}
                      >
                        {/* Group sender name */}
                        {!own && activeConversation.type === 'group' && (
                          <p className="text-xs font-semibold text-blue-600 dark:text-sky-400 mb-0.5">
                            {msg.senderName}
                          </p>
                        )}

                        {/* Forwarded label */}
                        {msg.forwardedFrom && !msg.deleted && (
                          <p
                            className={`text-[11px] italic flex items-center gap-1 mb-0.5 ${
                              own ? 'text-white/75' : 'text-slate-400'
                            }`}
                          >
                            <Forward className="w-3 h-3 shrink-0" />
                            Forwarded
                          </p>
                        )}

                        {/* Quoted Reply Preview */}
                        {msg.replyToPreview && !msg.deleted && (
                          <div
                            className={`mb-1.5 px-2.5 py-1 rounded-lg border-l-[3px] text-xs ${
                              own
                                ? 'bg-black/20 border-sky-300'
                                : 'bg-slate-100 dark:bg-black/30 border-blue-500'
                            }`}
                          >
                            <p
                              className={`font-semibold text-[11px] truncate ${
                                own ? 'text-sky-200' : 'text-blue-600 dark:text-sky-400'
                              }`}
                            >
                              {msg.replyToSender}
                            </p>
                            <p
                              className={`truncate ${
                                own ? 'text-white/80' : 'text-slate-500 dark:text-slate-300'
                              }`}
                            >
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
                              className="w-full px-2.5 py-1.5 rounded-lg bg-black/25 border border-white/25 text-sm text-white focus:outline-none resize-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="px-2.5 py-1 rounded-lg text-xs text-white/80 hover:bg-white/10"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(msg)}
                                className="px-3 py-1 rounded-lg bg-white text-blue-700 text-xs font-semibold"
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
                                className={`mb-1.5 flex items-center gap-2.5 px-3 py-2 rounded-xl transition-colors ${
                                  own
                                    ? 'bg-black/20 hover:bg-black/30'
                                    : 'bg-slate-100 dark:bg-black/25 hover:bg-slate-200/80 dark:hover:bg-black/35'
                                }`}
                              >
                                <FileText
                                  className={`w-5 h-5 shrink-0 ${
                                    own ? 'text-sky-200' : 'text-blue-600 dark:text-sky-400'
                                  }`}
                                />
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
                                      ? own
                                        ? 'italic text-white/70 text-[13px]'
                                        : 'italic text-slate-400 text-[13px]'
                                      : ''
                                  }`}
                                >
                                  {msg.text}
                                </p>
                              )}

                              <span
                                className={`inline-flex items-center gap-1 text-[10px] leading-none shrink-0 ml-auto pt-0.5 select-none tabular-nums ${
                                  own ? 'text-white/75' : 'text-slate-400 dark:text-slate-400'
                                }`}
                              >
                                {isSaved && <Bookmark className="w-2.5 h-2.5 fill-current" />}
                                {isPinned && <Pin className="w-2.5 h-2.5" />}
                                {msg.editedAt && !msg.deleted && <span>edited</span>}
                                {copiedMsgId === msg.id && (
                                  <span className="font-semibold">copied</span>
                                )}
                                <span>{formatClockTime(msg.createdAt)}</span>
                                {own && !msg.deleted && (
                                  isRead ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-sky-200" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5 opacity-80" />
                                  )
                                )}
                              </span>
                            </div>

                            {/* Inline AI Translation Result (only shown when user translates a message) */}
                            {translatingMsgId === msg.id && (
                              <div className="mt-1.5 pt-1.5 border-t border-white/15 flex items-center gap-1.5 text-[11px] opacity-80">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                Translating...
                              </div>
                            )}
                            {translation && (
                              <div
                                className={`mt-1.5 pt-1.5 border-t text-xs space-y-0.5 ${
                                  own
                                    ? 'border-white/20 text-white/95'
                                    : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider opacity-75">
                                  <span className="flex items-center gap-1">
                                    <Languages className="w-3 h-3" />
                                    {translation.lang}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTranslations((prev) => {
                                        const next = { ...prev };
                                        delete next[msg.id];
                                        return next;
                                      })
                                    }
                                    className="hover:underline"
                                  >
                                    Hide
                                  </button>
                                </div>
                                <p className="whitespace-pre-wrap break-words">{translation.text}</p>
                              </div>
                            )}
                          </>
                        )}

                        {/* Compact Reaction Chip tucked cleanly on bubble bottom edge (ONLY if reactions exist) */}
                        {reactionEntries.length > 0 && !msg.deleted && (
                          <button
                            type="button"
                            onClick={() => setContextMenuMsg(msg)}
                            className={`absolute -bottom-3 ${
                              own ? 'right-2' : 'left-2'
                            } px-1.5 py-0.5 rounded-full bg-white dark:bg-[#10182E] border border-slate-200 dark:border-white/10 shadow-sm flex items-center gap-1 text-[11px]`}
                          >
                            {reactionEntries.map(([emoji, users]) => (
                              <span key={emoji} className="inline-flex items-center gap-0.5">
                                <span>{emoji}</span>
                                {users.length > 1 && (
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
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
            <footer className="shrink-0 w-full max-w-full overflow-x-hidden pb-safe bg-white/95 dark:bg-[#0B1020]/95 backdrop-blur-xl border-t border-slate-200/70 dark:border-white/[0.06] px-2 sm:px-3 py-2 relative z-20">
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
                <div className="mb-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#141D35] border-l-[3px] border-blue-500 flex items-center justify-between gap-2 text-xs shadow-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-blue-600 dark:text-sky-400 truncate">
                      {replyTarget.senderName}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 truncate">
                      {replyTarget.text || replyTarget.mediaName || 'Media attachment'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply"
                    className="p-1 shrink-0 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Staged Media Preview */}
              {(mediaUrl || uploadingMedia) && (
                <div className="mb-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#141D35] flex items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {uploadingMedia ? (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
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
                      <FileText className="w-5 h-5 text-blue-500 shrink-0" />
                    )}
                    {!uploadingMedia && (
                      <span className="text-xs text-slate-900 dark:text-white truncate">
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
                      className="p-1 shrink-0 text-slate-400 hover:text-rose-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {/* Compact Quick Emoji Popover */}
              {emojiPickerOpen && (
                <div className="mb-2 px-2 py-1.5 rounded-2xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-white/10 shadow-xl flex items-center gap-0.5 overflow-x-auto no-scrollbar">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        handleTextChange(`${text}${em}`);
                        composerRef.current?.focus();
                      }}
                      className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-xl flex items-center justify-center shrink-0 transition-transform active:scale-90"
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
                  <div className="relative z-30 mb-2 p-2.5 rounded-2xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-white/10 shadow-2xl grid grid-cols-4 gap-2 max-w-[340px]">
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        mediaInputRef.current?.click();
                      }}
                      className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="w-10 h-10 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-400 flex items-center justify-center">
                        <ImagePlus className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-medium text-slate-800 dark:text-slate-100">
                        Gallery
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        setCameraOpen(true);
                      }}
                      className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="w-10 h-10 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                        <Camera className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-medium text-slate-800 dark:text-slate-100">
                        Camera
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        docInputRef.current?.click();
                      }}
                      className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="w-10 h-10 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                        <FileText className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-medium text-slate-800 dark:text-slate-100">
                        File
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        setScheduleDraft(text);
                        setScheduleOpen(true);
                      }}
                      className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span className="w-10 h-10 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                        <Clock className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-medium text-slate-800 dark:text-slate-100">
                        Schedule
                      </span>
                    </button>
                  </div>
                </>
              )}

              {/* Voice Recording Bar OR Compact Pill Composer */}
              {recording ? (
                <div className="flex items-center gap-1.5 sm:gap-2 w-full min-w-0">
                  <div className="flex-1 min-w-0 h-11 px-3 sm:px-4 rounded-full bg-slate-100 dark:bg-[#141D35] flex items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-2 min-w-0 text-sm font-medium text-rose-600 dark:text-rose-400">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                      <span className="font-mono tabular-nums shrink-0">
                        {formatRecordTimer(recordSeconds)}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        Recording voice...
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={cancelVoiceRecording}
                      aria-label="Discard voice recording"
                      className="p-1.5 shrink-0 text-slate-400 hover:text-rose-500 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleVoiceRecording()}
                    aria-label="Finish voice recording"
                    className="w-11 h-11 rounded-full bg-gradient-to-br from-blue-600 to-violet-600 hover:brightness-110 text-white flex items-center justify-center shrink-0 shadow transition-all"
                  >
                    <Square className="w-4 h-4 fill-current" />
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSendMessage}
                  className="flex items-end gap-1.5 sm:gap-2 w-full min-w-0"
                >
                  <div className="flex-1 min-w-0 w-0 bg-slate-100 dark:bg-[#141D35] border border-slate-200/80 dark:border-white/[0.07] rounded-[24px] px-1 sm:px-1.5 py-1 flex items-end gap-0.5 shadow-xs overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setEmojiPickerOpen((v) => !v);
                        setAttachMenuOpen(false);
                      }}
                      aria-label="Emoji"
                      className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        emojiPickerOpen
                          ? 'text-blue-500 dark:text-sky-400'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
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
                      className="w-0 flex-1 min-w-0 bg-transparent py-1.5 sm:py-2 px-1 text-[15px] leading-[1.35] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none max-h-[112px]"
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
                          ? 'text-blue-500 dark:text-sky-400'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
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
                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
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
                    className="w-11 h-11 rounded-full bg-gradient-to-br from-blue-600 to-violet-600 hover:brightness-110 active:scale-95 disabled:opacity-50 text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-900/35 transition-all"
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

      {/* ON-DEMAND MESSAGE CONTEXT MENU (Long Press Mobile / Right-Click Desktop) */}
      {contextMenuMsg && activeConversation && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setContextMenuMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[330px] space-y-2.5 pb-safe"
          >
            {/* Quick Emoji Reaction Bar */}
            <div className="px-2.5 py-2 rounded-full bg-white dark:bg-[#10182E] border border-slate-200 dark:border-white/10 shadow-2xl flex items-center justify-between gap-1">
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
                        ? 'bg-blue-600/20 scale-105 ring-1 ring-blue-500/40'
                        : 'hover:bg-slate-100 dark:hover:bg-white/10'
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>

            {/* Clean Action Sheet */}
            <div className="rounded-2xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setReplyTarget(contextMenuMsg);
                  setContextMenuMsg(null);
                  composerRef.current?.focus();
                }}
                className="w-full px-4 py-3 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
              >
                <Reply className="w-4 h-4 text-slate-400" />
                Reply
              </button>

              {(contextMenuMsg.text || contextMenuMsg.mediaName) && (
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyMessage(contextMenuMsg);
                    setContextMenuMsg(null);
                  }}
                  className="w-full px-4 py-3 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                >
                  <Copy className="w-4 h-4 text-slate-400" />
                  Copy
                </button>
              )}

              {contextMenuMsg.text && !contextMenuMsg.deleted && (
                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = contextMenuMsg;
                      setContextMenuMsg(null);
                      void handleTranslateMessage(target, translateLang);
                    }}
                    className="flex-1 text-left text-sm text-slate-800 dark:text-slate-100 hover:text-blue-600 dark:hover:text-sky-400 flex items-center gap-3"
                  >
                    <Languages className="w-4 h-4 text-blue-500 shrink-0" />
                    Translate
                  </button>
                  <select
                    aria-label="Target translation language"
                    value={translateLang}
                    onChange={(e) => setTranslateLang(e.target.value)}
                    className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#141D35] text-xs text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/10 focus:outline-none"
                  >
                    {TRANSLATE_LANGUAGES.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  toggleSaveMessage(contextMenuMsg);
                  setContextMenuMsg(null);
                }}
                className="w-full px-4 py-3 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
              >
                <Bookmark
                  className={`w-4 h-4 ${
                    savedIdSet.has(contextMenuMsg.id)
                      ? 'text-violet-500 fill-current'
                      : 'text-slate-400'
                  }`}
                />
                {savedIdSet.has(contextMenuMsg.id) ? 'Remove from Saved' : 'Save message'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setForwardingMsg(contextMenuMsg);
                  setContextMenuMsg(null);
                }}
                className="w-full px-4 py-3 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
              >
                <Forward className="w-4 h-4 text-slate-400" />
                Forward
              </button>

              <button
                type="button"
                onClick={() => {
                  void handlePinToggle(contextMenuMsg);
                  setContextMenuMsg(null);
                }}
                className="w-full px-4 py-3 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
              >
                {activeConversation.pinnedMessageId === contextMenuMsg.id ? (
                  <>
                    <PinOff className="w-4 h-4 text-slate-400" />
                    Unpin
                  </>
                ) : (
                  <>
                    <Pin className="w-4 h-4 text-slate-400" />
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
                  className="w-full px-4 py-3 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-3"
                >
                  <Edit3 className="w-4 h-4 text-slate-400" />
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

      {/* Saved Messages Modal */}
      {savedModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSavedModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4 max-h-[82vh] flex flex-col"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-violet-500" />
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Saved Messages ({savedMessages.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSavedModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {savedMessages.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                Long-press or right-click any message and tap &ldquo;Save message&rdquo; to bookmark it here.
              </p>
            ) : (
              <div className="overflow-y-auto space-y-2 pr-1">
                {savedMessages.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-[#141D35] border border-slate-200/80 dark:border-white/[0.06] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-blue-600 dark:text-sky-400 truncate">
                        {item.senderName} · {item.conversationTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedMessages((prev) => {
                            const next = prev.filter((s) => s.id !== item.id);
                            try {
                              window.localStorage.setItem(
                                `novachat_saved_msgs_${currentUser.uid}`,
                                JSON.stringify(next),
                              );
                            } catch {
                              // ignore
                            }
                            return next;
                          });
                        }}
                        className="text-rose-500 hover:underline shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
                      {item.text}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(item.conversationId);
                        setSavedModalOpen(false);
                      }}
                      className="text-[11px] font-medium text-blue-600 dark:text-sky-400 hover:underline"
                    >
                      Open chat
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Shared Media & Docs Drawer Modal */}
      {sharedMediaOpen && activeConversation && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSharedMediaOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 max-w-lg w-full space-y-4 max-h-[84vh] flex flex-col"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Shared Media &amp; Files
              </h3>
              <button
                type="button"
                onClick={() => setSharedMediaOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex rounded-xl bg-slate-100 dark:bg-[#141D35] p-1">
              {(
                [
                  { id: 'media', label: 'Photos & Videos' },
                  { id: 'docs', label: 'Files' },
                  { id: 'voice', label: 'Voice' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSharedMediaTab(tab.id)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    sharedMediaTab === tab.id
                      ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="overflow-y-auto flex-1">
              {(() => {
                const items = messages.filter((m) => {
                  if (m.deleted) return false;
                  const url = m.mediaUrl || m.imageUrl || '';
                  if (!url) return false;
                  const type = m.mediaType || (m.imageUrl ? 'image' : 'none');
                  if (sharedMediaTab === 'media') return type === 'image' || type === 'video';
                  if (sharedMediaTab === 'voice') return type === 'audio';
                  return type === 'document' || (type === 'none' && url.includes('/api/media/'));
                });
                if (items.length === 0) {
                  return (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                      No shared items in this category yet.
                    </p>
                  );
                }
                if (sharedMediaTab === 'media') {
                  return (
                    <div className="grid grid-cols-3 gap-2">
                      {items.map((m) => {
                        const url = m.mediaUrl || m.imageUrl || '';
                        return m.mediaType === 'video' ? (
                          <video
                            key={m.id}
                            src={url}
                            controls
                            className="aspect-square w-full rounded-xl bg-black object-cover"
                          />
                        ) : (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setPreviewImage(url)}
                            className="aspect-square overflow-hidden rounded-xl"
                          >
                            <img src={url} alt="Shared media" className="w-full h-full object-cover" />
                          </button>
                        );
                      })}
                    </div>
                  );
                }
                return (
                  <div className="space-y-2">
                    {items.map((m) => {
                      const url = m.mediaUrl || m.imageUrl || '';
                      return sharedMediaTab === 'voice' ? (
                        <div
                          key={m.id}
                          className="p-2.5 rounded-xl bg-slate-100 dark:bg-[#141D35] space-y-1"
                        >
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {m.senderName} · {formatClockTime(m.createdAt)}
                          </p>
                          <audio src={url} controls className="w-full h-8" />
                        </div>
                      ) : (
                        <a
                          key={m.id}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          download={m.mediaName || 'document'}
                          className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-100 dark:bg-[#141D35] hover:bg-slate-200/80 dark:hover:bg-[#1C2847]"
                        >
                          <FileText className="w-5 h-5 text-blue-500 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                              {m.mediaName || 'Document'}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              {m.senderName}
                            </p>
                          </div>
                        </a>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Schedule Message Modal */}
      {scheduleOpen && activeConversation && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setScheduleOpen(false)}
        >
          <form
            onSubmit={handleScheduleMessage}
            onClick={(e) => e.stopPropagation()}
            className="rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-500" />
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Schedule Message
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScheduleOpen(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Queued locally and sent automatically at the chosen time while NOVA CHAT is open.
            </p>
            <textarea
              rows={3}
              required
              maxLength={2000}
              value={scheduleDraft}
              onChange={(e) => setScheduleDraft(e.target.value)}
              placeholder="Write the message to schedule..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#141D35] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {[1, 5, 15, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setScheduleDelayMin(m);
                    setScheduleCustomTime('');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium ${
                    !scheduleCustomTime && scheduleDelayMin === m
                      ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                      : 'bg-slate-100 dark:bg-[#141D35] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  In {m >= 60 ? '1 hour' : `${m} min`}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Or pick an exact date &amp; time
              </label>
              <input
                type="datetime-local"
                value={scheduleCustomTime}
                onChange={(e) => setScheduleCustomTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#141D35] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={!scheduleDraft.trim()}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-40 text-white text-sm font-semibold"
            >
              Schedule Send
            </button>
          </form>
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
            className="rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                New Conversation
              </h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex rounded-xl bg-slate-100 dark:bg-[#141D35] p-1">
              <button
                type="button"
                onClick={() => {
                  setNewChatMode('direct');
                  setSelectedUids((prev) => prev.slice(0, 1));
                }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  newChatMode === 'direct'
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Direct Chat
              </button>
              <button
                type="button"
                onClick={() => setNewChatMode('group')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  newChatMode === 'group'
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                New Group
              </button>
            </div>

            {newChatMode === 'group' && (
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Group Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="Enter group name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#141D35] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            )}

            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              <p className="text-xs text-slate-500 dark:text-slate-400">Select contacts:</p>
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
                          ? 'bg-blue-600/15 border-blue-500/50 text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-[#141D35]/70 border-transparent text-slate-800 dark:text-slate-200'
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
                      <span className="font-mono text-xs text-slate-400 shrink-0">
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
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-40 text-white text-sm font-semibold transition-all"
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
            className="rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Group Info
              </h3>
              <button
                type="button"
                onClick={() => setGroupSettingsOpen(false)}
                className="p-1 text-slate-400"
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
                <label className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white flex items-center justify-center cursor-pointer border-2 border-white dark:border-[#0D1324]">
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
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Group Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={groupTitleDraft}
                  onChange={(e) => setGroupTitleDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#141D35] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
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
                      className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-[#141D35]/70"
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
                                ? 'bg-blue-600 text-white font-semibold'
                                : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <Shield className="w-3 h-3" />
                            Admin
                          </button>
                        )}
                        <span
                          className={`text-[11px] font-mono ${
                            inGroup ? 'text-blue-600 dark:text-sky-400' : 'text-slate-400'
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
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-sm font-semibold"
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
            className="rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 max-w-sm w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Forward to...
              </h3>
              <button
                type="button"
                onClick={() => setForwardingMsg(null)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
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
                    className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#141D35] hover:bg-blue-600/15 text-left transition-colors"
                  >
                    <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {info.title}
                    </span>
                    <Forward className="w-4 h-4 text-blue-500 shrink-0" />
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
            className="rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 max-w-md w-full space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Report Message
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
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
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#141D35] text-sm text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="px-4 py-2 rounded-xl text-xs text-slate-500 dark:text-slate-400"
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
        title="NOVA Camera"
      />
    </div>
  );
}
