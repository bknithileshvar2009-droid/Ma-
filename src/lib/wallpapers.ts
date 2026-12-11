import type { WallpaperPreset } from '../types/ma2';

export type ChatWallpaperKind = 'gradient' | 'pattern' | 'custom_solid' | 'custom_gradient';
export type ChatPatternId = 'none' | 'grid' | 'dots' | 'weave' | 'hex' | 'stars';

export interface ChatWallpaperConfig {
  kind: ChatWallpaperKind;
  presetId: string;
  patternId: ChatPatternId;
  patternOpacity: number; // 0 to 100
  customColor1: string;
  customColor2: string;
  customAngle: number; // 0 to 360
}

export interface GradientPresetOption {
  id: string;
  label: string;
  legacyPreset: WallpaperPreset;
  darkCss: string;
  lightCss: string;
  swatch: string;
}

export interface PatternPresetOption {
  id: ChatPatternId;
  label: string;
  legacyPreset: WallpaperPreset;
  size: string;
  buildImage: (strokeColor: string) => string;
}

export const GRADIENT_PRESETS: GradientPresetOption[] = [
  {
    id: 'midnight_nova',
    label: 'Midnight Nova',
    legacyPreset: 'nebula',
    darkCss:
      'radial-gradient(circle at 18% 20%, rgba(56, 189, 248, 0.16), transparent 46%), radial-gradient(circle at 84% 78%, rgba(124, 58, 237, 0.18), transparent 48%), linear-gradient(160deg, #060913 0%, #0a1024 55%, #070b18 100%)',
    lightCss:
      'radial-gradient(circle at 18% 20%, rgba(59, 130, 246, 0.12), transparent 46%), radial-gradient(circle at 84% 78%, rgba(124, 58, 237, 0.12), transparent 48%), linear-gradient(160deg, #eef4ff 0%, #f5f3ff 55%, #f0f6ff 100%)',
    swatch: 'linear-gradient(135deg, #0a1024 0%, #1d4ed8 55%, #6d28d9 100%)',
  },
  {
    id: 'aurora_borealis',
    label: 'Aurora Borealis',
    legacyPreset: 'aurora',
    darkCss:
      'radial-gradient(circle at 15% 18%, rgba(16, 185, 129, 0.2), transparent 48%), radial-gradient(circle at 82% 76%, rgba(59, 130, 246, 0.22), transparent 52%), linear-gradient(150deg, #04131c 0%, #07192d 52%, #0c1229 100%)',
    lightCss:
      'radial-gradient(circle at 15% 18%, rgba(16, 185, 129, 0.14), transparent 48%), radial-gradient(circle at 82% 76%, rgba(59, 130, 246, 0.14), transparent 52%), linear-gradient(150deg, #ecfdf5 0%, #eff6ff 55%, #eef2ff 100%)',
    swatch: 'linear-gradient(135deg, #064e3b 0%, #0284c7 55%, #4f46e5 100%)',
  },
  {
    id: 'deep_ocean',
    label: 'Deep Ocean',
    legacyPreset: 'nebula',
    darkCss:
      'radial-gradient(circle at 80% 18%, rgba(14, 165, 233, 0.22), transparent 48%), linear-gradient(175deg, #04101f 0%, #08203c 55%, #051326 100%)',
    lightCss:
      'radial-gradient(circle at 80% 18%, rgba(14, 165, 233, 0.14), transparent 48%), linear-gradient(175deg, #e0f2fe 0%, #eef7ff 55%, #f0f9ff 100%)',
    swatch: 'linear-gradient(135deg, #082f49 0%, #0369a1 58%, #38bdf8 100%)',
  },
  {
    id: 'twilight_velvet',
    label: 'Twilight Velvet',
    legacyPreset: 'aurora',
    darkCss:
      'radial-gradient(circle at 22% 24%, rgba(168, 85, 247, 0.22), transparent 46%), radial-gradient(circle at 82% 80%, rgba(236, 72, 153, 0.16), transparent 50%), linear-gradient(155deg, #0d081c 0%, #190e2e 55%, #0f091d 100%)',
    lightCss:
      'radial-gradient(circle at 22% 24%, rgba(168, 85, 247, 0.12), transparent 46%), radial-gradient(circle at 82% 80%, rgba(236, 72, 153, 0.1), transparent 50%), linear-gradient(155deg, #faf5ff 0%, #fdf2f8 55%, #f5f3ff 100%)',
    swatch: 'linear-gradient(135deg, #2e1065 0%, #7e22ce 55%, #db2777 100%)',
  },
  {
    id: 'forest_dusk',
    label: 'Forest Dusk',
    legacyPreset: 'minimal',
    darkCss:
      'radial-gradient(circle at 25% 20%, rgba(20, 184, 166, 0.18), transparent 46%), linear-gradient(165deg, #051412 0%, #0a2420 58%, #071716 100%)',
    lightCss:
      'radial-gradient(circle at 25% 20%, rgba(20, 184, 166, 0.13), transparent 46%), linear-gradient(165deg, #f0fdfa 0%, #ecfdf5 58%, #f0fdf4 100%)',
    swatch: 'linear-gradient(135deg, #042f2e 0%, #0f766e 55%, #10b981 100%)',
  },
  {
    id: 'sunset_ember',
    label: 'Sunset Ember',
    legacyPreset: 'aurora',
    darkCss:
      'radial-gradient(circle at 18% 22%, rgba(245, 158, 11, 0.18), transparent 46%), radial-gradient(circle at 80% 78%, rgba(244, 63, 94, 0.18), transparent 48%), linear-gradient(160deg, #170a0d 0%, #241016 54%, #120912 100%)',
    lightCss:
      'radial-gradient(circle at 18% 22%, rgba(245, 158, 11, 0.14), transparent 46%), radial-gradient(circle at 80% 78%, rgba(244, 63, 94, 0.11), transparent 48%), linear-gradient(160deg, #fffbeb 0%, #fff1f2 54%, #fef3c7 100%)',
    swatch: 'linear-gradient(135deg, #7c2d12 0%, #d97706 52%, #e11d48 100%)',
  },
  {
    id: 'obsidian_slate',
    label: 'Obsidian Slate',
    legacyPreset: 'minimal',
    darkCss: 'linear-gradient(165deg, #090d16 0%, #111827 55%, #0b1120 100%)',
    lightCss: 'linear-gradient(165deg, #f8fafc 0%, #eef2f7 55%, #f1f5f9 100%)',
    swatch: 'linear-gradient(135deg, #0f172a 0%, #334155 100%)',
  },
  {
    id: 'champagne_mist',
    label: 'Champagne Mist',
    legacyPreset: 'minimal',
    darkCss:
      'radial-gradient(circle at 75% 22%, rgba(148, 163, 184, 0.16), transparent 45%), linear-gradient(160deg, #121216 0%, #1c1b22 55%, #11131a 100%)',
    lightCss:
      'radial-gradient(circle at 75% 22%, rgba(217, 119, 6, 0.08), transparent 45%), linear-gradient(160deg, #faf8f5 0%, #f5f2eb 55%, #f8fafc 100%)',
    swatch: 'linear-gradient(135deg, #e7e5e4 0%, #cbd5e1 55%, #94a3b8 100%)',
  },
];

function svgDataUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export const PATTERN_PRESETS: PatternPresetOption[] = [
  {
    id: 'none',
    label: 'Clean Matte',
    legacyPreset: 'minimal',
    size: 'auto',
    buildImage: () => 'none',
  },
  {
    id: 'grid',
    label: 'Subtle Grid',
    legacyPreset: 'grid',
    size: '28px 28px',
    buildImage: (c) =>
      `linear-gradient(${c} 1px, transparent 1px), linear-gradient(90deg, ${c} 1px, transparent 1px)`,
  },
  {
    id: 'dots',
    label: 'Micro Dots',
    legacyPreset: 'grid',
    size: '20px 20px',
    buildImage: (c) => `radial-gradient(${c} 1.35px, transparent 1.35px)`,
  },
  {
    id: 'weave',
    label: 'Diagonal Weave',
    legacyPreset: 'grid',
    size: '24px 24px',
    buildImage: (c) =>
      `repeating-linear-gradient(45deg, ${c} 0, ${c} 1px, transparent 1px, transparent 12px), repeating-linear-gradient(-45deg, ${c} 0, ${c} 1px, transparent 1px, transparent 12px)`,
  },
  {
    id: 'hex',
    label: 'Geometric Hex',
    legacyPreset: 'grid',
    size: '48px 42px',
    buildImage: (c) =>
      svgDataUri(
        `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="42" viewBox="0 0 48 42"><path d="M12 1 L36 1 L47 21 L36 41 L12 41 L1 21 Z" fill="none" stroke="${c}" stroke-width="1"/></svg>`,
      ),
  },
  {
    id: 'stars',
    label: 'Constellation',
    legacyPreset: 'nebula',
    size: '64px 64px',
    buildImage: (c) =>
      svgDataUri(
        `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><circle cx="12" cy="14" r="1.4" fill="${c}"/><circle cx="48" cy="22" r="1.1" fill="${c}"/><circle cx="28" cy="48" r="1.5" fill="${c}"/><path d="M12 14 L48 22 L28 48" fill="none" stroke="${c}" stroke-width="0.6" opacity="0.55"/></svg>`,
      ),
  },
];

export const DEFAULT_CHAT_WALLPAPER: ChatWallpaperConfig = {
  kind: 'gradient',
  presetId: 'midnight_nova',
  patternId: 'none',
  patternOpacity: 45,
  customColor1: '#0b1630',
  customColor2: '#2e1065',
  customAngle: 145,
};

export const SOLID_SWATCHES = [
  '#060913',
  '#0f172a',
  '#111827',
  '#1e1b4b',
  '#042f2e',
  '#1f1224',
  '#1c1917',
  '#f1f5f9',
  '#eff6ff',
  '#f5f3ff',
  '#ecfdf5',
  '#fefce8',
];

function isValidHexColor(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val);
}

export function sanitizeWallpaperConfig(
  raw: Partial<ChatWallpaperConfig> | null | undefined,
): ChatWallpaperConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_CHAT_WALLPAPER;

  const validKinds: ChatWallpaperKind[] = [
    'gradient',
    'pattern',
    'custom_solid',
    'custom_gradient',
  ];
  const validPatterns: ChatPatternId[] = ['none', 'grid', 'dots', 'weave', 'hex', 'stars'];

  const kind = validKinds.includes(raw.kind as ChatWallpaperKind)
    ? (raw.kind as ChatWallpaperKind)
    : DEFAULT_CHAT_WALLPAPER.kind;

  const presetExists = GRADIENT_PRESETS.some((p) => p.id === raw.presetId);
  const presetId = presetExists ? (raw.presetId as string) : DEFAULT_CHAT_WALLPAPER.presetId;

  const patternId = validPatterns.includes(raw.patternId as ChatPatternId)
    ? (raw.patternId as ChatPatternId)
    : DEFAULT_CHAT_WALLPAPER.patternId;

  const patternOpacity =
    typeof raw.patternOpacity === 'number' && Number.isFinite(raw.patternOpacity)
      ? Math.max(0, Math.min(100, Math.round(raw.patternOpacity)))
      : DEFAULT_CHAT_WALLPAPER.patternOpacity;

  const customColor1 =
    typeof raw.customColor1 === 'string' && isValidHexColor(raw.customColor1)
      ? raw.customColor1
      : DEFAULT_CHAT_WALLPAPER.customColor1;

  const customColor2 =
    typeof raw.customColor2 === 'string' && isValidHexColor(raw.customColor2)
      ? raw.customColor2
      : DEFAULT_CHAT_WALLPAPER.customColor2;

  const customAngle =
    typeof raw.customAngle === 'number' && Number.isFinite(raw.customAngle)
      ? ((Math.round(raw.customAngle) % 360) + 360) % 360
      : DEFAULT_CHAT_WALLPAPER.customAngle;

  return {
    kind,
    presetId,
    patternId,
    patternOpacity,
    customColor1,
    customColor2,
    customAngle,
  };
}

export function legacyPresetToWallpaperConfig(preset: WallpaperPreset): ChatWallpaperConfig {
  if (preset === 'aurora') {
    return { ...DEFAULT_CHAT_WALLPAPER, kind: 'gradient', presetId: 'aurora_borealis', patternId: 'none' };
  }
  if (preset === 'grid') {
    return { ...DEFAULT_CHAT_WALLPAPER, kind: 'pattern', presetId: 'obsidian_slate', patternId: 'grid', patternOpacity: 55 };
  }
  if (preset === 'minimal') {
    return { ...DEFAULT_CHAT_WALLPAPER, kind: 'gradient', presetId: 'obsidian_slate', patternId: 'none' };
  }
  return DEFAULT_CHAT_WALLPAPER;
}

export function wallpaperConfigToLegacyPreset(config: ChatWallpaperConfig): WallpaperPreset {
  if (config.kind === 'pattern' && config.patternId !== 'none') return 'grid';
  const preset = GRADIENT_PRESETS.find((g) => g.id === config.presetId);
  return preset?.legacyPreset || 'nebula';
}

export interface ComputedWallpaperVars {
  baseBackground: string;
  patternImage: string;
  patternSize: string;
}

export function computeWallpaperCss(
  config: ChatWallpaperConfig,
  theme: 'dark' | 'light',
): ComputedWallpaperVars {
  let baseBackground: string;

  if (config.kind === 'custom_solid') {
    baseBackground = config.customColor1;
  } else if (config.kind === 'custom_gradient') {
    baseBackground = `linear-gradient(${config.customAngle}deg, ${config.customColor1} 0%, ${config.customColor2} 100%)`;
  } else {
    const preset =
      GRADIENT_PRESETS.find((p) => p.id === config.presetId) || GRADIENT_PRESETS[0];
    baseBackground = theme === 'dark' ? preset.darkCss : preset.lightCss;
  }

  const pattern = PATTERN_PRESETS.find((p) => p.id === config.patternId) || PATTERN_PRESETS[0];
  if (pattern.id === 'none' || config.patternOpacity <= 0) {
    return {
      baseBackground,
      patternImage: 'none',
      patternSize: 'auto',
    };
  }

  const alpha = Math.max(0.03, Math.min(0.45, (config.patternOpacity / 100) * 0.28));
  const strokeColor =
    theme === 'dark' || config.kind === 'custom_solid' || config.kind === 'custom_gradient'
      ? `rgba(226, 232, 240, ${alpha.toFixed(3)})`
      : `rgba(51, 65, 85, ${alpha.toFixed(3)})`;

  return {
    baseBackground,
    patternImage: pattern.buildImage(strokeColor),
    patternSize: pattern.size,
  };
}
