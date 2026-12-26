import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileImage,
  Loader2,
  Lock,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildGoogleCalendarDayTemplateUrl,
  downloadShowIcsFile,
  getEffectiveShowDays,
  isShowSyncedToGoogleCalendar,
} from '../lib/googleCalendar';
import {
  buildCoupleConfirmText,
  formatDateVN,
  formatPhoneVN,
  formatVN,
  getShowCopyCardLabel,
  getShowServiceBadge,
  normalizeServiceCategory,
  stripPhone,
  todayISO,
} from '../lib/utils';
import type {
  PackageRecord,
  ServiceCategory,
  ShowMode,
  ShowRecord,
  ShowStatus,
  StudioSettings,
} from '../types';

interface ShowsTabProps {
  shows: ShowRecord[];
  packages: PackageRecord[];
  settings: StudioSettings;
  calendarConnected: boolean;
  canUseGoogleCalendar?: boolean;
  onRequireUpgrade?: (notice: string, suggestedPlan: 'monthly' | 'yearly') => void;
  onCreateShow: (mode: ShowMode) => void;
  onEditShow: (show: ShowRecord) => void;
  onCompleteShow: (show: ShowRecord) => void;
  onMarkDelivered: (show: ShowRecord) => Promise<void>;
  onDeleteShow: (show: ShowRecord) => Promise<void>;
  onOpenA5: (show: ShowRecord) => void;
  onOpenCrewDispatch: (show: ShowRecord) => void;
  onSyncShowCalendar: (show: ShowRecord) => Promise<'synced' | 'fallback'>;
  onConnectCalendar: () => Promise<boolean>;
}

type OperationalFilter = 'upcoming' | 'pending_done' | 'completed' | 'all';
type SortOrder = 'asc' | 'desc';

function getFirstShootDate(show: ShowRecord): string {
  const dates = (show.lichChiTiet || [])
    .map((d) => d.ngay)
    .filter(Boolean)
    .sort();
  return dates[0] || show.ngayChup || '';
}

function getLastShootDate(show: ShowRecord): string {
  const dates = (show.lichChiTiet || [])
    .map((d) => d.ngay)
    .filter(Boolean)
    .sort();
  return dates[dates.length - 1] || show.ngayChup || '';
}

function diffDaysFromToday(isoDate: string, todayStr: string): number {
  if (!isoDate || !todayStr) return 9999;
  const targetMs = new Date(`${isoDate}T12:00:00`).getTime();
  const todayMs = new Date(`${todayStr}T12:00:00`).getTime();
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return 9999;
  return Math.round((targetMs - todayMs) / 86400000);
}

function getProximityBadge(
  show: ShowRecord,
  todayStr: string
): { label: string; className: string } | null {
  if (show.trangThai === 'Hoàn tất' || show.trangThai === 'Hủy') return null;
  const allDates = (show.lichChiTiet || []).map((d) => d.ngay).filter(Boolean);
  if (!allDates.length && show.ngayChup) allDates.push(show.ngayChup);

  if (allDates.includes(todayStr)) {
    return {
      label: 'Hôm nay',
      className:
        'inline-flex items-center px-2 py-0.5 rounded-md bg-rose-600 text-white font-bold shadow-xs',
    };
  }

  let minPositive = Infinity;
  for (const d of allDates) {
    const diff = diffDaysFromToday(d, todayStr);
    if (diff > 0 && diff < minPositive) minPositive = diff;
  }
  if (minPositive >= 1 && minPositive <= 3) {
    return {
      label: `Còn ${minPositive} ngày`,
      className:
        'inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500 text-white font-bold shadow-xs',
    };
  }
  return null;
}

function formatMonthHeader(isoDate: string): { key: string; label: string } {
  const m = isoDate.match(/^(\d{4})-(\d{2})/);
  if (!m) return { key: 'unknown', label: 'Chưa rõ ngày' };
  return { key: `${m[1]}-${m[2]}`, label: `Tháng ${m[2]}/${m[1]}` };
}

export const ShowsTab: React.FC<ShowsTabProps> = ({
  shows,
  packages,
  settings,
  calendarConnected,
  canUseGoogleCalendar = true,
  onRequireUpgrade,
  onCreateShow,
  onEditShow,
  onCompleteShow,
  onMarkDelivered,
  onDeleteShow,
  onOpenA5,
  onOpenCrewDispatch,
  onSyncShowCalendar,
  onConnectCalendar,
}) => {
  const today = todayISO();
  const [search, setSearch] = useState('');
  const [opFilter, setOpFilter] = useState<OperationalFilter>('upcoming');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [statusFilter, setStatusFilter] = useState<'all' | ShowStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ServiceCategory | 'subcontract'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ShowRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deliveringId, setDeliveringId] = useState<string | null>(null);
  const [syncingCalId, setSyncingCalId] = useState<string | null>(null);
  const [calFallbackShow, setCalFallbackShow] = useState<ShowRecord | null>(null);
  const [calFallbackConnecting, setCalFallbackConnecting] = useState(false);
  const [calIcsDownloadedMsg, setCalIcsDownloadedMsg] = useState<string | null>(null);

  const handleSelectOpFilter = (next: OperationalFilter) => {
    setOpFilter(next);
    setSortOrder(next === 'upcoming' ? 'asc' : 'desc');
    if (next === 'upcoming' && (statusFilter === 'Hoàn tất' || statusFilter === 'Hủy')) {
      setStatusFilter('all');
    } else if (next === 'pending_done' && (statusFilter === 'Hoàn tất' || statusFilter === 'Hủy')) {
      setStatusFilter('all');
    } else if (next === 'completed' && statusFilter !== 'all' && statusFilter !== 'Hoàn tất') {
      setStatusFilter('all');
    }
  };

  const handleStatusFilterChange = (next: 'all' | ShowStatus) => {
    setStatusFilter(next);
    if (next === 'Hoàn tất' && opFilter !== 'completed' && opFilter !== 'all') {
      setOpFilter('completed');
      setSortOrder('desc');
    } else if (next === 'Hủy' && opFilter !== 'all') {
      setOpFilter('all');
      setSortOrder('desc');
    }
  };

  const baseMatched = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = stripPhone(q);
    return shows.filter((s) => {
      if (typeFilter === 'subcontract') {
        if (s.mode !== 'subcontract') return false;
      } else if (typeFilter !== 'all') {
        if (s.mode === 'subcontract') return false;
        if (normalizeServiceCategory(s.serviceCategory) !== typeFilter) return false;
      }
      if (!q) return true;
      return (
        s.tenKhach.toLowerCase().includes(q) ||
        (s.babyName || '').toLowerCase().includes(q) ||
        (s.parentName || '').toLowerCase().includes(q) ||
        (qDigits.length > 0 && stripPhone(s.sdt).toLowerCase().includes(qDigits)) ||
        s.diaDiem.toLowerCase().includes(q) ||
        s.goiChup.toLowerCase().includes(q) ||
        s.thoChup.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [shows, search, typeFilter]);

  const counts = useMemo(() => {
    let upcoming = 0;
    let pendingDone = 0;
    let completed = 0;
    for (const s of baseMatched) {
      if (s.trangThai === 'Hoàn tất') {
        completed += 1;
      } else if (s.trangThai !== 'Hủy') {
        const last = getLastShootDate(s);
        if (last >= today) {
          upcoming += 1;
        } else {
          pendingDone += 1;
        }
      }
    }
    return {
      upcoming,
      pending_done: pendingDone,
      completed,
      all: baseMatched.length,
    };
  }, [baseMatched, today]);

  const filtered = useMemo(() => {
    const list = baseMatched.filter((s) => {
      if (statusFilter !== 'all' && s.trangThai !== statusFilter) return false;
      if (opFilter === 'upcoming') {
        return (
          s.trangThai !== 'Hoàn tất' &&
          s.trangThai !== 'Hủy' &&
          getLastShootDate(s) >= today
        );
      }
      if (opFilter === 'pending_done') {
        return (
          s.trangThai !== 'Hoàn tất' &&
          s.trangThai !== 'Hủy' &&
          getLastShootDate(s) < today
        );
      }
      if (opFilter === 'completed') {
        return s.trangThai === 'Hoàn tất';
      }
      return true;
    });

    return list.sort((a, b) => {
      const dateA =
        opFilter === 'pending_done' ? getLastShootDate(a) : getFirstShootDate(a);
      const dateB =
        opFilter === 'pending_done' ? getLastShootDate(b) : getFirstShootDate(b);
      const cmp = dateA.localeCompare(dateB);
      if (cmp !== 0) return sortOrder === 'asc' ? cmp : -cmp;
      const timeCmp = (a.gioBatDau || '').localeCompare(b.gioBatDau || '');
      return sortOrder === 'asc' ? timeCmp : -timeCmp;
    });
  }, [baseMatched, statusFilter, opFilter, sortOrder, today]);

  const groupedByMonth = useMemo(() => {
    const groups: { key: string; label: string; items: ShowRecord[] }[] = [];
    for (const s of filtered) {
      const primaryDate =
        opFilter === 'pending_done' ? getLastShootDate(s) : getFirstShootDate(s);
      const { key, label } = formatMonthHeader(primaryDate);
      const prev = groups[groups.length - 1];
      if (prev && prev.key === key) {
        prev.items.push(s);
      } else {
        groups.push({ key, label, items: [s] });
      }
    }
    return groups;
  }, [filtered, opFilter]);

  const handleCopyCouple = async (show: ShowRecord) => {
    const text = buildCoupleConfirmText(show, settings, packages);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(show.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore error
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await onDeleteShow(confirmDelete);
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleClickGoogleCalendar = async (show: ShowRecord) => {
    if (!canUseGoogleCalendar) {
      onRequireUpgrade?.(
        'Tính năng Đồng bộ Google Lịch dành cho Gói 1 Năm trở lên.',
        'yearly'
      );
      return;
    }
    setSyncingCalId(show.id);
    setCalIcsDownloadedMsg(null);
    try {
      const outcome = await onSyncShowCalendar(show);
      if (outcome === 'fallback') {
        setCalFallbackShow(show);
      }
    } finally {
      setSyncingCalId(null);
    }
  };

  const handleConnectAndSyncFallback = async () => {
    if (!calFallbackShow) return;
    setCalFallbackConnecting(true);
    try {
      const ok = await onConnectCalendar();
      if (ok) {
        const target = calFallbackShow;
        setSyncingCalId(target.id);
        const outcome = await onSyncShowCalendar(target);
        if (outcome === 'synced') {
          setCalFallbackShow(null);
        }
      }
    } finally {
      setCalFallbackConnecting(false);
      setSyncingCalId(null);
    }
  };

  const statusBadgeClass = (st: ShowStatus) => {
    if (st === 'Hoàn tất') {
      return 'inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold';
    }
    if (st === 'Hủy') {
      return 'inline-flex items-center px-2 py-0.5 rounded-md bg-red-50 text-red-600 border border-red-200 font-semibold';
    }
    if (st === 'Đã giao file (Chưa tất toán)') {
      return 'inline-flex items-center px-2 py-0.5 rounded-md bg-orange-100 text-orange-800 border border-orange-300 font-semibold';
    }
    if (st === 'Đã chụp') {
      return 'inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 font-semibold';
    }
    return 'inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold';
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-[#00445B]">
          Lịch Show ({filtered.length})
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onCreateShow('subcontract')}
            className="min-h-[42px] px-4 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-xs sm:text-sm font-semibold text-[#005570] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Nhận show gia công</span>
          </button>
          <button
            type="button"
            onClick={() => onCreateShow('wedding')}
            className="min-h-[42px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Nhận show khách</span>
          </button>
        </div>
      </div>

      {/* Filters & Operational Switcher */}
      <div className="bg-white border border-[#DCE5EA] rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#005570]/60 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên khách / dâu rể / tên bé, SĐT, gói chụp, thợ chụp, địa điểm..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-[#DCE5EA] text-xs sm:text-sm focus:outline-none focus:border-[#005570]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as 'all' | ServiceCategory | 'subcontract')
              }
              className="min-h-[40px] px-3 rounded-xl border border-[#DCE5EA] bg-white text-xs font-medium text-[#0C2330]"
            >
              <option value="all">Tất cả loại show</option>
              <option value="Cưới">Show cưới</option>
              <option value="Makeup">Makeup</option>
              <option value="Baby / Gia đình">Baby / Gia đình</option>
              <option value="Couple / Chụp lẻ">Couple / Chụp lẻ</option>
              <option value="subcontract">Gia công / Studio</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => handleStatusFilterChange(e.target.value as 'all' | ShowStatus)}
              className="min-h-[40px] px-3 rounded-xl border border-[#DCE5EA] bg-white text-xs font-medium text-[#0C2330]"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="Đã cọc">Đã cọc</option>
              <option value="Đã chụp">Đã chụp</option>
              <option value="Đã giao file (Chưa tất toán)">Đã giao file (Chưa tất toán)</option>
              <option value="Hoàn tất">Hoàn tất</option>
              <option value="Hủy">Hủy</option>
            </select>

            <div className="inline-flex items-center min-h-[40px] px-2.5 rounded-xl border border-[#DCE5EA] bg-white gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#005570]/70 shrink-0" />
              <select
                aria-label="Sắp xếp lịch show"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                className="bg-transparent text-xs font-medium text-[#0C2330] focus:outline-none pr-1"
              >
                <option value="asc">Ngày gần nhất trước (tăng dần)</option>
                <option value="desc">Ngày xa nhất / mới nhất trước (giảm dần)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Operational quick-filter row with live counts */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EBF0F3]">
          {(
            [
              { id: 'upcoming', label: 'Sắp tới / Chưa chụp', count: counts.upcoming },
              { id: 'pending_done', label: 'Đã chụp / Chờ xong', count: counts.pending_done },
              { id: 'completed', label: 'Đã hoàn tất', count: counts.completed },
              { id: 'all', label: 'Tất cả', count: counts.all },
            ] as const
          ).map((tab) => {
            const active = opFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectOpFilter(tab.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#005570] text-white shadow-xs'
                    : 'bg-[#F4F7F9] text-[#00445B] border border-[#DCE5EA] hover:bg-[#E7EFF3]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-[#005570]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <h3 className="font-display text-base font-bold text-slate-900">
            Chưa có show nào phù hợp
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Bấm &ldquo;Nhận show khách&rdquo; để nhập lịch chụp đa ngày hoặc dán tin nhắn chốt lịch từ khách hàng.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map((group) => (
            <section key={group.key} className="space-y-3">
              {/* Month/Year Group Header */}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-[#E7EFF3] border border-[#DCE5EA]">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-display font-bold text-[#00445B]">
                  <CalendarDays className="w-4 h-4 text-[#005570]" />
                  <span>
                    {group.label}{' '}
                    <span className="font-mono-num font-semibold text-[#005570]">
                      ({group.items.length} show)
                    </span>
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {group.items.map((show) => {
                  const conLai = Math.max(0, (show.tongTien || 0) - (show.daThanhToan || 0));
                  const isDeliveredUnpaid =
                    show.trangThai === 'Đã giao file (Chưa tất toán)';
                  const proximityBadge = getProximityBadge(show, today);
                  return (
                    <div
                      key={show.id}
                      className={`bg-white border rounded-2xl p-4 sm:p-5 space-y-3 transition-colors ${
                        isDeliveredUnpaid
                          ? 'border-orange-300 hover:border-orange-400'
                          : proximityBadge?.label === 'Hôm nay'
                          ? 'border-rose-300 hover:border-rose-400'
                          : proximityBadge
                          ? 'border-amber-300 hover:border-amber-400'
                          : 'border-[#DCE5EA] hover:border-[#005570]/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span className="font-mono-num text-xs font-semibold text-slate-500">
                              {show.id}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-xs font-medium text-slate-600">
                              {show.mode === 'subcontract'
                                ? 'Gia công / Studio'
                                : normalizeServiceCategory(show.serviceCategory) === 'Cưới'
                                ? 'Show cưới'
                                : normalizeServiceCategory(show.serviceCategory)}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className={`text-xs ${statusBadgeClass(show.trangThai)}`}>
                              {show.trangThai}
                            </span>
                            {proximityBadge && (
                              <span className={`text-[11px] ${proximityBadge.className}`}>
                                {proximityBadge.label}
                              </span>
                            )}
                          </div>

                          <h3 className="font-display text-base font-bold text-slate-900 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span>{show.tenKhach}</span>
                            {(() => {
                              const serviceBadge = getShowServiceBadge(show);
                              return (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold leading-none whitespace-nowrap ${serviceBadge.badgeClass}`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${serviceBadge.dotClass}`}
                                  />
                                  <span>{serviceBadge.label}</span>
                                </span>
                              );
                            })()}
                            {show.sdt ? (
                              <a
                                href={`tel:${stripPhone(show.sdt)}`}
                                className="font-mono-num text-xs font-normal text-slate-500 hover:text-[#005570] hover:underline"
                              >
                                {formatPhoneVN(show.sdt)}
                              </a>
                            ) : null}
                          </h3>

                          <div className="text-xs text-slate-600 space-y-1">
                            <div>
                              <span className="font-semibold text-slate-800">Gói:</span>{' '}
                              {show.goiChup || '—'}
                              {show.thoChup ? (
                                <span>
                                  {' '}
                                  · <span className="font-semibold text-slate-800">Thợ:</span>{' '}
                                  {show.thoChup}
                                </span>
                              ) : null}
                            </div>

                            {/* Per-day schedule summary */}
                            <div className="space-y-0.5 pt-0.5">
                              {show.lichChiTiet.map((d, idx) => (
                                <div
                                  key={idx}
                                  className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600"
                                >
                                  <span className="font-mono-num font-semibold text-slate-800">
                                    {show.lichChiTiet.length > 1 ? `Ngày ${idx + 1}: ` : ''}
                                    {formatDateVN(d.ngay)} ({d.tu}–{d.den})
                                  </span>
                                  {d.noiDung && <span>· {d.noiDung}</span>}
                                  {d.diaDiem && <span>· {d.diaDiem}</span>}
                                  {d.linkMap && (
                                    <a
                                      href={d.linkMap}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-0.5 text-slate-700 hover:text-slate-900 underline"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      Maps
                                    </a>
                                  )}
                                  {Number(d.price) > 0 && (
                                    <span className="font-mono-num font-semibold text-[#005570]">
                                      · Giá: {formatVN(d.price)} đ
                                    </span>
                                  )}
                                  {d.chiTho > 0 && (
                                    <span
                                      className={
                                        d.daChiTho ? 'text-emerald-700' : 'text-amber-700'
                                      }
                                    >
                                      · Cast: {formatVN(d.chiTho)}đ (
                                      {d.daChiTho ? 'Đã chi' : 'Chưa chi'})
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>

                  {/* Financial Summary Right */}
                  <div className="text-left sm:text-right space-y-0.5 shrink-0">
                    <div className="text-xs text-slate-500">
                      {show.mode === 'subcontract' ? 'Tổng công nhận' : 'Tổng hợp đồng'}
                    </div>
                    <div className="font-mono-num text-base font-bold text-slate-900">
                      {formatVN(show.tongTien)} đ
                    </div>
                    <div className="font-mono-num text-xs text-slate-600">
                      Đã nhận: {formatVN(show.daThanhToan)} đ
                    </div>
                    {conLai > 0 && (
                      isDeliveredUnpaid ? (
                        <div className="inline-block font-mono-num text-xs font-bold text-orange-800 bg-orange-100 border border-orange-300 rounded-md px-2 py-0.5 mt-0.5">
                          Còn thiếu: {formatVN(conLai)} đ
                        </div>
                      ) : (
                        <div className="font-mono-num text-xs font-bold text-amber-700">
                          Còn lại: {formatVN(conLai)} đ
                        </div>
                      )
                    )}
                    {Number(show.conChuaChiTho) > 0 && (
                      <div className="font-mono-num text-[11px] text-slate-500">
                        {show.mode === 'subcontract' ? 'Chi thợ phụ chưa chi' : 'Cast chưa chi'}:{' '}
                        {formatVN(show.conChuaChiTho)} đ
                      </div>
                    )}
                  </div>
                </div>

                {/* Actions Row */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenA5(show)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileImage className="w-3.5 h-3.5" />
                    <span>Phiếu A5 & VietQR</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenCrewDispatch(show)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Gửi thợ</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyCouple(show)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {copiedId === show.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedId === show.id ? 'Đã copy' : getShowCopyCardLabel(show)}
                    </span>
                  </button>

                  {show.trangThai !== 'Hủy' && (() => {
                    const isSynced = isShowSyncedToGoogleCalendar(show);
                    const isSyncing = syncingCalId === show.id;
                    const isLocked = !canUseGoogleCalendar;
                    return (
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => handleClickGoogleCalendar(show)}
                        title={
                          isLocked
                            ? 'Tính năng dành cho Gói 1 Năm trở lên'
                            : isSynced
                            ? 'Đã lưu lên Google Lịch — Bấm để đồng bộ lại khi sửa ngày/giờ'
                            : 'Đẩy lịch chụp này lên Google Lịch'
                        }
                        className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 transition-colors ${
                          isLocked
                            ? 'border-slate-300 bg-slate-50 hover:bg-amber-50 hover:border-amber-300 text-slate-600 hover:text-amber-900'
                            : isSynced
                            ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                            : 'border-[#DCE5EA] bg-white hover:bg-[#EAF2F5] text-[#005570]'
                        }`}
                      >
                        {isLocked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-700" />
                        ) : isSyncing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isSynced ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <CalendarPlus className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isLocked
                            ? 'Google Lịch'
                            : isSyncing
                            ? 'Đang đồng bộ...'
                            : isSynced
                            ? 'Đã lưu Google Lịch'
                            : 'Google Lịch'}
                        </span>
                      </button>
                    );
                  })()}

                  {show.trangThai !== 'Đã giao file (Chưa tất toán)' &&
                    show.trangThai !== 'Hoàn tất' &&
                    show.trangThai !== 'Hủy' && (
                      <button
                        type="button"
                        disabled={deliveringId === show.id}
                        onClick={async () => {
                          setDeliveringId(show.id);
                          try {
                            await onMarkDelivered(show);
                          } finally {
                            setDeliveringId(null);
                          }
                        }}
                        className="min-h-[36px] px-3 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <FileCheck2 className="w-3.5 h-3.5" />
                        <span>{deliveringId === show.id ? 'Đang cập nhật...' : 'Đã giao file'}</span>
                      </button>
                    )}

                  {show.trangThai !== 'Hoàn tất' && show.trangThai !== 'Hủy' && (
                    <button
                      type="button"
                      onClick={() => onCompleteShow(show)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#E8C56E]" />
                      <span>Hoàn tất show</span>
                    </button>
                  )}

                  <div className="hidden sm:block sm:flex-1" />

                  <button
                    type="button"
                    onClick={() => onEditShow(show)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Sửa</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmDelete(show)}
                    className="min-h-[36px] px-3 rounded-lg border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-600 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa</span>
                  </button>
                </div>
              </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Google Calendar Quick Add & .ICS Fallback Modal */}
      {calFallbackShow && (
        <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs overflow-y-auto p-4 flex items-center justify-center">
          <div className="w-full max-w-lg bg-white border border-[#DCE5EA] rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/15 bg-gradient-to-r from-[#00445B] to-[#005570] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base text-white">
                  Thêm vào Google Lịch / Lịch iPhone
                </h3>
                <p className="text-xs text-[#E8C56E] truncate">
                  {calFallbackShow.tenKhach} ({calFallbackShow.id})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCalFallbackShow(null);
                  setCalIcsDownloadedMsg(null);
                }}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-white/80 hover:bg-white/15 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {!calendarConnected && (
                <div className="rounded-xl border border-[#DCE5EA] bg-[#F4F7F9] p-3.5 space-y-2.5">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Hiện chưa có phiên kết nối Google Calendar trực tiếp (thường gặp khi đăng nhập bằng Email/Mật khẩu hoặc chưa cấp quyền Calendar). Bạn có thể kết nối tài khoản Google để đẩy tự động, hoặc dùng link nhanh &amp; file <span className="font-mono-num font-semibold">.ics</span> bên dưới:
                  </p>
                  <button
                    type="button"
                    disabled={calFallbackConnecting}
                    onClick={handleConnectAndSyncFallback}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {calFallbackConnecting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CalendarPlus className="w-3.5 h-3.5 text-[#E8C56E]" />
                    )}
                    <span>
                      {calFallbackConnecting
                        ? 'Đang kết nối Google...'
                        : 'Kết nối Google Calendar & đồng bộ ngay'}
                    </span>
                  </button>
                </div>
              )}

              {/* Download all days as single .ics file */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    const name = downloadShowIcsFile(
                      calFallbackShow,
                      settings.brandName || ''
                    );
                    setCalIcsDownloadedMsg(
                      `Đã tải ${name}! Mở file để thêm toàn bộ ngày chụp (kèm nhắc trước 24h & 12h) vào Lịch iPhone / Google Lịch.`
                    );
                  }}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-[#D4A742] hover:bg-[#E4BD62] text-[#002D3C] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    Tải file .ics gộp tất cả {getEffectiveShowDays(calFallbackShow).length} ngày chụp
                  </span>
                </button>
                {calIcsDownloadedMsg && (
                  <p className="text-[11px] font-medium text-emerald-700 leading-relaxed">
                    {calIcsDownloadedMsg}
                  </p>
                )}
              </div>

              {/* Per-day quick Google Calendar links */}
              <div className="space-y-2 pt-2 border-t border-[#DCE5EA]">
                <div className="text-xs font-bold text-[#00445B]">
                  Hoặc mở nhanh Google Calendar theo từng ngày (điền sẵn thông tin):
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {getEffectiveShowDays(calFallbackShow).map((day, idx) => {
                    const url = buildGoogleCalendarDayTemplateUrl(
                      calFallbackShow,
                      idx,
                      settings.brandName || ''
                    );
                    const totalDays = getEffectiveShowDays(calFallbackShow).length;
                    return (
                      <div
                        key={idx}
                        className="rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] p-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-bold text-slate-900">
                            {totalDays > 1 ? `Ngày ${idx + 1}: ` : ''}
                            <span className="font-mono-num">
                              {formatDateVN(day.ngay)} ({day.tu}–{day.den})
                            </span>
                            {day.noiDung ? ` · ${day.noiDung}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-600 truncate">
                            {day.goiChup || calFallbackShow.goiChup || 'Chụp cưới'}
                            {day.diaDiem ? ` · ${day.diaDiem}` : ''}
                          </div>
                        </div>
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[34px] px-3 rounded-lg border border-[#005570]/30 bg-white hover:bg-[#EAF2F5] text-[#005570] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Mở Google Lịch</span>
                        </a>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-[#DCE5EA] flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setCalFallbackShow(null);
                    setCalIcsDownloadedMsg(null);
                  }}
                  className="min-h-[38px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Delete Confirmation Dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-slate-900">
              Xác nhận xóa Show
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn xóa show <strong>{confirmDelete.tenKhach}</strong> ({confirmDelete.id})? Hành động này không thể hoàn tác.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
