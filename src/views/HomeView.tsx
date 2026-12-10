import { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Images,
  Lock,
  Maximize2,
  Megaphone,
  MessageSquare,
  Users,
  X,
} from 'lucide-react';
import ma2LogoImg from '../assets/reference_logo_source.png';
import ma2MonogramImg from '../assets/images/ma2_minimal_monogram_1796816937659.jpg';
import ma2HoodieImg from '../assets/images/ma2_apparel_hoodie_1796816937607.jpg';
import ma2CardImg from '../assets/images/ma2_obsidian_card_1796816939451.jpg';
import type { NavSection, PlatformSettings, Profile } from '../types/ma2';
import { BrandMark } from '../components/BrandMark';

interface HomeViewProps {
  profile: Profile;
  settings: PlatformSettings | null;
  approvedCount: number;
  onlineCount: number;
  postsCount: number;
  eventsCount: number;
  onNavigate: (tab: NavSection) => void;
}

const IDENTITY_ASSETS = [
  {
    id: 'master',
    title: 'Master Circle Crest',
    subtitle: 'Official 3D metallic emblem · Sapphire & Violet orbit',
    src: ma2LogoImg,
  },
  {
    id: 'monogram',
    title: 'Minimalist Monogram',
    subtitle: 'Clean 2D geometric stamp & app icon lockup',
    src: ma2MonogramImg,
  },
  {
    id: 'card',
    title: 'Obsidian Access Pass',
    subtitle: 'Anodized aluminum membership card concept',
    src: ma2CardImg,
  },
  {
    id: 'apparel',
    title: 'Circle Apparel',
    subtitle: 'Heavyweight obsidian fleece embroidery',
    src: ma2HoodieImg,
  },
];

export function HomeView({
  profile,
  settings,
  approvedCount,
  onlineCount,
  postsCount,
  eventsCount,
  onNavigate,
}: HomeViewProps) {
  const [lightboxAsset, setLightboxAsset] = useState<(typeof IDENTITY_ASSETS)[number] | null>(null);

  return (
    <div className="space-y-8">
      {/* Split Hero */}
      <section className="ma2-glass rounded-3xl p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-5">
          <div className="flex items-center gap-2.5 text-xs font-mono tracking-wider text-blue-600 dark:text-blue-300">
            <Lock className="w-3.5 h-3.5" />
            <span>PRIVATE · EXCLUSIVE · CONNECTED</span>
          </div>

          <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight ma2-metallic-text balance-text">
            {settings?.circleName || 'MA²'} — {settings?.tagline || 'Only Us. Our Own World.'}
          </h2>

          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
            Welcome inside, {profile.displayName}. Every conversation, shared photograph, announcement, room, and gathering inside this space exists strictly for approved members of our circle.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('feed')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
            >
              Open Friendship Space
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('messages')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors"
            >
              <MessageSquare className="w-4 h-4 text-blue-500" />
              Jump to Chat 2.0
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col items-center justify-center">
          <button
            type="button"
            onClick={() => setLightboxAsset(IDENTITY_ASSETS[0])}
            className="group relative rounded-full focus:outline-none"
            aria-label="Inspect full resolution MA² emblem"
          >
            <BrandMark
              size="hero"
              animated3d
              className="ma2-float transition-transform duration-300 group-hover:scale-[1.03]"
            />
            <span className="absolute bottom-3 right-3 w-9 h-9 rounded-full bg-black/75 border border-white/20 flex items-center justify-center text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity">
              <Maximize2 className="w-4 h-4" />
            </span>
          </button>
        </div>
      </section>

      {/* Circle Metrics Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('friends')}
          className="ma2-glass rounded-2xl p-5 text-left hover:border-blue-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2">
            <span>Approved Circle</span>
            <Users className="w-4 h-4 text-blue-500" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {approvedCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {onlineCount} online now
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('gallery')}
          className="ma2-glass rounded-2xl p-5 text-left hover:border-blue-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2">
            <span>Shared Memories</span>
            <Images className="w-4 h-4 text-violet-500" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {postsCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Private gallery posts</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('events')}
          className="ma2-glass rounded-2xl p-5 text-left hover:border-blue-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2">
            <span>Circle Events</span>
            <Calendar className="w-4 h-4 text-sky-500" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {eventsCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Shared calendar</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('announcements')}
          className="ma2-glass rounded-2xl p-5 text-left hover:border-blue-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2">
            <span>Circle Notices</span>
            <Megaphone className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            Live
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Admin announcements</p>
        </button>
      </section>

      {/* Brand Identity Showcase */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Official MA² Identity
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Crest variations and tactile artifacts designed around our MA² emblem.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {IDENTITY_ASSETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setLightboxAsset(item)}
              className="group ma2-glass rounded-2xl overflow-hidden text-left hover:border-blue-500/40 transition-colors flex flex-col"
            >
              <div className="aspect-[4/3] w-full bg-black overflow-hidden">
                <img
                  src={item.src}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <div className="p-4 space-y-1">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {item.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                  {item.subtitle}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Lightbox */}
      {lightboxAsset && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setLightboxAsset(null)}
        >
          <div
            className="max-w-3xl w-full ma2-glass rounded-3xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-white/10">
              <div>
                <p className="font-display font-semibold text-slate-900 dark:text-white">
                  {lightboxAsset.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lightboxAsset.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxAsset(null)}
                aria-label="Close preview"
                className="w-9 h-9 rounded-xl border border-slate-300 dark:border-white/10 bg-white/60 dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={lightboxAsset.src}
                alt={lightboxAsset.title}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
