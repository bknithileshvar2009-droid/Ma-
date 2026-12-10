import { useState } from 'react';
import {
  Activity,
  Bell,
  BookOpen,
  Bot,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  DoorOpen,
  Gamepad2,
  Home,
  Images,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { usePersonalization } from '../lib/personalization';
import type { NavSection, Profile } from '../types/ma2';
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
  children: React.ReactNode;
}

interface NavItem {
  id: NavSection;
  label: string;
  group: 'Core' | 'Circle' | 'Zones' | 'Account';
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
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const { theme, setTheme } = usePersonalization();

  const navItems: NavItem[] = [
    { id: 'feed', label: 'Friendship Space', group: 'Core', icon: Sparkles },
    { id: 'stories', label: 'Stories (24h)', group: 'Core', icon: CircleDot },
    { id: 'messages', label: 'Chat 2.0', group: 'Core', icon: MessageSquare, badge: unreadMessages },
    { id: 'rooms', label: 'MA² Rooms', group: 'Core', icon: DoorOpen },
    { id: 'activity', label: 'Live Activity', group: 'Circle', icon: Activity },
    { id: 'friends', label: 'Friends', group: 'Circle', icon: Users },
    { id: 'gallery', label: 'Gallery', group: 'Circle', icon: Images },
    { id: 'events', label: 'Events & Polls', group: 'Circle', icon: Calendar },
    { id: 'announcements', label: 'Announcements', group: 'Circle', icon: Megaphone },
    { id: 'games', label: 'Gaming Zone', group: 'Zones', icon: Gamepad2 },
    { id: 'study', label: 'Study Zone', group: 'Zones', icon: BookOpen },
    { id: 'assistant', label: 'MA² AI Assistant', group: 'Zones', icon: Bot },
    { id: 'home', label: 'Brand Showcase', group: 'Zones', icon: Home },
    {
      id: 'notifications',
      label: 'Notifications',
      group: 'Account',
      icon: Bell,
      badge: unreadNotifications,
    },
    { id: 'profile', label: 'Profile 2.0', group: 'Account', icon: UserIcon },
    { id: 'settings', label: 'Personalize & Security', group: 'Account', icon: Settings },
    ...(isAdmin
      ? [
          {
            id: 'admin' as NavSection,
            label: 'Admin Centre 2.0',
            group: 'Account' as const,
            icon: ShieldAlert,
            badge: pendingApprovalsCount,
          },
        ]
      : []),
  ];

  const activeItem = navItems.find((item) => item.id === activeTab) || navItems[0];

  const handleNav = (id: NavSection) => {
    onSelectTab(id);
    setMobileSheetOpen(false);
  };

  const mobileTabs: NavItem[] = [
    { id: 'feed', label: 'Feed', group: 'Core', icon: Sparkles },
    { id: 'stories', label: 'Stories', group: 'Core', icon: CircleDot },
    { id: 'messages', label: 'Chat', group: 'Core', icon: MessageSquare, badge: unreadMessages },
    { id: 'rooms', label: 'Rooms', group: 'Core', icon: DoorOpen },
  ];

  const groups: Array<NavItem['group']> = ['Core', 'Circle', 'Zones', 'Account'];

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
            onClick={() => handleNav('feed')}
            className="flex items-center gap-3 min-w-0 text-left"
          >
            <BrandMark size="xs" animated3d />
            {!collapsed && (
              <div className="min-w-0">
                <p className="font-display font-bold text-base tracking-tight ma2-metallic-text truncate">
                  MA² V2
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

        <div className="p-3 border-t border-slate-200 dark:border-white/10">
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
                    MA² V2 World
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
          </div>
        </div>
      )}
    </div>
  );
}
