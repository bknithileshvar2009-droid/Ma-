import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  Archive,
  CheckCircle2,
  CircleDot,
  Clock,
  Copy,
  Download,
  History,
  KeyRound,
  Lock,
  LogIn,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Move,
  PhoneCall,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Square,
  SwitchCamera,
  Trash2,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  formatRelativeTime,
  handleFirestoreError,
  makeSafeId,
  toMillis,
} from '../lib/firebase';
import { uploadCallRecording } from '../lib/media';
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
  isFloatingPip?: boolean;
  onActiveCallChange?: (callId: string | null) => void;
  onMinimizeToPip?: () => void;
  onOpenConnect?: () => void;
  onOpenArchive?: () => void;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  polite: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  restartedIce: boolean;
  negotiateTimer: number | null;
}

interface RecordedArtifact {
  blob: Blob;
  previewUrl: string;
  kind: 'audio' | 'video';
  durationSec: number;
  callTitle: string;
  participantUids: string[];
  participantNames: string[];
}

interface IceDiagResult {
  ranAt: string;
  running: boolean;
  secureContext: boolean;
  micCount: number;
  camCount: number;
  micPermission: string;
  camPermission: string;
  signalingOk: boolean;
  signalingLatencyMs: number | null;
  iceGatherLatencyMs: number | null;
  hostCandidates: number;
  srflxCandidates: number;
  relayCandidates: number;
  protocols: string[];
  stunSummary: string;
  turnSummary: string;
  verdict: 'ready' | 'warning' | 'error';
  verdictMessage: string;
}

type PipCorner = 'bottom-right' | 'bottom-left' | 'top-right';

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

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

/**
 * Always-mounted remote audio player kept active across Full Stage and Floating PiP transitions.
 * Uses sr-only instead of display:none so mobile Chrome/Safari never throttle audio playback,
 * supports setSinkId for speaker routing, and auto-resumes on first user touch if autoplay was blocked.
 */
function RemoteAudioElement({
  stream,
  sinkId,
  onAutoplayBlocked,
}: {
  stream: MediaStream;
  sinkId?: string;
  onAutoplayBlocked: (blocked: boolean) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;

    if (audioEl.srcObject !== stream) {
      audioEl.srcObject = stream;
    }
    audioEl.muted = false;
    audioEl.volume = 1;

    const sinkCapable = audioEl as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (sinkId && typeof sinkCapable.setSinkId === 'function') {
      void sinkCapable.setSinkId(sinkId).catch(() => {});
    }

    let blocked = false;
    const tryPlay = () => {
      void audioEl
        .play()
        .then(() => {
          blocked = false;
          onAutoplayBlocked(false);
        })
        .catch(() => {
          blocked = true;
          onAutoplayBlocked(true);
        });
    };

    tryPlay();

    const onTrackAdded = () => tryPlay();
    stream.addEventListener('addtrack', onTrackAdded);
    const audioTracks = stream.getAudioTracks();
    audioTracks.forEach((t) => t.addEventListener('unmute', onTrackAdded));

    const resumeOnGesture = () => {
      if (blocked || audioEl.paused) {
        tryPlay();
      }
    };
    window.addEventListener('pointerdown', resumeOnGesture, { passive: true });
    window.addEventListener('touchstart', resumeOnGesture, { passive: true });

    return () => {
      stream.removeEventListener('addtrack', onTrackAdded);
      audioTracks.forEach((t) => t.removeEventListener('unmute', onTrackAdded));
      window.removeEventListener('pointerdown', resumeOnGesture);
      window.removeEventListener('touchstart', resumeOnGesture);
    };
  }, [stream, sinkId, onAutoplayBlocked]);

  return <audio ref={audioRef} autoPlay playsInline className="sr-only" />;
}

function RemoteMediaTile({
  participant,
  stream,
  trackVersion = 0,
  connectionState,
  audioBlocked,
  onUnlockAudio,
  isHost,
  canModerate,
  onToggleMuteParticipant,
  onKickParticipant,
  onReconnectPeer,
}: {
  participant: CallParticipant;
  stream?: MediaStream;
  trackVersion?: number;
  connectionState?: RTCPeerConnectionState;
  audioBlocked: boolean;
  onUnlockAudio: () => void;
  isHost: boolean;
  canModerate: boolean;
  onToggleMuteParticipant: (p: CallParticipant) => void;
  onKickParticipant: (uid: string) => void;
  onReconnectPeer: (uid: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [, setTrackTick] = useState(0);

  const liveVideoTracks = stream
    ? stream.getVideoTracks().filter((t) => t.readyState === 'live' && t.enabled)
    : [];
  const hasLiveVideoTrack = Boolean(
    liveVideoTracks.length > 0 &&
      (!participant.cameraOff ||
        participant.screenSharing ||
        liveVideoTracks.some((t) => !t.muted)),
  );
  const isSpeaking = useSpeakingMonitor(stream, !participant.muted);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !stream) return;
    videoEl.muted = true;
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    const playVideo = () => {
      if (videoEl.paused || videoEl.readyState >= 2) {
        void videoEl.play().catch(() => {});
      }
    };
    playVideo();

    const bump = () => {
      setTrackTick((n) => n + 1);
      playVideo();
    };
    const resumeOnGesture = () => {
      if (videoEl.paused) {
        void videoEl.play().catch(() => {});
      }
    };
    const vTracks = stream.getVideoTracks();
    vTracks.forEach((t) => {
      t.addEventListener('unmute', bump);
      t.addEventListener('mute', bump);
      t.addEventListener('ended', bump);
    });
    stream.addEventListener('addtrack', bump);
    stream.addEventListener('removetrack', bump);
    window.addEventListener('pointerdown', resumeOnGesture, { passive: true });
    window.addEventListener('touchstart', resumeOnGesture, { passive: true });
    return () => {
      vTracks.forEach((t) => {
        t.removeEventListener('unmute', bump);
        t.removeEventListener('mute', bump);
        t.removeEventListener('ended', bump);
      });
      stream.removeEventListener('addtrack', bump);
      stream.removeEventListener('removetrack', bump);
      window.removeEventListener('pointerdown', resumeOnGesture);
      window.removeEventListener('touchstart', resumeOnGesture);
    };
  }, [stream, trackVersion, hasLiveVideoTrack]);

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
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => {
          void e.currentTarget.play().catch(() => {});
        }}
        onCanPlay={(e) => {
          void e.currentTarget.play().catch(() => {});
        }}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          hasLiveVideoTrack ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {!hasLiveVideoTrack && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center bg-slate-950">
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
              onClick={onUnlockAudio}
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
  isFloatingPip = false,
  onActiveCallChange,
  onMinimizeToPip,
  onOpenConnect,
  onOpenArchive,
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
  const [pipCorner, setPipCorner] = useState<PipCorner>('bottom-right');
  const [audioBlockedPeers, setAudioBlockedPeers] = useState<Record<string, boolean>>({});

  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('');
  const [selectedCamId, setSelectedCamId] = useState('');

  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [remoteTrackVersions, setRemoteTrackVersions] = useState<Record<string, number>>({});
  const [peerStates, setPeerStates] = useState<Record<string, RTCPeerConnectionState>>({});
  const [localStreamTick, setLocalStreamTick] = useState(0);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordKind, setRecordKind] = useState<'audio' | 'video'>('video');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedArtifact, setRecordedArtifact] = useState<RecordedArtifact | null>(null);
  const [recordingVisibility, setRecordingVisibility] = useState<'restricted' | 'circle'>('restricted');
  const [savingRecording, setSavingRecording] = useState(false);
  const [recordingSavedMsg, setRecordingSavedMsg] = useState('');
  const [recordingError, setRecordingError] = useState('');

  // Diagnostic Connection Tester & Pre-call Live Camera Preview state
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [iceDiag, setIceDiag] = useState<IceDiagResult | null>(null);
  const [preCallCamOpen, setPreCallCamOpen] = useState(false);
  const [preCallCamErr, setPreCallCamErr] = useState('');
  const preCallVideoRef = useRef<HTMLVideoElement | null>(null);
  const preCallStreamRef = useRef<MediaStream | null>(null);

  // Audio Hardware Check state
  const [micTesting, setMicTesting] = useState(false);
  const [micTestLevel, setMicTestLevel] = useState(0);
  const [micTestMsg, setMicTestMsg] = useState('');
  const micTestStreamRef = useRef<MediaStream | null>(null);
  const micTestRafRef = useRef<number | null>(null);

  // Room / Meeting Code join state
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinCodeError, setJoinCodeError] = useState('');
  const [joiningByCode, setJoiningByCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Record<string, PeerEntry>>({});
  const remoteStreamsRef = useRef<Record<string, MediaStream>>({});
  const signalQueueRef = useRef<Record<string, Promise<void>>>({});
  const handledSignalsRef = useRef<Set<string>>(new Set());
  const autoJoinedCallIdRef = useRef<string | null>(null);
  const rtcConfigRef = useRef<RTCConfiguration>(RTC_CONFIG);
  const iceFetchedRef = useRef(false);
  const hasTurnConfiguredRef = useRef(false);

  // Recording refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordAudioCtxRef = useRef<AudioContext | null>(null);
  const recordDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const connectedAudioTrackIdsRef = useRef<Set<string>>(new Set());
  const recordCanvasTimerRef = useRef<number | null>(null);
  const recordHelperVideosRef = useRef<HTMLVideoElement[]>([]);
  const recordStartedAtRef = useRef<number>(0);

  const activeCall = useMemo(
    () => calls.find((c) => c.id === activeCallId && c.status !== 'ended') || null,
    [calls, activeCallId],
  );

  // Notify App.tsx when call goes live or ends so ConnectView stays mounted for Floating PiP
  useEffect(() => {
    onActiveCallChange?.(activeCall ? activeCall.id : null);
  }, [activeCall, onActiveCallChange]);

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
      setAudioOutputs(list.filter((d) => d.kind === 'audiooutput'));
      setVideoInputs(list.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore device enumeration errors
    }
  }, []);

  const fetchIceServers = useCallback(async (force = false) => {
    if (iceFetchedRef.current && !force) return rtcConfigRef.current;
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return rtcConfigRef.current;
      const resp = await fetch('/api/webrtc/ice-servers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) return rtcConfigRef.current;
      const data = (await resp.json()) as {
        iceServers?: RTCIceServer[];
        hasTurn?: boolean;
      };
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        rtcConfigRef.current = {
          iceServers: data.iceServers,
          iceCandidatePoolSize: 4,
        };
        hasTurnConfiguredRef.current = Boolean(data.hasTurn);
        iceFetchedRef.current = true;
      }
    } catch {
      // Keep default STUN servers if endpoint is temporarily unavailable
    }
    return rtcConfigRef.current;
  }, []);

  useEffect(() => {
    void refreshDevices();
    void fetchIceServers();
  }, [refreshDevices, fetchIceServers]);

  // Keep local <video> attached whenever stream or active view updates
  useEffect(() => {
    const videoEl = localVideoRef.current;
    const activeStream = screenStreamRef.current || localStreamRef.current;
    if (videoEl && activeStream) {
      videoEl.muted = true;
      if (videoEl.srcObject !== activeStream) {
        videoEl.srcObject = activeStream;
      }
      void videoEl.play().catch(() => {});
    }
  }, [activeCallId, Boolean(activeCall), isFloatingPip, cameraOff, screenSharing, localStreamTick]);

  // Pre-call live camera preview lifecycle
  useEffect(() => {
    const stopPreview = () => {
      if (preCallStreamRef.current) {
        preCallStreamRef.current.getTracks().forEach((t) => t.stop());
        preCallStreamRef.current = null;
      }
      if (preCallVideoRef.current) {
        preCallVideoRef.current.srcObject = null;
      }
    };

    if (!preCallCamOpen || activeCallId) {
      stopPreview();
      return;
    }

    let cancelled = false;
    setPreCallCamErr('');
    const startPreview = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPreCallCamErr('Browser requires HTTPS or camera permissions for live preview.');
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: selectedCamId
              ? { deviceId: { exact: selectedCamId }, width: { ideal: 1280 }, height: { ideal: 720 } }
              : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        preCallStreamRef.current = stream;
        if (preCallVideoRef.current) {
          preCallVideoRef.current.srcObject = stream;
          void preCallVideoRef.current.play().catch(() => {});
        }
        void refreshDevices();
      } catch (err) {
        if (!cancelled) {
          const errName = (err as { name?: string })?.name || '';
          setPreCallCamErr(
            errName === 'NotAllowedError'
              ? 'Camera permission blocked. Allow camera access in browser settings.'
              : 'No live camera detected on this device.',
          );
        }
      }
    };

    void startPreview();
    return () => {
      cancelled = true;
      stopPreview();
    };
  }, [preCallCamOpen, activeCallId, facingMode, selectedCamId, refreshDevices]);

  // Pick best stream to show inside Floating PiP preview window
  const primaryRemoteWithVideo = useMemo(() => {
    const others = participants.filter((p) => p.uid !== currentUser.uid);
    const screenSharer = others.find(
      (p) =>
        p.screenSharing &&
        remoteStreams[p.uid]?.getVideoTracks().some((t) => t.readyState === 'live'),
    );
    if (screenSharer) return { participant: screenSharer, stream: remoteStreams[screenSharer.uid] };
    const camOn = others.find(
      (p) =>
        !p.cameraOff &&
        remoteStreams[p.uid]?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled),
    );
    if (camOn) return { participant: camOn, stream: remoteStreams[camOn.uid] };
    return others[0] ? { participant: others[0], stream: remoteStreams[others[0].uid] } : null;
  }, [participants, currentUser.uid, remoteStreams]);

  useEffect(() => {
    if (!isFloatingPip || !pipVideoRef.current) return;
    const streamToShow =
      primaryRemoteWithVideo?.stream &&
      primaryRemoteWithVideo.stream.getVideoTracks().some((t) => t.readyState === 'live') &&
      (!primaryRemoteWithVideo.participant.cameraOff ||
        primaryRemoteWithVideo.participant.screenSharing)
        ? primaryRemoteWithVideo.stream
        : !cameraOff || screenSharing
          ? screenStreamRef.current || localStreamRef.current
          : null;

    if (streamToShow) {
      if (pipVideoRef.current.srcObject !== streamToShow) {
        pipVideoRef.current.srcObject = streamToShow;
      }
      void pipVideoRef.current.play().catch(() => {});
    }
  }, [isFloatingPip, primaryRemoteWithVideo, cameraOff, screenSharing, localStreamTick]);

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

  // Live recording timer
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setRecordSeconds(Math.max(0, Math.floor((Date.now() - recordStartedAtRef.current) / 1000)));
    }, 500);
    return () => window.clearInterval(id);
  }, [isRecording]);

  // Connect any newly arriving remote audio tracks while recording is active
  useEffect(() => {
    if (!isRecording || !recordAudioCtxRef.current || !recordDestRef.current) return;
    const ctx = recordAudioCtxRef.current;
    const dest = recordDestRef.current;

    const attachAudioTracks = (s: MediaStream | null | undefined) => {
      if (!s) return;
      s.getAudioTracks().forEach((track) => {
        if (connectedAudioTrackIdsRef.current.has(track.id)) return;
        try {
          const src = ctx.createMediaStreamSource(new MediaStream([track]));
          src.connect(dest);
          connectedAudioTrackIdsRef.current.add(track.id);
        } catch {
          // ignore unsupported track
        }
      });
    };

    attachAudioTracks(localStreamRef.current);
    Object.values(remoteStreams).forEach((s) => attachAudioTracks(s));
  }, [isRecording, remoteStreams, localStreamTick]);

  const teardownRecordingPipeline = useCallback(() => {
    if (recordCanvasTimerRef.current) {
      window.clearInterval(recordCanvasTimerRef.current);
      recordCanvasTimerRef.current = null;
    }
    recordHelperVideosRef.current.forEach((v) => {
      v.pause();
      v.srcObject = null;
    });
    recordHelperVideosRef.current = [];
    connectedAudioTrackIdsRef.current.clear();
    if (recordAudioCtxRef.current) {
      void recordAudioCtxRef.current.close().catch(() => {});
      recordAudioCtxRef.current = null;
    }
    recordDestRef.current = null;
  }, []);

  const stopCallRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        teardownRecordingPipeline();
      }
    } else {
      teardownRecordingPipeline();
    }
    setIsRecording(false);
  }, [teardownRecordingPipeline]);

  const startCallRecording = async (kind: 'audio' | 'video') => {
    if (!activeCall || isRecording) return;
    setRecordingError('');
    setRecordingSavedMsg('');
    if (recordedArtifact?.previewUrl) {
      URL.revokeObjectURL(recordedArtifact.previewUrl);
      setRecordedArtifact(null);
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        setRecordingError('Web Audio recording is not supported in this browser.');
        return;
      }

      const ctx = new AudioCtx();
      const dest = ctx.createMediaStreamDestination();
      recordAudioCtxRef.current = ctx;
      recordDestRef.current = dest;
      connectedAudioTrackIdsRef.current.clear();

      // Keep audio stream alive even if all mics are muted
      const silentOsc = ctx.createOscillator();
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0.00001;
      silentOsc.connect(silentGain);
      silentGain.connect(dest);
      silentOsc.start();

      const connectAudioStream = (s: MediaStream | null | undefined) => {
        if (!s) return;
        s.getAudioTracks().forEach((track) => {
          if (connectedAudioTrackIdsRef.current.has(track.id)) return;
          try {
            const src = ctx.createMediaStreamSource(new MediaStream([track]));
            src.connect(dest);
            connectedAudioTrackIdsRef.current.add(track.id);
          } catch {
            // ignore
          }
        });
      };

      connectAudioStream(localStreamRef.current);
      Object.values(remoteStreams).forEach((s) => connectAudioStream(s));

      const finalStream = new MediaStream();
      dest.stream.getAudioTracks().forEach((t) => finalStream.addTrack(t));

      if (kind === 'video') {
        const canvas = document.createElement('canvas');
        canvas.width = 854;
        canvas.height = 480;
        const c2d = canvas.getContext('2d');

        if (c2d) {
          const drawFrame = () => {
            c2d.fillStyle = '#070B14';
            c2d.fillRect(0, 0, canvas.width, canvas.height);

            // Gather live video elements from DOM or stream helpers
            const activeSources: Array<{ label: string; videoEl: HTMLVideoElement | null }> = [];
            const remoteVideos: Array<{ label: string; stream: MediaStream }> = [];
            Object.entries(remoteStreams).forEach(([uid, stream]) => {
              if (stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)) {
                const p = participants.find((item) => item.uid === uid);
                remoteVideos.push({ label: p?.displayName || 'Friend', stream });
              }
            });

            const localLive = screenStreamRef.current || localStreamRef.current;
            const localHasVideo = Boolean(
              localLive &&
                localLive.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
                (!cameraOff || screenSharing),
            );

            // Ensure helper video elements match active video streams
            const neededStreams = [
              ...remoteVideos.map((r) => ({ label: r.label, stream: r.stream })),
              ...(localHasVideo && localLive ? [{ label: 'You', stream: localLive }] : []),
            ];

            while (recordHelperVideosRef.current.length < neededStreams.length) {
              const v = document.createElement('video');
              v.muted = true;
              v.playsInline = true;
              v.autoplay = true;
              recordHelperVideosRef.current.push(v);
            }

            neededStreams.forEach((item, idx) => {
              const v = recordHelperVideosRef.current[idx];
              if (v.srcObject !== item.stream) {
                v.srcObject = item.stream;
                void v.play().catch(() => {});
              }
              activeSources.push({ label: item.label, videoEl: v });
            });

            if (activeSources.length === 0) {
              c2d.fillStyle = '#E2E8F0';
              c2d.font = 'bold 24px sans-serif';
              c2d.textAlign = 'center';
              c2d.fillText(activeCall.title, canvas.width / 2, canvas.height / 2 - 10);
              c2d.fillStyle = '#60A5FA';
              c2d.font = '14px monospace';
              c2d.fillText('MA² Connect Audio Recording', canvas.width / 2, canvas.height / 2 + 22);
            } else {
              const cols = activeSources.length === 1 ? 1 : 2;
              const rows = Math.ceil(activeSources.length / cols);
              const cellW = canvas.width / cols;
              const cellH = canvas.height / rows;

              activeSources.forEach((src, i) => {
                const col = i % cols;
                const row = Math.floor(i / cols);
                const x = col * cellW;
                const y = row * cellH;
                if (src.videoEl && src.videoEl.readyState >= 2) {
                  c2d.drawImage(src.videoEl, x + 4, y + 4, cellW - 8, cellH - 8);
                }
                c2d.fillStyle = 'rgba(0,0,0,0.65)';
                c2d.fillRect(x + 12, y + cellH - 32, 160, 22);
                c2d.fillStyle = '#FFFFFF';
                c2d.font = '12px sans-serif';
                c2d.textAlign = 'left';
                c2d.fillText(src.label.slice(0, 20), x + 18, y + cellH - 17);
              });
            }

            // Stamp subtle MA² badge
            c2d.fillStyle = 'rgba(15, 23, 42, 0.78)';
            c2d.fillRect(14, 14, 145, 24);
            c2d.fillStyle = '#F87171';
            c2d.beginPath();
            c2d.arc(28, 26, 4.5, 0, Math.PI * 2);
            c2d.fill();
            c2d.fillStyle = '#F8FAFC';
            c2d.font = '11px monospace';
            c2d.textAlign = 'left';
            c2d.fillText(`MA² REC · ${activeCall.title.slice(0, 12)}`, 39, 30);
          };

          drawFrame();
          recordCanvasTimerRef.current = window.setInterval(drawFrame, 50);
          const canvasStream = canvas.captureStream(20);
          canvasStream.getVideoTracks().forEach((t) => finalStream.addTrack(t));
        }
      }

      const candidateMimes =
        kind === 'video'
          ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
          : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const chosenMime = candidateMimes.find((m) => MediaRecorder.isTypeSupported(m));

      const recorder = chosenMime
        ? new MediaRecorder(finalStream, { mimeType: chosenMime })
        : new MediaRecorder(finalStream);

      recordChunksRef.current = [];
      recordStartedAtRef.current = Date.now();
      setRecordSeconds(0);
      setRecordKind(kind);

      const snapshotTitle = activeCall.title;
      const snapshotUids = Array.from(
        new Set([currentUser.uid, ...activeCall.participantIds, ...participants.map((p) => p.uid)]),
      );
      const snapshotNames = Array.from(
        new Set([currentUser.displayName, ...participants.map((p) => p.displayName)]),
      );

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || (kind === 'video' ? 'video/webm' : 'audio/webm');
        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        const dur = Math.max(1, Math.round((Date.now() - recordStartedAtRef.current) / 1000));
        teardownRecordingPipeline();
        if (blob.size > 0) {
          const previewUrl = URL.createObjectURL(blob);
          setRecordedArtifact({
            blob,
            previewUrl,
            kind,
            durationSec: dur,
            callTitle: snapshotTitle,
            participantUids: snapshotUids,
            participantNames: snapshotNames,
          });
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setIsRecording(true);
    } catch (err) {
      teardownRecordingPipeline();
      setIsRecording(false);
      setRecordingError(
        err instanceof Error ? err.message : 'Unable to start call recording on this browser.',
      );
    }
  };

  const handleSaveRecordingToArchive = async () => {
    if (!recordedArtifact) return;
    setSavingRecording(true);
    setRecordingError('');
    setRecordingSavedMsg('');
    try {
      const uploaded = await uploadCallRecording(
        recordedArtifact.blob,
        recordedArtifact.kind,
        currentUser.uid,
      );
      const workspaceId = makeSafeId('rec');
      const now = serverTimestamp();
      const allowedUids = Array.from(
        new Set([currentUser.uid, ...recordedArtifact.participantUids]),
      ).slice(0, 50);

      await setDoc(doc(db, 'workspaces', workspaceId), {
        title: `Call Recording: ${recordedArtifact.callTitle}`.slice(0, 100),
        docType: 'file',
        content: [
          `Format: ${recordedArtifact.kind === 'video' ? 'Video + Audio' : 'Audio'}`,
          `Duration: ${formatDuration(recordedArtifact.durationSec)}`,
          `Participants: ${recordedArtifact.participantNames.join(', ')}`,
          `Storage: ${uploaded.storageMode === 'storage' ? 'Encrypted Firebase Storage' : 'Private Inline Archive'}`,
        ].join('\n'),
        sharedFileUrl: uploaded.url,
        sharedFileName: uploaded.fileName.slice(0, 160),
        visibility: recordingVisibility,
        allowedUids,
        editorUids: [currentUser.uid],
        ownerUid: currentUser.uid,
        ownerName: currentUser.displayName,
        version: 1,
        lastEditedByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      });

      setRecordingSavedMsg(
        `Saved securely to MA² Archive (${recordingVisibility === 'restricted' ? 'Private to participants' : 'Circle Archive'}).`,
      );
    } catch (err) {
      setRecordingError(
        err instanceof Error ? err.message : 'Could not save recording to archive.',
      );
    } finally {
      setSavingRecording(false);
    }
  };

  const runIceAndSignalingDiagnostics = async () => {
    setIceDiag({
      ranAt: new Date().toLocaleTimeString(),
      running: true,
      secureContext: window.isSecureContext,
      micCount: audioInputs.length,
      camCount: videoInputs.length,
      micPermission: 'checking',
      camPermission: 'checking',
      signalingOk: false,
      signalingLatencyMs: null,
      iceGatherLatencyMs: null,
      hostCandidates: 0,
      srflxCandidates: 0,
      relayCandidates: 0,
      protocols: [],
      stunSummary: 'Gathering STUN candidates...',
      turnSummary: 'Checking relay candidates...',
      verdict: 'warning',
      verdictMessage: 'Running diagnostics...',
    });

    // 1. Hardware & Permission Check
    let micCount = 0;
    let camCount = 0;
    let micPerm = 'prompt/unknown';
    let camPerm = 'prompt/unknown';
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices();
        micCount = list.filter((d) => d.kind === 'audioinput').length;
        camCount = list.filter((d) => d.kind === 'videoinput').length;
        setAudioInputs(list.filter((d) => d.kind === 'audioinput'));
        setVideoInputs(list.filter((d) => d.kind === 'videoinput'));
      }
      if (navigator.permissions?.query) {
        const mp = await navigator.permissions
          .query({ name: 'microphone' as PermissionName })
          .catch(() => null);
        const cp = await navigator.permissions
          .query({ name: 'camera' as PermissionName })
          .catch(() => null);
        if (mp) micPerm = mp.state;
        if (cp) camPerm = cp.state;
      }
    } catch {
      // ignore permission query limitations
    }

    // 2. Signaling Connectivity Check (Firestore calls collection)
    let signalingOk = false;
    let signalingLatencyMs: number | null = null;
    const sigStart = performance.now();
    try {
      const q = isAdmin
        ? query(collection(db, 'calls'), limit(1))
        : query(
            collection(db, 'calls'),
            where('invitedUids', 'array-contains', currentUser.uid),
            limit(1),
          );
      await getDocs(q);
      signalingOk = true;
      signalingLatencyMs = Math.round(performance.now() - sigStart);
    } catch {
      signalingOk = false;
      signalingLatencyMs = Math.round(performance.now() - sigStart);
    }

    // 3. WebRTC ICE STUN/TURN Candidate Gathering Check
    let hostCandidates = 0;
    let srflxCandidates = 0;
    let relayCandidates = 0;
    const protoSet = new Set<string>();
    const iceStart = performance.now();

    const activeRtcConfig = await fetchIceServers(true);

    await new Promise<void>((resolve) => {
      let finished = false;
      let pc: RTCPeerConnection | null = null;

      const finish = () => {
        if (finished) return;
        finished = true;
        if (pc) {
          try {
            pc.close();
          } catch {
            // ignore
          }
        }
        resolve();
      };

      const timeoutId = window.setTimeout(finish, 4200);

      try {
        pc = new RTCPeerConnection(activeRtcConfig);
        pc.createDataChannel('ma2-diag');

        pc.onicecandidate = (ev) => {
          if (!ev.candidate) {
            window.clearTimeout(timeoutId);
            finish();
            return;
          }
          const cStr = ev.candidate.candidate || '';
          const typeMatch = cStr.match(/\btyp\s+(host|srflx|prflx|relay)\b/i);
          const candType = (ev.candidate.type || typeMatch?.[1] || '').toLowerCase();
          if (candType === 'host') hostCandidates += 1;
          else if (candType === 'srflx') srflxCandidates += 1;
          else if (candType === 'relay') relayCandidates += 1;

          if (ev.candidate.protocol) {
            protoSet.add(ev.candidate.protocol.toUpperCase());
          }
        };

        pc.onicegatheringstatechange = () => {
          if (pc?.iceGatheringState === 'complete') {
            window.clearTimeout(timeoutId);
            finish();
          }
        };

        void pc
          .createOffer()
          .then((offer) => pc?.setLocalDescription(offer))
          .catch(() => {
            window.clearTimeout(timeoutId);
            finish();
          });
      } catch {
        window.clearTimeout(timeoutId);
        finish();
      }
    });

    const iceGatherLatencyMs = Math.round(performance.now() - iceStart);
    const stunOk = srflxCandidates > 0;
    const stunSummary = stunOk
      ? `STUN Reachable (${srflxCandidates} public reflexive candidate${srflxCandidates > 1 ? 's' : ''})`
      : 'No STUN srflx candidate gathered (check firewall / UDP outbound)';
    const turnSummary =
      relayCandidates > 0
        ? `TURN Relay Active (${relayCandidates} relay candidate${relayCandidates > 1 ? 's' : ''})`
        : hasTurnConfiguredRef.current
          ? 'TURN server configured, waiting for relay fallback when direct P2P is blocked'
          : 'Direct STUN P2P active (add TURN_URLS in Secrets for strict mobile/corporate NATs)';

    let verdict: IceDiagResult['verdict'] = 'ready';
    let verdictMessage = 'WebRTC STUN candidates and Firestore signaling are healthy for live calls.';

    if (!window.isSecureContext || !signalingOk) {
      verdict = 'error';
      verdictMessage = !window.isSecureContext
        ? 'HTTPS secure context is required for camera, microphone, and WebRTC calls.'
        : 'Firestore call signaling check failed. Confirm your session is authenticated and online.';
    } else if (!stunOk || micPerm === 'denied' || camPerm === 'denied') {
      verdict = 'warning';
      verdictMessage = !stunOk
        ? 'STUN public candidate not returned—local/LAN calls work, but strict NATs may block P2P.'
        : 'Camera or microphone permission is currently blocked in browser site settings.';
    }

    setIceDiag({
      ranAt: new Date().toLocaleTimeString(),
      running: false,
      secureContext: window.isSecureContext,
      micCount,
      camCount,
      micPermission: micPerm,
      camPermission: camPerm,
      signalingOk,
      signalingLatencyMs,
      iceGatherLatencyMs,
      hostCandidates,
      srflxCandidates,
      relayCandidates,
      protocols: Array.from(protoSet),
      stunSummary,
      turnSummary,
      verdict,
      verdictMessage,
    });
  };

  const closePeer = useCallback((peerUid: string) => {
    const entry = peersRef.current[peerUid];
    if (entry) {
      if (entry.negotiateTimer !== null) {
        window.clearTimeout(entry.negotiateTimer);
        entry.negotiateTimer = null;
      }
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
    delete remoteStreamsRef.current[peerUid];
    delete signalQueueRef.current[peerUid];
    setRemoteStreams((prev) => {
      if (!(peerUid in prev)) return prev;
      const next = { ...prev };
      delete next[peerUid];
      return next;
    });
    setRemoteTrackVersions((prev) => {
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
    stopCallRecording();
    Object.keys(peersRef.current).forEach((uid) => closePeer(uid));
    peersRef.current = {};
    remoteStreamsRef.current = {};
    signalQueueRef.current = {};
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
    setRemoteTrackVersions({});
    setPeerStates({});
    setAudioBlockedPeers({});
    setScreenSharing(false);
    setLocalStreamTick((n) => n + 1);
  }, [closePeer, stopCallRecording]);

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

      const pc = new RTCPeerConnection(rtcConfigRef.current);
      const entry: PeerEntry = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        polite: currentUser.uid < peerUid,
        pendingCandidates: [],
        restartedIce: false,
        negotiateTimer: null,
      };
      peersRef.current[peerUid] = entry;

      const bumpRemoteVersion = () => {
        setRemoteTrackVersions((prev) => ({
          ...prev,
          [peerUid]: (prev[peerUid] || 0) + 1,
        }));
      };

      const sendNegotiatedOffer = async () => {
        if (pc.signalingState === 'closed' || entry.makingOffer) return;
        if (pc.signalingState !== 'stable') return;
        try {
          entry.makingOffer = true;
          try {
            await pc.setLocalDescription();
          } catch {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
          }
          if (pc.localDescription) {
            await sendSignal(callId, peerUid, 'offer', JSON.stringify(pc.localDescription));
          }
        } catch {
          // ignore transient negotiation errors
        } finally {
          entry.makingOffer = false;
        }
      };

      // Attach ALL peer event listeners BEFORE adding tracks or transceivers so no event is missed
      pc.ontrack = (ev) => {
        let persistent = remoteStreamsRef.current[peerUid];
        if (!persistent) {
          persistent = new MediaStream();
          remoteStreamsRef.current[peerUid] = persistent;
        }

        const attachTrack = (track: MediaStreamTrack) => {
          if (track.readyState === 'ended') return;
          // Remove stale or ended tracks of the same kind before adding the new live track
          persistent.getTracks().forEach((existingTrack) => {
            if (
              existingTrack.kind === track.kind &&
              (existingTrack.readyState === 'ended' || existingTrack.id !== track.id)
            ) {
              persistent.removeTrack(existingTrack);
            }
          });
          if (!persistent.getTracks().some((t) => t.id === track.id)) {
            persistent.addTrack(track);
          }
        };

        if (ev.streams[0]) {
          ev.streams[0].getTracks().forEach((t) => attachTrack(t));
        }
        attachTrack(ev.track);

        setRemoteStreams((prev) =>
          prev[peerUid] === persistent ? prev : { ...prev, [peerUid]: persistent },
        );
        bumpRemoteVersion();

        ev.track.onunmute = () => bumpRemoteVersion();
        ev.track.onmute = () => bumpRemoteVersion();
        ev.track.onended = () => {
          if (persistent.getTracks().some((t) => t.id === ev.track.id)) {
            persistent.removeTrack(ev.track);
          }
          bumpRemoteVersion();
        };
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void sendSignal(callId, peerUid, 'candidate', JSON.stringify(ev.candidate.toJSON())).catch(
            () => {},
          );
        }
      };

      pc.onnegotiationneeded = () => {
        if (pc.signalingState === 'closed') return;
        if (entry.negotiateTimer !== null) {
          window.clearTimeout(entry.negotiateTimer);
        }
        // Coalesce back-to-back audio+video track additions into one clean SDP offer
        entry.negotiateTimer = window.setTimeout(() => {
          entry.negotiateTimer = null;
          void sendNegotiatedOffer();
        }, 60);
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

      // Now attach local live media tracks and ensure sendrecv transceivers for both audio & video
      const localStream = localStreamRef.current;
      const screenStream = screenStreamRef.current;
      if (localStream) {
        localStream.getAudioTracks().forEach((track) => {
          if (track.readyState === 'live') {
            pc.addTrack(track, localStream);
          }
        });
        const screenTrack = screenStream?.getVideoTracks().find((t) => t.readyState === 'live');
        if (screenStream && screenTrack) {
          pc.addTrack(screenTrack, screenStream);
        } else {
          localStream.getVideoTracks().forEach((track) => {
            if (track.readyState === 'live') {
              pc.addTrack(track, localStream);
            }
          });
        }
      } else if (screenStream) {
        screenStream.getTracks().forEach((track) => {
          if (track.readyState === 'live') {
            pc.addTrack(track, screenStream);
          }
        });
      }

      if (pc.getTransceivers().every((t) => t.receiver?.track?.kind !== 'audio')) {
        pc.addTransceiver('audio', { direction: 'sendrecv' });
      }
      if (pc.getTransceivers().every((t) => t.receiver?.track?.kind !== 'video')) {
        pc.addTransceiver('video', { direction: 'sendrecv' });
      }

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
      (snap) => {
        const priority = (kind: string) => (kind === 'offer' ? 0 : kind === 'answer' ? 1 : 2);
        const addedSignals = snap
          .docChanges()
          .filter((c) => c.type === 'added')
          .map((c) => ({ id: c.doc.id, ...(c.doc.data() as Omit<CallSignal, 'id'>) }))
          .filter((sig) => sig.toUid === currentUser.uid && !handledSignalsRef.current.has(sig.id))
          .sort((a, b) => {
            const diff = toMillis(a.createdAt) - toMillis(b.createdAt);
            return diff !== 0 ? diff : priority(a.kind) - priority(b.kind);
          });

        for (const sig of addedSignals) {
          handledSignalsRef.current.add(sig.id);
          const prevQueue = signalQueueRef.current[sig.fromUid] || Promise.resolve();
          signalQueueRef.current[sig.fromUid] = prevQueue
            .then(async () => {
              const entry = ensurePeerConnection(activeCallId, sig.fromUid);
              const { pc } = entry;
              if (pc.signalingState === 'closed') return;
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
                  return;
                }

                entry.isSettingRemoteAnswerPending = description.type === 'answer';
                try {
                  await pc.setRemoteDescription(new RTCSessionDescription(description));
                } finally {
                  entry.isSettingRemoteAnswerPending = false;
                }

                while (entry.pendingCandidates.length > 0) {
                  const candidate = entry.pendingCandidates.shift();
                  if (candidate) {
                    await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
                  }
                }

                if (description.type === 'offer') {
                  try {
                    await pc.setLocalDescription();
                  } catch {
                    const answer = await pc.createAnswer();
                    await pc.setLocalDescription(answer);
                  }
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
                  return;
                }
                if (pc.remoteDescription && pc.remoteDescription.type) {
                  await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
                } else {
                  entry.pendingCandidates.push(candidate);
                }
              }

              void deleteDoc(doc(db, 'calls', activeCallId, 'signals', sig.id)).catch(() => {});
            })
            .catch(() => {
              // Ignore transient out-of-order signaling errors
            });
        }
      },
      () => {},
    );

    return () => {
      unsubPart();
      unsubSignals();
    };
  }, [activeCallId, Boolean(activeCall), currentUser.uid, closePeer, ensurePeerConnection, sendSignal]);

  // Initiate connections deterministically when participants change
  useEffect(() => {
    if (!activeCallId || !activeCall) return;
    const timers: number[] = [];
    for (const p of participants) {
      if (p.uid === currentUser.uid) continue;
      if (!peersRef.current[p.uid] && currentUser.uid > p.uid) {
        const entry = ensurePeerConnection(activeCallId, p.uid);
        // Safety fallback in case the browser did not fire onnegotiationneeded automatically
        const fallbackTimer = window.setTimeout(() => {
          if (
            entry.pc.signalingState === 'stable' &&
            !entry.pc.localDescription &&
            !entry.makingOffer
          ) {
            entry.pc.onnegotiationneeded?.(new Event('negotiationneeded'));
          }
        }, 180);
        timers.push(fallbackTimer);
      }
    }
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [participants, activeCallId, activeCall, currentUser.uid, ensurePeerConnection]);

  const syncTrackToPeers = useCallback(
    (kind: 'audio' | 'video', newTrack: MediaStreamTrack, stream: MediaStream) => {
      Object.values(peersRef.current).forEach(({ pc }) => {
        if (pc.signalingState === 'closed') return;
        const sender = pc.getSenders().find((s) => s.track?.kind === kind);
        if (sender) {
          void sender
            .replaceTrack(newTrack)
            .then(() => {
              const transceiver = pc.getTransceivers().find((t) => t.sender === sender);
              if (
                transceiver &&
                (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive')
              ) {
                transceiver.direction = 'sendrecv';
              }
            })
            .catch(() => {});
        } else {
          const transceivers = pc.getTransceivers();
          const available = transceivers.find(
            (t) => t.receiver?.track?.kind === kind && !t.sender.track,
          );
          if (available) {
            void available.sender
              .replaceTrack(newTrack)
              .then(() => {
                available.direction = 'sendrecv';
              })
              .catch(() => {});
          } else {
            try {
              pc.addTrack(newTrack, stream);
            } catch {
              // ignore
            }
          }
        }
      });
    },
    [],
  );

  const acquireLocalMedia = useCallback(
    async (wantVideo: boolean): Promise<{ audio: boolean; video: boolean }> => {
      setMediaNotice('');
      if (preCallStreamRef.current) {
        preCallStreamRef.current.getTracks().forEach((t) => t.stop());
        preCallStreamRef.current = null;
      }
      if (preCallVideoRef.current) {
        preCallVideoRef.current.srcObject = null;
      }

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

      const applyAcquiredStream = (stream: MediaStream, videoWanted: boolean) => {
        if (localStreamRef.current && localStreamRef.current !== stream) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        stream.getVideoTracks().forEach((t) => {
          t.enabled = true;
        });

        localStreamRef.current = stream;
        const audioTrack = stream.getAudioTracks().find((t) => t.readyState === 'live');
        if (audioTrack) syncTrackToPeers('audio', audioTrack, stream);
        const videoTrack = stream.getVideoTracks().find((t) => t.readyState === 'live');
        if (videoTrack && !screenStreamRef.current) syncTrackToPeers('video', videoTrack, stream);

        if (localVideoRef.current) {
          localVideoRef.current.muted = true;
          localVideoRef.current.srcObject = stream;
          void localVideoRef.current.play().catch(() => {});
        }
        const hasAud = Boolean(audioTrack);
        const hasVid = Boolean(videoTrack);
        setMuted(!hasAud);
        setCameraOff(!videoWanted || !hasVid);
        setLocalStreamTick((n) => n + 1);
        void refreshDevices();
        return { audio: hasAud, video: hasVid };
      };

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraint,
            video: wantVideo
              ? selectedCamId
                ? { deviceId: { exact: selectedCamId }, width: { ideal: 1280 }, height: { ideal: 720 } }
                : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }
              : false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: wantVideo ? { facingMode } : false,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: wantVideo ? true : false,
            });
          }
        }

        return applyAcquiredStream(stream, wantVideo);
      } catch (err) {
        if (wantVideo) {
          // Try video-only first in case microphone is absent/blocked on desktop
          try {
            const videoOnly = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: { facingMode },
            });
            setMediaNotice('Microphone unavailable — joined with live camera video.');
            return applyAcquiredStream(videoOnly, true);
          } catch {
            // Try audio-only fallback next
          }
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraint,
              video: false,
            });
            setMediaNotice('Camera unavailable — joined with live voice audio.');
            return applyAcquiredStream(audioOnly, false);
          } catch {
            // fall through to listen-only
          }
        }

        const errName = (err as { name?: string })?.name || '';
        setMediaNotice(
          errName === 'NotAllowedError'
            ? 'Camera and microphone access was blocked. Allow camera and mic permissions in browser site settings.'
            : 'No camera or microphone detected on this device.',
        );
        setMuted(true);
        setCameraOff(true);
        return { audio: false, video: false };
      }
    },
    [facingMode, refreshDevices, selectedCamId, selectedMicId, syncTrackToPeers],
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

    setPreCallCamOpen(false);
    setCreating(true);
    cleanupRtc();
    await fetchIceServers();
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
      await fetchIceServers();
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

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = joinCodeInput.trim();
    if (!raw) return;
    setJoinCodeError('');
    setJoiningByCode(true);

    try {
      const localMatch = calls.find(
        (c) =>
          c.status !== 'ended' &&
          (c.id.toLowerCase() === raw.toLowerCase() ||
            c.title.toLowerCase().includes(raw.toLowerCase())),
      );
      if (localMatch) {
        await handleJoinCall(localMatch);
        setJoinCodeInput('');
        return;
      }

      const callDocSnap = await getDoc(doc(db, 'calls', raw));
      if (callDocSnap.exists()) {
        const foundCall = { id: callDocSnap.id, ...(callDocSnap.data() as Omit<CallSession, 'id'>) };
        if (foundCall.status === 'ended') {
          setJoinCodeError('This call session has already ended.');
          return;
        }
        await handleJoinCall(foundCall);
        setJoinCodeInput('');
        return;
      }

      setJoinCodeError(`No active call or meeting found with code "${raw}".`);
    } catch (err) {
      setJoinCodeError(err instanceof Error ? err.message : 'Could not join call with this code.');
    } finally {
      setJoiningByCode(false);
    }
  };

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
      void (async () => {
        await fetchIceServers();
        const wantVideo = target.callType !== 'voice';
        const existing = localStreamRef.current;
        const hasLiveAudio = Boolean(existing?.getAudioTracks().some((t) => t.readyState === 'live'));
        const hasLiveVideo = Boolean(existing?.getVideoTracks().some((t) => t.readyState === 'live'));
        if (!existing || !hasLiveAudio || (wantVideo && !hasLiveVideo)) {
          cleanupRtc();
          const res = await acquireLocalMedia(wantVideo);
          await upsertSelfParticipant(target.id, {
            muted: !res.audio,
            cameraOff: !res.video,
            screenSharing: false,
          }).catch(() => {});
        }
        setActiveCallId(target.id);
      })();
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
        let camStream: MediaStream;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: selectedCamId
              ? { deviceId: { exact: selectedCamId }, width: { ideal: 1280 }, height: { ideal: 720 } }
              : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        } catch {
          camStream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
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
      if (!nextOff && existingVideo[0] && localStreamRef.current && !screenSharing) {
        syncTrackToPeers('video', existingVideo[0], localStreamRef.current);
      }
      setCameraOff(nextOff);
      setLocalStreamTick((n) => n + 1);
    }

    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.muted = true;
      localVideoRef.current.srcObject = localStreamRef.current;
      void localVideoRef.current.play().catch(() => {});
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

  const runAudioHardwareCheck = async () => {
    if (micTesting) {
      if (micTestStreamRef.current) {
        micTestStreamRef.current.getTracks().forEach((t) => t.stop());
        micTestStreamRef.current = null;
      }
      if (micTestRafRef.current) {
        cancelAnimationFrame(micTestRafRef.current);
        micTestRafRef.current = null;
      }
      setMicTesting(false);
      setMicTestLevel(0);
      setMicTestMsg('Audio hardware check stopped.');
      return;
    }

    setMicTesting(true);
    setMicTestLevel(0);
    setMicTestMsg('Testing microphone input levels...');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicTestMsg('Microphone test not supported on this browser.');
        setMicTesting(false);
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedMicId
          ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true }
          : true,
        video: false,
      });
      micTestStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        setMicTestMsg('Web Audio API not supported.');
        setMicTesting(false);
        return;
      }

      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const startTime = Date.now();
      const tick = () => {
        if (!micTestStreamRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const normalized = Math.min(100, Math.round((avg / 128) * 100));
        setMicTestLevel(normalized);

        if (Date.now() - startTime < 6000) {
          micTestRafRef.current = requestAnimationFrame(tick);
        } else {
          stream.getTracks().forEach((t) => t.stop());
          micTestStreamRef.current = null;
          setMicTesting(false);
          setMicTestMsg('Microphone check passed successfully!');
          void ctx.close().catch(() => {});
        }
      };
      micTestRafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      setMicTesting(false);
      setMicTestMsg(
        err instanceof Error
          ? `Microphone check failed: ${err.message}`
          : 'Microphone permission denied or unavailable.',
      );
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

  const handleBrowserVideoPip = async () => {
    const targetVideo = pipVideoRef.current || localVideoRef.current;
    if (!targetVideo || !document.pictureInPictureEnabled) {
      onMinimizeToPip?.();
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (targetVideo.srcObject) {
        await targetVideo.requestPictureInPicture();
      } else {
        onMinimizeToPip?.();
      }
    } catch {
      onMinimizeToPip?.();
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

  const unlockAllAudio = () => {
    setAudioBlockedPeers({});
    document.querySelectorAll('audio, video').forEach((el) => {
      void (el as HTMLMediaElement).play().catch(() => {});
    });
  };

  const isHostOrAdmin = Boolean(activeCall && (activeCall.hostUid === currentUser.uid || isAdmin));

  const toggleInvitee = (uid: string) => {
    setSelectedInvitees((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const pipPositionClass =
    pipCorner === 'bottom-left'
      ? 'bottom-20 lg:bottom-5 left-4'
      : pipCorner === 'top-right'
        ? 'top-20 right-4'
        : 'bottom-20 lg:bottom-5 right-4';

  const pipShowsVideo = Boolean(
    (primaryRemoteWithVideo?.stream &&
      primaryRemoteWithVideo.stream.getVideoTracks().some((t) => t.readyState === 'live') &&
      (!primaryRemoteWithVideo.participant.cameraOff ||
        primaryRemoteWithVideo.participant.screenSharing ||
        primaryRemoteWithVideo.stream
          .getVideoTracks()
          .some((t) => t.readyState === 'live' && !t.muted))) ||
      ((!cameraOff || screenSharing) &&
        (screenStreamRef.current || localStreamRef.current)
          ?.getVideoTracks()
          .some((t) => t.readyState === 'live')),
  );

  return (
    <>
      {/* Always-mounted hidden audio tags for every connected remote peer so audio stays seamless across PiP/full view */}
      {activeCall &&
        Object.entries(remoteStreams).map(([uid, stream]) => (
          <RemoteAudioElement
            key={`audio-${uid}`}
            stream={stream}
            sinkId={selectedSpeakerId}
            onAutoplayBlocked={(blocked) =>
              setAudioBlockedPeers((prev) =>
                prev[uid] === blocked ? prev : { ...prev, [uid]: blocked },
              )
            }
          />
        ))}

      {/* Floating Picture-in-Picture Card when browsing other views during an active call */}
      {isFloatingPip && activeCall && (
        <aside
          aria-label="Floating Picture-in-Picture Call"
          className={`fixed ${pipPositionClass} z-50 w-72 sm:w-80 max-w-[calc(100vw-24px)] rounded-2xl overflow-hidden border border-blue-500/45 bg-slate-950/95 backdrop-blur-xl shadow-[0_18px_48px_rgba(2,6,23,0.75)] text-white`}
        >
          <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.03]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{activeCall.title}</p>
                <p className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                  <span className="tabular-nums">{formatDuration(elapsedSeconds)}</span>
                  <span>·</span>
                  <span>{participants.length} live</span>
                  {isRecording && (
                    <span className="text-rose-400 font-semibold animate-pulse">
                      · REC {formatDuration(recordSeconds)}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setPipCorner((c) =>
                    c === 'bottom-right'
                      ? 'bottom-left'
                      : c === 'bottom-left'
                        ? 'top-right'
                        : 'bottom-right',
                  )
                }
                title="Move PiP corner"
                aria-label="Move PiP corner"
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300"
              >
                <Move className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onOpenConnect?.()}
                title="Expand to MA² Connect"
                aria-label="Expand to MA² Connect"
                className="p-1.5 rounded-lg hover:bg-white/10 text-blue-300"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            onClick={() => onOpenConnect?.()}
            className="relative aspect-video bg-slate-900 flex items-center justify-center cursor-pointer overflow-hidden"
          >
            <video
              ref={pipVideoRef}
              autoPlay
              muted
              playsInline
              onLoadedMetadata={(e) => {
                void e.currentTarget.play().catch(() => {});
              }}
              onCanPlay={(e) => {
                void e.currentTarget.play().catch(() => {});
              }}
              className={`w-full h-full object-cover transition-opacity duration-200 ${
                pipShowsVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            />
            {!pipShowsVideo && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-3 text-center bg-slate-900">
                <MemberAvatar
                  src={primaryRemoteWithVideo?.participant.avatarUrl || currentUser.avatarUrl}
                  name={primaryRemoteWithVideo?.participant.displayName || currentUser.displayName}
                  size="md"
                  isOnline
                  showPresence
                />
                <p className="text-xs font-medium text-white truncate max-w-[200px]">
                  {primaryRemoteWithVideo?.participant.displayName || 'Waiting for friends...'}
                </p>
                <p className="text-[10px] font-mono text-emerald-300">Voice Connected</p>
              </div>
            )}

            {Object.values(audioBlockedPeers).some(Boolean) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  unlockAllAudio();
                }}
                className="absolute top-2 left-2 px-2 py-1 rounded-lg bg-blue-600 text-[10px] font-medium flex items-center gap-1"
              >
                <Volume2 className="w-3 h-3" />
                Enable Audio
              </button>
            )}
          </div>

          <div className="px-3 py-2 flex items-center justify-between gap-1.5 bg-black/50">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void toggleSelfMic()}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className={`p-2 rounded-xl text-xs ${
                  muted ? 'bg-rose-600/25 text-rose-300' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void toggleSelfCamera()}
                aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                className={`p-2 rounded-xl text-xs ${
                  cameraOff
                    ? 'bg-rose-600/25 text-rose-300'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                {cameraOff ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
              </button>
              {isRecording && (
                <button
                  type="button"
                  onClick={stopCallRecording}
                  title="Stop Recording"
                  className="px-2.5 py-1.5 rounded-xl bg-rose-600/30 border border-rose-500/40 text-rose-200 text-[10px] font-mono flex items-center gap-1"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleLeaveCall()}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium inline-flex items-center gap-1"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              {activeCall.hostUid === currentUser.uid ? 'End' : 'Leave'}
            </button>
          </div>
        </aside>
      )}

      {/* Full ConnectView Stage (hidden cleanly while Floating PiP is active so streams persist) */}
      {!isFloatingPip && (
        <div className={activeCall ? 'h-[100dvh] w-full flex flex-col bg-[#0B141A] text-[#E9EDEF]' : 'space-y-6'}>
          {/* Full-Screen Native WhatsApp-Style Active Call Screen */}
          {activeCall && (
            <section className="flex-1 min-h-0 flex flex-col relative bg-[#0B141A] overflow-hidden">
              {/* Compact Native Call Top Bar */}
              <header className="shrink-0 pt-safe px-4 py-3 flex items-center justify-between gap-3 bg-gradient-to-b from-black/70 to-transparent z-20">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold text-white truncate">
                    {activeCall.title}
                  </h2>
                  <p className="text-xs text-[#00A884] flex items-center gap-2 font-medium">
                    <span className="tabular-nums">{formatDuration(elapsedSeconds)}</span>
                    <span className="text-white/30">·</span>
                    <span className="text-[#8696A0]">
                      {participants.filter((p) => p.uid !== currentUser.uid).length === 0
                        ? activeCall.status === 'ringing'
                          ? 'Ringing...'
                          : 'Waiting for participant...'
                        : Object.values(peerStates).includes('connected')
                          ? activeCall.callType === 'voice'
                            ? 'Voice connected'
                            : 'Video connected'
                          : 'Connecting...'}
                    </span>
                    {isRecording && (
                      <span className="text-rose-400 font-semibold">
                        · REC {formatDuration(recordSeconds)}
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {Object.values(audioBlockedPeers).some(Boolean) && (
                    <button
                      type="button"
                      onClick={unlockAllAudio}
                      className="px-3 py-1.5 rounded-full bg-[#00A884] text-[#111B21] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Enable Audio
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    title="Add participant"
                    aria-label="Add participant"
                    className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                  >
                    <UserPlus className="w-4 h-4" />
                  </button>

                  {onMinimizeToPip && (
                    <button
                      type="button"
                      onClick={onMinimizeToPip}
                      title="Minimize to PiP"
                      aria-label="Minimize to PiP"
                      className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </header>

              {/* Inline notices */}
              {(mediaNotice || recordingError) && (
                <div className="px-4 pb-2 space-y-1.5 z-20">
                  {mediaNotice && (
                    <p className="text-xs px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-200">
                      {mediaNotice}
                    </p>
                  )}
                  {recordingError && (
                    <p className="text-xs px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-200">
                      {recordingError}
                    </p>
                  )}
                </div>
              )}

              {/* Call Video / Voice Stage */}
              <div className="flex-1 min-h-0 px-3 sm:px-6 py-2 flex flex-col justify-center overflow-y-auto">
                <div
                  className={`grid gap-3 w-full max-w-5xl mx-auto ${
                    participants.filter((p) => p.uid !== currentUser.uid).length <= 1
                      ? 'grid-cols-1 md:grid-cols-2'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {/* Remote Participants First (Prominent) */}
                  {participants
                    .filter((p) => p.uid !== currentUser.uid)
                    .map((p) => (
                      <RemoteMediaTile
                        key={p.uid}
                        participant={p}
                        stream={remoteStreams[p.uid]}
                        trackVersion={remoteTrackVersions[p.uid] || 0}
                        connectionState={peerStates[p.uid]}
                        audioBlocked={Boolean(audioBlockedPeers[p.uid])}
                        onUnlockAudio={unlockAllAudio}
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
                    <div className="rounded-2xl border border-white/10 bg-[#111B21] aspect-video flex flex-col items-center justify-center p-6 text-center space-y-3">
                      <div className="w-16 h-16 rounded-full bg-[#00A884]/15 text-[#00A884] flex items-center justify-center">
                        <PhoneCall className="w-7 h-7" />
                      </div>
                      <div>
                        <p className="text-base font-semibold text-white">
                          {activeCall.status === 'ringing' ? 'Calling...' : 'Waiting to connect...'}
                        </p>
                        <p className="text-xs text-[#8696A0] mt-1">
                          Waiting for {activeCall.title} to accept the call
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Local Camera / Voice Preview Tile */}
                  <div
                    className={`relative rounded-2xl overflow-hidden bg-[#111B21] aspect-video flex flex-col items-center justify-center border transition-colors ${
                      localSpeaking
                        ? 'border-[#00A884] shadow-[0_0_24px_-6px_rgba(0,168,132,0.75)]'
                        : 'border-white/10'
                    }`}
                  >
                    <video
                      ref={localVideoRef}
                      autoPlay
                      muted
                      playsInline
                      onLoadedMetadata={(e) => {
                        void e.currentTarget.play().catch(() => {});
                      }}
                      onCanPlay={(e) => {
                        void e.currentTarget.play().catch(() => {});
                      }}
                      className={`w-full h-full object-cover transition-opacity duration-200 ${
                        !cameraOff || screenSharing
                          ? 'opacity-100'
                          : 'opacity-0 pointer-events-none'
                      } ${!screenSharing && facingMode === 'user' ? '-scale-x-100' : ''}`}
                    />

                    {cameraOff && !screenSharing && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center bg-[#111B21]">
                        <div
                          className={`rounded-full p-1 transition-all ${
                            localSpeaking ? 'ring-2 ring-[#00A884] ring-offset-2 ring-offset-[#111B21]' : ''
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
                        <p className="text-sm font-semibold text-white">You</p>
                        <p className="text-xs text-[#8696A0]">
                          {muted ? 'Microphone muted' : 'Microphone active'}
                        </p>
                      </div>
                    )}

                    <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between px-3 py-1.5 rounded-xl bg-black/65 text-xs text-white">
                      <span>You {screenSharing && '· Sharing screen'}</span>
                      {muted ? (
                        <MicOff className="w-3.5 h-3.5 text-rose-400" />
                      ) : (
                        <Mic className={`w-3.5 h-3.5 ${localSpeaking ? 'text-[#00A884]' : 'text-white/80'}`} />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Expandable Devices / Speaker / Screen Share Drawer */}
              {showDevicePanel && (
                <div className="shrink-0 mx-3 sm:mx-auto max-w-2xl w-[calc(100%-24px)] mb-3 rounded-2xl border border-white/10 bg-[#1F2C34] p-4 space-y-3 z-20">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
                        Microphone
                      </label>
                      <select
                        value={selectedMicId}
                        onChange={(e) => void handleSelectMic(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#111B21] border border-white/10 text-xs text-white"
                      >
                        <option value="">Default Microphone</option>
                        {audioInputs.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Microphone ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
                        Speaker Output
                      </label>
                      <select
                        value={selectedSpeakerId}
                        onChange={(e) => setSelectedSpeakerId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#111B21] border border-white/10 text-xs text-white"
                      >
                        <option value="">Default Speaker</option>
                        {audioOutputs.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Speaker ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
                        Camera
                      </label>
                      <select
                        value={selectedCamId}
                        onChange={(e) => void handleSelectCam(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#111B21] border border-white/10 text-xs text-white"
                      >
                        <option value="">Default Camera</option>
                        {videoInputs.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Camera ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() =>
                        screenSharing ? void stopScreenShare() : setShowScreenConsent(true)
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium ${
                        screenSharing ? 'bg-[#00A884] text-[#111B21]' : 'bg-white/10 text-white'
                      }`}
                    >
                      <MonitorUp className="w-3.5 h-3.5" />
                      {screenSharing ? 'Stop Share' : 'Share Screen'}
                    </button>

                    {isRecording ? (
                      <button
                        type="button"
                        onClick={stopCallRecording}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-medium"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        Stop Recording
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void startCallRecording('audio')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium"
                        >
                          <CircleDot className="w-3.5 h-3.5 text-rose-400" />
                          Record Audio
                        </button>
                        <button
                          type="button"
                          onClick={() => void startCallRecording('video')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium"
                        >
                          <CircleDot className="w-3.5 h-3.5 text-rose-400" />
                          Record Video
                        </button>
                      </>
                    )}

                    {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
                      <button
                        type="button"
                        onClick={() => void handleBrowserVideoPip()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium"
                      >
                        <PictureInPicture2 className="w-3.5 h-3.5" />
                        Pop-out PiP
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Bottom WhatsApp-Style Circular Call Control Dock */}
              <footer className="shrink-0 pb-safe px-4 py-4 bg-[#111B21]/95 border-t border-white/[0.08] z-20">
                <div className="max-w-md mx-auto flex items-center justify-around gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleSelfMic()}
                    aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                    title={muted ? 'Unmute' : 'Mute'}
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-colors ${
                      muted
                        ? 'bg-white text-[#111B21]'
                        : 'bg-[#2A3942] hover:bg-[#374853] text-white'
                    }`}
                  >
                    {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleSelfCamera()}
                    aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                    title={cameraOff ? 'Camera On' : 'Camera Off'}
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-colors ${
                      cameraOff
                        ? 'bg-[#2A3942] hover:bg-[#374853] text-white/75'
                        : 'bg-white text-[#111B21]'
                    }`}
                  >
                    {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                  </button>

                  {!cameraOff && (
                    <button
                      type="button"
                      onClick={() => void flipCamera()}
                      aria-label="Switch front and rear camera"
                      title="Flip Camera"
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#2A3942] hover:bg-[#374853] text-white flex items-center justify-center transition-colors"
                    >
                      <SwitchCamera className="w-5 h-5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      void refreshDevices();
                      setShowDevicePanel((v) => !v);
                    }}
                    aria-label="Audio, speaker and call options"
                    title="Audio & Options"
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-colors ${
                      showDevicePanel
                        ? 'bg-[#00A884] text-[#111B21]'
                        : 'bg-[#2A3942] hover:bg-[#374853] text-white'
                    }`}
                  >
                    <SlidersHorizontal className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleLeaveCall()}
                    aria-label={activeCall.hostUid === currentUser.uid ? 'End call' : 'Leave call'}
                    title={activeCall.hostUid === currentUser.uid ? 'End call' : 'Leave call'}
                    className="w-14 h-12 sm:w-16 sm:h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-colors"
                  >
                    <PhoneOff className="w-5 h-5" />
                  </button>
                </div>
              </footer>
            </section>
          )}

          {/* Call Lobby, Diagnostics & History (hidden while actively inside a full-screen call) */}
          {!activeCall && (
            <>

          {/* Recorded Call Preview & Private Media Archive Saver */}
          {recordedArtifact && (
            <section className="ma2-glass rounded-3xl p-5 sm:p-6 space-y-4 border border-emerald-500/35">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Archive className="w-4 h-4 text-emerald-500" />
                    Call Recording Ready ({recordedArtifact.kind.toUpperCase()} ·{' '}
                    {formatDuration(recordedArtifact.durationSec)})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Review your recording and save it securely to your MA² Private Media Archive.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(recordedArtifact.previewUrl);
                    setRecordedArtifact(null);
                    setRecordingSavedMsg('');
                    setRecordingError('');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs text-slate-600 dark:text-slate-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Discard
                </button>
              </div>

              {recordedArtifact.kind === 'audio' ? (
                <audio src={recordedArtifact.previewUrl} controls className="w-full" />
              ) : (
                <video
                  src={recordedArtifact.previewUrl}
                  controls
                  playsInline
                  className="w-full max-h-80 rounded-2xl bg-black object-contain"
                />
              )}

              {recordingError && (
                <p className="text-xs px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300">
                  {recordingError}
                </p>
              )}

              {recordingSavedMsg && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-200">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    {recordingSavedMsg}
                  </span>
                  {onOpenArchive && (
                    <button
                      type="button"
                      onClick={onOpenArchive}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-medium"
                    >
                      Open MA² Archive
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={recordingVisibility}
                    onChange={(e) =>
                      setRecordingVisibility(e.target.value as 'restricted' | 'circle')
                    }
                    className="px-3 py-2 rounded-xl ma2-input text-xs"
                  >
                    <option value="restricted">Private Archive (Call Participants Only)</option>
                    <option value="circle">Circle Archive (All Approved Friends)</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={recordedArtifact.previewUrl}
                    download={`ma2-${recordedArtifact.kind}-recording-${Date.now()}.webm`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs font-medium text-slate-800 dark:text-slate-100"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Copy
                  </a>
                  <button
                    type="button"
                    disabled={savingRecording || Boolean(recordingSavedMsg)}
                    onClick={() => void handleSaveRecordingToArchive()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    {savingRecording
                      ? 'Saving to Archive...'
                      : recordingSavedMsg
                        ? 'Saved in Archive'
                        : 'Save to Private Media Archive'}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* WebRTC STUN/TURN & Signaling Diagnostic Connection Tester */}
          <section className="ma2-glass rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Activity className="w-4 h-4 text-blue-500" />
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    WebRTC Connection &amp; ICE Diagnostics
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Verify STUN/TURN server candidates, Firestore call signaling, and mic/camera readiness before calling.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDiagnostics(true);
                    void runIceAndSignalingDiagnostics();
                  }}
                  disabled={iceDiag?.running}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${iceDiag?.running ? 'animate-spin' : ''}`} />
                  {iceDiag?.running ? 'Testing...' : 'Run Connection Test'}
                </button>
                {iceDiag && (
                  <button
                    type="button"
                    onClick={() => setShowDiagnostics((v) => !v)}
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-slate-300"
                  >
                    {showDiagnostics ? 'Hide' : 'Details'}
                  </button>
                )}
              </div>
            </div>

            {showDiagnostics && iceDiag && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
                <div
                  className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                    iceDiag.verdict === 'ready'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
                      : iceDiag.verdict === 'warning'
                        ? 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-200'
                        : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  <span className="font-medium">{iceDiag.verdictMessage}</span>
                  <span className="font-mono text-[10px] shrink-0">Tested {iceDiag.ranAt}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-black/30 space-y-1">
                    <p className="text-[10px] font-mono uppercase text-slate-500">
                      Firestore Signaling
                    </p>
                    <p
                      className={`font-semibold ${
                        iceDiag.signalingOk
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-500'
                      }`}
                    >
                      {iceDiag.signalingOk ? 'Connected' : 'Failed'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {iceDiag.signalingLatencyMs !== null
                        ? `${iceDiag.signalingLatencyMs} ms RTT`
                        : '—'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-black/30 space-y-1">
                    <p className="text-[10px] font-mono uppercase text-slate-500">
                      STUN Server Candidates
                    </p>
                    <p
                      className={`font-semibold ${
                        iceDiag.srflxCandidates > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-500'
                      }`}
                    >
                      {iceDiag.srflxCandidates} srflx · {iceDiag.hostCandidates} host
                    </p>
                    <p className="text-[11px] text-slate-500 truncate" title={iceDiag.stunSummary}>
                      {iceDiag.iceGatherLatencyMs !== null
                        ? `Gathered in ${iceDiag.iceGatherLatencyMs} ms`
                        : '—'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-black/30 space-y-1">
                    <p className="text-[10px] font-mono uppercase text-slate-500">
                      TURN Relay &amp; Protocols
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {iceDiag.relayCandidates > 0
                        ? `${iceDiag.relayCandidates} relay`
                        : 'STUN P2P (0 relay)'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 truncate" title={iceDiag.turnSummary}>
                      {iceDiag.protocols.length > 0 ? iceDiag.protocols.join(' / ') : 'Checking'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-black/30 space-y-1">
                    <p className="text-[10px] font-mono uppercase text-slate-500">
                      Devices &amp; Context
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {iceDiag.micCount} Mic · {iceDiag.camCount} Cam
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 truncate">
                      {iceDiag.secureContext ? 'HTTPS OK' : 'No HTTPS'} · {iceDiag.micPermission}/
                      {iceDiag.camPermission}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>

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

              {/* One-Click Audio Hardware Check */}
              <div className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/50 dark:bg-black/30 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-emerald-500" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">Microphone Hardware Test</p>
                      <p className="text-[10px] text-slate-500">Test audio input levels before calling</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runAudioHardwareCheck()}
                    className={`px-3 py-1 rounded-xl text-xs font-medium transition-colors ${
                      micTesting
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    {micTesting ? 'Stop' : 'Test Audio'}
                  </button>
                </div>
                {(micTesting || micTestMsg) && (
                  <div className="space-y-1 pt-1">
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span className="truncate">{micTestMsg || (micTesting ? 'Listening...' : 'Ready')}</span>
                      <span>{micTestLevel}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-blue-500 transition-all duration-100"
                        style={{ width: `${micTestLevel}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Live Pre-Call Camera Check */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setPreCallCamOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                      preCallCamOpen
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                        : 'border-slate-300 dark:border-white/15 bg-white/50 dark:bg-white/5 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5 text-emerald-500" />
                    {preCallCamOpen ? 'Stop Live Camera Preview' : 'Turn Camera Live (Preview)'}
                  </button>
                  {preCallCamOpen && (
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Flip
                    </button>
                  )}
                </div>

                {preCallCamOpen && (
                  <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video border border-emerald-500/40">
                    <video
                      ref={preCallVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`w-full h-full object-cover ${
                        facingMode === 'user' ? '-scale-x-100' : ''
                      }`}
                    />
                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-mono text-emerald-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      LIVE CAMERA
                    </span>
                    {preCallCamErr && (
                      <div className="absolute inset-0 bg-black/80 flex items-center justify-center p-4 text-center text-xs text-rose-300">
                        {preCallCamErr}
                      </div>
                    )}
                  </div>
                )}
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
                              {c.callType.toUpperCase()} · Host: {c.hostName} ·{' '}
                              {c.participantIds.length} active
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
            </>
          )}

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
                  By proceeding, your selected browser tab, window, or screen will be broadcast live
                  to everyone inside this private MA² Connect call.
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
      )}
    </>
  );
}
