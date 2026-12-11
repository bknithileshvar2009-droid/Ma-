import { useEffect, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';

export function PWAUpdateBanner() {
  const [updateHandler, setUpdateHandler] = useState<(() => Promise<void>) | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    const onUpdateReady = (ev: Event) => {
      const detail = (ev as CustomEvent<{ applyUpdate?: () => Promise<void> }>).detail;
      if (detail?.applyUpdate) {
        setUpdateHandler(() => detail.applyUpdate!);
      }
    };
    window.addEventListener('novachat-sw-update', onUpdateReady);
    return () => window.removeEventListener('novachat-sw-update', onUpdateReady);
  }, []);

  if (!updateHandler) return null;

  const handleApply = async () => {
    setUpdating(true);
    try {
      await updateHandler();
    } catch {
      window.location.reload();
    }
  };

  return (
    <div
      role="status"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-24px)] max-w-md rounded-2xl bg-[#0D1324]/95 border border-blue-500/40 backdrop-blur-xl px-4 py-3 shadow-2xl shadow-blue-950/60 flex items-center justify-between gap-3 ma2-fade-in"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 text-white flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-white truncate">NOVA CHAT Update Ready</p>
          <p className="text-[11px] text-slate-400 truncate">
            Refresh to get the latest improvements
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={updating}
          onClick={() => void handleApply()}
          className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${updating ? 'animate-spin' : ''}`} />
          {updating ? 'Updating...' : 'Update'}
        </button>
        <button
          type="button"
          onClick={() => setUpdateHandler(null)}
          aria-label="Dismiss update notification"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
