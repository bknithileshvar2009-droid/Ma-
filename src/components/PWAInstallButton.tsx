import { useState } from 'react';
import {
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MonitorDown,
  MoreVertical,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BrandMark } from './BrandMark';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
  iconOnly?: boolean;
  showInstalledStatus?: boolean;
}

export function PWAInstallButton({
  compact = false,
  fullWidth = false,
  iconOnly = false,
  showInstalledStatus = false,
}: PWAInstallButtonProps) {
  const {
    appVersion,
    canInstallNative,
    isInstalled,
    justInstalled,
    isIOS,
    isAndroid,
    isSafari,
    isInIframe,
    promptInstall,
    dismissSuccessScreen,
  } = usePWAInstall();

  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const handleClick = () => {
    if (canInstallNative) {
      void promptInstall();
      return;
    }
    setGuideOpen(true);
  };

  const handleCopyUrl = () => {
    if (typeof window === 'undefined') return;
    void navigator.clipboard.writeText(window.location.href);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <>
      {/* Installed state: hide install button automatically (or show badge only in status dashboard) */}
      {isInstalled ? (
        showInstalledStatus ? (
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Installed (Standalone)</span>
          </span>
        ) : null
      ) : (
        <button
          type="button"
          onClick={handleClick}
          title={isIOS ? 'Add MA² to Home Screen' : 'INSTALL MA²'}
          aria-label={isIOS ? 'Add MA² to Home Screen' : 'INSTALL MA²'}
          className={`group relative inline-flex items-center justify-center gap-2 rounded-xl font-display font-semibold tracking-wide transition-all whitespace-nowrap shrink-0 ma2-install-3d ${
            iconOnly
              ? 'w-10 h-10 p-0'
              : fullWidth
                ? 'w-full px-4 py-2.5 text-xs'
                : compact
                  ? 'px-3 py-1.5 text-[11px]'
                  : 'px-4 py-2 text-xs'
          }`}
        >
          <BrandMark size="xs" glow={false} className="!w-5 !h-5 border-white/30" />
          {!iconOnly && (
            <span className="flex items-center gap-1.5">
              <span>{isIOS ? 'ADD TO HOME' : 'INSTALL MA²'}</span>
              {canInstallNative && <Download className="w-3.5 h-3.5 shrink-0" />}
            </span>
          )}
        </button>
      )}

      {/* Professional Installation Success Screen (only after confirmed app installation) */}
      {justInstalled && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={dismissSuccessScreen}
        >
          <div
            className="ma2-glass rounded-3xl p-7 max-w-md w-full text-center space-y-5 border border-blue-500/35 shadow-[0_0_60px_-15px_rgba(59,130,246,0.65)] ma2-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center">
              <div className="relative">
                <BrandMark size="lg" animated3d className="ma2-float" />
                <span className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center border-2 border-[#05070D] shadow-lg">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-500">
                Standalone App Ready · v{appVersion}
              </p>
              <h3 className="font-display text-2xl font-bold ma2-metallic-text">
                MA² Installed Successfully
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                MA² is now on your device home screen with full-screen standalone launch, offline
                shell caching, and secure session persistence.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-left">
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white/50 dark:bg-white/[0.03] p-3">
                <ShieldCheck className="w-4 h-4 text-blue-500 mb-1" />
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Native Window
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Launches cleanly without browser bars.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white/50 dark:bg-white/[0.03] p-3">
                <BellRing className="w-4 h-4 text-violet-500 mb-1" />
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Push Ready
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Manage live alerts anytime in Settings.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={dismissSuccessScreen}
              className="w-full py-2.5 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-sm font-semibold shadow-lg transition-all"
            >
              Continue Inside MA²
            </button>
          </div>
        </div>
      )}

      {/* Guided Install Modal (iOS Share -> Add to Home Screen, Iframe, or Browser Fallback) */}
      {guideOpen && !isInstalled && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="ma2-glass rounded-3xl p-6 max-w-md w-full space-y-4 text-slate-900 dark:text-slate-100 border border-blue-500/25 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <BrandMark size="sm" animated3d />
                <div>
                  <h3 className="font-display text-base font-semibold">
                    {isIOS ? 'Install MA² on iPhone / iPad' : 'Install MA²'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Standalone mobile app experience · v{appVersion}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInIframe ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  You are viewing MA² inside an embedded preview frame. Open this URL in its own
                  Chrome or Safari tab to trigger home-screen installation.
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={typeof window !== 'undefined' ? window.location.href : ''}
                    aria-label="App URL"
                    className="flex-1 px-3 py-2 rounded-xl ma2-input font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shrink-0"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Standalone Tab
                </a>
              </div>
            ) : isIOS ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-blue-500/30 bg-blue-600/10 p-3 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                  Apple iOS installs web apps manually through Safari&apos;s Share sheet — no App
                  Store download needed.
                </div>
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600/20 text-blue-500 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>
                      Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-blue-500" />{' '}
                      <strong>Share</strong> icon in Safari&apos;s bottom or top toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600/20 text-blue-500 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600/20 text-blue-500 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>
                      Tap <strong>Add</strong>, then open MA² from your iPhone Home Screen for
                      full-screen mode and iOS 16.4+ Web Push notifications.
                    </span>
                  </li>
                </ol>
              </div>
            ) : isSafari ? (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                  <span>
                    In Safari&apos;s menu bar, choose <strong>File</strong> →{' '}
                    <strong>Add to Dock…</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                  <span>
                    Click <strong>Add</strong> to launch MA² as a standalone desktop app.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-3 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200">
                  <Sparkles className="w-4 h-4 text-violet-500 shrink-0 mt-0.5" />
                  <span>
                    {isAndroid
                      ? 'If Chrome has not shown the automatic install banner yet, install MA² directly from Chrome’s menu:'
                      : 'Install MA² directly onto your device using your browser menu:'}
                  </span>
                </div>
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                    <span>
                      {isAndroid ? (
                        <>
                          Tap the <MoreVertical className="inline w-3.5 h-3.5" /> browser menu in
                          Chrome and select <strong>Install app</strong> or{' '}
                          <strong>Add to Home screen</strong>.
                        </>
                      ) : (
                        <>
                          Click the <MonitorDown className="inline w-3.5 h-3.5 text-blue-500" />{' '}
                          Install icon in the address bar, or open <MoreVertical className="inline w-3.5 h-3.5" />{' '}
                          → <strong>Install MA²</strong>.
                        </>
                      )}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                    <span>
                      Confirm installation to launch MA² full-screen from your{' '}
                      <Smartphone className="inline w-3.5 h-3.5 mx-0.5 text-blue-500" /> home
                      screen.
                    </span>
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
