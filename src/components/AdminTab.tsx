import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  CalendarCog,
  Check,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Eye,
  EyeOff,
  Info,
  Layers,
  List,
  Lock,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Unlock,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  APP_VERSION,
  VIETQR_BANKS,
  formatCompactPriceK,
} from '../constants/packages';
import { auth } from '../lib/firebase';
import {
  adminResetStudioSelectedServiceCategories,
  adminResetStudioToSamplePackages,
  adminSetStudioLicenseDirect,
  adminUpdateStudioLicense,
  approvePaymentRequest,
  fetchStudioMetricsForAdmin,
  rejectPaymentRequest,
  saveAdminAppInfoConfig,
  saveAdminBillingConfig,
  saveAdminPricingConfig,
  saveAdminTelegramConfig,
} from '../lib/firestoreService';
import { sendAdminTelegramTestViaServer } from '../lib/telegram';
import {
  evaluateLicense,
  formatPhoneVN,
  formatVN,
  getSelectedServiceCategories,
  stripPhone,
} from '../lib/utils';
import type {
  AppInfoConfig,
  BillingConfig,
  PaymentRequest,
  PlanType,
  PricingConfig,
  StudioAccount,
  StudioEngagementMetrics,
  TelegramNotifyConfig,
} from '../types';
import { MoneyInput } from './MoneyInput';

interface AdminTabProps {
  studios: StudioAccount[];
  paymentRequests: PaymentRequest[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  billingConfig: BillingConfig;
  onBillingConfigUpdated: (cfg: BillingConfig) => void;
  pricingConfig: PricingConfig;
  appInfoConfig: AppInfoConfig;
  telegramConfig: TelegramNotifyConfig;
  serverTelegramConfigured?: boolean;
  onTelegramConfigUpdated: (cfg: TelegramNotifyConfig) => void;
  unseenStudioUids: Set<string>;
  onMarkStudioSeen: (uid: string) => void;
  onPaymentRequestHandled?: (reqId: string) => void;
  focusSection?: 'none' | 'requests' | 'studios';
  onFocusSectionHandled?: () => void;
  onSelfLicenseChanged: () => Promise<void>;
}

function formatTimestampVN(ts?: { toDate?: () => Date } | null, fallback = 'Chưa có'): string {
  if (!ts || typeof ts.toDate !== 'function') return fallback;
  const d = ts.toDate();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatDateOnlyVN(ts?: { toDate?: () => Date } | null, fallback = ''): string {
  if (!ts || typeof ts.toDate !== 'function') return fallback;
  const d = ts.toDate();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

const INITIAL_VISIBLE_STUDIOS = 10;

function formatRequestTime(req: PaymentRequest): string {
  const ts = req.createdAt;
  if (!ts || typeof ts.toDate !== 'function') return 'Vừa gửi';
  const d = ts.toDate();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function msToDateInput(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateInputToEndOfDayMs(dateStr: string): number {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return Date.now();
  }
  const d = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
  return d.getTime();
}

function formatDateInputVN(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return '';
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function diffDaysFromToday(dateStr: string): number {
  if (!dateStr) return 0;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
  return Math.max(0, Math.round((startOfTarget - startOfToday) / 86400000));
}

function planLabelVN(plan: PlanType): string {
  if (plan === 'monthly') return 'Gói 1 Tháng';
  if (plan === 'yearly') return 'Gói 1 Năm';
  if (plan === 'lifetime') return 'Gói Vĩnh Viễn';
  return 'Miễn phí';
}

type StudioPlanFilter =
  | 'all'
  | 'lifetime'
  | 'yearly'
  | 'monthly'
  | 'free'
  | 'expiring'
  | 'locked'
  | 'active7d'
  | 'needs_care'
  | 'dormant14d';

type StudioGroupKey = 'lifetime' | 'yearly' | 'monthly' | 'free' | 'locked';

type StudioSortOption =
  | 'newest'
  | 'expiring_soon'
  | 'last_login'
  | 'name_asc'
  | 'most_shows'
  | 'last_activity';

type StudioViewMode = 'grouped' | 'flat';

const DAY_MS = 86400000;

const EMPTY_STUDIO_METRICS: StudioEngagementMetrics = {
  totalShows: 0,
  showsThisMonth: 0,
  showsLast7d: 0,
  totalTransactions: 0,
  txLast7d: 0,
};

function getTimestampMs(
  ts?: { toMillis?: () => number; toDate?: () => Date } | null
): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  return 0;
}

function formatRelativeActivityVN(ms: number, nowMs: number): string {
  if (!ms || ms <= 0) return 'Chưa có hoạt động';
  const diffMs = Math.max(0, nowMs - ms);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Vừa hoạt động';
  if (mins < 60) return `Hoạt động ${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Hoạt động ${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Hoạt động hôm qua';
  if (days < 30) return `Hoạt động ${days} ngày trước`;
  if (days < 365) return `Hoạt động ${Math.floor(days / 30)} tháng trước`;
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `Hoạt động ${dd}/${mm}/${yyyy}`;
}

interface StudioEngagementInfo {
  metrics: StudioEngagementMetrics;
  lastActivityMs: number;
  isActive7d: boolean;
  needsCare: boolean;
  careReason: string;
  isDormant14d: boolean;
  badgeKey: 'needs_care' | 'active' | 'dormant' | 'none';
}

function evaluateStudioEngagement(
  studio: StudioAccount,
  metricsMap: Record<string, StudioEngagementMetrics>,
  freeShowLimit: number,
  metricsLoaded: boolean,
  nowMs: number
): StudioEngagementInfo {
  const lic = evaluateLicense(studio);
  const metrics = metricsMap[studio.uid] || EMPTY_STUDIO_METRICS;
  const createdMs = getTimestampMs(studio.createdAt);
  const lastLoginMs = getTimestampMs(studio.lastLoginAt);
  const lastActivityMs = Math.max(lastLoginMs, createdMs);

  const hasRecentLogin = lastActivityMs > 0 && nowMs - lastActivityMs <= 7 * DAY_MS;
  const hasRecentData = metrics.showsLast7d > 0 || metrics.txLast7d > 0;
  const isActive7d = hasRecentLogin || hasRecentData;

  const isFreeNearLimit =
    lic.effectivePlan === 'free' &&
    !lic.isLocked &&
    freeShowLimit > 0 &&
    metrics.showsThisMonth >= Math.ceil(freeShowLimit * 0.8);
  const isZeroShowAfter2d =
    createdMs > 0 && nowMs - createdMs > 2 * DAY_MS && metrics.totalShows === 0;

  let careReason = '';
  if (isFreeNearLimit) {
    careReason = `Gói Miễn phí đã dùng ${metrics.showsThisMonth}/${freeShowLimit} show tháng này`;
  } else if (isZeroShowAfter2d) {
    careReason = 'Đăng ký hơn 2 ngày nhưng chưa tạo show nào';
  }
  const needsCare = !lic.isLocked && metricsLoaded && (isFreeNearLimit || isZeroShowAfter2d);

  const isDormant14d =
    (lastActivityMs <= 0 || nowMs - lastActivityMs > 14 * DAY_MS) &&
    metrics.showsLast7d === 0 &&
    metrics.txLast7d === 0;

  let badgeKey: StudioEngagementInfo['badgeKey'] = 'none';
  if (needsCare) {
    badgeKey = 'needs_care';
  } else if (isActive7d) {
    badgeKey = 'active';
  } else if (isDormant14d) {
    badgeKey = 'dormant';
  }

  return {
    metrics,
    lastActivityMs,
    isActive7d,
    needsCare,
    careReason,
    isDormant14d,
    badgeKey,
  };
}

function getStudioGroupKey(studio: StudioAccount): StudioGroupKey {
  const lic = evaluateLicense(studio);
  if (lic.isLocked) return 'locked';
  if (lic.effectivePlan === 'lifetime') return 'lifetime';
  if (lic.effectivePlan === 'yearly') return 'yearly';
  if (lic.effectivePlan === 'monthly') return 'monthly';
  return 'free';
}

function isStudioExpiringSoon(studio: StudioAccount): boolean {
  const lic = evaluateLicense(studio);
  return (
    !lic.isLocked &&
    !lic.isFree &&
    !lic.isExpired &&
    (lic.effectivePlan === 'monthly' || lic.effectivePlan === 'yearly') &&
    lic.daysLeft <= 7
  );
}

function isStudioExpiringOrExpired(studio: StudioAccount): boolean {
  const lic = evaluateLicense(studio);
  const isTimedPaidPlan = lic.plan === 'monthly' || lic.plan === 'yearly';
  if (!isTimedPaidPlan) return false;
  return lic.isExpired || (!lic.isFree && lic.daysLeft <= 7);
}

const STUDIO_GROUP_META: Array<{
  key: StudioGroupKey;
  title: string;
  headerBg: string;
  accentText: string;
  badgeClass: string;
  dotClass: string;
}> = [
  {
    key: 'lifetime',
    title: 'Gói Vĩnh Viễn',
    headerBg: 'bg-amber-50/75 hover:bg-amber-50',
    accentText: 'text-amber-900',
    badgeClass: 'bg-amber-100 text-amber-900 border border-amber-300/80',
    dotClass: 'bg-amber-500',
  },
  {
    key: 'yearly',
    title: 'Gói 1 Năm',
    headerBg: 'bg-indigo-50/75 hover:bg-indigo-50',
    accentText: 'text-indigo-900',
    badgeClass: 'bg-indigo-100 text-indigo-800 border border-indigo-200',
    dotClass: 'bg-indigo-500',
  },
  {
    key: 'monthly',
    title: 'Gói 1 Tháng',
    headerBg: 'bg-emerald-50/75 hover:bg-emerald-50',
    accentText: 'text-emerald-900',
    badgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  {
    key: 'free',
    title: 'Gói Miễn phí',
    headerBg: 'bg-slate-50/90 hover:bg-slate-100/80',
    accentText: 'text-slate-700',
    badgeClass: 'bg-slate-200/80 text-slate-700 border border-slate-300/70',
    dotClass: 'bg-slate-400',
  },
  {
    key: 'locked',
    title: 'Tài khoản bị khóa',
    headerBg: 'bg-red-50/75 hover:bg-red-50',
    accentText: 'text-red-800',
    badgeClass: 'bg-red-100 text-red-700 border border-red-200',
    dotClass: 'bg-red-500',
  },
];

export const AdminTab: React.FC<AdminTabProps> = ({
  studios,
  paymentRequests,
  loading,
  onRefresh,
  billingConfig,
  onBillingConfigUpdated,
  pricingConfig,
  appInfoConfig,
  telegramConfig,
  serverTelegramConfigured = false,
  onTelegramConfigUpdated,
  unseenStudioUids,
  onMarkStudioSeen,
  onPaymentRequestHandled,
  focusSection = 'none',
  onFocusSectionHandled,
  onSelfLicenseChanged,
}) => {
  const [requestFilter, setRequestFilter] = useState<'pending' | 'all'>('pending');
  const [adminMainTab, setAdminMainTab] = useState<'operations' | 'settings'>('operations');
  const [settingsSection, setSettingsSection] = useState<
    'bank' | 'pricing' | 'version' | 'telegram' | 'utilities'
  >('bank');
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<StudioPlanFilter>('all');
  const [sortBy, setSortBy] = useState<StudioSortOption>('newest');
  const [viewMode, setViewMode] = useState<StudioViewMode>('grouped');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<StudioGroupKey, boolean>>({
    lifetime: true,
    yearly: true,
    monthly: true,
    free: true,
    locked: true,
  });
  const [expandedLists, setExpandedLists] = useState<Record<string, boolean>>({});
  const [openMenuUid, setOpenMenuUid] = useState<string | null>(null);
  const [openMenuUpward, setOpenMenuUpward] = useState(false);
  const [confirmLockStudio, setConfirmLockStudio] = useState<StudioAccount | null>(null);
  const wasSearchingRef = useRef(false);
  const preSearchCollapsedRef = useRef<Record<StudioGroupKey, boolean> | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [studioMetrics, setStudioMetrics] = useState<Record<string, StudioEngagementMetrics>>({});
  const [metricsLoaded, setMetricsLoaded] = useState(false);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsNowMs, setMetricsNowMs] = useState(() => Date.now());
  const metricsReqIdRef = useRef(0);
  const requestsSectionRef = useRef<HTMLDivElement | null>(null);
  const studiosSectionRef = useRef<HTMLDivElement | null>(null);

  const studioUidsKey = useMemo(
    () => studios.map((s) => s.uid).sort().join(','),
    [studios]
  );

  const loadStudioMetrics = async (uids: string[]) => {
    const reqId = ++metricsReqIdRef.current;
    if (uids.length === 0) {
      setStudioMetrics({});
      setMetricsLoaded(true);
      setMetricsLoading(false);
      setMetricsNowMs(Date.now());
      return;
    }
    setMetricsLoading(true);
    try {
      const data = await fetchStudioMetricsForAdmin(uids);
      if (metricsReqIdRef.current !== reqId) return;
      setStudioMetrics(data);
      setMetricsNowMs(Date.now());
      setMetricsLoaded(true);
    } finally {
      if (metricsReqIdRef.current === reqId) {
        setMetricsLoading(false);
      }
    }
  };

  useEffect(() => {
    const uids = studioUidsKey ? studioUidsKey.split(',') : [];
    void loadStudioMetrics(uids);
  }, [studioUidsKey]);

  // Admin VietQR receiving bank editor
  const [bankCode, setBankCode] = useState(billingConfig.bankCode);
  const [bankName, setBankName] = useState(billingConfig.bankName);
  const [accountNumber, setAccountNumber] = useState(billingConfig.accountNumber);
  const [accountHolder, setAccountHolder] = useState(billingConfig.accountHolder);
  const [savingBank, setSavingBank] = useState(false);
  const [bankSavedMsg, setBankSavedMsg] = useState(false);

  // Admin License Pricing editor
  const [pFreeLimit, setPFreeLimit] = useState<string>(String(pricingConfig.freeShowLimit));
  const [pMonthlyPrice, setPMonthlyPrice] = useState<number>(pricingConfig.monthlyPrice);
  const [pMonthlyDays, setPMonthlyDays] = useState<string>(String(pricingConfig.monthlyDays));
  const [pMonthlyOrig, setPMonthlyOrig] = useState<number>(pricingConfig.monthlyOriginalPrice || 0);
  const [pYearlyPrice, setPYearlyPrice] = useState<number>(pricingConfig.yearlyPrice);
  const [pYearlyDays, setPYearlyDays] = useState<string>(String(pricingConfig.yearlyDays));
  const [pYearlyOrig, setPYearlyOrig] = useState<number>(pricingConfig.yearlyOriginalPrice || 0);
  const [pLifetimePrice, setPLifetimePrice] = useState<number>(pricingConfig.lifetimePrice);
  const [pLifetimeOrig, setPLifetimeOrig] = useState<number>(pricingConfig.lifetimeOriginalPrice || 0);
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingNotice, setPricingNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Admin App Version & Update notification editor
  const [vLatest, setVLatest] = useState<string>(appInfoConfig.latestVersion || APP_VERSION);
  const [vChangelog, setVChangelog] = useState<string>(appInfoConfig.changelog || '');
  const [savingAppInfo, setSavingAppInfo] = useState(false);
  const [appInfoNotice, setAppInfoNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Telegram Admin notification editor
  const [tgBotToken, setTgBotToken] = useState(telegramConfig.botToken || '');
  const [tgChatId, setTgChatId] = useState(telegramConfig.chatId || '');
  const [tgNotifyNewStudio, setTgNotifyNewStudio] = useState(
    telegramConfig.notifyNewStudio ?? true
  );
  const [tgNotifyPayment, setTgNotifyPayment] = useState(
    telegramConfig.notifyPaymentRequest ?? true
  );
  const [showTgToken, setShowTgToken] = useState(false);
  const [savingTg, setSavingTg] = useState(false);
  const [testingTg, setTestingTg] = useState(false);
  const [tgNotice, setTgNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setPFreeLimit(String(pricingConfig.freeShowLimit));
    setPMonthlyPrice(pricingConfig.monthlyPrice);
    setPMonthlyDays(String(pricingConfig.monthlyDays));
    setPMonthlyOrig(pricingConfig.monthlyOriginalPrice || 0);
    setPYearlyPrice(pricingConfig.yearlyPrice);
    setPYearlyDays(String(pricingConfig.yearlyDays));
    setPYearlyOrig(pricingConfig.yearlyOriginalPrice || 0);
    setPLifetimePrice(pricingConfig.lifetimePrice);
    setPLifetimeOrig(pricingConfig.lifetimeOriginalPrice || 0);
  }, [pricingConfig]);

  useEffect(() => {
    setVLatest(appInfoConfig.latestVersion || APP_VERSION);
    setVChangelog(appInfoConfig.changelog || '');
  }, [appInfoConfig]);

  useEffect(() => {
    setTgBotToken(telegramConfig.botToken || '');
    setTgChatId(telegramConfig.chatId || '');
    setTgNotifyNewStudio(telegramConfig.notifyNewStudio ?? true);
    setTgNotifyPayment(telegramConfig.notifyPaymentRequest ?? true);
  }, [telegramConfig]);

  useEffect(() => {
    if (focusSection === 'requests') {
      setAdminMainTab('operations');
      setRequestFilter('pending');
      window.setTimeout(() => {
        requestsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
      onFocusSectionHandled?.();
    } else if (focusSection === 'studios') {
      setAdminMainTab('operations');
      window.setTimeout(() => {
        studiosSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
      onFocusSectionHandled?.();
    }
  }, [focusSection, onFocusSectionHandled]);

  // Close 3-dot action menu on outside click or Escape
  useEffect(() => {
    if (!openMenuUid) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-studio-menu-root]')) {
        setOpenMenuUid(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuUid(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuUid]);

  // Smart auto-expand groups when searching; restore previous collapse state when cleared
  useEffect(() => {
    const isSearching = search.trim().length > 0;
    if (isSearching && !wasSearchingRef.current) {
      wasSearchingRef.current = true;
      setCollapsedGroups((prev) => {
        preSearchCollapsedRef.current = prev;
        return {
          lifetime: false,
          yearly: false,
          monthly: false,
          free: false,
          locked: false,
        };
      });
    } else if (!isSearching && wasSearchingRef.current) {
      wasSearchingRef.current = false;
      if (preSearchCollapsedRef.current) {
        setCollapsedGroups(preSearchCollapsedRef.current);
        preSearchCollapsedRef.current = null;
      }
    }
  }, [search]);

  // Direct License & Expiry Edit Modal (NO automatic stacking)
  const [editingStudio, setEditingStudio] = useState<StudioAccount | null>(null);
  const [editPlan, setEditPlan] = useState<PlanType>('free');
  const [editExpiryDate, setEditExpiryDate] = useState<string>('');
  const [editDaysInput, setEditDaysInput] = useState<string>('30');
  const [savingEditLicense, setSavingEditLicense] = useState(false);
  const [editLicenseMsg, setEditLicenseMsg] = useState<string | null>(null);
  const [resetPkgStudio, setResetPkgStudio] = useState<StudioAccount | null>(null);
  const [resettingPkg, setResettingPkg] = useState(false);
  const [resetCatStudio, setResetCatStudio] = useState<StudioAccount | null>(null);
  const [resettingCat, setResettingCat] = useState(false);
  const [adminToast, setAdminToast] = useState<string | null>(null);

  const handleConfirmResetStudioCategories = async () => {
    if (!resetCatStudio) return;
    setResettingCat(true);
    try {
      await adminResetStudioSelectedServiceCategories(resetCatStudio.uid);
      showAdminToast(
        `Đã đặt lại lĩnh vực dịch vụ đã chọn cho "${resetCatStudio.studioName}" để khách tự chọn lại.`
      );
      setResetCatStudio(null);
    } catch (err) {
      showAdminToast(
        err instanceof Error
          ? err.message
          : 'Không thể đặt lại lĩnh vực cho Studio này.'
      );
    } finally {
      setResettingCat(false);
    }
  };

  const handleConfirmResetStudioPackages = async () => {
    if (!resetPkgStudio) return;
    setResettingPkg(true);
    try {
      await adminResetStudioToSamplePackages(resetPkgStudio.uid);
      showAdminToast(
        `Đã đặt lại 6 gói mẫu gợi ý cho "${resetPkgStudio.studioName}" (không ảnh hưởng các show đã lưu).`
      );
      setResetPkgStudio(null);
    } catch (err) {
      showAdminToast(
        err instanceof Error
          ? err.message
          : 'Không thể đặt lại gói mẫu cho Studio này.'
      );
    } finally {
      setResettingPkg(false);
    }
  };

  const showAdminToast = (msg: string) => {
    setAdminToast(msg);
    window.setTimeout(() => setAdminToast(null), 3500);
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        onRefresh(),
        loadStudioMetrics(studios.map((s) => s.uid)),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleApproveRequest = async (req: PaymentRequest) => {
    setBusyRequestId(req.id);
    try {
      await approvePaymentRequest(req, pricingConfig);
      onPaymentRequestHandled?.(req.id);
      await onSelfLicenseChanged();
      showAdminToast(`Đã duyệt & kích hoạt ${req.planName} cho "${req.studioName}".`);
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleRejectRequest = async (reqId: string) => {
    setBusyRequestId(reqId);
    try {
      await rejectPaymentRequest(reqId);
      onPaymentRequestHandled?.(reqId);
      showAdminToast('Đã từ chối yêu cầu chuyển khoản.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleQuickAction = async (
    studio: StudioAccount,
    action: 'set_free' | 'add_30d' | 'add_1y' | 'lifetime' | 'toggle_lock'
  ) => {
    setBusyUid(studio.uid);
    try {
      await adminUpdateStudioLicense(studio, action, pricingConfig);
      await onSelfLicenseChanged();
    } finally {
      setBusyUid(null);
    }
  };

  const openEditLicenseModal = (studio: StudioAccount) => {
    const normalizedPlan: PlanType =
      studio.plan === 'trial' ? 'free' : studio.plan;
    const expMs = studio.expiresAt?.toMillis ? studio.expiresAt.toMillis() : Date.now();
    const defaultMonthlyDays = Math.max(1, Number(pricingConfig.monthlyDays) || 30);
    const initialDateStr =
      normalizedPlan === 'monthly' || normalizedPlan === 'yearly'
        ? msToDateInput(expMs)
        : msToDateInput(Date.now() + defaultMonthlyDays * 86400000);
    setEditingStudio(studio);
    setEditPlan(normalizedPlan);
    setEditExpiryDate(initialDateStr);
    setEditDaysInput(String(diffDaysFromToday(initialDateStr)));
    setEditLicenseMsg(null);
  };

  const setOverwriteDaysFromToday = (days: number, targetPlan?: PlanType) => {
    const safeDays = Math.max(0, Math.floor(days));
    const nextMs = Date.now() + safeDays * 86400000;
    const dateStr = msToDateInput(nextMs);
    setEditExpiryDate(dateStr);
    setEditDaysInput(String(safeDays));
    if (targetPlan) setEditPlan(targetPlan);
    setEditLicenseMsg(
      `Đã chọn ghi đè ${safeDays} ngày tính từ hôm nay (hết hạn ${formatDateInputVN(dateStr)}). Bấm Lưu để áp dụng.`
    );
  };

  const handleEditDateChange = (nextDate: string) => {
    setEditExpiryDate(nextDate);
    if (nextDate) {
      setEditDaysInput(String(diffDaysFromToday(nextDate)));
    } else {
      setEditDaysInput('');
    }
    setEditLicenseMsg(null);
  };

  const handleEditDaysChange = (raw: string) => {
    const digits = raw.replace(/[^\d]/g, '');
    setEditDaysInput(digits);
    if (digits) {
      const n = Math.min(36500, Math.max(0, Number(digits) || 0));
      setEditExpiryDate(msToDateInput(Date.now() + n * 86400000));
    }
    setEditLicenseMsg(null);
  };

  const handleSaveDirectLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudio) return;
    setSavingEditLicense(true);
    try {
      let targetMs = Date.now();
      let summaryNote = '';
      if (editPlan === 'free') {
        targetMs = Date.now();
        summaryNote = `Đã chuyển "${editingStudio.studioName}" về Gói Miễn phí.`;
      } else if (editPlan === 'lifetime') {
        targetMs = Date.now() + 36500 * 86400000;
        summaryNote = `Đã kích hoạt "${editingStudio.studioName}" lên Gói Vĩnh Viễn.`;
      } else {
        targetMs = editExpiryDate
          ? dateInputToEndOfDayMs(editExpiryDate)
          : Date.now() + Math.max(0, Number(editDaysInput) || 0) * 86400000;
        const finalDateStr = msToDateInput(targetMs);
        const finalDays = diffDaysFromToday(finalDateStr);
        summaryNote = `Đã cập nhật "${editingStudio.studioName}" → ${planLabelVN(
          editPlan
        )} (HSD: ${formatDateInputVN(finalDateStr)} · còn ${finalDays} ngày).`;
      }
      await adminSetStudioLicenseDirect(editingStudio.uid, {
        plan: editPlan,
        expiresAtMs: targetMs,
        isLocked: editingStudio.isLocked,
      });
      await onSelfLicenseChanged();
      setEditingStudio(null);
      showAdminToast(summaryNote);
    } finally {
      setSavingEditLicense(false);
    }
  };

  const handleAdditiveInModal = async (action: 'add_30d' | 'add_1y') => {
    if (!editingStudio) return;
    setSavingEditLicense(true);
    try {
      await adminUpdateStudioLicense(editingStudio, action, pricingConfig);
      await onSelfLicenseChanged();
      const currentExpMs = editingStudio.expiresAt?.toMillis
        ? editingStudio.expiresAt.toMillis()
        : Date.now();
      const baseMs = Math.max(Date.now(), currentExpMs);
      const addDays =
        action === 'add_30d'
          ? Math.max(1, Number(pricingConfig.monthlyDays) || 30)
          : Math.max(1, Number(pricingConfig.yearlyDays) || 365);
      const nextMs = baseMs + addDays * 86400000;
      const nextDateStr = msToDateInput(nextMs);
      const nextDays = diffDaysFromToday(nextDateStr);
      setEditPlan(action === 'add_30d' ? 'monthly' : 'yearly');
      setEditExpiryDate(nextDateStr);
      setEditDaysInput(String(nextDays));
      setEditLicenseMsg(
        `Đã cộng thêm ${addDays} ngày vào hạn cũ. Hạn mới: ${formatDateInputVN(nextDateStr)} (còn ${nextDays} ngày).`
      );
    } finally {
      setSavingEditLicense(false);
    }
  };

  const handleSaveBankConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBank(true);
    try {
      const nextCfg: BillingConfig = {
        bankCode,
        bankName,
        accountNumber: accountNumber.trim(),
        accountHolder: accountHolder.trim().toUpperCase(),
      };
      await saveAdminBillingConfig(nextCfg);
      onBillingConfigUpdated(nextCfg);
      setBankSavedMsg(true);
      window.setTimeout(() => setBankSavedMsg(false), 2500);
    } finally {
      setSavingBank(false);
    }
  };

  const handleSavePricingConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPricing(true);
    setPricingNotice(null);
    try {
      const freeShowLimit = Math.max(0, Math.round(Number(pFreeLimit) || 0));
      const monthlyDays = Math.max(1, Math.round(Number(pMonthlyDays) || 30));
      const yearlyDays = Math.max(1, Math.round(Number(pYearlyDays) || 365));
      await saveAdminPricingConfig({
        freeShowLimit,
        monthlyPrice: Math.max(0, Math.round(pMonthlyPrice || 0)),
        monthlyDays,
        monthlyOriginalPrice: Math.max(0, Math.round(pMonthlyOrig || 0)),
        yearlyPrice: Math.max(0, Math.round(pYearlyPrice || 0)),
        yearlyDays,
        yearlyOriginalPrice: Math.max(0, Math.round(pYearlyOrig || 0)),
        lifetimePrice: Math.max(0, Math.round(pLifetimePrice || 0)),
        lifetimeOriginalPrice: Math.max(0, Math.round(pLifetimeOrig || 0)),
      });
      setPricingNotice({
        tone: 'ok',
        text: 'Đã lưu bảng giá bản quyền! Toàn bộ màn hình nâng cấp & VietQR đã tự động đồng bộ.',
      });
      showAdminToast('Đã cập nhật bảng giá gói bản quyền toàn hệ thống.');
      window.setTimeout(() => setPricingNotice(null), 4000);
    } catch (err) {
      setPricingNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Không thể lưu bảng giá. Vui lòng thử lại.',
      });
    } finally {
      setSavingPricing(false);
    }
  };

  const handleSaveAppInfoConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedVersion = vLatest.trim();
    if (!cleanedVersion) {
      setAppInfoNotice({ tone: 'err', text: 'Vui lòng nhập mã phiên bản (VD: v.01.02).' });
      return;
    }
    setSavingAppInfo(true);
    setAppInfoNotice(null);
    try {
      await saveAdminAppInfoConfig({
        latestVersion: cleanedVersion,
        changelog: vChangelog.trim(),
      });
      setAppInfoNotice({
        tone: 'ok',
        text: `Đã cập nhật phiên bản thông báo mới nhất: ${cleanedVersion}.`,
      });
      showAdminToast(`Đã lưu thông tin phiên bản ${cleanedVersion}.`);
      window.setTimeout(() => setAppInfoNotice(null), 4000);
    } catch (err) {
      setAppInfoNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Không thể lưu thông tin phiên bản. Vui lòng thử lại.',
      });
    } finally {
      setSavingAppInfo(false);
    }
  };

  const handleSaveTelegramConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTg(true);
    setTgNotice(null);
    try {
      const nextCfg: TelegramNotifyConfig = {
        botToken: tgBotToken.trim(),
        chatId: tgChatId.trim(),
        notifyNewStudio: tgNotifyNewStudio,
        notifyPaymentRequest: tgNotifyPayment,
      };
      await saveAdminTelegramConfig(nextCfg);
      onTelegramConfigUpdated(nextCfg);
      setTgNotice({
        tone: 'ok',
        text: 'Đã lưu cấu hình Telegram Admin an toàn trên Firestore!',
      });
    } catch (err) {
      setTgNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Không thể lưu cấu hình Telegram. Vui lòng thử lại.',
      });
    } finally {
      setSavingTg(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTg(true);
    setTgNotice(null);
    try {
      const res = await sendAdminTelegramTestViaServer(
        auth.currentUser,
        tgBotToken,
        tgChatId
      );
      if (res.ok) {
        setTgNotice({
          tone: 'ok',
          text:
            res.mode === 'server'
              ? 'Đã gửi tin nhắn thử nghiệm qua Server 24/7 thành công! Hãy kiểm tra Telegram trên điện thoại.'
              : 'Đã gửi tin nhắn thử nghiệm thành công! Hãy kiểm tra Telegram trên điện thoại.',
        });
      } else {
        setTgNotice({
          tone: 'err',
          text: res.error || 'Gửi thử nghiệm thất bại.',
        });
      }
    } finally {
      setTestingTg(false);
    }
  };

  const pendingRequests = paymentRequests.filter((r) => r.status === 'pending');
  const displayedRequests =
    requestFilter === 'pending' ? pendingRequests : paymentRequests;

  const freeShowLimit = Math.max(0, Number(pricingConfig.freeShowLimit) || 5);

  const engagementByUid = useMemo(() => {
    const map: Record<string, StudioEngagementInfo> = {};
    for (const s of studios) {
      map[s.uid] = evaluateStudioEngagement(
        s,
        studioMetrics,
        freeShowLimit,
        metricsLoaded,
        metricsNowMs
      );
    }
    return map;
  }, [studios, studioMetrics, freeShowLimit, metricsLoaded, metricsNowMs]);

  const { studioCounts, systemKpis } = useMemo(() => {
    const counts: Record<StudioPlanFilter, number> = {
      all: studios.length,
      lifetime: 0,
      yearly: 0,
      monthly: 0,
      free: 0,
      expiring: 0,
      locked: 0,
      active7d: 0,
      needs_care: 0,
      dormant14d: 0,
    };
    let newStudios7d = 0;
    let totalShows = 0;
    let showsThisMonth = 0;
    let totalTransactions = 0;

    for (const s of studios) {
      const groupKey = getStudioGroupKey(s);
      counts[groupKey] += 1;
      if (isStudioExpiringOrExpired(s)) {
        counts.expiring += 1;
      }
      const createdMs = getTimestampMs(s.createdAt);
      if (createdMs > 0 && metricsNowMs - createdMs <= 7 * DAY_MS) {
        newStudios7d += 1;
      }
      const eng = engagementByUid[s.uid];
      if (eng) {
        if (eng.isActive7d) counts.active7d += 1;
        if (eng.needsCare) counts.needs_care += 1;
        if (eng.isDormant14d) counts.dormant14d += 1;
        totalShows += eng.metrics.totalShows;
        showsThisMonth += eng.metrics.showsThisMonth;
        totalTransactions += eng.metrics.totalTransactions;
      }
    }

    const paidTotal = counts.lifetime + counts.yearly + counts.monthly;
    const total = counts.all;
    const activeRate = total > 0 ? Math.round((counts.active7d / total) * 100) : 0;
    const paidRate = total > 0 ? Math.round((paidTotal / total) * 100) : 0;

    return {
      studioCounts: counts,
      systemKpis: {
        newStudios7d,
        paidTotal,
        activeRate,
        paidRate,
        totalShows,
        showsThisMonth,
        totalTransactions,
      },
    };
  }, [studios, engagementByUid, metricsNowMs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = stripPhone(q);

    const matched = studios.filter((s) => {
      const eng = engagementByUid[s.uid];
      // Filter by plan / engagement pill
      if (planFilter === 'expiring') {
        if (!isStudioExpiringOrExpired(s)) return false;
      } else if (planFilter === 'active7d') {
        if (!eng?.isActive7d) return false;
      } else if (planFilter === 'needs_care') {
        if (!eng?.needsCare) return false;
      } else if (planFilter === 'dormant14d') {
        if (!eng?.isDormant14d) return false;
      } else if (planFilter !== 'all') {
        if (getStudioGroupKey(s) !== planFilter) return false;
      }

      // Filter by search query
      if (!q) return true;
      return (
        s.studioName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (qDigits.length > 0 && stripPhone(s.phone).toLowerCase().includes(qDigits))
      );
    });

    matched.sort((a, b) => {
      if (sortBy === 'newest') {
        return getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt);
      }
      if (sortBy === 'last_login') {
        return getTimestampMs(b.lastLoginAt) - getTimestampMs(a.lastLoginAt);
      }
      if (sortBy === 'most_shows') {
        const ma = engagementByUid[a.uid]?.metrics || EMPTY_STUDIO_METRICS;
        const mb = engagementByUid[b.uid]?.metrics || EMPTY_STUDIO_METRICS;
        if (mb.totalShows !== ma.totalShows) return mb.totalShows - ma.totalShows;
        if (mb.showsThisMonth !== ma.showsThisMonth) {
          return mb.showsThisMonth - ma.showsThisMonth;
        }
        return (
          (engagementByUid[b.uid]?.lastActivityMs || 0) -
          (engagementByUid[a.uid]?.lastActivityMs || 0)
        );
      }
      if (sortBy === 'last_activity') {
        return (
          (engagementByUid[b.uid]?.lastActivityMs || 0) -
          (engagementByUid[a.uid]?.lastActivityMs || 0)
        );
      }
      if (sortBy === 'name_asc') {
        return (a.studioName || '').localeCompare(b.studioName || '', 'vi', {
          sensitivity: 'base',
        });
      }
      // expiring_soon: active timed paid plans sorted by soonest HSD first,
      // then recently expired timed paid plans, then free, lifetime, locked
      const la = evaluateLicense(a);
      const lb = evaluateLicense(b);
      const rank = (lic: ReturnType<typeof evaluateLicense>) => {
        if (
          !lic.isLocked &&
          !lic.isFree &&
          !lic.isExpired &&
          (lic.effectivePlan === 'monthly' || lic.effectivePlan === 'yearly')
        ) {
          return 0;
        }
        if (
          !lic.isLocked &&
          (lic.plan === 'monthly' || lic.plan === 'yearly') &&
          lic.isExpired
        ) {
          return 1;
        }
        if (!lic.isLocked && lic.effectivePlan === 'free') return 2;
        if (!lic.isLocked && lic.effectivePlan === 'lifetime') return 3;
        return 4;
      };
      const ra = rank(la);
      const rb = rank(lb);
      if (ra !== rb) return ra - rb;
      if (ra === 0) return getTimestampMs(a.expiresAt) - getTimestampMs(b.expiresAt);
      if (ra === 1) return getTimestampMs(b.expiresAt) - getTimestampMs(a.expiresAt);
      return getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt);
    });

    return matched;
  }, [studios, planFilter, search, sortBy, engagementByUid]);

  const groupedStudios = useMemo(() => {
    const map: Record<StudioGroupKey, StudioAccount[]> = {
      lifetime: [],
      yearly: [],
      monthly: [],
      free: [],
      locked: [],
    };
    for (const s of filtered) {
      map[getStudioGroupKey(s)].push(s);
    }
    return STUDIO_GROUP_META.map((meta) => ({
      ...meta,
      items: map[meta.key],
    })).filter((g) => g.items.length > 0);
  }, [filtered]);

  const toggleGroupCollapsed = (key: StudioGroupKey) => {
    setOpenMenuUid(null);
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allGroupsExpanded =
    groupedStudios.length > 0 && groupedStudios.every((g) => !collapsedGroups[g.key]);

  const handleToggleAllGroups = () => {
    setOpenMenuUid(null);
    const nextCollapsed = allGroupsExpanded;
    setCollapsedGroups({
      lifetime: nextCollapsed,
      yearly: nextCollapsed,
      monthly: nextCollapsed,
      free: nextCollapsed,
      locked: nextCollapsed,
    });
  };

  const handleConfirmToggleLock = async () => {
    if (!confirmLockStudio) return;
    const target = confirmLockStudio;
    const willUnlock = Boolean(target.isLocked);
    try {
      await handleQuickAction(target, 'toggle_lock');
      setConfirmLockStudio(null);
      showAdminToast(
        willUnlock
          ? `Đã mở khóa tài khoản "${target.studioName}".`
          : `Đã khóa tài khoản "${target.studioName}".`
      );
    } catch (err) {
      showAdminToast(
        err instanceof Error
          ? err.message
          : 'Không thể cập nhật trạng thái khóa tài khoản.'
      );
    }
  };

  const renderStudioRow = (studio: StudioAccount) => {
    const lic = evaluateLicense(studio);
    const isBusy = busyUid === studio.uid;
    const expiringSoon = isStudioExpiringSoon(studio);
    const isUrgentExpiring = expiringSoon && lic.daysLeft <= 2;
    const isAdminRow = studio.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
    const isMenuOpen = openMenuUid === studio.uid;
    const createdDateStr = formatDateOnlyVN(studio.createdAt);
    const eng = engagementByUid[studio.uid];
    const relActivity = formatRelativeActivityVN(eng?.lastActivityMs || 0, metricsNowMs);

    const statusBadgeClass = lic.isLocked
      ? 'bg-red-50 text-red-700 border-red-200'
      : expiringSoon
      ? isUrgentExpiring
        ? 'bg-red-50 text-red-700 border-red-200'
        : 'bg-orange-50 text-orange-700 border-orange-200'
      : lic.effectivePlan === 'lifetime'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : lic.effectivePlan === 'yearly'
      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
      : lic.effectivePlan === 'monthly'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : 'bg-slate-100 text-slate-600 border-slate-200';

    const compactPlanText = lic.isLocked
      ? 'Đã khóa'
      : lic.effectivePlan === 'lifetime'
      ? 'Vĩnh Viễn'
      : lic.effectivePlan === 'free'
      ? lic.isExpired && (lic.plan === 'monthly' || lic.plan === 'yearly')
        ? 'Hết hạn'
        : 'Miễn phí'
      : `${lic.effectivePlan === 'yearly' ? '1 Năm' : '1 Tháng'} · còn ${lic.daysLeft} ngày`;

    const activityDot = eng?.isActive7d
      ? '🟢'
      : eng?.isDormant14d
      ? '⚪'
      : '🟡';

    return (
      <div
        key={studio.uid}
        className={`px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/90 transition-colors ${
          isMenuOpen ? 'relative z-20 bg-slate-50/80' : ''
        }`}
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          {/* Line 1: Studio Name + compact plan/days badge + engagement badge */}
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-display font-bold text-[13px] text-slate-900 truncate max-w-[240px] sm:max-w-[320px]">
              {studio.studioName}
            </span>
            {unseenStudioUids.has(studio.uid) && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-bold leading-none">
                Mới
              </span>
            )}
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-bold leading-none whitespace-nowrap ${statusBadgeClass}`}
            >
              {compactPlanText}
            </span>
            {expiringSoon && (
              <span
                className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold leading-none border whitespace-nowrap ${
                  isUrgentExpiring
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : 'bg-orange-50 text-orange-700 border-orange-200'
                }`}
              >
                Sắp hết hạn
              </span>
            )}
            {metricsLoaded && eng?.badgeKey === 'needs_care' && (
              <span
                title={eng.careReason}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-300/80 bg-amber-50 text-amber-900 text-[10px] font-bold leading-none whitespace-nowrap"
              >
                🟡 Cần chăm sóc
              </span>
            )}
            {metricsLoaded && eng?.badgeKey === 'active' && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[10px] font-bold leading-none whitespace-nowrap">
                🟢 Tích cực
              </span>
            )}
            {metricsLoaded && eng?.badgeKey === 'dormant' && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-600 text-[10px] font-semibold leading-none whitespace-nowrap">
                ⚪ Ngủ đông
              </span>
            )}
          </div>

          {/* Line 2: Slim contact + license metadata */}
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 min-w-0 overflow-hidden whitespace-nowrap">
            <span className="truncate">{studio.email}</span>
            {studio.phone && (
              <span className="hidden sm:inline-flex items-center gap-1.5 shrink-0">
                <span aria-hidden="true">·</span>
                <a
                  href={`tel:${stripPhone(studio.phone)}`}
                  className="font-mono-num hover:text-[#005570] hover:underline"
                >
                  {formatPhoneVN(studio.phone)}
                </a>
              </span>
            )}
            {!lic.isFree && lic.expiresDateStr && (
              <span
                className={`hidden md:inline-flex items-center gap-1.5 shrink-0 font-mono-num ${
                  expiringSoon
                    ? isUrgentExpiring
                      ? 'text-red-600 font-semibold'
                      : 'text-orange-600 font-semibold'
                    : ''
                }`}
              >
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span>HSD: {lic.expiresDateStr}</span>
              </span>
            )}
            {lic.isExpired &&
              (lic.plan === 'monthly' || lic.plan === 'yearly') &&
              lic.expiresDateStr && (
                <span className="hidden md:inline-flex items-center gap-1.5 shrink-0 font-mono-num text-red-600 font-medium">
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span>HSD: {lic.expiresDateStr}</span>
                </span>
              )}
            {createdDateStr && (
              <span className="hidden lg:inline-flex items-center gap-1.5 shrink-0 font-mono-num">
                <span aria-hidden="true">·</span>
                <span>Đăng ký: {createdDateStr}</span>
              </span>
            )}
          </div>

          {/* Line 3: Count-only productivity & activity metrics */}
          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
            <span className="font-mono-num">
              📸{' '}
              {metricsLoaded ? (
                <>
                  <strong className="font-semibold text-slate-800">
                    {formatVN(eng?.metrics.totalShows || 0)}
                  </strong>{' '}
                  show (tháng này: {formatVN(eng?.metrics.showsThisMonth || 0)})
                </>
              ) : (
                <span className="text-slate-400">...</span>
              )}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-mono-num">
              💰{' '}
              {metricsLoaded ? (
                <>
                  <strong className="font-semibold text-slate-800">
                    {formatVN(eng?.metrics.totalTransactions || 0)}
                  </strong>{' '}
                  thu chi
                </>
              ) : (
                <span className="text-slate-400">...</span>
              )}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-500">
              {activityDot} {relActivity}
            </span>
            {!isAdminRow && (studio.plan === 'monthly' || studio.plan === 'free' || studio.plan === 'trial') && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono-num text-slate-600">
                  Lĩnh vực: {getSelectedServiceCategories(studio).length}/
                  {studio.plan === 'monthly' ? 2 : 1}
                </span>
              </>
            )}
            {eng?.needsCare && eng.careReason && (
              <span className="text-[10px] font-medium text-amber-800 bg-amber-50/90 px-1.5 py-0.5 rounded border border-amber-200/80">
                {eng.careReason}
              </span>
            )}
          </div>
        </div>

        {/* Right: Primary action + 3-dot overflow menu */}
        <div className="flex items-center gap-1.5 shrink-0">
          {unseenStudioUids.has(studio.uid) && (
            <button
              type="button"
              onClick={() => onMarkStudioSeen(studio.uid)}
              title="Đánh dấu đã xem"
              className="hidden sm:inline-flex min-h-[32px] px-2 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-[11px] font-semibold items-center gap-1 whitespace-nowrap"
            >
              <Check className="w-3 h-3" />
              <span>Đã xem</span>
            </button>
          )}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setOpenMenuUid(null);
              openEditLicenseModal(studio);
            }}
            className="min-h-[32px] px-2.5 sm:px-3 rounded-lg bg-[#005570] hover:bg-[#00445B] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <CalendarCog className="w-3.5 h-3.5 text-[#E8C56E] shrink-0" />
            <span className="hidden sm:inline">Điều chỉnh gói / HSD</span>
            <span className="sm:hidden">Gói / HSD</span>
          </button>

          <div className="relative" data-studio-menu-root>
            <button
              type="button"
              disabled={isBusy || resettingPkg}
              aria-label={`Thêm thao tác cho ${studio.studioName}`}
              aria-expanded={isMenuOpen}
              onClick={(e) => {
                if (isMenuOpen) {
                  setOpenMenuUid(null);
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                setOpenMenuUpward(window.innerHeight - rect.bottom < 140);
                setOpenMenuUid(studio.uid);
              }}
              className={`min-w-[32px] min-h-[32px] rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-50 ${
                isMenuOpen
                  ? 'border-[#005570] bg-[#F4F7F9] text-[#00445B]'
                  : 'border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-slate-600'
              }`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div
                role="menu"
                className={`absolute right-0 z-30 w-52 rounded-xl border border-[#DCE5EA] bg-white shadow-lg p-1.5 space-y-0.5 ${
                  openMenuUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                }`}
              >
                {unseenStudioUids.has(studio.uid) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuUid(null);
                      onMarkStudioSeen(studio.uid);
                    }}
                    className="sm:hidden w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium text-sky-800 hover:bg-sky-50 flex items-center gap-2"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>Đánh dấu đã xem</span>
                  </button>
                )}
                {!isAdminRow && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={resettingCat}
                      onClick={() => {
                        setOpenMenuUid(null);
                        setResetCatStudio(studio);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium text-[#00445B] hover:bg-[#F4F7F9] flex items-center gap-2 disabled:opacity-50"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#005570] shrink-0" />
                      <span>Đặt lại lĩnh vực đã chọn</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={resettingPkg}
                      onClick={() => {
                        setOpenMenuUid(null);
                        setResetPkgStudio(studio);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium text-[#00445B] hover:bg-[#F4F7F9] flex items-center gap-2 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[#005570] shrink-0" />
                      <span>Đặt lại gói mẫu (6 gói)</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={isBusy}
                  onClick={() => {
                    setOpenMenuUid(null);
                    setConfirmLockStudio(studio);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 disabled:opacity-50 ${
                    studio.isLocked
                      ? 'text-emerald-700 hover:bg-emerald-50'
                      : 'text-red-600 hover:bg-red-50'
                  }`}
                >
                  {studio.isLocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5 shrink-0" />
                      <span>Mở khóa tài khoản</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>Khóa tài khoản</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const bankShortName =
    VIETQR_BANKS.find((b) => b.code === bankCode)?.shortName || bankCode;
  const accountLast4 = accountNumber.trim().slice(-4);
  const bankSubLabel = `${bankShortName}${accountLast4 ? ` · ****${accountLast4}` : ''}`;
  const pricingSubLabel = `${formatCompactPriceK(pricingConfig.monthlyPrice)} / ${formatCompactPriceK(pricingConfig.yearlyPrice)} / ${formatCompactPriceK(pricingConfig.lifetimePrice)}`;
  const isTelegramActive =
    serverTelegramConfigured || Boolean(tgBotToken.trim() && tgChatId.trim());
  const telegramStatusText = serverTelegramConfigured
    ? 'Đã bật (24/7)'
    : isTelegramActive
    ? 'Đã bật'
    : 'Chưa cấu hình';

  const settingsNavItems: Array<{
    key: 'bank' | 'pricing' | 'version' | 'telegram' | 'utilities';
    label: string;
    shortLabel: string;
    subLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    statusDot?: 'on' | 'off';
  }> = [
    {
      key: 'bank',
      label: 'Ngân hàng nhận tiền (VietQR)',
      shortLabel: 'Ngân hàng',
      subLabel: bankSubLabel,
      icon: ShieldCheck,
    },
    {
      key: 'pricing',
      label: 'Giá gói bản quyền',
      shortLabel: 'Giá gói',
      subLabel: pricingSubLabel,
      icon: Tag,
    },
    {
      key: 'version',
      label: 'Phiên bản & Cập nhật',
      shortLabel: 'Phiên bản',
      subLabel: APP_VERSION,
      icon: Info,
    },
    {
      key: 'telegram',
      label: 'Thông báo Telegram',
      shortLabel: 'Telegram',
      subLabel: telegramStatusText,
      icon: Send,
      statusDot: isTelegramActive ? 'on' : 'off',
    },
    {
      key: 'utilities',
      label: 'Tiện ích & Dữ liệu',
      shortLabel: 'Tiện ích',
      subLabel: 'Mở rộng sau',
      icon: Wrench,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#00445B]">
            Quản trị Khách hàng (Super Admin)
          </h2>
          <p className="text-xs text-slate-500">
            Đồng bộ tự động theo thời gian thực khi có khách mới hoặc đơn nâng cấp gói.
          </p>
        </div>
        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={loading || refreshing}
          className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-xs font-semibold text-[#005570] inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
          <span>Làm mới danh sách</span>
        </button>
      </div>

      {adminToast && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            {adminToast}
          </span>
          <button
            type="button"
            onClick={() => setAdminToast(null)}
            className="text-emerald-700 hover:text-emerald-900"
            aria-label="Đóng thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Admin Sub-Tab Switcher */}
      <div className="bg-white border border-[#DCE5EA] rounded-2xl p-1.5 inline-flex flex-wrap gap-1.5 w-full sm:w-auto">
        <button
          type="button"
          onClick={() => setAdminMainTab('operations')}
          className={`flex-1 sm:flex-initial min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
            adminMainTab === 'operations'
              ? 'bg-[#005570] text-white shadow-xs'
              : 'text-slate-600 hover:bg-[#F4F7F9] hover:text-[#00445B]'
          }`}
        >
          <Users className={`w-4 h-4 shrink-0 ${adminMainTab === 'operations' ? 'text-[#E8C56E]' : 'text-slate-500'}`} />
          <span>Studio &amp; Duyệt đơn</span>
          {pendingRequests.length > 0 && (
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-bold font-mono-num inline-flex items-center justify-center">
              {pendingRequests.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setAdminMainTab('settings')}
          className={`flex-1 sm:flex-initial min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
            adminMainTab === 'settings'
              ? 'bg-[#005570] text-white shadow-xs'
              : 'text-slate-600 hover:bg-[#F4F7F9] hover:text-[#00445B]'
          }`}
        >
          <SlidersHorizontal
            className={`w-4 h-4 shrink-0 ${adminMainTab === 'settings' ? 'text-[#E8C56E]' : 'text-slate-500'}`}
          />
          <span>Cài đặt hệ thống &amp; Tiện ích</span>
        </button>
      </div>

      {/* TAB 1: Studio & Duyệt đơn */}
      {adminMainTab === 'operations' && (
        <div className="space-y-5">
          {/* Top 4 System KPI Cards: Growth, Engagement, Conversion & Productivity */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-[#DCE5EA] rounded-2xl p-4 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">Tổng Studio đăng ký</div>
              <div className="font-display text-xl font-bold font-mono-num text-[#00445B]">
                {formatVN(studioCounts.all)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-num">
                +{formatVN(systemKpis.newStudios7d)} mới trong 7 ngày · {studioCounts.free} miễn phí
              </div>
            </div>

            <div className="bg-white border border-[#DCE5EA] rounded-2xl p-4 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">Đang hoạt động (7 ngày)</div>
              <div className="font-display text-xl font-bold font-mono-num text-emerald-700">
                {metricsLoaded ? formatVN(studioCounts.active7d) : '...'}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-num">
                {metricsLoaded
                  ? `${systemKpis.activeRate}% tổng Studio${metricsLoading ? ' · đang cập nhật' : ''}`
                  : 'Đang tổng hợp...'}
              </div>
            </div>

            <div className="bg-white border border-[#DCE5EA] rounded-2xl p-4 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">Đã nâng cấp trả phí</div>
              <div className="font-display text-xl font-bold font-mono-num text-indigo-700">
                {formatVN(systemKpis.paidTotal)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-num">
                Chuyển đổi {systemKpis.paidRate}% · VV {studioCounts.lifetime} · 1N {studioCounts.yearly} · 1T {studioCounts.monthly}
              </div>
            </div>

            <div className="bg-white border border-[#DCE5EA] rounded-2xl p-4 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">Năng suất toàn hệ thống</div>
              <div className="font-display text-xl font-bold font-mono-num text-[#00445B]">
                {metricsLoaded ? (
                  <>
                    {formatVN(systemKpis.totalShows)}{' '}
                    <span className="text-xs font-semibold text-slate-500">show</span>
                  </>
                ) : (
                  '...'
                )}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-num">
                {metricsLoaded
                  ? `Tháng này: +${formatVN(systemKpis.showsThisMonth)} show`
                  : 'Đang đếm từ hệ thống...'}
              </div>
            </div>
          </div>

          {/* Duyệt chuyển khoản: Yêu cầu nâng cấp chờ duyệt */}
          <div
            ref={requestsSectionRef}
            className="bg-white border border-[#DCE5EA] rounded-2xl overflow-hidden scroll-mt-20"
          >
        <div className="px-5 py-4 border-b border-[#DCE5EA] bg-[#F8FAFB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-[#005570]" />
            <h3 className="font-display font-bold text-sm text-[#00445B]">
              Yêu cầu nâng cấp chờ duyệt
            </h3>
            {pendingRequests.length > 0 && (
              <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold font-mono-num inline-flex items-center justify-center">
                {pendingRequests.length}
              </span>
            )}
          </div>

          <div className="inline-flex rounded-xl border border-[#DCE5EA] bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRequestFilter('pending')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                requestFilter === 'pending'
                  ? 'bg-[#005570] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chờ duyệt ({pendingRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setRequestFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                requestFilter === 'all'
                  ? 'bg-[#005570] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ({paymentRequests.length})
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Đang tải yêu cầu thanh toán...
          </div>
        ) : displayedRequests.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {requestFilter === 'pending'
              ? 'Hiện chưa có yêu cầu chuyển khoản nào đang chờ duyệt.'
              : 'Chưa có lịch sử yêu cầu nâng cấp nào.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4 whitespace-nowrap">Thời gian gửi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tên Studio</th>
                  <th className="py-3 px-4 whitespace-nowrap">Email</th>
                  <th className="py-3 px-4 whitespace-nowrap">SĐT</th>
                  <th className="py-3 px-4 whitespace-nowrap">Gói mua</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Số tiền</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nội dung CK</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {displayedRequests.map((req) => {
                  const isBusy = busyRequestId === req.id;
                  return (
                    <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                        {formatRequestTime(req)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {req.studioName}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {req.email}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                        {req.phone ? (
                          <a
                            href={`tel:${stripPhone(req.phone)}`}
                            className="hover:text-[#005570] hover:underline"
                          >
                            {formatPhoneVN(req.phone)}
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#00445B] whitespace-nowrap">
                        {req.planName}
                      </td>
                      <td className="py-3 px-4 font-mono-num font-bold text-[#00445B] text-right whitespace-nowrap">
                        {formatVN(req.amount)} đ
                      </td>
                      <td className="py-3 px-4 font-mono-num font-bold text-[#005570] whitespace-nowrap">
                        {req.transferMemo}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {req.status === 'pending' ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleApproveRequest(req)}
                              className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                            >
                              ✅ Duyệt &amp; Kích hoạt
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRejectRequest(req.id)}
                              className="min-h-[34px] px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                            >
                              ❌ Từ chối
                            </button>
                          </div>
                        ) : req.status === 'approved' ? (
                          <span className="text-xs font-semibold text-emerald-700">
                            Đã duyệt &amp; kích hoạt
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-red-600">
                            Đã từ chối
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Studios Search + Filter Pills + Grouped/Flat List */}
      <div
        ref={studiosSectionRef}
        className="bg-white border border-slate-200 rounded-2xl scroll-mt-20"
      >
        {/* Header: Title + Search + Sort + View Mode Toggle */}
        <div className="p-4 border-b border-slate-200 space-y-3 bg-[#F8FAFB]/70 rounded-t-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold text-[#00445B]">
              Danh sách Studio đã đăng ký{' '}
              <span className="font-mono-num text-slate-500 font-semibold">
                ({filtered.length})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              <div className="relative flex-1 min-w-[200px] lg:w-[240px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm tên Studio, email, SĐT..."
                  className="w-full min-h-[38px] pl-9 pr-8 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-[#005570]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="relative shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as StudioSortOption)}
                  aria-label="Sắp xếp danh sách Studio"
                  className="min-h-[38px] pl-8 pr-7 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-[#005570] cursor-pointer"
                >
                  <option value="newest">Đăng ký mới nhất</option>
                  <option value="most_shows">Nhiều show nhất</option>
                  <option value="last_activity">Hoạt động gần nhất</option>
                  <option value="expiring_soon">Sắp hết hạn trước</option>
                  <option value="last_login">Đăng nhập gần nhất</option>
                  <option value="name_asc">Tên Studio (A-Z)</option>
                </select>
              </div>

              <div className="inline-flex rounded-xl border border-[#DCE5EA] bg-white p-0.5 text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuUid(null);
                    setViewMode('grouped');
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                    viewMode === 'grouped'
                      ? 'bg-[#005570] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Chia theo nhóm</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuUid(null);
                    setViewMode('flat');
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                    viewMode === 'flat'
                      ? 'bg-[#005570] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Danh sách phẳng</span>
                </button>
              </div>

              {viewMode === 'grouped' && planFilter === 'all' && groupedStudios.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleAllGroups}
                  className="min-h-[36px] px-2.5 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-[11px] font-semibold text-[#005570] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  {allGroupsExpanded ? (
                    <>
                      <ChevronsDownUp className="w-3.5 h-3.5 shrink-0" />
                      <span>Thu gọn tất cả</span>
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Mở tất cả</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Filter Pills by License Plan */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  key: 'all' as const,
                  label: 'Tất cả',
                  activeClass: 'bg-[#005570] text-white border-[#005570]',
                  idleClass: 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
                },
                {
                  key: 'lifetime' as const,
                  label: 'Gói Vĩnh Viễn',
                  activeClass: 'bg-amber-600 text-white border-amber-600',
                  idleClass: 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50',
                },
                {
                  key: 'yearly' as const,
                  label: 'Gói 1 Năm',
                  activeClass: 'bg-indigo-600 text-white border-indigo-600',
                  idleClass: 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-50',
                },
                {
                  key: 'monthly' as const,
                  label: 'Gói 1 Tháng',
                  activeClass: 'bg-emerald-600 text-white border-emerald-600',
                  idleClass: 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50',
                },
                {
                  key: 'free' as const,
                  label: 'Gói Miễn phí',
                  activeClass: 'bg-slate-700 text-white border-slate-700',
                  idleClass: 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
                },
                {
                  key: 'expiring' as const,
                  label: 'Sắp hết hạn / Hết hạn',
                  activeClass: 'bg-orange-600 text-white border-orange-600',
                  idleClass:
                    studioCounts.expiring > 0
                      ? 'bg-orange-50/70 text-orange-800 border-orange-200 hover:bg-orange-50'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
                },
                {
                  key: 'locked' as const,
                  label: 'Đã khóa',
                  activeClass: 'bg-red-600 text-white border-red-600',
                  idleClass:
                    studioCounts.locked > 0
                      ? 'bg-red-50/70 text-red-700 border-red-200 hover:bg-red-50'
                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50',
                },
                {
                  key: 'active7d' as const,
                  label: 'Đang hoạt động (7 ngày)',
                  activeClass: 'bg-teal-600 text-white border-teal-600',
                  idleClass: 'bg-teal-50/70 text-teal-800 border-teal-200 hover:bg-teal-50',
                },
                {
                  key: 'needs_care' as const,
                  label: 'Cần chăm sóc / 0 show',
                  activeClass: 'bg-amber-600 text-white border-amber-600',
                  idleClass:
                    studioCounts.needs_care > 0
                      ? 'bg-amber-50/80 text-amber-900 border-amber-300 hover:bg-amber-50'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
                },
                {
                  key: 'dormant14d' as const,
                  label: 'Ngủ đông (>14 ngày)',
                  activeClass: 'bg-slate-600 text-white border-slate-600',
                  idleClass: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100',
                },
              ]
            ).map((pill) => {
              const active = planFilter === pill.key;
              const isMetricPill =
                pill.key === 'active7d' ||
                pill.key === 'needs_care' ||
                pill.key === 'dormant14d';
              const displayCount =
                isMetricPill && !metricsLoaded ? '...' : studioCounts[pill.key];
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setPlanFilter(pill.key)}
                  className={`min-h-[32px] px-3 rounded-full border text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                    active ? pill.activeClass : pill.idleClass
                  }`}
                >
                  <span>{pill.label}</span>
                  <span className={`font-mono-num ${active ? 'opacity-95' : 'opacity-75'}`}>
                    ({displayCount})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Đang tải danh sách Studio...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {planFilter === 'locked' && !search.trim()
              ? 'Hiện chưa có tài khoản nào đang bị khóa.'
              : planFilter === 'expiring' && !search.trim()
              ? 'Không có tài khoản gói trả phí nào sắp hết hạn hoặc đã quá hạn.'
              : planFilter === 'active7d' && !search.trim()
              ? metricsLoaded
                ? 'Chưa có Studio nào hoạt động trong 7 ngày qua.'
                : 'Đang tổng hợp dữ liệu hoạt động...'
              : planFilter === 'needs_care' && !search.trim()
              ? metricsLoaded
                ? 'Hiện chưa có Studio nào cần chăm sóc hoặc 0 show.'
                : 'Đang tổng hợp dữ liệu năng suất...'
              : planFilter === 'dormant14d' && !search.trim()
              ? metricsLoaded
                ? 'Không có Studio nào ngủ đông quá 14 ngày.'
                : 'Đang tổng hợp dữ liệu hoạt động...'
              : 'Không có Studio nào phù hợp.'}
          </div>
        ) : viewMode === 'grouped' && planFilter === 'all' ? (
          <div className="divide-y divide-slate-200">
            {groupedStudios.map((group, idx) => {
              const isCollapsed = collapsedGroups[group.key];
              const isLastGroup = idx === groupedStudios.length - 1;
              const isListExpanded = Boolean(expandedLists[group.key]);
              const visibleItems = isListExpanded
                ? group.items
                : group.items.slice(0, INITIAL_VISIBLE_STUDIOS);
              const remainingCount = group.items.length - visibleItems.length;

              return (
                <div key={group.key}>
                  <button
                    type="button"
                    onClick={() => toggleGroupCollapsed(group.key)}
                    aria-expanded={!isCollapsed}
                    className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${group.headerBg} ${
                      isLastGroup && isCollapsed ? 'rounded-b-2xl' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${group.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className={`font-display font-bold text-xs tracking-wide uppercase ${group.accentText}`}>
                        {group.title}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold font-mono-num ${group.badgeClass}`}
                      >
                        {group.items.length}
                      </span>
                    </div>
                    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${group.accentText} opacity-85`}>
                      <span>{isCollapsed ? 'Mở rộng' : 'Thu gọn'}</span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                          isCollapsed ? '' : 'rotate-180'
                        }`}
                      />
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div
                      className={`divide-y divide-slate-100 border-t border-slate-100 ${
                        isLastGroup ? 'rounded-b-2xl' : ''
                      }`}
                    >
                      {visibleItems.map(renderStudioRow)}
                      {remainingCount > 0 && (
                        <div className={`px-4 py-2.5 bg-slate-50/60 text-center ${isLastGroup ? 'rounded-b-2xl' : ''}`}>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLists((prev) => ({ ...prev, [group.key]: true }))
                            }
                            className="min-h-[34px] px-4 rounded-lg border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-xs font-semibold text-[#005570] transition-colors"
                          >
                            Xem thêm {remainingCount} studio...
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-b-2xl">
            {(() => {
              const flatBucketKey = `flat:${planFilter}`;
              const isListExpanded = Boolean(expandedLists[flatBucketKey]);
              const visibleItems = isListExpanded
                ? filtered
                : filtered.slice(0, INITIAL_VISIBLE_STUDIOS);
              const remainingCount = filtered.length - visibleItems.length;
              return (
                <>
                  {visibleItems.map(renderStudioRow)}
                  {remainingCount > 0 && (
                    <div className="px-4 py-2.5 bg-slate-50/60 text-center rounded-b-2xl">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLists((prev) => ({ ...prev, [flatBucketKey]: true }))
                        }
                        className="min-h-[34px] px-4 rounded-lg border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-xs font-semibold text-[#005570] transition-colors"
                      >
                        Xem thêm {remainingCount} studio...
                      </button>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>
        </div>
      )}

      {/* TAB 2: Cài đặt hệ thống & Tiện ích */}
      {adminMainTab === 'settings' && (
        <div className="space-y-4">
          {/* Mobile horizontal pill bar */}
          <div className="lg:hidden flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {settingsNavItems.map((item) => {
              const Icon = item.icon;
              const active = settingsSection === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSettingsSection(item.key)}
                  className={`shrink-0 min-h-[38px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#005570] text-white border-[#005570] shadow-xs'
                      : 'bg-white text-slate-700 border-[#DCE5EA] hover:bg-[#F4F7F9]'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#E8C56E]' : 'text-slate-500'}`} />
                  <span>{item.shortLabel}</span>
                  {item.statusDot && (
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        item.statusDot === 'on' ? 'bg-emerald-400' : 'bg-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* 2-Column Layout: Left Nav + Right Detail Panel */}
          <div className="grid lg:grid-cols-[256px_minmax(0,1fr)] gap-5 items-start">
            {/* Desktop Left Sidebar Nav */}
            <nav
              aria-label="Danh mục cài đặt hệ thống"
              className="hidden lg:flex flex-col gap-1 bg-white border border-[#DCE5EA] rounded-2xl p-2 sticky top-20"
            >
              {settingsNavItems.map((item) => {
                const Icon = item.icon;
                const active = settingsSection === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSettingsSection(item.key)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl flex items-start gap-2.5 transition-colors ${
                      active
                        ? 'bg-[#005570] text-white shadow-xs'
                        : 'text-slate-700 hover:bg-[#F4F7F9] hover:text-[#00445B]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        active ? 'text-[#E8C56E]' : 'text-[#005570]'
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold leading-snug">
                        {item.label}
                      </span>
                      <span
                        className={`mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-mono-num ${
                          active ? 'text-white/80' : 'text-slate-500'
                        }`}
                      >
                        {item.statusDot && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              item.statusDot === 'on'
                                ? active
                                  ? 'bg-emerald-300'
                                  : 'bg-emerald-500'
                                : active
                                ? 'bg-slate-300'
                                : 'bg-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{item.subLabel}</span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right Detail Panel (renders only 1 active section) */}
            <div className="min-w-0">
              {settingsSection === 'bank' && (
                <form
                  onSubmit={handleSaveBankConfig}
                  className="bg-white border border-[#DCE5EA] rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#005570]" />
                      <h3 className="font-display font-bold text-sm text-[#00445B]">
                        Ngân hàng nhận tiền Gia hạn (ADMIN_BANK_CONFIG)
                      </h3>
                    </div>
                    {bankSavedMsg && (
                      <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        Đã lưu cấu hình thanh toán!
                      </span>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 items-end">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Ngân hàng</label>
                      <select
                        value={bankCode}
                        onChange={(e) => {
                          const code = e.target.value;
                          setBankCode(code);
                          const found = VIETQR_BANKS.find((b) => b.code === code);
                          if (found) setBankName(found.name);
                        }}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs"
                      >
                        {VIETQR_BANKS.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.shortName} ({b.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Số tài khoản Admin</label>
                      <input
                        type="text"
                        required
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Chủ tài khoản</label>
                      <input
                        type="text"
                        required
                        value={accountHolder}
                        onChange={(e) => setAccountHolder(e.target.value.toUpperCase())}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs uppercase"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingBank}
                      className="min-h-[40px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold disabled:opacity-60"
                    >
                      {savingBank ? 'Đang lưu...' : 'Lưu Ngân hàng Admin'}
                    </button>
                  </div>
                </form>
              )}

              {settingsSection === 'pricing' && (
                <form
                  onSubmit={handleSavePricingConfig}
                  className="bg-white border border-[#DCE5EA] rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Tag className="w-4 h-4 text-[#005570]" />
                      <div>
                        <h3 className="font-display font-bold text-sm text-[#00445B]">
                          Cấu hình Giá gói bản quyền
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Đồng bộ tức thì sang màn hình Nâng cấp, VietQR và hộp thoại gia hạn (không ảnh hưởng lịch sử giao dịch cũ).
                        </p>
                      </div>
                    </div>
                    {pricingConfig.updatedAt && (
                      <span className="text-[11px] font-mono-num text-slate-500">
                        Cập nhật lần cuối: {formatTimestampVN(pricingConfig.updatedAt)}
                      </span>
                    )}
                  </div>

                  <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
                    {/* Free Plan */}
                    <div className="rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] p-3.5 space-y-2.5">
                      <div className="text-xs font-bold text-[#00445B]">Gói Miễn phí</div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-600">
                          Giới hạn show / tháng
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={1000}
                          required
                          value={pFreeLimit}
                          onChange={(e) => setPFreeLimit(e.target.value)}
                          className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                        />
                      </div>
                    </div>

                    {/* Monthly Plan */}
                    <div className="rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] p-3.5 space-y-2.5">
                      <div className="text-xs font-bold text-[#00445B]">Gói 1 Tháng</div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600">Giá bán (đ)</label>
                          <MoneyInput
                            value={pMonthlyPrice}
                            onChange={setPMonthlyPrice}
                            placeholder="49 000"
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600">Số ngày</label>
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            required
                            value={pMonthlyDays}
                            onChange={(e) => setPMonthlyDays(e.target.value)}
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-500">
                          Giá gốc gạch ngang (tuỳ chọn)
                        </label>
                        <MoneyInput
                          value={pMonthlyOrig}
                          onChange={setPMonthlyOrig}
                          placeholder="0 = không hiện"
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                        />
                      </div>
                    </div>

                    {/* Yearly Plan */}
                    <div className="rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] p-3.5 space-y-2.5">
                      <div className="text-xs font-bold text-[#00445B]">Gói 1 Năm</div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600">Giá bán (đ)</label>
                          <MoneyInput
                            value={pYearlyPrice}
                            onChange={setPYearlyPrice}
                            placeholder="390 000"
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600">Số ngày</label>
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            required
                            value={pYearlyDays}
                            onChange={(e) => setPYearlyDays(e.target.value)}
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-500">
                          Giá gốc gạch ngang (tuỳ chọn)
                        </label>
                        <MoneyInput
                          value={pYearlyOrig}
                          onChange={setPYearlyOrig}
                          placeholder="0 = không hiện"
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                        />
                      </div>
                    </div>

                    {/* Lifetime Plan */}
                    <div className="rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] p-3.5 space-y-2.5">
                      <div className="text-xs font-bold text-[#00445B]">Gói Vĩnh Viễn</div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-600">Giá bán (đ)</label>
                        <MoneyInput
                          value={pLifetimePrice}
                          onChange={setPLifetimePrice}
                          placeholder="1 200 000"
                          className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-500">
                          Giá gốc gạch ngang (tuỳ chọn)
                        </label>
                        <MoneyInput
                          value={pLifetimeOrig}
                          onChange={setPLifetimeOrig}
                          placeholder="0 = không hiện"
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="submit"
                      disabled={savingPricing}
                      className="min-h-[40px] px-5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold disabled:opacity-60"
                    >
                      {savingPricing ? 'Đang lưu bảng giá...' : 'Lưu bảng giá'}
                    </button>
                    {pricingNotice && (
                      <div
                        className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                          pricingNotice.tone === 'ok'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        {pricingNotice.text}
                      </div>
                    )}
                  </div>
                </form>
              )}

              {settingsSection === 'version' && (
                <form
                  onSubmit={handleSaveAppInfoConfig}
                  className="bg-white border border-[#DCE5EA] rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Info className="w-4 h-4 text-[#005570]" />
                      <div>
                        <h3 className="font-display font-bold text-sm text-[#00445B]">
                          Phiên bản ứng dụng &amp; Thông báo cập nhật
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Phiên bản đang chạy trên máy này:{' '}
                          <strong className="font-mono-num text-[#00445B]">{APP_VERSION}</strong>. Khi số phiên bản mới nhất lớn hơn bản đang chạy, toàn bộ người dùng sẽ thấy thông báo cập nhật ở góc màn hình.
                        </p>
                      </div>
                    </div>
                    {appInfoConfig.updatedAt && (
                      <span className="text-[11px] font-mono-num text-slate-500">
                        Cập nhật lần cuối: {formatTimestampVN(appInfoConfig.updatedAt)}
                      </span>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-12 gap-3 items-start">
                    <div className="sm:col-span-3 space-y-1">
                      <label className="text-xs font-semibold text-slate-700">
                        Phiên bản mới nhất
                      </label>
                      <input
                        type="text"
                        required
                        value={vLatest}
                        onChange={(e) => setVLatest(e.target.value)}
                        placeholder="VD: v.01.13"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                      />
                    </div>
                    <div className="sm:col-span-9 space-y-1">
                      <label className="text-xs font-semibold text-slate-700">
                        Ghi chú cập nhật ngắn (tuỳ chọn)
                      </label>
                      <input
                        type="text"
                        value={vChangelog}
                        onChange={(e) => setVChangelog(e.target.value)}
                        placeholder="VD: Sửa triệt để tải/copy/chia sẻ ảnh Phiếu A5 trên iOS/Android PWA & phóng to mã VietQR"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#005570]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="submit"
                      disabled={savingAppInfo}
                      className="min-h-[40px] px-5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold disabled:opacity-60"
                    >
                      {savingAppInfo ? 'Đang lưu...' : 'Lưu phiên bản'}
                    </button>
                    {appInfoNotice && (
                      <div
                        className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                          appInfoNotice.tone === 'ok'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        {appInfoNotice.text}
                      </div>
                    )}
                  </div>
                </form>
              )}

              {settingsSection === 'telegram' && (
                <form
                  onSubmit={handleSaveTelegramConfig}
                  className="bg-white border border-[#DCE5EA] rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Send className="w-4 h-4 text-[#005570]" />
                      <h3 className="font-display font-bold text-sm text-[#00445B]">
                        📲 Thông báo tức thì về điện thoại (Telegram Admin)
                      </h3>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                        serverTelegramConfigured
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {serverTelegramConfigured
                        ? 'Đang hoạt động 24/7 (Server)'
                        : 'Chỉ bắn khi Admin mở app'}
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">
                        Telegram Bot Token
                      </label>
                      <div className="relative">
                        <input
                          type={showTgToken ? 'text' : 'password'}
                          value={tgBotToken}
                          onChange={(e) => setTgBotToken(e.target.value)}
                          placeholder="123456789:ABCdefGHIjklMNO..."
                          autoComplete="off"
                          className="w-full min-h-[40px] pl-3 pr-10 rounded-xl border border-slate-200 text-xs font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => setShowTgToken((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-[#00445B]"
                          aria-label={showTgToken ? 'Ẩn token' : 'Hiện token'}
                        >
                          {showTgToken ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">
                        Telegram Chat ID
                      </label>
                      <input
                        type="text"
                        value={tgChatId}
                        onChange={(e) => setTgChatId(e.target.value)}
                        placeholder="Ví dụ: 987654321 hoặc -100..."
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <label className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] px-3.5 py-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                      <span>Báo khi có người mới đăng ký / đăng nhập lần đầu</span>
                      <input
                        type="checkbox"
                        checked={tgNotifyNewStudio}
                        onChange={(e) => setTgNotifyNewStudio(e.target.checked)}
                        className="w-4 h-4 accent-[#005570] shrink-0"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] px-3.5 py-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                      <span>Báo khi có khách đăng ký gói / bấm đã chuyển khoản</span>
                      <input
                        type="checkbox"
                        checked={tgNotifyPayment}
                        onChange={(e) => setTgNotifyPayment(e.target.checked)}
                        className="w-4 h-4 accent-[#005570] shrink-0"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingTg}
                      className="min-h-[40px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold disabled:opacity-60"
                    >
                      {savingTg ? 'Đang lưu...' : 'Lưu cấu hình'}
                    </button>
                    <button
                      type="button"
                      disabled={
                        testingTg ||
                        (!serverTelegramConfigured && (!tgBotToken.trim() || !tgChatId.trim()))
                      }
                      onClick={handleTestTelegram}
                      className="min-h-[40px] px-4 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-[#00445B] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{testingTg ? 'Đang gửi thử...' : 'Gửi tin nhắn thử nghiệm'}</span>
                    </button>
                  </div>

                  {tgNotice && (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                        tgNotice.tone === 'ok'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {tgNotice.text}
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {serverTelegramConfigured
                      ? 'Server đã nhận diện Secrets Telegram (TELEGRAM_BOT_TOKEN / TELEGRAM_BOT và TELEGRAM_CHAT_ID / TELEGRAM_CHAT). Mọi khách mới đăng nhập hoặc gửi yêu cầu nâng cấp đều tự động bắn tin về điện thoại 24/7 ngay cả khi Admin tắt hẳn ứng dụng, và token không bao giờ lộ ra trình duyệt khách.'
                      : 'Bảo mật: Bot Token lưu tại mục Quản trị chỉ Super Admin đọc/ghi được nên không bị lộ sang trình duyệt khách. Để nhận tin Telegram 24/7 cả khi tắt hẳn app, hãy thêm TELEGRAM_BOT_TOKEN (hoặc TELEGRAM_BOT) và TELEGRAM_CHAT_ID (hoặc TELEGRAM_CHAT) vào mục Secrets rồi khởi động lại server.'}
                  </p>
                </form>
              )}

              {settingsSection === 'utilities' && (
                <div className="bg-white border border-[#DCE5EA] rounded-2xl p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#F4F7F9] border border-[#DCE5EA] flex items-center justify-center shrink-0">
                      <Wrench className="w-5 h-5 text-[#005570]" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="font-display font-bold text-sm text-[#00445B]">
                        Tiện ích &amp; Dữ liệu quản trị
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Khu vực này được thiết kế sẵn để mở rộng các công cụ quản trị hệ thống về sau như sao lưu tổng hợp, báo cáo doanh thu định kỳ, hoặc thao tác hàng loạt cho danh sách Studio.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] p-4 space-y-1.5">
                    <div className="text-xs font-bold text-[#00445B]">
                      Sao lưu &amp; Nhập dữ liệu JSON theo từng Studio
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Hiện tại, công cụ xuất/nhập file sao lưu JSON được đặt riêng trong mục{' '}
                      <strong className="text-[#00445B]">Cài đặt Studio</strong> (menu góc trái) để từng Studio chủ động sao lưu và khôi phục dữ liệu show, gói chụp và thu chi của mình.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Direct Plan & Expiry Adjustment Modal */}
      {editingStudio && (
        <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs overflow-y-auto p-4 flex items-center justify-center">
          <div className="w-full max-w-lg bg-white border border-[#DCE5EA] rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/15 bg-gradient-to-r from-[#00445B] to-[#005570] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base text-white">
                  Điều chỉnh gói &amp; Hạn sử dụng
                </h3>
                <p className="text-xs text-[#E8C56E] truncate">
                  {editingStudio.studioName} · {editingStudio.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudio(null)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-white/80 hover:bg-white/15 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDirectLicense} className="p-5 space-y-5">
              {/* Current status summary */}
              {(() => {
                const cur = evaluateLicense(editingStudio);
                return (
                  <div className="rounded-xl bg-[#F4F7F9] border border-[#DCE5EA] px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-600">
                      Hiện tại: <strong className="text-[#00445B]">{cur.label}</strong>
                    </span>
                    {!cur.isFree && cur.expiresDateStr && (
                      <span className="font-mono-num text-slate-600">
                        HSD cũ: <strong>{cur.expiresDateStr}</strong>
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* Direct Plan Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  1. Chọn trực tiếp gói bản quyền (ghi đè)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      id: 'free' as const,
                      label: 'Miễn phí',
                      sub: `${pricingConfig.freeShowLimit} show / tháng`,
                    },
                    {
                      id: 'monthly' as const,
                      label: 'Gói 1 Tháng',
                      sub: `${formatVN(pricingConfig.monthlyPrice)} đ · ${pricingConfig.monthlyDays} ngày`,
                    },
                    {
                      id: 'yearly' as const,
                      label: 'Gói 1 Năm',
                      sub: `${formatVN(pricingConfig.yearlyPrice)} đ · ${pricingConfig.yearlyDays} ngày`,
                    },
                    {
                      id: 'lifetime' as const,
                      label: 'Gói Vĩnh Viễn',
                      sub: `${formatVN(pricingConfig.lifetimePrice)} đ`,
                    },
                  ].map((opt) => {
                    const active = editPlan === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setEditPlan(opt.id);
                          setEditLicenseMsg(null);
                        }}
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          active
                            ? 'border-[#005570] bg-[#005570] text-white'
                            : 'border-[#DCE5EA] bg-white text-[#0C2330] hover:bg-[#F4F7F9]'
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.label}</div>
                        <div
                          className={`text-[11px] font-mono-num ${
                            active ? 'text-[#E8C56E]' : 'text-slate-500'
                          }`}
                        >
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Expiry Date / Days Controls for timed plans */}
              {(editPlan === 'monthly' || editPlan === 'yearly') && (
                <div className="space-y-3">
                  <label className="block text-xs font-bold text-slate-800">
                    2. Đặt ngày hết hạn cụ thể (KHÔNG tự động cộng dồn)
                  </label>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-slate-600">
                        Chọn ngày hết hạn (dd/mm/yyyy)
                      </span>
                      <input
                        type="date"
                        required
                        value={editExpiryDate}
                        onChange={(e) => handleEditDateChange(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                      />
                      {editExpiryDate && (
                        <div className="text-[11px] font-mono-num text-[#005570] font-semibold">
                          → {formatDateInputVN(editExpiryDate)} (còn {diffDaysFromToday(editExpiryDate)} ngày)
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-slate-600">
                        Hoặc nhập số ngày tính từ hôm nay
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={editDaysInput}
                        onChange={(e) => handleEditDaysChange(e.target.value)}
                        placeholder="VD: 30 hoặc 365"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num focus:outline-none focus:border-[#005570]"
                      />
                    </div>
                  </div>

                  {/* Overwrite quick buttons */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOverwriteDaysFromToday(
                          Math.max(1, Number(pricingConfig.monthlyDays) || 30),
                          'monthly'
                        )
                      }
                      className="min-h-[36px] px-3 rounded-lg border border-[#005570]/30 bg-[#EAF2F5] hover:bg-[#DCE9EE] text-xs font-semibold text-[#00445B]"
                    >
                      Đặt {pricingConfig.monthlyDays} ngày từ hôm nay
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setOverwriteDaysFromToday(
                          Math.max(1, Number(pricingConfig.yearlyDays) || 365),
                          'yearly'
                        )
                      }
                      className="min-h-[36px] px-3 rounded-lg border border-[#005570]/30 bg-[#EAF2F5] hover:bg-[#DCE9EE] text-xs font-semibold text-[#00445B]"
                    >
                      Đặt {pricingConfig.yearlyDays === 365 ? '1 năm' : `${pricingConfig.yearlyDays} ngày`} từ hôm nay
                    </button>
                  </div>
                </div>
              )}

              {editPlan === 'free' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  Chuyển trực tiếp về <strong>Gói Miễn phí</strong> (giới hạn{' '}
                  {pricingConfig.freeShowLimit} show / tháng).
                </div>
              )}

              {editPlan === 'lifetime' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  Kích hoạt trực tiếp <strong>Gói Vĩnh Viễn</strong> không giới hạn thời gian và số lượng show.
                </div>
              )}

              {/* Clearly separated additive section */}
              <div className="pt-3 border-t border-dashed border-slate-200 space-y-2">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Cộng thêm vào hạn cũ (không ghi đè)
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={savingEditLicense}
                    onClick={() => handleAdditiveInModal('add_30d')}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    +{pricingConfig.monthlyDays} ngày vào hạn cũ (
                    {formatCompactPriceK(pricingConfig.monthlyPrice)})
                  </button>
                  <button
                    type="button"
                    disabled={savingEditLicense}
                    onClick={() => handleAdditiveInModal('add_1y')}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    +
                    {pricingConfig.yearlyDays === 365
                      ? '1 năm'
                      : `${pricingConfig.yearlyDays} ngày`}{' '}
                    vào hạn cũ ({formatCompactPriceK(pricingConfig.yearlyPrice)})
                  </button>
                </div>
              </div>

              {editLicenseMsg && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
                  {editLicenseMsg}
                </div>
              )}

              <div className="pt-2 border-t border-[#DCE5EA] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingStudio(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={savingEditLicense}
                  className="min-h-[42px] px-5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-bold disabled:opacity-60"
                >
                  {savingEditLicense ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Reset Selected Service Categories */}
      {resetCatStudio && (
        <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs p-4 flex items-center justify-center">
          <div className="w-full max-w-md bg-white border border-[#DCE5EA] rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-base text-[#00445B]">
              Đặt lại lĩnh vực dịch vụ đã chọn?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Thao tác này sẽ xóa lựa chọn lĩnh vực hiện tại của{' '}
              <strong>{resetCatStudio.studioName}</strong> ({resetCatStudio.email}) để khách tự chọn lại từ đầu (1/4 với Gói Miễn phí hoặc 2/4 với Gói 1 Tháng). Toàn bộ Show đã lưu và Sổ Thu Chi sẽ <strong>không bị ảnh hưởng</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={resettingCat}
                onClick={() => setResetCatStudio(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={resettingCat}
                onClick={handleConfirmResetStudioCategories}
                className="min-h-[40px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-bold disabled:opacity-60"
              >
                {resettingCat ? 'Đang đặt lại...' : 'Xác nhận đặt lại'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Reset Customer Packages to 6 Sample Packages */}
      {resetPkgStudio && (
        <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs p-4 flex items-center justify-center">
          <div className="w-full max-w-md bg-white border border-[#DCE5EA] rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-base text-[#00445B]">
              Đặt lại 6 gói mẫu cho khách hàng?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Thao tác này sẽ thay thế danh sách gói của{' '}
              <strong>{resetPkgStudio.studioName}</strong> ({resetPkgStudio.email}) bằng bộ{' '}
              <strong>6 gói mẫu gợi ý cơ bản</strong> (2 Chụp ảnh, 2 Quay phim, 2 Combo). Toàn bộ
              Show đã lưu và Sổ Thu Chi của khách hàng sẽ <strong>không bị ảnh hưởng</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={resettingPkg}
                onClick={() => setResetPkgStudio(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={resettingPkg}
                onClick={handleConfirmResetStudioPackages}
                className="min-h-[40px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-bold disabled:opacity-60"
              >
                {resettingPkg ? 'Đang đặt lại...' : 'Xác nhận đặt lại'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Lock / Unlock Studio Account Modal */}
      {confirmLockStudio && (
        <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs p-4 flex items-center justify-center">
          <div className="w-full max-w-md bg-white border border-[#DCE5EA] rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-base text-[#00445B]">
              {confirmLockStudio.isLocked
                ? 'Mở khóa tài khoản Studio?'
                : 'Khóa tài khoản Studio?'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmLockStudio.isLocked ? (
                <>
                  Bạn có chắc muốn mở khóa cho{' '}
                  <strong>{confirmLockStudio.studioName}</strong> ({confirmLockStudio.email})?
                  Studio sẽ có thể truy cập và sử dụng lại ứng dụng bình thường theo đúng gói hiện tại.
                </>
              ) : (
                <>
                  Bạn có chắc muốn khóa tài khoản{' '}
                  <strong>{confirmLockStudio.studioName}</strong> ({confirmLockStudio.email})?
                  Khách hàng sẽ tạm thời bị chặn thao tác cho đến khi được mở khóa lại, dữ liệu cũ vẫn được giữ nguyên.
                </>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busyUid === confirmLockStudio.uid}
                onClick={() => setConfirmLockStudio(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busyUid === confirmLockStudio.uid}
                onClick={handleConfirmToggleLock}
                className={`min-h-[40px] px-4 rounded-xl text-white text-xs font-bold disabled:opacity-60 ${
                  confirmLockStudio.isLocked
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {busyUid === confirmLockStudio.uid
                  ? 'Đang xử lý...'
                  : confirmLockStudio.isLocked
                  ? 'Xác nhận mở khóa'
                  : 'Xác nhận khóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
