import { useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  Award,
  Bell,
  BookOpen,
  Bot,
  Cake,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Dices,
  DoorOpen,
  FileText,
  Gamepad2,
  Globe,
  HeartHandshake,
  Home,
  Images,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  Music,
  PhoneCall,
  PhoneOff,
  QrCode,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { usePersonalization } from '../lib/personalization';
import type { CallSession, NavSection, PlatformSettings, Profile } from '../types/ma2';
import { BrandMark } from './BrandMark';
import { MemberAvatar } from './MemberAvatar';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  profile: Profile;
  isAdmin: boolean;
  activeTab: NavSection;
  onSelectTab: (tab: NavSection) => void;
  unreadNotifications: number;
  unreadMessages: number;
  pendingApprovalsCount: number;
  settings?: PlatformSettings | null;
  incomingCall?: CallSession | null;
  onJoinCall?: (callId: string) => void;
  onDismissCall?: (callId: string) => void;
  children: React.ReactNode;
}

interface NavItem {
  id: NavSection;
  label: string;
  group: 'Universe & Core' | 'Social & Circle' | 'Zones & Tools' | 'Identity & Admin';
  icon: typeof Home;
  badge?: number;
}

export function AppShell({
  profile,
  isAdmin,
  activeTab,
  onSelectTab,
  unreadNotifications,
  unreadMessages,
  pendingApprovalsCount,
  settings,
  incomingCall,
  onJoinCall,
  onDismissCall,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const { theme, setTheme } = usePersonalization();

  // Gentle non-blocking two-tone chime while an incoming call is ringing
  useEffect(() => {
    if (!incomingCall) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const playChime = () => {
      try {
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.setValueAtTime(880, now + 0.16);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.06, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.45);
        window.setTimeout(() => void ctx.close().catch(() => {}), 550);
      } catch {
        // Autoplay policy until first user gesture
      }
    };

    playChime();
    const intervalId = window.setInterval(playChime, 4500);
    return () => window.clearInterval(intervalId);
  }, [incomingCall?.id]);

  const disabledSet = new Set(settings?.disabledModules || []);

  const rawNavItems: NavItem[] = [
    { id: 'universe', label: 'MA² Universe', group: 'Universe & Core', icon: Globe },
    { id: 'feed', label: 'Friendship Space', group: 'Universe & Core', icon: Sparkles },
    { id: 'stories', label: 'Stories (24h)', group: 'Universe & Core', icon: CircleDot },
    {
      id: 'messages',
      label: 'Chat 2.0',
      group: 'Universe & Core',
      icon: MessageSquare,
      badge: unreadMessages,
    },
    {
      id: 'connect',
      label: 'MA² Connect',
      group: 'Universe & Core',
      icon: PhoneCall,
      badge: incomingCall ? 1 : 0,
    },
    { id: 'workspace', label: 'Workspace', group: 'Universe & Core', icon: FileText },
    { id: 'rooms', label: 'MA² Rooms', group: 'Universe & Core', icon: DoorOpen },

    { id: 'vibes', label: 'MA² Vibes', group: 'Social & Circle', icon: Music },
    { id: 'celebrations', label: 'Celebrations', group: 'Social & Circle', icon: Cake },
    { id: 'map', label: 'Memory Map', group: 'Social & Circle', icon: MapPin },
    { id: 'community', label: 'Social Wall', group: 'Social & Circle', icon: HeartHandshake },
    { id: 'activity', label: 'Live Activity', group: 'Social & Circle', icon: Activity },
    { id: 'friends', label: 'Friends', group: 'Social & Circle', icon: Users },
    { id: 'gallery', label: 'Gallery', group: 'Social & Circle', icon: Images },
    { id: 'events', label: 'Events & Polls', group: 'Social & Circle', icon: Calendar },
    { id: 'announcements', label: 'Announcements', group: 'Social & Circle', icon: Megaphone },

    { id: 'gamification', label: 'XP & Badges', group: 'Zones & Tools', icon: Award },
    { id: 'games', label: 'Gaming Zone', group: 'Zones & Tools', icon: Gamepad2 },
    { id: 'study', label: 'Study Zone', group: 'Zones & Tools', icon: BookOpen },
    { id: 'randomizer', label: 'Randomizer', group: 'Zones & Tools', icon: Dices },
    { id: 'assistant', label: 'MA² AI Control', group: 'Zones & Tools', icon: Bot },
    { id: 'archive', label: 'MA² Archive', group: 'Zones & Tools', icon: Archive },
    { id: 'home', label: 'Brand Showcase', group: 'Zones & Tools', icon: Home },

    { id: 'digital_id', label: 'MA² Digital ID', group: 'Identity & Admin', icon: QrCode },
    {
      id: 'notifications',
      label: 'Notifications',
      group: 'Identity & Admin',
      icon: Bell,
      badge: unreadNotifications,
    },
    { id: 'profile', label: 'Profile', group: 'Identity & Admin', icon: UserIcon },
    { id: 'settings', label: 'Personalize & Security', group: 'Identity & Admin', icon: Settings },
    ...(isAdmin
      ? [
          {
            id: 'admin' as NavSection,
            label: 'Admin Control',
            group: 'Identity & Admin' as const,
            icon: ShieldAlert,
            badge: pendingApprovalsCount,
          },
        ]
      : []),
  ];

  const alwaysVisible = new Set<NavSection>(['feed', 'profile', 'settings', 'notifications', 'admin']);
  const navItems = rawNavItems.filter((item) => alwaysVisible.has(item.id) || !disabledSet.has(item.id));
  const activeItem = navItems.find((item) => item.id === activeTab) || navItems[0];

  const handleNav = (id: NavSection) => {
    onSelectTab(id);
    setMobileSheetOpen(false);
  };

  const mobileTabs: NavItem[] = [
    { id: 'universe', label: 'Universe', group: 'Universe & Core', icon: Globe },
    { id: 'feed', label: 'Feed', group: 'Universe & Core', icon: Sparkles },
    { id: 'messages', label: 'Chat', group: 'Universe & Core', icon: MessageSquare, badge: unreadMessages },
    { id: 'connect', label: 'Connect', group: 'Universe & Core', icon: PhoneCall, badge: incomingCall ? 1 : 0 },
  ];

  const groups: Array<NavItem['group']> = [
    'Universe & Core',
    'Social & Circle',
    'Zones & Tools',
    'Identity & Admin',
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row relative z-10 text-slate-900 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-white/10 bg-white/80 dark:bg-[#080C17]/85 backdrop-blur-xl transition-[width] duration-200 sticky top-0 h-screen ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => handleNav('universe')}
            className="flex items-center gap-3 min-w-0 text-left"
          >
            <BrandMark size="xs" animated3d />
            {!collapsed && (
              <div className="min-w-0">
                <p className="font-display font-bold text-base tracking-tight ma2-metallic-text truncate">
                  MA² V3
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Only Us. Our Own World.
                </p>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {groups.map((grp) => {
            const items = navItems.filter((n) => n.group === grp);
            if (items.length === 0) return null;
            return (
              <div key={grp} className="space-y-1">
                {!collapsed && (
                  <p className="px-3 text-[10px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {grp}
                  </p>
                )}
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNav(item.id)}
                      title={collapsed ? item.label : undefined}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-600/15 dark:bg-blue-600/20 text-blue-700 dark:text-white border border-blue-500/35 shadow-[0_0_18px_-8px_rgba(37,99,235,0.55)]'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-blue-600 dark:text-blue-400' : ''
                          }`}
                        />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!collapsed && item.badge !== undefined && item.badge > 0 && (
                        <span className="font-mono tabular-nums text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-blue-600 text-white">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-white/10 space-y-2">
          <div className={collapsed ? 'flex justify-center' : ''}>
            <PWAInstallButton fullWidth={!collapsed} iconOnly={collapsed} />
          </div>
          <button
            type="button"
            onClick={() => handleNav('profile')}
            className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/5 transition-colors text-left"
          >
            <MemberAvatar
              src={profile.avatarUrl}
              name={profile.displayName}
              size="sm"
              isOnline
              showPresence
            />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {profile.displayName}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  @{profile.username}
                </p>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Top Bar */}
        <header className="h-14 lg:h-16 sticky top-0 z-30 border-b border-slate-200 dark:border-white/10 bg-white/80 dark:bg-[#05070D]/85 backdrop-blur-xl px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <BrandMark size="xs" animated3d />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base lg:text-lg font-semibold text-slate-900 dark:text-white truncate">
                {activeItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle Light and Dark theme"
              className="min-w-[38px] min-h-[38px] rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-blue-600" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNav('notifications')}
              aria-label="Notifications"
              className="relative min-w-[38px] min-h-[38px] rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white font-mono text-[10px] font-semibold flex items-center justify-center tabular-nums">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNav('profile')}
              className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
            >
              <MemberAvatar
                src={profile.avatarUrl}
                name={profile.displayName}
                size="xs"
                isOnline
                showPresence
              />
              <span className="hidden sm:inline text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[120px] truncate">
                @{profile.username}
              </span>
            </button>
          </div>
        </header>

        {/* Live Incoming Call Banner */}
        {incomingCall && activeTab !== 'connect' && (
          <div className="px-4 lg:px-8 pt-3">
            <div className="max-w-7xl mx-auto rounded-2xl border border-emerald-500/40 bg-emerald-600/15 backdrop-blur-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-[0_0_24px_-8px_rgba(16,185,129,0.5)]">
              <div className="flex items-center gap-2.5 text-xs">
                <PhoneCall className="w-4 h-4 text-emerald-500 animate-pulse" />
                <span className="font-semibold text-slate-900 dark:text-white">
                  {incomingCall.hostName} is calling · &ldquo;{incomingCall.title}&rdquo; (
                  {incomingCall.callType})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDismissCall?.(incomingCall.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-xs font-medium transition-colors"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  Dismiss
                </button>
                <button
                  type="button"
                  onClick={() => onJoinCall?.(incomingCall.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  Answer Call
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main
          key={activeTab}
          className="flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-7 max-w-7xl w-full mx-auto ma2-fade-in"
        >
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] border-t border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#080C17]/95 backdrop-blur-xl grid grid-cols-5 items-center px-1"
      >
        {mobileTabs.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`relative flex flex-col items-center justify-center h-full min-h-[44px] text-[10px] font-medium transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span className="truncate max-w-[64px]">{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="absolute top-1.5 right-3 min-w-[15px] h-[15px] px-1 rounded-full bg-blue-600 text-white font-mono text-[9px] flex items-center justify-center tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileSheetOpen(true)}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] text-[10px] font-medium transition-colors ${
            mobileSheetOpen
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Menu className="w-5 h-5 mb-0.5" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile All-Sections Bottom Sheet */}
      {mobileSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end"
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl border-t border-slate-200 dark:border-white/15 bg-white dark:bg-[#0A0F1D] p-5 max-h-[84vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <BrandMark size="xs" animated3d />
                <div>
                  <p className="font-display font-semibold text-slate-900 dark:text-white">
                    MA² V3 Universe
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Only Us. Our Own World.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close navigation menu"
                className="w-9 h-9 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 flex items-center justify-center text-slate-700 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-medium min-h-[44px] ${
                      active
                        ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-white'
                        : 'bg-slate-100/70 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-blue-600 text-white tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-white/10">
              <PWAInstallButton fullWidth />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
