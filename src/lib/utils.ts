import { ADMIN_EMAIL } from '../constants/packages';
import type {
  EffectivePlanType,
  LicenseStatus,
  PackageRecord,
  ServiceCategory,
  ShowDay,
  ShowMode,
  ShowRecord,
  StudioAccount,
  StudioSettings,
} from '../types';

export function isSuperAdminUser(email?: string | null, emailVerified?: boolean | null): boolean {
  if (!email || !emailVerified) return false;
  return email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

export function formatVN(n: number | string | undefined | null): string {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function formatMoneyInput(value: number | string | undefined | null): string {
  if (value === undefined || value === null || value === '') return '';
  const digits = String(value).replace(/[^\d]/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  if (normalized === '0') return '';
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function parseMoneyInput(raw: string): number {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return 0;
  const num = Number(digits);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

export function stripPhone(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw).replace(/\s+/g, '');
}

export function formatPhoneVN(raw: string | undefined | null): string {
  if (!raw) return '';
  const str = String(raw).trim();
  if (!str) return '';
  const hasPlus = str.startsWith('+');
  const digits = str.replace(/[^\d]/g, '');
  if (!digits) return '';

  // Keep international +84 formatted nicely if entered
  if (hasPlus) {
    if (digits.length <= 3) return `+${digits}`;
    if (digits.length <= 6) return `+${digits.slice(0, 2)} ${digits.slice(2)}`;
    if (digits.length <= 9) {
      return `+${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}`;
    }
    return `+${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 12)}`;
  }

  // Vietnam phone formatting: 4-3-3 (10 digits) or 4-3-4 (11 digits)
  const limited = digits.slice(0, 11);
  if (limited.length <= 4) return limited;
  if (limited.length <= 7) return `${limited.slice(0, 4)} ${limited.slice(4)}`;
  return `${limited.slice(0, 4)} ${limited.slice(4, 7)} ${limited.slice(7)}`;
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateVN(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function evaluateLicense(account: StudioAccount | null): LicenseStatus {
  if (!account) {
    return {
      isValid: true,
      isLocked: false,
      isExpired: false,
      isFree: true,
      plan: 'free',
      effectivePlan: 'free',
      daysLeft: 0,
      expiresDateStr: '',
      label: 'Gói Miễn phí',
    };
  }

  if (account.isLocked) {
    return {
      isValid: false,
      isLocked: true,
      isExpired: false,
      isFree: false,
      plan: account.plan,
      effectivePlan: 'free',
      daysLeft: 0,
      expiresDateStr: '',
      label: 'Tài khoản bị khóa',
    };
  }

  if (account.plan === 'lifetime') {
    return {
      isValid: true,
      isLocked: false,
      isExpired: false,
      isFree: false,
      plan: 'lifetime',
      effectivePlan: 'lifetime',
      daysLeft: 9999,
      expiresDateStr: 'Vĩnh viễn',
      label: 'Gói Vĩnh Viễn',
    };
  }

  if (account.plan === 'free' || account.plan === 'trial') {
    return {
      isValid: true,
      isLocked: false,
      isExpired: false,
      isFree: true,
      plan: account.plan,
      effectivePlan: 'free',
      daysLeft: 0,
      expiresDateStr: '',
      label: 'Gói Miễn phí',
    };
  }

  const expMs = account.expiresAt?.toMillis ? account.expiresAt.toMillis() : Date.now();
  const now = new Date();
  const nowMs = now.getTime();
  const diffMs = expMs - nowMs;
  const expDate = new Date(expMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfExp = new Date(
    expDate.getFullYear(),
    expDate.getMonth(),
    expDate.getDate()
  ).getTime();
  const calendarDaysDiff = Math.round((startOfExp - startOfToday) / 86400000);
  const daysLeft = diffMs <= 0 ? 0 : Math.max(1, calendarDaysDiff);
  const expiresDateStr = `${String(expDate.getDate()).padStart(2, '0')}/${String(
    expDate.getMonth() + 1
  ).padStart(2, '0')}/${expDate.getFullYear()}`;
  const isExpired = diffMs <= 0;

  if (isExpired) {
    // Hết hạn gói 1 Tháng / 1 Năm -> Tự động chuyển về Gói Miễn phí, không khóa màn hình
    return {
      isValid: true,
      isLocked: false,
      isExpired: true,
      isFree: true,
      plan: account.plan,
      effectivePlan: 'free',
      daysLeft: 0,
      expiresDateStr,
      label: 'Gói Miễn phí',
    };
  }

  const label =
    account.plan === 'monthly'
      ? `Gói 1 Tháng: còn ${daysLeft} ngày`
      : `Gói 1 Năm: còn ${daysLeft} ngày`;

  return {
    isValid: true,
    isLocked: false,
    isExpired: false,
    isFree: false,
    plan: account.plan,
    effectivePlan: account.plan,
    daysLeft,
    expiresDateStr,
    label,
  };
}

export interface StudioFeatureAccess {
  effectivePlan: EffectivePlanType;
  isAdmin: boolean;
  canUseAiParser: boolean;
  canUseGoogleCalendar: boolean;
  canViewAdvancedCharts: boolean;
  hideA5Watermark: boolean;
  maxServiceCategories: number;
}

export function getStudioFeatureAccess(
  license: LicenseStatus,
  isAdmin: boolean
): StudioFeatureAccess {
  if (isAdmin) {
    return {
      effectivePlan: 'lifetime',
      isAdmin: true,
      canUseAiParser: true,
      canUseGoogleCalendar: true,
      canViewAdvancedCharts: true,
      hideA5Watermark: true,
      maxServiceCategories: 4,
    };
  }
  const plan = license.effectivePlan;
  const isAtLeastMonthly =
    plan === 'monthly' || plan === 'yearly' || plan === 'lifetime';
  const isAtLeastYearly = plan === 'yearly' || plan === 'lifetime';
  const maxServiceCategories = isAtLeastYearly ? 4 : plan === 'monthly' ? 2 : 1;

  return {
    effectivePlan: plan,
    isAdmin: false,
    canUseAiParser: isAtLeastMonthly,
    canUseGoogleCalendar: isAtLeastYearly,
    canViewAdvancedCharts: isAtLeastYearly,
    hideA5Watermark: plan === 'lifetime',
    maxServiceCategories,
  };
}

export type ServiceCategorySlug = 'wedding' | 'makeup' | 'baby' | 'couple';

export const SERVICE_CATEGORY_TO_SLUG: Record<ServiceCategory, ServiceCategorySlug> = {
  'Cưới': 'wedding',
  'Makeup': 'makeup',
  'Baby / Gia đình': 'baby',
  'Couple / Chụp lẻ': 'couple',
};

export const SLUG_TO_SERVICE_CATEGORY: Record<ServiceCategorySlug, ServiceCategory> = {
  wedding: 'Cưới',
  makeup: 'Makeup',
  baby: 'Baby / Gia đình',
  couple: 'Couple / Chụp lẻ',
};

export function normalizeServiceCategorySlug(raw?: string | null): ServiceCategorySlug | null {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'wedding' || val === 'cưới' || val === 'cuoi') return 'wedding';
  if (val === 'makeup') return 'makeup';
  if (val === 'baby' || val === 'baby / gia đình' || val === 'baby / gia dinh') return 'baby';
  if (val === 'couple' || val === 'couple / chụp lẻ' || val === 'couple / chup le') return 'couple';
  return null;
}

export function toServiceCategorySlugs(cats: ServiceCategory[]): ServiceCategorySlug[] {
  const seen = new Set<ServiceCategorySlug>();
  for (const c of cats) {
    const slug = SERVICE_CATEGORY_TO_SLUG[c];
    if (slug) seen.add(slug);
  }
  return Array.from(seen).slice(0, 4);
}

/**
 * Returns selected service categories for a Studio account.
 * - If `selectedServiceCategories` is missing/undefined (legacy account), defaults to `['Cưới']` (`['wedding']`).
 * - If it is explicitly `[]` (reset by Admin), returns `[]` so the customer can re-pick freely.
 */
export function getSelectedServiceCategories(
  account?: Pick<StudioAccount, 'selectedServiceCategories'> | null
): ServiceCategory[] {
  if (!account || account.selectedServiceCategories === undefined) {
    return ['Cưới'];
  }
  if (!Array.isArray(account.selectedServiceCategories)) {
    return ['Cưới'];
  }
  const seen = new Set<ServiceCategory>();
  for (const raw of account.selectedServiceCategories) {
    const slug = normalizeServiceCategorySlug(raw);
    if (slug) {
      seen.add(SLUG_TO_SERVICE_CATEGORY[slug]);
    }
  }
  return Array.from(seen).slice(0, 4);
}

export function countShowsInMonth(shows: ShowRecord[], yyyyMm: string): number {
  const targetMonth = yyyyMm.slice(0, 7);
  if (!targetMonth) return 0;
  return shows.filter(
    (s) => s.trangThai !== 'Hủy' && (s.ngayChup || '').slice(0, 7) === targetMonth
  ).length;
}

export function parseScheduleList(
  rawInput: unknown,
  fallbackNgay: string,
  fallbackTu: string,
  fallbackDen: string,
  fallbackGoi: string,
  fallbackTho: string,
  fallbackDiaDiem: string,
  fallbackLinkMap: string
): ShowDay[] {
  let parsed: unknown = null;
  if (Array.isArray(rawInput)) {
    parsed = rawInput;
  } else if (typeof rawInput === 'string' && rawInput.trim()) {
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      parsed = null;
    }
  }

  let list: ShowDay[] = [];
  if (Array.isArray(parsed)) {
    list = parsed
      .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object' && d.ngay))
      .map((d) => {
        const day: ShowDay = {
          ngay: String(d.ngay || '').trim(),
          tu: String(d.tu || '06:30').trim(),
          den: String(d.den || '13:00').trim(),
          noiDung: String(d.noiDung || '').trim(),
          diaDiem: String(d.diaDiem || '').trim(),
          linkMap: String(d.linkMap || '').trim(),
          goiChup: String(d.goiChup || fallbackGoi || '').trim(),
          thoChup: String(d.thoChup || fallbackTho || '').trim(),
          chiTho: Math.max(0, Number(d.chiTho) || 0),
          daChiTho: Boolean(d.daChiTho),
        };
        if (d.price !== undefined && d.price !== null && d.price !== '') {
          const parsedPrice = Number(d.price);
          if (Number.isFinite(parsedPrice) && parsedPrice >= 0) {
            day.price = Math.round(parsedPrice);
          }
        }
        return day;
      });
  }

  if (!list.length && fallbackNgay) {
    list = [
      {
        ngay: fallbackNgay,
        tu: fallbackTu || '06:30',
        den: fallbackDen || '13:00',
        noiDung: '',
        diaDiem: String(fallbackDiaDiem || '').trim(),
        linkMap: String(fallbackLinkMap || '').trim(),
        goiChup: String(fallbackGoi || '').trim(),
        thoChup: String(fallbackTho || '').trim(),
        chiTho: 0,
        daChiTho: false,
      },
    ];
  }

  list.sort((a, b) => (a.ngay + a.tu).localeCompare(b.ngay + b.tu));

  if (list.length) {
    if (!list[0].diaDiem && fallbackDiaDiem) list[0].diaDiem = String(fallbackDiaDiem).trim();
    if (!list[0].linkMap && fallbackLinkMap) list[0].linkMap = String(fallbackLinkMap).trim();
  }

  return list;
}

export function summarizeDaysPackages(days: ShowDay[], fallbackGoi: string): string {
  const unique: string[] = [];
  days.forEach((d) => {
    const g = String(d.goiChup || '').trim();
    if (g && !unique.includes(g)) unique.push(g);
  });
  if (unique.length) return unique.join(' + ');
  return String(fallbackGoi || '').trim();
}

export function summarizeDaysCrew(days: ShowDay[], fallbackTho: string): string {
  const unique: string[] = [];
  days.forEach((d) => {
    const raw = String(d.thoChup || '').trim();
    if (!raw) return;
    raw.split(/[,+;/]/).forEach((part) => {
      const name = part.trim();
      if (name && !unique.includes(name)) unique.push(name);
    });
  });
  if (unique.length) return unique.join(', ');
  return String(fallbackTho || '').trim();
}

export function summarizeDaysLocations(days: ShowDay[], fallbackLoc: string): string {
  const filled = days
    .map((d, idx) => ({ idx, loc: String(d.diaDiem || '').trim() }))
    .filter((x) => x.loc);
  if (!filled.length) return String(fallbackLoc || '').trim();
  if (days.length === 1 || filled.length === 1) return filled[0].loc;
  return filled.map((x) => `Ngày ${x.idx + 1}: ${x.loc}`).join(' | ');
}

export interface ParsedBookingData {
  tenKhach?: string;
  babyName?: string;
  parentName?: string;
  sdt?: string;
  ngayChup?: string;
  gioBatDau?: string;
  gioKetThuc?: string;
  diaDiem?: string;
  linkMap?: string;
  goiChup?: string;
  tongTien?: number;
  daThanhToan?: number;
  ghiChu?: string;
}

function parseVietnameseMoney(raw: string): number {
  const clean = raw.toLowerCase().replace(/\s+/g, '');
  const trMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:tr|triệu|trieu|m)/);
  if (trMatch) {
    const val = parseFloat(trMatch[1].replace(',', '.'));
    return Math.round(val * 1000000);
  }
  const kMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:k|ngàn|nghin|nghìn)/);
  if (kMatch) {
    const val = parseFloat(kMatch[1].replace(',', '.'));
    return Math.round(val * 1000);
  }
  const digits = clean.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const num = Number(digits);
  if (num > 0 && num < 1000) return num * 1000000;
  return num;
}

export function parseBookingMessage(text: string, packages: PackageRecord[]): ParsedBookingData {
  const out: ParsedBookingData = {};
  if (!text.trim()) return out;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Extract phone number
  const phoneMatch = text.match(/(?:0|\+84)(?:\s*[.\-]?\s*\d){9,10}/);
  if (phoneMatch) {
    out.sdt = phoneMatch[0].replace(/[^\d+]/g, '');
  }

  // Extract Google Maps link
  const mapMatch = text.match(
    /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps|maps\.google\.com)\S+/i
  );
  if (mapMatch) {
    out.linkMap = mapMatch[0];
  }

  // Extract date (dd/mm/yyyy or dd-mm-yyyy or yyyy-mm-dd)
  const isoMatch = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  const vnDateMatch = text.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](20\d{2}|\d{2})\b/);
  if (isoMatch) {
    out.ngayChup = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  } else if (vnDateMatch) {
    const year = vnDateMatch[3].length === 2 ? `20${vnDateMatch[3]}` : vnDateMatch[3];
    out.ngayChup = `${year}-${vnDateMatch[2].padStart(2, '0')}-${vnDateMatch[1].padStart(2, '0')}`;
  }

  // Extract time range (e.g. 06:30 - 13:00 or 6h30 - 13h)
  const timeRange = text.match(
    /(\d{1,2})\s*[:hgH]\s*(\d{0,2})\s*(?:-|đến|to|~)\s*(\d{1,2})\s*[:hgH]\s*(\d{0,2})/i
  );
  if (timeRange) {
    out.gioBatDau = `${timeRange[1].padStart(2, '0')}:${(timeRange[2] || '00').padStart(2, '0')}`;
    out.gioKetThuc = `${timeRange[3].padStart(2, '0')}:${(timeRange[4] || '00').padStart(2, '0')}`;
  } else {
    const singleTime = text.match(/(?:lúc|giờ|từ)\s*(\d{1,2})\s*[:hgH]\s*(\d{0,2})/i);
    if (singleTime) {
      out.gioBatDau = `${singleTime[1].padStart(2, '0')}:${(singleTime[2] || '00').padStart(2, '0')}`;
    }
  }

  // Line-by-line labeled fields
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (/^(?:tên bé|bé|em bé|tên con|baby)\s*[:\-]/i.test(line)) {
      const val = line.replace(/^[^:\-]+[:\-]\s*/, '').trim();
      if (val) {
        out.babyName = val;
        if (!out.tenKhach) out.tenKhach = val;
      }
    } else if (/^(?:ba mẹ bé|tên ba mẹ|ba mẹ|bố mẹ|phụ huynh|ba\/mẹ|bố\/mẹ|mẹ bé|ba bé|bố bé)\s*[:\-]/i.test(line)) {
      const val = line.replace(/^[^:\-]+[:\-]\s*/, '').trim();
      if (val) out.parentName = val;
    } else if (/^(?:tên|khách|dâu rể|cặp đôi|cd-cr|cdcr|họ tên|studio|chủ show)\s*[:\-]/i.test(line)) {
      out.tenKhach = line.replace(/^[^:\-]+[:\-]\s*/, '').trim();
    } else if (/^(?:địa điểm|địa chỉ|nhà hàng|tại|nơi chụp|concept)\s*[:\-]/i.test(line)) {
      out.diaDiem = line.replace(/^[^:\-]+[:\-]\s*/, '').trim();
    } else if (/^(?:gói|dịch vụ|combo|chụp|quay)\s*[:\-]/i.test(line)) {
      const rawPkg = line.replace(/^[^:\-]+[:\-]\s*/, '').trim();
      const matched = packages.find(
        (p) =>
          p.tenGoi.toLowerCase().includes(rawPkg.toLowerCase()) ||
          rawPkg.toLowerCase().includes(p.id.toLowerCase())
      );
      if (matched) {
        out.goiChup = matched.tenGoi;
        if (!out.tongTien) out.tongTien = matched.giaMacDinh;
      } else {
        out.goiChup = rawPkg;
      }
    } else if (/^(?:tổng|giá|hợp đồng|báo giá|tổng tiền|tiền công|giá công)\s*[:\-]/i.test(line)) {
      const val = parseVietnameseMoney(line.replace(/^[^:\-]+[:\-]\s*/, ''));
      if (val > 0) out.tongTien = val;
    } else if (/^(?:cọc|đã cọc|thanh toán|đặt cọc|đã nhận)\s*[:\-]/i.test(line)) {
      const val = parseVietnameseMoney(line.replace(/^[^:\-]+[:\-]\s*/, ''));
      if (val > 0) out.daThanhToan = val;
    } else if (/^(?:ghi chú|note|lưu ý)\s*[:\-]/i.test(line)) {
      out.ghiChu = line.replace(/^[^:\-]+[:\-]\s*/, '').trim();
    } else if (!out.tenKhach && lower.includes('&')) {
      out.tenKhach = line.replace(/[\[\]]/g, '').trim();
    }
  }

  if (!out.goiChup) {
    const foundPkg = packages.find((p) => text.toLowerCase().includes(p.tenGoi.toLowerCase()));
    if (foundPkg) {
      out.goiChup = foundPkg.tenGoi;
      if (!out.tongTien) out.tongTien = foundPkg.giaMacDinh;
    }
  }

  return out;
}

export function buildServiceBookingTemplate(
  brandName: string,
  mode: ShowMode,
  serviceCategory?: ServiceCategory
): string {
  if (mode === 'subcontract') {
    return [
      `[${brandName}] XÁC NHẬN NHẬN SHOW GIA CÔNG / STUDIO`,
      `Studio / Chủ show: [Tên Studio hoặc Chủ show]`,
      `SĐT: [Số điện thoại]`,
      `Ngày chụp / quay: [dd/mm/yyyy]`,
      `Giờ: 06:30 - 13:00`,
      `Địa điểm: [Địa chỉ chi tiết]`,
      `Google Maps: [Dán link Google Maps]`,
      `Gói / Yêu cầu công việc: [Chụp tiệc / Quay phóng sự...]`,
      `Tiền công nhận về: [Số tiền] đ`,
      `Đã nhận trước: [Số tiền] đ`,
      `Ghi chú: [Thời gian tập trung, yêu cầu file...]`,
    ].join('\n');
  }

  const cat = normalizeServiceCategory(serviceCategory);
  if (cat === 'Baby / Gia đình') {
    return [
      `[${brandName}] ĐẶT LỊCH CHỤP BÉ & GIA ĐÌNH`,
      `Tên bé: [Tên bé & tuổi]`,
      `Ba mẹ bé: [Tên Ba & Mẹ]`,
      `SĐT: [Số điện thoại]`,
      `Ngày chụp / tiệc thôi nôi: [dd/mm/yyyy]`,
      `Giờ: 08:30 - 11:00`,
      `Địa điểm: [Studio / Nhà riêng / Nhà hàng]`,
      `Google Maps: [Dán link Google Maps nếu có]`,
      `Gói chụp: [Tên gói chụp cho bé]`,
      `Tổng chi phí: [Số tiền] đ`,
      `Đã cọc: [Số tiền cọc] đ`,
      `Ghi chú: [Concept / trang phục cho bé...]`,
    ].join('\n');
  }

  if (cat === 'Makeup') {
    return [
      `[${brandName}] ĐẶT LỊCH MAKEUP`,
      `Tên khách: [Họ tên khách hàng]`,
      `SĐT: [Số điện thoại]`,
      `Ngày Makeup: [dd/mm/yyyy]`,
      `Giờ cần xong mặt: [Ví dụ: 06:30]`,
      `Số lượng mặt Makeup: [Số lượng & người nhà nếu có]`,
      `Địa điểm: [Tại tiệm hoặc địa chỉ tận nơi]`,
      `Google Maps: [Dán link Google Maps nếu tận nơi]`,
      `Gói dịch vụ: [Makeup cô dâu / Dự tiệc / Kỷ yếu]`,
      `Tổng chi phí: [Số tiền] đ`,
      `Đã cọc: [Số tiền cọc] đ`,
      `Ghi chú: [Tone trang điểm / làm tóc mong muốn...]`,
    ].join('\n');
  }

  if (cat === 'Couple / Chụp lẻ') {
    return [
      `[${brandName}] ĐẶT LỊCH CHỤP COUPLE / CHỤP LẺ`,
      `Tên khách: [Họ tên khách hàng]`,
      `SĐT: [Số điện thoại]`,
      `Ngày chụp: [dd/mm/yyyy]`,
      `Giờ: 07:00 - 10:30`,
      `Địa điểm / Concept: [Tên địa điểm hoặc concept]`,
      `Google Maps: [Dán link Google Maps nếu có]`,
      `Gói chụp: [Tên gói chụp]`,
      `Tổng chi phí: [Số tiền] đ`,
      `Đã cọc: [Số tiền cọc] đ`,
      `Ghi chú: [Trang phục, phụ kiện, yêu cầu thêm...]`,
    ].join('\n');
  }

  return buildCoupleBookingTemplate(brandName);
}

export function buildCoupleBookingTemplate(brandName: string): string {
  return [
    `[${brandName}] XÁC NHẬN ĐẶT LỊCH CHỤP / QUAY CƯỚI`,
    `Dâu rể: [Tên Chú Rể & Cô Dâu]`,
    `SĐT: [Số điện thoại]`,
    `Ngày chụp / lễ / tiệc: [dd/mm/yyyy]`,
    `Giờ: 06:30 - 13:00`,
    `Địa điểm: [Địa chỉ nhà gái / nhà trai / nhà hàng]`,
    `Google Maps: [Dán link Google Maps]`,
    `Gói dịch vụ: [Tên gói chụp / combo]`,
    `Tổng hợp đồng: [Số tiền] đ`,
    `Đã cọc: [Số tiền cọc] đ`,
    `Ghi chú: [Yêu cầu thêm nếu có]`,
  ].join('\n');
}

export function buildCoupleConfirmText(
  show: ShowRecord,
  settings: StudioSettings,
  packages: PackageRecord[]
): string {
  const brand = settings.brandName || 'Studio';
  const conLai = Math.max(0, (show.tongTien || 0) - (show.daThanhToan || 0));
  const pkg = packages.find((p) => p.tenGoi === show.goiChup);
  const deliverables = show.sanPham || pkg?.sanPham || '';
  const isSubcontract = show.mode === 'subcontract';
  const cat = normalizeServiceCategory(show.serviceCategory);

  const headerTitle = isSubcontract
    ? `✨ ${brand} — XÁC NHẬN SHOW GIA CÔNG ✨`
    : cat === 'Baby / Gia đình'
    ? `✨ ${brand} — XÁC NHẬN LỊCH CHỤP BÉ & GIA ĐÌNH ✨`
    : cat === 'Makeup'
    ? `✨ ${brand} — XÁC NHẬN ĐẶT LỊCH MAKEUP ✨`
    : cat === 'Couple / Chụp lẻ'
    ? `✨ ${brand} — XÁC NHẬN ĐẶT LỊCH CHỤP ẢNH ✨`
    : `✨ ${brand} — XÁC NHẬN CHỐT LỊCH SHOW CƯỚI ✨`;

  const customerLines: string[] = [];
  if (isSubcontract) {
    customerLines.push(`Studio / Chủ show: ${show.tenKhach}`);
  } else if (cat === 'Baby / Gia đình') {
    const parsed = parseBabyAndParent(show);
    customerLines.push(`Tên bé: ${parsed.babyName || show.tenKhach}`);
    if (parsed.parentName) customerLines.push(`Ba mẹ bé: ${parsed.parentName}`);
  } else if (cat === 'Cưới') {
    customerLines.push(`Dâu & Rể: ${show.tenKhach}`);
  } else {
    customerLines.push(`Khách hàng: ${show.tenKhach}`);
  }

  const daysText = show.lichChiTiet
    .map((d, idx) => {
      const prefix = show.lichChiTiet.length > 1 ? `Ngày ${idx + 1}: ` : '';
      return [
        `- ${prefix}${formatDateVN(d.ngay)} (${d.tu} – ${d.den})${d.noiDung ? ` · ${d.noiDung}` : ''}`,
        d.goiChup
          ? `  Gói: ${d.goiChup}${d.price && d.price > 0 ? ` (${formatVN(d.price)} đ)` : ''}`
          : d.price && d.price > 0
          ? `  Giá ngày: ${formatVN(d.price)} đ`
          : '',
        d.diaDiem ? `  Địa điểm: ${d.diaDiem}` : '',
        d.linkMap ? `  Google Maps: ${d.linkMap}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const closingLine = isSubcontract
    ? `Cảm ơn Đối tác / Chủ show đã tin tưởng hợp tác cùng ${brand}!`
    : cat === 'Baby / Gia đình'
    ? `Chúc bé luôn khỏe mạnh, đáng yêu — Cảm ơn gia đình đã tin tưởng đồng hành cùng ${brand}!`
    : cat === 'Makeup'
    ? `Chúc Quý khách thật rạng rỡ và tỏa sáng — Cảm ơn Quý khách đã tin tưởng ${brand}!`
    : cat === 'Couple / Chụp lẻ'
    ? `Cảm ơn Quý khách đã tin tưởng ${brand} — Chúc Quý khách có bộ ảnh thật ưng ý!`
    : `Chúc hai bạn trăm năm hạnh phúc — Cảm ơn Dâu Rể đã tin tưởng đồng hành cùng ${brand}!`;

  return [
    headerTitle,
    ...customerLines,
    show.sdt ? `SĐT liên hệ: ${formatPhoneVN(show.sdt)}` : '',
    ``,
    `📅 LỊCH TRÌNH CHI TIẾT:`,
    daysText,
    deliverables ? `\n📦 QUYỀN LỢI & SẢN PHẨM:\n${deliverables}` : '',
    ``,
    isSubcontract ? `💰 CHI PHÍ SHOW GIA CÔNG:` : `💰 CHI PHÍ DỊCH VỤ:`,
    isSubcontract
      ? `- Tổng công nhận: ${formatVN(show.tongTien)} đ`
      : `- Tổng hợp đồng: ${formatVN(show.tongTien)} đ`,
    isSubcontract
      ? `- Đã nhận trước: ${formatVN(show.daThanhToan)} đ`
      : `- Đã thanh toán / Cọc: ${formatVN(show.daThanhToan)} đ`,
    `- Còn lại: ${formatVN(conLai)} đ`,
    settings.accountNumber
      ? `\n🏦 THÔNG TIN CHUYỂN KHOẢN:\n${settings.bankName || settings.bankCode} · STK: ${settings.accountNumber}\nChủ TK: ${settings.accountHolder}`
      : '',
    show.ghiChu ? `\n📝 Ghi chú: ${show.ghiChu}` : '',
    `\n${closingLine}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildCrewDispatchText(
  show: ShowRecord,
  settings: StudioSettings,
  dayFilterIndex: number | 'all'
): string {
  const brand = settings.brandName || 'Studio';
  const targetDays =
    dayFilterIndex === 'all'
      ? show.lichChiTiet.map((d, idx) => ({ d, idx }))
      : show.lichChiTiet[dayFilterIndex]
      ? [{ d: show.lichChiTiet[dayFilterIndex], idx: dayFilterIndex }]
      : [];

  const daysText = targetDays
    .map(({ d, idx }) => {
      const dayLabel = show.lichChiTiet.length > 1 ? `Ngày ${idx + 1}: ` : '';
      return [
        `📅 ${dayLabel}${formatDateVN(d.ngay)} | ⏰ ${d.tu} - ${d.den}${d.noiDung ? ` (${d.noiDung})` : ''}`,
        `📦 Gói / Yêu cầu: ${d.goiChup || show.goiChup}`,
        `📷 Ekip / Thợ: ${d.thoChup || show.thoChup || 'Đang phân công'}`,
        d.diaDiem ? `📍 Địa điểm: ${d.diaDiem}` : '',
        d.linkMap ? `🗺️ Maps: ${d.linkMap}` : '',
        d.chiTho > 0 ? `💵 Cast dự kiến: ${formatVN(d.chiTho)} đ` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n--------------------\n');

  return [
    `[${brand}] THÔNG TIN LỊCH CHỤP / QUAY SHOW`,
    `Khách hàng / Studio: ${show.tenKhach}`,
    show.sdt ? `SĐT khách: ${formatPhoneVN(show.sdt)}` : '',
    ``,
    daysText,
    show.ghiChu ? `\n📝 Lưu ý: ${show.ghiChu}` : '',
    `\nAnh em đến sớm trước giờ hẹn để chuẩn bị máy móc nhé. Cần hỗ trợ liên hệ ${brand}${settings.phone ? ` (${formatPhoneVN(settings.phone)})` : ''}.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildVietQRUrl(
  bankCode: string,
  accountNumber: string,
  amount: number,
  addInfo: string,
  accountName: string,
  template: 'compact2' | 'qr_only' = 'compact2'
): string {
  if (!bankCode || !accountNumber) return '';
  const cleanCode = encodeURIComponent(bankCode.trim());
  const cleanAcc = encodeURIComponent(accountNumber.trim().replace(/\s+/g, ''));
  const params = new URLSearchParams();
  if (amount > 0) params.set('amount', String(Math.round(amount)));
  if (addInfo.trim()) params.set('addInfo', addInfo.trim().slice(0, 50));
  if (accountName.trim()) params.set('accountName', accountName.trim());
  return `https://img.vietqr.io/image/${cleanCode}-${cleanAcc}-${template}.svg?${params.toString()}`;
}

export const SERVICE_CATEGORY_OPTIONS: Array<{
  value: ServiceCategory;
  label: string;
  shortLabel: string;
  incomeCategory: string;
  color: string;
  activeClass: string;
  inactiveClass: string;
  dotClass: string;
  badgeClass: string;
  sessionPlaceholder: string;
  aiPlaceholder: string;
  copyTemplateLabel: string;
  copyCardLabel: string;
}> = [
  {
    value: 'Cưới',
    label: 'Cưới',
    shortLabel: 'Cưới',
    incomeCategory: 'Tiền show cưới',
    color: '#005F73',
    activeClass: 'bg-[#005F73] border-[#005F73] text-white shadow-sm',
    inactiveClass: 'bg-[#ECFEFF] border-[#A5F3FC] text-[#005F73] hover:bg-[#CFFAFE]',
    dotClass: 'bg-[#005F73]',
    badgeClass: 'bg-[#ECFEFF] border-[#A5F3FC] text-[#005F73]',
    sessionPlaceholder: 'Vu quy / Tân hôn / Tiệc...',
    aiPlaceholder:
      'Dán tin nhắn Zalo/Facebook của dâu rể (gồm tên, SĐT, ngày giờ, địa điểm, link Maps, tên gói, giá & cọc)...',
    copyTemplateLabel: 'Copy mẫu gửi dâu rể',
    copyCardLabel: 'Copy gửi dâu rể',
  },
  {
    value: 'Makeup',
    label: 'Makeup',
    shortLabel: 'Makeup',
    incomeCategory: 'Tiền dịch vụ Makeup',
    color: '#DB2777',
    activeClass: 'bg-[#DB2777] border-[#DB2777] text-white shadow-sm',
    inactiveClass: 'bg-[#FDF2F8] border-[#FBCFE8] text-[#BE185D] hover:bg-[#FCE7F3]',
    dotClass: 'bg-[#DB2777]',
    badgeClass: 'bg-[#FDF2F8] border-[#FBCFE8] text-[#BE185D]',
    sessionPlaceholder: 'Makeup cô dâu / Makeup dự tiệc / Kỷ yếu...',
    aiPlaceholder:
      'Dán tin nhắn Zalo/Facebook của khách Makeup (tên khách, SĐT, ngày giờ, số lượng mặt, địa điểm, giá & cọc)...',
    copyTemplateLabel: 'Copy mẫu gửi khách Makeup',
    copyCardLabel: 'Copy gửi khách',
  },
  {
    value: 'Baby / Gia đình',
    label: 'Baby / Gia đình',
    shortLabel: 'Baby',
    incomeCategory: 'Tiền chụp Baby / Gia đình',
    color: '#EA580C',
    activeClass: 'bg-[#EA580C] border-[#EA580C] text-white shadow-sm',
    inactiveClass: 'bg-[#FFF7ED] border-[#FED7AA] text-[#C2410C] hover:bg-[#FFEDD5]',
    dotClass: 'bg-[#EA580C]',
    badgeClass: 'bg-[#FFF7ED] border-[#FED7AA] text-[#C2410C]',
    sessionPlaceholder: 'Chụp Studio cho bé / Tiệc thôi nôi / Sinh nhật...',
    aiPlaceholder:
      'Dán tin nhắn Zalo/Facebook của ba mẹ bé (tên bé, tên ba mẹ, SĐT, ngày giờ, địa điểm, gói chụp, giá & cọc)...',
    copyTemplateLabel: 'Copy mẫu gửi ba mẹ bé',
    copyCardLabel: 'Copy gửi ba mẹ bé',
  },
  {
    value: 'Couple / Chụp lẻ',
    label: 'Couple / Chụp lẻ',
    shortLabel: 'Couple',
    incomeCategory: 'Tiền chụp Couple / Chụp lẻ',
    color: '#7C3AED',
    activeClass: 'bg-[#7C3AED] border-[#7C3AED] text-white shadow-sm',
    inactiveClass: 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9] hover:bg-[#EDE9FE]',
    dotClass: 'bg-[#7C3AED]',
    badgeClass: 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]',
    sessionPlaceholder: 'Chụp Couple / Ngoại cảnh / Chân dung / Kỷ niệm...',
    aiPlaceholder:
      'Dán tin nhắn Zalo/Facebook của khách (tên khách, SĐT, ngày giờ, địa điểm, concept, gói chụp, giá & cọc)...',
    copyTemplateLabel: 'Copy mẫu gửi khách',
    copyCardLabel: 'Copy gửi khách',
  },
];

export const SUBCONTRACT_BADGE_STYLE = {
  label: 'Gia công',
  color: '#2563EB',
  dotClass: 'bg-[#2563EB]',
  badgeClass: 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]',
};

export function parseBabyAndParent(
  show?: Pick<ShowRecord, 'babyName' | 'parentName' | 'tenKhach'> | null
): { babyName: string; parentName: string } {
  if (!show) return { babyName: '', parentName: '' };
  if (show.babyName || show.parentName) {
    return {
      babyName: String(show.babyName || '').trim(),
      parentName: String(show.parentName || '').trim(),
    };
  }
  const full = String(show.tenKhach || '').trim();
  const sepMatch = full.match(/^(.*?)\s*·\s*Ba mẹ:\s*(.*)$/i);
  if (sepMatch) {
    return {
      babyName: sepMatch[1].trim(),
      parentName: sepMatch[2].trim(),
    };
  }
  return { babyName: full, parentName: '' };
}

export function formatBabyDisplayName(babyName: string, parentName: string): string {
  const b = babyName.trim();
  const p = parentName.trim();
  if (b && p) return `${b} · Ba mẹ: ${p}`;
  return b || p;
}

export function normalizeServiceCategory(raw?: string | null): ServiceCategory {
  const val = String(raw || '').trim();
  if (val === 'Makeup') return 'Makeup';
  if (val === 'Baby / Gia đình') return 'Baby / Gia đình';
  if (val === 'Couple / Chụp lẻ') return 'Couple / Chụp lẻ';
  return 'Cưới';
}

export function getShowIncomeCategory(
  mode: ShowMode,
  serviceCategory?: string | null
): string {
  if (mode === 'subcontract') return 'Tiền show gia công';
  const normalized = normalizeServiceCategory(serviceCategory);
  const found = SERVICE_CATEGORY_OPTIONS.find((opt) => opt.value === normalized);
  return found ? found.incomeCategory : 'Tiền show cưới';
}

export function getShowCopyCardLabel(
  show: Pick<ShowRecord, 'mode' | 'serviceCategory'>
): string {
  if (show.mode === 'subcontract') return 'Copy gửi chủ show';
  const normalized = normalizeServiceCategory(show.serviceCategory);
  const found = SERVICE_CATEGORY_OPTIONS.find((opt) => opt.value === normalized);
  return found ? found.copyCardLabel : 'Copy gửi dâu rể';
}

export function getShowServiceBadge(
  show: Pick<ShowRecord, 'mode' | 'serviceCategory'>
): { label: string; badgeClass: string; dotClass: string; color: string } {
  if (show.mode === 'subcontract') {
    return SUBCONTRACT_BADGE_STYLE;
  }
  const normalized = normalizeServiceCategory(show.serviceCategory);
  const found = SERVICE_CATEGORY_OPTIONS.find((opt) => opt.value === normalized) || SERVICE_CATEGORY_OPTIONS[0];
  return {
    label: found.shortLabel,
    badgeClass: found.badgeClass,
    dotClass: found.dotClass,
    color: found.color,
  };
}

export function normalizeTransactionCategory(
  loai: 'Thu' | 'Chi',
  rawCategory: string
): string {
  const trimmed = (rawCategory || '').trim();
  const lower = trimmed.toLowerCase();

  if (loai === 'Thu') {
    if (!trimmed) return 'Thu nhập khác';
    if (
      lower === 'cọc show' ||
      lower === 'tất toán show' ||
      lower === 'tiền show cưới'
    ) {
      return 'Tiền show cưới';
    }
    if (lower === 'tiền dịch vụ makeup') {
      return 'Tiền dịch vụ Makeup';
    }
    if (lower === 'tiền chụp baby / gia đình') {
      return 'Tiền chụp Baby / Gia đình';
    }
    if (lower === 'tiền chụp couple / chụp lẻ') {
      return 'Tiền chụp Couple / Chụp lẻ';
    }
    if (
      lower === 'thu show gia công' ||
      lower === 'tiền show gia công' ||
      lower === 'tiền show gia công / studio'
    ) {
      return 'Tiền show gia công';
    }
    if (
      lower === 'phát sinh thêm ảnh/album' ||
      lower === 'thu thêm phát sinh' ||
      lower === 'tiền in hình / album thêm'
    ) {
      return 'Tiền in hình / Album thêm';
    }
    if (
      lower === 'dâu rể lì xì / cafe / donate' ||
      lower === 'tiền lì xì / cafe'
    ) {
      return 'Tiền lì xì / Cafe';
    }
    return trimmed;
  }

  // Khoản Chi
  if (!trimmed) return 'Chi phí khác';
  if (lower === 'tiền cast show' || lower === 'tiền cast thợ') {
    return 'Tiền cast thợ';
  }
  if (
    lower === 'di chuyển / xăng xe / ăn uống' ||
    lower === 'phát sinh thợ (xăng, ăn, giờ...)'
  ) {
    return 'Phát sinh thợ (xăng, ăn, giờ...)';
  }
  if (
    lower === 'in album / ảnh ép gỗ' ||
    lower === 'in album / ảnh cổng'
  ) {
    return 'In album / Ảnh cổng';
  }
  if (
    lower === 'thuê thiết bị / lens / áo dài' ||
    lower === 'thiết bị & bảo dưỡng'
  ) {
    return 'Thiết bị & Bảo dưỡng';
  }
  if (
    lower === 'quảng cáo / marketing' ||
    lower === 'marketing / quảng cáo'
  ) {
    return 'Marketing / Quảng cáo';
  }
  if (lower === 'chi phí vận hành studio' || lower === 'chi phí khác') {
    return 'Chi phí khác';
  }
  return trimmed;
}

/**
 * So sánh 2 chuỗi phiên bản dạng v.01.01 / v.01.02 / 1.2.3
 * Trả về < 0 nếu current < latest, 0 nếu bằng nhau, > 0 nếu current > latest.
 */
export function compareAppVersions(current: string, latest: string): number {
  const toNums = (v: string): number[] =>
    String(v || '')
      .trim()
      .toLowerCase()
      .replace(/^v\.?/, '')
      .split('.')
      .map((part) => {
        const digits = part.replace(/[^\d]/g, '');
        return digits ? Number(digits) : 0;
      });

  const a = toNums(current);
  const b = toNums(latest);
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const na = a[i] ?? 0;
    const nb = b[i] ?? 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}

/**
 * Xóa cache Service Worker (Web / PWA / wrapper .exe) và tải lại bản mới nhất.
 */
export async function forceReloadLatestAppVersion(): Promise<void> {
  try {
    if ('caches' in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
    }
  } catch {
    // Ignore cache clear failure
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            await reg.update();
          } catch {
            // Ignore SW update failure
          }
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        })
      );
    }
  } catch {
    // Ignore SW access failure
  }

  try {
    const url = new URL(window.location.href);
    url.searchParams.set('v_reload', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}


