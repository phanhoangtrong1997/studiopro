import type { ShowDay, ShowRecord } from '../types';
import { todayISO } from './utils';

export interface ReminderSession {
  key: string;
  show: ShowRecord;
  dayIndex: number;
  day: ShowDay;
  dateISO: string;
  startTime: string;
  endTime: string;
  packageName: string;
  crewName: string;
  location: string;
  mapUrl: string;
}

export type NotificationPermState = NotificationPermission | 'unsupported';

const NOTIFIED_STORAGE_PREFIX = 'studio_notified_tomorrow_';

export function getTomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDayMonthVN(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function buildMapSearchUrl(linkMap?: string, address?: string): string {
  const cleanLink = (linkMap || '').trim();
  if (cleanLink) return cleanLink;
  const cleanAddr = (address || '').trim();
  if (cleanAddr) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanAddr)}`;
  }
  return '';
}

export function getReminderSessions(shows: ShowRecord[]): {
  today: string;
  tomorrow: string;
  todaySessions: ReminderSession[];
  tomorrowSessions: ReminderSession[];
  tomorrowUniqueShowCount: number;
} {
  const today = todayISO();
  const tomorrow = getTomorrowISO();
  const todaySessions: ReminderSession[] = [];
  const tomorrowSessions: ReminderSession[] = [];
  const tomorrowShowIds = new Set<string>();

  shows.forEach((show) => {
    if (show.trangThai === 'Hủy') return;

    const days: ShowDay[] = show.lichChiTiet.length
      ? show.lichChiTiet
      : [
          {
            ngay: show.ngayChup,
            tu: show.gioBatDau,
            den: show.gioKetThuc,
            noiDung: '',
            diaDiem: show.diaDiem,
            linkMap: show.linkMap,
            goiChup: show.goiChup,
            thoChup: show.thoChup,
            chiTho: 0,
            daChiTho: false,
          },
        ];

    days.forEach((day, dayIndex) => {
      if (day.ngay !== today && day.ngay !== tomorrow) return;

      const location = (day.diaDiem || show.diaDiem || '').trim();
      const rawMap = (day.linkMap || show.linkMap || '').trim();
      const item: ReminderSession = {
        key: `${show.id}_${dayIndex}_${day.ngay}`,
        show,
        dayIndex,
        day,
        dateISO: day.ngay,
        startTime: (day.tu || show.gioBatDau || '06:30').trim(),
        endTime: (day.den || show.gioKetThuc || '13:00').trim(),
        packageName: (day.goiChup || show.goiChup || '').trim(),
        crewName: (day.thoChup || show.thoChup || '').trim(),
        location,
        mapUrl: buildMapSearchUrl(rawMap, location),
      };

      if (day.ngay === today) {
        todaySessions.push(item);
      } else if (day.ngay === tomorrow) {
        tomorrowSessions.push(item);
        tomorrowShowIds.add(show.id);
      }
    });
  });

  const byTime = (a: ReminderSession, b: ReminderSession) =>
    a.startTime.localeCompare(b.startTime);

  todaySessions.sort(byTime);
  tomorrowSessions.sort(byTime);

  return {
    today,
    tomorrow,
    todaySessions,
    tomorrowSessions,
    tomorrowUniqueShowCount: tomorrowShowIds.size,
  };
}

export function getNotificationPermissionState(): NotificationPermState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function showSWNotification(
  title: string,
  body: string,
  tag: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    data: { url: '/' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const existingReg = await navigator.serviceWorker.getRegistration();
      const reg =
        existingReg ||
        (await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 1500)),
        ]));
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export async function requestAndEnableNotifications(
  shows: ShowRecord[]
): Promise<{ permission: NotificationPermState; sentCount: number }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { permission: 'unsupported', sentCount: 0 };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { permission, sentCount: 0 };
  }

  const sentCount = await checkAndDispatchTomorrowNotifications(shows);
  if (sentCount === 0) {
    await showSWNotification(
      '✅ Đã bật nhắc lịch Studio',
      'Hệ thống sẽ tự động thông báo lịch chụp ngày mai trên thiết bị này.',
      'studio-notification-enabled'
    );
  }
  return { permission, sentCount };
}

function getNotifiedKeysForToday(today: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(`${NOTIFIED_STORAGE_PREFIX}${today}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map(String));
    }
  } catch {
    // Ignore storage parse error
  }
  return new Set();
}

function saveNotifiedKeysForToday(today: string, keys: Set<string>): void {
  try {
    const currentKey = `${NOTIFIED_STORAGE_PREFIX}${today}`;
    window.localStorage.setItem(currentKey, JSON.stringify(Array.from(keys)));

    // Prune older date flags to keep localStorage clean
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(NOTIFIED_STORAGE_PREFIX) && k !== currentKey) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage write error
  }
}

export async function checkAndDispatchTomorrowNotifications(
  shows: ShowRecord[]
): Promise<number> {
  if (getNotificationPermissionState() !== 'granted') return 0;

  const { today, tomorrow, tomorrowSessions } = getReminderSessions(shows);
  if (!tomorrowSessions.length) return 0;

  const notifiedKeys = getNotifiedKeysForToday(today);
  const dateLabel = formatDayMonthVN(tomorrow);
  let sentCount = 0;

  for (const session of tomorrowSessions) {
    if (notifiedKeys.has(session.key)) continue;

    const title = `📅 Nhắc lịch show ngày mai (${dateLabel})`;
    const body = `${session.startTime} - ${session.show.tenKhach} | Địa điểm: ${
      session.location || 'Chưa cập nhật'
    } | Thợ: ${session.crewName || 'Chưa phân công'}`;

    const ok = await showSWNotification(title, body, `tomorrow-${session.key}`);
    if (ok) {
      notifiedKeys.add(session.key);
      sentCount += 1;
    }
  }

  if (sentCount > 0) {
    saveNotifiedKeysForToday(today, notifiedKeys);
  }

  return sentCount;
}
