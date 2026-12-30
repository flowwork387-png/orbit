export type NovaMood =
  | 'friend'
  | 'bestie'
  | 'girlfriend'
  | 'boyfriend'
  | 'wife'
  | 'husband'
  | 'teacher'
  | 'mentor'
  | 'listener'
  | 'partner'
  | 'custom';

export type UserGender = '' | 'male' | 'female' | 'other';
export type CompanionGender = 'female' | 'male' | 'neutral';

export interface MoodOption {
  id: NovaMood;
  label: string;
  tagline: string;
  promptStyle: string;
  suggestedGender?: CompanionGender;
  suggestedName?: string;
}

export interface SearchSource {
  url: string;
  title?: string;
}

export interface UserProfile {
  uid: string;
  code: string;
  displayName: string;
  email: string;
  photoURL: string;
  novaMood: NovaMood;
  customMoodNote: string;
  userGender?: UserGender;
  onboardingComplete?: boolean;
  novaName?: string;
  novaGender?: CompanionGender;
  novaAvatarUrl?: string;
  novaAppearance?: string;
  novaRefImageUrl?: string;
  blocked: boolean;
  repliesPaused?: boolean;
  aboutUser: string;
  novaMemory?: string;
  characterStory?: string;
  autoPingEnabled?: boolean;
  autoPingMinutes?: number;
  lastAutoPingMs?: number;
  adminAskedCharacter?: boolean;
  userTopic: string;
  adminGuidance: string;
  scheduledMessage: string;
  scheduledTopic: string;
  scheduledAtMs: number;
  scheduledSent: boolean;
  lastMessagePreview: string;
  lastChatAt?: unknown;
  lastSeenMs?: number;
  unreadAdminAlerts: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserDirectoryEntry {
  uid: string;
  code: string;
  displayName: string;
  photoURL: string;
  lastSeenMs?: number;
}

export interface DirectChat {
  id: string;
  participants: string[];
  participantCodes: Record<string, string>;
  participantNames: Record<string, string>;
  participantPhotos: Record<string, string>;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageType: 'text' | 'image' | 'video' | 'audio';
  deletedBy?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  senderCode: string;
  senderName: string;
  text: string;
  mediaType: 'none' | 'image' | 'video' | 'audio';
  mediaUrl: string;
  mediaName: string;
  mediaMime: string;
  mediaSize: number;
  deletedBy: string[];
  deliveredTo?: string[];
  seenBy?: string[];
  createdAt?: unknown;
}

export interface NovaReminder {
  id: string;
  ownerUid: string;
  message: string;
  reason: string;
  sendAtMs: number;
  sent: boolean;
  createdAt?: unknown;
}

export interface NovaMessage {
  id: string;
  ownerUid: string;
  sender: 'user' | 'nova' | 'admin_scheduled';
  text: string;
  mood: string;
  sources: SearchSource[];
  mediaType?: 'none' | 'image' | 'video' | 'audio';
  mediaUrl?: string;
  mediaName?: string;
  mediaMime?: string;
  mediaSize?: number;
  deletedByUser: boolean;
  needsAdminHelp: boolean;
  createdAt?: unknown;
}

export interface AdminQuestion {
  id: string;
  userUid: string;
  userCode: string;
  userName: string;
  userMessage: string;
  question: string;
  status: 'open' | 'answered' | 'dismissed';
  adminReply: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CoachMessage {
  id: string;
  userUid: string;
  sender: 'admin' | 'nova';
  text: string;
  savedAsGuidance: boolean;
  createdAt?: unknown;
}

export interface GlobalConfig {
  defaultTopic: string;
  globalInstructions: string;
  defaultMood: NovaMood;
  followUpMinutes: number;
  updatedAt?: unknown;
}

export type RecycleBinItemType = 'contact' | 'direct_message' | 'nova_message';

export interface RecycleBinItem {
  id: string;
  itemType: RecycleBinItemType;
  originalPath: string;
  parentId: string;
  ownerUid: string;
  ownerName: string;
  ownerCode: string;
  title: string;
  preview: string;
  mediaType: 'none' | 'image' | 'video' | 'audio';
  mediaUrl: string;
  deletedByUid: string;
  deletedByName: string;
  deletedAtMs: number;
  createdAt?: unknown;
}
