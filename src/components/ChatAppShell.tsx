import { useEffect } from 'react';
import {
  CircleDot,
  MessageSquare,
  Phone,
  PhoneCall,
  PhoneOff,
  Settings,
  Users,
  Video,
} from 'lucide-react';
import type { CallSession, NavSection, Profile } from '../types/ma2';
import { BrandMark } from './BrandMark';
import { MemberAvatar } from './MemberAvatar';

interface ChatAppShellProps {
  currentUser: Profile;
  activeTab: NavSection;
  onSelectTab: (tab: NavSection) => void;
  unreadMessages: number;
  inConversation?: boolean;
  incomingCall?: CallSession | null;
  incomingCallerAvatar?: string;
  onJoinCall?: (callId: string) => void;
  onDismissCall?: (callId: string) => void;
  children: React.ReactNode;
}

export function ChatAppShell({
  currentUser,
  activeTab,
  onSelectTab,
  unreadMessages,
  inConversation = false,
  incomingCall,
  incomingCallerAvatar,
  onJoinCall,
  onDismissCall,
  children,
}: ChatAppShellProps) {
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

  const isMessagesTab = activeTab === 'messages';
  const hideMobileChrome = isMessagesTab && inConversation;

  const mobileTitle: Partial<Record<NavSection, string>> = {
    messages: 'MA²',
    connect: 'Calls',
    stories: 'Status',
    friends: 'People',
    settings: 'Settings',
    profile: 'Profile',
    notifications: 'Alerts',
  };

  return (
    <div className="h-[100dvh] w-full max-w-full flex flex-col md:flex-row bg-[#F0F2F5] dark:bg-[#0B141A] text-[#111B21] dark:text-[#E9EDEF] overflow-hidden relative">
      {/* Desktop Left Navigation Rail (WhatsApp Web style — zero website header clutter) */}
      <aside
        aria-label="Primary Navigation"
        className="hidden md:flex flex-col items-center justify-between w-[64px] shrink-0 bg-[#F0F2F5] dark:bg-[#111B21] border-r border-black/[0.08] dark:border-white/[0.07] py-3 z-40"
      >
        <div className="flex flex-col items-center gap-2 w-full">
          <button
            type="button"
            onClick={() => onSelectTab('messages')}
            title="MA² Messenger"
            className="w-10 h-10 rounded-xl flex items-center justify-center mb-2 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <BrandMark size="xs" />
          </button>

          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                title={tab.label}
                aria-label={tab.label}
                className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
                  active
                    ? 'bg-[#D9FDD3] dark:bg-[#00A884]/20 text-[#008069] dark:text-[#00A884]'
                    : 'text-[#54656F] dark:text-[#8696A0] hover:bg-black/5 dark:hover:bg-white/[0.06] hover:text-[#111B21] dark:hover:text-[#E9EDEF]'
                }`}
              >
                <Icon className="w-5 h-5" />
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#00A884] text-[#111B21] font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Profile Avatar at bottom of rail */}
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          title={`${currentUser.displayName} — Profile`}
          aria-label="Open your profile"
          className={`p-1 rounded-full transition-all ${
            activeTab === 'profile'
              ? 'ring-2 ring-[#00A884]'
              : 'hover:ring-2 hover:ring-black/15 dark:hover:ring-white/20'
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
        <header className="md:hidden shrink-0 pt-safe bg-white dark:bg-[#111B21] border-b border-black/[0.08] dark:border-white/[0.06] z-30">
          <div className="h-14 px-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {activeTab === 'messages' && <BrandMark size="xs" />}
              <h1 className="font-display text-xl font-bold tracking-tight text-[#111B21] dark:text-[#E9EDEF] truncate">
                {mobileTitle[activeTab] || 'MA²'}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => onSelectTab('profile')}
              aria-label="Open your profile"
              className={`p-0.5 rounded-full transition-all ${
                activeTab === 'profile' ? 'ring-2 ring-[#00A884]' : ''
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
        </header>
      )}

      {/* Floating Native Incoming Call Alert (accessible even while inside an active conversation) */}
      {incomingCall && activeTab !== 'connect' && (
        <div className="fixed top-3 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-[70] pt-safe">
          <div className="rounded-2xl bg-[#1F2C34] text-[#E9EDEF] border border-white/10 shadow-2xl px-4 py-3.5 flex items-center justify-between gap-3">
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
                <p className="text-xs text-[#00A884] flex items-center gap-1.5">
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
                className="w-10 h-10 rounded-full bg-[#00A884] hover:bg-[#06CF9C] text-[#111B21] flex items-center justify-center transition-colors shadow"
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

      {/* Main Content Area: edge-to-edge full height for Messages; clean padded scroll for secondary tabs */}
      <main
        className={
          isMessagesTab
            ? `flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden ${
                hideMobileChrome ? '' : 'pb-16 md:pb-0'
              }`
            : 'flex-1 min-w-0 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 pb-20 md:pb-6'
        }
      >
        {isMessagesTab ? (
          children
        ) : (
          <div className="max-w-5xl w-full mx-auto">{children}</div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (HIDDEN completely inside individual conversations) */}
      {!hideMobileChrome && (
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 pb-safe bg-white dark:bg-[#111B21] border-t border-black/[0.08] dark:border-white/[0.07] z-30"
        >
          <div className="h-16 grid grid-cols-5 items-center px-1">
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
                      ? 'text-[#008069] dark:text-[#00A884]'
                      : 'text-[#54656F] dark:text-[#8696A0]'
                  }`}
                >
                  <span
                    className={`px-3.5 py-1 rounded-full transition-colors mb-0.5 ${
                      active ? 'bg-[#D9FDD3] dark:bg-[#00A884]/20' : ''
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="whitespace-nowrap leading-none">{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className="absolute top-1.5 right-1/2 translate-x-4 min-w-[16px] h-[16px] px-1 rounded-full bg-[#00A884] text-[#111B21] font-mono text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
