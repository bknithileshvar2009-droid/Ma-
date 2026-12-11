import { useState } from 'react';
import { Check, Grid, Palette, RotateCcw, Sparkles } from 'lucide-react';
import { usePersonalization } from '../lib/personalization';
import {
  type ChatPatternId,
  GRADIENT_PRESETS,
  PATTERN_PRESETS,
  SOLID_SWATCHES,
} from '../lib/wallpapers';

type CustomizerTab = 'gradients' | 'patterns' | 'custom';

interface WallpaperCustomizerProps {
  compact?: boolean;
}

export function WallpaperCustomizer({ compact = false }: WallpaperCustomizerProps) {
  const { wallpaperConfig, setWallpaperConfig, resetWallpaperConfig } = usePersonalization();

  const initialTab: CustomizerTab =
    wallpaperConfig.kind === 'custom_solid' || wallpaperConfig.kind === 'custom_gradient'
      ? 'custom'
      : wallpaperConfig.kind === 'pattern'
        ? 'patterns'
        : 'gradients';

  const [activeTab, setActiveTab] = useState<CustomizerTab>(initialTab);

  const selectGradient = (presetId: string) => {
    setWallpaperConfig({
      ...wallpaperConfig,
      kind: 'gradient',
      presetId,
    });
  };

  const selectPattern = (patternId: ChatPatternId) => {
    setWallpaperConfig({
      ...wallpaperConfig,
      kind:
        wallpaperConfig.kind === 'custom_solid' || wallpaperConfig.kind === 'custom_gradient'
          ? wallpaperConfig.kind
          : 'pattern',
      patternId,
      patternOpacity:
        patternId !== 'none' && wallpaperConfig.patternOpacity === 0
          ? 45
          : wallpaperConfig.patternOpacity,
    });
  };

  const setCustomMode = (mode: 'custom_solid' | 'custom_gradient') => {
    setWallpaperConfig({
      ...wallpaperConfig,
      kind: mode,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-white">
            Chat Wallpaper Studio
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Customize conversation backgrounds with preset gradients, geometric patterns, or custom
            colors.
          </p>
        </div>
        <button
          type="button"
          onClick={resetWallpaperConfig}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      </div>

      {/* Live Preview Canvas (uses the exact CSS variables applied to real chats) */}
      <div
        className={`nova-custom-wallpaper rounded-2xl border border-slate-200 dark:border-white/15 overflow-hidden ${
          compact ? 'p-3.5' : 'p-4'
        }`}
      >
        <div className="space-y-2.5 max-w-md mx-auto">
          <div className="flex justify-start">
            <div className="max-w-[78%] rounded-2xl rounded-tl-sm px-3.5 py-2 bg-white/95 dark:bg-[#131B31]/95 border border-slate-200/80 dark:border-white/10 shadow-sm">
              <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed">
                This wallpaper looks crisp in both direct and encrypted chats.
              </p>
              <p className="text-[10px] text-slate-400 text-right mt-0.5 tabular-nums">10:42 AM</p>
            </div>
          </div>
          <div className="flex justify-end">
            <div className="max-w-[78%] rounded-2xl rounded-tr-sm px-3.5 py-2 bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-sm">
              <p className="text-xs leading-relaxed">
                Applied immediately across all conversations.
              </p>
              <p className="text-[10px] text-blue-100/80 text-right mt-0.5 tabular-nums">
                10:43 AM
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
        {(
          [
            { id: 'gradients', label: 'Gradients', icon: Sparkles },
            { id: 'patterns', label: 'Patterns', icon: Grid },
            { id: 'custom', label: 'Custom Colors', icon: Palette },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-white dark:bg-[#16203B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Preset Gradients */}
      {activeTab === 'gradients' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {GRADIENT_PRESETS.map((preset) => {
            const selected =
              (wallpaperConfig.kind === 'gradient' || wallpaperConfig.kind === 'pattern') &&
              wallpaperConfig.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectGradient(preset.id)}
                className={`group text-left rounded-xl p-2 border transition-all ${
                  selected
                    ? 'border-blue-500 bg-blue-600/10 ring-1 ring-blue-500/40'
                    : 'border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 hover:border-slate-300 dark:hover:border-white/25'
                }`}
              >
                <div
                  className="h-12 w-full rounded-lg relative overflow-hidden border border-black/10 dark:border-white/10 mb-2"
                  style={{ background: preset.swatch }}
                >
                  {selected && (
                    <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shadow">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                  {preset.label}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Patterns + Opacity */}
      {activeTab === 'patterns' && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {PATTERN_PRESETS.map((pat) => {
              const selected = wallpaperConfig.patternId === pat.id;
              return (
                <button
                  key={pat.id}
                  type="button"
                  onClick={() => selectPattern(pat.id)}
                  className={`text-left rounded-xl p-2.5 border transition-all ${
                    selected
                      ? 'border-blue-500 bg-blue-600/10 ring-1 ring-blue-500/40'
                      : 'border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 hover:border-slate-300 dark:hover:border-white/25'
                  }`}
                >
                  <div
                    className="h-11 w-full rounded-lg bg-[#0d1428] border border-white/10 mb-2 relative"
                    style={{
                      backgroundImage: pat.buildImage('rgba(148, 163, 184, 0.34)'),
                      backgroundSize: pat.size,
                    }}
                  >
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shadow">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {pat.label}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                Pattern Intensity
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {wallpaperConfig.patternOpacity}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={wallpaperConfig.patternOpacity}
              disabled={wallpaperConfig.patternId === 'none'}
              onChange={(e) =>
                setWallpaperConfig({
                  ...wallpaperConfig,
                  patternOpacity: Number(e.target.value),
                })
              }
              aria-label="Pattern intensity"
              className="w-full accent-blue-600 disabled:opacity-40"
            />
          </div>
        </div>
      )}

      {/* Custom Colors (Solid or 2-Color Gradient) */}
      {activeTab === 'custom' && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCustomMode('custom_solid')}
              className={`py-2 px-3 rounded-xl border text-xs font-medium transition-colors ${
                wallpaperConfig.kind === 'custom_solid'
                  ? 'border-blue-500 bg-blue-600/15 text-slate-900 dark:text-white'
                  : 'border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 text-slate-600 dark:text-slate-300'
              }`}
            >
              Solid Color
            </button>
            <button
              type="button"
              onClick={() => setCustomMode('custom_gradient')}
              className={`py-2 px-3 rounded-xl border text-xs font-medium transition-colors ${
                wallpaperConfig.kind === 'custom_gradient'
                  ? 'border-blue-500 bg-blue-600/15 text-slate-900 dark:text-white'
                  : 'border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 text-slate-600 dark:text-slate-300'
              }`}
            >
              Custom 2-Stop Gradient
            </button>
          </div>

          {/* Quick Color Swatches */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Quick Swatches
            </p>
            <div className="flex flex-wrap gap-2">
              {SOLID_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() =>
                    setWallpaperConfig({
                      ...wallpaperConfig,
                      kind:
                        wallpaperConfig.kind === 'custom_gradient'
                          ? 'custom_gradient'
                          : 'custom_solid',
                      customColor1: hex,
                    })
                  }
                  title={hex}
                  aria-label={`Select color ${hex}`}
                  className={`w-8 h-8 rounded-lg border transition-transform hover:scale-105 ${
                    wallpaperConfig.customColor1.toLowerCase() === hex.toLowerCase()
                      ? 'border-blue-500 ring-2 ring-blue-500/40'
                      : 'border-slate-300 dark:border-white/20'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          {/* Native Color Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  {wallpaperConfig.kind === 'custom_gradient' ? 'Start Color' : 'Background Color'}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                  {wallpaperConfig.customColor1}
                </p>
              </div>
              <input
                type="color"
                value={wallpaperConfig.customColor1}
                onChange={(e) =>
                  setWallpaperConfig({
                    ...wallpaperConfig,
                    kind:
                      wallpaperConfig.kind === 'custom_gradient'
                        ? 'custom_gradient'
                        : 'custom_solid',
                    customColor1: e.target.value,
                  })
                }
                aria-label="Primary custom wallpaper color"
                className="w-10 h-9 rounded-lg border-0 bg-transparent cursor-pointer"
              />
            </label>

            {wallpaperConfig.kind === 'custom_gradient' && (
              <label className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    End Color
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                    {wallpaperConfig.customColor2}
                  </p>
                </div>
                <input
                  type="color"
                  value={wallpaperConfig.customColor2}
                  onChange={(e) =>
                    setWallpaperConfig({
                      ...wallpaperConfig,
                      kind: 'custom_gradient',
                      customColor2: e.target.value,
                    })
                  }
                  aria-label="Secondary custom gradient color"
                  className="w-10 h-9 rounded-lg border-0 bg-transparent cursor-pointer"
                />
              </label>
            )}
          </div>

          {wallpaperConfig.kind === 'custom_gradient' && (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-black/25 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Gradient Angle
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {wallpaperConfig.customAngle}°
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={360}
                step={5}
                value={wallpaperConfig.customAngle}
                onChange={(e) =>
                  setWallpaperConfig({
                    ...wallpaperConfig,
                    kind: 'custom_gradient',
                    customAngle: Number(e.target.value),
                  })
                }
                aria-label="Gradient angle"
                className="w-full accent-blue-600"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
