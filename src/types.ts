export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export interface Member {
  id: string;
  memberNo: string;
  name: string;
  age: number;
  profession: string;
  area: string;
  bloodGroup?: BloodGroup | string;
  education?: string;
  phone?: string;
  hasPhone?: boolean;
  email?: string;
  hobbies?: string;
  about?: string;
  photoUrl?: string;
  photoVisible: boolean;
  joinedAt: string; // YYYY-MM-DD
  username?: string;
  referredByMemberId?: string;
  referredByMemberNo?: string;
  referredByName?: string;
}

export interface PublicBloodDonor {
  id: string;
  name: string;
  bloodGroup: BloodGroup | string;
  area: string;
  division?: string;
  district?: string;
  upazila?: string;
  photoUrl?: string;
  photoVisible: boolean;
  hasPhone: boolean;
  phone?: string;
  isPublicDonor: true;
  joinedAt: string;
}

export interface DuplicateMemberMatch {
  id: string;
  memberNo: string;
  name: string;
  area?: string;
  age?: number;
  profession?: string;
  phone?: string;
  email?: string;
  photoUrl?: string;
  photoVisible?: boolean;
  joinedAt?: string;
  matchedFields: string[];
}

export type RegisterMemberResult =
  | { ok: true; member: Member; emailSent?: boolean; emailConfigured?: boolean }
  | { ok: false; error: string; duplicate?: DuplicateMemberMatch };

export interface MemberDirectMessage {
  id: string;
  threadKey: string;
  fromMemberId: string;
  fromMemberNo: string;
  fromName: string;
  toMemberId: string;
  toMemberNo: string;
  toName: string;
  text: string;
  kind?: 'text' | 'call' | 'image' | 'voice';
  imageUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  callId?: string;
  callOutcome?: 'completed' | 'missed';
  callDurationSec?: number;
  readAt?: string | null;
  createdAt: string;
  localStatus?: 'sending' | 'failed';
}

export interface MemberInboxPartner {
  id: string;
  memberNo: string;
  name: string;
  profession: string;
  area: string;
  photoUrl?: string;
  photoVisible: boolean;
  username?: string;
  isOnline?: boolean;
  lastSeenAt?: string;
}

export type MemberDmRequestStatus = 'none' | 'pending' | 'accepted' | 'rejected';

export interface MemberInboxThread {
  partner: MemberInboxPartner;
  lastMessage: string;
  lastSenderId: string;
  lastCreatedAt: string;
  unreadCount: number;
  requestStatus: MemberDmRequestStatus;
  initiatorId?: string;
  recipientId?: string;
  canChat: boolean;
  canCall: boolean;
}

export interface MemberGroup {
  id: string;
  name: string;
  createdByMemberId: string;
  adminIds: string[];
  memberIds: string[];
  members: MemberInboxPartner[];
  lastMessage: string;
  lastSenderName?: string;
  lastSenderId?: string;
  lastCreatedAt: string;
  unreadCount: number;
  createdAt: string;
}

export interface MemberGroupMessage {
  id: string;
  groupId: string;
  fromMemberId: string;
  fromMemberNo: string;
  fromName: string;
  fromPhotoUrl?: string;
  text: string;
  kind: 'text' | 'image' | 'voice' | 'system';
  imageUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  createdAt: string;
  localStatus?: 'sending' | 'failed';
}

export type MemberCallStatus = 'ringing' | 'active' | 'rejected' | 'ended';

export interface MemberAudioCallSession {
  id: string;
  threadKey: string;
  callerId: string;
  callerMemberNo: string;
  callerName: string;
  callerPhotoUrl?: string;
  calleeId: string;
  calleeMemberNo: string;
  calleeName: string;
  calleePhotoUrl?: string;
  status: MemberCallStatus;
  offerSdp?: string;
  answerSdp?: string;
  callerCandidates: string[];
  calleeCandidates: string[];
  callerOnHold?: boolean;
  calleeOnHold?: boolean;
  createdAt: string;
  updatedAt: string;
  answeredAt?: string;
  endedAt?: string;
  durationSec?: number;
  endedReason?: string;
}

export type LetterDesignId =
  | 'notebook'
  | 'taped_parchment'
  | 'airmail'
  | 'handmade_stone'
  | 'midnight_diary';

export interface MemberLetter {
  id: string;
  recipientMemberId: string;
  recipientMemberNo: string;
  recipientName: string;
  recipientPhotoUrl?: string;
  recipientUsername?: string;
  senderName: string;
  message: string;
  designId?: LetterDesignId;
  cardImageUrl?: string | null;
  replyText?: string | null;
  repliedAt?: string | null;
  readByRecipient: boolean;
  createdAt: string;
}

export interface CommitteeAssignment {
  memberId: string;
  role: string;
  isExternal?: boolean;
  name?: string;
  photoUrl?: string;
  lockedAt?: string;
}

export interface Committee {
  id: string;
  name: string;
  description: string;
  term?: string;
  assignments: CommitteeAssignment[];
}

export type ContentViewKind = 'notice' | 'event' | 'news' | 'notification';

export interface EventItem {
  id: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  time: string;
  location: string;
  imageUrl?: string;
  images?: string[];
  pdfName?: string;
  pdfDataUrl?: string;
  rsvpCount: number;
  viewCount?: number;
}

export interface NoticeItem {
  id: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  time?: string;
  location?: string;
  imageUrl?: string;
  images?: string[];
  pdfName?: string;
  pdfDataUrl?: string;
  viewCount?: number;
}

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  content: string;
  category?: string;
  author?: string;
  imageUrl?: string;
  images?: string[];
  publishedAt: string; // YYYY-MM-DD
  viewCount?: number;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  createdAt: string; // YYYY-MM-DD
  read: boolean;
  link?: string;
  viewCount?: number;
}

export type PaymentAccountType = 'ব্যক্তিগত' | 'এজেন্ট';

export interface PaymentMethod {
  id: 'bkash' | 'nagad' | 'rocket';
  label: string;
  number: string;
  type: PaymentAccountType;
  accentHex: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt: string;
}

export type StaffRole = 'admin' | 'moderator';

export interface AdminAccount {
  id: string;
  username: string;
  passwordHash: string;
  role?: StaffRole;
  createdAt: string;
}

export interface StaffAccountSummary {
  id: string;
  username: string;
  role: StaffRole;
  division?: string | null;
  createdAt: string;
}

export type CommitteeChangeAction =
  | 'add_member'
  | 'add_external_member'
  | 'update_member'
  | 'bulk_add'
  | 'remove_member'
  | 'bulk_remove'
  | 'reorder'
  | 'create_committee'
  | 'delete_committee';

export type CommitteeChangeStatus = 'pending' | 'approved' | 'rejected';

export interface CommitteeChangeRequest {
  id: string;
  committeeId: string;
  committeeName: string;
  division: string;
  action: CommitteeChangeAction;
  requestedBy: string;
  summary: string;
  status: CommitteeChangeStatus;
  payload: Record<string, any>;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  reviewNote?: string | null;
}

export type ModeratorActionType =
  | 'create'
  | 'update'
  | 'delete'
  | 'bulk_add'
  | 'bulk_remove';

export type ModeratorEntityType =
  | 'member'
  | 'notice'
  | 'event'
  | 'news'
  | 'committee'
  | 'committee_member'
  | 'committee_change_request'
  | 'notification'
  | 'contact_message'
  | 'poll'
  | 'live_chat_reply'
  | 'live_chat_status'
  | 'live_chat_delete'
  | 'bulk_email'
  | 'bulk_whatsapp'
  | 'moderator_login'
  | 'moderator_password';

export interface ModeratorActivity {
  id: string;
  actorUsername: string;
  actorDivision?: string | null;
  action: ModeratorActionType;
  entityType: ModeratorEntityType;
  entityId: string;
  summary: string;
  beforeData?: Record<string, any> | null;
  afterData?: Record<string, any> | null;
  createdAt: string; // ISO timestamp
  expiresAt: string; // ISO timestamp (createdAt + 7 days)
  restoredAt?: string | null;
  restoredBy?: string | null;
}

export interface HeadlineTickerSettings {
  enabled: boolean;
  customHeadlines: string[];
  selectedNoticeIds: string[];
  selectedEventIds: string[];
  selectedNewsIds: string[];
  includeLatestNotices?: boolean;
  includeLatestEvents?: boolean;
  includeLatestNews?: boolean;
}

export interface SiteSettings {
  logoUrl?: string;
  heroImages?: string[];
  appDownloadUrl: string;
  facebookUrl: string;
  designerCredit: string;
  slogans?: string[];
  headlineTicker?: HeadlineTickerSettings;
  constitution?: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'success' | 'error' | 'info';
}

export type MemberEditStatus = 'pending' | 'approved' | 'rejected';

export interface MemberEditProposal {
  name?: string;
  age?: number;
  profession?: string;
  area?: string;
  bloodGroup?: string | null;
  education?: string | null;
  phone?: string | null;
  email?: string | null;
  hobbies?: string | null;
  about?: string | null;
  photoUrl?: string | null;
  photoVisible?: boolean;
}

export interface MemberEditRequest {
  id: string;
  memberId: string;
  memberNo: string;
  memberName: string;
  reason?: string;
  status: MemberEditStatus;
  beforeData: Partial<Member>;
  proposedData: MemberEditProposal;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  reviewNote?: string | null;
}

export interface PollOption {
  id: string;
  text: string;
  votes: number;
}

export interface PollComment {
  id: string;
  memberName: string;
  memberNo: string;
  memberArea?: string;
  optionText: string;
  comment: string;
  createdAt: string;
}

export interface PollItem {
  id: string;
  question: string;
  description?: string;
  status: 'active' | 'closed';
  closesAt?: string;
  createdBy?: string;
  createdAt: string;
  totalVotes: number;
  options: PollOption[];
  comments?: PollComment[];
}

export interface LiveChatMessage {
  id: string;
  threadId: string;
  sender: 'visitor' | 'admin' | 'facebook';
  senderName: string;
  text: string;
  kind?: 'text' | 'image' | 'voice';
  imageUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  fbMid?: string;
  createdAt: string;
}

export interface LiveChatThread {
  id: string;
  shortCode: string;
  visitorName: string;
  visitorPhone?: string;
  visitorMemberNo?: string;
  memberId?: string;
  memberNo?: string;
  memberName?: string;
  memberPhotoUrl?: string;
  memberArea?: string;
  memberDivision?: string;
  source?: 'website' | 'messenger';
  status: 'open' | 'closed';
  lastMessage: string;
  lastSender: 'visitor' | 'admin' | 'facebook';
  unreadByAdmin: number;
  unreadByVisitor: number;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FbBridgeStatus {
  hasPageToken: boolean;
  hasVerifyToken: boolean;
  hasAppSecret: boolean;
  adminPsidLinked: boolean;
  pageName?: string;
  linkCode?: string;
  linkCodeExpiresAt?: string;
  webhookUrl: string;
  lastWebhookAt?: string;
  lastForwardedAt?: string;
  lastError?: string;
}

export interface StoreState {
  members: Member[];
  committees: Committee[];
  events: EventItem[];
  notices: NoticeItem[];
  news: NewsItem[];
  notifications: NotificationItem[];
  polls?: PollItem[];
  payments: PaymentMethod[];
  contactMessages: ContactMessage[];
  admins: AdminAccount[];
  moderatorActivities?: ModeratorActivity[];
  memberEditRequests?: MemberEditRequest[];
  settings: SiteSettings;
  rsvpEventIds: string[];
}

export interface MemberCredentialUpdatePayload {
  email?: string;
  newPassword?: string;
  resetToDefault?: boolean;
  sendEmail?: boolean;
}
