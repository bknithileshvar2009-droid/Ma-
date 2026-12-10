import { useEffect } from 'react';
import {
  CircleDot,
  MessageSquare,
  Moon,
  PhoneCall,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import { usePersonalization } from '../lib/personalization';
import type { CallSession, NavSection, Profile } from '../types/ma2';
import { BrandMark } from './BrandMark';
import { MemberAvatar } from './MemberAvatar';
import { PWAInstallButton } from './PWAInstallButton';

interface ChatAppShellProps {
  currentUser: Profile;
  activeTab: NavSection;
  onSelectTab: (tab: NavSection) => void;
  unreadMessages: number;
  incomingCall?: CallSession | null;
  onJoinCall?: (callId: string) => void;
  onDismissCall?: (callId: string) => void;
  children: React.ReactNode;
}

export function ChatAppShell({
  currentUser,
  activeTab,
  onSelectTab,
  unreadMessages,
  incomingCall,
  onJoinCall,
  onDismissCall,
  children,
}: ChatAppShellProps) {
  const { theme, setTheme } = usePersonalization();

  // Gentle incoming call ringtone using Web Audio API while ringing
  useEffect(() => {
    if (!incomingCall || activeTab === 'connect') return;
    let ctx: AudioContext | null = null;
    const playTone = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = ctx || new AudioCtx();
        const now = ctx.currentTime;
        [523.25, 659.25].forEach((freq, i) => {
          if (!ctx) return;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.16);
          gain.gain.setValueAtTime(0.0001, now + i * 0.16);
          gain.gain.exponentialRampToValueAtTime(0.055, now + i * 0.16 + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.32);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.16);
          osc.stop(now + i * 0.16 + 0.34);
        });
      } catch {
        // Ignore audio autoplay restrictions until user gesture
      }
    };
    playTone();
    const timer = window.setInterval(playTone, 3200);
    return () => {
      window.clearInterval(timer);
      if (ctx) void ctx.close().catch(() => {});
    };
  }, [incomingCall?.id, activeTab]);

  const navTabs: Array<{
    id: NavSection;
    label: string;
    icon: typeof MessageSquare;
    badge?: number;
  }> = [
    { id: 'messages', label: 'Chats', icon: MessageSquare, badge: unreadMessages },
    { id: 'connect', label: 'Calls', icon: PhoneCall, badge: incomingCall ? 1 : 0 },
    { id: 'stories', label: 'Status', icon: CircleDot },
    { id: 'friends', label: 'People', icon: Users },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#05070D] text-slate-900 dark:text-slate-100 relative z-10">
      {/* Clean 3-Zone Top Header */}
      <header className="h-14 sm:h-16 border-b border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#080C17]/90 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-40">
        {/* Zone 1: Brand */}
        <button
          type="button"
          onClick={() => onSelectTab('messages')}
          className="flex items-center gap-2.5 shrink-0 focus:outline-none"
        >
          <BrandMark size="xs" animated3d />
          <span className="font-display text-base font-bold tracking-tight ma2-metallic-text whitespace-nowrap">
            MA²
          </span>
        </button>

        {/* Zone 2: Desktop Primary Navigation (5 core items, single-line) */}
        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center gap-1 p-1 rounded-2xl bg-slate-100/90 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10"
        >
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span
                    className={`min-w-[18px] h-[18px] px-1 rounded-full font-mono text-[10px] font-bold inline-flex items-center justify-center tabular-nums ${
                      active
                        ? 'bg-blue-600 dark:bg-white text-white dark:text-blue-700'
                        : 'bg-blue-600 text-white'
                    }`}
                  >
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Compact Utilities + Profile */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors shrink-0"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-blue-600" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('profile')}
            aria-label="Open your profile"
            className={`flex items-center gap-2 pl-1 pr-2.5 py-1 min-h-[40px] rounded-xl border transition-colors shrink-0 ${
              activeTab === 'profile'
                ? 'border-blue-500/50 bg-blue-600/10 dark:bg-blue-600/20'
                : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 hover:bg-slate-200/80 dark:hover:bg-white/10'
            }`}
          >
            <MemberAvatar
              src={currentUser.avatarUrl}
              name={currentUser.displayName}
              size="xs"
              isOnline
              showPresence
            />
            <span className="hidden lg:inline text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[100px] truncate">
              {currentUser.displayName.split(' ')[0]}
            </span>
          </button>
        </div>
      </header>

      {/* Incoming Call Banner */}
      {incomingCall && activeTab !== 'connect' && (
        <div className="px-4 sm:px-6 pt-3">
          <div className="max-w-5xl mx-auto rounded-2xl border border-emerald-500/40 bg-emerald-600/15 dark:bg-emerald-600/20 backdrop-blur-md px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg shadow-emerald-900/15">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm">
              <PhoneCall className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-white">
                {incomingCall.hostName} is calling ({incomingCall.callType})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDismissCall?.(incomingCall.id)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors"
              >
                Decline
              </button>
              <button
                type="button"
                onClick={() => onJoinCall?.(incomingCall.id)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors shadow"
              >
                Accept
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Messaging Viewport */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-2.5 sm:p-5 lg:p-6 pb-20 md:pb-6 ma2-fade-in flex flex-col min-h-0">
        {children}
      </main>

      {/* Mobile Bottom Navigation Bar (5 clean tabs, >=48px touch targets) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 h-16 border-t border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#080C17]/95 backdrop-blur-xl grid grid-cols-5 items-center px-1 z-40"
      >
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex flex-col items-center justify-center h-full min-h-[48px] text-[11px] font-medium transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {active && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600 dark:bg-blue-400" />
              )}
              <Icon className="w-5 h-5 mb-0.5" />
              <span className="whitespace-nowrap">{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="absolute top-1.5 right-1/2 translate-x-4 min-w-[16px] h-[16px] px-1 rounded-full bg-blue-600 text-white font-mono text-[9px] font-bold flex items-center justify-center tabular-nums shadow">
                  {tab.badge > 99 ? '99+' : tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
