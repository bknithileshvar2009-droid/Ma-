import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  type ChatWallpaperConfig,
  DEFAULT_CHAT_WALLPAPER,
  computeWallpaperCss,
  legacyPresetToWallpaperConfig,
  sanitizeWallpaperConfig,
  wallpaperConfigToLegacyPreset,
} from './wallpapers';
import type {
  AccentPreset,
  AnimationIntensity,
  Profile,
  ThemePreference,
  WallpaperPreset,
} from '../types/ma2';

interface PersonalizationState {
  theme: ThemePreference;
  accentColor: AccentPreset;
  wallpaper: WallpaperPreset;
  wallpaperConfig: ChatWallpaperConfig;
  animationIntensity: AnimationIntensity;
  customCursor: boolean;
  hiddenWidgets: string[];
  setTheme: (theme: ThemePreference, persist?: boolean) => void;
  setAccentColor: (accent: AccentPreset, persist?: boolean) => void;
  setWallpaper: (wallpaper: WallpaperPreset, persist?: boolean) => void;
  setWallpaperConfig: (config: ChatWallpaperConfig, persist?: boolean) => void;
  resetWallpaperConfig: () => void;
  setAnimationIntensity: (intensity: AnimationIntensity, persist?: boolean) => void;
  setCustomCursor: (enabled: boolean, persist?: boolean) => void;
  toggleWidget: (widgetId: string) => void;
}

const STORAGE_KEY = 'ma2_v2_prefs';

const ACCENT_TOKENS: Record<AccentPreset, { primary: string; secondary: string; glow: string }> = {
  sapphire: { primary: '#2563eb', secondary: '#7c3aed', glow: 'rgba(37, 99, 235, 0.42)' },
  violet: { primary: '#7c3aed', secondary: '#06b6d4', glow: 'rgba(124, 58, 237, 0.42)' },
  silver: { primary: '#64748b', secondary: '#3b82f6', glow: 'rgba(148, 163, 184, 0.38)' },
  emerald: { primary: '#059669', secondary: '#2563eb', glow: 'rgba(16, 185, 129, 0.38)' },
};

const PersonalizationContext = createContext<PersonalizationState | null>(null);

function loadLocalPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<{
      theme: ThemePreference;
      accentColor: AccentPreset;
      wallpaper: WallpaperPreset;
      wallpaperConfig: ChatWallpaperConfig;
      animationIntensity: AnimationIntensity;
      customCursor: boolean;
      hiddenWidgets: string[];
    }>;
  } catch {
    return {};
  }
}

export function PersonalizationProvider({
  profile,
  children,
}: {
  profile: Profile | null;
  children: React.ReactNode;
}) {
  const initial = useMemo(() => loadLocalPrefs(), []);
  const [theme, setThemeState] = useState<ThemePreference>(
    profile?.themePreference || initial.theme || 'dark',
  );
  const [accentColor, setAccentState] = useState<AccentPreset>(
    profile?.accentColor || initial.accentColor || 'sapphire',
  );
  const [wallpaper, setWallpaperState] = useState<WallpaperPreset>(
    profile?.wallpaper || initial.wallpaper || 'nebula',
  );
  const [wallpaperConfig, setWallpaperConfigState] = useState<ChatWallpaperConfig>(() => {
    if (initial.wallpaperConfig) {
      return sanitizeWallpaperConfig(initial.wallpaperConfig);
    }
    if (profile?.wallpaper) {
      return legacyPresetToWallpaperConfig(profile.wallpaper);
    }
    return DEFAULT_CHAT_WALLPAPER;
  });
  const [animationIntensity, setAnimationState] = useState<AnimationIntensity>(
    profile?.animationIntensity || initial.animationIntensity || 'full',
  );
  const [customCursor, setCursorState] = useState<boolean>(
    profile?.customCursor ?? initial.customCursor ?? true,
  );
  const [hiddenWidgets, setHiddenWidgets] = useState<string[]>(
    profile?.hiddenWidgets || initial.hiddenWidgets || [],
  );

  // Sync from authenticated profile when it loads
  useEffect(() => {
    if (!profile) return;
    if (profile.themePreference) setThemeState(profile.themePreference);
    if (profile.accentColor) setAccentState(profile.accentColor);
    if (profile.wallpaper) setWallpaperState(profile.wallpaper);
    if (profile.animationIntensity) setAnimationState(profile.animationIntensity);
    if (typeof profile.customCursor === 'boolean') setCursorState(profile.customCursor);
    if (Array.isArray(profile.hiddenWidgets)) setHiddenWidgets(profile.hiddenWidgets);
  }, [
    profile?.uid,
    profile?.themePreference,
    profile?.accentColor,
    profile?.wallpaper,
    profile?.animationIntensity,
    profile?.customCursor,
  ]);

  // Apply DOM theme class, CSS variables, wallpaper variables, and reduced-motion class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    if (animationIntensity === 'reduced') {
      root.classList.add('ma2-reduced-motion');
    } else {
      root.classList.remove('ma2-reduced-motion');
    }

    const token = ACCENT_TOKENS[accentColor];
    root.style.setProperty('--ma2-accent', token.primary);
    root.style.setProperty('--ma2-accent-2', token.secondary);
    root.style.setProperty('--ma2-accent-glow', token.glow);

    const computedWall = computeWallpaperCss(wallpaperConfig, theme);
    root.style.setProperty('--nova-chat-bg', computedWall.baseBackground);
    root.style.setProperty('--nova-chat-pattern', computedWall.patternImage);
    root.style.setProperty('--nova-chat-pattern-size', computedWall.patternSize);

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          theme,
          accentColor,
          wallpaper,
          wallpaperConfig,
          animationIntensity,
          customCursor,
          hiddenWidgets,
        }),
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [
    theme,
    accentColor,
    wallpaper,
    wallpaperConfig,
    animationIntensity,
    customCursor,
    hiddenWidgets,
  ]);

  const persistField = (fields: Record<string, unknown>) => {
    if (!profile || profile.status !== 'approved') return;
    void updateDoc(doc(db, 'profiles', profile.uid), {
      ...fields,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  };

  const value: PersonalizationState = {
    theme,
    accentColor,
    wallpaper,
    wallpaperConfig,
    animationIntensity,
    customCursor,
    hiddenWidgets,
    setTheme: (next, persist = true) => {
      setThemeState(next);
      if (persist) persistField({ themePreference: next });
    },
    setAccentColor: (next, persist = true) => {
      setAccentState(next);
      if (persist) persistField({ accentColor: next });
    },
    setWallpaper: (next, persist = true) => {
      setWallpaperState(next);
      setWallpaperConfigState(legacyPresetToWallpaperConfig(next));
      if (persist) persistField({ wallpaper: next });
    },
    setWallpaperConfig: (next, persist = true) => {
      const clean = sanitizeWallpaperConfig(next);
      const legacy = wallpaperConfigToLegacyPreset(clean);
      setWallpaperConfigState(clean);
      setWallpaperState(legacy);
      if (persist) persistField({ wallpaper: legacy });
    },
    resetWallpaperConfig: () => {
      setWallpaperConfigState(DEFAULT_CHAT_WALLPAPER);
      setWallpaperState('nebula');
      persistField({ wallpaper: 'nebula' });
    },
    setAnimationIntensity: (next, persist = true) => {
      setAnimationState(next);
      if (persist) persistField({ animationIntensity: next });
    },
    setCustomCursor: (next, persist = true) => {
      setCursorState(next);
      if (persist) persistField({ customCursor: next });
    },
    toggleWidget: (widgetId) => {
      setHiddenWidgets((prev) => {
        const next = prev.includes(widgetId)
          ? prev.filter((id) => id !== widgetId)
          : [...prev, widgetId];
        persistField({ hiddenWidgets: next });
        return next;
      });
    },
  };

  return (
    <PersonalizationContext.Provider value={value}>{children}</PersonalizationContext.Provider>
  );
}

export function usePersonalization() {
  const ctx = useContext(PersonalizationContext);
  if (!ctx) {
    throw new Error('usePersonalization must be used inside PersonalizationProvider');
  }
  return ctx;
}
