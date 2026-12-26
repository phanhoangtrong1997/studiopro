import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import autumnBg from '../assets/images/calendar_autumn_bg_1797860280846.jpg';
import springBg from '../assets/images/calendar_spring_bg_1797860278545.jpg';
import summerBg from '../assets/images/calendar_summer_bg_1797860280169.jpg';
import winterBg from '../assets/images/calendar_winter_bg_1797860285099.jpg';
import { DAILY_VIETNAMESE_QUOTES } from '../constants/quotes';
import {
  getLunarInfoFromISO,
  getVietnamRealtimeClock,
  jdFromDate,
  type VietnamRealtimeClock,
} from '../lib/lunarCalendar';

interface DailyLunarBlockCardProps {
  selectedDate: string;
  today: string;
  onSelectDate: (isoDate: string) => void;
  onQuickBookDate?: (isoDate: string) => void;
}

const WEEKDAY_NAMES_VI = [
  'CHỦ NHẬT',
  'THỨ HAI',
  'THỨ BA',
  'THỨ TƯ',
  'THỨ NĂM',
  'THỨ SÁU',
  'THỨ BẢY',
] as const;

function parseISOParts(isoDate: string): { year: number; month: number; day: number } {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  }
  return { year: parts[0], month: parts[1], day: parts[2] };
}

function addDaysISO(isoDate: string, delta: number): string {
  const { year, month, day } = parseISOParts(isoDate);
  const d = new Date(year, month - 1, day + delta);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dayStr = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dayStr}`;
}

function getSeasonArtwork(month: number): {
  src: string;
  label: string;
  imgClass: string;
  fallbackGradient: string;
} {
  if (month >= 2 && month <= 4) {
    return {
      src: springBg,
      label: 'Mùa Xuân',
      imgClass: 'w-full h-full object-cover object-center',
      fallbackGradient: 'from-[#FFF8F6] via-[#FFFDFB] to-[#F7F1EE]',
    };
  }
  if (month >= 5 && month <= 7) {
    return {
      src: summerBg,
      label: 'Mùa Hạ',
      // Crop cleanly inside the paper rectangle to avoid outer photo wall margin
      imgClass: 'w-full h-full object-cover object-[50%_54%] scale-[1.44]',
      fallbackGradient: 'from-[#F1FAFC] via-[#FFFDF9] to-[#F9F3F4]',
    };
  }
  if (month >= 8 && month <= 10) {
    return {
      src: autumnBg,
      label: 'Mùa Thu',
      imgClass: 'w-full h-full object-cover object-center',
      fallbackGradient: 'from-[#FBF7EE] via-[#FFFDF8] to-[#F6EFE1]',
    };
  }
  return {
    src: winterBg,
    label: 'Mùa Đông',
    imgClass: 'w-full h-full object-cover object-center',
    fallbackGradient: 'from-[#F2F7F9] via-[#FAFCFD] to-[#EAF1F4]',
  };
}

export const DailyLunarBlockCard: React.FC<DailyLunarBlockCardProps> = ({
  selectedDate,
  today,
  onSelectDate,
  onQuickBookDate,
}) => {
  const [clock, setClock] = useState<VietnamRealtimeClock>(() => getVietnamRealtimeClock());
  const [imgFailedMap, setImgFailedMap] = useState<Record<string, boolean>>({});
  const [quoteOffset, setQuoteOffset] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(getVietnamRealtimeClock());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const { year, month, day } = useMemo(() => parseISOParts(selectedDate), [selectedDate]);
  const weekdayIdx = useMemo(
    () => new Date(year, month - 1, day).getDay(),
    [year, month, day]
  );
  const isSunday = weekdayIdx === 0;
  const weekdayLabel = WEEKDAY_NAMES_VI[weekdayIdx];
  const lunar = useMemo(() => getLunarInfoFromISO(selectedDate), [selectedDate]);
  const season = useMemo(() => getSeasonArtwork(month), [month]);

  const defaultQuoteIndex = useMemo(() => {
    const jd = jdFromDate(day, month, year);
    return Math.abs(jd) % DAILY_VIETNAMESE_QUOTES.length;
  }, [day, month, year]);

  const activeQuote =
    DAILY_VIETNAMESE_QUOTES[(defaultQuoteIndex + quoteOffset) % DAILY_VIETNAMESE_QUOTES.length];

  const handleCycleQuote = () => {
    setQuoteOffset((prev) => (prev + 1) % DAILY_VIETNAMESE_QUOTES.length);
  };

  const monthStr = String(month).padStart(2, '0');
  const isTodaySelected = selectedDate === today;

  return (
    <div className="bg-white border border-[#005570]/25 rounded-2xl shadow-md overflow-hidden flex flex-col h-full">
      {/* Top Bar: Day controls + THÁNG MM - YYYY + Quick Book */}
      <div className="bg-gradient-to-r from-[#00445B] to-[#005570] text-white px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onSelectDate(addDaysISO(selectedDate, -1))}
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Ngày trước"
            aria-label="Ngày trước"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setQuoteOffset(0);
              onSelectDate(today);
            }}
            className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              isTodaySelected
                ? 'bg-[#E8C56E] text-[#003445]'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            Hôm nay
          </button>
          <button
            type="button"
            onClick={() => onSelectDate(addDaysISO(selectedDate, 1))}
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Ngày sau"
            aria-label="Ngày sau"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <h3 className="font-display font-bold text-sm sm:text-[15px] tracking-wide text-white whitespace-nowrap">
          THÁNG {monthStr} – {year}
        </h3>

        {onQuickBookDate ? (
          <button
            type="button"
            onClick={() => onQuickBookDate(selectedDate)}
            className="min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-[#E8C56E] hover:bg-[#DFB95A] text-[#003445] text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Chốt lịch ngày này</span>
            <span className="sm:hidden">Chốt lịch</span>
          </button>
        ) : (
          <div className="w-8" aria-hidden="true" />
        )}
      </div>

      {/* Middle Canvas: Seasonal watercolor background + giant solar day + weekday + quote */}
      <div
        className={`relative flex-1 flex flex-col items-center justify-between px-5 sm:px-7 py-6 sm:py-8 overflow-hidden min-h-[320px] bg-gradient-to-b ${season.fallbackGradient}`}
      >
        {!imgFailedMap[season.src] && (
          <img
            src={season.src}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() =>
              setImgFailedMap((prev) => ({ ...prev, [season.src]: true }))
            }
            className={`absolute inset-0 pointer-events-none select-none opacity-85 ${season.imgClass}`}
          />
        )}

        {/* Luminous soft radial scrim keeps center ink crisp against watercolor edges */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.78)_0%,rgba(255,255,255,0.42)_60%,rgba(255,255,255,0.12)_100%)]"
        />

        {/* Quiet top editorial metadata line */}
        <div className="relative z-10 text-[11px] font-semibold tracking-wide text-[#00445B]/85 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center">
          <span>{season.label}</span>
          {lunar && (
            <>
              <span aria-hidden="true">·</span>
              <span className={lunar.isHoangDao ? 'text-emerald-800' : 'text-slate-600'}>
                {lunar.isHoangDao ? 'Ngày Hoàng đạo' : 'Ngày Hắc đạo'}
              </span>
            </>
          )}
          {lunar?.isMung1 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-orange-700 font-bold">Mùng 1 Âm lịch</span>
            </>
          )}
          {lunar?.isRam && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-800 font-bold">Ngày Rằm 15</span>
            </>
          )}
        </div>

        {/* Center Hero: Giant Solar Day + Weekday */}
        <div className="relative z-10 flex flex-col items-center text-center my-3 sm:my-4">
          <div
            className={`font-display font-bold leading-none tabular-nums tracking-tight select-none drop-shadow-[0_1px_0_rgba(255,255,255,0.85)] ${
              isSunday ? 'text-[#B91C1C]' : 'text-[#00445B]'
            } text-[clamp(4.75rem,8.5vw,7rem)]`}
          >
            {day}
          </div>
          <div
            className={`mt-2 font-display font-bold text-base sm:text-xl tracking-[0.16em] ${
              isSunday ? 'text-[#B91C1C]' : 'text-[#0C2330]'
            }`}
          >
            {weekdayLabel}
          </div>
          {!isTodaySelected && (
            <div className="mt-1 text-[11px] font-medium text-slate-600">
              Đang xem ngày {String(day).padStart(2, '0')}/{monthStr}/{year}
            </div>
          )}
        </div>

        {/* Bottom Quote / Ca dao (clickable to cycle) */}
        <button
          type="button"
          onClick={handleCycleQuote}
          title="Bấm để xem câu khác"
          className="relative z-10 w-full max-w-md mx-auto rounded-xl bg-white/75 backdrop-blur-[2px] border border-[#005570]/12 hover:border-[#005570]/30 hover:bg-white/90 px-4 py-3 text-center transition-colors group"
        >
          <p className="text-xs sm:text-[13px] italic leading-relaxed text-[#1E3A47] font-medium">
            &ldquo;{activeQuote.text}&rdquo;
          </p>
          <div className="mt-1.5 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[#005570]">
            <span>— {activeQuote.author}</span>
            <RefreshCw className="w-3 h-3 opacity-50 group-hover:opacity-100 transition-opacity shrink-0" />
          </div>
        </button>
      </div>

      {/* Bottom 3-Column Traditional Block Strip: GIỜ | NGÀY | THÁNG */}
      <div className="grid grid-cols-3 divide-x divide-[#DCE5EA] border-t border-[#DCE5EA] bg-white">
        {/* Column 1: Real-time Vietnam Clock + Can Chi Hour */}
        <div className="px-2 sm:px-3 py-3.5 text-center flex flex-col items-center justify-between gap-1">
          <span className="text-[10px] font-bold tracking-[0.14em] text-slate-500">
            GIỜ
          </span>
          <div className="font-mono-num text-sm sm:text-xl font-bold text-[#00445B] tabular-nums leading-tight">
            {clock.timeStr}
          </div>
          <div className="space-y-0.5 leading-tight">
            <div className="text-[11px] font-semibold text-[#0C2330] truncate max-w-full">
              Giờ {clock.canChiHour}
            </div>
            <div
              className={`text-[10px] font-bold ${
                clock.isHoangDaoHour ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {clock.isHoangDaoHour ? 'Hoàng đạo' : 'Hắc đạo'}
            </div>
          </div>
        </div>

        {/* Column 2: Lunar Day + Can Chi Day */}
        <div className="px-2 sm:px-3 py-3.5 text-center flex flex-col items-center justify-between gap-1">
          <span className="text-[10px] font-bold tracking-[0.14em] text-slate-500">
            NGÀY
          </span>
          <div
            className={`font-mono-num text-2xl sm:text-3xl font-bold tabular-nums leading-none ${
              lunar?.isMung1
                ? 'text-orange-700'
                : lunar?.isRam
                ? 'text-amber-700'
                : 'text-[#00445B]'
            }`}
          >
            {lunar?.lunarDay ?? '–'}
          </div>
          <div className="space-y-0.5 leading-tight">
            <div className="text-[11px] font-semibold text-[#0C2330] truncate max-w-full">
              {lunar ? `Ngày ${lunar.canChiDay}` : ''}
            </div>
            <div
              className={`text-[10px] font-bold ${
                lunar?.isHoangDao ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {lunar ? (lunar.isHoangDao ? 'Hoàng đạo' : 'Hắc đạo') : ''}
            </div>
          </div>
        </div>

        {/* Column 3: Lunar Month + Can Chi Month & Year */}
        <div className="px-2 sm:px-3 py-3.5 text-center flex flex-col items-center justify-between gap-1">
          <span className="text-[10px] font-bold tracking-[0.14em] text-slate-500">
            THÁNG
          </span>
          <div className="flex items-baseline justify-center gap-1 leading-none">
            <span className="font-mono-num text-2xl sm:text-3xl font-bold text-[#00445B] tabular-nums">
              {lunar?.lunarMonth ?? '–'}
            </span>
            {lunar?.isLeapMonth && (
              <span className="text-[10px] font-bold text-orange-700">
                Nhuận
              </span>
            )}
          </div>
          <div className="space-y-0.5 leading-tight">
            <div className="text-[11px] font-semibold text-[#0C2330] truncate max-w-full">
              {lunar ? `Tháng ${lunar.canChiMonth}` : ''}
            </div>
            <div className="text-[10px] font-medium text-slate-600 truncate max-w-full">
              {lunar ? `Năm ${lunar.canChiYear}` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
