import type { Timestamp } from 'firebase/firestore';

export type MemberRole = 'member' | 'admin';
export type MemberStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type ProfileVisibility = 'circle' | 'minimal';
export type ThemePreference = 'dark' | 'light';
export type AccentPreset = 'sapphire' | 'violet' | 'silver' | 'emerald';
export type WallpaperPreset = 'nebula' | 'aurora' | 'grid' | 'minimal';
export type AnimationIntensity = 'full' | 'subtle' | 'reduced';

export type NavSection =
  | 'home'
  | 'feed'
  | 'stories'
  | 'messages'
  | 'rooms'
  | 'activity'
  | 'games'
  | 'study'
  | 'events'
  | 'assistant'
  | 'friends'
  | 'gallery'
  | 'announcements'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'admin';

export interface Profile {
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  coverUrl?: string;
  role: MemberRole;
  status: MemberStatus;
  inviteCode: string;
  profileVisibility: ProfileVisibility;
  isOnline: boolean;
  lastActiveAt: Timestamp | null;
  sessionRevokedBefore?: Timestamp | null;
  notifyMessages: boolean;
  notifyAnnouncements: boolean;
  notifyEvents: boolean;
  notifyComments: boolean;
  themePreference?: ThemePreference;
  accentColor?: AccentPreset;
  wallpaper?: WallpaperPreset;
  animationIntensity?: AnimationIntensity;
  customCursor?: boolean;
  customBadge?: string;
  hiddenWidgets?: string[];
  blockedUids?: string[];
  joinedAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Membership {
  uid: string;
  username: string;
  displayName: string;
  status: MemberStatus;
  role: MemberRole;
  inviteCode: string;
  reviewedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Invitation {
  code: string;
  createdBy: string;
  note: string;
  intendedEmail: string;
  maxUses: number;
  usesCount: number;
  revoked: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  title: string;
  avatarUrl?: string;
  createdBy: string;
  participantIds: string[];
  adminIds?: string[];
  pinnedMessageId?: string;
  pinnedMessageText?: string;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ConversationMember {
  uid: string;
  displayName: string;
  isTyping: boolean;
  typingAt: Timestamp | null;
  lastReadAt: Timestamp | null;
  joinedAt: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  text: string;
  imageUrl: string;
  mediaType?: 'none' | 'image' | 'video' | 'audio';
  mediaUrl?: string;
  replyToId: string;
  replyToPreview: string;
  replyToSender: string;
  forwardedFrom?: string;
  reactions?: Record<string, string[]>;
  editedAt?: Timestamp | null;
  deleted: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GalleryPost {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  caption: string;
  mediaType: 'image' | 'video' | 'status';
  mediaUrl: string;
  postKind?: 'memory' | 'status' | 'media';
  pinned?: boolean;
  reactions?: Record<string, string[]>;
  editedAt?: Timestamp | null;
  likesCount: number;
  commentsCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CommentItem {
  id: string;
  targetType: 'post' | 'announcement';
  targetId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: Timestamp | null;
}

export interface Announcement {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  pinned: boolean;
  allowComments: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CircleEvent {
  id: string;
  creatorId: string;
  creatorName: string;
  title: string;
  description: string;
  location: string;
  eventDate: string;
  eventTime?: string;
  reminderNote?: string;
  attendeeIds: string[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AppNotification {
  id: string;
  recipientUid: string;
  senderUid: string;
  type:
    | 'message'
    | 'announcement'
    | 'event'
    | 'comment'
    | 'approval'
    | 'admin'
    | 'login'
    | 'story'
    | 'game'
    | 'study'
    | 'poll';
  title: string;
  body: string;
  linkTab: string;
  read: boolean;
  createdAt: Timestamp | null;
}

export interface ContentReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'post' | 'comment' | 'message' | 'member' | 'story' | 'room';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  reviewedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PlatformSettings {
  circleName: string;
  tagline: string;
  allowMemberPosts: boolean;
  allowMemberEvents: boolean;
  requireStrictInviteEmailMatch: boolean;
  maintenanceMode?: boolean;
  allowStoryUploads?: boolean;
  allowRoomsCreation?: boolean;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface StoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  caption: string;
  visibility: 'circle' | 'close';
  allowedUids: string[];
  viewsCount: number;
  expiresAt: Timestamp | null;
  createdAt: Timestamp | null;
}

export interface StoryView {
  storyId: string;
  uid: string;
  viewerName: string;
  viewerAvatar: string;
  viewedAt: Timestamp | null;
}

export type RoomCategory = 'general' | 'study' | 'entertainment' | 'gaming' | 'memories' | 'private';

export interface CircleRoom {
  id: string;
  name: string;
  category: RoomCategory;
  description: string;
  isPrivate: boolean;
  creatorId: string;
  creatorName: string;
  adminIds: string[];
  memberIds: string[];
  allowMemberPosts: boolean;
  pinnedMessageText: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
  mediaType: 'none' | 'image' | 'audio';
  mediaUrl: string;
  pinned: boolean;
  reactions: Record<string, string[]>;
  deleted: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CirclePoll {
  id: string;
  creatorId: string;
  creatorName: string;
  question: string;
  options: string[];
  optionCounts: number[];
  anonymous: boolean;
  closed: boolean;
  totalVotes: number;
  closesAt: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PollVote {
  pollId: string;
  uid: string;
  voterName: string;
  optionIndex: number;
  createdAt: Timestamp | null;
}

export interface GameScore {
  id: string;
  uid: string;
  displayName: string;
  username: string;
  gameType: 'tictactoe' | 'quiz' | 'word' | 'number' | 'daily';
  score: number;
  weekKey: string;
  details: string;
  createdAt: Timestamp | null;
}

export interface GameMatch {
  id: string;
  gameType: 'tictactoe';
  hostUid: string;
  hostName: string;
  guestUid: string;
  guestName: string;
  board: string[];
  turnUid: string;
  status: 'open' | 'active' | 'finished';
  winnerUid: string;
  isDraw: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StudyScheduleSlot {
  id: string;
  creatorId: string;
  creatorName: string;
  subject: string;
  dayOfWeek: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  startTime: string;
  endTime: string;
  roomNote: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StudyGoal {
  id: string;
  uid: string;
  displayName: string;
  subject: string;
  title: string;
  targetMinutes: number;
  completedMinutes: number;
  completed: boolean;
  dateKey: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StudySession {
  id: string;
  uid: string;
  displayName: string;
  subject: string;
  minutes: number;
  dateKey: string;
  sharedGroup: boolean;
  createdAt: Timestamp | null;
}

export interface LoginLog {
  id: string;
  uid: string;
  displayName: string;
  username: string;
  deviceInfo: string;
  createdAt: Timestamp | null;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  action: string;
  target: string;
  details: string;
  createdAt: Timestamp | null;
}
