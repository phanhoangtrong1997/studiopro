import type { GoogleCalEvent, ShowDay, ShowRecord } from '../types';
import { formatDateVN, formatPhoneVN, formatVN } from './utils';

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const CALENDAR_TIMEZONE = 'Asia/Ho_Chi_Minh';

export class GoogleCalendarAuthError extends Error {
  constructor(message = 'Phiên kết nối Google Calendar đã hết hạn. Vui lòng kết nối lại.') {
    super(message);
    this.name = 'GoogleCalendarAuthError';
  }
}

interface GCalApiEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

export function getShowCalendarEventIds(
  show: Pick<ShowRecord, 'eventId' | 'googleCalendarEventIds'>
): string[] {
  const fromArray = Array.isArray(show.googleCalendarEventIds)
    ? show.googleCalendarEventIds.map((id) => String(id || '').trim()).filter(Boolean)
    : [];
  if (fromArray.length > 0) return Array.from(new Set(fromArray));
  return Array.from(
    new Set(
      String(show.eventId || '')
        .split('||')
        .map((id) => id.trim())
        .filter(Boolean)
    )
  );
}

export function isShowSyncedToGoogleCalendar(
  show: Pick<ShowRecord, 'eventId' | 'googleCalendarEventIds'>
): boolean {
  return getShowCalendarEventIds(show).length > 0;
}

export function getEffectiveShowDays(show: ShowRecord): ShowDay[] {
  if (Array.isArray(show.lichChiTiet) && show.lichChiTiet.length > 0) {
    return show.lichChiTiet;
  }
  return [
    {
      ngay: show.ngayChup,
      tu: show.gioBatDau || '06:30',
      den: show.gioKetThuc || '13:00',
      noiDung: '',
      diaDiem: show.diaDiem || '',
      linkMap: show.linkMap || '',
      goiChup: show.goiChup || '',
      thoChup: show.thoChup || '',
      chiTho: 0,
      daChiTho: false,
    },
  ];
}

function parseDateTimeVN(dateStr: string, timeStr: string, fallbackTime = '07:00'): Date {
  const dateParts = (dateStr || '').split('-').map(Number);
  const y = dateParts[0] || new Date().getFullYear();
  const m = dateParts[1] || 1;
  const d = dateParts[2] || 1;

  const rawTime = (timeStr || fallbackTime).trim();
  const timeMatch = rawTime.match(/^(\d{1,2}):(\d{2})/);
  const hh = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : 7;
  const mm = timeMatch ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : 0;

  // Create explicit UTC+07:00 timestamp so Asia/Ho_Chi_Minh time is exact on every device timezone
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+07:00`;
  return new Date(iso);
}

function formatOffsetVNFromDate(dt: Date): string {
  // Shift UTC ms by +7h then read UTC getters to get exact Asia/Ho_Chi_Minh wall clock
  const vn = new Date(dt.getTime() + 7 * 60 * 60 * 1000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:00+07:00`;
}

function formatUtcCompact(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function computeDayTimeRange(day: ShowDay, fallbackStart?: string, fallbackEnd?: string) {
  const startDt = parseDateTimeVN(day.ngay, day.tu || fallbackStart || '06:30', '06:30');
  let endDt = parseDateTimeVN(day.ngay, day.den || fallbackEnd || '13:00', '13:00');
  if (!Number.isFinite(endDt.getTime()) || endDt.getTime() <= startDt.getTime()) {
    endDt = new Date(startDt.getTime() + 4 * 60 * 60 * 1000);
  }
  return {
    startDateTime: formatOffsetVNFromDate(startDt),
    endDateTime: formatOffsetVNFromDate(endDt),
    startUtcCompact: formatUtcCompact(startDt),
    endUtcCompact: formatUtcCompact(endDt),
  };
}

export function buildDayCalendarPayload(
  show: ShowRecord,
  dayIndex: number,
  brandName: string
): {
  summary: string;
  location: string;
  description: string;
  startDateTime: string;
  endDateTime: string;
  startUtcCompact: string;
  endUtcCompact: string;
} {
  const days = getEffectiveShowDays(show);
  const day = days[dayIndex] || days[0];
  const totalDays = days.length;
  const conLai = Math.max(0, (show.tongTien || 0) - (show.daThanhToan || 0));

  const dayGoi = (day.goiChup || show.goiChup || '').trim();
  const dayTho = (day.thoChup || show.thoChup || '').trim();
  const location = (day.diaDiem || (dayIndex === 0 ? show.diaDiem : '') || '').trim();
  const dayMap = (day.linkMap || (dayIndex === 0 ? show.linkMap : '') || '').trim();
  const noiDung = (day.noiDung || '').trim();

  // Required standard title format: [Tên gói ngày] Tên Dâu Rể - Nội dung buổi
  const prefix = dayGoi ? `[${dayGoi}] ` : '';
  const suffix = noiDung ? ` - ${noiDung}` : '';
  const summary = `${prefix}${show.tenKhach}${suffix}`;

  const scheduleSummary =
    totalDays > 1
      ? `Lịch trình (${totalDays} ngày):\n` +
        days
          .map((d, i) => {
            const g = (d.goiChup || show.goiChup || '').trim();
            const t = (d.thoChup || show.thoChup || '').trim();
            return `  - Ngày ${i + 1}: ${formatDateVN(d.ngay)} (${d.tu}–${d.den})${
              d.noiDung ? ` - ${d.noiDung}` : ''
            }${g ? ` | Gói: ${g}` : ''}${t ? ` | Thợ: ${t}` : ''}${
              d.diaDiem ? ` | ĐĐ: ${d.diaDiem}` : ''
            }`;
          })
          .join('\n')
      : '';

  const description = [
    brandName ? `Studio: ${brandName}` : '',
    `Khách hàng: ${show.tenKhach}`,
    `SĐT dâu rể: ${show.sdt ? formatPhoneVN(show.sdt) : 'Chưa cập nhật'}`,
    dayGoi ? `Gói chụp ngày này: ${dayGoi}` : '',
    dayTho ? `Thợ / Ekip: ${dayTho}` : '',
    location ? `Địa điểm: ${location}` : '',
    dayMap ? `Google Maps: ${dayMap}` : '',
    scheduleSummary,
    `Tổng hợp đồng: ${formatVN(show.tongTien)} đ`,
    `Đã cọc / thanh toán: ${formatVN(show.daThanhToan)} đ`,
    `Còn lại: ${formatVN(conLai)} đ`,
    `Trạng thái: ${show.trangThai}`,
    show.ghiChu ? `Ghi chú riêng: ${show.ghiChu}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const range = computeDayTimeRange(day, show.gioBatDau, show.gioKetThuc);

  return {
    summary,
    location,
    description,
    ...range,
  };
}

export async function listGoogleCalendarEvents(
  accessToken: string,
  year: number,
  month: number | 'all' | 'recent3',
  existingShows: ShowRecord[]
): Promise<GoogleCalEvent[]> {
  if (!accessToken) return [];

  const linkedMap: Record<string, string> = {};
  existingShows.forEach((s) => {
    getShowCalendarEventIds(s).forEach((evId) => {
      if (evId) linkedMap[evId] = s.id;
    });
  });

  const now = new Date();
  const y = year || now.getFullYear();
  let start: Date;
  let end: Date;

  if (month === 'recent3') {
    start = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0);
    end = new Date(now.getFullYear(), now.getMonth() + 2, 0, 23, 59, 59);
  } else if (month !== 'all') {
    const m = Number(month) - 1;
    start = new Date(y, m, 1, 0, 0, 0);
    end = new Date(y, m + 1, 0, 23, 59, 59);
  } else {
    start = new Date(y, 0, 1, 0, 0, 0);
    end = new Date(y, 11, 31, 23, 59, 59);
  }

  const params = new URLSearchParams({
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  });

  const res = await fetch(`${CALENDAR_API_BASE}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 401 || res.status === 403) {
    throw new GoogleCalendarAuthError();
  }
  if (!res.ok) {
    throw new Error(`Google Calendar trả về lỗi ${res.status}`);
  }

  const data = (await res.json()) as { items?: GCalApiEvent[] };
  const items = data.items || [];

  return items
    .map((ev) => {
      const isAllDay = Boolean(ev.start?.date && !ev.start?.dateTime);
      const startRaw = ev.start?.dateTime || ev.start?.date || '';
      const endRaw = ev.end?.dateTime || ev.end?.date || '';

      const ngayChup = startRaw.slice(0, 10);
      const gioBatDau = isAllDay ? '06:30' : startRaw.slice(11, 16) || '06:30';
      const gioKetThuc = isAllDay ? '13:00' : endRaw.slice(11, 16) || '13:00';
      const location = ev.location || '';
      const desc = ev.description || '';
      const mapMatch = `${location} ${desc}`.match(
        /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps|maps\.google\.com)\S+/i
      );

      return {
        eventId: ev.id,
        linkedShowId: linkedMap[ev.id] || '',
        title: ev.summary || '(Không có tiêu đề)',
        ngayChup,
        gioBatDau,
        gioKetThuc,
        diaDiem: location,
        linkMap: mapMatch ? mapMatch[0] : '',
        ghiChu: desc,
      };
    })
    .sort((a, b) => b.ngayChup.localeCompare(a.ngayChup));
}

export interface SyncShowCalendarResult {
  eventIds: string[];
  eventIdStr: string;
  syncedCount: number;
}

export async function syncShowToGoogleCalendar(
  accessToken: string,
  show: ShowRecord,
  brandName: string
): Promise<SyncShowCalendarResult> {
  if (!accessToken) {
    const existing = getShowCalendarEventIds(show);
    return {
      eventIds: existing,
      eventIdStr: existing.join('||'),
      syncedCount: 0,
    };
  }

  const oldIds = getShowCalendarEventIds(show);

  if (show.trangThai === 'Hủy') {
    await deleteCalendarEvents(accessToken, oldIds);
    return { eventIds: [], eventIdStr: '', syncedCount: 0 };
  }

  const days = getEffectiveShowDays(show);
  const newIds: string[] = [];

  for (let idx = 0; idx < days.length; idx++) {
    const p = buildDayCalendarPayload(show, idx, brandName);
    const body = {
      summary: p.summary,
      location: p.location,
      description: p.description,
      start: {
        dateTime: p.startDateTime,
        timeZone: CALENDAR_TIMEZONE,
      },
      end: {
        dateTime: p.endDateTime,
        timeZone: CALENDAR_TIMEZONE,
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 1440 },
          { method: 'popup', minutes: 720 },
        ],
      },
    };

    let syncedId = '';
    if (oldIds[idx]) {
      const patchRes = await fetch(`${CALENDAR_API_BASE}/${encodeURIComponent(oldIds[idx])}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (patchRes.status === 401 || patchRes.status === 403) {
        throw new GoogleCalendarAuthError();
      }
      if (patchRes.ok) {
        const updated = (await patchRes.json()) as { id: string };
        syncedId = updated.id;
      }
      // If 404/410 (deleted externally on Google Calendar), fall through to POST
    }

    if (!syncedId) {
      const createRes = await fetch(CALENDAR_API_BASE, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (createRes.status === 401 || createRes.status === 403) {
        throw new GoogleCalendarAuthError();
      }
      if (!createRes.ok) {
        throw new Error(`Không thể tạo sự kiện Google Calendar (mã ${createRes.status}).`);
      }
      const created = (await createRes.json()) as { id: string };
      syncedId = created.id;
    }

    if (syncedId) newIds.push(syncedId);
  }

  // Remove orphaned events when user removes shoot days from a show
  if (oldIds.length > days.length) {
    await deleteCalendarEvents(accessToken, oldIds.slice(days.length));
  }

  return {
    eventIds: newIds,
    eventIdStr: newIds.join('||'),
    syncedCount: newIds.length,
  };
}

export async function deleteCalendarEvents(
  accessToken: string,
  eventIds: string[]
): Promise<void> {
  if (!accessToken || !eventIds.length) return;
  await Promise.all(
    eventIds.map(async (evId) => {
      if (!evId) return;
      try {
        const res = await fetch(`${CALENDAR_API_BASE}/${encodeURIComponent(evId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (res.status === 401 || res.status === 403) {
          // Do not throw on delete cleanup so deleting a Firestore show isn't blocked
          return;
        }
      } catch {
        // Ignore deleted event errors
      }
    })
  );
}

/**
 * Generates a pre-filled Google Calendar Web link for a single shoot day.
 * Ideal for Email/Password accounts or standalone desktop (.exe) wrappers without OAuth token.
 */
export function buildGoogleCalendarDayTemplateUrl(
  show: ShowRecord,
  dayIndex: number,
  brandName: string
): string {
  const p = buildDayCalendarPayload(show, dayIndex, brandName);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: p.summary,
    dates: `${p.startUtcCompact}/${p.endUtcCompact}`,
    details: p.description,
    location: p.location,
    ctz: CALENDAR_TIMEZONE,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcsText(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/**
 * Builds an RFC 5545 .ics calendar file containing all shoot days of a show
 * with 24h (1440m) and 12h (720m) reminder alarms for iPhone / Android / Google Calendar.
 */
export function buildShowIcsContent(show: ShowRecord, brandName: string): string {
  const days = getEffectiveShowDays(show);
  const dtStamp = formatUtcCompact(new Date());

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Studio Wedding Pro//Calendar Sync//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-TIMEZONE:${CALENDAR_TIMEZONE}`,
  ];

  days.forEach((_, idx) => {
    const p = buildDayCalendarPayload(show, idx, brandName);
    const uid = `${show.id}-day-${idx + 1}@studioweddingpro`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(uid)}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${p.startUtcCompact}`,
      `DTEND:${p.endUtcCompact}`,
      `SUMMARY:${escapeIcsText(p.summary)}`,
      `LOCATION:${escapeIcsText(p.location)}`,
      `DESCRIPTION:${escapeIcsText(p.description)}`,
      'STATUS:CONFIRMED',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`Nhắc lịch trước 24 giờ: ${p.summary}`)}`,
      'TRIGGER:-PT24H',
      'END:VALARM',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`Nhắc lịch trước 12 giờ: ${p.summary}`)}`,
      'TRIGGER:-PT12H',
      'END:VALARM',
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadShowIcsFile(show: ShowRecord, brandName: string): string {
  const content = buildShowIcsContent(show, brandName);
  const safeSlug = String(show.id || 'show')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');
  const fileName = `lich-${safeSlug}.ics`;

  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}
