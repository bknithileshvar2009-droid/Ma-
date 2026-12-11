import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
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
  type Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  Palette,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatClockTime,
  formatRelativeTime,
  handleFirestoreError,
  toMillis,
} from '../lib/firebase';
import {
  buildDeterministicChatId,
  computeSafetyFingerprint,
  decryptChatMessage,
  decryptPrivateKeyBackup,
  deleteLocalKeyPair,
  deriveSharedAesKey,
  encryptChatMessage,
  encryptPrivateKeyBackup,
  extractPublicJwkFromPrivate,
  generateIdentityKeyPair,
  loadLocalKeyPair,
  saveLocalKeyPair,
} from '../lib/e2eeCrypto';
import { MemberAvatar } from '../components/MemberAvatar';
import { SecurityBackupModal } from '../components/SecurityBackupModal';
import { WallpaperCustomizer } from '../components/WallpaperCustomizer';

export interface E2eeUserDoc {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  publicKey?: JsonWebKey;
  encryptedPrivateKey?: string;
  backupSalt?: string;
  backupIv?: string;
  updatedAt?: Timestamp | null;
}

interface E2eeChatDoc {
  id: string;
  participants: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  lastMessageAt?: Timestamp | null;
}

interface RawEncryptedMessage {
  id: string;
  senderId: string;
  ciphertext: string;
  iv: string;
  createdAt?: Timestamp | null;
}

interface DecryptedMessage {
  id: string;
  senderId: string;
  plaintext: string;
  decryptionFailed: boolean;
  createdAt?: Timestamp | null;
}

interface EncryptedChatViewProps {
  firebaseUser: User;
  displayName: string;
  photoURL: string;
  onConversationOpenChange?: (inConversation: boolean) => void;
}

export function EncryptedChatView({
  firebaseUser,
  displayName,
  photoURL,
  onConversationOpenChange,
}: EncryptedChatViewProps) {
  const uid = firebaseUser.uid;
  const userEmail = firebaseUser.email || '';

  // Local cryptographic identity state
  const [keyInitializing, setKeyInitializing] = useState(true);
  const [keyError, setKeyError] = useState('');
  const [privateKeyJwk, setPrivateKeyJwk] = useState<JsonWebKey | null>(null);
  const [publicKeyJwk, setPublicKeyJwk] = useState<JsonWebKey | null>(null);
  const [myUserDoc, setMyUserDoc] = useState<E2eeUserDoc | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [fingerprintModalOpen, setFingerprintModalOpen] = useState(false);
  const [copiedFingerprint, setCopiedFingerprint] = useState(false);

  // Directory & chats
  const [allUsers, setAllUsers] = useState<E2eeUserDoc[]>([]);
  const [chats, setChats] = useState<E2eeChatDoc[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [activePeerUid, setActivePeerUid] = useState<string | null>(null);

  // Active conversation crypto & messages
  const [derivingSecret, setDerivingSecret] = useState(false);
  const [sharedKey, setSharedKey] = useState<CryptoKey | null>(null);
  const [safetyFingerprint, setSafetyFingerprint] = useState<{
    shortCode: string;
    fullCode: string;
  } | null>(null);
  const [rawMessages, setRawMessages] = useState<RawEncryptedMessage[]>([]);
  const [decryptedMessages, setDecryptedMessages] = useState<DecryptedMessage[]>([]);
  const [decryptingMessages, setDecryptingMessages] = useState(false);

  // Composer state
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const hasCloudBackup = Boolean(
    myUserDoc?.encryptedPrivateKey && myUserDoc?.backupSalt && myUserDoc?.backupIv,
  );
  const mustRestore = !keyInitializing && !privateKeyJwk && hasCloudBackup;

  useEffect(() => {
    onConversationOpenChange?.(activePeerUid !== null);
    return () => onConversationOpenChange?.(false);
  }, [activePeerUid, onConversationOpenChange]);

  // 1. Initialize E2EE Identity Key Pair (IndexedDB <-> users/{uid})
  useEffect(() => {
    let cancelled = false;

    const initIdentity = async () => {
      setKeyInitializing(true);
      setKeyError('');

      try {
        const [localRecord, userSnap] = await Promise.all([
          loadLocalKeyPair(uid),
          getDoc(doc(db, 'users', uid)),
        ]);

        if (cancelled) return;

        const remoteData = userSnap.exists()
          ? ({ uid, ...(userSnap.data() as Omit<E2eeUserDoc, 'uid'>) } as E2eeUserDoc)
          : null;
        setMyUserDoc(remoteData);

        if (localRecord?.privateKeyJwk) {
          const pubJwk =
            localRecord.publicKeyJwk || extractPublicJwkFromPrivate(localRecord.privateKeyJwk);
          setPrivateKeyJwk(localRecord.privateKeyJwk);
          setPublicKeyJwk(pubJwk);

          // Ensure public key & metadata exist in users/{uid}
          const needsPublish =
            !remoteData?.publicKey ||
            remoteData.publicKey.x !== pubJwk.x ||
            remoteData.publicKey.y !== pubJwk.y ||
            remoteData.displayName !== displayName;

          if (needsPublish) {
            await setDoc(
              doc(db, 'users', uid),
              {
                displayName: displayName || firebaseUser.displayName || 'NOVA User',
                email: userEmail,
                photoURL: photoURL || firebaseUser.photoURL || '',
                publicKey: pubJwk,
                updatedAt: serverTimestamp(),
              },
              { merge: true },
            );
          }
          return;
        }

        // Local IndexedDB is empty: check if cloud backup exists in users/{uid}
        if (remoteData?.encryptedPrivateKey && remoteData?.backupSalt && remoteData?.backupIv) {
          setPrivateKeyJwk(null);
          setPublicKeyJwk(remoteData.publicKey || null);
          setBackupModalOpen(true);
          return;
        }

        // First-time sign-in: generate ECDH P-256 key pair locally
        const generated = await generateIdentityKeyPair();
        if (cancelled) return;

        await saveLocalKeyPair(uid, generated.privateKeyJwk, generated.publicKeyJwk);

        await setDoc(
          doc(db, 'users', uid),
          {
            displayName: displayName || firebaseUser.displayName || 'NOVA User',
            email: userEmail,
            photoURL: photoURL || firebaseUser.photoURL || '',
            publicKey: generated.publicKeyJwk,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        if (cancelled) return;
        setPrivateKeyJwk(generated.privateKeyJwk);
        setPublicKeyJwk(generated.publicKeyJwk);
      } catch (err) {
        if (!cancelled) {
          setKeyError(
            err instanceof Error ? err.message : 'Unable to initialize end-to-end encryption keys.',
          );
        }
      } finally {
        if (!cancelled) setKeyInitializing(false);
      }
    };

    void initIdentity();
    return () => {
      cancelled = true;
    };
  }, [uid, displayName, photoURL, userEmail, firebaseUser.displayName, firebaseUser.photoURL]);

  // 2. Live subscriptions to users directory and current user's 1-on-1 chats
  useEffect(() => {
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(120)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          uid: d.id,
          ...(d.data() as Omit<E2eeUserDoc, 'uid'>),
        }));
        setAllUsers(list);
        const me = list.find((u) => u.uid === uid);
        if (me) setMyUserDoc(me);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users'),
    );

    const unsubChats = onSnapshot(
      query(
        collection(db, 'chats'),
        where('participants', 'array-contains', uid),
        limit(80),
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<E2eeChatDoc, 'id'>) }))
          .sort(
            (a, b) =>
              toMillis(b.lastMessageAt || b.updatedAt) -
              toMillis(a.lastMessageAt || a.updatedAt),
          );
        setChats(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'chats'),
    );

    return () => {
      unsubUsers();
      unsubChats();
    };
  }, [uid]);

  const userByUid = useMemo(() => {
    const map = new Map<string, E2eeUserDoc>();
    for (const u of allUsers) map.set(u.uid, u);
    return map;
  }, [allUsers]);

  const activePeer = activePeerUid ? userByUid.get(activePeerUid) || null : null;
  const activeChatId = activePeerUid ? buildDeterministicChatId(uid, activePeerUid) : null;

  // 3. Derive shared AES-256-GCM secret & Safety Fingerprint when opening a chat
  useEffect(() => {
    setSharedKey(null);
    setSafetyFingerprint(null);
    setSendError('');

    if (!activePeer?.publicKey || !privateKeyJwk || !publicKeyJwk) {
      setDerivingSecret(false);
      return;
    }

    let cancelled = false;
    setDerivingSecret(true);

    Promise.all([
      deriveSharedAesKey(privateKeyJwk, activePeer.publicKey),
      computeSafetyFingerprint(publicKeyJwk, activePeer.publicKey),
    ])
      .then(([derived, fp]) => {
        if (cancelled) return;
        setSharedKey(derived);
        setSafetyFingerprint(fp);
      })
      .catch(() => {
        if (!cancelled) {
          setSharedKey(null);
          setSafetyFingerprint(null);
        }
      })
      .finally(() => {
        if (!cancelled) setDerivingSecret(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activePeer?.uid, activePeer?.publicKey?.x, activePeer?.publicKey?.y, privateKeyJwk, publicKeyJwk]);

  // 4. Real-time encrypted message stream for active chat
  useEffect(() => {
    setRawMessages([]);
    setDecryptedMessages([]);
    if (!activeChatId) return;

    // Only subscribe once chat document exists (otherwise create on first open or check)
    const chatExists = chats.some((c) => c.id === activeChatId);
    if (!chatExists) return;

    const msgPath = `chats/${activeChatId}/messages`;
    const unsub = onSnapshot(
      query(collection(db, 'chats', activeChatId, 'messages'), orderBy('createdAt', 'asc'), limit(200)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<RawEncryptedMessage, 'id'>),
        }));
        setRawMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, msgPath),
    );

    return unsub;
  }, [activeChatId, chats.some((c) => c.id === activeChatId)]);

  // 5. Decrypt messages locally in memory whenever rawMessages or sharedKey changes
  useEffect(() => {
    if (rawMessages.length === 0) {
      setDecryptedMessages([]);
      setDecryptingMessages(false);
      return;
    }

    if (!sharedKey) {
      setDecryptedMessages(
        rawMessages.map((m) => ({
          id: m.id,
          senderId: m.senderId,
          plaintext: '',
          decryptionFailed: true,
          createdAt: m.createdAt,
        })),
      );
      setDecryptingMessages(false);
      return;
    }

    let cancelled = false;
    setDecryptingMessages(true);

    Promise.all(
      rawMessages.map(async (m): Promise<DecryptedMessage> => {
        try {
          const plaintext = await decryptChatMessage(sharedKey, m.ciphertext, m.iv);
          return {
            id: m.id,
            senderId: m.senderId,
            plaintext,
            decryptionFailed: false,
            createdAt: m.createdAt,
          };
        } catch {
          return {
            id: m.id,
            senderId: m.senderId,
            plaintext: '',
            decryptionFailed: true,
            createdAt: m.createdAt,
          };
        }
      }),
    )
      .then((results) => {
        if (!cancelled) setDecryptedMessages(results);
      })
      .finally(() => {
        if (!cancelled) setDecryptingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rawMessages, sharedKey]);

  // Auto-scroll to latest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [decryptedMessages.length, activeChatId]);

  const handleCreateBackup = async (passphrase: string) => {
    if (!privateKeyJwk || !publicKeyJwk) {
      throw new Error('No local private key is loaded on this device.');
    }
    const payload = await encryptPrivateKeyBackup(privateKeyJwk, passphrase);
    try {
      await setDoc(
        doc(db, 'users', uid),
        {
          displayName: displayName || firebaseUser.displayName || 'NOVA User',
          email: userEmail,
          photoURL: photoURL || firebaseUser.photoURL || '',
          publicKey: publicKeyJwk,
          encryptedPrivateKey: payload.encryptedPrivateKey,
          backupSalt: payload.backupSalt,
          backupIv: payload.backupIv,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  };

  const handleRestoreBackup = async (passphrase: string) => {
    if (!myUserDoc?.encryptedPrivateKey || !myUserDoc?.backupSalt || !myUserDoc?.backupIv) {
      throw new Error('No encrypted cloud backup was found on your account.');
    }
    const decryptedJwk = await decryptPrivateKeyBackup(
      {
        encryptedPrivateKey: myUserDoc.encryptedPrivateKey,
        backupSalt: myUserDoc.backupSalt,
        backupIv: myUserDoc.backupIv,
      },
      passphrase,
    );
    const derivedPub = extractPublicJwkFromPrivate(decryptedJwk);
    await saveLocalKeyPair(uid, decryptedJwk, derivedPub);
    setPrivateKeyJwk(decryptedJwk);
    setPublicKeyJwk(derivedPub);
  };

  const handleResetAndRegenerateKey = async () => {
    await deleteLocalKeyPair(uid);
    const generated = await generateIdentityKeyPair();
    await saveLocalKeyPair(uid, generated.privateKeyJwk, generated.publicKeyJwk);
    try {
      await setDoc(
        doc(db, 'users', uid),
        {
          displayName: displayName || firebaseUser.displayName || 'NOVA User',
          email: userEmail,
          photoURL: photoURL || firebaseUser.photoURL || '',
          publicKey: generated.publicKeyJwk,
          encryptedPrivateKey: '',
          backupSalt: '',
          backupIv: '',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
    setPrivateKeyJwk(generated.privateKeyJwk);
    setPublicKeyJwk(generated.publicKeyJwk);
  };

  const handleSelectPeer = async (peerUid: string) => {
    setActivePeerUid(peerUid);
    setSendError('');
    const chatId = buildDeterministicChatId(uid, peerUid);
    const alreadyExists = chats.some((c) => c.id === chatId);
    if (!alreadyExists) {
      const participants = [uid, peerUid].sort();
      try {
        await setDoc(
          doc(db, 'chats', chatId),
          {
            participants,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastMessageAt: serverTimestamp(),
          },
          { merge: true },
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
      }
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = draft.trim();
    if (!cleanText || !activeChatId || !activePeerUid || !sharedKey || sending) return;

    setSending(true);
    setSendError('');

    try {
      // Ensure chat document exists first so subcollection security rule `get(chats/{chatId})` passes
      const participants = [uid, activePeerUid].sort();
      const chatRef = doc(db, 'chats', activeChatId);
      const chatExists = chats.some((c) => c.id === activeChatId);
      if (!chatExists) {
        await setDoc(chatRef, {
          participants,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastMessageAt: serverTimestamp(),
        });
      }

      // Encrypt UTF-8 plaintext with a fresh random 12-byte IV
      const { ciphertext, iv } = await encryptChatMessage(sharedKey, cleanText);

      // Write ONLY ciphertext + iv + senderId + serverTimestamp() — zero plaintext ever leaves browser
      await addDoc(collection(db, 'chats', activeChatId, 'messages'), {
        senderId: uid,
        ciphertext,
        iv,
        createdAt: serverTimestamp(),
      });

      await updateDoc(chatRef, {
        updatedAt: serverTimestamp(),
        lastMessageAt: serverTimestamp(),
      });

      setDraft('');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to encrypt and send message.');
    } finally {
      setSending(false);
    }
  };

  const filteredChats = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return chats
      .map((chat) => {
        const peerUid = chat.participants.find((p) => p !== uid) || '';
        const peer = userByUid.get(peerUid);
        return { chat, peerUid, peer };
      })
      .filter(({ peerUid, peer }) => {
        if (!peerUid) return false;
        if (!q) return true;
        return (
          (peer?.displayName || '').toLowerCase().includes(q) ||
          (peer?.email || '').toLowerCase().includes(q)
        );
      });
  }, [chats, uid, userByUid, searchTerm]);

  const filteredContacts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allUsers
      .filter((u) => u.uid !== uid)
      .filter((u) => {
        if (!q) return true;
        return (
          (u.displayName || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
  }, [allUsers, uid, searchTerm]);

  const copyFingerprint = async () => {
    if (!safetyFingerprint) return;
    try {
      await navigator.clipboard.writeText(safetyFingerprint.fullCode);
      setCopiedFingerprint(true);
      window.setTimeout(() => setCopiedFingerprint(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <div className="h-full w-full max-w-full flex overflow-hidden bg-[#F4F7FC] dark:bg-[#060913] relative">
      {/* Left Sidebar: Contacts & Active E2EE Chats */}
      <aside
        className={`${
          activePeerUid ? 'hidden md:flex' : 'flex'
        } w-full md:w-[340px] lg:w-[370px] shrink-0 flex-col h-full bg-white dark:bg-[#0A101F] border-r border-slate-200/80 dark:border-white/[0.08] overflow-hidden`}
      >
        {/* Top Header with Security & Key Backup + Wallpaper trigger */}
        <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-white/[0.08] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500/20 to-blue-600/20 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                  Private E2EE Chats
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  AES-256-GCM · Client-side keys
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setWallpaperModalOpen(true)}
                title="Customize Chat Wallpaper"
                aria-label="Customize Chat Wallpaper"
                className="min-w-[40px] min-h-[40px] rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/[0.04] hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
              >
                <Palette className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  hasCloudBackup
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>{hasCloudBackup ? 'Key Backup' : 'Back Up Key'}</span>
              </button>
            </div>
          </div>

          {/* Key Initialization / Backup Reminder Banner */}
          {keyInitializing ? (
            <div className="rounded-xl border border-blue-500/25 bg-blue-600/10 px-3 py-2 text-xs text-blue-700 dark:text-sky-300 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>Preparing your ECDH P-256 encryption keys...</span>
            </div>
          ) : keyError ? (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{keyError}</span>
            </div>
          ) : !privateKeyJwk && hasCloudBackup ? (
            <button
              type="button"
              onClick={() => setBackupModalOpen(true)}
              className="w-full text-left rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Restore your encrypted key backup to read messages
              </span>
              <span className="font-semibold underline shrink-0">Restore</span>
            </button>
          ) : !hasCloudBackup ? (
            <button
              type="button"
              onClick={() => setBackupModalOpen(true)}
              className="w-full text-left rounded-xl border border-blue-500/25 bg-blue-600/10 px-3 py-2 text-xs text-blue-700 dark:text-sky-200 flex items-center justify-between gap-2 hover:bg-blue-600/15 transition-colors"
            >
              <span>Protect your key for new devices with a passphrase</span>
              <span className="font-semibold shrink-0">Set Up</span>
            </button>
          ) : null}

          {/* Contact Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search contacts or email..."
              className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#111930] border border-transparent focus:border-blue-500/50 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Scrollable Active Chats + Contacts Directory */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.06]">
          {/* Active Chats */}
          {filteredChats.length > 0 && (
            <div className="p-2.5 space-y-1">
              <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Active Encrypted Chats · {filteredChats.length}
              </p>
              {filteredChats.map(({ chat, peerUid, peer }) => {
                const selected = activePeerUid === peerUid;
                const ts = chat.lastMessageAt || chat.updatedAt;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => void handleSelectPeer(peerUid)}
                    className={`w-full min-h-[62px] px-3 py-2.5 rounded-2xl flex items-center gap-3 text-left transition-colors ${
                      selected
                        ? 'bg-blue-600/15 dark:bg-blue-600/20 border border-blue-500/35'
                        : 'border border-transparent hover:bg-slate-100/80 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <MemberAvatar
                      src={peer?.photoURL || ''}
                      name={peer?.displayName || 'Encrypted Contact'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {peer?.displayName || 'NOVA Member'}
                        </p>
                        {ts && (
                          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                            {formatRelativeTime(ts)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5">
                        <Lock className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span>End-to-end encrypted</span>
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Contacts Directory */}
          <div className="p-2.5 space-y-1">
            <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              Contacts · {filteredContacts.length}
            </p>
            {filteredContacts.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  No contacts found
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Contacts appear automatically once they sign in and open Private E2EE Chats.
                </p>
              </div>
            ) : (
              filteredContacts.map((contact) => {
                const selected = activePeerUid === contact.uid;
                const hasPub = Boolean(contact.publicKey?.x && contact.publicKey?.y);
                return (
                  <button
                    key={contact.uid}
                    type="button"
                    onClick={() => void handleSelectPeer(contact.uid)}
                    className={`w-full min-h-[58px] px-3 py-2 rounded-2xl flex items-center gap-3 text-left transition-colors ${
                      selected
                        ? 'bg-blue-600/15 dark:bg-blue-600/20 border border-blue-500/35'
                        : 'border border-transparent hover:bg-slate-100/80 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <MemberAvatar
                      src={contact.photoURL || ''}
                      name={contact.displayName || contact.email || 'User'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {contact.displayName || 'NOVA User'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {contact.email || (hasPub ? 'E2EE Key Ready' : 'Waiting for key setup')}
                      </p>
                    </div>
                    {hasPub && (
                      <ShieldCheck
                        className="w-4 h-4 text-emerald-500 shrink-0"
                        aria-label="Public key verified"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </aside>

      {/* Right Main Chat Window */}
      <section
        className={
          activePeerUid
            ? 'fixed inset-0 z-40 h-[100dvh] w-full flex flex-col overflow-hidden nova-custom-wallpaper md:static md:z-auto md:h-full md:flex-1 md:min-w-0 md:min-h-0'
            : 'hidden md:flex md:flex-1 md:min-w-0 md:min-h-0 md:flex-col md:overflow-hidden nova-custom-wallpaper'
        }
      >
        {!activePeer ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="max-w-sm rounded-3xl bg-white/90 dark:bg-[#0B1120]/90 backdrop-blur-md border border-slate-200/80 dark:border-white/10 p-7 space-y-4 shadow-xl">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-blue-600/20 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  End-to-End Encrypted 1-on-1 Chat
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Select a contact on the left to establish an ECDH P-256 shared secret. Plaintext
                  messages and private keys never leave your browser.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBackupModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Security &amp; Key Backup
                </button>
                <button
                  type="button"
                  onClick={() => setWallpaperModalOpen(true)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                >
                  <Palette className="w-3.5 h-3.5" />
                  Chat Wallpaper
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Compact Chat Header with E2EE Lock Badge + Truncated Safety Fingerprint */}
            <header className="shrink-0 px-3 sm:px-5 py-2.5 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 pt-safe">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setActivePeerUid(null)}
                  aria-label="Back to encrypted chats"
                  className="md:hidden min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <MemberAvatar
                  src={activePeer.photoURL || ''}
                  name={activePeer.displayName || 'Contact'}
                  size="sm"
                />

                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {activePeer.displayName || 'NOVA User'}
                  </p>
                  <button
                    type="button"
                    onClick={() => safetyFingerprint && setFingerprintModalOpen(true)}
                    disabled={!safetyFingerprint}
                    className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline max-w-full truncate disabled:opacity-75"
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      End-to-End Encrypted (AES-256-GCM)
                      {safetyFingerprint ? ` · ${safetyFingerprint.shortCode}` : ''}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setWallpaperModalOpen(true)}
                  title="Chat Wallpaper"
                  aria-label="Customize Chat Wallpaper"
                  className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                >
                  <Palette className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setBackupModalOpen(true)}
                  title="Security & Key Backup"
                  aria-label="Security and Key Backup"
                  className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span className="hidden sm:inline whitespace-nowrap">Security &amp; Backup</span>
                </button>
              </div>
            </header>

            {/* Scrollable Decrypted Messages Area */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5">
              {/* Quiet Encryption Notice */}
              <div className="flex justify-center pb-2">
                <button
                  type="button"
                  onClick={() => safetyFingerprint && setFingerprintModalOpen(true)}
                  className="max-w-md rounded-2xl bg-white/85 dark:bg-[#0B1120]/85 backdrop-blur-md border border-slate-200/80 dark:border-white/10 px-4 py-2 text-center text-[11px] text-slate-600 dark:text-slate-300 shadow-sm hover:border-emerald-500/40 transition-colors"
                >
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                    <Lock className="w-3 h-3" />
                    End-to-End Encrypted (AES-256-GCM)
                  </span>
                  {safetyFingerprint && (
                    <span className="block font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Safety Fingerprint: {safetyFingerprint.shortCode} · Tap to verify
                    </span>
                  )}
                </button>
              </div>

              {derivingSecret || decryptingMessages ? (
                <div className="flex items-center justify-center py-8 gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                  <span>
                    {derivingSecret
                      ? 'Deriving shared AES-256-GCM key locally...'
                      : 'Decrypting messages locally...'}
                  </span>
                </div>
              ) : !activePeer.publicKey ? (
                <div className="max-w-sm mx-auto rounded-2xl bg-white/90 dark:bg-[#0B1120]/90 border border-amber-500/35 p-4 text-center text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">Contact has not published an E2EE public key yet</p>
                  <p className="text-[11px] opacity-85">
                    Once {activePeer.displayName} opens Private E2EE Chats, their ECDH public key
                    will appear automatically.
                  </p>
                </div>
              ) : decryptedMessages.length === 0 ? (
                <div className="text-center py-10 text-xs text-slate-500 dark:text-slate-400">
                  No messages yet. Send an encrypted message below.
                </div>
              ) : (
                decryptedMessages.map((msg) => {
                  const isMine = msg.senderId === uid;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[68%] rounded-2xl px-3.5 py-2 shadow-sm ${
                          msg.decryptionFailed
                            ? 'bg-amber-50/95 dark:bg-amber-950/60 border border-amber-500/35 text-amber-900 dark:text-amber-200'
                            : isMine
                              ? 'rounded-tr-sm bg-gradient-to-br from-blue-600 to-indigo-600 text-white'
                              : 'rounded-tl-sm bg-white/95 dark:bg-[#131B31]/95 border border-slate-200/80 dark:border-white/10 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {msg.decryptionFailed ? (
                          <p className="text-xs italic flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            Encrypted with an older key
                          </p>
                        ) : (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {msg.plaintext}
                          </p>
                        )}
                        <p
                          className={`text-[10px] text-right mt-1 tabular-nums ${
                            msg.decryptionFailed
                              ? 'text-amber-700/80 dark:text-amber-300/80'
                              : isMine
                                ? 'text-blue-100/80'
                                : 'text-slate-400'
                          }`}
                        >
                          {formatClockTime(msg.createdAt) || 'Sending...'}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {sendError && (
              <div className="mx-3 mb-2 px-3.5 py-2 rounded-xl border border-rose-500/35 bg-rose-500/15 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2 shrink-0">
                <span>{sendError}</span>
                <button type="button" onClick={() => setSendError('')}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Fixed Bottom Message Composer */}
            <form
              onSubmit={handleSendMessage}
              className="shrink-0 px-3 sm:px-4 py-2.5 pb-safe bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-white/[0.08] flex items-center gap-2"
            >
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={!sharedKey || sending || !privateKeyJwk}
                placeholder={
                  !privateKeyJwk
                    ? 'Restore your private key to send messages...'
                    : !activePeer.publicKey
                      ? 'Waiting for recipient public key...'
                      : derivingSecret
                        ? 'Deriving encryption key...'
                        : `Encrypted message to ${activePeer.displayName}...`
                }
                maxLength={4000}
                className="flex-1 min-w-0 min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-[#121B33] border border-slate-200/80 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!draft.trim() || !sharedKey || sending}
                aria-label="Send encrypted message"
                className="min-w-[44px] min-h-[44px] px-4 rounded-2xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-all"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </form>
          </>
        )}
      </section>

      {/* Security & Key Backup Modal */}
      <SecurityBackupModal
        open={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        hasLocalKey={Boolean(privateKeyJwk)}
        hasCloudBackup={hasCloudBackup}
        publicKeyJwk={publicKeyJwk}
        mustRestore={mustRestore}
        onCreateBackup={handleCreateBackup}
        onRestoreBackup={handleRestoreBackup}
        onResetAndRegenerateKey={handleResetAndRegenerateKey}
      />

      {/* Quick Chat Wallpaper Modal */}
      {wallpaperModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setWallpaperModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Customize Chat Wallpaper"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-3xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-blue-500" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Chat Wallpaper
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setWallpaperModalOpen(false)}
                aria-label="Close wallpaper settings"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-[80dvh] overflow-y-auto">
              <WallpaperCustomizer compact />
            </div>
          </div>
        </div>
      )}

      {/* Safety Fingerprint Verification Modal */}
      {fingerprintModalOpen && safetyFingerprint && activePeer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setFingerprintModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Verify Safety Fingerprint"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Verify Safety Fingerprint
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFingerprintModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Compare this SHA-256 fingerprint derived from your and{' '}
              <strong>{activePeer.displayName}</strong>&apos;s ECDH P-256 public keys. If the codes
              match on both devices, your AES-256-GCM session is verified end-to-end.
            </p>
            <div className="p-4 rounded-2xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 font-mono text-sm font-semibold text-center tracking-wider text-slate-900 dark:text-emerald-300 tabular-nums leading-relaxed">
              {safetyFingerprint.fullCode}
            </div>
            <button
              type="button"
              onClick={() => void copyFingerprint()}
              className="w-full min-h-[44px] py-2.5 rounded-xl bg-slate-900 dark:bg-white/10 hover:bg-slate-800 dark:hover:bg-white/15 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              {copiedFingerprint ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copiedFingerprint ? 'Fingerprint Copied' : 'Copy Safety Fingerprint'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
