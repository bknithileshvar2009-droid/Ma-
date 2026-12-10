import { useState } from 'react';
import { deleteDoc, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { OperationType, db, formatRelativeTime, handleFirestoreError } from '../lib/firebase';
import type { AppNotification, NavSection } from '../types/ma2';

interface NotificationsViewProps {
  notifications: AppNotification[];
  onNavigate: (tab: NavSection) => void;
}

export function NotificationsView({ notifications, onNavigate }: NotificationsViewProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const visible = notifications.filter((n) => (filter === 'unread' ? !n.read : true));
  const unreadCount = notifications.filter((n) => !n.read).length;

  const markRead = async (n: AppNotification) => {
    if (!n.read) {
      try {
        await updateDoc(doc(db, 'notifications', n.id), { read: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notifications/${n.id}`);
      }
    }
    if (n.linkTab) {
      const targetTab = (n.linkTab === 'dashboard' ? 'feed' : n.linkTab) as NavSection;
      onNavigate(targetTab);
    }
  };

  const markAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    for (const n of unread) {
      batch.update(doc(db, 'notifications', n.id), { read: true });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'notifications');
    }
  };

  const removeOne = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'notifications', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="ma2-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10 self-start">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${
              filter === 'all'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            All ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${
              filter === 'unread'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Unread ({unreadCount})
          </button>
        </div>

        <button
          type="button"
          onClick={() => void markAllRead()}
          disabled={unreadCount === 0}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-medium text-slate-800 dark:text-slate-200 self-start sm:self-auto"
        >
          <CheckCheck className="w-4 h-4 text-blue-500" />
          Mark all as read
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="ma2-glass rounded-2xl p-10 text-center space-y-2">
          <Bell className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No notifications
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Alerts for messages, announcements, events, polls, comments, and security logins appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visible.map((n) => (
            <div
              key={n.id}
              className={`ma2-glass rounded-2xl p-4 flex items-center justify-between gap-4 ${
                !n.read ? 'border-blue-500/40 bg-blue-600/[0.08]' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => void markRead(n)}
                className="flex-1 text-left min-w-0 space-y-1"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono uppercase text-blue-600 dark:text-blue-300">
                    {n.type}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {formatRelativeTime(n.createdAt)}
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {n.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 truncate">{n.body}</p>
              </button>

              <button
                type="button"
                onClick={() => void removeOne(n.id)}
                aria-label="Delete notification"
                className="p-2 rounded-lg text-slate-400 hover:text-rose-500 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
