import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { usePersonalization } from '../lib/personalization';
import { BrandMark } from './BrandMark';

export function WelcomeSplash() {
  const { animationIntensity } = usePersonalization();
  const [visible, setVisible] = useState(() => {
    try {
      return !sessionStorage.getItem('ma2_v2_welcomed');
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!visible) return;
    const delay = animationIntensity === 'reduced' ? 450 : 1350;
    const timer = window.setTimeout(() => {
      setVisible(false);
      try {
        sessionStorage.setItem('ma2_v2_welcomed', '1');
      } catch {
        // Ignore
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [visible, animationIntensity]);

  if (!visible) return null;

  return (
    <div
      onClick={() => {
        setVisible(false);
        try {
          sessionStorage.setItem('ma2_v2_welcomed', '1');
        } catch {
          // Ignore
        }
      }}
      className="fixed inset-0 z-[70] bg-slate-50/95 dark:bg-[#05070D]/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 cursor-pointer transition-opacity duration-300"
    >
      <div className="flex flex-col items-center text-center gap-5 max-w-sm">
        <BrandMark size="lg" animated3d className="ma2-float" />
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400">
            <Lock className="w-3 h-3" />
            <span>Private Sanctuary · V2</span>
          </div>
          <h1 className="font-display text-4xl font-bold tracking-tight ma2-metallic-text">MA²</h1>
          <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400">
            ONLY US. OUR OWN WORLD.
          </p>
        </div>
        <div className="w-36 h-1 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
          <div className="h-full w-full bg-gradient-to-r from-blue-500 via-violet-500 to-blue-400 animate-pulse" />
        </div>
      </div>
    </div>
  );
}
