import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { canInstallNative, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  if (isInstalled) return null;
  if (!canInstallNative && !isIOS) return null;

  const handleClick = () => {
    if (canInstallNative) {
      void promptInstall();
    } else if (isIOS) {
      setIosGuideOpen(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-blue-500/35 bg-blue-600/15 hover:bg-blue-600/25 text-blue-700 dark:text-blue-300 font-medium transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install App</span>
      </button>

      {iosGuideOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIosGuideOpen(false)}
        >
          <div
            className="ma2-glass rounded-2xl p-6 max-w-sm w-full space-y-4 text-slate-900 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">Install MA² on iPhone / iPad</h3>
              <button
                type="button"
                onClick={() => setIosGuideOpen(false)}
                className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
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
                <span>Tap Add to launch MA² full-screen from your Home Screen.</span>
              </li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
}
