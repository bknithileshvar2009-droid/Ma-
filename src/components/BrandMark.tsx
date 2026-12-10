import { useState } from 'react';
import ma2LogoImg from '../assets/reference_logo_source.png';

interface BrandMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero';
  rounded?: 'circle' | 'rounded';
  glow?: boolean;
  animated3d?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-8 h-8',
  sm: 'w-10 h-10',
  md: 'w-14 h-14',
  lg: 'w-24 h-24',
  hero: 'w-52 h-52 sm:w-64 sm:h-64',
};

export function BrandMark({
  size = 'sm',
  rounded = 'circle',
  glow = true,
  animated3d = false,
  className = '',
}: BrandMarkProps) {
  const [failed, setFailed] = useState(false);
  const shapeClass = rounded === 'circle' ? 'rounded-full' : 'rounded-2xl';

  const outerWrapper = animated3d ? 'relative inline-flex items-center justify-center ma2-3d-tilt' : 'relative inline-flex items-center justify-center';

  return (
    <div className={outerWrapper}>
      {animated3d && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-1.5 ${shapeClass} ma2-spin-slow opacity-70`}
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0deg, rgba(59,130,246,0.7) 90deg, rgba(139,92,246,0.7) 180deg, transparent 270deg)',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
            WebkitMask:
              'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
          }}
        />
      )}

      {failed ? (
        <div
          className={`${SIZE_MAP[size]} ${shapeClass} bg-[#080C17] border border-blue-500/40 flex items-center justify-center font-display font-bold text-slate-100 select-none ${
            glow ? 'ma2-neon-ring' : ''
          } ${className}`}
        >
          <span>
            MA<sup className="text-blue-400">2</sup>
          </span>
        </div>
      ) : (
        <div
          className={`${SIZE_MAP[size]} ${shapeClass} overflow-hidden bg-[#05070D] border border-slate-300/40 dark:border-white/15 shrink-0 ${
            glow ? 'ma2-neon-ring' : ''
          } ${className}`}
        >
          <img
            src={ma2LogoImg}
            alt="MA² — Only Us. Our Own World."
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover select-none"
          />
        </div>
      )}
    </div>
  );
}
