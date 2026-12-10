import { useEffect, useState } from 'react';

interface MemberAvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  showPresence?: boolean;
  className?: string;
}

const AVATAR_SIZE = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

export function MemberAvatar({
  src,
  name,
  size = 'sm',
  isOnline = false,
  showPresence = false,
  className = '',
}: MemberAvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const initials = (name || 'M')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {src && !imgError ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={`${AVATAR_SIZE[size]} rounded-full object-cover border border-white/15 bg-slate-900`}
        />
      ) : (
        <div
          className={`${AVATAR_SIZE[size]} rounded-full border border-blue-400/30 bg-gradient-to-br from-slate-800 via-slate-900 to-blue-950 text-slate-100 font-display font-semibold flex items-center justify-center select-none`}
        >
          {initials || 'M'}
        </div>
      )}
      {showPresence && (
        <span
          aria-label={isOnline ? 'Online' : 'Offline'}
          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[#080C17] ${
            isOnline ? 'bg-emerald-400' : 'bg-slate-600'
          }`}
        />
      )}
    </div>
  );
}
