import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Lock,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Sunset,
} from 'lucide-react';
import { STUDIO_GREETING_MESSAGES } from '../constants/greetings';
import {
  formatLunarDateShort,
  getLunarInfoFromISO,
  getVietnamRealtimeClock,
  type VietnameseLunarInfo,
} from '../lib/lunarCalendar';
import { getReminderSessions } from '../lib/notifications';
import { formatDateVN, formatVN, getShowServiceBadge, todayISO } from '../lib/utils';
import type { GoogleCalEvent, ShowRecord, TransactionRecord } from '../types';
import { DailyLunarBlockCard } from './DailyLunarBlockCard';

interface OverviewTabProps {
  studioName?: string;
  shows: ShowRecord[];
  transactions: TransactionRecord[];
  calendarConnected: boolean;
  calendarSyncing: boolean;
  calendarEvents: GoogleCalEvent[];
  canUseGoogleCalendar?: boolean;
  canViewAdvancedCharts?: boolean;
  onRequireUpgrade?: (notice: string, suggestedPlan: 'monthly' | 'yearly') => void;
  onConnectCalendar: () => Promise<void>;
  onRefreshCalendar: () => Promise<void>;
  onImportCalEvent: (ev: GoogleCalEvent) => void;
  onQuickBookDate?: (isoDate: string) => void;
  onEditShow: (show: ShowRecord) => void;
  onOpenA5: (show: ShowRecord) => void;
  onOpenReminders?: () => void;
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function getTimeOfDayGreeting(): {
  label: string;
  period: 'morning' | 'noon' | 'afternoon' | 'evening';
} {
  const { hour } = getVietnamRealtimeClock();
  if (hour >= 5 && hour < 11) {
    return { label: 'Chào buổi sáng', period: 'morning' };
  }
  if (hour >= 11 && hour < 14) {
    return { label: 'Chào buổi trưa', period: 'noon' };
  }
  if (hour >= 14 && hour < 18) {
    return { label: 'Chào buổi chiều', period: 'afternoon' };
  }
  return { label: 'Chào buổi tối', period: 'evening' };
}

function pickRandomGreetingIndex(exclude?: number): number {
  const total = STUDIO_GREETING_MESSAGES.length;
  if (total <= 1) return 0;
  let idx = Math.floor(Math.random() * total);
  if (exclude !== undefined && idx === exclude) {
    idx = (idx + 1 + Math.floor(Math.random() * (total - 1))) % total;
  }
  return idx;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  studioName,
  shows,
  transactions,
  calendarConnected,
  calendarSyncing,
  calendarEvents,
  canUseGoogleCalendar = true,
  canViewAdvancedCharts = true,
  onRequireUpgrade,
  onConnectCalendar,
  onRefreshCalendar,
  onImportCalEvent,
  onQuickBookDate,
  onEditShow,
  onOpenA5,
  onOpenReminders,
}) => {
  const today = todayISO();
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));

  const [greetingIndex, setGreetingIndex] = useState<number>(() => pickRandomGreetingIndex());
  const timeGreeting = useMemo(() => getTimeOfDayGreeting(), []);
  const greetingMessage = STUDIO_GREETING_MESSAGES[greetingIndex] || STUDIO_GREETING_MESSAGES[0];

  const [kpiScope, setKpiScope] = useState<'month' | 'year' | 'all'>('year');
  const [chartYear, setChartYear] = useState<number>(currentYear);
  const [calMonth, setCalMonth] = useState<{ year: number; month: number }>({
    year: currentYear,
    month: currentMonth,
  });
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  const currentMonthPrefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
  const selectedYearPrefix = `${chartYear}-`;

  const handleSelectDateSynced = (isoDate: string) => {
    setSelectedDate(isoDate);
    const parts = isoDate.split('-').map(Number);
    if (parts.length === 3 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      setCalMonth({ year: parts[0], month: parts[1] });
    }
  };

  const kpis = useMemo(() => {
    const matchDate = (d: string) => {
      if (kpiScope === 'all') return true;
      if (kpiScope === 'year') return d.startsWith(selectedYearPrefix);
      return d.startsWith(currentMonthPrefix);
    };

    const activeShows = shows.filter(
      (s) => s.trangThai !== 'Hủy' && matchDate(s.ngayChup || '')
    );
    const filteredTx = transactions.filter((t) => matchDate(t.ngay || ''));

    const doanhThuDuKien = activeShows.reduce((sum, s) => sum + (s.tongTien || 0), 0);
    const thucThu = filteredTx
      .filter((t) => t.loai === 'Thu')
      .reduce((sum, t) => sum + (t.soTien || 0), 0);
    const thucChi = filteredTx
      .filter((t) => t.loai === 'Chi')
      .reduce((sum, t) => sum + (t.soTien || 0), 0);
    const loiNhuan = thucThu - thucChi;
    const khachConNo = activeShows.reduce(
      (sum, s) => sum + Math.max(0, (s.tongTien || 0) - (s.daThanhToan || 0)),
      0
    );
    const chiThoDuKien = activeShows.reduce(
      (sum, s) => sum + Math.max(0, Number(s.conChuaChiTho) || 0),
      0
    );

    return {
      soShow: activeShows.length,
      doanhThuDuKien,
      thucThu,
      thucChi,
      loiNhuan,
      khachConNo,
      chiThoDuKien,
    };
  }, [shows, transactions, kpiScope, currentMonthPrefix, selectedYearPrefix]);

  const monthlyData = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      label: `T${idx + 1}`,
      thu: 0,
      chi: 0,
    }));

    const prefix = `${chartYear}-`;
    transactions.forEach((tx) => {
      if (!tx.ngay || !tx.ngay.startsWith(prefix)) return;
      const m = Number(tx.ngay.slice(5, 7));
      if (m >= 1 && m <= 12) {
        if (tx.loai === 'Thu') months[m - 1].thu += tx.soTien || 0;
        else months[m - 1].chi += tx.soTien || 0;
      }
    });

    const maxVal = Math.max(1000000, ...months.map((m) => Math.max(m.thu, m.chi)));
    return { months, maxVal };
  }, [transactions, chartYear]);

  // Build map of shows per ISO date (including multi-day shows)
  const showsByDate = useMemo(() => {
    const map: Record<string, ShowRecord[]> = {};
    shows.forEach((s) => {
      if (s.trangThai === 'Hủy') return;
      const seenDates = new Set<string>();
      (s.lichChiTiet.length ? s.lichChiTiet : [{ ngay: s.ngayChup }]).forEach((d) => {
        if (!d.ngay || seenDates.has(d.ngay)) return;
        seenDates.add(d.ngay);
        if (!map[d.ngay]) map[d.ngay] = [];
        map[d.ngay].push(s);
      });
    });
    return map;
  }, [shows]);

  const calendarCells = useMemo(() => {
    const { year, month } = calMonth;
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    // Convert Sunday=0..Saturday=6 to Monday=0..Sunday=6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: {
      dateStr: string | null;
      dayNum: number | null;
      lunar: VietnameseLunarInfo | null;
    }[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateStr: null, dayNum: null, lunar: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateStr, dayNum: d, lunar: getLunarInfoFromISO(dateStr) });
    }
    return cells;
  }, [calMonth]);

  const selectedDayShows = showsByDate[selectedDate] || [];
  const selectedDayLunar = useMemo(
    () => getLunarInfoFromISO(selectedDate),
    [selectedDate]
  );

  const upcomingShows = useMemo(() => {
    return shows
      .filter(
        (s) =>
          s.trangThai !== 'Hủy' &&
          (s.ngayChup >= today || s.lichChiTiet.some((d) => d.ngay >= today))
      )
      .sort((a, b) => a.ngayChup.localeCompare(b.ngayChup))
      .slice(0, 8);
  }, [shows, today]);

  const shiftCalMonth = (delta: number) => {
    setCalMonth((prev) => {
      const d = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    });
  };

  const { tomorrowSessions, tomorrowUniqueShowCount } = useMemo(
    () => getReminderSessions(shows),
    [shows]
  );

  const GreetingIcon =
    timeGreeting.period === 'evening'
      ? Moon
      : timeGreeting.period === 'afternoon'
      ? Sunset
      : Sun;

  return (
    <div className="space-y-6">
      {tomorrowSessions.length > 0 && (
        <button
          type="button"
          onClick={() => onOpenReminders?.()}
          className="w-full text-left rounded-2xl border border-amber-300 bg-amber-50 hover:bg-amber-100/80 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors shadow-xs"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/25 text-amber-800 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs sm:text-sm font-bold text-amber-950">
                Nhắc lịch ngày mai: Bạn có {tomorrowUniqueShowCount || tomorrowSessions.length} show chuẩn bị chụp
                {tomorrowSessions.length > (tomorrowUniqueShowCount || 0)
                  ? ` (${tomorrowSessions.length} buổi)`
                  : ''}
              </div>
              <div className="text-xs text-amber-900 truncate">
                {tomorrowSessions
                  .map((s) => `${s.startTime} ${s.show.tenKhach}`)
                  .join(' · ')}
              </div>
            </div>
          </div>
          <span className="text-xs font-bold text-amber-900 underline whitespace-nowrap shrink-0">
            Xem chi tiết →
          </span>
        </button>
      )}

      {/* Warm Studio Greeting & Care Message Banner */}
      <div className="rounded-2xl border border-[#DCE5EA] bg-gradient-to-r from-[#F2F7F9] via-white to-[#FBF7EE] px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#005570]/10 text-[#005570] flex items-center justify-center shrink-0">
            <GreetingIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="font-display font-bold text-sm sm:text-[15px] text-[#00445B] truncate">
              {timeGreeting.label}, {studioName || 'Studio'}!
            </div>
            <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
              {greetingMessage}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setGreetingIndex((prev) => pickRandomGreetingIndex(prev))}
          title="Đổi lời chúc / câu hỏi thăm khác"
          aria-label="Đổi lời chúc / câu hỏi thăm khác"
          className="min-w-[38px] min-h-[38px] rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-[#005570] flex items-center justify-center shrink-0 transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* Scope Filter + Heading */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-[#00445B]">Tổng quan hoạt động</h2>

        <div className="inline-flex items-center gap-1 p-1 bg-[#E7EFF3] rounded-xl">
          {[
            { id: 'month' as const, label: 'Tháng này' },
            { id: 'year' as const, label: `Năm ${chartYear}` },
            { id: 'all' as const, label: 'Tất cả' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setKpiScope(item.id)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                kpiScope === item.id
                  ? 'bg-white text-[#00445B] shadow-sm'
                  : 'text-slate-600 hover:text-[#00445B]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4">
        <div className="bg-white border border-[#DCE5EA] rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Show nhận</div>
          <div className="font-mono-num text-xl font-bold text-[#00445B]">{kpis.soShow}</div>
          <div className="text-[11px] text-slate-500 font-mono-num">
            HĐ: {formatVN(kpis.doanhThuDuKien)} đ
          </div>
        </div>

        <div className="bg-white border border-[#DCE5EA] rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Thực thu</div>
          <div className="font-mono-num text-xl font-bold text-emerald-700">
            {formatVN(kpis.thucThu)}
          </div>
          <div className="text-[11px] text-slate-500">Sổ Thu</div>
        </div>

        <div className="bg-white border border-[#DCE5EA] rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Thực chi</div>
          <div className="font-mono-num text-xl font-bold text-red-600">
            {formatVN(kpis.thucChi)}
          </div>
          <div className="text-[11px] text-slate-500">Sổ Chi</div>
        </div>

        <div className="bg-white border border-[#DCE5EA] rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Lợi nhuận ròng</div>
          <div
            className={`font-mono-num text-xl font-bold ${
              kpis.loiNhuan >= 0 ? 'text-[#00445B]' : 'text-red-600'
            }`}
          >
            {formatVN(kpis.loiNhuan)}
          </div>
          <div className="text-[11px] text-slate-500">Thu - Chi</div>
        </div>

        <div className="bg-white border border-[#DCE5EA] rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Khách còn nợ</div>
          <div className="font-mono-num text-xl font-bold text-[#B38322]">
            {formatVN(kpis.khachConNo)}
          </div>
          <div className="text-[11px] text-slate-500">Chờ tất toán</div>
        </div>

        <div className="bg-white border border-[#DCE5EA] rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Cast dự kiến</div>
          <div className="font-mono-num text-xl font-bold text-[#005570]">
            {formatVN(kpis.chiThoDuKien)}
          </div>
          <div className="text-[11px] text-slate-500">Chưa chi thợ</div>
        </div>
      </div>

      {/* Symmetrical 2-Column Center Row: Elevated Lịch Mini + Daily Lunar Block Calendar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Left: Elevated Mini Calendar */}
        <div className="bg-white border border-[#005570]/25 rounded-2xl shadow-md overflow-hidden flex flex-col h-full">
          {/* Signature Header Bar */}
          <div className="bg-gradient-to-r from-[#00445B] to-[#005570] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarIcon className="w-4 h-4 text-[#E8C56E] shrink-0" />
              <h3 className="font-display font-bold text-sm sm:text-[15px] text-white whitespace-nowrap">
                Lịch Mini · Tháng {calMonth.month}/{calMonth.year}
              </h3>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => shiftCalMonth(-1)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
                title="Tháng trước"
                aria-label="Tháng trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleSelectDateSynced(today)}
                className="min-h-[34px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white whitespace-nowrap transition-colors"
              >
                Hôm nay
              </button>
              <button
                type="button"
                onClick={() => shiftCalMonth(1)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
                title="Tháng sau"
                aria-label="Tháng sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-4">
            <div className="space-y-3.5">
              {/* Optional Google Calendar Integration Bar */}
              <div className="flex items-center justify-between gap-2 py-2 px-3 rounded-xl bg-[#F4F7F9] border border-[#DCE5EA]">
                <span className="text-xs text-slate-600 truncate">
                  {calendarConnected
                    ? `Google Calendar (${calendarEvents.length} sự kiện)`
                    : 'Lịch nội bộ Studio'}
                </span>
                {calendarConnected && canUseGoogleCalendar ? (
                  <button
                    type="button"
                    onClick={onRefreshCalendar}
                    disabled={calendarSyncing}
                    className="min-h-[32px] px-2.5 rounded-lg bg-white border border-[#DCE5EA] text-xs font-semibold text-[#005570] hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${calendarSyncing ? 'animate-spin' : ''}`} />
                    <span>Làm mới</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!canUseGoogleCalendar) {
                        onRequireUpgrade?.(
                          'Tính năng Đồng bộ Google Lịch dành cho Gói 1 Năm trở lên.',
                          'yearly'
                        );
                        return;
                      }
                      void onConnectCalendar();
                    }}
                    disabled={canUseGoogleCalendar && calendarSyncing}
                    className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      canUseGoogleCalendar
                        ? 'bg-[#005570] text-white hover:bg-[#00445B]'
                        : 'bg-slate-200/90 text-slate-700 border border-slate-300 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-300'
                    }`}
                  >
                    {!canUseGoogleCalendar && <Lock className="w-3 h-3 text-amber-700" />}
                    <span>
                      {canUseGoogleCalendar && calendarSyncing
                        ? 'Đang kết nối...'
                        : 'Kết nối Google Calendar'}
                    </span>
                  </button>
                )}
              </div>

              {/* Calendar Grid with Vietnamese Lunar Calendar */}
              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className={`py-1 text-[11px] font-bold ${
                      wd === 'CN' ? 'text-[#B91C1C]' : 'text-slate-500'
                    }`}
                  >
                    {wd}
                  </div>
                ))}
                {calendarCells.map((cell, idx) => {
                  if (!cell.dateStr || !cell.dayNum) {
                    return <div key={`empty-${idx}`} className="min-h-[58px] sm:min-h-[62px]" />;
                  }
                  const dayShows = showsByDate[cell.dateStr] || [];
                  const isToday = cell.dateStr === today;
                  const isSelected = cell.dateStr === selectedDate;
                  const isSundayCell = idx % 7 === 6;
                  const lunar = cell.lunar;
                  const isMung1 = Boolean(lunar?.isMung1);
                  const isRam = Boolean(lunar?.isRam);
                  const isHoangDao = Boolean(lunar?.isHoangDao);
                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => handleSelectDateSynced(cell.dateStr!)}
                      className={`min-h-[58px] sm:min-h-[62px] px-0.5 py-1.5 rounded-xl flex flex-col items-center justify-between relative transition-all border ${
                        isSelected
                          ? 'bg-[#005570] text-white border-[#00445B] shadow-sm'
                          : isToday
                          ? 'bg-[#EAF4F7] text-[#00445B] border-[#D4A742] ring-1 ring-[#D4A742]/70'
                          : 'bg-white text-slate-800 border-transparent hover:bg-[#F4F7F9] hover:border-[#DCE5EA]'
                      }`}
                    >
                      {/* Top row: Solar day + subtle auspicious/full-moon marker dot */}
                      <div className="w-full flex items-center justify-center relative">
                        <span
                          className={`font-mono-num text-xs leading-none ${
                            isSelected || isToday ? 'font-bold' : 'font-semibold'
                          } ${!isSelected && isSundayCell ? 'text-[#B91C1C]' : ''}`}
                        >
                          {cell.dayNum}
                        </span>
                        {(isRam || isHoangDao) && (
                          <span
                            title={isRam ? 'Ngày Rằm (15 AL)' : 'Ngày Hoàng đạo'}
                            className={`w-1.5 h-1.5 rounded-full absolute right-0.5 top-0 ${
                              isRam
                                ? isSelected
                                  ? 'bg-[#FDBA74]'
                                  : 'bg-amber-500'
                                : isSelected
                                ? 'bg-[#E8C56E]'
                                : 'bg-emerald-500'
                            }`}
                          />
                        )}
                      </div>

                      {/* Middle: Vietnamese Lunar date */}
                      {lunar && (
                        <span
                          className={`font-mono-num text-[9px] leading-tight whitespace-nowrap ${
                            isMung1
                              ? isSelected
                                ? 'text-[#FED7AA] font-bold'
                                : 'text-orange-600 font-bold'
                              : isRam
                              ? isSelected
                                ? 'text-[#FDE68A] font-semibold'
                                : 'text-amber-700 font-semibold'
                              : isSelected
                              ? 'text-white/80'
                              : 'text-slate-400'
                          }`}
                        >
                          {lunar.shortLabel}
                        </span>
                      )}

                      {/* Bottom: Show count */}
                      <span
                        className={`text-[9px] leading-none font-mono-num h-3 flex items-center ${
                          dayShows.length > 0
                            ? isSelected
                              ? 'text-[#E8C56E] font-bold'
                              : 'text-[#006E90] font-bold'
                            : 'invisible'
                        }`}
                      >
                        {dayShows.length > 0 ? `${dayShows.length} show` : '-'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Mini Calendar Lunar Legend */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="font-bold text-orange-600 font-mono-num">1/x AL</span>
                  <span>Mùng 1</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span>Rằm 15</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>Hoàng đạo</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm border border-[#D4A742] bg-[#EAF4F7]" />
                  <span>Hôm nay</span>
                </span>
              </div>
            </div>

            {/* Selected Date Detail & Quick Book */}
            <div className="pt-3 border-t border-[#DCE5EA] space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-bold text-[#00445B] leading-snug">
                    Ngày {formatDateVN(selectedDate)}
                    {selectedDayLunar
                      ? ` · ${formatLunarDateShort(selectedDayLunar)} AL (${selectedDayLunar.canChiDay})`
                      : ''}
                  </div>
                  {selectedDayLunar && (
                    <div className="text-[11px] text-slate-500">
                      {selectedDayLunar.isMung1 && (
                        <span className="text-orange-700 font-semibold">Mùng 1 · </span>
                      )}
                      {selectedDayLunar.isRam && (
                        <span className="text-amber-700 font-semibold">Rằm 15 · </span>
                      )}
                      <span className={selectedDayLunar.isHoangDao ? 'text-emerald-700 font-medium' : ''}>
                        {selectedDayLunar.isHoangDao ? 'Ngày Hoàng đạo' : 'Ngày Hắc đạo'}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{selectedDayShows.length} show</span>
                    </div>
                  )}
                </div>

                {onQuickBookDate && (
                  <button
                    type="button"
                    onClick={() => onQuickBookDate(selectedDate)}
                    className="min-h-[34px] px-3 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#E8C56E]" />
                    <span>Chốt lịch ngày này</span>
                  </button>
                )}
              </div>

              {selectedDayShows.length === 0 ? (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#F4F7F9] border border-dashed border-[#DCE5EA] flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">Ngày này đang trống lịch</p>
                  {onQuickBookDate && (
                    <button
                      type="button"
                      onClick={() => onQuickBookDate(selectedDate)}
                      className="text-xs font-semibold text-[#005570] hover:underline whitespace-nowrap"
                    >
                      Chốt lịch ngay →
                    </button>
                  )}
                </div>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-2 pr-0.5">
                  {selectedDayShows.map((s) => {
                    const dayInfo =
                      s.lichChiTiet.find((d) => d.ngay === selectedDate) || s.lichChiTiet[0];
                    return (
                      <div
                        key={s.id}
                        className="p-2.5 rounded-xl bg-[#F4F7F9] border border-[#DCE5EA] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#0C2330] flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="truncate">{s.tenKhach}</span>
                            {(() => {
                              const badge = getShowServiceBadge(s);
                              return (
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold leading-none whitespace-nowrap shrink-0 ${badge.badgeClass}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} aria-hidden="true" />
                                  <span>{badge.label}</span>
                                </span>
                              );
                            })()}
                          </div>
                          <div className="text-[11px] text-slate-600 truncate">
                            {dayInfo?.tu}–{dayInfo?.den} · {dayInfo?.goiChup || s.goiChup}
                            {dayInfo?.thoChup ? ` · Thợ: ${dayInfo.thoChup}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onEditShow(s)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-white border border-[#DCE5EA] text-[11px] font-semibold text-[#005570] hover:bg-slate-50 whitespace-nowrap"
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenA5(s)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-[#005570] text-white text-[11px] font-semibold hover:bg-[#00445B] whitespace-nowrap"
                          >
                            Phiếu A5
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Unlinked Google Calendar events (only if connected and has events) */}
              {calendarConnected && calendarEvents.filter((e) => !e.linkedShowId).length > 0 && (
                <div className="pt-2 border-t border-[#DCE5EA] space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#00445B]">
                    Sự kiện Google Calendar chưa nhập
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1.5">
                    {calendarEvents
                      .filter((e) => !e.linkedShowId)
                      .slice(0, 6)
                      .map((ev) => (
                        <div
                          key={ev.eventId}
                          className="p-2 rounded-lg bg-[#F4F7F9] border border-[#DCE5EA] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#0C2330] truncate">
                              {ev.title}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatDateVN(ev.ngayChup)} · {ev.gioBatDau}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onImportCalEvent(ev)}
                            className="min-h-[28px] px-2.5 rounded-lg bg-[#005570] text-white text-[11px] font-semibold hover:bg-[#00445B] whitespace-nowrap shrink-0"
                          >
                            Nhập Show
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Daily Vietnamese Lunar Block Calendar */}
        <DailyLunarBlockCard
          selectedDate={selectedDate}
          today={today}
          onSelectDate={handleSelectDateSynced}
          onQuickBookDate={onQuickBookDate}
        />
      </div>

      {/* Bottom Row: 12-Month Thu – Chi Chart & Upcoming Shows */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 12-Month Revenue vs Expense Chart */}
        <div className="lg:col-span-7 bg-white border border-[#DCE5EA] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-sm text-[#00445B]">
                Biểu đồ Thu – Chi 12 tháng ({chartYear})
              </h3>
              <div className="flex items-center gap-4 mt-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#005570]" />
                  Thực thu
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#D4A742]" />
                  Thực chi
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setChartYear((y) => y - 1)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#DCE5EA] text-[#005570] hover:bg-[#F4F7F9]"
                aria-label="Năm trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 font-mono-num text-xs font-bold text-[#00445B]">
                {chartYear}
              </span>
              <button
                type="button"
                onClick={() => setChartYear((y) => y + 1)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#DCE5EA] text-[#005570] hover:bg-[#F4F7F9]"
                aria-label="Năm sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative pt-4">
            <div
              className={
                canViewAdvancedCharts
                  ? ''
                  : 'blur-[4px] pointer-events-none select-none opacity-65'
              }
            >
              {hoveredMonth !== null && canViewAdvancedCharts && (
                <div className="mb-3 px-3 py-2 rounded-xl bg-[#F4F7F9] border border-[#DCE5EA] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#00445B]">
                    Tháng {hoveredMonth + 1}/{chartYear}
                  </span>
                  <div className="flex items-center gap-4 font-mono-num">
                    <span className="text-emerald-700 font-semibold">
                      Thu: {formatVN(monthlyData.months[hoveredMonth].thu)} đ
                    </span>
                    <span className="text-red-600 font-semibold">
                      Chi: {formatVN(monthlyData.months[hoveredMonth].chi)} đ
                    </span>
                    <span className="text-[#00445B] font-bold">
                      Ròng:{' '}
                      {formatVN(
                        monthlyData.months[hoveredMonth].thu -
                          monthlyData.months[hoveredMonth].chi
                      )}{' '}
                      đ
                    </span>
                  </div>
                </div>
              )}

              <div className="h-60 flex items-end justify-between gap-1.5 sm:gap-2 border-b border-[#DCE5EA] pb-2">
                {monthlyData.months.map((m, idx) => {
                  const thuPct = Math.round((m.thu / monthlyData.maxVal) * 100);
                  const chiPct = Math.round((m.chi / monthlyData.maxVal) * 100);
                  return (
                    <div
                      key={m.label}
                      onMouseEnter={() => setHoveredMonth(idx)}
                      onMouseLeave={() => setHoveredMonth(null)}
                      onClick={() => setHoveredMonth(idx)}
                      className="flex-1 h-full flex flex-col justify-end items-center gap-1 cursor-pointer group"
                    >
                      <div className="w-full h-full flex items-end justify-center gap-0.5 sm:gap-1 px-0.5">
                        <div
                          style={{ height: `${Math.max(m.thu > 0 ? 4 : 0, thuPct)}%` }}
                          className="w-2.5 sm:w-3.5 bg-[#005570] group-hover:bg-[#006E90] rounded-t transition-all"
                          title={`Thu ${m.label}: ${formatVN(m.thu)} đ`}
                        />
                        <div
                          style={{ height: `${Math.max(m.chi > 0 ? 4 : 0, chiPct)}%` }}
                          className="w-2.5 sm:w-3.5 bg-[#D4A742]/80 group-hover:bg-[#D4A742] rounded-t transition-all"
                          title={`Chi ${m.label}: ${formatVN(m.chi)} đ`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between gap-1.5 sm:gap-2 pt-2">
                {monthlyData.months.map((m) => (
                  <div
                    key={m.label}
                    className="flex-1 text-center text-[11px] font-mono-num text-slate-500"
                  >
                    {m.label}
                  </div>
                ))}
              </div>
            </div>

            {!canViewAdvancedCharts && (
              <div className="absolute inset-0 flex items-center justify-center p-4">
                <div className="rounded-2xl bg-white/95 border border-[#DCE5EA] shadow-lg px-5 py-4 text-center space-y-2.5 max-w-xs">
                  <div className="mx-auto w-9 h-9 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
                    <Lock className="w-4 h-4 text-amber-700" />
                  </div>
                  <div className="text-xs font-bold text-[#00445B]">
                    Tính năng dành cho Gói 1 Năm trở lên
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Biểu đồ phân tích Thu – Chi chi tiết theo tháng.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onRequireUpgrade?.(
                        'Biểu đồ phân tích Thu – Chi chi tiết dành cho Gói 1 Năm trở lên.',
                        'yearly'
                      )
                    }
                    className="min-h-[34px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold transition-colors"
                  >
                    Nâng cấp ngay
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Upcoming Shows */}
        <div className="lg:col-span-5 bg-white border border-[#DCE5EA] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-[#00445B]">
              Show sắp tới ({upcomingShows.length})
            </h3>
          </div>

          {upcomingShows.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-[#F4F7F9] border border-dashed border-[#DCE5EA] text-xs text-slate-500">
              Chưa có show sắp tới.
            </div>
          ) : (
            <div className="divide-y divide-[#EFF4F6] border border-[#DCE5EA] rounded-xl overflow-hidden max-h-[340px] overflow-y-auto">
              {upcomingShows.map((s) => {
                const conLai = Math.max(0, s.tongTien - s.daThanhToan);
                return (
                  <div
                    key={s.id}
                    className="p-3 bg-white hover:bg-[#F4F7F9]/60 space-y-2 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-bold text-[#0C2330] truncate">
                            {s.tenKhach}
                          </span>
                          {(() => {
                            const badge = getShowServiceBadge(s);
                            return (
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold leading-none whitespace-nowrap ${badge.badgeClass}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} aria-hidden="true" />
                                <span>{badge.label}</span>
                              </span>
                            );
                          })()}
                          {s.lichChiTiet.length > 1 && (
                            <span className="text-[11px] text-slate-500">
                              · {s.lichChiTiet.length} ngày
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1 font-mono-num">
                            <Clock className="w-3 h-3 text-[#005570]" />
                            {formatDateVN(s.ngayChup)} ({s.gioBatDau}–{s.gioKetThuc})
                          </span>
                          {s.linkMap && (
                            <a
                              href={s.linkMap}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-[#005570] hover:text-[#003D52] underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Maps
                            </a>
                          )}
                        </div>
                        {s.diaDiem && (
                          <div className="flex items-center gap-1 text-[11px] text-slate-500 truncate">
                            <MapPin className="w-3 h-3 text-[#005570] shrink-0" />
                            <span className="truncate">{s.diaDiem}</span>
                          </div>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div className="font-mono-num text-xs font-bold text-[#0C2330]">
                          {formatVN(s.tongTien)} đ
                        </div>
                        {conLai > 0 && (
                          <div
                            className={`font-mono-num text-[10px] font-semibold ${
                              s.trangThai === 'Đã giao file (Chưa tất toán)'
                                ? 'text-orange-700'
                                : 'text-[#B38322]'
                            }`}
                          >
                            {s.trangThai === 'Đã giao file (Chưa tất toán)' ? 'Thiếu:' : 'Còn:'}{' '}
                            {formatVN(conLai)} đ
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-orange-700 truncate">
                        {s.trangThai === 'Đã giao file (Chưa tất toán)' ? s.trangThai : ''}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenA5(s)}
                          className="min-h-[30px] px-2.5 rounded-lg border border-[#DCE5EA] text-[11px] font-medium text-[#005570] hover:bg-[#F4F7F9] whitespace-nowrap"
                        >
                          Phiếu A5
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditShow(s)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#005570] text-white text-[11px] font-medium hover:bg-[#00445B] whitespace-nowrap"
                        >
                          Sửa
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
