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
          title={isIOS ? 'Add NOVA CHAT to Home Screen' : 'Install NOVA CHAT'}
          aria-label={isIOS ? 'Add NOVA CHAT to Home Screen' : 'Install NOVA CHAT'}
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
          <img
            src="/novachat-icon.png"
            alt=""
            aria-hidden="true"
            className="w-5 h-5 rounded-md object-cover border border-white/25 shrink-0"
          />
          {!iconOnly && (
            <span className="flex items-center gap-1.5">
              <span>{isIOS ? 'Add to Home' : 'Install NOVA CHAT'}</span>
              {canInstallNative && <Download className="w-3.5 h-3.5 shrink-0" />}
            </span>
          )}
        </button>
      )}

      {/* Installation Success Modal */}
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
                <BrandMark size="lg" animated3d />
                <span className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center border-2 border-[#060913] shadow-lg">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-500">
                Standalone App Ready · v{appVersion}
              </p>
              <h3 className="font-display text-2xl font-bold ma2-metallic-text">
                NOVA CHAT Installed
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                NOVA CHAT is now installed on your home screen with standalone full-screen launch,
                offline shell caching, and real Web Push alerts.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-left">
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white/50 dark:bg-white/[0.03] p-3">
                <ShieldCheck className="w-4 h-4 text-blue-500 mb-1" />
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Standalone Window
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Launches cleanly without browser chrome.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white/50 dark:bg-white/[0.03] p-3">
                <BellRing className="w-4 h-4 text-violet-500 mb-1" />
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Web Push Ready
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Configure live alerts anytime in Settings.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={dismissSuccessScreen}
              className="w-full py-2.5 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-sm font-semibold shadow-lg transition-all"
            >
              Continue Inside NOVA CHAT
            </button>
          </div>
        </div>
      )}

      {/* Guided Browser Installation Modal */}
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
                    {isIOS ? 'Install NOVA CHAT on iPhone / iPad' : 'Install NOVA CHAT'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Direct install without Play Store · v{appVersion}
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
                  You are viewing NOVA CHAT inside an embedded preview frame. Open this URL in its
                  own Chrome or Safari tab to trigger direct home-screen installation.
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
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Standalone Tab
                </a>
              </div>
            ) : isIOS ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-blue-500/30 bg-blue-600/10 p-3 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                  iPhone and iPad install NOVA CHAT directly via Safari&apos;s Share menu — no App
                  Store needed.
                </div>
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600/20 text-blue-500 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>
                      Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-blue-500" />{' '}
                      <strong>Share</strong> icon in Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600/20 text-blue-500 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>
                      Scroll down and choose <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600/20 text-blue-500 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>
                      Tap <strong>Add</strong>, then launch NOVA CHAT from your Home Screen for
                      standalone mode and iOS 16.4+ Web Push support.
                    </span>
                  </li>
                </ol>
              </div>
            ) : isSafari ? (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                  <span>
                    In Safari&apos;s menu bar, select <strong>File</strong> →{' '}
                    <strong>Add to Dock…</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                  <span>
                    Click <strong>Add</strong> to open NOVA CHAT as a standalone app.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-3 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200">
                  <Sparkles className="w-4 h-4 text-violet-500 shrink-0 mt-0.5" />
                  <span>
                    {isAndroid
                      ? 'Install NOVA CHAT directly on Android without Google Play Store:'
                      : 'Install NOVA CHAT directly onto your device using your browser menu:'}
                  </span>
                </div>
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                    <span>
                      {isAndroid ? (
                        <>
                          Tap the <MoreVertical className="inline w-3.5 h-3.5" /> menu in Chrome and
                          select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                        </>
                      ) : (
                        <>
                          Click the <MonitorDown className="inline w-3.5 h-3.5 text-blue-500" />{' '}
                          Install icon in the address bar, or open{' '}
                          <MoreVertical className="inline w-3.5 h-3.5" /> →{' '}
                          <strong>Install NOVA CHAT</strong>.
                        </>
                      )}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                    <span>
                      Confirm installation to launch NOVA CHAT full-screen from your{' '}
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
