import React, { useState } from 'react';
import { formatVN } from '../lib/utils';

export interface DoughnutSliceItem {
  category: string;
  amount: number;
  percent: number;
  color: string;
}

interface DoughnutBreakdownCardProps {
  title: string;
  periodLabel: string;
  totalLabel: string;
  emptyText: string;
  totalAmount: number;
  items: DoughnutSliceItem[];
}

export const DoughnutBreakdownCard: React.FC<DoughnutBreakdownCardProps> = ({
  title,
  periodLabel,
  totalLabel,
  emptyText,
  totalAmount,
  items,
}) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const radius = 68;
  const strokeWidth = 28;
  const size = 184;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  // Precompute cumulative dash offsets for each slice
  let cumulativeFraction = 0;
  const segments = items.map((item, idx) => {
    const fraction = totalAmount > 0 ? item.amount / totalAmount : 0;
    const rawLength = fraction * circumference;
    const gap = items.length > 1 ? Math.min(2.5, rawLength * 0.25) : 0;
    const dashLength = Math.max(0.5, rawLength - gap);
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return {
      ...item,
      idx,
      dashLength,
      dashOffset,
    };
  });

  const activeItem = activeIndex !== null ? items[activeIndex] || null : null;

  return (
    <div className="bg-white border border-[#DCE5EA] rounded-2xl p-5 flex flex-col justify-between space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display font-bold text-sm text-[#00445B]">{title}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">{periodLabel}</p>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-slate-500">{totalLabel}</div>
          <div className="font-mono-num text-sm font-bold text-[#00445B]">
            {formatVN(totalAmount)} đ
          </div>
        </div>
      </div>

      {items.length === 0 || totalAmount <= 0 ? (
        <div className="py-10 px-4 flex flex-col items-center justify-center text-center space-y-3 bg-[#F8FAFB] rounded-xl border border-dashed border-[#DCE5EA]">
          <svg width={116} height={116} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke="#DCE5EA"
              strokeWidth={strokeWidth}
              strokeDasharray="6 6"
            />
          </svg>
          <p className="text-xs text-slate-500">{emptyText}</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-12 gap-5 items-center">
          {/* Interactive SVG Doughnut + Tooltip */}
          <div className="sm:col-span-5 flex flex-col items-center justify-center relative">
            <div className="relative inline-flex items-center justify-center">
              <svg
                width={size}
                height={size}
                viewBox={`0 0 ${size} ${size}`}
                className="overflow-visible select-none"
                onMouseLeave={() => setActiveIndex(null)}
              >
                <g transform={`rotate(-90 ${center} ${center})`}>
                  {segments.map((seg) => {
                    const isActive = activeIndex === seg.idx;
                    const isDimmed = activeIndex !== null && !isActive;
                    return (
                      <circle
                        key={seg.category}
                        cx={center}
                        cy={center}
                        r={radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isActive ? strokeWidth + 6 : strokeWidth}
                        strokeDasharray={`${seg.dashLength} ${circumference}`}
                        strokeDashoffset={seg.dashOffset}
                        strokeLinecap="butt"
                        opacity={isDimmed ? 0.45 : 1}
                        className="cursor-pointer transition-all duration-150"
                        onMouseEnter={() => setActiveIndex(seg.idx)}
                        onClick={() =>
                          setActiveIndex((prev) => (prev === seg.idx ? null : seg.idx))
                        }
                      />
                    );
                  })}
                </g>
              </svg>

              {/* Center Hole Readout */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-6 text-center">
                {activeItem ? (
                  <>
                    <span className="font-mono-num text-base font-bold text-[#00445B]">
                      {activeItem.percent}%
                    </span>
                    <span className="font-mono-num text-[11px] font-semibold text-slate-600 truncate max-w-[96px]">
                      {formatVN(activeItem.amount)} đ
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider">
                      {totalLabel}
                    </span>
                    <span className="font-mono-num text-xs font-bold text-[#00445B] mt-0.5">
                      {formatVN(totalAmount)} đ
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Interactive Tooltip Pill */}
            <div className="min-h-[34px] mt-2 w-full flex items-center justify-center">
              {activeItem ? (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#00445B] text-white text-[11px] shadow-md max-w-full">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: activeItem.color }}
                  />
                  <span className="font-semibold truncate">{activeItem.category}:</span>
                  <span className="font-mono-num font-bold text-[#E8C56E] whitespace-nowrap">
                    {formatVN(activeItem.amount)} đ ({activeItem.percent}%)
                  </span>
                </div>
              ) : (
                <span className="text-[11px] text-slate-400">
                  Chạm hoặc di chuột vào biểu đồ để xem chi tiết
                </span>
              )}
            </div>
          </div>

          {/* Ranked Category List */}
          <div className="sm:col-span-7 space-y-2">
            {items.map((item, idx) => {
              const isActive = activeIndex === idx;
              return (
                <button
                  key={item.category}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onClick={() => setActiveIndex((prev) => (prev === idx ? null : idx))}
                  className={`w-full text-left px-3 py-2 rounded-xl border transition-colors flex items-center justify-between gap-2.5 ${
                    isActive
                      ? 'border-[#005570]/40 bg-[#F4F7F9]'
                      : 'border-transparent hover:bg-[#F8FAFB]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-xs font-semibold text-[#0C2330] truncate">
                      {item.category}
                    </span>
                  </div>

                  <div className="font-mono-num text-xs shrink-0 text-right">
                    <span className="font-bold text-[#00445B]">
                      {formatVN(item.amount)} đ
                    </span>{' '}
                    <span className="text-slate-500 font-semibold">({item.percent}%)</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
