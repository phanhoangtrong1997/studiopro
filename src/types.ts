import type { Timestamp } from 'firebase/firestore';

export type PlanType = 'free' | 'trial' | 'monthly' | 'yearly' | 'lifetime';

export type EffectivePlanType = 'free' | 'monthly' | 'yearly' | 'lifetime';

export type ShowMode = 'wedding' | 'subcontract';

export type ServiceCategory =
  | 'Cưới'
  | 'Makeup'
  | 'Baby / Gia đình'
  | 'Couple / Chụp lẻ';

export type ShowStatus =
  | 'Đã cọc'
  | 'Đã chụp'
  | 'Đã giao file (Chưa tất toán)'
  | 'Hoàn tất'
  | 'Hủy';

export type TransactionType = 'Thu' | 'Chi';

export interface StudioAccount {
  uid: string;
  email: string;
  studioName: string;
  phone: string;
  plan: PlanType;
  expiresAt: Timestamp;
  isLocked: boolean;
  seededPackages: boolean;
  selectedServiceCategories?: string[];
  createdAt: Timestamp;
  lastLoginAt?: Timestamp;
  updatedAt: Timestamp;
}

export interface StudioSettings {
  brandName: string;
  phone: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  defaultCalendarId: string;
  autoSyncGoogleCalendar?: boolean;
  logoUrl?: string;
  updatedAt?: Timestamp;
}

export interface BillingConfig {
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  updatedAt?: Timestamp;
}

export interface ShowDay {
  ngay: string;
  tu: string;
  den: string;
  noiDung: string;
  diaDiem: string;
  linkMap: string;
  goiChup: string;
  price?: number;
  thoChup: string;
  chiTho: number;
  daChiTho: boolean;
}

export interface ShowRecord {
  id: string;
  ownerUid: string;
  mode: ShowMode;
  serviceCategory?: ServiceCategory;
  babyName?: string;
  parentName?: string;
  tenKhach: string;
  sdt: string;
  ngayChup: string;
  gioBatDau: string;
  gioKetThuc: string;
  diaDiem: string;
  linkMap: string;
  goiChup: string;
  tongTien: number;
  daThanhToan: number;
  trangThai: ShowStatus;
  ghiChu: string;
  eventId: string;
  googleCalendarEventIds?: string[];
  ngayTao: string;
  thoChup: string;
  sanPham: string;
  lichChiTiet: ShowDay[];
  tongChiTho: number;
  conChuaChiTho: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TransactionRecord {
  id: string;
  ownerUid: string;
  ngay: string;
  loai: TransactionType;
  hangMuc: string;
  soTien: number;
  showId: string;
  tenShow: string;
  ghiChu: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PackageRecord {
  id: string;
  ownerUid: string;
  tenGoi: string;
  giaMacDinh: number;
  sanPham: string;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface GoogleCalEvent {
  eventId: string;
  linkedShowId: string;
  title: string;
  ngayChup: string;
  gioBatDau: string;
  gioKetThuc: string;
  diaDiem: string;
  linkMap: string;
  ghiChu: string;
}

export interface LicenseStatus {
  isValid: boolean;
  isLocked: boolean;
  isExpired: boolean;
  isFree: boolean;
  plan: PlanType;
  effectivePlan: EffectivePlanType;
  daysLeft: number;
  expiresDateStr: string;
  label: string;
}

export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected';

export interface PaymentRequest {
  id: string;
  uid: string;
  studioName: string;
  email: string;
  phone: string;
  plan: 'monthly' | 'yearly' | 'lifetime';
  planName: string;
  amount: number;
  transferMemo: string;
  status: PaymentRequestStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TelegramNotifyConfig {
  botToken: string;
  chatId: string;
  notifyNewStudio: boolean;
  notifyPaymentRequest: boolean;
  updatedAt?: Timestamp;
}

export interface PricingConfig {
  freeShowLimit: number;
  monthlyPrice: number;
  monthlyDays: number;
  monthlyOriginalPrice?: number;
  yearlyPrice: number;
  yearlyDays: number;
  yearlyOriginalPrice?: number;
  lifetimePrice: number;
  lifetimeOriginalPrice?: number;
  updatedAt?: Timestamp;
}

export interface AppInfoConfig {
  latestVersion: string;
  changelog: string;
  updatedAt?: Timestamp;
}

export interface AdminNotificationsState {
  seenUserIds: string[];
  seenPaymentIds: string[];
  seenAllUsersBefore: Timestamp;
  seenAllPaymentsBefore: Timestamp;
  updatedAt?: Timestamp;
}

export interface StudioEngagementMetrics {
  totalShows: number;
  showsThisMonth: number;
  showsLast7d: number;
  totalTransactions: number;
  txLast7d: number;
}
