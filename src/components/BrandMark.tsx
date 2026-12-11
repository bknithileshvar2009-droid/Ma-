import { useState } from 'react';

interface BrandMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  showWordmark?: boolean;
  animated3d?: boolean;
  variant?: 'icon' | 'lockup';
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-8 h-8 rounded-lg', text: 'text-sm', lockup: 'h-10' },
  sm: { box: 'w-10 h-10 rounded-xl', text: 'text-base', lockup: 'h-12' },
  md: { box: 'w-14 h-14 rounded-2xl', text: 'text-xl', lockup: 'h-16' },
  lg: { box: 'w-20 h-20 rounded-2xl', text: 'text-2xl', lockup: 'h-24' },
  xl: { box: 'w-28 h-28 rounded-3xl', text: 'text-3xl', lockup: 'h-32' },
  hero: { box: 'w-44 h-44 rounded-3xl', text: 'text-4xl', lockup: 'h-36' },
};

export function BrandMark({
  size = 'md',
  showWordmark = false,
  animated3d = false,
  variant = 'icon',
  className = '',
}: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const cfg = SIZE_MAP[size];

  if (variant === 'lockup') {
    return (
      <div className={`inline-flex items-center justify-center ${animated3d ? 'ma2-3d-tilt' : ''} ${className}`}>
        {!imgFailed ? (
          <img
            src="/novachat-logo.png"
            alt="NOVA CHAT"
            onError={() => setImgFailed(true)}
            className={`${cfg.lockup} w-auto max-w-full rounded-2xl object-contain border border-blue-500/25 shadow-xl shadow-blue-950/40 bg-[#000104]`}
          />
        ) : (
          <span className="font-display text-2xl font-bold tracking-tight ma2-metallic-text">
            NOVA CHAT
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${cfg.box} relative shrink-0 overflow-hidden bg-[#000104] border border-blue-400/30 shadow-lg shadow-blue-950/40 ${
          animated3d ? 'ma2-3d-tilt ma2-neon-ring' : ''
        }`}
      >
        {!imgFailed ? (
          <img
            src="/novachat-icon.png"
            alt="NOVA CHAT"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 text-white font-display font-bold text-sm">
            N
          </div>
        )}
      </div>

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span
            className={`${cfg.text} font-display font-bold tracking-tight text-slate-900 dark:text-white`}
          >
            NOVA <span className="ma2-metallic-text">CHAT</span>
          </span>
          <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-blue-600 dark:text-sky-400/90 mt-0.5">
            Private Messenger
          </span>
        </div>
      )}
    </div>
  );
}
