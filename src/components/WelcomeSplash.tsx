import { useEffect, useState } from 'react';
import { usePersonalization } from '../lib/personalization';
import { BrandMark } from './BrandMark';

export function WelcomeSplash() {
  const { animationIntensity } = usePersonalization();
  const [visible, setVisible] = useState(() => {
    try {
      return !sessionStorage.getItem('ma2_v3_welcomed');
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!visible) return;
    const delay = animationIntensity === 'reduced' ? 350 : 900;
    const timer = window.setTimeout(() => {
      setVisible(false);
      try {
        sessionStorage.setItem('ma2_v3_welcomed', '1');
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
          sessionStorage.setItem('ma2_v3_welcomed', '1');
        } catch {
          // Ignore
        }
      }}
      className="fixed inset-0 z-[70] bg-slate-50/95 dark:bg-[#05070D]/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 cursor-pointer transition-opacity duration-300"
    >
      <div className="flex flex-col items-center text-center gap-4 max-w-sm">
        <BrandMark size="lg" animated3d />
        <div className="space-y-1">
          <h1 className="font-display text-4xl font-bold tracking-tight ma2-metallic-text">MA²</h1>
          <p className="text-xs font-medium tracking-widest uppercase text-slate-500 dark:text-slate-400">
            Messaging · Voice · Video
          </p>
        </div>
      </div>
    </div>
  );
}
