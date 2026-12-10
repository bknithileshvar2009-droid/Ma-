import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  MonitorDown,
  MoreVertical,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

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
  const { canInstallNative, isInstalled, isIOS, isAndroid, isSafari, isInIframe, promptInstall } =
    usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    if (!showInstalledStatus) return null;
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>App Installed</span>
      </span>
    );
  }

  const handleClick = () => {
    if (canInstallNative) {
      void promptInstall().then((accepted) => {
        if (!accepted) {
          setGuideOpen(false);
        }
      });
    } else {
      setGuideOpen(true);
    }
  };

  const handleCopyUrl = () => {
    if (typeof window === 'undefined') return;
    void navigator.clipboard.writeText(window.location.href);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Install MA² App"
        aria-label="Install MA² App"
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 ${
          canInstallNative
            ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-sm'
            : 'border border-blue-500/40 bg-blue-600/15 hover:bg-blue-600/25 text-blue-700 dark:text-blue-300'
        } ${
          iconOnly
            ? 'w-10 h-10 p-0'
            : fullWidth
              ? 'w-full px-3.5 py-2.5 text-xs'
              : compact
                ? 'px-2.5 py-1.5 text-xs'
                : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        {!iconOnly && <span>Install App</span>}
      </button>

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="ma2-glass rounded-2xl p-6 max-w-md w-full space-y-4 text-slate-900 dark:text-slate-100 border border-slate-300/60 dark:border-white/15 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
                  {isIOS || isAndroid ? (
                    <Smartphone className="w-4 h-4" />
                  ) : (
                    <MonitorDown className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold">Install MA² App</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Launch MA² full-screen from your home screen or desktop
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

            {canInstallNative ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Your browser is ready to install MA² directly onto this device.
                </p>
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Install Now
                </button>
              </div>
            ) : isInIframe ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  You are currently viewing MA² inside an embedded preview frame. Browsers only show the one-click Install App prompt when opened in a standalone browser tab.
                </div>
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                    <span>Copy the app URL below and open it in its own Chrome, Edge, or Safari tab.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                    <span>
                      Tap <strong>Install App</strong> in the top bar (or use your browser&apos;s{' '}
                      <strong>Add to Home Screen</strong> / address bar install icon).
                    </span>
                  </li>
                </ol>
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
              </div>
            ) : isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                  <span>
                    Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-blue-500" />{' '}
                    <strong>Share</strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">3.</span>
                  <span>
                    Tap <strong>Add</strong> to launch MA² full-screen from your Home Screen.
                  </span>
                </li>
              </ol>
            ) : isSafari ? (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                  <span>
                    In Safari&apos;s top menu bar, click <strong>File</strong> →{' '}
                    <strong>Add to Dock…</strong> (or click the Share button in the toolbar).
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                  <span>
                    Click <strong>Add</strong> to install MA² as a standalone Mac app.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">1.</span>
                  <span>
                    Look for the <MonitorDown className="inline w-3.5 h-3.5 mx-0.5 text-blue-500" />{' '}
                    <strong>Install</strong> icon on the right side of your browser&apos;s address bar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">2.</span>
                  <span>
                    Or open the browser menu (<MoreVertical className="inline w-3.5 h-3.5" />) and choose{' '}
                    <strong>{isAndroid ? 'Install app / Add to Home screen' : 'Cast, save, and share → Install MA²'}</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
