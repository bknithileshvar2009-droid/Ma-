import { useEffect, useState } from 'react';
import { BrandMark } from './BrandMark';

interface WelcomeSplashProps {
  displayName?: string;
  onDone?: () => void;
}

export function WelcomeSplash({ displayName, onDone }: WelcomeSplashProps) {
  const [visible, setVisible] = useState(true);

  const dismiss = () => {
    setVisible(false);
    onDone?.();
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVisible(false);
      onDone?.();
    }, 1050);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  if (!visible) return null;

  return (
    <div
      onClick={dismiss}
      className="fixed inset-0 z-[100] bg-[#060913] flex flex-col items-center justify-center p-6 cursor-pointer overflow-hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(59,130,246,0.22),transparent_45%),radial-gradient(circle_at_72%_75%,rgba(124,58,237,0.24),transparent_48%)]"
      />
      <div className="relative flex flex-col items-center text-center gap-5 ma2-fade-in">
        <BrandMark size="lg" variant="lockup" animated3d />
        <div className="space-y-1">
          <p className="font-display text-lg font-semibold text-white tracking-tight">
            {displayName ? `Welcome back, ${displayName}` : 'NOVA CHAT'}
          </p>
          <p className="text-xs font-mono uppercase tracking-[0.2em] text-sky-400/80">
            Private Messaging · Real-Time Voice &amp; Video
          </p>
        </div>
        <div className="w-36 h-1 rounded-full bg-white/10 overflow-hidden mt-1">
          <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-violet-500 animate-pulse" />
        </div>
      </div>
    </div>
  );
}
