import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Calendar,
  Camera,
  CreditCard,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Package,
  RefreshCw,
  Settings,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { AdminTab } from './components/AdminTab';
import { AuthScreen } from './components/AuthScreen';
import { BrandEmblem } from './components/BrandEmblem';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewTab } from './components/OverviewTab';
import { PackagesTab } from './components/PackagesTab';
import { PaywallScreen } from './components/PaywallScreen';
import { OfflineIndicator, PWAInstallButton } from './components/PWAWidgets';
import { ReminderBell } from './components/ReminderBell';
import {
  A5SlipModal,
  CompleteShowModal,
  CrewDispatchModal,
  ShowFormModal,
} from './components/ShowModals';
import { ShowsTab } from './components/ShowsTab';
import { StudioSettingsModal } from './components/StudioSettingsModal';
import { TransactionsTab } from './components/TransactionsTab';
import {
  ADMIN_BANK_CONFIG,
  ADMIN_EMAIL,
  APP_VERSION,
  DEFAULT_APP_INFO_CONFIG,
  DEFAULT_BRAND_NAME,
  DEFAULT_PRICING_CONFIG,
} from './constants/packages';
import {
  auth,
  connectGoogleCalendarOAuth,
  getCachedCalendarToken,
  logoutAccount,
} from './lib/firebase';
import {
  completeShowInFirestore,
  deletePackageInFirestore,
  deleteShowInFirestore,
  deleteTransactionInFirestore,
  ensureStudioAccountAndSeed,
  fetchAdminTelegramConfig,
  fetchAllPaymentRequestsForAdmin,
  fetchAllStudiosForAdmin,
  fetchStudioBundle,
  importLegacyJsonToFirestore,
  markShowDeliveredInFirestore,
  savePackageInFirestore,
  saveShowInFirestore,
  saveStudioSettingsInFirestore,
  saveTransactionsBatchInFirestore,
  seedCustomerSamplePackagesForStudio,
  seedDefaultPackagesForStudio,
  subscribeAllPaymentRequestsForAdmin,
  subscribeAllStudiosForAdmin,
  subscribeAppInfoConfig,
  subscribePricingConfig,
  saveAdminAppInfoConfig,
  saveAdminNotificationsState,
  subscribeAdminNotificationsState,
  updateShowCalendarEventIdsInFirestore,
  updateStudioSelectedServiceCategories,
  type AdminNotificationsStateData,
  type BatchTransactionInput,
  type ImportLegacyProgress,
  type LegacyJsonPayload,
  type SaveShowInput,
} from './lib/firestoreService';
import {
  GoogleCalendarAuthError,
  deleteCalendarEvents,
  getShowCalendarEventIds,
  listGoogleCalendarEvents,
  syncShowToGoogleCalendar,
} from './lib/googleCalendar';
import {
  checkAndDispatchTomorrowNotifications,
  showSWNotification,
} from './lib/notifications';
import { exportScreenToPng } from './lib/exportPng';
import {
  buildNewStudioTelegramMessage,
  buildPaymentRequestTelegramMessage,
  checkServerTelegramStatus,
  dispatchAdminTelegramIfEnabled,
  hasSentTelegramKey,
  markTelegramKeySent,
} from './lib/telegram';
import {
  compareAppVersions,
  countShowsInMonth,
  evaluateLicense,
  forceReloadLatestAppVersion,
  getSelectedServiceCategories,
  getStudioFeatureAccess,
  isSuperAdminUser,
  todayISO,
} from './lib/utils';
import type {
  AppInfoConfig,
  BillingConfig,
  GoogleCalEvent,
  PackageRecord,
  PaymentRequest,
  PricingConfig,
  ServiceCategory,
  ShowMode,
  ShowRecord,
  StudioAccount,
  StudioSettings,
  TelegramNotifyConfig,
  TransactionRecord,
} from './types';

const DEFAULT_TELEGRAM_CONFIG: TelegramNotifyConfig = {
  botToken: '',
  chatId: '',
  notifyNewStudio: true,
  notifyPaymentRequest: true,
};

function getAdminNotifStorageKey(uid: string): string {
  return `admin_notifications_state_v2_${uid}`;
}

function getLegacySeenStudioStorageKey(uid: string): string {
  return `admin_seen_studios_v1_${uid}`;
}

function makeDefaultAdminNotifState(): AdminNotificationsStateData {
  return {
    seenUserIds: [],
    seenPaymentIds: [],
    seenAllUsersBeforeMs: Date.now() - 24 * 60 * 60 * 1000,
    seenAllPaymentsBeforeMs: 0,
  };
}

function loadCachedAdminNotifState(uid: string): AdminNotificationsStateData {
  const fallback = makeDefaultAdminNotifState();
  try {
    const raw = window.localStorage.getItem(getAdminNotifStorageKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AdminNotificationsStateData>;
      return {
        seenUserIds: Array.isArray(parsed.seenUserIds)
          ? Array.from(new Set(parsed.seenUserIds.map(String).filter(Boolean))).slice(-1000)
          : [],
        seenPaymentIds: Array.isArray(parsed.seenPaymentIds)
          ? Array.from(new Set(parsed.seenPaymentIds.map(String).filter(Boolean))).slice(-1000)
          : [],
        seenAllUsersBeforeMs:
          typeof parsed.seenAllUsersBeforeMs === 'number' &&
          Number.isFinite(parsed.seenAllUsersBeforeMs)
            ? Math.max(0, parsed.seenAllUsersBeforeMs)
            : fallback.seenAllUsersBeforeMs,
        seenAllPaymentsBeforeMs:
          typeof parsed.seenAllPaymentsBeforeMs === 'number' &&
          Number.isFinite(parsed.seenAllPaymentsBeforeMs)
            ? Math.max(0, parsed.seenAllPaymentsBeforeMs)
            : 0,
      };
    }

    // Seamless one-time migration from legacy localStorage key if present
    const legacyRaw = window.localStorage.getItem(getLegacySeenStudioStorageKey(uid));
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as { cutoffMs?: number; seenUids?: string[] };
      return {
        seenUserIds: Array.isArray(legacy.seenUids)
          ? Array.from(new Set(legacy.seenUids.map(String).filter(Boolean))).slice(-1000)
          : [],
        seenPaymentIds: [],
        seenAllUsersBeforeMs:
          typeof legacy.cutoffMs === 'number' && Number.isFinite(legacy.cutoffMs)
            ? Math.max(0, legacy.cutoffMs)
            : fallback.seenAllUsersBeforeMs,
        seenAllPaymentsBeforeMs: 0,
      };
    }
  } catch {
    // Ignore storage read error
  }
  return fallback;
}

function saveCachedAdminNotifState(uid: string, state: AdminNotificationsStateData): void {
  try {
    window.localStorage.setItem(
      getAdminNotifStorageKey(uid),
      JSON.stringify({
        seenUserIds: Array.from(new Set(state.seenUserIds)).slice(-1000),
        seenPaymentIds: Array.from(new Set(state.seenPaymentIds)).slice(-1000),
        seenAllUsersBeforeMs: Math.max(0, state.seenAllUsersBeforeMs || 0),
        seenAllPaymentsBeforeMs: Math.max(0, state.seenAllPaymentsBeforeMs || 0),
      })
    );
  } catch {
    // Ignore storage write error
  }
}

type ActiveTab = 'overview' | 'shows' | 'transactions' | 'packages' | 'admin';

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const registeredProfileRef = useRef<{ studioName: string; phone: string } | null>(null);

  const [loadingBundle, setLoadingBundle] = useState(false);
  const [account, setAccount] = useState<StudioAccount | null>(null);
  const [settings, setSettings] = useState<StudioSettings>({
    brandName: DEFAULT_BRAND_NAME,
    phone: '',
    bankCode: '',
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    defaultCalendarId: 'primary',
    autoSyncGoogleCalendar: true,
    logoUrl: '',
  });
  const [billingConfig, setBillingConfig] = useState<BillingConfig>(ADMIN_BANK_CONFIG);
  const [pricingConfig, setPricingConfig] = useState<PricingConfig>(DEFAULT_PRICING_CONFIG);
  const [appInfoConfig, setAppInfoConfig] = useState<AppInfoConfig>(DEFAULT_APP_INFO_CONFIG);
  const [appInfoLoaded, setAppInfoLoaded] = useState(false);
  const syncedAppVersionRef = useRef(false);
  const [reloadingUpdate, setReloadingUpdate] = useState(false);
  const [shows, setShows] = useState<ShowRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [packages, setPackages] = useState<PackageRecord[]>([]);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modals
  const [showFormState, setShowFormState] = useState<{
    open: boolean;
    show: ShowRecord | null;
    mode: ShowMode;
    prefill: Partial<SaveShowInput> | null;
  }>({ open: false, show: null, mode: 'wedding', prefill: null });
  const [completingShow, setCompletingShow] = useState<ShowRecord | null>(null);
  const [crewDispatchShow, setCrewDispatchShow] = useState<ShowRecord | null>(null);
  const [a5Show, setA5Show] = useState<ShowRecord | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [upgradeModalState, setUpgradeModalState] = useState<{
    open: boolean;
    notice: string | null;
    suggestedPlan?: 'monthly' | 'yearly' | 'lifetime';
  }>({ open: false, notice: null, suggestedPlan: 'yearly' });
  const [featureGatePrompt, setFeatureGatePrompt] = useState<{
    notice: string;
    suggestedPlan: 'monthly' | 'yearly';
  } | null>(null);

  // Optional Google Calendar state
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendarSyncing, setCalendarSyncing] = useState(false);
  const [calendarEvents, setCalendarEvents] = useState<GoogleCalEvent[]>([]);
  const [adminStudios, setAdminStudios] = useState<StudioAccount[]>([]);
  const [adminPaymentRequests, setAdminPaymentRequests] = useState<PaymentRequest[]>([]);
  const [adminDataLoading, setAdminDataLoading] = useState(false);
  const [telegramConfig, setTelegramConfig] = useState<TelegramNotifyConfig>(
    DEFAULT_TELEGRAM_CONFIG
  );
  const telegramConfigRef = useRef<TelegramNotifyConfig>(DEFAULT_TELEGRAM_CONFIG);
  const [serverTelegramConfigured, setServerTelegramConfigured] = useState(false);
  const serverTelegramConfiguredRef = useRef(false);
  const [adminNotifState, setAdminNotifState] = useState<AdminNotificationsStateData>(
    makeDefaultAdminNotifState
  );
  const adminNotifStateRef = useRef<AdminNotificationsStateData>(makeDefaultAdminNotifState());
  const [liveNewStudioUids, setLiveNewStudioUids] = useState<string[]>([]);
  const [livePendingReqIds, setLivePendingReqIds] = useState<string[]>([]);
  const [adminFocusSection, setAdminFocusSection] = useState<'none' | 'requests' | 'studios'>(
    'none'
  );
  const studiosInitRef = useRef(false);
  const reqsInitRef = useRef(false);
  const knownStudioUidsRef = useRef<Set<string>>(new Set());
  const knownPendingReqIdsRef = useRef<Set<string>>(new Set());
  const [reminderTarget, setReminderTarget] = useState<'none' | 'desktop' | 'mobile'>('none');
  const [permissionVersion, setPermissionVersion] = useState(0);
  const [exportingPng, setExportingPng] = useState(false);
  const mainContentRef = useRef<HTMLElement | null>(null);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const loadStudioData = useCallback(async (uid: string) => {
    const bundle = await fetchStudioBundle(uid);
    setAccount(bundle.account);
    setSettings(bundle.settings);
    setBillingConfig(bundle.billingConfig);
    setShows(bundle.shows);
    setTransactions(bundle.transactions);
    setPackages(bundle.packages);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        setAccount(null);
        setShows([]);
        setTransactions([]);
        setPackages([]);
        setCalendarConnected(false);
        setCalendarEvents([]);
        setAuthReady(true);
        return;
      }

      setLoadingBundle(true);
      try {
        const extra = registeredProfileRef.current || undefined;
        registeredProfileRef.current = null;
        await ensureStudioAccountAndSeed(firebaseUser, extra);
        await loadStudioData(firebaseUser.uid);
      } finally {
        setLoadingBundle(false);
        setAuthReady(true);
      }
    });

    return unsub;
  }, [loadStudioData]);

  // Lắng nghe realtime cấu hình giá bản quyền & phiên bản ứng dụng (công khai, dùng cả trước khi đăng nhập)
  useEffect(() => {
    const unsubPricing = subscribePricingConfig((cfg) => {
      setPricingConfig(cfg);
    });
    const unsubAppInfo = subscribeAppInfoConfig((cfg) => {
      setAppInfoConfig(cfg);
      setAppInfoLoaded(true);
    });
    return () => {
      unsubPricing();
      unsubAppInfo();
    };
  }, []);

  const hasAppUpdate = compareAppVersions(APP_VERSION, appInfoConfig.latestVersion) < 0;

  const handleForceUpdateApp = async () => {
    if (reloadingUpdate) return;
    setReloadingUpdate(true);
    await forceReloadLatestAppVersion();
  };

  const renderUpdateBanner = () => {
    if (!hasAppUpdate) return null;
    return (
      <button
        type="button"
        data-export-ignore="true"
        disabled={reloadingUpdate}
        onClick={handleForceUpdateApp}
        className="fixed bottom-20 lg:bottom-5 left-4 z-50 max-w-[calc(100vw-2rem)] sm:max-w-sm rounded-xl bg-sky-600 hover:bg-sky-700 border border-sky-400/50 text-white px-4 py-2.5 text-left shadow-xl transition-colors flex items-start gap-2.5"
      >
        <RefreshCw
          className={`w-4 h-4 shrink-0 mt-0.5 text-sky-100 ${
            reloadingUpdate ? 'animate-spin' : ''
          }`}
        />
        <span className="space-y-0.5 min-w-0">
          <span className="block text-xs font-bold leading-snug">
            Đã có phiên bản mới [{appInfoConfig.latestVersion}] — Bấm để cập nhật ngay
          </span>
          {appInfoConfig.changelog && (
            <span className="block text-[11px] text-sky-100/95 truncate">
              {appInfoConfig.changelog}
            </span>
          )}
        </span>
      </button>
    );
  };

  const isAdmin = isSuperAdminUser(user?.email, user?.emailVerified);

  // Guarded one-shot sync: when Super Admin runs a newer APP_VERSION than system_config/app_info, update Firestore once
  useEffect(() => {
    if (!user || !isAdmin || !appInfoLoaded || syncedAppVersionRef.current) return;
    if (compareAppVersions(appInfoConfig.latestVersion, APP_VERSION) < 0) {
      syncedAppVersionRef.current = true;
      void saveAdminAppInfoConfig({
        latestVersion: APP_VERSION,
        changelog:
          appInfoConfig.changelog ||
          'Sửa triệt để tải/copy/chia sẻ ảnh Phiếu A5 trên iOS/Android PWA & phóng to mã VietQR sắc nét',
      }).catch(() => {
        syncedAppVersionRef.current = false;
      });
    }
  }, [user, isAdmin, appInfoLoaded, appInfoConfig.latestVersion, appInfoConfig.changelog]);

  useEffect(() => {
    telegramConfigRef.current = telegramConfig;
  }, [telegramConfig]);

  useEffect(() => {
    adminNotifStateRef.current = adminNotifState;
  }, [adminNotifState]);

  useEffect(() => {
    if (!user || !isAdmin) {
      setAdminStudios([]);
      setAdminPaymentRequests([]);
      setAdminDataLoading(false);
      setTelegramConfig(DEFAULT_TELEGRAM_CONFIG);
      telegramConfigRef.current = DEFAULT_TELEGRAM_CONFIG;
      setServerTelegramConfigured(false);
      serverTelegramConfiguredRef.current = false;
      setLiveNewStudioUids([]);
      setLivePendingReqIds([]);
      studiosInitRef.current = false;
      reqsInitRef.current = false;
      knownStudioUidsRef.current = new Set();
      knownPendingReqIdsRef.current = new Set();
      return;
    }

    let cancelled = false;
    let studiosLoaded = false;
    let reqsLoaded = false;
    const markLoadedIfReady = () => {
      if (!cancelled && studiosLoaded && reqsLoaded) {
        setAdminDataLoading(false);
      }
    };

    const cached = loadCachedAdminNotifState(user.uid);
    setAdminNotifState(cached);
    adminNotifStateRef.current = cached;
    setLiveNewStudioUids([]);
    setLivePendingReqIds([]);
    studiosInitRef.current = false;
    reqsInitRef.current = false;
    knownStudioUidsRef.current = new Set();
    knownPendingReqIdsRef.current = new Set();
    setAdminDataLoading(true);

    // Sync persistent seen state across devices from Firestore (anonymous IDs + timestamps only)
    const unsubNotifState = subscribeAdminNotificationsState((remoteState) => {
      if (cancelled || !remoteState) return;
      setAdminNotifState(remoteState);
      adminNotifStateRef.current = remoteState;
      saveCachedAdminNotifState(user.uid, remoteState);
    });

    void fetchAdminTelegramConfig().then((cfg) => {
      if (!cancelled) {
        setTelegramConfig(cfg);
        telegramConfigRef.current = cfg;
      }
    });

    void checkServerTelegramStatus(user).then((configured) => {
      if (!cancelled) {
        setServerTelegramConfigured(configured);
        serverTelegramConfiguredRef.current = configured;
      }
    });

    const unsubStudios = subscribeAllStudiosForAdmin(
      (list) => {
        if (cancelled) return;
        const stateSnapshot = adminNotifStateRef.current;
        const seenUserSet = new Set(stateSnapshot.seenUserIds);

        const newlyArrived = studiosInitRef.current
          ? list.filter((s) => {
              if (s.uid === user.uid) return false;
              if (knownStudioUidsRef.current.has(s.uid)) return false;
              if (seenUserSet.has(s.uid)) return false;
              const createdMs = s.createdAt?.toMillis ? s.createdAt.toMillis() : 0;
              if (createdMs > 0 && createdMs <= stateSnapshot.seenAllUsersBeforeMs) {
                return false;
              }
              return true;
            })
          : [];

        knownStudioUidsRef.current = new Set(list.map((s) => s.uid));
        studiosInitRef.current = true;
        setAdminStudios(list);
        studiosLoaded = true;
        markLoadedIfReady();

        if (newlyArrived.length > 0) {
          setLiveNewStudioUids((prev) =>
            Array.from(new Set([...prev, ...newlyArrived.map((s) => s.uid)]))
          );
          for (const studio of newlyArrived) {
            const eventKey = `studio:${studio.uid}`;
            if (hasSentTelegramKey(eventKey)) continue;
            const label = studio.studioName || studio.email || 'Studio mới';
            notify(`🆕 Tài khoản mới vừa đăng nhập: ${label}`);
            void showSWNotification(
              '🆕 Khách mới đăng nhập Studio Wedding Pro',
              `${label}${studio.email ? ` (${studio.email})` : ''}`,
              `admin-new-studio-${studio.uid}`
            );
            if (!serverTelegramConfiguredRef.current) {
              void dispatchAdminTelegramIfEnabled(
                telegramConfigRef.current,
                eventKey,
                'new_studio',
                buildNewStudioTelegramMessage(studio)
              );
            } else {
              markTelegramKeySent(eventKey);
            }
          }
        }
      },
      () => {
        studiosLoaded = true;
        markLoadedIfReady();
      }
    );

    const unsubRequests = subscribeAllPaymentRequestsForAdmin(
      (list) => {
        if (cancelled) return;
        const stateSnapshot = adminNotifStateRef.current;
        const seenPaymentSet = new Set(stateSnapshot.seenPaymentIds);
        const pendingList = list.filter((r) => r.status === 'pending');

        const newlyArrived = reqsInitRef.current
          ? pendingList.filter((r) => {
              if (knownPendingReqIdsRef.current.has(r.id)) return false;
              if (seenPaymentSet.has(r.id)) return false;
              const createdMs = r.createdAt?.toMillis ? r.createdAt.toMillis() : 0;
              if (createdMs > 0 && createdMs <= stateSnapshot.seenAllPaymentsBeforeMs) {
                return false;
              }
              return true;
            })
          : [];

        knownPendingReqIdsRef.current = new Set(pendingList.map((r) => r.id));
        reqsInitRef.current = true;
        setAdminPaymentRequests(list);
        reqsLoaded = true;
        markLoadedIfReady();

        if (newlyArrived.length > 0) {
          setLivePendingReqIds((prev) =>
            Array.from(new Set([...prev, ...newlyArrived.map((r) => r.id)]))
          );
          for (const req of newlyArrived) {
            const eventKey = `req:${req.id}`;
            if (hasSentTelegramKey(eventKey)) continue;
            notify(`💰 Yêu cầu nâng cấp gói mới từ ${req.studioName || req.email}`);
            void showSWNotification(
              '💰 Yêu cầu nâng cấp gói mới',
              `${req.studioName || 'Studio'} - ${req.planName} (${req.transferMemo})`,
              `admin-payreq-${req.id}`
            );
            if (!serverTelegramConfiguredRef.current) {
              void dispatchAdminTelegramIfEnabled(
                telegramConfigRef.current,
                eventKey,
                'payment_request',
                buildPaymentRequestTelegramMessage(req)
              );
            } else {
              markTelegramKeySent(eventKey);
            }
          }
        }
      },
      () => {
        reqsLoaded = true;
        markLoadedIfReady();
      }
    );

    return () => {
      cancelled = true;
      unsubNotifState();
      unsubStudios();
      unsubRequests();
    };
  }, [user, isAdmin, notify]);

  const unseenPendingRequests = useMemo(() => {
    if (!user || !isAdmin) return [];
    const seenPaymentSet = new Set(adminNotifState.seenPaymentIds);
    const liveReqSet = new Set(livePendingReqIds);
    return adminPaymentRequests.filter((r) => {
      if (r.status !== 'pending') return false;
      if (seenPaymentSet.has(r.id)) return false;
      if (liveReqSet.has(r.id)) return true;
      const createdMs = r.createdAt?.toMillis ? r.createdAt.toMillis() : 0;
      return createdMs > adminNotifState.seenAllPaymentsBeforeMs;
    });
  }, [user, isAdmin, adminPaymentRequests, adminNotifState, livePendingReqIds]);

  const unseenNewStudios = useMemo(() => {
    if (!user || !isAdmin) return [];
    const seenUserSet = new Set(adminNotifState.seenUserIds);
    const liveSet = new Set(liveNewStudioUids);
    return adminStudios.filter((s) => {
      if (s.uid === user.uid) return false;
      if (seenUserSet.has(s.uid)) return false;
      if (liveSet.has(s.uid)) return true;
      const createdMs = s.createdAt?.toMillis ? s.createdAt.toMillis() : 0;
      return createdMs > adminNotifState.seenAllUsersBeforeMs;
    });
  }, [user, isAdmin, adminStudios, adminNotifState, liveNewStudioUids]);

  const unseenStudioUids = useMemo(
    () => new Set(unseenNewStudios.map((s) => s.uid)),
    [unseenNewStudios]
  );

  const adminBadgeCount = isAdmin
    ? unseenPendingRequests.length + unseenNewStudios.length
    : 0;

  const commitAdminNotifState = useCallback(
    (updater: (prev: AdminNotificationsStateData) => AdminNotificationsStateData) => {
      if (!user || !isAdmin) return;
      const prev = adminNotifStateRef.current;
      const next = updater(prev);
      adminNotifStateRef.current = next;
      setAdminNotifState(next);
      saveCachedAdminNotifState(user.uid, next);
      void saveAdminNotificationsState(next);
    },
    [user, isAdmin]
  );

  const handleMarkStudioSeen = useCallback(
    (uid: string) => {
      markTelegramKeySent(`studio:${uid}`);
      setLiveNewStudioUids((prev) => prev.filter((id) => id !== uid));
      commitAdminNotifState((prev) => {
        if (prev.seenUserIds.includes(uid)) return prev;
        return {
          ...prev,
          seenUserIds: [...prev.seenUserIds, uid].slice(-1000),
        };
      });
    },
    [commitAdminNotifState]
  );

  const handleMarkAllStudiosSeen = useCallback(() => {
    if (!user) return;
    const allStudioUids = adminStudios
      .filter((s) => s.uid !== user.uid)
      .map((s) => s.uid);
    allStudioUids.forEach((uid) => markTelegramKeySent(`studio:${uid}`));
    setLiveNewStudioUids([]);
    const nowMs = Date.now();
    commitAdminNotifState((prev) => ({
      ...prev,
      seenUserIds: Array.from(new Set([...prev.seenUserIds, ...allStudioUids])).slice(-1000),
      seenAllUsersBeforeMs: Math.max(prev.seenAllUsersBeforeMs, nowMs),
    }));
  }, [user, adminStudios, commitAdminNotifState]);

  const handleMarkPaymentSeen = useCallback(
    (reqId: string) => {
      markTelegramKeySent(`req:${reqId}`);
      setLivePendingReqIds((prev) => prev.filter((id) => id !== reqId));
      commitAdminNotifState((prev) => {
        if (prev.seenPaymentIds.includes(reqId)) return prev;
        return {
          ...prev,
          seenPaymentIds: [...prev.seenPaymentIds, reqId].slice(-1000),
        };
      });
    },
    [commitAdminNotifState]
  );

  const handleMarkAllPaymentsSeen = useCallback(() => {
    const allReqIds = adminPaymentRequests.map((r) => r.id);
    allReqIds.forEach((id) => markTelegramKeySent(`req:${id}`));
    setLivePendingReqIds([]);
    const nowMs = Date.now();
    commitAdminNotifState((prev) => ({
      ...prev,
      seenPaymentIds: Array.from(new Set([...prev.seenPaymentIds, ...allReqIds])).slice(-1000),
      seenAllPaymentsBeforeMs: Math.max(prev.seenAllPaymentsBeforeMs, nowMs),
    }));
  }, [adminPaymentRequests, commitAdminNotifState]);

  const handleNavigateToAdmin = useCallback((section: 'requests' | 'studios') => {
    setActiveTab('admin');
    setAdminFocusSection(section);
  }, []);

  const handleRefreshAdminData = useCallback(async () => {
    if (!isAdmin) return;
    const [nextStudios, nextRequests, nextTgConfig] = await Promise.all([
      fetchAllStudiosForAdmin(),
      fetchAllPaymentRequestsForAdmin(),
      fetchAdminTelegramConfig(),
    ]);
    knownStudioUidsRef.current = new Set(nextStudios.map((s) => s.uid));
    knownPendingReqIdsRef.current = new Set(
      nextRequests.filter((r) => r.status === 'pending').map((r) => r.id)
    );
    setAdminStudios(nextStudios);
    setAdminPaymentRequests(nextRequests);
    setTelegramConfig(nextTgConfig);
    telegramConfigRef.current = nextTgConfig;
  }, [isAdmin]);

  const handleTelegramConfigUpdated = useCallback((cfg: TelegramNotifyConfig) => {
    setTelegramConfig(cfg);
    telegramConfigRef.current = cfg;
  }, []);

  // Kiểm tra thông báo nhắc lịch ngày mai khi mở app và mỗi 30 phút
  useEffect(() => {
    if (!user || !account || shows.length === 0) return;
    void checkAndDispatchTomorrowNotifications(shows);
    const intervalId = window.setInterval(() => {
      void checkAndDispatchTomorrowNotifications(shows);
    }, 30 * 60 * 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [user, account, shows]);

  const handleOpenUpgradeModal = useCallback(
    (notice: string, suggestedPlan: 'monthly' | 'yearly' = 'yearly') => {
      setFeatureGatePrompt(null);
      setUpgradeModalState({ open: true, notice, suggestedPlan });
    },
    []
  );

  const handleOpenFeatureGate = useCallback(
    (notice: string, suggestedPlan: 'monthly' | 'yearly' = 'yearly') => {
      setFeatureGatePrompt({ notice, suggestedPlan });
    },
    []
  );

  const handleConnectCalendar = async (): Promise<boolean> => {
    setCalendarSyncing(true);
    try {
      const token = await connectGoogleCalendarOAuth();
      setCalendarConnected(true);
      const now = new Date();
      const events = await listGoogleCalendarEvents(token, now.getFullYear(), 'recent3', shows);
      setCalendarEvents(events);
      notify(`Đã kết nối Google Calendar (${events.length} sự kiện).`);
      return true;
    } catch (err) {
      if (err instanceof GoogleCalendarAuthError) {
        setCalendarConnected(false);
      }
      notify(
        err instanceof Error
          ? err.message
          : 'Chưa kết nối được Google Calendar. Lịch Mini nội bộ vẫn hoạt động bình thường.'
      );
      return false;
    } finally {
      setCalendarSyncing(false);
    }
  };

  const handleRefreshCalendar = async () => {
    const token = getCachedCalendarToken();
    if (!token) {
      setCalendarConnected(false);
      return;
    }
    setCalendarSyncing(true);
    try {
      const now = new Date();
      const events = await listGoogleCalendarEvents(token, now.getFullYear(), 'recent3', shows);
      setCalendarEvents(events);
      notify('Đã làm mới sự kiện từ Google Calendar.');
    } catch {
      setCalendarConnected(false);
      notify('Phiên kết nối Google Calendar đã hết hạn, vui lòng kết nối lại.');
    } finally {
      setCalendarSyncing(false);
    }
  };

  const handleToggleAutoSyncCalendar = async (enabled: boolean) => {
    if (!user) return;
    const nextSettings: StudioSettings = {
      ...settings,
      autoSyncGoogleCalendar: enabled,
    };
    await saveStudioSettingsInFirestore(user.uid, nextSettings);
    setSettings(nextSettings);
  };

  const handleUpdateSelectedServiceCategories = async (categories: ServiceCategory[]) => {
    if (!user) return;
    const slugs = await updateStudioSelectedServiceCategories(user.uid, categories);
    setAccount((prev) =>
      prev ? { ...prev, selectedServiceCategories: slugs } : prev
    );
  };

  const handleSyncSingleShowCalendar = async (
    show: ShowRecord
  ): Promise<'synced' | 'fallback'> => {
    if (!user) return 'fallback';
    const calToken = getCachedCalendarToken();
    if (!calToken) {
      setCalendarConnected(false);
      return 'fallback';
    }
    try {
      const brandLabel = settings.brandName || account?.studioName || DEFAULT_BRAND_NAME;
      const result = await syncShowToGoogleCalendar(calToken, show, brandLabel);
      await updateShowCalendarEventIdsInFirestore(user.uid, show.id, result.eventIds);
      await loadStudioData(user.uid);
      notify(
        result.syncedCount > 0
          ? `Đã đồng bộ "${show.tenKhach}" (${result.syncedCount} ngày chụp) lên Google Lịch!`
          : `Đã gỡ sự kiện Google Lịch của "${show.tenKhach}".`
      );
      return 'synced';
    } catch (err) {
      if (err instanceof GoogleCalendarAuthError) {
        setCalendarConnected(false);
        notify('Phiên Google Calendar đã hết hạn — bạn có thể kết nối lại hoặc tải file .ics.');
        return 'fallback';
      }
      notify(
        err instanceof Error
          ? err.message
          : 'Không thể đồng bộ Google Lịch lúc này. Bạn có thể dùng link nhanh hoặc file .ics.'
      );
      return 'fallback';
    }
  };

  const handleBulkSyncUpcomingCalendar = async (upcomingShows: ShowRecord[]) => {
    if (!user) {
      return { syncedShows: 0, totalEvents: 0, failedShows: 0 };
    }
    let calToken = getCachedCalendarToken();
    if (!calToken) {
      calToken = await connectGoogleCalendarOAuth();
      setCalendarConnected(true);
    }
    const brandLabel = settings.brandName || account?.studioName || DEFAULT_BRAND_NAME;
    let syncedShows = 0;
    let totalEvents = 0;
    let failedShows = 0;

    for (const s of upcomingShows) {
      try {
        const result = await syncShowToGoogleCalendar(calToken, s, brandLabel);
        await updateShowCalendarEventIdsInFirestore(user.uid, s.id, result.eventIds);
        syncedShows += 1;
        totalEvents += result.syncedCount;
      } catch (err) {
        failedShows += 1;
        if (err instanceof GoogleCalendarAuthError) {
          setCalendarConnected(false);
          break;
        }
      }
    }

    await loadStudioData(user.uid);
    return { syncedShows, totalEvents, failedShows };
  };

  const freeMonthlyShowLimit = Math.max(
    0,
    Math.round(Number(pricingConfig.freeShowLimit) || 0)
  );
  const FREE_LIMIT_ALERT = `Gói Miễn phí giới hạn tối đa ${freeMonthlyShowLimit} show/tháng. Vui lòng nâng cấp gói để tạo show không giới hạn!`;

  const handleSaveShow = async (input: SaveShowInput) => {
    if (!user) return;
    const currentLicense = evaluateLicense(account);
    const isCreating = !input.id;
    if (isCreating && currentLicense.isFree && input.trangThai !== 'Hủy') {
      const targetMonth = (input.ngayChup || todayISO()).slice(0, 7);
      if (countShowsInMonth(shows, targetMonth) >= freeMonthlyShowLimit) {
        setShowFormState({ open: false, show: null, mode: 'wedding', prefill: null });
        setUpgradeModalState({ open: true, notice: FREE_LIMIT_ALERT });
        return;
      }
    }

    const saved = await saveShowInFirestore(user.uid, input);

    const currentAccess = getStudioFeatureAccess(currentLicense, isAdmin);
    const calToken = getCachedCalendarToken();
    const shouldAutoSync =
      currentAccess.canUseGoogleCalendar && settings.autoSyncGoogleCalendar !== false;
    if (calToken && shouldAutoSync) {
      try {
        const result = await syncShowToGoogleCalendar(
          calToken,
          saved,
          settings.brandName || account?.studioName || DEFAULT_BRAND_NAME
        );
        await updateShowCalendarEventIdsInFirestore(user.uid, saved.id, result.eventIds);
      } catch (err) {
        if (err instanceof GoogleCalendarAuthError) {
          setCalendarConnected(false);
        }
        // Calendar sync failure never blocks Firestore save
      }
    }

    await loadStudioData(user.uid);
    notify(
      calToken && shouldAutoSync
        ? input.id
          ? 'Đã cập nhật Show & đồng bộ Google Lịch.'
          : 'Đã lưu Show mới & đẩy lên Google Lịch.'
        : input.id
        ? 'Đã cập nhật thông tin Show.'
        : 'Đã lưu Show mới vào lịch Studio.'
    );
  };

  const handleCompleteShow = async (payload: {
    show: ShowRecord;
    ngayThanhToan: string;
    ghiChuThanhToan: string;
    tienDonate: number;
    ghiChuDonate: string;
    autoLogCrewPay: boolean;
    ngayChiTho: string;
  }) => {
    if (!user) return;
    await completeShowInFirestore(user.uid, payload);
    const completeAccess = getStudioFeatureAccess(evaluateLicense(account), isAdmin);
    const calToken = getCachedCalendarToken();
    if (
      calToken &&
      completeAccess.canUseGoogleCalendar &&
      settings.autoSyncGoogleCalendar !== false
    ) {
      try {
        const result = await syncShowToGoogleCalendar(
          calToken,
          { ...payload.show, trangThai: 'Hoàn tất', daThanhToan: payload.show.tongTien },
          settings.brandName || account?.studioName || DEFAULT_BRAND_NAME
        );
        await updateShowCalendarEventIdsInFirestore(
          user.uid,
          payload.show.id,
          result.eventIds
        );
      } catch (err) {
        if (err instanceof GoogleCalendarAuthError) {
          setCalendarConnected(false);
        }
      }
    }
    await loadStudioData(user.uid);
    notify('Đã hoàn tất & tất toán Show vào Sổ Thu Chi.');
  };

  const handleMarkDelivered = async (show: ShowRecord) => {
    if (!user) return;
    await markShowDeliveredInFirestore(user.uid, show.id);
    await loadStudioData(user.uid);
    notify(`Đã chuyển "${show.tenKhach}" sang trạng thái Đã giao file (Chưa tất toán).`);
  };

  const handleDeleteShow = async (show: ShowRecord) => {
    if (!user) return;
    await deleteShowInFirestore(user.uid, show.id);
    const calToken = getCachedCalendarToken();
    const oldIds = getShowCalendarEventIds(show);
    if (calToken && oldIds.length > 0) {
      await deleteCalendarEvents(calToken, oldIds);
    }
    await loadStudioData(user.uid);
    notify(`Đã xóa Show ${show.tenKhach}.`);
  };

  const handleSaveTransactionsBatch = async (payload: BatchTransactionInput) => {
    if (!user) return;
    await saveTransactionsBatchInFirestore(user.uid, payload);
    await loadStudioData(user.uid);
    notify('Đã ghi nhận giao dịch vào Sổ Thu Chi.');
  };

  const handleDeleteTransaction = async (txId: string) => {
    if (!user) return;
    await deleteTransactionInFirestore(user.uid, txId);
    await loadStudioData(user.uid);
    notify('Đã xóa giao dịch.');
  };

  const handleSavePackage = async (pkg: {
    id?: string;
    tenGoi: string;
    giaMacDinh: number;
    sanPham: string;
  }) => {
    if (!user) return;
    await savePackageInFirestore(user.uid, pkg);
    await loadStudioData(user.uid);
    notify(pkg.id ? 'Đã cập nhật gói dịch vụ.' : 'Đã thêm gói dịch vụ mới.');
  };

  const handleDeletePackage = async (pkgId: string) => {
    if (!user) return;
    await deletePackageInFirestore(user.uid, pkgId);
    await loadStudioData(user.uid);
    notify('Đã xóa gói dịch vụ.');
  };

  const handleResetDefaultPackages = async () => {
    if (!user) return;
    if (isAdmin) {
      await seedDefaultPackagesForStudio(user.uid);
      await loadStudioData(user.uid);
      notify('Đã nạp lại 21 gói dịch vụ mặc định.');
    } else {
      await seedCustomerSamplePackagesForStudio(user.uid);
      await loadStudioData(user.uid);
      notify('Đã nạp 6 gói mẫu gợi ý (Chụp ảnh, Quay phim, Combo).');
    }
  };

  const handleSaveSettings = async (nextSettings: StudioSettings) => {
    if (!user) return;
    await saveStudioSettingsInFirestore(user.uid, nextSettings);
    await loadStudioData(user.uid);
    notify('Đã cập nhật Cài đặt Studio.');
  };

  const handleImportLegacyJson = async (
    payload: LegacyJsonPayload,
    onProgress: (progress: ImportLegacyProgress) => void
  ) => {
    if (!user) {
      throw new Error('Vui lòng đăng nhập lại để nhập dữ liệu.');
    }
    const result = await importLegacyJsonToFirestore(
      user.uid,
      payload,
      { shows, transactions, packages },
      onProgress
    );
    await loadStudioData(user.uid);
    notify(
      `Đã nhập thành công ${result.showsCount} Show, ${result.transactionsCount} Thu Chi và ${result.packagesCount} Gói chụp.`
    );
    return result;
  };

  const handleOpenCreateShow = (mode: ShowMode) => {
    const currentLicense = evaluateLicense(account);
    const thisMonth = todayISO().slice(0, 7);
    if (currentLicense.isFree && countShowsInMonth(shows, thisMonth) >= freeMonthlyShowLimit) {
      setUpgradeModalState({ open: true, notice: FREE_LIMIT_ALERT });
      return;
    }
    setShowFormState({ open: true, show: null, mode, prefill: null });
  };

  const handleQuickBookDate = (isoDate: string) => {
    const currentLicense = evaluateLicense(account);
    const targetMonth = (isoDate || todayISO()).slice(0, 7);
    if (currentLicense.isFree && countShowsInMonth(shows, targetMonth) >= freeMonthlyShowLimit) {
      setUpgradeModalState({ open: true, notice: FREE_LIMIT_ALERT });
      return;
    }
    setShowFormState({
      open: true,
      show: null,
      mode: 'wedding',
      prefill: { ngayChup: isoDate },
    });
  };

  const handleImportCalEvent = (ev: GoogleCalEvent) => {
    const currentLicense = evaluateLicense(account);
    const targetMonth = (ev.ngayChup || todayISO()).slice(0, 7);
    if (currentLicense.isFree && countShowsInMonth(shows, targetMonth) >= freeMonthlyShowLimit) {
      setUpgradeModalState({ open: true, notice: FREE_LIMIT_ALERT });
      return;
    }
    setShowFormState({
      open: true,
      show: null,
      mode: 'wedding',
      prefill: {
        tenKhach: ev.title,
        ngayChup: ev.ngayChup,
        gioBatDau: ev.gioBatDau,
        gioKetThuc: ev.gioKetThuc,
        diaDiem: ev.diaDiem,
        linkMap: ev.linkMap,
        ghiChu: ev.ghiChu,
        eventId: ev.eventId,
      },
    });
  };

  if (!authReady || (user && loadingBundle && !account)) {
    return (
      <div className="min-h-screen bg-[#00445B] flex flex-col items-center justify-center p-6 space-y-4 text-white">
        <BrandEmblem className="w-12 h-12 animate-pulse" />
        <p className="text-sm font-medium text-[#E8C56E]">Đang tải dữ liệu Studio...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          onRegisteredProfile={(info) => {
            registeredProfileRef.current = info;
          }}
        />
        {renderUpdateBanner()}
      </>
    );
  }

  const license = evaluateLicense(account);
  const featureAccess = getStudioFeatureAccess(license, isAdmin);
  const currentMonthShowsUsed = countShowsInMonth(shows, todayISO().slice(0, 7));
  const brandTitle = settings.brandName || account?.studioName || DEFAULT_BRAND_NAME;

  if (license.isLocked && !isAdmin && account) {
    return (
      <>
        <PaywallScreen
          account={account}
          license={license}
          billingConfig={billingConfig}
          pricingConfig={pricingConfig}
          monthlyUsedCount={currentMonthShowsUsed}
          onRefreshLicense={() => loadStudioData(user.uid)}
          onLogout={logoutAccount}
        />
        {renderUpdateBanner()}
      </>
    );
  }

  const navItems: { id: ActiveTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'shows', label: 'Lịch Show', icon: Calendar },
    { id: 'transactions', label: 'Sổ Thu Chi', icon: Wallet },
    { id: 'packages', label: 'Gói chụp', icon: Package },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Quản trị', icon: ShieldCheck }] : []),
  ];

  const currentTabTitle =
    navItems.find((item) => item.id === activeTab)?.label || 'Tổng quan';

  const tabSlugMap: Record<ActiveTab, string> = {
    overview: 'tong-quan',
    shows: 'lich-show',
    transactions: 'so-thu-chi',
    packages: 'goi-chup',
    admin: 'quan-tri',
  };

  const handleExportPng = async () => {
    if (exportingPng || !mainContentRef.current) return;
    setExportingPng(true);
    try {
      const fileName = await exportScreenToPng(
        mainContentRef.current,
        tabSlugMap[activeTab]
      );
      notify(`Đã tải ảnh ${fileName}.`);
    } catch {
      notify('Không thể xuất ảnh PNG lúc này. Vui lòng thử lại.');
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7F9] flex flex-col lg:flex-row pb-20 lg:pb-0">
      {/* Desktop Left Sidebar Rail (Vietnam Airlines Deep Teal + Champagne Gold) */}
      <aside className="hidden lg:flex w-[252px] shrink-0 bg-gradient-to-b from-[#004D66] via-[#00445B] to-[#003648] text-white flex-col justify-between sticky top-0 h-screen border-r border-white/10">
        <div className="p-5 space-y-6">
          {/* Brand Lockup */}
          <div className="space-y-3">
            <div className="flex items-center gap-3 min-w-0">
              <BrandEmblem
                className="w-10 h-10 shrink-0"
                textClassName="text-sm"
                logoUrl={settings.logoUrl}
                studioName={brandTitle}
              />
              <span className="font-display font-bold text-base text-white truncate whitespace-nowrap">
                {brandTitle}
              </span>
            </div>
            <div className="h-px w-full bg-gradient-to-r from-[#D4A742]/70 via-[#D4A742]/20 to-transparent" />
          </div>

          {/* Primary Navigation Links */}
          <nav className="space-y-1.5" aria-label="Điều hướng chính">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const badgeCount = item.id === 'admin' ? adminBadgeCount : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white/14 text-white font-semibold shadow-xs'
                      : 'text-white/75 hover:bg-white/8 hover:text-white font-medium'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[#E8C56E]' : 'text-white/65'
                    }`}
                  />
                  <span>{item.label}</span>
                  {badgeCount > 0 && (
                    <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold font-mono-num inline-flex items-center justify-center">
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Account & License Panel */}
        <div className="p-4 space-y-3 border-t border-white/12 bg-[#003344]/50">
          <div className="rounded-xl bg-white/8 border border-white/12 p-3 space-y-1.5">
            {license.isFree ? (
              <div className="text-xs font-semibold text-[#E8C56E] leading-snug">
                Gói Miễn phí • Đã dùng {currentMonthShowsUsed}/{freeMonthlyShowLimit} show tháng này
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      license.isLocked ? 'text-red-300' : 'text-[#E8C56E]'
                    }`}
                  >
                    {license.label}
                  </span>
                </div>
                {license.expiresDateStr && license.effectivePlan !== 'lifetime' && (
                  <div className="font-mono-num text-[11px] text-white/70">
                    HSD: {license.expiresDateStr}
                  </div>
                )}
              </>
            )}
            <div className="text-[11px] text-white/65 truncate">{user.email}</div>
          </div>

          <div className="space-y-2">
            {license.effectivePlan !== 'lifetime' && (
              <button
                type="button"
                onClick={() => setUpgradeModalState({ open: true, notice: null })}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#D4A742] hover:bg-[#E4BD62] text-[#002D3C] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Gia hạn / Nâng cấp</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="w-full min-h-[38px] px-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 text-[#E8C56E]" />
              <span>Cài đặt Studio</span>
            </button>

            <div className="flex items-center gap-2">
              <PWAInstallButton variant="dark" />
              <button
                type="button"
                onClick={logoutAccount}
                className="flex-1 min-h-[38px] px-3 rounded-lg border border-white/20 bg-transparent hover:bg-white/10 text-xs font-medium text-white/85 hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                title="Đăng xuất"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
            <div className="pt-1 text-center text-[11px] font-mono-num text-white/45 tracking-wide">
              {APP_VERSION}
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Header (< lg) */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#00445B] text-white border-b border-white/15">
        <div className="px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandEmblem
              className="w-8 h-8 shrink-0"
              textClassName="text-[11px]"
              logoUrl={settings.logoUrl}
              studioName={brandTitle}
            />
            <span className="font-display font-bold text-sm text-white truncate whitespace-nowrap">
              {brandTitle}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ReminderBell
              variant="dark"
              shows={shows}
              settings={settings}
              open={reminderTarget === 'mobile'}
              onOpenChange={(isOpen) => setReminderTarget(isOpen ? 'mobile' : 'none')}
              onEditShow={(show) =>
                setShowFormState({ open: true, show, mode: show.mode, prefill: null })
              }
              onNotifyToast={notify}
              permissionVersion={permissionVersion}
              onPermissionChanged={() => setPermissionVersion((v) => v + 1)}
              isAdmin={isAdmin}
              adminPendingRequests={unseenPendingRequests}
              adminNewStudios={unseenNewStudios}
              onMarkStudioSeen={handleMarkStudioSeen}
              onMarkAllStudiosSeen={handleMarkAllStudiosSeen}
              onMarkPaymentSeen={handleMarkPaymentSeen}
              onMarkAllPaymentsSeen={handleMarkAllPaymentsSeen}
              onNavigateToAdmin={handleNavigateToAdmin}
            />
            {isAdmin && (
              <button
                type="button"
                disabled={exportingPng}
                onClick={handleExportPng}
                data-export-ignore="true"
                className="min-w-[34px] min-h-[34px] px-2 rounded-lg bg-white/14 hover:bg-white/20 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-60"
                title={exportingPng ? 'Đang tạo ảnh PNG...' : 'Xuất ảnh PNG'}
              >
                {exportingPng ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8C56E]" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-[#E8C56E]" />
                )}
                <span className="hidden sm:inline">
                  {exportingPng ? 'Đang tạo ảnh PNG...' : 'Xuất ảnh PNG'}
                </span>
              </button>
            )}
            {license.effectivePlan !== 'lifetime' && (
              <button
                type="button"
                onClick={() => setUpgradeModalState({ open: true, notice: null })}
                className="min-h-[34px] px-2.5 rounded-lg bg-[#D4A742] text-[#002D3C] text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>{license.isFree ? 'Nâng cấp' : 'Gia hạn'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[34px] px-2.5 rounded-lg bg-white/14 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              title="Cài đặt Studio"
            >
              <Settings className="w-3.5 h-3.5 text-[#E8C56E]" />
              <span className="hidden sm:inline">Cài đặt</span>
            </button>
            <button
              type="button"
              onClick={logoutAccount}
              className="min-w-[34px] min-h-[34px] rounded-lg bg-white/10 text-white/85 flex items-center justify-center"
              title="Đăng xuất"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        {license.isFree && (
          <div className="px-4 py-1.5 bg-[#003648] border-t border-white/10 text-[11px] font-medium text-[#E8C56E] flex items-center justify-between">
            <span>
              Gói Miễn phí • Đã dùng {currentMonthShowsUsed}/{freeMonthlyShowLimit} show tháng này
            </span>
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Desktop Top Context Strip */}
        <div className="hidden lg:flex h-14 bg-white border-b border-[#DCE5EA] px-8 items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-display font-bold text-[#00445B]">{currentTabTitle}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-xs text-slate-500 inline-flex items-center gap-2 min-w-0">
              <BrandEmblem
                className="w-6 h-6 shrink-0"
                textClassName="text-[10px]"
                logoUrl={settings.logoUrl}
                studioName={brandTitle}
              />
              <span className="truncate">{brandTitle}</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ReminderBell
              variant="light"
              shows={shows}
              settings={settings}
              open={reminderTarget === 'desktop'}
              onOpenChange={(isOpen) => setReminderTarget(isOpen ? 'desktop' : 'none')}
              onEditShow={(show) =>
                setShowFormState({ open: true, show, mode: show.mode, prefill: null })
              }
              onNotifyToast={notify}
              permissionVersion={permissionVersion}
              onPermissionChanged={() => setPermissionVersion((v) => v + 1)}
              isAdmin={isAdmin}
              adminPendingRequests={unseenPendingRequests}
              adminNewStudios={unseenNewStudios}
              onMarkStudioSeen={handleMarkStudioSeen}
              onMarkAllStudiosSeen={handleMarkAllStudiosSeen}
              onMarkPaymentSeen={handleMarkPaymentSeen}
              onMarkAllPaymentsSeen={handleMarkAllPaymentsSeen}
              onNavigateToAdmin={handleNavigateToAdmin}
            />
            {isAdmin && (
              <button
                type="button"
                disabled={exportingPng}
                onClick={handleExportPng}
                data-export-ignore="true"
                className="min-h-[36px] px-3.5 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-[#00445B] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {exportingPng ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#005570]" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-[#005570]" />
                )}
                <span>{exportingPng ? 'Đang tạo ảnh PNG...' : 'Xuất ảnh PNG'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[36px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="w-3.5 h-3.5 text-[#E8C56E]" />
              <span>Cài đặt Studio</span>
            </button>
          </div>
        </div>

        {/* Workspace Content */}
        <main
          ref={mainContentRef}
          className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6"
        >
          {activeTab === 'overview' && (
            <OverviewTab
              studioName={brandTitle}
              shows={shows}
              transactions={transactions}
              calendarConnected={calendarConnected}
              calendarSyncing={calendarSyncing}
              calendarEvents={calendarEvents}
              canUseGoogleCalendar={featureAccess.canUseGoogleCalendar}
              canViewAdvancedCharts={featureAccess.canViewAdvancedCharts}
              onRequireUpgrade={handleOpenFeatureGate}
              onConnectCalendar={async () => {
                await handleConnectCalendar();
              }}
              onRefreshCalendar={handleRefreshCalendar}
              onImportCalEvent={handleImportCalEvent}
              onQuickBookDate={handleQuickBookDate}
              onEditShow={(show) =>
                setShowFormState({ open: true, show, mode: show.mode, prefill: null })
              }
              onOpenA5={(show) => setA5Show(show)}
              onOpenReminders={() =>
                setReminderTarget(window.innerWidth >= 1024 ? 'desktop' : 'mobile')
              }
            />
          )}

          {activeTab === 'shows' && (
            <ShowsTab
              shows={shows}
              packages={packages}
              settings={settings}
              calendarConnected={calendarConnected}
              canUseGoogleCalendar={featureAccess.canUseGoogleCalendar}
              onRequireUpgrade={handleOpenFeatureGate}
              onCreateShow={handleOpenCreateShow}
              onEditShow={(show) =>
                setShowFormState({ open: true, show, mode: show.mode, prefill: null })
              }
              onCompleteShow={(show) => setCompletingShow(show)}
              onMarkDelivered={handleMarkDelivered}
              onDeleteShow={handleDeleteShow}
              onOpenA5={(show) => setA5Show(show)}
              onOpenCrewDispatch={(show) => setCrewDispatchShow(show)}
              onSyncShowCalendar={handleSyncSingleShowCalendar}
              onConnectCalendar={handleConnectCalendar}
            />
          )}

          {activeTab === 'transactions' && (
            <TransactionsTab
              transactions={transactions}
              shows={shows}
              canViewAdvancedCharts={featureAccess.canViewAdvancedCharts}
              onRequireUpgrade={handleOpenFeatureGate}
              onSaveBatch={handleSaveTransactionsBatch}
              onDeleteTransaction={handleDeleteTransaction}
            />
          )}

          {activeTab === 'packages' && (
            <PackagesTab
              packages={packages}
              isAdmin={isAdmin}
              onSavePackage={handleSavePackage}
              onDeletePackage={handleDeletePackage}
              onResetDefaults={handleResetDefaultPackages}
            />
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminTab
              studios={adminStudios}
              paymentRequests={adminPaymentRequests}
              loading={adminDataLoading}
              onRefresh={handleRefreshAdminData}
              billingConfig={billingConfig}
              onBillingConfigUpdated={(cfg) => setBillingConfig(cfg)}
              pricingConfig={pricingConfig}
              appInfoConfig={appInfoConfig}
              telegramConfig={telegramConfig}
              serverTelegramConfigured={serverTelegramConfigured}
              onTelegramConfigUpdated={handleTelegramConfigUpdated}
              unseenStudioUids={unseenStudioUids}
              onMarkStudioSeen={handleMarkStudioSeen}
              onPaymentRequestHandled={handleMarkPaymentSeen}
              focusSection={adminFocusSection}
              onFocusSectionHandled={() => setAdminFocusSection('none')}
              onSelfLicenseChanged={() => loadStudioData(user.uid)}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Navigation */}
      <nav
        data-export-ignore="true"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#DCE5EA] pb-safe"
      >
        <div
          className={`grid ${
            isAdmin ? 'grid-cols-5' : 'grid-cols-4'
          } items-center h-14`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badgeCount = item.id === 'admin' ? adminBadgeCount : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors relative ${
                  active ? 'text-[#005570] font-bold' : 'text-slate-400 hover:text-[#005570]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-4 h-0.5 bg-[#D4A742] rounded-b" />
                )}
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold font-mono-num inline-flex items-center justify-center">
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Exporting PNG Banner */}
      {exportingPng && (
        <div
          data-export-ignore="true"
          className="fixed bottom-20 lg:bottom-6 right-4 z-50 rounded-xl bg-[#00445B] border border-[#D4A742]/50 text-white px-4 py-2.5 text-xs font-semibold shadow-lg inline-flex items-center gap-2"
        >
          <Loader2 className="w-4 h-4 animate-spin text-[#E8C56E]" />
          <span>Đang tạo ảnh PNG...</span>
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && !exportingPng && (
        <div
          data-export-ignore="true"
          className="fixed bottom-20 lg:bottom-6 right-4 z-50 rounded-xl bg-[#00445B] border border-[#D4A742]/40 text-white px-4 py-2.5 text-xs font-medium shadow-lg"
        >
          {toastMsg}
        </div>
      )}

      {/* Offline Indicator */}
      <div data-export-ignore="true">
        <OfflineIndicator />
      </div>

      {/* Modals */}
      {showFormState.open && (
        <ShowFormModal
          initialShow={showFormState.show}
          initialMode={showFormState.mode}
          prefillData={showFormState.prefill}
          packages={packages}
          settings={settings}
          canUseAiParser={featureAccess.canUseAiParser}
          effectivePlan={featureAccess.effectivePlan}
          maxServiceCategories={featureAccess.maxServiceCategories}
          selectedServiceCategories={getSelectedServiceCategories(account)}
          onUpdateSelectedServiceCategories={handleUpdateSelectedServiceCategories}
          onRequireUpgrade={handleOpenUpgradeModal}
          onSave={handleSaveShow}
          onClose={() =>
            setShowFormState({ open: false, show: null, mode: 'wedding', prefill: null })
          }
        />
      )}

      {completingShow && (
        <CompleteShowModal
          show={completingShow}
          onConfirm={handleCompleteShow}
          onClose={() => setCompletingShow(null)}
        />
      )}

      {crewDispatchShow && (
        <CrewDispatchModal
          show={crewDispatchShow}
          settings={settings}
          onClose={() => setCrewDispatchShow(null)}
        />
      )}

      {a5Show && (
        <A5SlipModal
          show={a5Show}
          settings={settings}
          packages={packages}
          hideWatermark={featureAccess.hideA5Watermark}
          onClose={() => setA5Show(null)}
        />
      )}

      {settingsOpen && (
        <StudioSettingsModal
          settings={settings}
          shows={shows}
          transactions={transactions}
          packages={packages}
          isSuperAdmin={
            user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
          }
          calendarConnected={calendarConnected}
          calendarSyncing={calendarSyncing}
          canUseGoogleCalendar={featureAccess.canUseGoogleCalendar}
          effectivePlan={featureAccess.effectivePlan}
          maxServiceCategories={featureAccess.maxServiceCategories}
          selectedServiceCategories={getSelectedServiceCategories(account)}
          onUpdateSelectedServiceCategories={handleUpdateSelectedServiceCategories}
          onRequireUpgrade={handleOpenUpgradeModal}
          onConnectCalendar={handleConnectCalendar}
          onToggleAutoSyncCalendar={handleToggleAutoSyncCalendar}
          onBulkSyncUpcomingCalendar={handleBulkSyncUpcomingCalendar}
          onSave={handleSaveSettings}
          onImportLegacyJson={handleImportLegacyJson}
          onPermissionChanged={() => setPermissionVersion((v) => v + 1)}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {featureGatePrompt && (
        <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs p-4 flex items-center justify-center">
          <div className="w-full max-w-sm bg-white border border-[#DCE5EA] rounded-2xl p-6 space-y-4 shadow-2xl text-center">
            <div className="mx-auto w-11 h-11 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
              <Lock className="w-5 h-5 text-amber-700" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display font-bold text-base text-[#00445B]">
                {featureGatePrompt.suggestedPlan === 'monthly'
                  ? 'Tính năng dành cho Gói 1 Tháng trở lên'
                  : 'Tính năng dành cho Gói 1 Năm trở lên'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {featureGatePrompt.notice}
              </p>
            </div>
            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFeatureGatePrompt(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Để sau
              </button>
              <button
                type="button"
                onClick={() =>
                  handleOpenUpgradeModal(
                    featureGatePrompt.notice,
                    featureGatePrompt.suggestedPlan
                  )
                }
                className="min-h-[40px] px-5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-bold"
              >
                Nâng cấp ngay
              </button>
            </div>
          </div>
        </div>
      )}

      {upgradeModalState.open && account && (
        <PaywallScreen
          isModal
          initialPlanId={upgradeModalState.suggestedPlan || 'yearly'}
          account={account}
          license={license}
          billingConfig={billingConfig}
          pricingConfig={pricingConfig}
          limitNotice={upgradeModalState.notice}
          monthlyUsedCount={currentMonthShowsUsed}
          onClose={() =>
            setUpgradeModalState({ open: false, notice: null, suggestedPlan: 'yearly' })
          }
          onRefreshLicense={async () => {
            await loadStudioData(user.uid);
            notify('Đã cập nhật trạng thái bản quyền.');
          }}
          onLogout={logoutAccount}
        />
      )}

      {/* Floating App Update Alert */}
      {renderUpdateBanner()}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
