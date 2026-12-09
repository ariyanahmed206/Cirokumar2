export interface Member {
  id: string;
  memberNo: string;
  name: string;
  age: number;
  profession: string;
  area: string;
  education?: string;
  phone?: string;
  email?: string;
  hobbies?: string;
  about?: string;
  photoUrl?: string;
  photoVisible: boolean;
  joinedAt: string; // YYYY-MM-DD
}

export interface CommitteeAssignment {
  memberId: string;
  role: string;
}

export interface Committee {
  id: string;
  name: string;
  description: string;
  term?: string;
  assignments: CommitteeAssignment[];
}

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
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  createdAt: string; // YYYY-MM-DD
  read: boolean;
  link?: string;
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
  createdAt: string;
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
  | 'notification'
  | 'contact_message';

export interface ModeratorActivity {
  id: string;
  actorUsername: string;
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

export interface SiteSettings {
  logoUrl?: string;
  heroImages?: string[];
  appDownloadUrl: string;
  facebookUrl: string;
  designerCredit: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'success' | 'error' | 'info';
}

export interface StoreState {
  members: Member[];
  committees: Committee[];
  events: EventItem[];
  notices: NoticeItem[];
  news: NewsItem[];
  notifications: NotificationItem[];
  payments: PaymentMethod[];
  contactMessages: ContactMessage[];
  admins: AdminAccount[];
  moderatorActivities?: ModeratorActivity[];
  settings: SiteSettings;
  rsvpEventIds: string[];
}
