import { MessageSquare, PhoneCall, CircleDot, Settings, Globe, Bell } from 'lucide-react';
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
  const messagingTabs: Array<{ id: NavSection; label: string; icon: typeof MessageSquare; badge?: number }> = [
    { id: 'messages', label: 'Chats', icon: MessageSquare, badge: unreadMessages },
    { id: 'connect', label: 'Calls', icon: PhoneCall, badge: incomingCall ? 1 : 0 },
    { id: 'stories', label: 'Status', icon: CircleDot },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#05070D] text-slate-100 relative z-10">
      {/* Top Standalone Messaging App Header */}
      <header className="h-14 sm:h-16 border-b border-white/10 bg-[#080C17]/90 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <BrandMark size="xs" animated3d />
          <div>
            <h1 className="font-display text-sm sm:text-base font-bold tracking-tight ma2-metallic-text">
              MA² Messenger
            </h1>
            <p className="text-[10px] font-mono text-emerald-400">Secure Peer-to-Peer Circle</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={() => onSelectTab('universe')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-500/40 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-semibold transition-colors"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">MA² Universe</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('profile')}
            className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition-colors"
          >
            <MemberAvatar
              src={currentUser.avatarUrl}
              name={currentUser.displayName}
              size="xs"
              isOnline
              showPresence
            />
            <span className="hidden md:inline text-xs font-medium text-slate-200 max-w-[100px] truncate">
              @{currentUser.username}
            </span>
          </button>
        </div>
      </header>

      {/* Incoming Call Alert Banner */}
      {incomingCall && activeTab !== 'connect' && (
        <div className="px-4 sm:px-6 pt-3">
          <div className="max-w-5xl mx-auto rounded-2xl border border-emerald-500/40 bg-emerald-600/20 backdrop-blur-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-lg shadow-emerald-900/30">
            <div className="flex items-center gap-2.5 text-xs">
              <PhoneCall className="w-4 h-4 text-emerald-400 animate-pulse" />
              <span className="font-semibold text-white">
                {incomingCall.hostName} is calling · &ldquo;{incomingCall.title}&rdquo; (
                {incomingCall.callType})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDismissCall?.(incomingCall.id)}
                className="px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium transition-colors"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => onJoinCall?.(incomingCall.id)}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors shadow"
              >
                Answer Call
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Messaging Viewport */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-3 sm:p-5 lg:p-6 ma2-fade-in flex flex-col min-h-0">
        {children}
      </main>

      {/* Standalone Messaging Bottom Navigation Bar (WhatsApp style) */}
      <nav
        aria-label="Messaging Navigation"
        className="h-16 border-t border-white/10 bg-[#080C17]/95 backdrop-blur-xl grid grid-cols-4 items-center px-2 sticky bottom-0 z-40"
      >
        {messagingTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex flex-col items-center justify-center h-full text-[11px] font-medium transition-colors ${
                active
                  ? 'text-blue-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-5 h-5 mb-1" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="absolute top-2 right-6 min-w-[16px] h-[16px] px-1 rounded-full bg-blue-600 text-white font-mono text-[9px] font-bold flex items-center justify-center tabular-nums shadow">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
