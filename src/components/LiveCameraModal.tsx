import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  RefreshCw,
  RotateCcw,
  Square,
  Video,
  X,
} from 'lucide-react';

interface LiveCameraModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  allowVideo?: boolean;
  title?: string;
}

export function LiveCameraModal({
  open,
  onClose,
  onCapture,
  allowVideo = true,
  title = 'Live Camera',
}: LiveCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [capturedUrl, setCapturedUrl] = useState('');
  const [capturedKind, setCapturedKind] = useState<'image' | 'video'>('image');

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore stop errors on teardown
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setRecording(false);
  }, []);

  const clearCapture = useCallback(() => {
    setCapturedFile(null);
    setCapturedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  }, []);

  const startCamera = useCallback(
    async (nextMode: 'photo' | 'video', nextFacing: 'user' | 'environment', camId: string) => {
      stopStream();
      setError('');
      setStarting(true);

      if (!navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setError('Live camera requires HTTPS or a supported browser with camera access.');
        return;
      }

      const videoConstraint: MediaTrackConstraints | boolean = camId
        ? { deviceId: { exact: camId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } };

      const wantAudio = nextMode === 'video';
      let stream: MediaStream | null = null;

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: wantAudio,
        });
      } catch (firstErr) {
        // Retry with generic constraints if exact device/facingMode or mic failed
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: wantAudio,
          });
        } catch {
          if (wantAudio) {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              });
            } catch {
              stream = null;
            }
          }
          if (!stream) {
            const errName = (firstErr as { name?: string })?.name || '';
            setError(
              errName === 'NotAllowedError'
                ? 'Camera permission was blocked. Allow camera access in browser settings (or open in a standalone tab) and retry.'
                : 'No working camera detected on this device.',
            );
            setStarting(false);
            return;
          }
        }
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }

      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        setDevices(list.filter((d) => d.kind === 'videoinput'));
      } catch {
        // ignore enumerateDevices failure
      }

      setStarting(false);
    },
    [stopStream],
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      clearCapture();
      setMode('photo');
      setError('');
      return;
    }

    if (!capturedUrl) {
      void startCamera(mode, facingMode, selectedDeviceId);
    }

    return () => {
      stopStream();
    };
  }, [open, mode, facingMode, selectedDeviceId, capturedUrl, startCamera, stopStream, clearCapture]);

  useEffect(() => {
    return () => {
      if (capturedUrl) URL.revokeObjectURL(capturedUrl);
    };
  }, [capturedUrl]);

  if (!open) return null;

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setError('Camera preview is still warming up. Try again in a second.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user' && !selectedDeviceId) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError('Could not capture photo frame.');
          return;
        }
        const file = new File([blob], `ma2-live-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        stopStream();
        setCapturedKind('image');
        setCapturedFile(file);
        setCapturedUrl(URL.createObjectURL(blob));
      },
      'image/jpeg',
      0.92,
    );
  };

  const stopVideoRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleToggleVideoRecording = () => {
    if (recording) {
      stopVideoRecording();
      return;
    }
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setError('Live video recording is not supported in this browser.');
      return;
    }

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    chunksRef.current = [];
    setRecordSeconds(0);
    setError('');

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };

    recorder.onstop = () => {
      const resolvedMime = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunksRef.current, { type: resolvedMime });
      if (blob.size < 256) {
        setError('Recorded clip was too short. Hold recording for at least a second.');
        return;
      }
      const ext = resolvedMime.includes('mp4') ? 'mp4' : 'webm';
      const file = new File([blob], `ma2-live-video-${Date.now()}.${ext}`, {
        type: resolvedMime,
      });
      stopStream();
      setCapturedKind('video');
      setCapturedFile(file);
      setCapturedUrl(URL.createObjectURL(blob));
    };

    recorderRef.current = recorder;
    recorder.start(500);
    setRecording(true);
    timerRef.current = window.setInterval(() => {
      setRecordSeconds((s) => {
        const next = s + 1;
        if (next >= 45) {
          stopVideoRecording();
        }
        return next;
      });
    }, 1000);
  };

  const handleConfirm = () => {
    if (!capturedFile) return;
    const file = capturedFile;
    stopStream();
    clearCapture();
    onCapture(file);
    onClose();
  };

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        stopStream();
        clearCapture();
        onClose();
      }}
    >
      <div
        className="ma2-glass rounded-3xl max-w-xl w-full overflow-hidden border border-white/15 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
              {title}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {allowVideo && !capturedUrl && (
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setMode('photo')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    mode === 'photo'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Photo
                </button>
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setMode('video')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    mode === 'video'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Video
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                stopStream();
                clearCapture();
                onClose();
              }}
              aria-label="Close live camera"
              className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative bg-slate-950 aspect-[4/3] sm:aspect-video flex items-center justify-center overflow-hidden">
          {capturedUrl ? (
            capturedKind === 'video' ? (
              <video
                src={capturedUrl}
                controls
                playsInline
                autoPlay
                className="w-full h-full object-contain"
              />
            ) : (
              <img
                src={capturedUrl}
                alt="Captured camera snapshot"
                className="w-full h-full object-contain"
              />
            )
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${
                  facingMode === 'user' && !selectedDeviceId ? '-scale-x-100' : ''
                }`}
              />
              {starting && (
                <div className="absolute inset-0 bg-black/65 flex items-center justify-center text-xs text-slate-200">
                  Starting live camera...
                </div>
              )}
              {recording && (
                <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-mono text-xs font-semibold shadow">
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  REC {formatTimer(recordSeconds)} / 00:45
                </div>
              )}
            </>
          )}
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void startCamera(mode, facingMode, selectedDeviceId)}
              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-medium shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          {capturedUrl ? (
            <>
              <button
                type="button"
                onClick={() => clearCapture()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retake
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow"
              >
                <Check className="w-4 h-4" />
                Use {capturedKind === 'video' ? 'Video' : 'Photo'}
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => {
                    setSelectedDeviceId('');
                    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Flip
                </button>
                {devices.length > 1 && (
                  <select
                    aria-label="Select camera"
                    disabled={recording}
                    value={selectedDeviceId}
                    onChange={(e) => setSelectedDeviceId(e.target.value)}
                    className="max-w-[160px] px-2.5 py-2 rounded-xl ma2-input text-xs"
                  >
                    <option value="">Auto ({facingMode === 'user' ? 'Front' : 'Back'})</option>
                    {devices.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {mode === 'photo' ? (
                <button
                  type="button"
                  disabled={starting || Boolean(error)}
                  onClick={handleCapturePhoto}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold shadow"
                >
                  <Camera className="w-4 h-4" />
                  Take Photo
                </button>
              ) : (
                <button
                  type="button"
                  disabled={starting || Boolean(error)}
                  onClick={handleToggleVideoRecording}
                  className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-semibold shadow disabled:opacity-50 ${
                    recording
                      ? 'bg-rose-600 hover:bg-rose-500 animate-pulse'
                      : 'bg-blue-600 hover:bg-blue-500'
                  }`}
                >
                  {recording ? (
                    <>
                      <Square className="w-3.5 h-3.5" />
                      Stop Recording
                    </>
                  ) : (
                    <>
                      <Video className="w-4 h-4" />
                      Record Video
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
