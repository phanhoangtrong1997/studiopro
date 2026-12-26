import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Clock,
  ExternalLink,
  MapPin,
  Package,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import {
  formatDayMonthVN,
  getNotificationPermissionState,
  getReminderSessions,
  requestAndEnableNotifications,
  type NotificationPermState,
  type ReminderSession,
} from '../lib/notifications';
import { buildCrewDispatchText, formatPhoneVN, formatVN, stripPhone } from '../lib/utils';
import type { PaymentRequest, ShowRecord, StudioAccount, StudioSettings } from '../types';

interface ReminderBellProps {
  shows: ShowRecord[];
  settings: StudioSettings;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEditShow: (show: ShowRecord) => void;
  onNotifyToast: (msg: string) => void;
  variant?: 'light' | 'dark';
  permissionVersion: number;
  onPermissionChanged: () => void;
  isAdmin?: boolean;
  adminPendingRequests?: PaymentRequest[];
  adminNewStudios?: StudioAccount[];
  onMarkStudioSeen?: (uid: string) => void;
  onMarkAllStudiosSeen?: () => void;
  onMarkPaymentSeen?: (reqId: string) => void;
  onMarkAllPaymentsSeen?: () => void;
  onNavigateToAdmin?: (section: 'requests' | 'studios') => void;
}

function formatShortTime(ts?: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Vừa xong';
  const d = ts.toDate();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${min} ${dd}/${mm}`;
}

export const ReminderBell: React.FC<ReminderBellProps> = ({
  shows,
  settings,
  open,
  onOpenChange,
  onEditShow,
  onNotifyToast,
  variant = 'light',
  permissionVersion,
  onPermissionChanged,
  isAdmin = false,
  adminPendingRequests = [],
  adminNewStudios = [],
  onMarkStudioSeen,
  onMarkAllStudiosSeen,
  onMarkPaymentSeen,
  onMarkAllPaymentsSeen,
  onNavigateToAdmin,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [enablingPush, setEnablingPush] = useState(false);

  const permState: NotificationPermState = useMemo(() => {
    void permissionVersion;
    return getNotificationPermissionState();
  }, [permissionVersion]);

  const { today, tomorrow, todaySessions, tomorrowSessions } = useMemo(
    () => getReminderSessions(shows),
    [shows]
  );

  const adminTotalCount = isAdmin
    ? adminPendingRequests.length + adminNewStudios.length
    : 0;
  const showTotalCount = todaySessions.length + tomorrowSessions.length;
  const totalCount = showTotalCount + adminTotalCount;

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, onOpenChange]);

  const handleCopyCrew = async (session: ReminderSession) => {
    const text = buildCrewDispatchText(session.show, settings, session.dayIndex);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(session.key);
      onNotifyToast(`Đã copy tin gửi thợ show "${session.show.tenKhach}" để dán vào Zalo.`);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotifyToast('Không thể truy cập bộ nhớ tạm trên trình duyệt.');
    }
  };

  const handleEnablePush = async () => {
    setEnablingPush(true);
    try {
      const { permission } = await requestAndEnableNotifications(shows);
      onPermissionChanged();
      if (permission === 'granted') {
        onNotifyToast('Đã bật thông báo nhắc lịch trên thiết bị!');
      } else if (permission === 'denied') {
        onNotifyToast(
          'Trình duyệt đang chặn thông báo. Hãy bật quyền Thông báo trong cài đặt trình duyệt.'
        );
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const renderSessionCard = (session: ReminderSession) => {
    const isCopied = copiedKey === session.key;
    return (
      <div
        key={session.key}
        className="rounded-xl border border-[#DCE5EA] bg-white p-3.5 space-y-2.5 hover:border-[#005570]/35 transition-colors"
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onEditShow(session.show);
            }}
            className="text-left min-w-0 group"
          >
            <div className="font-display font-bold text-sm text-[#0C2330] group-hover:text-[#005570] truncate">
              {session.show.tenKhach}
            </div>
            <div className="text-[11px] text-slate-500">
              {session.show.mode === 'subcontract' ? 'Show gia công / Studio' : 'Show cưới'}
              {session.day.noiDung ? ` · ${session.day.noiDung}` : ''}
            </div>
          </button>
          <span className="shrink-0 inline-flex items-center gap-1 font-mono-num text-xs font-bold text-[#00445B] bg-[#EAF2F5] px-2 py-1 rounded-lg">
            <Clock className="w-3 h-3 text-[#005570]" />
            {session.startTime}–{session.endTime}
          </span>
        </div>

        <div className="space-y-1 text-xs text-slate-600">
          {session.packageName && (
            <div className="flex items-start gap-1.5">
              <Package className="w-3.5 h-3.5 text-[#005570] shrink-0 mt-0.5" />
              <span className="line-clamp-1">{session.packageName}</span>
            </div>
          )}
          <div className="flex items-start gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-[#005570] shrink-0 mt-0.5" />
            <span>
              Thợ:{' '}
              <strong className="text-slate-800">
                {session.crewName || 'Chưa phân công'}
              </strong>
            </span>
          </div>
          {session.location && (
            <div className="flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#005570] shrink-0 mt-0.5" />
              <span className="line-clamp-2">{session.location}</span>
            </div>
          )}
        </div>

        <div className="pt-1 flex flex-wrap items-center gap-2">
          {session.mapUrl && (
            <a
              href={session.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[32px] px-2.5 rounded-lg border border-[#DCE5EA] bg-[#F4F7F9] hover:bg-[#EAF2F5] text-xs font-semibold text-[#005570] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Google Maps</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => handleCopyCrew(session)}
            className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ml-auto transition-colors ${
              isCopied
                ? 'bg-emerald-600 text-white'
                : 'bg-[#005570] hover:bg-[#00445B] text-white'
            }`}
          >
            {isCopied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Đã copy gửi thợ</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Gửi thợ</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-label="Thông báo nhắc lịch Show"
        title="Thông báo nhắc lịch Show hôm nay & ngày mai"
        className={`relative flex items-center justify-center rounded-xl transition-colors ${
          variant === 'dark'
            ? 'min-w-[36px] min-h-[36px] bg-white/12 hover:bg-white/20 text-white'
            : 'min-w-[38px] min-h-[38px] border border-[#DCE5EA] bg-[#F4F7F9] hover:bg-[#EAF2F5] text-[#00445B]'
        }`}
      >
        <Bell className="w-4 h-4" />
        {totalCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold font-mono-num inline-flex items-center justify-center shadow-xs">
            {totalCount > 99 ? '99+' : totalCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[420px] max-h-[80vh] flex flex-col bg-white border border-[#DCE5EA] rounded-2xl shadow-2xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-white/15 bg-gradient-to-r from-[#00445B] to-[#005570] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#E8C56E]" />
              <div>
                <h3 className="font-display font-bold text-sm">
                  {isAdmin ? 'Trung tâm Thông báo' : 'Nhắc lịch Show'}
                </h3>
                <p className="text-[11px] text-white/75">
                  {totalCount > 0
                    ? [
                        adminTotalCount > 0 ? `${adminTotalCount} thông báo quản trị` : '',
                        showTotalCount > 0
                          ? `${tomorrowSessions.length} ngày mai · ${todaySessions.length} hôm nay`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Không có thông báo mới'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-white/80 hover:bg-white/15"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {permState !== 'granted' && permState !== 'unsupported' && (
            <div className="px-4 py-3 bg-[#FFFBEB] border-b border-amber-200 space-y-2 shrink-0">
              <button
                type="button"
                disabled={enablingPush}
                onClick={handleEnablePush}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#D4A742] hover:bg-[#E4BD62] text-[#002D3C] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {enablingPush
                    ? 'Đang xin quyền thông báo...'
                    : '🔔 Bật thông báo nhắc lịch trên điện thoại'}
                </span>
              </button>
              {permState === 'denied' && (
                <p className="text-[11px] text-amber-900 leading-snug">
                  Trình duyệt đang chặn quyền thông báo. Vui lòng mở cài đặt trang web (biểu tượng ổ khóa) để cho phép Thông báo.
                </p>
              )}
            </div>
          )}

          <div className="p-4 overflow-y-auto space-y-5 bg-[#F8FAFB]">
            {/* Admin Customer Notifications (Super Admin Only) */}
            {isAdmin && (
              <section className="space-y-2.5 pb-4 border-b border-[#DCE5EA]">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#00445B] uppercase tracking-wider">
                    👑 Thông báo Quản trị (Khách hàng)
                  </h4>
                  <span className="font-mono-num text-xs font-bold text-red-600">
                    {adminTotalCount}
                  </span>
                </div>

                {adminTotalCount === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#DCE5EA] bg-white p-3 text-center text-xs text-slate-500">
                    Không có thông báo quản trị mới
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {adminPendingRequests.length > 1 && onMarkAllPaymentsSeen && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={onMarkAllPaymentsSeen}
                          className="text-[11px] font-semibold text-amber-800 hover:underline"
                        >
                          Đánh dấu tất cả đơn đã xem
                        </button>
                      </div>
                    )}

                    {adminPendingRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-amber-950">
                            💰 Yêu cầu nâng cấp gói
                          </span>
                          <span className="font-mono-num text-[10px] text-amber-800 shrink-0">
                            {formatShortTime(req.createdAt)}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900">
                          {req.studioName}
                        </div>
                        <div className="text-[11px] text-slate-600 break-all">
                          {req.email}
                          {req.phone ? (
                            <span className="ml-1.5 font-mono-num">
                              ·{' '}
                              <a
                                href={`tel:${stripPhone(req.phone)}`}
                                className="hover:underline"
                              >
                                {formatPhoneVN(req.phone)}
                              </a>
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] font-semibold text-[#00445B]">
                          {req.planName} ·{' '}
                          <span className="font-mono-num text-emerald-700">
                            {formatVN(req.amount)} đ
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-[#005570]">
                          Nội dung CK: <strong>{req.transferMemo}</strong>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              onMarkPaymentSeen?.(req.id);
                              onOpenChange(false);
                              onNavigateToAdmin?.('requests');
                            }}
                            className="text-[11px] font-semibold text-[#005570] hover:underline"
                          >
                            Mở tab Quản trị
                          </button>
                          {onMarkPaymentSeen && (
                            <button
                              type="button"
                              onClick={() => onMarkPaymentSeen(req.id)}
                              className="min-h-[28px] px-2.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-[11px] font-semibold text-amber-950 inline-flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" />
                              <span>Đã xem</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}

                    {adminNewStudios.length > 1 && onMarkAllStudiosSeen && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={onMarkAllStudiosSeen}
                          className="text-[11px] font-semibold text-[#005570] hover:underline"
                        >
                          Đánh dấu tất cả tài khoản đã xem
                        </button>
                      </div>
                    )}

                    {adminNewStudios.map((studio) => (
                      <div
                        key={studio.uid}
                        className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-sky-900">
                            🆕 Tài khoản mới đăng nhập
                          </span>
                          <span className="font-mono-num text-[10px] text-sky-800 shrink-0">
                            {formatShortTime(studio.createdAt)}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900">
                          {studio.studioName}
                        </div>
                        <div className="text-[11px] text-slate-600 break-all">
                          {studio.email}
                          {studio.phone ? (
                            <span className="ml-1.5 font-mono-num">
                              ·{' '}
                              <a
                                href={`tel:${stripPhone(studio.phone)}`}
                                className="hover:underline"
                              >
                                {formatPhoneVN(studio.phone)}
                              </a>
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              onMarkStudioSeen?.(studio.uid);
                              onOpenChange(false);
                              onNavigateToAdmin?.('studios');
                            }}
                            className="text-[11px] font-semibold text-[#005570] hover:underline"
                          >
                            Mở tab Quản trị
                          </button>
                          {onMarkStudioSeen && (
                            <button
                              type="button"
                              onClick={() => onMarkStudioSeen(studio.uid)}
                              className="min-h-[28px] px-2.5 rounded-lg bg-white border border-sky-200 hover:bg-sky-100 text-[11px] font-semibold text-sky-900 inline-flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" />
                              <span>Đã xem</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Group 1: Tomorrow */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#B38322] uppercase tracking-wider">
                  ⏰ Chuẩn bị đi ngày mai ({formatDayMonthVN(tomorrow)})
                </h4>
                <span className="font-mono-num text-xs font-bold text-[#B38322]">
                  {tomorrowSessions.length}
                </span>
              </div>
              {tomorrowSessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DCE5EA] bg-white p-3.5 text-center text-xs text-slate-500">
                  Ngày mai chưa có lịch chụp nào.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {tomorrowSessions.map(renderSessionCard)}
                </div>
              )}
            </section>

            {/* Group 2: Today */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#00445B] uppercase tracking-wider">
                  🔥 Lịch chụp hôm nay ({formatDayMonthVN(today)})
                </h4>
                <span className="font-mono-num text-xs font-bold text-[#00445B]">
                  {todaySessions.length}
                </span>
              </div>
              {todaySessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DCE5EA] bg-white p-3.5 text-center text-xs text-slate-500">
                  Hôm nay không có lịch chụp.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {todaySessions.map(renderSessionCard)}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
