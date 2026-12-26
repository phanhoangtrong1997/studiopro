/**
 * Vietnamese Lunar Calendar converter (Ho Ngoc Duc algorithm, UTC+7).
 * Handles leap months, Can Chi (day/month/year), and Hoàng đạo (auspicious) days.
 */

const TIMEZONE_VN = 7;
const PI = Math.PI;

export const CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'] as const;
export const CHI = [
  'Tý',
  'Sửu',
  'Dần',
  'Mão',
  'Thìn',
  'Tỵ',
  'Ngọ',
  'Mùi',
  'Thân',
  'Dậu',
  'Tuất',
  'Hợi',
] as const;

// Earthly branch indices (0=Tý..11=Hợi) of Hoàng đạo days grouped by lunar month % 6
// (Tháng 1&7 -> 0, 2&8 -> 1, 3&9 -> 2, 4&10 -> 3, 5&11 -> 4, 6&12 -> 5)
const HOANG_DAO_BY_MONTH_MOD6: Record<number, readonly number[]> = {
  1: [0, 1, 4, 5, 7, 10], // Dần / Thân: Tý, Sửu, Thìn, Tỵ, Mùi, Tuất
  2: [2, 3, 6, 7, 9, 0],  // Mão / Dậu: Dần, Mão, Ngọ, Mùi, Dậu, Tý
  3: [4, 5, 8, 9, 11, 2], // Thìn / Tuất: Thìn, Tỵ, Thân, Dậu, Hợi, Dần
  4: [6, 7, 10, 11, 1, 4], // Tỵ / Hợi: Ngọ, Mùi, Tuất, Hợi, Sửu, Thìn
  5: [8, 9, 0, 1, 3, 6],  // Ngọ / Tý: Thân, Dậu, Tý, Sửu, Mão, Ngọ
  0: [10, 11, 2, 3, 5, 8], // Mùi / Sửu: Tuất, Hợi, Dần, Mão, Tỵ, Thân
};

function intDiv(d: number): number {
  return Math.floor(d);
}

export function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = intDiv((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd =
    dd +
    intDiv((153 * m + 2) / 5) +
    365 * y +
    intDiv(y / 4) -
    intDiv(y / 100) +
    intDiv(y / 400) -
    32045;
  if (jd < 2299161) {
    jd = dd + intDiv((153 * m + 2) / 5) + 365 * y + intDiv(y / 4) - 32083;
  }
  return jd;
}

function getNewMoonDay(k: number, timeZone: number): number {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = PI / 180;
  let Jd1 =
    2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 =
    (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 -= 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 -= 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 += 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 -= 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  C1 -= 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 += 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  const deltat =
    T < -11
      ? 0.001 +
        0.000839 * T +
        0.0002261 * T2 -
        0.00000845 * T3 -
        0.000000081 * T * T3
      : -0.000278 + 0.000265 * T + 0.000262 * T2;
  const JdNew = Jd1 + C1 - deltat;
  return intDiv(JdNew + 0.5 + timeZone / 24);
}

function getSunLongitude(jdn: number, timeZone: number): number {
  const T = (jdn - 2451545.5 - timeZone / 24) / 36525;
  const T2 = T * T;
  const dr = PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL +=
    (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) +
    0.00029 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L -= PI * 2 * intDiv(L / (PI * 2));
  return intDiv((L / PI) * 6);
}

function getLunarMonth11(yy: number, timeZone: number): number {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = intDiv(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  const sunLong = getSunLongitude(nm, timeZone);
  if (sunLong >= 9) {
    nm = getNewMoonDay(k - 1, timeZone);
  }
  return nm;
}

function getLeapMonthOffset(a11: number, timeZone: number): number {
  const k = intDiv((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i += 1;
    arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}

export interface VietnameseLunarInfo {
  lunarDay: number;
  lunarMonth: number;
  lunarYear: number;
  isLeapMonth: boolean;
  jd: number;
  canChiDay: string;
  canChiMonth: string;
  canChiYear: string;
  isHoangDao: boolean;
  isMung1: boolean;
  isRam: boolean;
  shortLabel: string;
}

export function getVietnameseLunarDate(
  dd: number,
  mm: number,
  yy: number
): VietnameseLunarInfo {
  const dayNumber = jdFromDate(dd, mm, yy);
  const k = intDiv((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = getNewMoonDay(k + 1, TIMEZONE_VN);
  if (monthStart > dayNumber) {
    monthStart = getNewMoonDay(k, TIMEZONE_VN);
  }

  let a11 = getLunarMonth11(yy, TIMEZONE_VN);
  let b11 = a11;
  let lunarYear: number;
  if (a11 >= monthStart) {
    lunarYear = yy;
    a11 = getLunarMonth11(yy - 1, TIMEZONE_VN);
  } else {
    lunarYear = yy + 1;
    b11 = getLunarMonth11(yy + 1, TIMEZONE_VN);
  }

  const lunarDay = dayNumber - monthStart + 1;
  const diff = intDiv((monthStart - a11) / 29);
  let isLeapMonth = false;
  let lunarMonth = diff + 11;

  if (b11 - a11 > 365) {
    const leapMonthDiff = getLeapMonthOffset(a11, TIMEZONE_VN);
    if (diff >= leapMonthDiff) {
      lunarMonth = diff + 10;
      if (diff === leapMonthDiff) {
        isLeapMonth = true;
      }
    }
  }

  if (lunarMonth > 12) {
    lunarMonth -= 12;
  }
  if (lunarMonth >= 11 && diff < 4) {
    lunarYear -= 1;
  }

  const dayChiIdx = (dayNumber + 1) % 12;
  const canChiDay = `${CAN[(dayNumber + 9) % 10]} ${CHI[dayChiIdx]}`;
  const canChiMonth = `${CAN[(lunarYear * 12 + lunarMonth + 3) % 10]} ${
    CHI[(lunarMonth + 1) % 12]
  }`;
  const canChiYear = `${CAN[(lunarYear + 6) % 10]} ${CHI[(lunarYear + 8) % 12]}`;

  const goodBranches = HOANG_DAO_BY_MONTH_MOD6[lunarMonth % 6] || [];
  const isHoangDao = goodBranches.includes(dayChiIdx);
  const isMung1 = lunarDay === 1;
  const isRam = lunarDay === 15;
  const leapSuffix = isLeapMonth ? 'N' : '';
  const shortLabel = isMung1
    ? `1/${lunarMonth}${leapSuffix} AL`
    : String(lunarDay);

  return {
    lunarDay,
    lunarMonth,
    lunarYear,
    isLeapMonth,
    jd: dayNumber,
    canChiDay,
    canChiMonth,
    canChiYear,
    isHoangDao,
    isMung1,
    isRam,
    shortLabel,
  };
}

export function getLunarInfoFromISO(isoDate: string): VietnameseLunarInfo | null {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [yy, mm, dd] = parts;
  return getVietnameseLunarDate(dd, mm, yy);
}

export function formatLunarDateShort(info: VietnameseLunarInfo): string {
  const dd = String(info.lunarDay).padStart(2, '0');
  const mm = String(info.lunarMonth).padStart(2, '0');
  return `${dd}/${mm}${info.isLeapMonth ? ' (nhuận)' : ''}`;
}

// Hoang Dao (auspicious) hours indexed by (dayChiIdx % 6)
const HOANG_DAO_HOURS_BY_DAY_MOD6: Record<number, readonly number[]> = {
  0: [0, 1, 3, 6, 8, 9],     // Tý / Ngọ
  1: [2, 3, 5, 8, 10, 11],   // Sửu / Mùi
  2: [0, 1, 4, 5, 7, 10],    // Dần / Thân
  3: [0, 2, 3, 6, 7, 9],     // Mão / Dậu
  4: [2, 4, 5, 8, 9, 11],    // Thìn / Tuất
  5: [1, 4, 6, 7, 10, 11],   // Tỵ / Hợi
};

export interface VietnamRealtimeClock {
  timeStr: string;
  dateISO: string;
  hour: number;
  minute: number;
  second: number;
  canChiHour: string;
  isHoangDaoHour: boolean;
}

export function getVietnamRealtimeClock(now: Date = new Date()): VietnamRealtimeClock {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value || '00';

  const yy = Number(pick('year'));
  const mm = Number(pick('month'));
  const dd = Number(pick('day'));
  const rawHour = Number(pick('hour'));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(pick('minute'));
  const second = Number(pick('second'));

  const hhStr = String(hour).padStart(2, '0');
  const minStr = String(minute).padStart(2, '0');
  const secStr = String(second).padStart(2, '0');
  const dateISO = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;

  const jd = jdFromDate(dd, mm, yy);
  // At 23:00–23:59 traditional Can Chi hour transitions to the next day's Tý hour
  const effectiveJd = hour >= 23 ? jd + 1 : jd;
  const dayCanIdx = (effectiveJd + 9) % 10;
  const dayChiIdx = (effectiveJd + 1) % 12;

  const chiHourIdx = Math.floor(((hour + 1) % 24) / 2);
  const tyCanIdx = (dayCanIdx % 5) * 2;
  const canHourIdx = (tyCanIdx + chiHourIdx) % 10;

  const goodHours = HOANG_DAO_HOURS_BY_DAY_MOD6[dayChiIdx % 6] || [];
  const isHoangDaoHour = goodHours.includes(chiHourIdx);

  return {
    timeStr: `${hhStr}:${minStr}:${secStr}`,
    dateISO,
    hour,
    minute,
    second,
    canChiHour: `${CAN[canHourIdx]} ${CHI[chiHourIdx]}`,
    isHoangDaoHour,
  };
}

