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
  rsvpCount: number;
}

export interface NoticeItem {
  id: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  time?: string;
  location?: string;
  pdfName?: string;
  pdfDataUrl?: string;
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

export interface AdminAccount {
  id: string;
  username: string;
  passwordHash: string;
  createdAt: string;
}

export interface SiteSettings {
  logoUrl?: string;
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
  notifications: NotificationItem[];
  payments: PaymentMethod[];
  contactMessages: ContactMessage[];
  admins: AdminAccount[];
  settings: SiteSettings;
  rsvpEventIds: string[];
}
