import { useMemo, useState } from 'react';
import {
  Activity,
  Calendar,
  CircleDot,
  DoorOpen,
  Images,
  Megaphone,
  MessageSquare,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { formatRelativeTime, toMillis } from '../lib/firebase';
import type {
  Announcement,
  CircleEvent,
  CirclePoll,
  CircleRoom,
  GalleryPost,
  NavSection,
  Profile,
  StoryItem,
} from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface LiveActivityViewProps {
  currentUser: Profile;
  friends: Profile[];
  posts: GalleryPost[];
  stories: StoryItem[];
  announcements: Announcement[];
  events: CircleEvent[];
  rooms: CircleRoom[];
  polls: CirclePoll[];
  onNavigate: (tab: NavSection) => void;
  onStartDirectChat: (friend: Profile) => Promise<void>;
}

export function LiveActivityView({
  currentUser,
  friends,
  posts,
  stories,
  announcements,
  events,
  rooms,
  polls,
  onNavigate,
  onStartDirectChat,
}: LiveActivityViewProps) {
  const [filter, setFilter] = useState<'all' | 'memories' | 'groups' | 'events'>('all');

  const onlineFriends = friends.filter((f) => f.isOnline);
  const recentJoined = [...friends]
    .sort((a, b) => toMillis(b.joinedAt) - toMillis(a.joinedAt))
    .slice(0, 6);

  const feed = useMemo(() => {
    const items = [
      ...posts.slice(0, 12).map((p) => ({
        id: `p_${p.id}`,
        kind: 'memories' as const,
        actor: p.authorName,
        text: p.mediaType === 'status' ? 'posted a status update' : `shared a ${p.mediaType} memory`,
        detail: p.caption || 'New circle update',
        ts: p.createdAt,
        tab: (p.mediaType === 'status' ? 'feed' : 'gallery') as NavSection,
        icon: p.mediaType === 'status' ? Sparkles : Images,
      })),
      ...stories.slice(0, 8).map((s) => ({
        id: `s_${s.id}`,
        kind: 'memories' as const,
        actor: s.authorName,
        text: 'shared a 24h story',
        detail: s.caption || 'Tap to view story',
        ts: s.createdAt,
        tab: 'stories' as NavSection,
        icon: CircleDot,
      })),
      ...announcements.slice(0, 6).map((a) => ({
        id: `a_${a.id}`,
        kind: 'groups' as const,
        actor: a.authorName,
        text: 'published an announcement',
        detail: a.title,
        ts: a.createdAt,
        tab: 'announcements' as NavSection,
        icon: Megaphone,
      })),
      ...rooms.slice(0, 6).map((r) => ({
        id: `r_${r.id}`,
        kind: 'groups' as const,
        actor: r.creatorName,
        text: `updated room "${r.name}"`,
        detail: `${r.memberIds.length} members`,
        ts: r.updatedAt,
        tab: 'rooms' as NavSection,
        icon: DoorOpen,
      })),
      ...events.slice(0, 8).map((ev) => ({
        id: `e_${ev.id}`,
        kind: 'events' as const,
        actor: ev.creatorName,
        text: 'scheduled an event',
        detail: `${ev.title} (${ev.eventDate})`,
        ts: ev.createdAt,
        tab: 'events' as NavSection,
        icon: Calendar,
      })),
      ...polls.slice(0, 6).map((pl) => ({
        id: `pl_${pl.id}`,
        kind: 'events' as const,
        actor: pl.creatorName,
        text: 'opened a poll',
        detail: pl.question,
        ts: pl.createdAt,
        tab: 'events' as NavSection,
        icon: Activity,
      })),
    ];

    return items
      .filter((i) => (filter === 'all' ? true : i.kind === filter))
      .sort((a, b) => toMillis(b.ts) - toMillis(a.ts))
      .slice(0, 24);
  }, [posts, stories, announcements, rooms, events, polls, filter]);

  return (
    <div className="space-y-6">
      {/* Live Online Friends & Recently Joined */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 ma2-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Online Right Now ({onlineFriends.length})
            </h2>
            <span className="font-mono text-[11px] text-emerald-500">Live Sync</span>
          </div>
          {onlineFriends.length === 0 ? (
            <p className="text-xs text-slate-500">No members online right now.</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {onlineFriends.map((f) => (
                <button
                  key={f.uid}
                  type="button"
                  onClick={() => (f.uid === currentUser.uid ? onNavigate('profile') : void onStartDirectChat(f))}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 hover:border-blue-500/40 text-left"
                >
                  <MemberAvatar src={f.avatarUrl} name={f.displayName} size="xs" isOnline showPresence />
                  <span className="text-xs font-medium text-slate-900 dark:text-white">
                    {f.displayName}
                  </span>
                  {f.uid !== currentUser.uid && <MessageSquare className="w-3 h-3 text-blue-500" />}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 ma2-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-violet-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recently Joined Members
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {recentJoined.map((m) => (
              <div
                key={m.uid}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MemberAvatar src={m.avatarUrl} name={m.displayName} size="xs" isOnline={m.isOnline} showPresence />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {m.displayName}
                    </p>
                    <p className="text-[10px] font-mono text-slate-500 truncate">@{m.username}</p>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                  {formatRelativeTime(m.joinedAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Unified Real-Time Stream */}
      <section className="ma2-glass rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            MA² Live Activity Stream
          </h2>
          <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
            {(
              [
                { id: 'all', label: 'All Activity' },
                { id: 'memories', label: 'Memories & Stories' },
                { id: 'groups', label: 'Rooms & Notices' },
                { id: 'events', label: 'Events & Polls' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                  filter === f.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {feed.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">No recent activity matching filter.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-white/10">
            {feed.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.tab)}
                  className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-100/60 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/25 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-slate-700 dark:text-slate-200 truncate">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {item.actor}
                        </span>{' '}
                        {item.text}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    {formatRelativeTime(item.ts)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
