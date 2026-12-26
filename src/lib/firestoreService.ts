import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  ADMIN_BANK_CONFIG,
  CUSTOMER_SAMPLE_PACKAGES,
  DEFAULT_APP_INFO_CONFIG,
  DEFAULT_BRAND_NAME,
  DEFAULT_PACKAGES,
  DEFAULT_PRICING_CONFIG,
} from '../constants/packages';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { notifyServerTelegramEvent } from './telegram';
import {
  getShowIncomeCategory,
  isSuperAdminUser,
  normalizeServiceCategory,
  parseScheduleList,
  summarizeDaysCrew,
  summarizeDaysLocations,
  summarizeDaysPackages,
  toServiceCategorySlugs,
  todayISO,
} from './utils';
import type {
  AppInfoConfig,
  BillingConfig,
  PackageRecord,
  PaymentRequest,
  PricingConfig,
  ServiceCategory,
  ShowMode,
  ShowRecord,
  ShowStatus,
  StudioAccount,
  StudioEngagementMetrics,
  StudioSettings,
  TelegramNotifyConfig,
  TransactionRecord,
  TransactionType,
} from '../types';

function makeShortId(prefix: string): string {
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  const timePart = Date.now().toString(36).slice(-3).toUpperCase();
  return `${prefix}-${rand}${timePart}`;
}

export async function ensureStudioAccountAndSeed(
  user: User,
  registrationInfo?: { studioName?: string; phone?: string }
): Promise<{ account: StudioAccount; settings: StudioSettings }> {
  const uid = user.uid;
  const studioRef = doc(db, 'studios', uid);
  const settingsRef = doc(db, 'studios', uid, 'settings', 'profile');

  let studioSnap;
  try {
    studioSnap = await getDoc(studioRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `studios/${uid}`);
  }

  const fallbackBrand =
    registrationInfo?.studioName?.trim() ||
    user.displayName?.trim() ||
    (user.email ? user.email.split('@')[0] : DEFAULT_BRAND_NAME);
  const phoneVal = registrationInfo?.phone?.trim() || user.phoneNumber || '';

  if (!studioSnap.exists()) {
    const freeExpires = Timestamp.fromMillis(Date.now());
    try {
      await setDoc(studioRef, {
        uid,
        email: (user.email || `${uid}@studio.local`).slice(0, 200),
        studioName: fallbackBrand.slice(0, 120),
        phone: phoneVal.slice(0, 32),
        plan: 'free',
        expiresAt: freeExpires,
        isLocked: false,
        seededPackages: false,
        selectedServiceCategories: ['wedding'],
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `studios/${uid}`);
    }
    void notifyServerTelegramEvent(user, {
      kind: 'new_studio',
      studioName: fallbackBrand.slice(0, 120),
      phone: phoneVal.slice(0, 32),
    });
  } else {
    try {
      await updateDoc(studioRef, {
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Never block user login if lastLoginAt update encounters a transient error
    }
  }

  // Ensure settings/profile exists
  let settingsSnap;
  try {
    settingsSnap = await getDoc(settingsRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `studios/${uid}/settings/profile`);
  }

  if (!settingsSnap.exists()) {
    try {
      await setDoc(settingsRef, {
        brandName: fallbackBrand.slice(0, 120),
        phone: phoneVal.slice(0, 32),
        bankCode: '',
        bankName: '',
        accountNumber: '',
        accountHolder: '',
        defaultCalendarId: 'primary',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `studios/${uid}/settings/profile`);
    }
  }

  // Reload studio doc to inspect seededPackages flag
  let freshStudioSnap;
  try {
    freshStudioSnap = await getDoc(studioRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `studios/${uid}`);
  }
  const accountData = freshStudioSnap.data() as StudioAccount;

  const isAdmin = isSuperAdminUser(user.email, user.emailVerified);

  // Seed default packages once on first login:
  // - Super Admin keeps the full 21 packages
  // - Customer studios receive 6 neutral starter sample packages
  if (!accountData.seededPackages) {
    if (isAdmin) {
      await seedDefaultPackagesForStudio(uid);
    } else {
      await seedCustomerSamplePackagesForStudio(uid);
    }
    try {
      await updateDoc(studioRef, {
        seededPackages: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `studios/${uid}`);
    }
  } else if (!isAdmin) {
    // Auto-replace legacy unmodified 21 Admin packages with 6 neutral customer samples
    // without touching any customized package or saved show.
    try {
      const pkgSnap = await getDocs(collection(db, `studios/${uid}/packages`));
      const existingPkgs = pkgSnap.docs.map((d) => d.data() as PackageRecord);
      if (isLegacyUnmodifiedAdminPackages(existingPkgs)) {
        await replaceStudioPackagesWithCustomerSamples(uid);
      }
    } catch {
      // Never block user login if auto-cleanup fails transiently
    }
  }

  const [finalStudioSnap, finalSettingsSnap] = await Promise.all([
    getDoc(studioRef),
    getDoc(settingsRef),
  ]);

  return {
    account: finalStudioSnap.data() as StudioAccount,
    settings: finalSettingsSnap.data() as StudioSettings,
  };
}

export function isLegacyUnmodifiedAdminPackages(packages: PackageRecord[]): boolean {
  if (packages.length !== DEFAULT_PACKAGES.length) return false;
  const mapById = new Map(packages.map((p) => [p.id, p]));
  return DEFAULT_PACKAGES.every((defPkg) => {
    const existing = mapById.get(defPkg.id);
    if (!existing) return false;
    return (
      existing.tenGoi === defPkg.tenGoi &&
      Number(existing.giaMacDinh) === defPkg.giaMacDinh &&
      existing.sanPham === defPkg.sanPham
    );
  });
}

export async function seedDefaultPackagesForStudio(uid: string): Promise<void> {
  const pkgColPath = `studios/${uid}/packages`;
  const batch = writeBatch(db);
  DEFAULT_PACKAGES.forEach((pkg, idx) => {
    const pkgRef = doc(db, pkgColPath, pkg.id);
    batch.set(pkgRef, {
      id: pkg.id,
      ownerUid: uid,
      tenGoi: pkg.tenGoi,
      giaMacDinh: pkg.giaMacDinh,
      sanPham: pkg.sanPham,
      sortOrder: idx + 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, pkgColPath);
  }
}

export async function seedCustomerSamplePackagesForStudio(uid: string): Promise<void> {
  const pkgColPath = `studios/${uid}/packages`;
  const batch = writeBatch(db);
  CUSTOMER_SAMPLE_PACKAGES.forEach((pkg, idx) => {
    const pkgRef = doc(db, pkgColPath, pkg.id);
    batch.set(pkgRef, {
      id: pkg.id,
      ownerUid: uid,
      tenGoi: pkg.tenGoi,
      giaMacDinh: pkg.giaMacDinh,
      sanPham: pkg.sanPham,
      sortOrder: idx + 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, pkgColPath);
  }
}

export async function replaceStudioPackagesWithCustomerSamples(uid: string): Promise<void> {
  const pkgColPath = `studios/${uid}/packages`;
  let existingDocs;
  try {
    const snap = await getDocs(collection(db, pkgColPath));
    existingDocs = snap.docs;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, pkgColPath);
  }

  const sampleIds = new Set(CUSTOMER_SAMPLE_PACKAGES.map((p) => p.id));
  const batch = writeBatch(db);

  existingDocs.forEach((d) => {
    if (!sampleIds.has(d.id)) {
      batch.delete(d.ref);
    }
  });

  CUSTOMER_SAMPLE_PACKAGES.forEach((pkg, idx) => {
    const pkgRef = doc(db, pkgColPath, pkg.id);
    batch.set(pkgRef, {
      id: pkg.id,
      ownerUid: uid,
      tenGoi: pkg.tenGoi,
      giaMacDinh: pkg.giaMacDinh,
      sanPham: pkg.sanPham,
      sortOrder: idx + 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, pkgColPath);
  }
}

export async function adminResetStudioToSamplePackages(studioUid: string): Promise<void> {
  await replaceStudioPackagesWithCustomerSamples(studioUid);
}

export async function fetchStudioBundle(uid: string): Promise<{
  account: StudioAccount;
  settings: StudioSettings;
  billingConfig: BillingConfig;
  shows: ShowRecord[];
  transactions: TransactionRecord[];
  packages: PackageRecord[];
}> {
  const studioRef = doc(db, 'studios', uid);
  const settingsRef = doc(db, 'studios', uid, 'settings', 'profile');
  const billingRef = doc(db, 'appConfig', 'billing');

  let studioSnap;
  let settingsSnap;
  let billingSnap;

  try {
    [studioSnap, settingsSnap] = await Promise.all([getDoc(studioRef), getDoc(settingsRef)]);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `studios/${uid}`);
  }

  try {
    billingSnap = await getDoc(billingRef);
  } catch {
    billingSnap = null;
  }

  const account = studioSnap.data() as StudioAccount;
  const settings = (settingsSnap.exists()
    ? settingsSnap.data()
    : {
        brandName: account?.studioName || DEFAULT_BRAND_NAME,
        phone: account?.phone || '',
        bankCode: '',
        bankName: '',
        accountNumber: '',
        accountHolder: '',
        defaultCalendarId: 'primary',
        logoUrl: '',
      }) as StudioSettings;

  const billingConfig: BillingConfig = billingSnap?.exists()
    ? (billingSnap.data() as BillingConfig)
    : ADMIN_BANK_CONFIG;

  const showsPath = `studios/${uid}/shows`;
  const txPath = `studios/${uid}/transactions`;
  const pkgPath = `studios/${uid}/packages`;

  let showsSnap;
  let txSnap;
  let pkgSnap;

  try {
    showsSnap = await getDocs(
      query(collection(db, showsPath), where('ownerUid', '==', uid), limit(1000))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, showsPath);
  }

  try {
    txSnap = await getDocs(
      query(collection(db, txPath), where('ownerUid', '==', uid), limit(2000))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, txPath);
  }

  try {
    pkgSnap = await getDocs(
      query(collection(db, pkgPath), where('ownerUid', '==', uid), limit(300))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, pkgPath);
  }

  const shows: ShowRecord[] = showsSnap.docs
    .map((d) => d.data() as ShowRecord)
    .sort((a, b) => (b.ngayChup || '').localeCompare(a.ngayChup || ''));

  const transactions: TransactionRecord[] = txSnap.docs
    .map((d) => d.data() as TransactionRecord)
    .sort((a, b) => (b.ngay || '').localeCompare(a.ngay || ''));

  const packages: PackageRecord[] = pkgSnap.docs
    .map((d) => d.data() as PackageRecord)
    .sort((a, b) => (a.sortOrder || 999) - (b.sortOrder || 999));

  return {
    account,
    settings,
    billingConfig,
    shows,
    transactions,
    packages,
  };
}

export interface SaveShowInput {
  id?: string;
  mode: ShowMode;
  serviceCategory?: ServiceCategory;
  babyName?: string;
  parentName?: string;
  tenKhach: string;
  sdt?: string;
  ngayChup: string;
  gioBatDau?: string;
  gioKetThuc?: string;
  diaDiem?: string;
  linkMap?: string;
  goiChup?: string;
  tongTien: number;
  daThanhToan: number;
  trangThai: ShowStatus;
  ghiChu?: string;
  eventId?: string;
  googleCalendarEventIds?: string[];
  thoChup?: string;
  sanPham?: string;
  lichChiTiet?: ShowRecord['lichChiTiet'];
  autoLogDeposit?: boolean;
}

export async function saveShowInFirestore(uid: string, input: SaveShowInput): Promise<ShowRecord> {
  const isNew = !input.id;
  const id = isNew ? makeShortId('SH') : input.id!;
  const todayStr = todayISO();

  const days = parseScheduleList(
    input.lichChiTiet,
    input.ngayChup || todayStr,
    input.gioBatDau || '06:30',
    input.gioKetThuc || '13:00',
    input.goiChup || '',
    input.thoChup || '',
    input.diaDiem || '',
    input.linkMap || ''
  );

  const firstDay = days[0];
  const summaryGoi = summarizeDaysPackages(days, input.goiChup || '');
  const summaryTho = summarizeDaysCrew(days, input.thoChup || '');
  const summaryDiaDiem = summarizeDaysLocations(days, input.diaDiem || '');
  const firstMap = (days.find((d) => d.linkMap) || {}).linkMap || String(input.linkMap || '').trim();
  const tongChiTho = days.reduce((s, d) => s + (Number(d.chiTho) || 0), 0);
  const conChuaChiTho = days.reduce((s, d) => s + (d.daChiTho ? 0 : Number(d.chiTho) || 0), 0);
  const tongTien = Math.max(0, Number(input.tongTien) || 0);
  const daThanhToan = Math.max(0, Number(input.daThanhToan) || 0);

  const showRef = doc(db, 'studios', uid, 'shows', id);

  let existingCreatedAt = null;
  let existingNgayTao = todayStr;
  let existingEventId = '';
  let existingCalEventIds: string[] = [];
  if (!isNew) {
    try {
      const snap = await getDoc(showRef);
      if (snap.exists()) {
        const old = snap.data() as ShowRecord;
        existingCreatedAt = old.createdAt || null;
        existingNgayTao = old.ngayTao || todayStr;
        existingEventId = old.eventId || '';
        existingCalEventIds = Array.isArray(old.googleCalendarEventIds)
          ? old.googleCalendarEventIds.filter((x) => typeof x === 'string' && x.trim())
          : [];
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `studios/${uid}/shows/${id}`);
    }
  }

  const nextCalEventIds = Array.isArray(input.googleCalendarEventIds)
    ? input.googleCalendarEventIds.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 30)
    : existingCalEventIds;
  const nextEventId =
    input.eventId !== undefined && input.eventId !== ''
      ? String(input.eventId).trim().slice(0, 500)
      : nextCalEventIds.length > 0
      ? nextCalEventIds.join('||').slice(0, 500)
      : existingEventId.slice(0, 500);

  const showMode: ShowMode = input.mode || 'wedding';
  const serviceCategory: ServiceCategory | undefined =
    showMode === 'wedding' ? normalizeServiceCategory(input.serviceCategory) : undefined;

  const payload: Record<string, unknown> = {
    id,
    ownerUid: uid,
    mode: showMode,
    tenKhach: input.tenKhach.trim().slice(0, 200),
    sdt: String(input.sdt || '').trim().slice(0, 32),
    ngayChup: firstDay.ngay.slice(0, 16),
    gioBatDau: firstDay.tu.slice(0, 10),
    gioKetThuc: firstDay.den.slice(0, 10),
    diaDiem: summaryDiaDiem.slice(0, 500),
    linkMap: firstMap.slice(0, 500),
    goiChup: summaryGoi.slice(0, 300),
    tongTien,
    daThanhToan,
    trangThai: input.trangThai || 'Đã cọc',
    ghiChu: String(input.ghiChu || '').trim().slice(0, 2000),
    eventId: nextEventId,
    googleCalendarEventIds: nextCalEventIds,
    ngayTao: existingNgayTao.slice(0, 16),
    thoChup: summaryTho.slice(0, 300),
    sanPham: String(input.sanPham || '').trim().slice(0, 3000),
    lichChiTiet: days.slice(0, 30),
    tongChiTho,
    conChuaChiTho,
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (serviceCategory) {
    payload.serviceCategory = serviceCategory;
    if (serviceCategory === 'Baby / Gia đình') {
      const bName = String(input.babyName || '').trim().slice(0, 150);
      const pName = String(input.parentName || '').trim().slice(0, 150);
      if (bName) payload.babyName = bName;
      if (pName) payload.parentName = pName;
    }
  }

  try {
    await setDoc(showRef, payload);
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `studios/${uid}/shows/${id}`);
  }

  if (isNew && input.autoLogDeposit && daThanhToan > 0) {
    const txId = makeShortId('TC');
    const txRef = doc(db, 'studios', uid, 'transactions', txId);
    try {
      await setDoc(txRef, {
        id: txId,
        ownerUid: uid,
        ngay: todayStr,
        loai: 'Thu' as TransactionType,
        hangMuc: getShowIncomeCategory(showMode, serviceCategory),
        soTien: daThanhToan,
        showId: id,
        tenShow: `${input.tenKhach.trim()} (${firstDay.ngay})`.slice(0, 240),
        ghiChu:
          showMode === 'subcontract'
            ? 'Tự động ghi tiền công nhận trước khi nhận show gia công'
            : 'Tự động ghi tiền cọc khi nhận show',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `studios/${uid}/transactions/${txId}`);
    }
  }

  const savedSnap = await getDoc(showRef);
  return savedSnap.data() as ShowRecord;
}

export async function completeShowInFirestore(
  uid: string,
  payload: {
    show: ShowRecord;
    ngayThanhToan: string;
    ghiChuThanhToan: string;
    tienDonate: number;
    ghiChuDonate: string;
    autoLogCrewPay: boolean;
    ngayChiTho: string;
  }
): Promise<void> {
  const { show } = payload;
  const todayStr = todayISO();
  const payDate = payload.ngayThanhToan || todayStr;
  const crewPayDate = payload.ngayChiTho || payDate;
  const conLai = Math.max(0, (show.tongTien || 0) - (show.daThanhToan || 0));
  const tenShowLabel = `${show.tenKhach} (${show.ngayChup})`.slice(0, 240);

  const updatedDays = show.lichChiTiet.map((d) => ({ ...d }));
  const batch = writeBatch(db);

  if (payload.autoLogCrewPay) {
    updatedDays.forEach((d, idx) => {
      if (Number(d.chiTho) > 0 && !d.daChiTho) {
        const crewTxId = makeShortId('TC');
        const dayTag =
          updatedDays.length > 1 ? `Ngày ${idx + 1} (${d.ngay})` : `Ngày ${d.ngay}`;
        const crewNote = [
          'Chi cast thợ',
          d.thoChup ? `(${d.thoChup})` : '',
          dayTag,
          d.goiChup ? `- ${d.goiChup}` : '',
        ]
          .filter(Boolean)
          .join(' ')
          .slice(0, 1000);

        batch.set(doc(db, 'studios', uid, 'transactions', crewTxId), {
          id: crewTxId,
          ownerUid: uid,
          ngay: crewPayDate,
          loai: 'Chi',
          hangMuc: 'Tiền cast thợ',
          soTien: Number(d.chiTho),
          showId: show.id,
          tenShow: tenShowLabel,
          ghiChu: crewNote,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        d.daChiTho = true;
      }
    });
  }

  if (conLai > 0) {
    const settleId = makeShortId('TC');
    batch.set(doc(db, 'studios', uid, 'transactions', settleId), {
      id: settleId,
      ownerUid: uid,
      ngay: payDate,
      loai: 'Thu',
      hangMuc: getShowIncomeCategory(show.mode, show.serviceCategory),
      soTien: conLai,
      showId: show.id,
      tenShow: tenShowLabel,
      ghiChu: (payload.ghiChuThanhToan || 'Hoàn thành show - Nhận đủ phần còn lại').slice(0, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (payload.tienDonate > 0) {
    const tipId = makeShortId('TC');
    batch.set(doc(db, 'studios', uid, 'transactions', tipId), {
      id: tipId,
      ownerUid: uid,
      ngay: payDate,
      loai: 'Thu',
      hangMuc: 'Tiền lì xì / Cafe',
      soTien: Number(payload.tienDonate),
      showId: show.id,
      tenShow: tenShowLabel,
      ghiChu: (payload.ghiChuDonate || 'Dâu rể gửi lì xì / cafe').slice(0, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const newConChuaChi = updatedDays.reduce(
    (sum, d) => sum + (d.daChiTho ? 0 : Number(d.chiTho) || 0),
    0
  );

  batch.update(doc(db, 'studios', uid, 'shows', show.id), {
    daThanhToan: show.tongTien,
    trangThai: 'Hoàn tất',
    lichChiTiet: updatedDays,
    conChuaChiTho: newConChuaChi,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `studios/${uid}/shows/${show.id}`);
  }
}

export async function markShowDeliveredInFirestore(
  uid: string,
  showId: string
): Promise<void> {
  const showRef = doc(db, 'studios', uid, 'shows', showId);
  try {
    await updateDoc(showRef, {
      trangThai: 'Đã giao file (Chưa tất toán)' as ShowStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `studios/${uid}/shows/${showId}`);
  }
}

export async function updateShowCalendarEventIdsInFirestore(
  uid: string,
  showId: string,
  eventIds: string[]
): Promise<void> {
  const cleanIds = Array.from(
    new Set(eventIds.map((id) => String(id || '').trim()).filter(Boolean))
  ).slice(0, 30);
  const showRef = doc(db, 'studios', uid, 'shows', showId);
  try {
    await updateDoc(showRef, {
      googleCalendarEventIds: cleanIds,
      eventId: cleanIds.join('||').slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `studios/${uid}/shows/${showId}`);
  }
}

export async function deleteShowInFirestore(uid: string, showId: string): Promise<void> {
  const path = `studios/${uid}/shows/${showId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface BatchTransactionInput {
  id?: string;
  ngay: string;
  loai: TransactionType;
  showId: string;
  tenShow: string;
  items: { hangMuc: string; soTien: number; ghiChu: string }[];
  markCrewPaidDays: number[];
}

export async function saveTransactionsBatchInFirestore(
  uid: string,
  payload: BatchTransactionInput
): Promise<void> {
  const validItems = payload.items.filter(
    (it) => Number(it.soTien) > 0 && it.hangMuc.trim().length > 0
  );
  if (!validItems.length) return;

  const batch = writeBatch(db);
  let startIndex = 0;

  if (payload.id) {
    const first = validItems[0];
    const txRef = doc(db, 'studios', uid, 'transactions', payload.id);
    batch.update(txRef, {
      ngay: payload.ngay.slice(0, 16),
      loai: payload.loai,
      hangMuc: first.hangMuc.trim().slice(0, 200),
      soTien: Number(first.soTien) || 0,
      showId: (payload.showId || '').slice(0, 64),
      tenShow: (payload.tenShow || '').slice(0, 240),
      ghiChu: (first.ghiChu || '').trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
    startIndex = 1;
  }

  for (let i = startIndex; i < validItems.length; i++) {
    const item = validItems[i];
    const txId = makeShortId('TC');
    const txRef = doc(db, 'studios', uid, 'transactions', txId);
    batch.set(txRef, {
      id: txId,
      ownerUid: uid,
      ngay: payload.ngay.slice(0, 16),
      loai: payload.loai,
      hangMuc: item.hangMuc.trim().slice(0, 200),
      soTien: Number(item.soTien) || 0,
      showId: (payload.showId || '').slice(0, 64),
      tenShow: (payload.tenShow || '').slice(0, 240),
      ghiChu: (item.ghiChu || '').trim().slice(0, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (payload.showId && payload.markCrewPaidDays.length > 0) {
    const showRef = doc(db, 'studios', uid, 'shows', payload.showId);
    const showSnap = await getDoc(showRef);
    if (showSnap.exists()) {
      const showData = showSnap.data() as ShowRecord;
      const updatedDays = showData.lichChiTiet.map((d) => ({ ...d }));
      let changed = false;
      payload.markCrewPaidDays.forEach((dayIdx) => {
        if (updatedDays[dayIdx] && !updatedDays[dayIdx].daChiTho) {
          updatedDays[dayIdx].daChiTho = true;
          changed = true;
        }
      });
      if (changed) {
        const newConChuaChi = updatedDays.reduce(
          (sum, d) => sum + (d.daChiTho ? 0 : Number(d.chiTho) || 0),
          0
        );
        batch.update(showRef, {
          lichChiTiet: updatedDays,
          conChuaChiTho: newConChuaChi,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `studios/${uid}/transactions`);
  }
}

export async function deleteTransactionInFirestore(uid: string, txId: string): Promise<void> {
  const path = `studios/${uid}/transactions/${txId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function savePackageInFirestore(
  uid: string,
  pkg: { id?: string; tenGoi: string; giaMacDinh: number; sanPham: string; sortOrder?: number }
): Promise<void> {
  const isNew = !pkg.id;
  const id = isNew ? makeShortId('GOI') : pkg.id!;
  const ref = doc(db, 'studios', uid, 'packages', id);

  if (isNew) {
    try {
      await setDoc(ref, {
        id,
        ownerUid: uid,
        tenGoi: pkg.tenGoi.trim().slice(0, 200),
        giaMacDinh: Math.max(0, Number(pkg.giaMacDinh) || 0),
        sanPham: pkg.sanPham.trim().slice(0, 3000),
        sortOrder: pkg.sortOrder || 999,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `studios/${uid}/packages/${id}`);
    }
  } else {
    try {
      await updateDoc(ref, {
        tenGoi: pkg.tenGoi.trim().slice(0, 200),
        giaMacDinh: Math.max(0, Number(pkg.giaMacDinh) || 0),
        sanPham: pkg.sanPham.trim().slice(0, 3000),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `studios/${uid}/packages/${id}`);
    }
  }
}

export async function deletePackageInFirestore(uid: string, pkgId: string): Promise<void> {
  const path = `studios/${uid}/packages/${pkgId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveStudioSettingsInFirestore(
  uid: string,
  settings: StudioSettings
): Promise<void> {
  const settingsRef = doc(db, 'studios', uid, 'settings', 'profile');
  const studioRef = doc(db, 'studios', uid);
  const batch = writeBatch(db);

  const cleanLogoUrl = (settings.logoUrl || '').trim();
  const safeLogoUrl =
    cleanLogoUrl === '' ||
    (cleanLogoUrl.length <= 140000 &&
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(cleanLogoUrl))
      ? cleanLogoUrl
      : '';

  batch.set(settingsRef, {
    brandName: settings.brandName.trim().slice(0, 120) || DEFAULT_BRAND_NAME,
    phone: settings.phone.trim().slice(0, 32),
    bankCode: settings.bankCode.trim().slice(0, 32),
    bankName: settings.bankName.trim().slice(0, 120),
    accountNumber: settings.accountNumber.trim().slice(0, 40),
    accountHolder: settings.accountHolder.trim().slice(0, 120),
    defaultCalendarId: (settings.defaultCalendarId || 'primary').trim().slice(0, 120),
    autoSyncGoogleCalendar: settings.autoSyncGoogleCalendar !== false,
    logoUrl: safeLogoUrl,
    updatedAt: serverTimestamp(),
  });

  batch.update(studioRef, {
    studioName: settings.brandName.trim().slice(0, 120) || DEFAULT_BRAND_NAME,
    phone: settings.phone.trim().slice(0, 32),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `studios/${uid}/settings/profile`);
  }
}

export async function updateStudioSelectedServiceCategories(
  uid: string,
  categories: ServiceCategory[]
): Promise<string[]> {
  const slugs = toServiceCategorySlugs(categories);
  const studioRef = doc(db, 'studios', uid);
  try {
    await updateDoc(studioRef, {
      selectedServiceCategories: slugs,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `studios/${uid}`);
  }
  return slugs;
}

export async function adminResetStudioSelectedServiceCategories(
  studioUid: string
): Promise<void> {
  const studioRef = doc(db, 'studios', studioUid);
  try {
    await updateDoc(studioRef, {
      selectedServiceCategories: [],
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `studios/${studioUid}`);
  }
}

// ==================== SUPER ADMIN OPERATIONS ====================
export async function fetchAllStudiosForAdmin(): Promise<StudioAccount[]> {
  try {
    const snap = await getDocs(query(collection(db, 'studios'), limit(500)));
    return snap.docs
      .map((d) => d.data() as StudioAccount)
      .sort((a, b) => {
        const am = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const bm = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return bm - am;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'studios');
  }
}

export function subscribeAllStudiosForAdmin(
  onList: (studios: StudioAccount[]) => void,
  onError?: () => void
): () => void {
  const q = query(collection(db, 'studios'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as StudioAccount)
        .sort((a, b) => {
          const am = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
          const bm = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
          return bm - am;
        });
      onList(list);
    },
    (err) => {
      onError?.();
      try {
        handleFirestoreError(err, OperationType.LIST, 'studios');
      } catch {
        // Already logged
      }
    }
  );
}

export async function fetchStudioMetricsForAdmin(
  studioUids: string[]
): Promise<Record<string, StudioEngagementMetrics>> {
  const uniqueUids = Array.from(new Set(studioUids.filter(Boolean)));
  const result: Record<string, StudioEngagementMetrics> = {};
  if (uniqueUids.length === 0) return result;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthStartTs = Timestamp.fromDate(monthStart);
  const sevenDaysAgoTs = Timestamp.fromDate(new Date(now.getTime() - 7 * 86400000));

  const safeCount = async (q: ReturnType<typeof query>): Promise<number> => {
    try {
      const snap = await getCountFromServer(q);
      return Number(snap.data().count) || 0;
    } catch {
      return 0;
    }
  };

  const CHUNK_SIZE = 6;
  for (let i = 0; i < uniqueUids.length; i += CHUNK_SIZE) {
    const chunk = uniqueUids.slice(i, i + CHUNK_SIZE);
    const settled = await Promise.allSettled(
      chunk.map(async (uid) => {
        const showsRef = collection(db, 'studios', uid, 'shows');
        const txRef = collection(db, 'studios', uid, 'transactions');

        const [totalShows, showsThisMonth, showsLast7d, totalTransactions, txLast7d] =
          await Promise.all([
            safeCount(query(showsRef)),
            safeCount(query(showsRef, where('createdAt', '>=', monthStartTs))),
            safeCount(query(showsRef, where('createdAt', '>=', sevenDaysAgoTs))),
            safeCount(query(txRef)),
            safeCount(query(txRef, where('createdAt', '>=', sevenDaysAgoTs))),
          ]);

        return {
          uid,
          metrics: {
            totalShows,
            showsThisMonth,
            showsLast7d,
            totalTransactions,
            txLast7d,
          } satisfies StudioEngagementMetrics,
        };
      })
    );

    for (const item of settled) {
      if (item.status === 'fulfilled') {
        result[item.value.uid] = item.value.metrics;
      }
    }
  }

  return result;
}

export async function fetchAdminTelegramConfig(): Promise<TelegramNotifyConfig> {
  const ref = doc(db, 'system_config', 'telegram_notify');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Partial<TelegramNotifyConfig>;
      return {
        botToken: typeof data.botToken === 'string' ? data.botToken : '',
        chatId: typeof data.chatId === 'string' ? data.chatId : '',
        notifyNewStudio:
          typeof data.notifyNewStudio === 'boolean' ? data.notifyNewStudio : true,
        notifyPaymentRequest:
          typeof data.notifyPaymentRequest === 'boolean'
            ? data.notifyPaymentRequest
            : true,
        updatedAt: data.updatedAt,
      };
    }
  } catch {
    // Default empty config when not initialized yet
  }
  return {
    botToken: '',
    chatId: '',
    notifyNewStudio: true,
    notifyPaymentRequest: true,
  };
}

export async function saveAdminTelegramConfig(
  config: Omit<TelegramNotifyConfig, 'updatedAt'>
): Promise<void> {
  const ref = doc(db, 'system_config', 'telegram_notify');
  try {
    await setDoc(ref, {
      botToken: config.botToken.trim().slice(0, 200),
      chatId: config.chatId.trim().slice(0, 64),
      notifyNewStudio: Boolean(config.notifyNewStudio),
      notifyPaymentRequest: Boolean(config.notifyPaymentRequest),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_config/telegram_notify');
  }
}

export interface AdminNotificationsStateData {
  seenUserIds: string[];
  seenPaymentIds: string[];
  seenAllUsersBeforeMs: number;
  seenAllPaymentsBeforeMs: number;
}

export function subscribeAdminNotificationsState(
  onData: (state: AdminNotificationsStateData | null) => void,
  onError?: () => void
): () => void {
  const ref = doc(db, 'system_config', 'admin_notifications_state');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const raw = snap.data() as Record<string, unknown>;
      const toMs = (val: unknown): number => {
        if (!val) return 0;
        if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, val);
        const maybeTs = val as { toMillis?: () => number };
        if (typeof maybeTs.toMillis === 'function') return Math.max(0, maybeTs.toMillis());
        return 0;
      };
      onData({
        seenUserIds: Array.isArray(raw.seenUserIds)
          ? Array.from(new Set(raw.seenUserIds.map(String).filter(Boolean))).slice(-1000)
          : [],
        seenPaymentIds: Array.isArray(raw.seenPaymentIds)
          ? Array.from(new Set(raw.seenPaymentIds.map(String).filter(Boolean))).slice(-1000)
          : [],
        seenAllUsersBeforeMs: toMs(raw.seenAllUsersBefore),
        seenAllPaymentsBeforeMs: toMs(raw.seenAllPaymentsBefore),
      });
    },
    (err) => {
      onError?.();
      try {
        handleFirestoreError(err, OperationType.GET, 'system_config/admin_notifications_state');
      } catch {
        // Logged
      }
    }
  );
}

export async function saveAdminNotificationsState(
  state: AdminNotificationsStateData
): Promise<void> {
  const ref = doc(db, 'system_config', 'admin_notifications_state');
  try {
    await setDoc(ref, {
      seenUserIds: Array.from(
        new Set(state.seenUserIds.map((x) => String(x || '').trim()).filter(Boolean))
      ).slice(-1000),
      seenPaymentIds: Array.from(
        new Set(state.seenPaymentIds.map((x) => String(x || '').trim()).filter(Boolean))
      ).slice(-1000),
      seenAllUsersBefore: Timestamp.fromMillis(Math.max(0, Math.round(state.seenAllUsersBeforeMs || 0))),
      seenAllPaymentsBefore: Timestamp.fromMillis(
        Math.max(0, Math.round(state.seenAllPaymentsBeforeMs || 0))
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_config/admin_notifications_state');
  }
}

function normalizePricingDoc(raw?: Partial<PricingConfig> | null): PricingConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_PRICING_CONFIG;
  const toNonNeg = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
  };
  const toDays = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 1 ? Math.round(n) : fallback;
  };
  return {
    freeShowLimit: toNonNeg(raw.freeShowLimit, DEFAULT_PRICING_CONFIG.freeShowLimit),
    monthlyPrice: toNonNeg(raw.monthlyPrice, DEFAULT_PRICING_CONFIG.monthlyPrice),
    monthlyDays: toDays(raw.monthlyDays, DEFAULT_PRICING_CONFIG.monthlyDays),
    monthlyOriginalPrice: toNonNeg(raw.monthlyOriginalPrice, 0),
    yearlyPrice: toNonNeg(raw.yearlyPrice, DEFAULT_PRICING_CONFIG.yearlyPrice),
    yearlyDays: toDays(raw.yearlyDays, DEFAULT_PRICING_CONFIG.yearlyDays),
    yearlyOriginalPrice: toNonNeg(raw.yearlyOriginalPrice, 0),
    lifetimePrice: toNonNeg(raw.lifetimePrice, DEFAULT_PRICING_CONFIG.lifetimePrice),
    lifetimeOriginalPrice: toNonNeg(raw.lifetimeOriginalPrice, 0),
    updatedAt: raw.updatedAt,
  };
}

export function subscribePricingConfig(
  onData: (config: PricingConfig) => void
): () => void {
  const ref = doc(db, 'system_config', 'pricing');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData(normalizePricingDoc(snap.data() as Partial<PricingConfig>));
      } else {
        onData(DEFAULT_PRICING_CONFIG);
      }
    },
    () => {
      onData(DEFAULT_PRICING_CONFIG);
    }
  );
}

export async function saveAdminPricingConfig(
  config: Omit<PricingConfig, 'updatedAt'>
): Promise<void> {
  const ref = doc(db, 'system_config', 'pricing');
  const clamp = (val: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(Number(val) || 0)));

  try {
    await setDoc(ref, {
      freeShowLimit: clamp(config.freeShowLimit, 0, 1000),
      monthlyPrice: clamp(config.monthlyPrice, 0, 50000000),
      monthlyDays: clamp(config.monthlyDays, 1, 3650),
      monthlyOriginalPrice: clamp(config.monthlyOriginalPrice || 0, 0, 50000000),
      yearlyPrice: clamp(config.yearlyPrice, 0, 50000000),
      yearlyDays: clamp(config.yearlyDays, 1, 3650),
      yearlyOriginalPrice: clamp(config.yearlyOriginalPrice || 0, 0, 50000000),
      lifetimePrice: clamp(config.lifetimePrice, 0, 50000000),
      lifetimeOriginalPrice: clamp(config.lifetimeOriginalPrice || 0, 0, 50000000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_config/pricing');
  }
}

export function subscribeAppInfoConfig(
  onData: (config: AppInfoConfig) => void
): () => void {
  const ref = doc(db, 'system_config', 'app_info');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const raw = snap.data() as Partial<AppInfoConfig>;
        onData({
          latestVersion:
            typeof raw.latestVersion === 'string' && raw.latestVersion.trim()
              ? raw.latestVersion.trim()
              : DEFAULT_APP_INFO_CONFIG.latestVersion,
          changelog: typeof raw.changelog === 'string' ? raw.changelog : '',
          updatedAt: raw.updatedAt,
        });
      } else {
        onData(DEFAULT_APP_INFO_CONFIG);
      }
    },
    () => {
      onData(DEFAULT_APP_INFO_CONFIG);
    }
  );
}

export async function saveAdminAppInfoConfig(
  config: Omit<AppInfoConfig, 'updatedAt'>
): Promise<void> {
  const ref = doc(db, 'system_config', 'app_info');
  try {
    await setDoc(ref, {
      latestVersion: (config.latestVersion || DEFAULT_APP_INFO_CONFIG.latestVersion)
        .trim()
        .slice(0, 32),
      changelog: (config.changelog || '').trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_config/app_info');
  }
}

export async function adminSetStudioLicenseDirect(
  studioUid: string,
  payload: {
    plan: StudioAccount['plan'];
    expiresAtMs: number;
    isLocked?: boolean;
  }
): Promise<void> {
  const studioRef = doc(db, 'studios', studioUid);
  const updateData: Record<string, unknown> = {
    plan: payload.plan,
    expiresAt: Timestamp.fromMillis(payload.expiresAtMs),
    updatedAt: serverTimestamp(),
  };
  if (typeof payload.isLocked === 'boolean') {
    updateData.isLocked = payload.isLocked;
  }
  try {
    await updateDoc(studioRef, updateData);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `studios/${studioUid}`);
  }
}

export async function adminUpdateStudioLicense(
  studio: StudioAccount,
  action: 'set_free' | 'add_30d' | 'add_1y' | 'lifetime' | 'toggle_lock',
  pricingConfig?: PricingConfig
): Promise<void> {
  const studioRef = doc(db, 'studios', studio.uid);
  const currentExpMs = studio.expiresAt?.toMillis ? studio.expiresAt.toMillis() : Date.now();
  const baseMs = Math.max(Date.now(), currentExpMs);
  const monthlyDays = Math.max(1, Math.round(Number(pricingConfig?.monthlyDays) || 30));
  const yearlyDays = Math.max(1, Math.round(Number(pricingConfig?.yearlyDays) || 365));

  let nextPlan = studio.plan;
  let nextExp = studio.expiresAt;
  let nextLocked = studio.isLocked;

  if (action === 'set_free') {
    nextPlan = 'free';
    nextExp = Timestamp.fromMillis(Date.now());
    nextLocked = false;
  } else if (action === 'add_30d') {
    nextPlan = 'monthly';
    nextExp = Timestamp.fromMillis(baseMs + monthlyDays * 86400000);
    nextLocked = false;
  } else if (action === 'add_1y') {
    nextPlan = 'yearly';
    nextExp = Timestamp.fromMillis(baseMs + yearlyDays * 86400000);
    nextLocked = false;
  } else if (action === 'lifetime') {
    nextPlan = 'lifetime';
    nextExp = Timestamp.fromMillis(Date.now() + 36500 * 86400000);
    nextLocked = false;
  } else if (action === 'toggle_lock') {
    nextLocked = !studio.isLocked;
  }

  try {
    await updateDoc(studioRef, {
      plan: nextPlan,
      expiresAt: nextExp,
      isLocked: nextLocked,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `studios/${studio.uid}`);
  }
}

export async function saveAdminBillingConfig(config: BillingConfig): Promise<void> {
  const billingRef = doc(db, 'appConfig', 'billing');
  try {
    await setDoc(billingRef, {
      bankCode: config.bankCode.trim().slice(0, 32),
      bankName: config.bankName.trim().slice(0, 120),
      accountNumber: config.accountNumber.trim().slice(0, 40),
      accountHolder: config.accountHolder.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'appConfig/billing');
  }
}

// ==================== PAYMENT REQUESTS (VIETQR APPROVAL FLOW) ====================
export async function fetchMyPendingPaymentRequest(uid: string): Promise<PaymentRequest | null> {
  try {
    const snap = await getDocs(
      query(collection(db, 'payment_requests'), where('uid', '==', uid), limit(30))
    );
    const list = snap.docs
      .map((d) => ({ ...(d.data() as Omit<PaymentRequest, 'id'>), id: d.id }))
      .filter((r) => r.status === 'pending')
      .sort((a, b) => {
        const am = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const bm = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return bm - am;
      });
    return list[0] || null;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payment_requests');
  }
}

export async function submitPaymentRequest(input: {
  uid: string;
  studioName: string;
  email: string;
  phone: string;
  plan: 'monthly' | 'yearly' | 'lifetime';
  planName: string;
  amount: number;
  transferMemo: string;
}): Promise<{ alreadyPending: boolean; request: PaymentRequest }> {
  const existingPending = await fetchMyPendingPaymentRequest(input.uid);
  if (existingPending) {
    return { alreadyPending: true, request: existingPending };
  }

  const reqId = makeShortId('PR');
  const reqRef = doc(db, 'payment_requests', reqId);
  const payload = {
    uid: input.uid.slice(0, 128),
    studioName: (input.studioName.trim() || 'Studio').slice(0, 120),
    email: (input.email.trim() || `${input.uid}@studio.local`).slice(0, 200),
    phone: (input.phone || '').trim().slice(0, 32),
    plan: input.plan,
    planName: input.planName.trim().slice(0, 100),
    amount: Math.max(1, Math.round(Number(input.amount) || 0)),
    transferMemo: input.transferMemo.trim().slice(0, 100),
    status: 'pending' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(reqRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `payment_requests/${reqId}`);
  }

  void notifyServerTelegramEvent(auth.currentUser, {
    kind: 'payment_request',
    requestId: reqId,
    studioName: payload.studioName,
    phone: payload.phone,
    planName: payload.planName,
    amount: payload.amount,
    transferMemo: payload.transferMemo,
  });

  const savedSnap = await getDoc(reqRef);
  return {
    alreadyPending: false,
    request: { ...(savedSnap.data() as Omit<PaymentRequest, 'id'>), id: reqId },
  };
}

export async function fetchAllPaymentRequestsForAdmin(): Promise<PaymentRequest[]> {
  try {
    const snap = await getDocs(query(collection(db, 'payment_requests'), limit(300)));
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<PaymentRequest, 'id'>), id: d.id }))
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        const am = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const bm = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return bm - am;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payment_requests');
  }
}

export function subscribeAllPaymentRequestsForAdmin(
  onList: (requests: PaymentRequest[]) => void,
  onError?: () => void
): () => void {
  const q = query(collection(db, 'payment_requests'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ ...(d.data() as Omit<PaymentRequest, 'id'>), id: d.id }))
        .sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          const am = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
          const bm = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
          return bm - am;
        });
      onList(list);
    },
    (err) => {
      onError?.();
      try {
        handleFirestoreError(err, OperationType.LIST, 'payment_requests');
      } catch {
        // Already logged
      }
    }
  );
}

export function subscribePendingPaymentRequestsCount(
  onCount: (count: number) => void
): () => void {
  const q = query(
    collection(db, 'payment_requests'),
    where('status', '==', 'pending'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onCount(snap.size);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'payment_requests');
    }
  );
}

export async function approvePaymentRequest(
  req: PaymentRequest,
  pricingConfig?: PricingConfig
): Promise<void> {
  const studioRef = doc(db, 'studios', req.uid);
  const reqRef = doc(db, 'payment_requests', req.id);
  const monthlyDays = Math.max(1, Math.round(Number(pricingConfig?.monthlyDays) || 30));
  const yearlyDays = Math.max(1, Math.round(Number(pricingConfig?.yearlyDays) || 365));

  let studioSnap;
  try {
    studioSnap = await getDoc(studioRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `studios/${req.uid}`);
  }

  const batch = writeBatch(db);
  if (studioSnap.exists()) {
    const studioData = studioSnap.data() as StudioAccount;
    const currentExpMs = studioData.expiresAt?.toMillis ? studioData.expiresAt.toMillis() : Date.now();
    const baseMs = Math.max(Date.now(), currentExpMs);

    let nextPlan: StudioAccount['plan'] = req.plan;
    let nextExp = Timestamp.fromMillis(baseMs);

    if (req.plan === 'monthly') {
      nextPlan = 'monthly';
      nextExp = Timestamp.fromMillis(baseMs + monthlyDays * 86400000);
    } else if (req.plan === 'yearly') {
      nextPlan = 'yearly';
      nextExp = Timestamp.fromMillis(baseMs + yearlyDays * 86400000);
    } else {
      nextPlan = 'lifetime';
      nextExp = Timestamp.fromMillis(Date.now() + 36500 * 86400000);
    }

    batch.update(studioRef, {
      plan: nextPlan,
      expiresAt: nextExp,
      isLocked: false,
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(reqRef, {
    status: 'approved',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_requests/${req.id}`);
  }
}

export async function rejectPaymentRequest(reqId: string): Promise<void> {
  const reqRef = doc(db, 'payment_requests', reqId);
  try {
    await updateDoc(reqRef, {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_requests/${reqId}`);
  }
}

// ==================== LEGACY GOOGLE SHEETS JSON IMPORT ====================
export interface LegacyJsonShowDay {
  ngay?: unknown;
  tu?: unknown;
  den?: unknown;
  noiDung?: unknown;
  diaDiem?: unknown;
  linkMap?: unknown;
  goiChup?: unknown;
  price?: unknown;
  thoChup?: unknown;
  chiTho?: unknown;
  daChiTho?: unknown;
}

export interface LegacyJsonShow {
  id?: unknown;
  mode?: unknown;
  tenKhach?: unknown;
  sdt?: unknown;
  ngayChup?: unknown;
  gioBatDau?: unknown;
  gioKetThuc?: unknown;
  diaDiem?: unknown;
  goiChup?: unknown;
  tongTien?: unknown;
  daThanhToan?: unknown;
  trangThai?: unknown;
  ghiChu?: unknown;
  eventId?: unknown;
  linkMap?: unknown;
  thoChup?: unknown;
  sanPham?: unknown;
  ngayTao?: unknown;
  noiDung?: unknown;
  lichChiTiet?: LegacyJsonShowDay[] | unknown;
}

export interface LegacyJsonTransaction {
  id?: unknown;
  ngay?: unknown;
  loai?: unknown;
  hangMuc?: unknown;
  soTien?: unknown;
  showId?: unknown;
  tenShow?: unknown;
  ghiChu?: unknown;
}

export interface LegacyJsonPackage {
  id?: unknown;
  tenGoi?: unknown;
  giaMacDinh?: unknown;
  sanPham?: unknown;
  sortOrder?: unknown;
}

export interface LegacyJsonPayload {
  shows?: LegacyJsonShow[];
  transactions?: LegacyJsonTransaction[];
  packages?: LegacyJsonPackage[];
}

export interface ImportLegacyProgress {
  processed: number;
  total: number;
  phaseText: string;
}

export interface ImportLegacyResult {
  showsCount: number;
  transactionsCount: number;
  packagesCount: number;
  totalCount: number;
}

function sanitizeFirestoreDocId(rawId: unknown, fallbackPrefix: string, index: number): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  if (cleaned) return cleaned;
  return `${fallbackPrefix}-IMP-${String(index + 1).padStart(4, '0')}`;
}

function normalizeLegacyDateStr(raw: unknown, fallbackDate: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallbackDate;

  // yyyy-MM-dd or ISO yyyy-MM-ddTHH:mm:ss...
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // dd/MM/yyyy or dd-MM-yyyy
  const vnMatch = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})/);
  if (vnMatch) {
    return `${vnMatch[3]}-${vnMatch[2].padStart(2, '0')}-${vnMatch[1].padStart(2, '0')}`;
  }

  return fallbackDate;
}

function normalizeLegacyTimeStr(raw: unknown, fallbackTime: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallbackTime;
  const m = s.match(/^(\d{1,2})[:hH](\d{1,2})/);
  if (m) {
    return `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}`;
  }
  return s.slice(0, 10) || fallbackTime;
}

function mapLegacyShowStatus(rawStatus: unknown): { status: ShowStatus; extraNote?: string } {
  const s = String(rawStatus || '').trim();
  const lower = s.toLowerCase();
  if (lower.includes('hoàn tất') || lower.includes('hoan tat')) {
    return { status: 'Hoàn tất' };
  }
  if (lower.includes('hủy') || lower.includes('huy')) {
    return { status: 'Hủy' };
  }
  if (lower.includes('đã giao file') || lower.includes('da giao file')) {
    return { status: 'Đã giao file (Chưa tất toán)' };
  }
  if (lower.includes('hậu kì') || lower.includes('hậu kỳ') || lower.includes('hau ki')) {
    return { status: 'Đã chụp', extraNote: '[Đang hậu kì]' };
  }
  if (lower.includes('đã chụp') || lower.includes('da chup')) {
    return { status: 'Đã chụp' };
  }
  // Includes "Đã cọc", "Đã nhận lịch", or default
  return { status: 'Đã cọc' };
}

export async function importLegacyJsonToFirestore(
  uid: string,
  payload: LegacyJsonPayload,
  existingState: {
    shows: ShowRecord[];
    transactions: TransactionRecord[];
    packages: PackageRecord[];
  },
  onProgress?: (progress: ImportLegacyProgress) => void
): Promise<ImportLegacyResult> {
  const todayStr = todayISO();

  const existingShowsMap = new Map(existingState.shows.map((s) => [s.id, s]));
  const existingTxMap = new Map(existingState.transactions.map((t) => [t.id, t]));
  const existingPkgMap = new Map(existingState.packages.map((p) => [p.id, p]));

  const rawShows = Array.isArray(payload.shows) ? payload.shows : [];
  const rawTransactions = Array.isArray(payload.transactions) ? payload.transactions : [];
  const rawPackages = Array.isArray(payload.packages) ? payload.packages : [];

  type BatchOp = {
    ref: ReturnType<typeof doc>;
    data: Record<string, unknown>;
  };

  const ops: BatchOp[] = [];
  const seenShowIds = new Set<string>();
  const seenTxIds = new Set<string>();
  const seenPkgIds = new Set<string>();

  let showsCount = 0;
  let transactionsCount = 0;
  let packagesCount = 0;

  // 1. Map Shows
  rawShows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const id = sanitizeFirestoreDocId(raw.id, 'SH', idx);
    if (seenShowIds.has(id)) return;
    seenShowIds.add(id);

    const existing = existingShowsMap.get(id);
    const fallbackNgay = normalizeLegacyDateStr(raw.ngayChup, todayStr);
    const fallbackTu = normalizeLegacyTimeStr(raw.gioBatDau, '06:30');
    const fallbackDen = normalizeLegacyTimeStr(raw.gioKetThuc, '13:00');
    const fallbackGoi = String(raw.goiChup || '').trim();
    const fallbackTho = String(raw.thoChup || '').trim();
    const fallbackDiaDiem = String(raw.diaDiem || '').trim();
    const fallbackLinkMap = String(raw.linkMap || '').trim();

    let rawDaysInput = raw.lichChiTiet;
    if (typeof rawDaysInput === 'string' && rawDaysInput.trim()) {
      try {
        rawDaysInput = JSON.parse(rawDaysInput);
      } catch {
        rawDaysInput = null;
      }
    }

    const normalizedRawDays = Array.isArray(rawDaysInput)
      ? rawDaysInput
          .filter((d): d is LegacyJsonShowDay => Boolean(d && typeof d === 'object'))
          .map((d) => {
            const base = {
              ngay: normalizeLegacyDateStr(d.ngay, fallbackNgay),
              tu: normalizeLegacyTimeStr(d.tu, fallbackTu),
              den: normalizeLegacyTimeStr(d.den, fallbackDen),
              noiDung: String(d.noiDung || raw.noiDung || '').trim(),
              diaDiem: String(d.diaDiem || '').trim(),
              linkMap: String(d.linkMap || '').trim(),
              goiChup: String(d.goiChup || fallbackGoi || '').trim(),
              thoChup: String(d.thoChup || fallbackTho || '').trim(),
              chiTho: Math.max(0, Number(d.chiTho) || 0),
              daChiTho: Boolean(d.daChiTho),
            };
            if (d.price !== undefined && d.price !== null && d.price !== '') {
              const p = Number(d.price);
              if (Number.isFinite(p) && p >= 0) {
                return { ...base, price: Math.round(p) };
              }
            }
            return base;
          })
      : null;

    const days = parseScheduleList(
      normalizedRawDays && normalizedRawDays.length ? normalizedRawDays : null,
      fallbackNgay,
      fallbackTu,
      fallbackDen,
      fallbackGoi,
      fallbackTho,
      fallbackDiaDiem,
      fallbackLinkMap
    );

    if (days.length && raw.noiDung && !days[0].noiDung) {
      days[0].noiDung = String(raw.noiDung).trim();
    }

    const hasSubcontractTag =
      raw.mode === 'subcontract' ||
      /\[gia\s*công\]/i.test(String(raw.noiDung || '')) ||
      /\[gia\s*công\]/i.test(fallbackGoi) ||
      days.some((d) => /\[gia\s*công\]/i.test(d.noiDung || ''));

    const mode: ShowMode = hasSubcontractTag ? 'subcontract' : 'wedding';
    const firstDay = days[0];
    const summaryGoi = summarizeDaysPackages(days, fallbackGoi);
    const summaryTho = summarizeDaysCrew(days, fallbackTho);
    const summaryDiaDiem = summarizeDaysLocations(days, fallbackDiaDiem);
    const firstMap = (days.find((d) => d.linkMap) || {}).linkMap || fallbackLinkMap;
    const tongChiTho = days.reduce((s, d) => s + (Number(d.chiTho) || 0), 0);
    const conChuaChiTho = days.reduce((s, d) => s + (d.daChiTho ? 0 : Number(d.chiTho) || 0), 0);

    const { status, extraNote } = mapLegacyShowStatus(raw.trangThai);
    const baseNote = String(raw.ghiChu || '').trim();
    const combinedNote =
      extraNote && !baseNote.includes(extraNote)
        ? baseNote
          ? `${extraNote} ${baseNote}`
          : extraNote
        : baseNote;

    const docData: Record<string, unknown> = {
      id,
      ownerUid: uid,
      mode,
      tenKhach: (String(raw.tenKhach || '').trim() || 'Khách hàng').slice(0, 200),
      sdt: String(raw.sdt || '').trim().slice(0, 32),
      ngayChup: firstDay.ngay.slice(0, 16),
      gioBatDau: firstDay.tu.slice(0, 10),
      gioKetThuc: firstDay.den.slice(0, 10),
      diaDiem: summaryDiaDiem.slice(0, 500),
      linkMap: firstMap.slice(0, 500),
      goiChup: summaryGoi.slice(0, 300),
      tongTien: Math.max(0, Number(raw.tongTien) || 0),
      daThanhToan: Math.max(0, Number(raw.daThanhToan) || 0),
      trangThai: status,
      ghiChu: combinedNote.slice(0, 2000),
      eventId: String(raw.eventId || '').trim().slice(0, 500),
      ngayTao: (existing?.ngayTao || normalizeLegacyDateStr(raw.ngayTao, todayStr)).slice(0, 16),
      thoChup: summaryTho.slice(0, 300),
      sanPham: String(raw.sanPham || '').trim().slice(0, 3000),
      lichChiTiet: days.slice(0, 30),
      tongChiTho,
      conChuaChiTho,
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    ops.push({ ref: doc(db, 'studios', uid, 'shows', id), data: docData });
    showsCount += 1;
  });

  // 2. Map Transactions
  rawTransactions.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const id = sanitizeFirestoreDocId(raw.id, 'TC', idx);
    if (seenTxIds.has(id)) return;
    seenTxIds.add(id);

    const existing = existingTxMap.get(id);
    const rawLoai = String(raw.loai || '').trim().toLowerCase();
    const loai: TransactionType = rawLoai === 'chi' ? 'Chi' : 'Thu';

    const docData: Record<string, unknown> = {
      id,
      ownerUid: uid,
      ngay: normalizeLegacyDateStr(raw.ngay, todayStr).slice(0, 16),
      loai,
      hangMuc: (String(raw.hangMuc || '').trim() || 'Giao dịch').slice(0, 200),
      soTien: Math.max(0, Number(raw.soTien) || 0),
      showId: String(raw.showId || '').trim().slice(0, 64),
      tenShow: String(raw.tenShow || '').trim().slice(0, 240),
      ghiChu: String(raw.ghiChu || '').trim().slice(0, 1000),
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    ops.push({ ref: doc(db, 'studios', uid, 'transactions', id), data: docData });
    transactionsCount += 1;
  });

  // 3. Map Packages
  rawPackages.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const id = sanitizeFirestoreDocId(raw.id, 'GOI', idx);
    if (seenPkgIds.has(id)) return;
    seenPkgIds.add(id);

    const existing = existingPkgMap.get(id);
    const sortOrder =
      typeof raw.sortOrder === 'number'
        ? raw.sortOrder
        : existing?.sortOrder ?? idx + 1;

    const docData: Record<string, unknown> = {
      id,
      ownerUid: uid,
      tenGoi: (String(raw.tenGoi || '').trim() || `Gói chụp ${idx + 1}`).slice(0, 200),
      giaMacDinh: Math.max(0, Number(raw.giaMacDinh) || 0),
      sanPham: String(raw.sanPham || '').trim().slice(0, 3000),
      sortOrder: Math.max(0, Number(sortOrder) || 0),
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    ops.push({ ref: doc(db, 'studios', uid, 'packages', id), data: docData });
    packagesCount += 1;
  });

  const total = ops.length;
  onProgress?.({
    processed: 0,
    total,
    phaseText: total > 0 ? `Chuẩn bị nhập ${total} bản ghi...` : 'Không có bản ghi hợp lệ để nhập.',
  });

  const BATCH_SIZE = 400;
  for (let i = 0; i < ops.length; i += BATCH_SIZE) {
    const chunk = ops.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((op) => {
      batch.set(op.ref, op.data);
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `studios/${uid}/importBatch`);
    }
    const processed = Math.min(i + chunk.length, total);
    onProgress?.({
      processed,
      total,
      phaseText: `Đã nhập ${processed}/${total} bản ghi lên Firestore...`,
    });
  }

  return {
    showsCount,
    transactionsCount,
    packagesCount,
    totalCount: total,
  };
}
