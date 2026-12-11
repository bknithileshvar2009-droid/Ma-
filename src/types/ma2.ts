import type { Timestamp } from 'firebase/firestore';

export type MemberRole = 'member' | 'admin';
export type MemberStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type ProfileVisibility = 'circle' | 'minimal';
export type ThemePreference = 'dark' | 'light';
export type AccentPreset = 'sapphire' | 'violet' | 'silver' | 'emerald';
export type WallpaperPreset = 'nebula' | 'aurora' | 'grid' | 'minimal';
export type AnimationIntensity = 'full' | 'subtle' | 'reduced';
export type UniverseEnvironment =
  | 'nebula'
  | 'cyberloft'
  | 'aurora_cabin'
  | 'zen_garden'
  | 'obsidian_lounge';

export type NavSection =
  | 'universe'
  | 'feed'
  | 'stories'
  | 'messages'
  | 'e2ee'
  | 'connect'
  | 'workspace'
  | 'rooms'
  | 'vibes'
  | 'celebrations'
  | 'map'
  | 'community'
  | 'activity'
  | 'games'
  | 'gamification'
  | 'study'
  | 'randomizer'
  | 'assistant'
  | 'archive'
  | 'home'
  | 'friends'
  | 'gallery'
  | 'events'
  | 'announcements'
  | 'digital_id'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'admin';

export interface AvatarConfig {
  skinTone: string;
  hairStyle: 'wave' | 'spiky' | 'bob' | 'buzz' | 'ponytail' | 'hoodie';
  hairColor: string;
  outfitColor: string;
  accessory: 'none' | 'visor' | 'glasses' | 'headphones' | 'halo';
  mood: 'chill' | 'happy' | 'focused' | 'cosmic';
  auraColor: string;
}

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
  archivedConversationIds?: string[];
  // V3 Personal Space, Celebrations, Vibes, Archive & Digital ID
  avatarConfig?: AvatarConfig;
  universeTheme?: UniverseEnvironment;
  universeQuote?: string;
  universeStatus?: string;
  universeWidgets?: string[];
  birthday?: string; // YYYY-MM-DD
  anniversaryDate?: string; // YYYY-MM-DD
  musicTaste?: string[];
  favoriteTrack?: string;
  favoritePostIds?: string[];
  unlockedFrames?: string[];
  activeFrame?: string;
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
  expiresAt?: Timestamp | null;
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
  mediaType?: 'none' | 'image' | 'video' | 'audio' | 'document';
  mediaUrl?: string;
  mediaName?: string;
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
    | 'poll'
    | 'call'
    | 'celebration'
    | 'workspace'
    | 'xp';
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
  targetType: 'post' | 'comment' | 'message' | 'member' | 'story' | 'room' | 'workspace' | 'call';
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
  disabledModules?: string[];
  lastBackupAt?: Timestamp | null;
  lastBackupBy?: string;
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

// -------------------------------------------------------------------------
// V3 Interfaces
// -------------------------------------------------------------------------
export interface UniverseRoom {
  id: string;
  ownerUid: string;
  ownerName: string;
  title: string;
  environment: UniverseEnvironment;
  ambientMood: string;
  welcomeNote: string;
  musicLabel: string;
  visitorCount: number;
  isOpen: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CallSession {
  id: string;
  title: string;
  callType: 'voice' | 'video' | 'group';
  hostUid: string;
  hostName: string;
  participantIds: string[];
  invitedUids: string[];
  participantNames: string[];
  screenShareUid: string;
  status: 'ringing' | 'active' | 'ended';
  startedAt: Timestamp | null;
  endedAt?: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CallParticipant {
  uid: string;
  displayName: string;
  avatarUrl: string;
  muted: boolean;
  cameraOff: boolean;
  screenSharing: boolean;
  joinedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CallSignal {
  id: string;
  callId: string;
  fromUid: string;
  toUid: string;
  kind: 'offer' | 'answer' | 'candidate';
  payload: string;
  createdAt: Timestamp | null;
}

export interface WorkspaceDoc {
  id: string;
  title: string;
  docType: 'document' | 'note' | 'whiteboard' | 'file';
  content: string;
  sharedFileUrl: string;
  sharedFileName: string;
  visibility: 'circle' | 'restricted';
  allowedUids: string[];
  editorUids: string[];
  ownerUid: string;
  ownerName: string;
  version: number;
  lastEditedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface WorkspaceVersion {
  id: string;
  workspaceId: string;
  version: number;
  content: string;
  savedByUid: string;
  savedByName: string;
  summary: string;
  createdAt: Timestamp | null;
}

export interface WorkspacePoint {
  x: number;
  y: number;
}

export interface WorkspaceStroke {
  id: string;
  workspaceId: string;
  authorUid: string;
  color: string;
  width: number;
  tool: 'pen' | 'highlighter' | 'rect' | 'line';
  points: WorkspacePoint[];
  createdAt: Timestamp | null;
}

export interface WorkspaceTask {
  id: string;
  workspaceId: string;
  title: string;
  assigneeUid: string;
  assigneeName: string;
  creatorUid: string;
  status: 'todo' | 'in_progress' | 'done';
  dueDate: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GamificationProfile {
  uid: string;
  displayName: string;
  username: string;
  totalXp: number;
  monthlyXp: number;
  monthKey: string;
  level: number;
  streakDays: number;
  unlockedBadges: string[];
  unlockedDecorations: string[];
  lastClaimId: string;
  updatedAt: Timestamp | null;
}

export interface XpClaim {
  id: string;
  uid: string;
  actionKey: string;
  category: 'daily' | 'weekly' | 'badge' | 'competition' | 'activity';
  xpAwarded: number;
  title: string;
  periodKey: string;
  createdAt: Timestamp | null;
}

export interface CelebrationItem {
  id: string;
  authorUid: string;
  authorName: string;
  recipientUid: string;
  recipientName: string;
  kind: 'birthday' | 'anniversary' | 'milestone' | 'countdown';
  title: string;
  message: string;
  cardTheme: 'sapphire' | 'violet' | 'gold' | 'rose' | 'emerald';
  targetDate: string;
  reactions: Record<string, string[]>;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  service: 'spotify' | 'youtube_music' | 'apple_music' | 'ambient';
  externalUrl: string;
  synthPreset: 'lofi' | 'synthwave' | 'rain' | 'cosmic' | 'arcade';
  addedByName: string;
}

export interface MusicPlaylist {
  id: string;
  title: string;
  mood: string;
  creatorUid: string;
  creatorName: string;
  tracks: MusicTrack[];
  isListeningRoom: boolean;
  nowPlayingIndex: number;
  isPlaying: boolean;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface MemoryPin {
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  title: string;
  caption: string;
  placeName: string;
  lat: number;
  lng: number;
  collectionName: string;
  memoryDate: string;
  mediaUrl: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AppreciationNote {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  badge: string;
  message: string;
  reactions: Record<string, string[]>;
  createdAt: Timestamp | null;
}

export interface SuggestionItem {
  id: string;
  authorUid: string;
  displayAuthor: string;
  anonymous: boolean;
  category: 'feature' | 'event' | 'vibe' | 'other';
  text: string;
  upvotes: number;
  upvoterUids: string[];
  status: 'open' | 'planned' | 'done';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface BucketListItem {
  id: string;
  creatorUid: string;
  creatorName: string;
  title: string;
  category: string;
  completed: boolean;
  supporterUids: string[];
  targetDate: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}
