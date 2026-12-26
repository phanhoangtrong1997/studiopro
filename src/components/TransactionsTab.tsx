import React, { useMemo, useState } from 'react';
import { Edit3, Lock, Plus, Search, Trash2, X } from 'lucide-react';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../constants/packages';
import type { BatchTransactionInput } from '../lib/firestoreService';
import {
  formatDateVN,
  formatVN,
  normalizeTransactionCategory,
  todayISO,
} from '../lib/utils';
import type { ShowRecord, TransactionRecord, TransactionType } from '../types';
import { DoughnutBreakdownCard, type DoughnutSliceItem } from './DoughnutBreakdownCard';
import { MoneyInput } from './MoneyInput';

interface TransactionsTabProps {
  transactions: TransactionRecord[];
  shows: ShowRecord[];
  canViewAdvancedCharts?: boolean;
  onRequireUpgrade?: (notice: string, suggestedPlan: 'monthly' | 'yearly') => void;
  onSaveBatch: (payload: BatchTransactionInput) => Promise<void>;
  onDeleteTransaction: (txId: string) => Promise<void>;
}

export const TransactionsTab: React.FC<TransactionsTabProps> = ({
  transactions,
  shows,
  canViewAdvancedCharts = true,
  onRequireUpgrade,
  onSaveBatch,
  onDeleteTransaction,
}) => {
  const today = todayISO();
  const [periodMonth, setPeriodMonth] = useState<string>(today.slice(0, 7)); // YYYY-MM or 'all'
  const [search, setSearch] = useState('');
  const [mobileColumn, setMobileColumn] = useState<TransactionType>('Thu');

  // Batch modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | undefined>(undefined);
  const [ngay, setNgay] = useState(today);
  const [loai, setLoai] = useState<TransactionType>('Thu');
  const [selectedShowId, setSelectedShowId] = useState('');
  const [items, setItems] = useState<{ hangMuc: string; soTien: number; ghiChu: string }[]>([
    { hangMuc: INCOME_CATEGORIES[0], soTien: 0, ghiChu: '' },
  ]);
  const [customRowIndices, setCustomRowIndices] = useState<number[]>([]);
  const [markCrewPaidDays, setMarkCrewPaidDays] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteTx, setConfirmDeleteTx] = useState<TransactionRecord | null>(null);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([today.slice(0, 7)]);
    transactions.forEach((t) => {
      if (t.ngay && t.ngay.length >= 7) set.add(t.ngay.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions, today]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (periodMonth !== 'all' && !(t.ngay || '').startsWith(periodMonth)) return false;
      if (!q) return true;
      return (
        t.hangMuc.toLowerCase().includes(q) ||
        t.tenShow.toLowerCase().includes(q) ||
        t.ghiChu.toLowerCase().includes(q)
      );
    });
  }, [transactions, periodMonth, search]);

  const thuList = useMemo(() => filtered.filter((t) => t.loai === 'Thu'), [filtered]);
  const chiList = useMemo(() => filtered.filter((t) => t.loai === 'Chi'), [filtered]);

  const totalThu = useMemo(() => thuList.reduce((s, t) => s + (t.soTien || 0), 0), [thuList]);
  const totalChi = useMemo(() => chiList.reduce((s, t) => s + (t.soTien || 0), 0), [chiList]);

  const periodLabel =
    periodMonth === 'all'
      ? 'Tất cả thời gian'
      : `Tháng ${periodMonth.slice(5, 7)}/${periodMonth.slice(0, 4)}`;

  const { incomeBreakdown, expenseBreakdown, totalIncomeBreakdown, totalExpenseBreakdown } =
    useMemo(() => {
      const INCOME_CATEGORY_COLOR_MAP: Record<string, string> = {
        'Tiền show cưới': '#005F73',
        'Tiền dịch vụ Makeup': '#DB2777',
        'Tiền chụp Baby / Gia đình': '#EA580C',
        'Tiền chụp Couple / Chụp lẻ': '#7C3AED',
        'Tiền show gia công': '#2563EB',
        'Tiền in hình / Album thêm': '#0284C7',
        'Tiền lì xì / Cafe': '#D4A742',
        'Thu nhập khác': '#64748B',
      };

      const INCOME_FALLBACK_COLORS = [
        '#0D9488',
        '#0369A1',
        '#9333EA',
        '#059669',
        '#475569',
      ];

      const EXPENSE_COLORS = [
        '#E11D48', // Crimson rose
        '#D97706', // Terracotta amber
        '#7C3AED', // Plum violet
        '#475569', // Slate blue-gray
        '#EF4444', // Coral red
        '#A855F7', // Mauve purple
        '#64748B', // Steel gray
      ];

      const thuMap: Record<string, number> = {};
      const chiMap: Record<string, number> = {};
      let totalThuAmt = 0;
      let totalChiAmt = 0;

      transactions.forEach((tx) => {
        if (periodMonth !== 'all' && !(tx.ngay || '').startsWith(periodMonth)) return;
        const amt = Number(tx.soTien) || 0;
        if (amt <= 0) return;
        const cat = normalizeTransactionCategory(tx.loai, tx.hangMuc);
        if (tx.loai === 'Thu') {
          thuMap[cat] = (thuMap[cat] || 0) + amt;
          totalThuAmt += amt;
        } else {
          chiMap[cat] = (chiMap[cat] || 0) + amt;
          totalChiAmt += amt;
        }
      });

      const buildSlices = (
        map: Record<string, number>,
        total: number,
        palette: string[],
        colorMap?: Record<string, string>
      ): DoughnutSliceItem[] => {
        return Object.entries(map)
          .sort((a, b) => b[1] - a[1])
          .map(([category, amount], idx) => ({
            category,
            amount,
            percent: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0,
            color: (colorMap && colorMap[category]) || palette[idx % palette.length],
          }));
      };

      return {
        incomeBreakdown: buildSlices(
          thuMap,
          totalThuAmt,
          INCOME_FALLBACK_COLORS,
          INCOME_CATEGORY_COLOR_MAP
        ),
        expenseBreakdown: buildSlices(chiMap, totalChiAmt, EXPENSE_COLORS),
        totalIncomeBreakdown: totalThuAmt,
        totalExpenseBreakdown: totalChiAmt,
      };
    }, [transactions, periodMonth]);

  const linkedShow = useMemo(
    () => shows.find((s) => s.id === selectedShowId) || null,
    [shows, selectedShowId]
  );

  const openNewModal = (defaultType: TransactionType) => {
    setEditingTxId(undefined);
    setNgay(today);
    setLoai(defaultType);
    setSelectedShowId('');
    setMarkCrewPaidDays([]);
    setCustomRowIndices([]);
    setItems([
      {
        hangMuc: defaultType === 'Thu' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0],
        soTien: 0,
        ghiChu: '',
      },
    ]);
    setModalOpen(true);
  };

  const openEditModal = (tx: TransactionRecord) => {
    setEditingTxId(tx.id);
    setNgay(tx.ngay || today);
    setLoai(tx.loai);
    setSelectedShowId(tx.showId || '');
    setMarkCrewPaidDays([]);
    setCustomRowIndices([]);
    setItems([{ hangMuc: tx.hangMuc, soTien: tx.soTien, ghiChu: tx.ghiChu }]);
    setModalOpen(true);
  };

  const handleQuickFillUnpaidCrew = () => {
    if (!linkedShow) return;
    const unpaidIndices: number[] = [];
    const crewRows: { hangMuc: string; soTien: number; ghiChu: string }[] = [];
    linkedShow.lichChiTiet.forEach((d, idx) => {
      if (d.chiTho > 0 && !d.daChiTho) {
        unpaidIndices.push(idx);
        const dayTag =
          linkedShow.lichChiTiet.length > 1
            ? `Ngày ${idx + 1} (${formatDateVN(d.ngay)})`
            : `Ngày ${formatDateVN(d.ngay)}`;
        crewRows.push({
          hangMuc: 'Tiền cast thợ',
          soTien: d.chiTho,
          ghiChu: `Chi cast thợ ${d.thoChup ? `(${d.thoChup}) ` : ''}${dayTag}`,
        });
      }
    });
    if (crewRows.length) {
      setCustomRowIndices([]);
      setItems(crewRows);
      setMarkCrewPaidDays(unpaidIndices);
    }
  };

  const toggleCrewDay = (dayIdx: number) => {
    setMarkCrewPaidDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((i) => i !== dayIdx) : [...prev, dayIdx]
    );
  };

  const handleSubmitBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = items.filter((it) => it.soTien > 0 && it.hangMuc.trim());
    if (!valid.length) return;

    setSaving(true);
    try {
      const tenShow = linkedShow
        ? `${linkedShow.tenKhach} (${linkedShow.ngayChup})`
        : '';
      await onSaveBatch({
        id: editingTxId,
        ngay,
        loai,
        showId: selectedShowId,
        tenShow,
        items: valid,
        markCrewPaidDays: loai === 'Chi' ? markCrewPaidDays : [],
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const renderColumn = (
    title: string,
    type: TransactionType,
    rows: TransactionRecord[],
    total: number
  ) => (
    <div className="bg-white border border-[#DCE5EA] rounded-2xl overflow-hidden flex flex-col">
      <div className="px-5 py-4 border-b border-[#DCE5EA] flex items-center justify-between gap-3 bg-[#F4F7F9]">
        <div>
          <h3 className="font-display font-bold text-sm text-[#00445B]">
            {title} ({rows.length})
          </h3>
          <div
            className={`font-mono-num text-base font-bold ${
              type === 'Thu' ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatVN(total)} đ
          </div>
        </div>
        <button
          type="button"
          onClick={() => openNewModal(type)}
          className="min-h-[36px] px-3 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Thêm {type}</span>
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          Chưa có khoản {type.toLowerCase()} nào trong kỳ này.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {rows.map((tx) => (
            <div
              key={tx.id}
              className="px-5 py-3.5 hover:bg-slate-50 flex items-start justify-between gap-3 transition-colors"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">{tx.hangMuc}</span>
                  <span className="font-mono-num text-[11px] text-slate-500">
                    · {formatDateVN(tx.ngay)}
                  </span>
                </div>
                {tx.tenShow && (
                  <div className="text-[11px] font-medium text-slate-700 truncate">
                    Show: {tx.tenShow}
                  </div>
                )}
                {tx.ghiChu && (
                  <div className="text-[11px] text-slate-500 break-words">{tx.ghiChu}</div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`font-mono-num text-xs sm:text-sm font-bold ${
                    type === 'Thu' ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {type === 'Thu' ? '+' : '-'}
                  {formatVN(tx.soTien)} đ
                </span>
                <button
                  type="button"
                  onClick={() => openEditModal(tx)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100"
                  title="Sửa"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTx(tx)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                  title="Xóa"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-[#00445B]">Sổ Thu Chi</h2>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openNewModal('Thu')}
            className="min-h-[42px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Ghi Thu / Chi mới</span>
          </button>
        </div>
      </div>

      {/* Filter & Totals Bar */}
      <div className="bg-white border border-[#DCE5EA] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <select
            value={periodMonth}
            onChange={(e) => setPeriodMonth(e.target.value)}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
          >
            <option value="all">Tất cả thời gian</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                Tháng {m.slice(5, 7)}/{m.slice(0, 4)}
              </option>
            ))}
          </select>

          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm hạng mục, tên show, ghi chú..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs">
          <div>
            <span className="text-slate-500">Tổng Thu: </span>
            <span className="font-mono-num font-bold text-emerald-700">
              +{formatVN(totalThu)} đ
            </span>
          </div>
          <div>
            <span className="text-slate-500">Tổng Chi: </span>
            <span className="font-mono-num font-bold text-red-600">
              -{formatVN(totalChi)} đ
            </span>
          </div>
          <div>
            <span className="text-slate-500">Chênh lệch: </span>
            <span className="font-mono-num font-bold text-slate-900">
              {formatVN(totalThu - totalChi)} đ
            </span>
          </div>
        </div>
      </div>

      {/* 2 Doughnut Charts: Cơ cấu Nguồn Thu & Cơ cấu Khoản Chi (synced with Sổ Thu Chi period) */}
      <div className="relative">
        <div
          className={`grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch ${
            canViewAdvancedCharts
              ? ''
              : 'blur-[4px] pointer-events-none select-none opacity-65'
          }`}
        >
          <DoughnutBreakdownCard
            title="Cơ cấu Nguồn Thu"
            periodLabel={periodLabel}
            totalLabel="Tổng Thu"
            emptyText="Chưa có khoản thu nào trong kỳ đang chọn."
            totalAmount={totalIncomeBreakdown}
            items={incomeBreakdown}
          />

          <DoughnutBreakdownCard
            title="Cơ cấu Khoản Chi"
            periodLabel={periodLabel}
            totalLabel="Tổng Chi"
            emptyText="Chưa có khoản chi nào trong kỳ đang chọn."
            totalAmount={totalExpenseBreakdown}
            items={expenseBreakdown}
          />
        </div>

        {!canViewAdvancedCharts && (
          <div className="absolute inset-0 flex items-center justify-center p-4">
            <div className="rounded-2xl bg-white/95 border border-[#DCE5EA] shadow-lg px-6 py-5 text-center space-y-2.5 max-w-sm">
              <div className="mx-auto w-10 h-10 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
                <Lock className="w-4 h-4 text-amber-700" />
              </div>
              <div className="text-sm font-bold text-[#00445B]">
                Tính năng dành cho Gói 1 Năm trở lên
              </div>
              <p className="text-xs text-slate-500">
                Mở khóa Biểu đồ phân tích Cơ cấu Nguồn Thu &amp; Khoản Chi chi tiết.
              </p>
              <button
                type="button"
                onClick={() =>
                  onRequireUpgrade?.(
                    'Biểu đồ phân tích Thu – Chi chi tiết dành cho Gói 1 Năm trở lên.',
                    'yearly'
                  )
                }
                className="min-h-[36px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold transition-colors"
              >
                Nâng cấp ngay
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Column Switcher */}
      <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
        <button
          type="button"
          onClick={() => setMobileColumn('Thu')}
          className={`min-h-[40px] rounded-lg text-xs font-bold ${
            mobileColumn === 'Thu' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Khoản Thu ({thuList.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileColumn('Chi')}
          className={`min-h-[40px] rounded-lg text-xs font-bold ${
            mobileColumn === 'Chi' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Khoản Chi ({chiList.length})
        </button>
      </div>

      {/* Desktop 2-Column Split / Mobile Selected Column */}
      <div className="hidden lg:grid lg:grid-cols-2 gap-6 items-start">
        {renderColumn('Khoản Thu', 'Thu', thuList, totalThu)}
        {renderColumn('Khoản Chi', 'Chi', chiList, totalChi)}
      </div>

      <div className="lg:hidden">
        {mobileColumn === 'Thu'
          ? renderColumn('Khoản Thu', 'Thu', thuList, totalThu)
          : renderColumn('Khoản Chi', 'Chi', chiList, totalChi)}
      </div>

      {/* Batch Transaction Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl overflow-hidden my-4">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-900">
                {editingTxId ? 'Cập nhật giao dịch' : 'Ghi Sổ Thu Chi (nhiều dòng)'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitBatch} className="p-5 space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Loại giao dịch</label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                    {(['Thu', 'Chi'] as const).map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => {
                          setLoai(tp);
                          setCustomRowIndices([]);
                          const targetDefault =
                            tp === 'Thu' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0];
                          const oppositeList: readonly string[] =
                            tp === 'Thu' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
                          setItems((prev) =>
                            prev.map((row) =>
                              !row.hangMuc || oppositeList.includes(row.hangMuc)
                                ? { ...row, hangMuc: targetDefault }
                                : row
                            )
                          );
                        }}
                        className={`min-h-[34px] rounded-lg text-xs font-bold ${
                          loai === tp
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600'
                        }`}
                      >
                        Khoản {tp}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Ngày ghi sổ</label>
                  <input
                    type="date"
                    value={ngay}
                    onChange={(e) => setNgay(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Gắn với Show</label>
                  <select
                    value={selectedShowId}
                    onChange={(e) => {
                      setSelectedShowId(e.target.value);
                      setMarkCrewPaidDays([]);
                    }}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs"
                  >
                    <option value="">-- Khoản chung (không gắn show) --</option>
                    {shows.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.tenKhach} ({formatDateVN(s.ngayChup)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Crew Pay Tracking per Day when Show is selected & Type is Chi */}
              {loai === 'Chi' &&
                linkedShow &&
                linkedShow.lichChiTiet.some((d) => d.chiTho > 0 && !d.daChiTho) && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        Đánh dấu &ldquo;Đã chi thợ&rdquo; theo từng ngày của show này
                      </span>
                      <button
                        type="button"
                        onClick={handleQuickFillUnpaidCrew}
                        className="min-h-[30px] px-2.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800"
                      >
                        Điền nhanh cast thợ chưa chi
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {linkedShow.lichChiTiet.map((d, idx) => {
                        if (!d.chiTho) return null;
                        return (
                          <label
                            key={idx}
                            className={`flex items-center gap-2 text-xs ${
                              d.daChiTho ? 'text-slate-400 line-through' : 'text-slate-800 cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={d.daChiTho}
                              checked={d.daChiTho || markCrewPaidDays.includes(idx)}
                              onChange={() => toggleCrewDay(idx)}
                            />
                            <span>
                              Ngày {idx + 1} ({formatDateVN(d.ngay)}): {formatVN(d.chiTho)}đ
                              {d.thoChup ? ` · Thợ: ${d.thoChup}` : ''}
                              {d.daChiTho ? ' (Đã chi)' : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Multi-row items */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Chi tiết các khoản {loai.toLowerCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        {
                          hangMuc: loai === 'Thu' ? 'Tiền in hình / Album thêm' : EXPENSE_CATEGORIES[1],
                          soTien: 0,
                          ghiChu: '',
                        },
                      ])
                    }
                    className="text-xs font-semibold text-slate-900 hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm dòng phát sinh</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {items.map((item, idx) => {
                    const activeCategories: readonly string[] =
                      loai === 'Thu' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
                    const isCustomMode = customRowIndices.includes(idx);
                    const hasLegacyCustom =
                      item.hangMuc.trim().length > 0 && !activeCategories.includes(item.hangMuc);

                    return (
                      <div
                        key={idx}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50 grid sm:grid-cols-12 gap-2.5 items-end"
                      >
                        <div className="sm:col-span-5 space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Hạng mục *
                          </label>
                          {isCustomMode ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                required
                                value={item.hangMuc}
                                onChange={(e) =>
                                  setItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, hangMuc: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="Nhập tên hạng mục..."
                                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomRowIndices((prev) => prev.filter((i) => i !== idx));
                                  if (!item.hangMuc.trim()) {
                                    setItems((prev) =>
                                      prev.map((x, i) =>
                                        i === idx ? { ...x, hangMuc: activeCategories[0] } : x
                                      )
                                    );
                                  }
                                }}
                                className="min-h-[38px] px-2 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                              >
                                Danh mục
                              </button>
                            </div>
                          ) : (
                            <select
                              value={item.hangMuc}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__custom__') {
                                  setCustomRowIndices((prev) => [...prev, idx]);
                                  setItems((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, hangMuc: '' } : x))
                                  );
                                } else {
                                  setItems((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, hangMuc: val } : x))
                                  );
                                }
                              }}
                              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900"
                            >
                              {hasLegacyCustom && (
                                <option value={item.hangMuc}>{item.hangMuc}</option>
                              )}
                              {activeCategories.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                              <option value="__custom__">+ Nhập hạng mục khác...</option>
                            </select>
                          )}
                        </div>

                        <div className="sm:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Số tiền (VNĐ) *
                          </label>
                          <MoneyInput
                            value={item.soTien}
                            onChange={(val) =>
                              setItems((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, soTien: val } : x))
                              )
                            }
                            placeholder="0"
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num"
                          />
                        </div>

                        <div className="sm:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Ghi chú
                          </label>
                          <input
                            type="text"
                            value={item.ghiChu}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, ghiChu: e.target.value } : x
                                )
                              )
                            }
                            placeholder="Ghi chú..."
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setItems((prev) => prev.filter((_, i) => i !== idx));
                                setCustomRowIndices((prev) =>
                                  prev.filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i))
                                );
                              }}
                              className="min-h-[38px] px-2 text-red-600 hover:bg-red-50 rounded-lg"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-[#DCE5EA] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {saving ? 'Đang lưu...' : 'Lưu vào Sổ Thu Chi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {confirmDeleteTx && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-slate-900">
              Xác nhận xóa giao dịch
            </h3>
            <p className="text-xs text-slate-600">
              Xóa khoản {confirmDeleteTx.loai.toLowerCase()}{' '}
              <strong>{confirmDeleteTx.hangMuc}</strong> ({formatVN(confirmDeleteTx.soTien)} đ)?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTx(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteTransaction(confirmDeleteTx.id);
                  setConfirmDeleteTx(null);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                Xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
