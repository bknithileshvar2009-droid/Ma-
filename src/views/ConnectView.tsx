import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Clock,
  History,
  Mic,
  MicOff,
  MonitorUp,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  SwitchCamera,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  makeSafeId,
  toMillis,
} from '../lib/firebase';
import type {
  CallParticipant,
  CallSession,
  CallSignal,
  Profile,
} from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface ConnectViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  calls: CallSession[];
  initialCallId?: string | null;
  onClearInitialCallId?: () => void;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  polite: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  restartedIce: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function useSpeakingMonitor(stream: MediaStream | undefined | null, enabled: boolean): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!stream || !enabled || stream.getAudioTracks().length === 0) {
      setSpeaking(false);
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let rafId = 0;
    let stopped = false;

    try {
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      let lastCheck = 0;
      const tick = (now: number) => {
        if (stopped) return;
        if (now - lastCheck > 140) {
          lastCheck = now;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          const avg = sum / data.length;
          setSpeaking(avg > 14);
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch {
      // AudioContext blocked or unsupported
    }

    return () => {
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (ctx) {
        void ctx.close().catch(() => {});
      }
    };
  }, [stream, enabled]);

  return speaking;
}

function RemoteMediaTile({
  participant,
  stream,
  connectionState,
  isHost,
  canModerate,
  onToggleMuteParticipant,
  onKickParticipant,
  onReconnectPeer,
}: {
  participant: CallParticipant;
  stream?: MediaStream;
  connectionState?: RTCPeerConnectionState;
  isHost: boolean;
  canModerate: boolean;
  onToggleMuteParticipant: (p: CallParticipant) => void;
  onKickParticipant: (uid: string) => void;
  onReconnectPeer: (uid: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const hasLiveVideoTrack = Boolean(
    stream &&
      stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
      (!participant.cameraOff || participant.screenSharing),
  );
  const isSpeaking = useSpeakingMonitor(stream, !participant.muted);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl || !stream) return;
    if (audioEl.srcObject !== stream) {
      audioEl.srcObject = stream;
    }
    audioEl
      .play()
      .then(() => setAudioBlocked(false))
      .catch(() => setAudioBlocked(true));
  }, [stream]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !stream) return;
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    void videoEl.play().catch(() => {});
  }, [stream, hasLiveVideoTrack]);

  const unlockAudio = () => {
    if (audioRef.current) {
      audioRef.current
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => {});
    }
  };

  const stateLabel =
    connectionState === 'connected'
      ? 'HD Connected'
      : connectionState === 'failed'
        ? 'Connection Failed'
        : connectionState === 'disconnected'
          ? 'Reconnecting...'
          : 'Connecting...';

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-slate-950 aspect-video flex flex-col items-center justify-center border transition-colors ${
        isSpeaking
          ? 'border-emerald-400 shadow-[0_0_24px_-6px_rgba(52,211,153,0.75)]'
          : 'border-white/15'
      }`}
    >
      {/* Always keep <audio> mounted so Voice Calls and Camera-Off participants are heard */}
      <audio ref={audioRef} autoPlay playsInline />

      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full object-cover ${hasLiveVideoTrack ? 'block' : 'hidden'}`}
      />

      {!hasLiveVideoTrack && (
        <div className="flex flex-col items-center gap-2 p-4 text-center">
          <div
            className={`rounded-full p-1 transition-all ${
              isSpeaking ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-slate-950' : ''
            }`}
          >
            <MemberAvatar
              src={participant.avatarUrl}
              name={participant.displayName}
              size="lg"
              isOnline
              showPresence
            />
          </div>
          <p className="text-sm font-semibold text-white">{participant.displayName}</p>
          <p className="text-[11px] font-mono text-slate-400">
            {participant.muted
              ? 'Muted'
              : participant.cameraOff
                ? 'Voice active · Camera off'
                : 'Voice connected'}
          </p>
        </div>
      )}

      {/* Top status bar */}
      <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-md text-[10px] font-mono ${
            connectionState === 'connected'
              ? 'text-emerald-300'
              : connectionState === 'failed'
                ? 'text-rose-300'
                : 'text-amber-300'
          }`}
        >
          <Wifi className="w-3 h-3" />
          {stateLabel}
        </span>

        <div className="flex items-center gap-1.5">
          {audioBlocked && (
            <button
              type="button"
              onClick={unlockAudio}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-medium"
            >
              <Volume2 className="w-3 h-3" />
              Tap for Audio
            </button>
          )}
          {connectionState !== 'connected' && (
            <button
              type="button"
              onClick={() => onReconnectPeer(participant.uid)}
              title="Retry peer connection"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10px]"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          )}
        </div>
      </div>

      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-black/70 backdrop-blur-md text-xs text-white">
        <span className="truncate font-medium">
          {participant.displayName} {isHost && '· Host'} {participant.screenSharing && '· Screen'}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {participant.muted ? (
            <MicOff className="w-3.5 h-3.5 text-rose-400" />
          ) : (
            <Mic
              className={`w-3.5 h-3.5 ${
                isSpeaking ? 'text-emerald-300 animate-pulse' : 'text-emerald-400'
              }`}
            />
          )}
          {canModerate && (
            <>
              <button
                type="button"
                onClick={() => onToggleMuteParticipant(participant)}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px]"
              >
                {participant.muted ? 'Unmute' : 'Mute'}
              </button>
              <button
                type="button"
                onClick={() => onKickParticipant(participant.uid)}
                className="px-2 py-0.5 rounded bg-rose-600/80 hover:bg-rose-500 text-[10px]"
              >
                Remove
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConnectView({
  currentUser,
  isAdmin,
  friends,
  calls,
  initialCallId,
  onClearInitialCallId,
}: ConnectViewProps) {
  const [title, setTitle] = useState('');
  const [callType, setCallType] = useState<'voice' | 'video' | 'group'>('video');
  const [selectedInvitees, setSelectedInvitees] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<CallParticipant[]>([]);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [showScreenConsent, setShowScreenConsent] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showDevicePanel, setShowDevicePanel] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedCamId, setSelectedCamId] = useState('');

  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [peerStates, setPeerStates] = useState<Record<string, RTCPeerConnectionState>>({});
  const [localStreamTick, setLocalStreamTick] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Record<string, PeerEntry>>({});
  const handledSignalsRef = useRef<Set<string>>(new Set());
  const autoJoinedCallIdRef = useRef<string | null>(null);

  const activeCall = useMemo(
    () => calls.find((c) => c.id === activeCallId && c.status !== 'ended') || null,
    [calls, activeCallId],
  );

  const localSpeaking = useSpeakingMonitor(localStreamRef.current, !muted && Boolean(activeCall));

  const liveCalls = useMemo(
    () =>
      calls
        .filter((c) => c.status !== 'ended')
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
    [calls],
  );

  const historyCalls = useMemo(
    () =>
      calls
        .filter((c) => c.status === 'ended')
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
    [calls],
  );

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(list.filter((d) => d.kind === 'audioinput'));
      setVideoInputs(list.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore device enumeration errors
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  // Keep local <video> attached whenever stream or active view updates
  useEffect(() => {
    const videoEl = localVideoRef.current;
    const activeStream = screenStreamRef.current || localStreamRef.current;
    if (videoEl && activeStream) {
      if (videoEl.srcObject !== activeStream) {
        videoEl.srcObject = activeStream;
      }
      void videoEl.play().catch(() => {});
    }
  }, [activeCallId, Boolean(activeCall), cameraOff, screenSharing, localStreamTick]);

  // Live duration timer while in a call
  useEffect(() => {
    if (!activeCall) {
      setElapsedSeconds(0);
      return;
    }
    const startMs = toMillis(activeCall.startedAt) || Date.now();
    const update = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [activeCall]);

  const closePeer = useCallback((peerUid: string) => {
    const entry = peersRef.current[peerUid];
    if (entry) {
      try {
        entry.pc.onnegotiationneeded = null;
        entry.pc.onicecandidate = null;
        entry.pc.ontrack = null;
        entry.pc.onconnectionstatechange = null;
        entry.pc.oniceconnectionstatechange = null;
        entry.pc.close();
      } catch {
        // ignore
      }
      delete peersRef.current[peerUid];
    }
    setRemoteStreams((prev) => {
      if (!(peerUid in prev)) return prev;
      const next = { ...prev };
      delete next[peerUid];
      return next;
    });
    setPeerStates((prev) => {
      if (!(peerUid in prev)) return prev;
      const next = { ...prev };
      delete next[peerUid];
      return next;
    });
  }, []);

  const cleanupRtc = useCallback(() => {
    Object.keys(peersRef.current).forEach((uid) => closePeer(uid));
    peersRef.current = {};
    handledSignalsRef.current.clear();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setRemoteStreams({});
    setPeerStates({});
    setScreenSharing(false);
    setLocalStreamTick((n) => n + 1);
  }, [closePeer]);

  useEffect(() => {
    return () => {
      cleanupRtc();
    };
  }, [cleanupRtc]);

  // If the host ended the active call remotely, tear down cleanly
  useEffect(() => {
    if (activeCallId && !activeCall && calls.some((c) => c.id === activeCallId && c.status === 'ended')) {
      cleanupRtc();
      setActiveCallId(null);
      setMediaNotice('The call has ended.');
    }
  }, [activeCallId, activeCall, calls, cleanupRtc]);

  const sendSignal = useCallback(
    async (callId: string, toUid: string, kind: CallSignal['kind'], payload: string) => {
      if (payload.length > 15950) return;
      await addDoc(collection(db, 'calls', callId, 'signals'), {
        callId,
        fromUid: currentUser.uid,
        toUid,
        kind,
        payload,
        createdAt: serverTimestamp(),
      });
    },
    [currentUser.uid],
  );

  const ensurePeerConnection = useCallback(
    (callId: string, peerUid: string): PeerEntry => {
      const existing = peersRef.current[peerUid];
      if (existing && existing.pc.signalingState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const entry: PeerEntry = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        polite: currentUser.uid < peerUid,
        pendingCandidates: [],
        restartedIce: false,
      };
      peersRef.current[peerUid] = entry;

      const localStream = localStreamRef.current;
      const screenStream = screenStreamRef.current;
      if (localStream) {
        localStream.getAudioTracks().forEach((track) => {
          pc.addTrack(track, localStream);
        });
        if (screenStream && screenStream.getVideoTracks()[0]) {
          pc.addTrack(screenStream.getVideoTracks()[0], screenStream);
        } else {
          localStream.getVideoTracks().forEach((track) => {
            pc.addTrack(track, localStream);
          });
        }
      } else if (screenStream) {
        screenStream.getTracks().forEach((track) => {
          pc.addTrack(track, screenStream);
        });
      }

      pc.ontrack = (ev) => {
        const incomingStream = ev.streams[0];
        setRemoteStreams((prev) => {
          const current = prev[peerUid];
          if (incomingStream) {
            // Merge into existing MediaStream so track additions stay live
            const merged = new MediaStream();
            const seen = new Set<string>();
            incomingStream.getTracks().forEach((t) => {
              merged.addTrack(t);
              seen.add(t.id);
            });
            if (current) {
              current.getTracks().forEach((t) => {
                if (!seen.has(t.id) && t.readyState === 'live') {
                  merged.addTrack(t);
                }
              });
            }
            return { ...prev, [peerUid]: merged };
          }
          const merged = current ? new MediaStream(current.getTracks()) : new MediaStream();
          if (!merged.getTracks().some((t) => t.id === ev.track.id)) {
            merged.addTrack(ev.track);
          }
          return { ...prev, [peerUid]: merged };
        });
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void sendSignal(callId, peerUid, 'candidate', JSON.stringify(ev.candidate.toJSON())).catch(
            () => {},
          );
        }
      };

      pc.onnegotiationneeded = async () => {
        if (pc.signalingState === 'closed') return;
        try {
          entry.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            await sendSignal(callId, peerUid, 'offer', JSON.stringify(pc.localDescription));
          }
        } catch {
          // ignore transient negotiation errors
        } finally {
          entry.makingOffer = false;
        }
      };

      const syncState = () => {
        setPeerStates((prev) => ({ ...prev, [peerUid]: pc.connectionState }));
        if (
          (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') &&
          !entry.restartedIce
        ) {
          entry.restartedIce = true;
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
        if (pc.connectionState === 'connected') {
          entry.restartedIce = false;
        }
      };

      pc.onconnectionstatechange = syncState;
      pc.oniceconnectionstatechange = syncState;
      syncState();

      return entry;
    },
    [currentUser.uid, sendSignal],
  );

  // Subscribe to participants & rule-compliant WebRTC signals inside active call
  useEffect(() => {
    if (!activeCallId || !activeCall) return;

    const unsubPart = onSnapshot(
      collection(db, 'calls', activeCallId, 'participants'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as CallParticipant);
        setParticipants(list);

        const activeUids = new Set(list.map((p) => p.uid));
        Object.keys(peersRef.current).forEach((uid) => {
          if (!activeUids.has(uid)) {
            closePeer(uid);
          }
        });
      },
      () => {},
    );

    const signalsQuery = query(
      collection(db, 'calls', activeCallId, 'signals'),
      where('toUid', '==', currentUser.uid),
    );

    const unsubSignals = onSnapshot(
      signalsQuery,
      async (snap) => {
        for (const change of snap.docChanges()) {
          if (change.type !== 'added') continue;
          const sig = { id: change.doc.id, ...(change.doc.data() as Omit<CallSignal, 'id'>) };
          if (sig.toUid !== currentUser.uid || handledSignalsRef.current.has(sig.id)) continue;
          handledSignalsRef.current.add(sig.id);

          try {
            const entry = ensurePeerConnection(activeCallId, sig.fromUid);
            const { pc } = entry;
            const parsed = JSON.parse(sig.payload) as Record<string, unknown>;

            if (sig.kind === 'offer' || sig.kind === 'answer') {
              const description = parsed as unknown as RTCSessionDescriptionInit;
              const readyForOffer =
                !entry.makingOffer &&
                (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
              const offerCollision = description.type === 'offer' && !readyForOffer;

              entry.ignoreOffer = !entry.polite && offerCollision;
              if (entry.ignoreOffer) {
                void deleteDoc(doc(db, 'calls', activeCallId, 'signals', sig.id)).catch(() => {});
                continue;
              }

              entry.isSettingRemoteAnswerPending = description.type === 'answer';
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(description));
              } finally {
                entry.isSettingRemoteAnswerPending = false;
              }

              // Drain buffered ICE candidates once remoteDescription is set
              while (entry.pendingCandidates.length > 0) {
                const candidate = entry.pendingCandidates.shift();
                if (candidate) {
                  await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
                }
              }

              if (description.type === 'offer') {
                await pc.setLocalDescription();
                if (pc.localDescription) {
                  await sendSignal(
                    activeCallId,
                    sig.fromUid,
                    'answer',
                    JSON.stringify(pc.localDescription),
                  );
                }
              }
            } else if (sig.kind === 'candidate') {
              const candidate = parsed as unknown as RTCIceCandidateInit;
              if (entry.ignoreOffer) {
                void deleteDoc(doc(db, 'calls', activeCallId, 'signals', sig.id)).catch(() => {});
                continue;
              }
              if (pc.remoteDescription && pc.remoteDescription.type) {
                await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
              } else {
                entry.pendingCandidates.push(candidate);
              }
            }

            void deleteDoc(doc(db, 'calls', activeCallId, 'signals', sig.id)).catch(() => {});
          } catch {
            // Ignore malformed or out-of-order transient signaling packets
          }
        }
      },
      () => {},
    );

    return () => {
      unsubPart();
      unsubSignals();
    };
  }, [activeCallId, Boolean(activeCall), currentUser.uid, closePeer, ensurePeerConnection, sendSignal]);

  // Initiate connections deterministically when participants change (higher UID sends initial offer even in listen-only mode)
  useEffect(() => {
    if (!activeCallId || !activeCall) return;
    for (const p of participants) {
      if (p.uid === currentUser.uid) continue;
      if (!peersRef.current[p.uid] && currentUser.uid > p.uid) {
        const entry = ensurePeerConnection(activeCallId, p.uid);
        // If no local tracks were added (listen-only), add recvonly transceivers so SDP negotiates media cleanly
        if (entry.pc.getTransceivers().length === 0) {
          entry.pc.addTransceiver('audio', { direction: 'recvonly' });
          if (activeCall.callType !== 'voice') {
            entry.pc.addTransceiver('video', { direction: 'recvonly' });
          }
        }
      }
    }
  }, [participants, activeCallId, activeCall, currentUser.uid, ensurePeerConnection]);

  const acquireLocalMedia = useCallback(
    async (wantVideo: boolean): Promise<{ audio: boolean; video: boolean }> => {
      setMediaNotice('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice(
          'Your browser requires HTTPS or a supported desktop/mobile browser for live microphone and camera calls.',
        );
        setMuted(true);
        setCameraOff(true);
        return { audio: false, video: false };
      }

      const audioConstraint: MediaTrackConstraints | boolean = selectedMicId
        ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true }
        : { echoCancellation: true, noiseSuppression: true };

      const videoConstraint: MediaTrackConstraints | boolean = wantVideo
        ? selectedCamId
          ? { deviceId: { exact: selectedCamId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }
        : false;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
          video: videoConstraint,
        });
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        setMuted(false);
        setCameraOff(!wantVideo || stream.getVideoTracks().length === 0);
        setLocalStreamTick((n) => n + 1);
        void refreshDevices();
        return { audio: stream.getAudioTracks().length > 0, video: stream.getVideoTracks().length > 0 };
      } catch (err) {
        // Fallback: if video camera failed/missing during video call, retry audio-only so voice still works
        if (wantVideo) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraint,
              video: false,
            });
            localStreamRef.current = audioOnly;
            setMuted(false);
            setCameraOff(true);
            setMediaNotice('Camera unavailable — joined with live voice audio.');
            setLocalStreamTick((n) => n + 1);
            void refreshDevices();
            return { audio: true, video: false };
          } catch {
            // fall through to listen-only
          }
        }

        const errName = (err as { name?: string })?.name || '';
        setMediaNotice(
          errName === 'NotAllowedError'
            ? 'Microphone/camera access was blocked. Allow browser permissions (or open in a standalone tab) to speak or share video — joined in listen-only mode.'
            : 'No microphone/camera detected — joined in listen-only mode.',
        );
        setMuted(true);
        setCameraOff(true);
        return { audio: false, video: false };
      }
    },
    [facingMode, refreshDevices, selectedCamId, selectedMicId],
  );

  const upsertSelfParticipant = async (
    callId: string,
    state: { muted: boolean; cameraOff: boolean; screenSharing: boolean },
  ) => {
    const partRef = doc(db, 'calls', callId, 'participants', currentUser.uid);
    const snap = await getDoc(partRef);
    if (snap.exists()) {
      await updateDoc(partRef, {
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl || '',
        muted: state.muted,
        cameraOff: state.cameraOff,
        screenSharing: state.screenSharing,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(partRef, {
        uid: currentUser.uid,
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl || '',
        muted: state.muted,
        cameraOff: state.cameraOff,
        screenSharing: state.screenSharing,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  };

  const handleStartCall = async (e: React.FormEvent) => {
    e.preventDefault();
    const otherFriends = friends.filter((f) => f.uid !== currentUser.uid);
    const invitees =
      selectedInvitees.length > 0
        ? selectedInvitees
        : otherFriends.map((f) => f.uid).slice(0, 20);

    setCreating(true);
    cleanupRtc();
    const callId = makeSafeId('call');
    const now = serverTimestamp();
    const wantVideo = callType !== 'voice';
    const mediaResult = await acquireLocalMedia(wantVideo);

    try {
      await setDoc(doc(db, 'calls', callId), {
        title: title.trim().slice(0, 80) || `${callType === 'voice' ? 'Voice' : 'Video'} Huddle`,
        callType,
        hostUid: currentUser.uid,
        hostName: currentUser.displayName,
        participantIds: [currentUser.uid],
        invitedUids: Array.from(new Set([currentUser.uid, ...invitees])).slice(0, 50),
        participantNames: [currentUser.displayName],
        screenShareUid: '',
        status: invitees.length > 0 ? 'ringing' : 'active',
        startedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'calls', callId, 'participants', currentUser.uid), {
        uid: currentUser.uid,
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl || '',
        muted: !mediaResult.audio,
        cameraOff: !mediaResult.video,
        screenSharing: false,
        joinedAt: now,
        updatedAt: now,
      });

      invitees.slice(0, 12).forEach((uid) => {
        batch.set(doc(db, 'notifications', makeSafeId('notif')), {
          recipientUid: uid,
          senderUid: currentUser.uid,
          type: 'call',
          title: `Incoming ${callType} call`,
          body: `${currentUser.displayName} invited you to "${title.trim() || 'MA² Connect'}"`,
          linkTab: 'connect',
          read: false,
          createdAt: now,
        });
      });

      await batch.commit();
      setActiveCallId(callId);
      setTitle('');
    } catch (err) {
      cleanupRtc();
      handleFirestoreError(err, OperationType.WRITE, `calls/${callId}`);
    } finally {
      setCreating(false);
    }
  };

  const handleJoinCall = useCallback(
    async (call: CallSession) => {
      if (activeCallId === call.id) return;
      cleanupRtc();
      const wantVideo = call.callType !== 'voice';
      const mediaResult = await acquireLocalMedia(wantVideo);
      const nextParticipants = Array.from(new Set([...call.participantIds, currentUser.uid])).slice(
        0,
        30,
      );
      const nextNames = Array.from(
        new Set([...(call.participantNames || []), currentUser.displayName]),
      ).slice(0, 50);

      try {
        await upsertSelfParticipant(call.id, {
          muted: !mediaResult.audio,
          cameraOff: !mediaResult.video,
          screenSharing: false,
        });
        await updateDoc(doc(db, 'calls', call.id), {
          participantIds: nextParticipants,
          participantNames: nextNames,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        setActiveCallId(call.id);
      } catch (err) {
        cleanupRtc();
        handleFirestoreError(err, OperationType.WRITE, `calls/${call.id}`);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeCallId, acquireLocalMedia, cleanupRtc, currentUser.avatarUrl, currentUser.displayName, currentUser.uid],
  );

  // Auto-join when opened from Incoming Call banner, Chat 2.0, or Friends
  useEffect(() => {
    if (!initialCallId) {
      autoJoinedCallIdRef.current = null;
      return;
    }
    if (autoJoinedCallIdRef.current === initialCallId) return;
    const target = calls.find((c) => c.id === initialCallId && c.status !== 'ended');
    if (!target) return;

    autoJoinedCallIdRef.current = initialCallId;
    if (target.hostUid === currentUser.uid || target.participantIds.includes(currentUser.uid)) {
      // Host or already in call list: ensure local media is active and enter stage
      if (!localStreamRef.current) {
        void acquireLocalMedia(target.callType !== 'voice').then((res) =>
          upsertSelfParticipant(target.id, {
            muted: !res.audio,
            cameraOff: !res.video,
            screenSharing: false,
          }).catch(() => {}),
        );
      }
      setActiveCallId(target.id);
    } else {
      void handleJoinCall(target);
    }
    onClearInitialCallId?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCallId, calls, currentUser.uid]);

  const handleLeaveCall = async () => {
    if (!activeCall) {
      cleanupRtc();
      setActiveCallId(null);
      return;
    }
    try {
      await deleteDoc(doc(db, 'calls', activeCall.id, 'participants', currentUser.uid));
      const remaining = activeCall.participantIds.filter((id) => id !== currentUser.uid);
      if (remaining.length === 0 || activeCall.hostUid === currentUser.uid) {
        await updateDoc(doc(db, 'calls', activeCall.id), {
          participantIds: remaining,
          screenShareUid: '',
          status: 'ended',
          endedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, 'calls', activeCall.id), {
          participantIds: remaining,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // ignore on leave
    } finally {
      cleanupRtc();
      setActiveCallId(null);
    }
  };

  const handleEndLiveCallFromList = async (call: CallSession) => {
    try {
      await updateDoc(doc(db, 'calls', call.id), {
        status: 'ended',
        screenShareUid: '',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (activeCallId === call.id) {
        cleanupRtc();
        setActiveCallId(null);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `calls/${call.id}`);
    }
  };

  const syncTrackToPeers = (kind: 'audio' | 'video', newTrack: MediaStreamTrack, stream: MediaStream) => {
    Object.values(peersRef.current).forEach(({ pc }) => {
      if (pc.signalingState === 'closed') return;
      const sender = pc.getSenders().find((s) => s.track?.kind === kind);
      if (sender) {
        void sender.replaceTrack(newTrack).catch(() => {});
      } else {
        pc.addTrack(newTrack, stream);
      }
    });
  };

  const toggleSelfMic = async () => {
    const nextMuted = !muted;
    const existingAudio = localStreamRef.current?.getAudioTracks() || [];

    if (!nextMuted && existingAudio.length === 0) {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: selectedMicId
            ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true }
            : { echoCancellation: true, noiseSuppression: true },
        });
        const newAudioTrack = micStream.getAudioTracks()[0];
        if (!localStreamRef.current) {
          localStreamRef.current = micStream;
        } else {
          localStreamRef.current.addTrack(newAudioTrack);
        }
        syncTrackToPeers('audio', newAudioTrack, localStreamRef.current);
        setMuted(false);
        setMediaNotice('');
        setLocalStreamTick((n) => n + 1);
      } catch {
        setMediaNotice('Unable to access microphone. Check browser permissions.');
        return;
      }
    } else {
      existingAudio.forEach((t) => {
        t.enabled = !nextMuted;
      });
      setMuted(nextMuted);
    }

    if (activeCall) {
      await updateDoc(doc(db, 'calls', activeCall.id, 'participants', currentUser.uid), {
        muted: nextMuted,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const toggleSelfCamera = async () => {
    const nextOff = !cameraOff;
    const existingVideo = localStreamRef.current?.getVideoTracks() || [];

    if (!nextOff && existingVideo.length === 0) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: selectedCamId
            ? { deviceId: { exact: selectedCamId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const newVideoTrack = camStream.getVideoTracks()[0];
        if (!localStreamRef.current) {
          localStreamRef.current = camStream;
        } else {
          localStreamRef.current.addTrack(newVideoTrack);
        }
        if (!screenSharing) {
          syncTrackToPeers('video', newVideoTrack, localStreamRef.current);
        }
        setCameraOff(false);
        setMediaNotice('');
        setLocalStreamTick((n) => n + 1);
      } catch {
        setMediaNotice('Unable to start camera. Check camera permissions or device availability.');
        return;
      }
    } else {
      existingVideo.forEach((t) => {
        t.enabled = !nextOff;
      });
      setCameraOff(nextOff);
    }

    if (activeCall) {
      await updateDoc(doc(db, 'calls', activeCall.id, 'participants', currentUser.uid), {
        cameraOff: nextOff,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const flipCamera = async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    if (cameraOff) return;
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;
      localStreamRef.current?.getVideoTracks().forEach((old) => {
        old.stop();
        localStreamRef.current?.removeTrack(old);
      });
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream([newTrack]);
      } else {
        localStreamRef.current.addTrack(newTrack);
      }
      if (!screenSharing) {
        syncTrackToPeers('video', newTrack, localStreamRef.current);
      }
      setLocalStreamTick((n) => n + 1);
    } catch {
      setMediaNotice('Could not switch camera on this device.');
    }
  };

  const handleSelectMic = async (deviceId: string) => {
    setSelectedMicId(deviceId);
    if (!localStreamRef.current || muted) return;
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId
          ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true }
          : true,
      });
      const newTrack = micStream.getAudioTracks()[0];
      if (!newTrack) return;
      localStreamRef.current.getAudioTracks().forEach((old) => {
        old.stop();
        localStreamRef.current?.removeTrack(old);
      });
      localStreamRef.current.addTrack(newTrack);
      syncTrackToPeers('audio', newTrack, localStreamRef.current);
      setLocalStreamTick((n) => n + 1);
    } catch {
      setMediaNotice('Could not switch microphone.');
    }
  };

  const handleSelectCam = async (deviceId: string) => {
    setSelectedCamId(deviceId);
    if (!localStreamRef.current || cameraOff) return;
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;
      localStreamRef.current.getVideoTracks().forEach((old) => {
        old.stop();
        localStreamRef.current?.removeTrack(old);
      });
      localStreamRef.current.addTrack(newTrack);
      if (!screenSharing) {
        syncTrackToPeers('video', newTrack, localStreamRef.current);
      }
      setLocalStreamTick((n) => n + 1);
    } catch {
      setMediaNotice('Could not switch camera.');
    }
  };

  const startConsentedScreenShare = async () => {
    setShowScreenConsent(false);
    if (!activeCall) return;
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = displayStream;
      setScreenSharing(true);
      setLocalStreamTick((n) => n + 1);

      const videoTrack = displayStream.getVideoTracks()[0];
      if (videoTrack) {
        syncTrackToPeers('video', videoTrack, displayStream);
        videoTrack.onended = () => {
          void stopScreenShare();
        };
      }

      await updateDoc(doc(db, 'calls', activeCall.id), {
        screenShareUid: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'calls', activeCall.id, 'participants', currentUser.uid), {
        screenSharing: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      setMediaNotice('Screen sharing permission was cancelled.');
    }
  };

  const stopScreenShare = async () => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setScreenSharing(false);
    setLocalStreamTick((n) => n + 1);

    const camTrack = !cameraOff ? localStreamRef.current?.getVideoTracks()[0] || null : null;
    Object.values(peersRef.current).forEach(({ pc }) => {
      if (pc.signalingState === 'closed') return;
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        void sender.replaceTrack(camTrack).catch(() => {});
      }
    });

    if (activeCall) {
      await updateDoc(doc(db, 'calls', activeCall.id), {
        screenShareUid: '',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await updateDoc(doc(db, 'calls', activeCall.id, 'participants', currentUser.uid), {
        screenSharing: false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const handleReconnectPeer = async (peerUid: string) => {
    if (!activeCall) return;
    closePeer(peerUid);
    const entry = ensurePeerConnection(activeCall.id, peerUid);
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer({ iceRestart: true });
      await entry.pc.setLocalDescription(offer);
      if (entry.pc.localDescription) {
        await sendSignal(activeCall.id, peerUid, 'offer', JSON.stringify(entry.pc.localDescription));
      }
    } catch {
      // ignore
    } finally {
      entry.makingOffer = false;
    }
  };

  const handleInviteMoreFriend = async (friendUid: string) => {
    if (!activeCall) return;
    if (activeCall.invitedUids.includes(friendUid)) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'calls', activeCall.id), {
        invitedUids: Array.from(new Set([...activeCall.invitedUids, friendUid])).slice(0, 50),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'notifications', makeSafeId('notif')), {
        recipientUid: friendUid,
        senderUid: currentUser.uid,
        type: 'call',
        title: `Incoming ${activeCall.callType} call`,
        body: `${currentUser.displayName} invited you to join "${activeCall.title}"`,
        linkTab: 'connect',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `calls/${activeCall.id}`);
    }
  };

  const isHostOrAdmin = Boolean(activeCall && (activeCall.hostUid === currentUser.uid || isAdmin));

  const toggleInvitee = (uid: string) => {
    setSelectedInvitees((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  return (
    <div className="space-y-6">
      {/* Active Meeting Stage */}
      {activeCall && (
        <section className="ma2-glass rounded-3xl p-5 sm:p-6 space-y-5 border border-blue-500/35">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-emerald-500">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>LIVE {activeCall.callType.toUpperCase()} CALL</span>
                <span>·</span>
                <span className="tabular-nums">{formatDuration(elapsedSeconds)}</span>
                <span>·</span>
                <span>Host: {activeCall.hostName}</span>
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                {activeCall.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleSelfMic()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium ${
                  muted
                    ? 'bg-rose-600/20 border border-rose-500/40 text-rose-500'
                    : 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white'
                }`}
              >
                {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {muted ? 'Unmute' : 'Mute'}
              </button>

              <button
                type="button"
                onClick={() => void toggleSelfCamera()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium ${
                  cameraOff
                    ? 'bg-rose-600/20 border border-rose-500/40 text-rose-500'
                    : 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white'
                }`}
              >
                {cameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                {cameraOff ? 'Camera Off' : 'Camera On'}
              </button>

              {!cameraOff && (
                <button
                  type="button"
                  onClick={() => void flipCamera()}
                  title="Switch Front/Back Camera"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-800 dark:text-slate-100 text-xs font-medium"
                >
                  <SwitchCamera className="w-4 h-4" />
                  <span className="hidden sm:inline">Flip</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => (screenSharing ? void stopScreenShare() : setShowScreenConsent(true))}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium ${
                  screenSharing
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-800 dark:text-slate-100'
                }`}
              >
                <MonitorUp className="w-4 h-4" />
                {screenSharing ? 'Stop Share' : 'Share Screen'}
              </button>

              <button
                type="button"
                onClick={() => setShowInviteModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-800 dark:text-slate-100 text-xs font-medium"
              >
                <UserPlus className="w-4 h-4" />
                Invite
              </button>

              <button
                type="button"
                onClick={() => setShowDevicePanel((v) => !v)}
                aria-label="Audio and video settings"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium ${
                  showDevicePanel
                    ? 'bg-blue-600/20 border-blue-500/40 text-blue-600 dark:text-blue-300'
                    : 'border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-800 dark:text-slate-100'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void handleLeaveCall()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium"
              >
                <PhoneOff className="w-4 h-4" />
                {activeCall.hostUid === currentUser.uid ? 'End Call' : 'Leave'}
              </button>
            </div>
          </div>

          {showDevicePanel && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-black/30 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Microphone
                </label>
                <select
                  value={selectedMicId}
                  onChange={(e) => void handleSelectMic(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="">System Default Microphone</option>
                  {audioInputs.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Microphone ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Camera
                </label>
                <select
                  value={selectedCamId}
                  onChange={(e) => void handleSelectCam(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                >
                  <option value="">System Default Camera</option>
                  {videoInputs.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {mediaNotice && (
            <p className="text-xs px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300">
              {mediaNotice}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Local preview tile */}
            <div
              className={`relative rounded-2xl overflow-hidden bg-slate-950 aspect-video flex flex-col items-center justify-center border transition-colors ${
                localSpeaking
                  ? 'border-emerald-400 shadow-[0_0_24px_-6px_rgba(52,211,153,0.75)]'
                  : 'border-blue-500/40'
              }`}
            >
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${
                  !cameraOff || screenSharing ? 'block' : 'hidden'
                } ${!screenSharing && facingMode === 'user' ? '-scale-x-100' : ''}`}
              />

              {cameraOff && !screenSharing && (
                <div className="flex flex-col items-center gap-2 p-4 text-center">
                  <div
                    className={`rounded-full p-1 transition-all ${
                      localSpeaking
                        ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-slate-950'
                        : ''
                    }`}
                  >
                    <MemberAvatar
                      src={currentUser.avatarUrl}
                      name={currentUser.displayName}
                      size="lg"
                      isOnline
                      showPresence
                    />
                  </div>
                  <p className="text-sm font-semibold text-white">{currentUser.displayName} (You)</p>
                  <p className="text-[11px] font-mono text-slate-400">
                    {muted ? 'Muted · Camera off' : 'Voice active · Camera off'}
                  </p>
                </div>
              )}

              <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between px-3 py-1.5 rounded-xl bg-black/70 text-xs text-white">
                <span>You {screenSharing && '· Sharing Screen'}</span>
                {muted ? (
                  <MicOff className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <Mic
                    className={`w-3.5 h-3.5 ${
                      localSpeaking ? 'text-emerald-300 animate-pulse' : 'text-emerald-400'
                    }`}
                  />
                )}
              </div>
            </div>

            {participants
              .filter((p) => p.uid !== currentUser.uid)
              .map((p) => (
                <RemoteMediaTile
                  key={p.uid}
                  participant={p}
                  stream={remoteStreams[p.uid]}
                  connectionState={peerStates[p.uid]}
                  isHost={activeCall.hostUid === p.uid}
                  canModerate={isHostOrAdmin}
                  onToggleMuteParticipant={(target) => {
                    void updateDoc(doc(db, 'calls', activeCall.id, 'participants', target.uid), {
                      muted: !target.muted,
                      updatedAt: serverTimestamp(),
                    });
                  }}
                  onKickParticipant={(uid) => {
                    void deleteDoc(doc(db, 'calls', activeCall.id, 'participants', uid));
                    void updateDoc(doc(db, 'calls', activeCall.id), {
                      participantIds: activeCall.participantIds.filter((id) => id !== uid),
                      updatedAt: serverTimestamp(),
                    });
                  }}
                  onReconnectPeer={(uid) => void handleReconnectPeer(uid)}
                />
              ))}

            {participants.filter((p) => p.uid !== currentUser.uid).length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 aspect-video flex flex-col items-center justify-center p-6 text-center space-y-2 bg-slate-100/40 dark:bg-white/[0.02]">
                <PhoneCall className="w-6 h-6 text-blue-500 animate-pulse" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Waiting for friends to join...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Invited members receive a live banner &amp; notification to join right away.
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Start a Call + Active Invitations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleStartCall}
          className="lg:col-span-5 ma2-glass rounded-3xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-blue-500" />
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Start Private Call or Meeting
            </h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Call / Meeting Title
            </label>
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Evening Study Huddle or Weekend Catchup"
              className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Call Format
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'voice', label: 'Voice Call', icon: Mic },
                  { id: 'video', label: 'Video Call', icon: Video },
                  { id: 'group', label: 'Group Meet', icon: Users },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCallType(t.id)}
                    className={`py-2 px-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      callType === t.id
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Invite Friends ({selectedInvitees.length === 0 ? 'All Circle' : selectedInvitees.length})
            </label>
            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
              {friends
                .filter((f) => f.uid !== currentUser.uid)
                .map((f) => (
                  <label
                    key={f.uid}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs cursor-pointer"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <MemberAvatar
                        src={f.avatarUrl}
                        name={f.displayName}
                        size="xs"
                        isOnline={f.isOnline}
                        showPresence
                      />
                      <span className="truncate font-medium text-slate-900 dark:text-white">
                        {f.displayName}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={selectedInvitees.includes(f.uid)}
                      onChange={() => toggleInvitee(f.uid)}
                      className="w-4 h-4 accent-blue-600"
                    />
                  </label>
                ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
          >
            {creating
              ? 'Connecting...'
              : `Start ${callType === 'voice' ? 'Voice' : callType === 'video' ? 'Video' : 'Group'} Call`}
          </button>
        </form>

        {/* Active Calls + Meeting History */}
        <div className="lg:col-span-7 space-y-6">
          <section className="ma2-glass rounded-3xl p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Active Calls &amp; Invitations ({liveCalls.length})
            </h3>
            {liveCalls.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No active voice or video calls right now. Launch one to invite your friends!
              </p>
            ) : (
              <div className="space-y-3">
                {liveCalls.map((c) => {
                  const canEnd = c.hostUid === currentUser.uid || isAdmin;
                  return (
                    <div
                      key={c.id}
                      className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {c.title}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                          {c.callType.toUpperCase()} · Host: {c.hostName} · {c.participantIds.length}{' '}
                          active
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleJoinCall(c)}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                        >
                          {activeCallId === c.id ? 'In Call' : 'Join Call'}
                        </button>
                        {canEnd && (
                          <button
                            type="button"
                            onClick={() => void handleEndLiveCallFromList(c)}
                            className="px-3 py-2 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-xs font-medium"
                          >
                            End
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="ma2-glass rounded-3xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-violet-500" />
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Meeting History ({historyCalls.length})
              </h3>
            </div>
            {historyCalls.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Completed calls and group meetings appear here automatically.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-white/10 max-h-64 overflow-y-auto">
                {historyCalls.map((h) => (
                  <div key={h.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {h.title}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {h.callType} · Host: {h.hostName} · Participants:{' '}
                        {(h.participantNames || []).join(', ')}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatRelativeTime(h.startedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Invite Friends During Active Call Modal */}
      {showInviteModal && activeCall && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowInviteModal(false)}
        >
          <div
            className="ma2-glass rounded-3xl p-6 max-w-md w-full space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Invite Friends to Call
              </h3>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 text-xs"
              >
                Done
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-2">
              {friends
                .filter((f) => f.uid !== currentUser.uid)
                .map((f) => {
                  const invited = activeCall.invitedUids.includes(f.uid);
                  const joined = participants.some((p) => p.uid === f.uid);
                  return (
                    <div
                      key={f.uid}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <MemberAvatar
                          src={f.avatarUrl}
                          name={f.displayName}
                          size="xs"
                          isOnline={f.isOnline}
                          showPresence
                        />
                        <span className="truncate font-medium text-slate-900 dark:text-white">
                          {f.displayName}
                        </span>
                      </div>
                      {joined ? (
                        <span className="text-emerald-500 font-mono text-[11px]">In Call</span>
                      ) : invited ? (
                        <span className="text-slate-400 font-mono text-[11px]">Invited</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleInviteMoreFriend(f.uid)}
                          className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium"
                        >
                          Ring
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Explicit Screen Share Consent Modal */}
      {showScreenConsent && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowScreenConsent(false)}
        >
          <div
            className="ma2-glass rounded-3xl p-6 max-w-md w-full space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-blue-500">
              <Shield className="w-5 h-5" />
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Confirm Screen Sharing
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              By proceeding, your selected browser tab, window, or screen will be broadcast live to
              everyone inside this private MA² Connect call.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowScreenConsent(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void startConsentedScreenShare()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                I Consent — Share Screen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
