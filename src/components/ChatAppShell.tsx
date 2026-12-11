import { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Cake,
  Calendar,
  CircleDot,
  DoorOpen,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  Megaphone,
  MessageSquare,
  Phone,
  PhoneCall,
  PhoneOff,
  Settings,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { CallSession, NavSection, Profile } from '../types/ma2';
import { BrandMark } from './BrandMark';
import { MemberAvatar } from './MemberAvatar';

interface ChatAppShellProps {
  currentUser: Profile;
  activeTab: NavSection;
  onSelectTab: (tab: NavSection) => void;
  unreadMessages: number;
  unreadAlerts?: number;
  inConversation?: boolean;
  incomingCall?: CallSession | null;
  incomingCallerAvatar?: string;
  onJoinCall?: (callId: string) => void;
  onDismissCall?: (callId: string) => void;
  children: React.ReactNode;
}

const HUB_ITEMS: Array<{
  id: NavSection;
  label: string;
  desc: string;
  icon: typeof DoorOpen;
  accent: string;
}> = [
  {
    id: 'rooms',
    label: 'NOVA Rooms',
    desc: 'Topic & private spaces',
    icon: DoorOpen,
    accent: 'from-sky-500 to-blue-600',
  },
  {
    id: 'assistant',
    label: 'NOVA AI',
    desc: 'Smart summaries & translate',
    icon: Bot,
    accent: 'from-violet-500 to-indigo-600',
  },
  {
    id: 'events',
    label: 'Events & Calendar',
    desc: 'Plans, RSVPs & reminders',
    icon: Calendar,
    accent: 'from-blue-500 to-cyan-500',
  },
  {
    id: 'community',
    label: 'Polls & Community',
    desc: 'Quick circle polls & votes',
    icon: BarChart3,
    accent: 'from-indigo-500 to-purple-600',
  },
  {
    id: 'announcements',
    label: 'Announcements',
    desc: 'Pinned circle notices',
    icon: Megaphone,
    accent: 'from-amber-500 to-orange-600',
  },
  {
    id: 'celebrations',
    label: 'Birthdays',
    desc: 'Birthdays & milestones',
    icon: Cake,
    accent: 'from-pink-500 to-rose-600',
  },
  {
    id: 'workspace',
    label: 'Personal Notes',
    desc: 'Notes, docs & checklists',
    icon: BookOpen,
    accent: 'from-emerald-500 to-teal-600',
  },
  {
    id: 'gallery',
    label: 'Shared Media',
    desc: 'Photos & circle memories',
    icon: ImageIcon,
    accent: 'from-cyan-500 to-blue-600',
  },
  {
    id: 'friends',
    label: 'Friends Directory',
    desc: 'People, requests & NOVA IDs',
    icon: Users,
    accent: 'from-sky-500 to-indigo-600',
  },
];

export function ChatAppShell({
  currentUser,
  activeTab,
  onSelectTab,
  unreadMessages,
  unreadAlerts = 0,
  inConversation = false,
  incomingCall,
  incomingCallerAvatar,
  onJoinCall,
  onDismissCall,
  children,
}: ChatAppShellProps) {
  const [hubOpen, setHubOpen] = useState(false);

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

  // Clean Primary Navigation (Chats, Private E2EE, Calls, Stories, Friends, Settings)
  const desktopNavTabs: Array<{
    id: NavSection;
    label: string;
    icon: typeof MessageSquare;
    badge?: number;
  }> = [
    { id: 'messages', label: 'Chats', icon: MessageSquare, badge: unreadMessages },
    { id: 'e2ee', label: 'Private E2EE', icon: Lock },
    { id: 'connect', label: 'Calls', icon: PhoneCall, badge: incomingCall ? 1 : 0 },
    { id: 'stories', label: 'Stories', icon: CircleDot },
    { id: 'friends', label: 'Friends', icon: Users },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const mobileNavTabs: Array<{
    id: NavSection;
    label: string;
    icon: typeof MessageSquare;
    badge?: number;
  }> = [
    { id: 'messages', label: 'Chats', icon: MessageSquare, badge: unreadMessages },
    { id: 'e2ee', label: 'Private', icon: Lock },
    { id: 'connect', label: 'Calls', icon: PhoneCall, badge: incomingCall ? 1 : 0 },
    { id: 'stories', label: 'Stories', icon: CircleDot },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const isFullBleedChat = activeTab === 'messages' || activeTab === 'e2ee';
  const hideMobileChrome = isFullBleedChat && inConversation;
  const isHubTab = HUB_ITEMS.some((item) => item.id === activeTab);

  const mobileTitle: Partial<Record<NavSection, string>> = {
    messages: 'NOVA CHAT',
    e2ee: 'Private E2EE',
    connect: 'Calls',
    stories: 'Stories',
    friends: 'Friends',
    settings: 'Settings',
    profile: 'Profile',
    notifications: 'Alerts',
    rooms: 'NOVA Rooms',
    assistant: 'NOVA AI',
    events: 'Events',
    community: 'Polls',
    announcements: 'Announcements',
    celebrations: 'Birthdays',
    workspace: 'Notes',
    gallery: 'Shared Media',
  };

  return (
    <div className="h-[100dvh] w-full max-w-full flex flex-col md:flex-row bg-[#F4F7FC] dark:bg-[#060913] text-slate-900 dark:text-slate-100 overflow-hidden relative">
      {/* Desktop Left Navigation Rail */}
      <aside
        aria-label="Primary Navigation"
        className="hidden md:flex flex-col items-center justify-between w-[68px] shrink-0 bg-white dark:bg-[#0B1020] border-r border-slate-200/80 dark:border-white/[0.07] py-3.5 z-40"
      >
        <div className="flex flex-col items-center gap-2 w-full">
          <button
            type="button"
            onClick={() => onSelectTab('messages')}
            title="NOVA CHAT"
            className="mb-2 rounded-xl hover:scale-105 transition-transform"
          >
            <BrandMark size="xs" />
          </button>

          {desktopNavTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                title={tab.label}
                aria-label={tab.label}
                className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition-all ${
                  active
                    ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-5 h-5" />
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-sky-500 to-violet-500 text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums shadow">
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </button>
            );
          })}

          <div className="w-7 h-px bg-slate-200 dark:bg-white/10 my-1" />

          {/* NOVA Hub Launcher (Rooms, AI, Polls, Events, Notes, Media) */}
          <button
            type="button"
            onClick={() => setHubOpen(true)}
            title="NOVA Hub — Rooms, AI, Events & Tools"
            aria-label="Open NOVA Hub"
            className={`w-11 h-11 rounded-xl flex items-center justify-center transition-all ${
              isHubTab
                ? 'bg-blue-600/15 text-blue-600 dark:text-sky-400 border border-blue-500/35'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
          </button>

          {/* Notifications shortcut */}
          <button
            type="button"
            onClick={() => onSelectTab('notifications')}
            title="Notifications"
            aria-label="Notifications"
            className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition-all ${
              activeTab === 'notifications'
                ? 'bg-blue-600/15 text-blue-600 dark:text-sky-400 border border-blue-500/35'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Bell className="w-5 h-5" />
            {unreadAlerts > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-violet-500 ring-2 ring-white dark:ring-[#0B1020]" />
            )}
          </button>
        </div>

        {/* Profile Avatar at bottom of rail */}
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          title={`${currentUser.displayName} — Profile`}
          aria-label="Open your profile"
          className={`p-1 rounded-full transition-all ${
            activeTab === 'profile'
              ? 'ring-2 ring-blue-500'
              : 'hover:ring-2 hover:ring-slate-300 dark:hover:ring-white/20'
          }`}
        >
          <MemberAvatar
            src={currentUser.avatarUrl}
            name={currentUser.displayName}
            size="xs"
            isOnline
            showPresence
          />
        </button>
      </aside>

      {/* Mobile Compact Header (HIDDEN completely when inside an individual conversation) */}
      {!hideMobileChrome && (
        <header className="md:hidden shrink-0 pt-safe bg-white dark:bg-[#0B1020] border-b border-slate-200/80 dark:border-white/[0.07] z-30">
          <div className="h-14 px-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {activeTab === 'messages' && <BrandMark size="xs" />}
              <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
                {activeTab === 'messages' ? (
                  <>
                    NOVA <span className="ma2-metallic-text">CHAT</span>
                  </>
                ) : (
                  mobileTitle[activeTab] || 'NOVA CHAT'
                )}
              </h1>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setHubOpen(true)}
                aria-label="Open NOVA Hub"
                title="NOVA Hub"
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  isHubTab
                    ? 'bg-blue-600/15 text-blue-600 dark:text-sky-400'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                }`}
              >
                <LayoutGrid className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => onSelectTab('notifications')}
                aria-label="Notifications"
                className="relative w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
              >
                <Bell className="w-5 h-5" />
                {unreadAlerts > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-violet-500" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onSelectTab('profile')}
                aria-label="Open your profile"
                className={`p-0.5 rounded-full transition-all ${
                  activeTab === 'profile' ? 'ring-2 ring-blue-500' : ''
                }`}
              >
                <MemberAvatar
                  src={currentUser.avatarUrl}
                  name={currentUser.displayName}
                  size="xs"
                  isOnline
                  showPresence
                />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Floating Incoming Call Alert (accessible even while inside an active conversation) */}
      {incomingCall && activeTab !== 'connect' && (
        <div className="fixed top-3 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-[70] pt-safe">
          <div className="rounded-2xl bg-[#10182E]/95 backdrop-blur-xl text-white border border-blue-500/35 shadow-2xl shadow-blue-950/60 px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <MemberAvatar
                src={incomingCallerAvatar}
                name={incomingCall.hostName}
                size="sm"
                isOnline
                showPresence
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  {incomingCall.hostName}
                </p>
                <p className="text-xs text-sky-400 flex items-center gap-1.5">
                  {incomingCall.callType === 'voice' ? (
                    <Phone className="w-3 h-3 shrink-0" />
                  ) : (
                    <Video className="w-3 h-3 shrink-0" />
                  )}
                  <span className="truncate">
                    Incoming {incomingCall.callType} call...
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onDismissCall?.(incomingCall.id)}
                aria-label="Decline call"
                className="w-10 h-10 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors shadow"
              >
                <PhoneOff className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onJoinCall?.(incomingCall.id)}
                aria-label="Accept call"
                className="w-10 h-10 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 text-white flex items-center justify-center transition-all shadow"
              >
                {incomingCall.callType === 'voice' ? (
                  <Phone className="w-4 h-4" />
                ) : (
                  <Video className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main
        className={
          isFullBleedChat
            ? `flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden ${
                hideMobileChrome ? '' : 'pb-16 md:pb-0'
              }`
            : 'flex-1 min-w-0 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 pb-20 md:pb-6'
        }
      >
        {isFullBleedChat ? children : <div className="max-w-5xl w-full mx-auto">{children}</div>}
      </main>

      {/* Mobile Bottom Navigation Bar (HIDDEN completely inside individual conversations) */}
      {!hideMobileChrome && (
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 pb-safe bg-white/95 dark:bg-[#0B1020]/95 backdrop-blur-xl border-t border-slate-200/80 dark:border-white/[0.07] z-30"
        >
          <div className="h-16 grid grid-cols-5 items-center px-1">
            {mobileNavTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className={`relative flex flex-col items-center justify-center h-full min-h-[48px] text-[11px] font-medium transition-colors ${
                    active
                      ? 'text-blue-600 dark:text-sky-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <span
                    className={`px-3.5 py-1 rounded-full transition-all mb-0.5 ${
                      active
                        ? 'bg-gradient-to-r from-blue-600/15 to-violet-600/20 text-blue-600 dark:text-sky-300'
                        : ''
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="whitespace-nowrap leading-none">{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className="absolute top-1.5 right-1/2 translate-x-4 min-w-[16px] h-[16px] px-1 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white font-mono text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* NOVA Hub Modal (Clean on-demand access to Rooms, AI, Polls, Events, Notes, Birthdays, Media) */}
      {hubOpen && (
        <div
          className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setHubOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#0D1324] border border-slate-200 dark:border-white/10 shadow-2xl p-5 space-y-4 ma2-fade-in"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <BrandMark size="xs" />
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    NOVA Hub
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Spaces, AI assistant &amp; social utilities
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHubOpen(false)}
                aria-label="Close NOVA Hub"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {HUB_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setHubOpen(false);
                    }}
                    className={`p-3 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                      active
                        ? 'border-blue-500/50 bg-blue-600/10'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] hover:border-blue-500/35 hover:bg-blue-600/[0.06]'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl bg-gradient-to-br ${item.accent} text-white flex items-center justify-center shrink-0 shadow-sm`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {item.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
