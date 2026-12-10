import type { AvatarConfig } from '../types/ma2';

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  skinTone: '#F2C6A0',
  hairStyle: 'wave',
  hairColor: '#1E293B',
  outfitColor: '#2563EB',
  accessory: 'none',
  mood: 'chill',
  auraColor: '#3B82F6',
};

export const UNLOCKABLE_FRAMES: Array<{
  id: string;
  label: string;
  minLevel: number;
  className: string;
}> = [
  { id: 'classic', label: 'Classic Silver', minLevel: 1, className: 'ma2-frame-classic' },
  { id: 'sapphire_pulse', label: 'Sapphire Pulse', minLevel: 2, className: 'ma2-frame-sapphire_pulse' },
  { id: 'violet_aura', label: 'Violet Aura', minLevel: 3, className: 'ma2-frame-violet_aura' },
  { id: 'emerald_matrix', label: 'Emerald Matrix', minLevel: 4, className: 'ma2-frame-emerald_matrix' },
  { id: 'solar_gold', label: 'Solar Gold', minLevel: 5, className: 'ma2-frame-solar_gold' },
  { id: 'obsidian_chrome', label: 'Obsidian Chrome', minLevel: 7, className: 'ma2-frame-obsidian_chrome' },
];

export function getFrameClass(frameId?: string): string {
  return UNLOCKABLE_FRAMES.find((f) => f.id === frameId)?.className || 'ma2-frame-classic';
}

interface CustomAvatarProps {
  config?: AvatarConfig;
  size?: number;
  frameId?: string;
  className?: string;
}

export function CustomAvatar({
  config,
  size = 96,
  frameId = 'classic',
  className = '',
}: CustomAvatarProps) {
  const c = { ...DEFAULT_AVATAR_CONFIG, ...(config || {}) };

  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-2xl overflow-hidden shrink-0 bg-slate-950 relative select-none ${getFrameClass(
        frameId,
      )} ${className}`}
    >
      <svg viewBox="0 0 120 120" className="w-full h-full" aria-hidden="true">
        <defs>
          <radialGradient id={`aura_${c.auraColor.replace('#', '')}`} cx="50%" cy="45%" r="60%">
            <stop offset="0%" stopColor={c.auraColor} stopOpacity="0.48" />
            <stop offset="100%" stopColor="#05070D" stopOpacity="1" />
          </radialGradient>
        </defs>

        <rect width="120" height="120" fill={`url(#aura_${c.auraColor.replace('#', '')})`} />

        {/* Subtle grid horizon */}
        <circle cx="60" cy="54" r="42" fill="none" stroke={c.auraColor} strokeOpacity="0.25" strokeWidth="1" />

        {/* Halo */}
        {c.accessory === 'halo' && (
          <ellipse
            cx="60"
            cy="18"
            rx="20"
            ry="5"
            fill="none"
            stroke="#FBBF24"
            strokeWidth="2.5"
          />
        )}

        {/* Outfit / Shoulders */}
        <path
          d="M24 120 C24 92 40 84 60 84 C80 84 96 92 96 120 Z"
          fill={c.outfitColor}
        />
        <path
          d="M46 84 L60 98 L74 84"
          fill="none"
          stroke="#E2E8F0"
          strokeOpacity="0.55"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {/* Neck & Head */}
        <rect x="52" y="72" width="16" height="15" rx="6" fill={c.skinTone} />
        <circle cx="60" cy="55" r="24" fill={c.skinTone} />

        {/* Hair styles */}
        {c.hairStyle === 'wave' && (
          <path
            d="M34 54 C34 31 52 24 66 26 C81 28 87 39 86 54 C80 43 72 39 60 40 C48 41 40 46 34 54 Z"
            fill={c.hairColor}
          />
        )}
        {c.hairStyle === 'spiky' && (
          <path
            d="M35 53 L40 28 L50 36 L60 22 L70 36 L81 27 L85 53 C77 41 44 41 35 53 Z"
            fill={c.hairColor}
          />
        )}
        {c.hairStyle === 'bob' && (
          <path
            d="M33 66 C32 34 45 25 60 25 C75 25 88 34 87 66 L80 62 C80 44 73 38 60 38 C47 38 40 44 40 62 Z"
            fill={c.hairColor}
          />
        )}
        {c.hairStyle === 'buzz' && (
          <path
            d="M37 49 C38 33 48 28 60 28 C72 28 82 33 83 49 C74 42 46 42 37 49 Z"
            fill={c.hairColor}
          />
        )}
        {c.hairStyle === 'ponytail' && (
          <>
            <circle cx="84" cy="46" r="10" fill={c.hairColor} />
            <path
              d="M35 53 C36 32 48 25 60 25 C72 25 84 32 85 53 C76 41 44 41 35 53 Z"
              fill={c.hairColor}
            />
          </>
        )}
        {c.hairStyle === 'hoodie' && (
          <path
            d="M29 66 C29 31 44 21 60 21 C76 21 91 31 91 66 L84 62 C84 39 74 32 60 32 C46 32 36 39 36 62 Z"
            fill={c.outfitColor}
          />
        )}

        {/* Eyes & Mood */}
        {c.mood === 'happy' ? (
          <>
            <path d="M47 54 Q51 50 55 54" fill="none" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M65 54 Q69 50 73 54" fill="none" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M51 64 Q60 72 69 64" fill="none" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
          </>
        ) : c.mood === 'focused' ? (
          <>
            <line x1="46" y1="50" x2="55" y2="52" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
            <line x1="74" y1="50" x2="65" y2="52" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
            <circle cx="51" cy="56" r="2.6" fill="#0F172A" />
            <circle cx="69" cy="56" r="2.6" fill="#0F172A" />
            <line x1="54" y1="66" x2="66" y2="66" stroke="#0F172A" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : c.mood === 'cosmic' ? (
          <>
            <circle cx="51" cy="55" r="3.4" fill="#38BDF8" />
            <circle cx="69" cy="55" r="3.4" fill="#A78BFA" />
            <path d="M53 65 Q60 69 67 65" fill="none" stroke="#0F172A" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="51" cy="55" r="2.7" fill="#0F172A" />
            <circle cx="69" cy="55" r="2.7" fill="#0F172A" />
            <path d="M53 65 Q60 70 67 65" fill="none" stroke="#0F172A" strokeWidth="2.2" strokeLinecap="round" />
          </>
        )}

        {/* Accessories */}
        {c.accessory === 'visor' && (
          <rect
            x="40"
            y="49"
            width="40"
            height="11"
            rx="5"
            fill="#38BDF8"
            fillOpacity="0.65"
            stroke="#E0F2FE"
            strokeWidth="1.5"
          />
        )}
        {c.accessory === 'glasses' && (
          <g stroke="#E2E8F0" strokeWidth="2" fill="#0F172A" fillOpacity="0.25">
            <rect x="42" y="49" width="15" height="11" rx="3" />
            <rect x="63" y="49" width="15" height="11" rx="3" />
            <line x1="57" y1="54" x2="63" y2="54" />
          </g>
        )}
        {c.accessory === 'headphones' && (
          <g>
            <path
              d="M33 55 C33 34 45 25 60 25 C75 25 87 34 87 55"
              fill="none"
              stroke="#94A3B8"
              strokeWidth="4"
            />
            <rect x="29" y="49" width="7" height="16" rx="3.5" fill="#2563EB" />
            <rect x="84" y="49" width="7" height="16" rx="3.5" fill="#2563EB" />
          </g>
        )}
      </svg>
    </div>
  );
}
