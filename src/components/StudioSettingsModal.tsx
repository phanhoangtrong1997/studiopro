import React, { useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Calendar as CalendarIcon,
  CalendarCheck2,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileJson,
  ImagePlus,
  Lock,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { VIETQR_BANKS } from '../constants/packages';
import type {
  ImportLegacyProgress,
  ImportLegacyResult,
  LegacyJsonPayload,
} from '../lib/firestoreService';
import { compressStudioLogo } from '../lib/imageUtils';
import {
  getNotificationPermissionState,
  requestAndEnableNotifications,
  showSWNotification,
  type NotificationPermState,
} from '../lib/notifications';
import {
  SERVICE_CATEGORY_OPTIONS,
  buildVietQRUrl,
  formatPhoneVN,
  todayISO,
} from '../lib/utils';
import { BrandEmblem } from './BrandEmblem';
import type {
  EffectivePlanType,
  PackageRecord,
  ServiceCategory,
  ShowRecord,
  StudioSettings,
  TransactionRecord,
} from '../types';

interface StudioSettingsModalProps {
  settings: StudioSettings;
  shows: ShowRecord[];
  transactions: TransactionRecord[];
  packages: PackageRecord[];
  isSuperAdmin: boolean;
  calendarConnected: boolean;
  calendarSyncing: boolean;
  canUseGoogleCalendar?: boolean;
  effectivePlan?: EffectivePlanType;
  maxServiceCategories?: number;
  selectedServiceCategories?: ServiceCategory[];
  onUpdateSelectedServiceCategories?: (categories: ServiceCategory[]) => Promise<void>;
  onRequireUpgrade?: (notice: string, suggestedPlan: 'monthly' | 'yearly') => void;
  onConnectCalendar: () => Promise<boolean>;
  onToggleAutoSyncCalendar: (enabled: boolean) => Promise<void>;
  onBulkSyncUpcomingCalendar: (
    upcomingShows: ShowRecord[]
  ) => Promise<{ syncedShows: number; totalEvents: number; failedShows: number }>;
  onSave: (settings: StudioSettings) => Promise<void>;
  onImportLegacyJson: (
    payload: LegacyJsonPayload,
    onProgress: (progress: ImportLegacyProgress) => void
  ) => Promise<ImportLegacyResult>;
  onPermissionChanged?: () => void;
  onClose: () => void;
}

export const StudioSettingsModal: React.FC<StudioSettingsModalProps> = ({
  settings,
  shows,
  transactions,
  packages,
  isSuperAdmin,
  calendarConnected,
  calendarSyncing,
  canUseGoogleCalendar = true,
  effectivePlan = 'lifetime',
  maxServiceCategories = 4,
  selectedServiceCategories = ['Cưới'],
  onUpdateSelectedServiceCategories,
  onRequireUpgrade,
  onConnectCalendar,
  onToggleAutoSyncCalendar,
  onBulkSyncUpcomingCalendar,
  onSave,
  onImportLegacyJson,
  onPermissionChanged,
  onClose,
}) => {
  const [brandName, setBrandName] = useState(settings.brandName || '');
  const [phone, setPhone] = useState(formatPhoneVN(settings.phone || ''));
  const [bankCode, setBankCode] = useState(settings.bankCode || 'MB');
  const [bankName, setBankName] = useState(
    settings.bankName || 'MB Bank (Ngân hàng Quân đội)'
  );
  const [accountNumber, setAccountNumber] = useState(settings.accountNumber || '');
  const [accountHolder, setAccountHolder] = useState(settings.accountHolder || '');
  const [autoSyncCal, setAutoSyncCal] = useState<boolean>(
    settings.autoSyncGoogleCalendar !== false
  );
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkSyncing, setBulkSyncing] = useState(false);
  const [calLockNoticeOpen, setCalLockNoticeOpen] = useState(false);
  const [calNotice, setCalNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl || '');
  const [logoProcessing, setLogoProcessing] = useState(false);
  const [logoStatusMsg, setLogoStatusMsg] = useState<string | null>(null);
  const [logoErrorMsg, setLogoErrorMsg] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingCat, setPendingCat] = useState<ServiceCategory | null>(null);
  const [savingCat, setSavingCat] = useState(false);
  const [catNotice, setCatNotice] = useState<string | null>(null);

  // Web Notification / PWA Push state
  const [notifPerm, setNotifPerm] = useState<NotificationPermState>(() =>
    getNotificationPermissionState()
  );
  const [notifBusy, setNotifBusy] = useState(false);
  const [notifStatusMsg, setNotifStatusMsg] = useState<string | null>(null);

  // Legacy JSON Import / Export state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [parsedPayload, setParsedPayload] = useState<LegacyJsonPayload | null>(null);
  const [parseSummary, setParseSummary] = useState<{
    shows: number;
    transactions: number;
    packages: number;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportLegacyProgress | null>(null);
  const [importResult, setImportResult] = useState<ImportLegacyResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const handleEnableNotifications = async () => {
    setNotifBusy(true);
    setNotifStatusMsg(null);
    try {
      const { permission } = await requestAndEnableNotifications(shows);
      setNotifPerm(permission);
      onPermissionChanged?.();
      if (permission === 'granted') {
        setNotifStatusMsg('Đã bật thông báo nhắc lịch trên thiết bị này!');
      } else if (permission === 'denied') {
        setNotifStatusMsg(
          'Trình duyệt đang chặn quyền thông báo. Vui lòng cho phép Thông báo trong Cài đặt trình duyệt.'
        );
      } else if (permission === 'unsupported') {
        setNotifStatusMsg('Trình duyệt hiện tại không hỗ trợ thông báo đẩy Web Notification.');
      }
    } finally {
      setNotifBusy(false);
    }
  };

  const handleSendTestNotification = async () => {
    setNotifBusy(true);
    setNotifStatusMsg(null);
    try {
      const ok = await showSWNotification(
        '📅 Kiểm tra thông báo nhắc lịch Studio',
        'Thông báo đẩy trên thiết bị đang hoạt động bình thường!',
        'studio-test-notification'
      );
      setNotifStatusMsg(
        ok
          ? 'Đã gửi thông báo thử nghiệm ra thanh thông báo thiết bị.'
          : 'Không thể hiển thị thông báo trên trình duyệt hiện tại.'
      );
    } finally {
      setNotifBusy(false);
    }
  };

  const handleBankSelect = (code: string) => {
    setBankCode(code);
    const found = VIETQR_BANKS.find((b) => b.code === code);
    if (found) setBankName(found.name);
  };

  const previewQrUrl = buildVietQRUrl(
    bankCode,
    accountNumber,
    0,
    `COC SHOW ${brandName}`.slice(0, 40),
    accountHolder
  );

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so selecting the same file again still triggers onChange
    e.target.value = '';
    if (!file) return;

    setLogoProcessing(true);
    setLogoErrorMsg(null);
    setLogoStatusMsg(null);
    try {
      const result = await compressStudioLogo(file);
      setLogoUrl(result.dataUrl);
      setLogoStatusMsg(
        `Đã tối ưu logo (${result.width}×${result.height}px · ~${result.sizeKB} KB). Bấm "Lưu Cài đặt Studio" để áp dụng.`
      );
    } catch (err) {
      setLogoErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể xử lý ảnh logo. Vui lòng thử ảnh khác.'
      );
    } finally {
      setLogoProcessing(false);
    }
  };

  const handleRemoveLogo = () => {
    setLogoUrl('');
    setLogoErrorMsg(null);
    setLogoStatusMsg('Đã xóa logo xem trước. Bấm "Lưu Cài đặt Studio" để quay về mặc định.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) return;
    setSaving(true);
    try {
      await onSave({
        ...settings,
        brandName: brandName.trim(),
        phone: phone.trim(),
        bankCode: bankCode.trim(),
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim(),
        accountHolder: accountHolder.trim().toUpperCase(),
        autoSyncGoogleCalendar: autoSyncCal,
        logoUrl,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const today = todayISO();
  const upcomingShows = shows.filter((s) => {
    if (s.trangThai === 'Hoàn tất' || s.trangThai === 'Hủy') return false;
    const dates = (s.lichChiTiet || []).map((d) => d.ngay).filter(Boolean).sort();
    const lastDate = dates[dates.length - 1] || s.ngayChup || '';
    return lastDate >= today;
  });

  const handleToggleAutoSync = async (checked: boolean) => {
    if (!canUseGoogleCalendar) {
      setCalLockNoticeOpen(true);
      return;
    }
    setAutoSyncCal(checked);
    setCalNotice(null);
    try {
      await onToggleAutoSyncCalendar(checked);
      setCalNotice({
        tone: 'ok',
        text: checked
          ? 'Đã bật tự động đẩy lên Google Lịch khi tạo hoặc sửa Show.'
          : 'Đã tắt tự động đẩy lên Google Lịch.',
      });
    } catch {
      setAutoSyncCal(!checked);
      setCalNotice({
        tone: 'err',
        text: 'Không thể lưu tùy chọn đồng bộ Google Lịch. Vui lòng thử lại.',
      });
    }
  };

  const handleRunBulkSync = async () => {
    setBulkSyncing(true);
    setCalNotice(null);
    try {
      const res = await onBulkSyncUpcomingCalendar(upcomingShows);
      setBulkConfirmOpen(false);
      if (res.failedShows > 0) {
        setCalNotice({
          tone: 'err',
          text: `Đã đồng bộ ${res.syncedShows}/${upcomingShows.length} show (${res.totalEvents} sự kiện), có ${res.failedShows} show lỗi hoặc cần kết nối lại.`,
        });
      } else {
        setCalNotice({
          tone: 'ok',
          text: `Đã đồng bộ thành công ${res.syncedShows} show sắp tới (${res.totalEvents} sự kiện ngày chụp) lên Google Lịch!`,
        });
      }
    } catch (err) {
      setCalNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Chưa thể đồng bộ hàng loạt. Vui lòng kết nối lại Google Calendar.',
      });
    } finally {
      setBulkSyncing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setImportError(null);
    setImportResult(null);
    setImportProgress(null);

    if (!file) {
      setSelectedFileName('');
      setParsedPayload(null);
      setParseSummary(null);
      return;
    }

    setSelectedFileName(file.name);
    try {
      const text = await file.text();
      const rawParsed = JSON.parse(text) as Record<string, unknown>;
      const root =
        rawParsed &&
        typeof rawParsed === 'object' &&
        rawParsed.data &&
        typeof rawParsed.data === 'object' &&
        !Array.isArray(rawParsed.data)
          ? (rawParsed.data as Record<string, unknown>)
          : rawParsed;

      const showsArr = Array.isArray(root?.shows) ? root.shows : [];
      const txArr = Array.isArray(root?.transactions) ? root.transactions : [];
      const pkgArr = Array.isArray(root?.packages) ? root.packages : [];

      if (showsArr.length === 0 && txArr.length === 0 && pkgArr.length === 0) {
        setParsedPayload(null);
        setParseSummary(null);
        setImportError(
          'File JSON không có dữ liệu hợp lệ (không tìm thấy mảng shows, transactions hoặc packages).'
        );
        return;
      }

      setParsedPayload({
        shows: showsArr,
        transactions: txArr,
        packages: pkgArr,
      });
      setParseSummary({
        shows: showsArr.length,
        transactions: txArr.length,
        packages: pkgArr.length,
      });
    } catch {
      setParsedPayload(null);
      setParseSummary(null);
      setImportError('Không thể đọc file JSON. Vui lòng kiểm tra đúng định dạng file xuất từ Google Apps Script.');
    }
  };

  const handleStartImport = async () => {
    if (!parsedPayload || importing) return;
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const result = await onImportLegacyJson(parsedPayload, (prog) => {
        setImportProgress(prog);
      });
      setImportResult(result);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Quá trình nhập dữ liệu gặp lỗi. Vui lòng thử lại.'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleExportBackupJson = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      studioName: brandName || settings.brandName,
      shows: shows.map((s) => ({
        id: s.id,
        mode: s.mode,
        tenKhach: s.tenKhach,
        sdt: s.sdt,
        ngayChup: s.ngayChup,
        gioBatDau: s.gioBatDau,
        gioKetThuc: s.gioKetThuc,
        diaDiem: s.diaDiem,
        goiChup: s.goiChup,
        tongTien: s.tongTien,
        daThanhToan: s.daThanhToan,
        trangThai: s.trangThai,
        ghiChu: s.ghiChu,
        eventId: s.eventId,
        googleCalendarEventIds: s.googleCalendarEventIds || [],
        linkMap: s.linkMap,
        ngayTao: s.ngayTao,
        thoChup: s.thoChup,
        sanPham: s.sanPham,
        lichChiTiet: s.lichChiTiet,
      })),
      transactions: transactions.map((t) => ({
        id: t.id,
        ngay: t.ngay,
        loai: t.loai,
        hangMuc: t.hangMuc,
        soTien: t.soTien,
        showId: t.showId,
        tenShow: t.tenShow,
        ghiChu: t.ghiChu,
      })),
      packages: packages.map((p) => ({
        id: p.id,
        tenGoi: p.tenGoi,
        giaMacDinh: p.giaMacDinh,
        sanPham: p.sanPham,
        sortOrder: p.sortOrder,
      })),
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `studio-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const progressPercent =
    importProgress && importProgress.total > 0
      ? Math.round((importProgress.processed / importProgress.total) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs overflow-y-auto p-4 flex items-start sm:items-center justify-center">
      <div className="w-full max-w-2xl bg-white border border-[#DCE5EA] rounded-2xl overflow-hidden my-4 shadow-2xl">
        <div className="px-5 py-4 border-b border-white/15 bg-gradient-to-r from-[#00445B] to-[#005570] text-white flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-base text-white">
              Cài đặt Studio & VietQR
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-white/80 hover:bg-white/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 grid sm:grid-cols-12 gap-6 items-start">
          {/* Logo / Ảnh đại diện thương hiệu */}
          <div className="sm:col-span-12 rounded-2xl border border-[#DCE5EA] bg-[#F8FAFB] p-4 flex flex-wrap items-center gap-4">
            <BrandEmblem
              className="w-20 h-20"
              textClassName="text-2xl"
              logoUrl={logoUrl}
              studioName={brandName || settings.brandName}
            />

            <div className="flex-1 min-w-[200px] space-y-2">
              <div>
                <h4 className="font-display text-sm font-bold text-[#00445B]">
                  Logo / Ảnh đại diện thương hiệu
                </h4>
                <p className="text-xs text-slate-600">
                  Hỗ trợ PNG, JPG, JPEG, WebP. Tự động thu nhỏ tối đa 300×300px (&lt; 100KB), giữ nền trong suốt PNG/WebP.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={logoProcessing}
                  onClick={() => logoInputRef.current?.click()}
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {logoProcessing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-[#E8C56E]" />
                  )}
                  <span>{logoProcessing ? 'Đang nén ảnh...' : 'Tải logo từ máy'}</span>
                </button>

                {logoUrl && (
                  <button
                    type="button"
                    disabled={logoProcessing}
                    onClick={handleRemoveLogo}
                    className="min-h-[36px] px-3 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-600 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa logo</span>
                  </button>
                )}
              </div>

              {logoStatusMsg && (
                <p className="text-[11px] font-medium text-emerald-700">{logoStatusMsg}</p>
              )}
              {logoErrorMsg && (
                <p className="text-[11px] font-medium text-red-600">{logoErrorMsg}</p>
              )}
            </div>
          </div>

          <div className="sm:col-span-7 space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                Tên Studio / Thương hiệu *
              </label>
              <input
                type="text"
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Ví dụ: PHANHOANGTRONG.wedding"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-medium"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                Hotline / Zalo Studio
              </label>
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(formatPhoneVN(e.target.value))}
                placeholder="0941 833 599"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono-num"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                Ngân hàng nhận tiền cọc / tất toán
              </label>
              <select
                value={bankCode}
                onChange={(e) => handleBankSelect(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm"
              >
                {VIETQR_BANKS.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.shortName} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                Số tài khoản ngân hàng
              </label>
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="Nhập số tài khoản nhận tiền"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono-num"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                Tên chủ tài khoản (không dấu)
              </label>
              <input
                type="text"
                value={accountHolder}
                onChange={(e) => setAccountHolder(e.target.value.toUpperCase())}
                placeholder="NGUYEN VAN A"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm uppercase"
              />
            </div>
          </div>

          <div className="sm:col-span-5 bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col items-center space-y-2.5">
            <span className="text-xs font-bold text-slate-700">Xem trước mã VietQR</span>
            {accountNumber.trim() ? (
              <img
                src={previewQrUrl}
                alt="Preview VietQR Studio"
                referrerPolicy="no-referrer"
                className="w-44 h-44 object-contain bg-white rounded-xl border border-slate-200 p-1.5"
              />
            ) : (
              <div className="w-44 h-44 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-xs text-slate-400 text-center p-4">
                Nhập số tài khoản để hiển thị mã VietQR
              </div>
            )}
            <div className="text-center text-xs text-slate-600">
              <div className="font-semibold text-slate-900">{bankName}</div>
              {accountNumber && <div className="font-mono-num">{accountNumber}</div>}
              {accountHolder && <div>{accountHolder}</div>}
            </div>
          </div>

          <div className="sm:col-span-12 pt-3 border-t border-[#DCE5EA] flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-6 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : 'Lưu Cài đặt Studio'}
            </button>
          </div>
        </form>

        {/* Lĩnh vực dịch vụ hoạt động */}
        <div className="px-5 py-4 border-t border-[#DCE5EA] bg-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display font-bold text-sm text-[#00445B]">
              Lĩnh vực dịch vụ hoạt động
            </h4>
            <span className="text-xs font-bold text-[#005570] px-2.5 py-0.5 rounded-full bg-[#ECFEFF] border border-[#A5F3FC]">
              {maxServiceCategories >= 4
                ? 'Đang mở: 4/4 lĩnh vực (Full)'
                : `Đang mở: ${Math.min(selectedServiceCategories.length, maxServiceCategories)}/4 lĩnh vực`}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {SERVICE_CATEGORY_OPTIONS.map((cat) => {
              const unlocked =
                maxServiceCategories >= 4 || selectedServiceCategories.includes(cat.value);
              const hasOpenSlot = selectedServiceCategories.length < maxServiceCategories;
              const lockedFull = !unlocked && !hasOpenSlot;

              return (
                <button
                  key={cat.value}
                  type="button"
                  disabled={unlocked || savingCat}
                  onClick={() => {
                    if (unlocked) return;
                    if (hasOpenSlot) {
                      setCatNotice(null);
                      setPendingCat(cat.value);
                    } else {
                      setPendingCat(null);
                      onClose();
                      onRequireUpgrade?.(
                        effectivePlan === 'monthly'
                          ? 'Gói 1 Tháng hỗ trợ tối đa 2/4 lĩnh vực. Nâng cấp lên Gói 1 Năm để mở khóa toàn bộ 4/4 lĩnh vực (Cưới · Makeup · Baby · Couple)!'
                          : 'Gói Miễn phí hỗ trợ 1/4 lĩnh vực chính. Nâng cấp lên Gói 1 Năm để mở khóa toàn bộ 4/4 lĩnh vực (Cưới · Makeup · Baby · Couple)!',
                        'yearly'
                      );
                    }
                  }}
                  className={`min-h-[34px] px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    unlocked
                      ? cat.badgeClass
                      : !lockedFull
                      ? `${cat.inactiveClass} border-dashed`
                      : 'bg-slate-100 border-slate-300 text-slate-500 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-900'
                  }`}
                >
                  {lockedFull ? (
                    <Lock className="w-3 h-3 text-amber-700 shrink-0" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full shrink-0 ${cat.dotClass}`}
                    />
                  )}
                  <span>{cat.label}</span>
                  {!unlocked && hasOpenSlot && <span className="text-[10px]">+ Chọn</span>}
                </button>
              );
            })}
          </div>

          {pendingCat && onUpdateSelectedServiceCategories && (
            <div className="rounded-xl border border-[#005570]/30 bg-[#F4F7F9] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0C2330]">
              <span>
                Xác nhận chọn <strong>{pendingCat}</strong> vào danh sách lĩnh vực hoạt động của Studio?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingCat}
                  onClick={() => setPendingCat(null)}
                  className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-[11px] font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={savingCat}
                  onClick={async () => {
                    setSavingCat(true);
                    try {
                      const nextList = Array.from(
                        new Set([...selectedServiceCategories, pendingCat])
                      ).slice(0, maxServiceCategories);
                      await onUpdateSelectedServiceCategories(nextList);
                      setCatNotice(`Đã mở khóa thêm lĩnh vực ${pendingCat}!`);
                      setPendingCat(null);
                    } finally {
                      setSavingCat(false);
                    }
                  }}
                  className="min-h-[30px] px-3 rounded-lg bg-[#005570] hover:bg-[#00445B] text-white text-[11px] font-bold disabled:opacity-60"
                >
                  {savingCat ? 'Đang lưu...' : 'Xác nhận'}
                </button>
              </div>
            </div>
          )}

          {catNotice && (
            <p className="text-[11px] font-medium text-emerald-700">{catNotice}</p>
          )}

          {maxServiceCategories < 4 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                {effectivePlan === 'monthly'
                  ? 'Gói 1 Tháng chọn tối đa 2/4 lĩnh vực. Nếu lỡ chọn nhầm, vui lòng liên hệ Admin để đặt lại.'
                  : 'Gói Miễn phí dùng 1/4 lĩnh vực chính. Liên hệ Admin nếu bạn muốn đổi lĩnh vực đã chọn.'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireUpgrade?.(
                    'Nâng cấp lên Gói 1 Năm để mở khóa toàn bộ 4/4 lĩnh vực (Cưới · Makeup · Baby · Couple)!',
                    'yearly'
                  );
                }}
                className="font-bold text-[#005570] hover:underline whitespace-nowrap"
              >
                Mở khóa Full 4/4 lĩnh vực
              </button>
            </div>
          )}
        </div>

        {/* Đồng bộ Google Lịch (hiển thị cho tất cả tài khoản) */}
        <div className="px-5 py-4 border-t border-[#DCE5EA] bg-[#F8FAFB] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#005570]" />
              <h4 className="font-display font-bold text-sm text-[#00445B]">
                Đồng bộ Google Lịch
              </h4>
            </div>
            <span
              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                !canUseGoogleCalendar
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : calendarConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {!canUseGoogleCalendar ? (
                <>
                  <Lock className="w-3 h-3" />
                  Gói 1 Năm trở lên
                </>
              ) : calendarConnected ? (
                <>
                  <CalendarCheck2 className="w-3.5 h-3.5" />
                  Đã kết nối
                </>
              ) : (
                'Chưa kết nối'
              )}
            </span>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Đẩy từng ngày chụp (múi giờ <span className="font-mono-num">Asia/Ho_Chi_Minh</span>) kèm nhắc lịch tự động trước <strong>24 giờ</strong> và <strong>12 giờ</strong>. Hệ thống lưu ID sự kiện để cập nhật đè đúng lịch cũ, không tạo trùng.
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={canUseGoogleCalendar && (calendarSyncing || bulkSyncing)}
              onClick={async () => {
                if (!canUseGoogleCalendar) {
                  setCalLockNoticeOpen(true);
                  return;
                }
                setCalNotice(null);
                const ok = await onConnectCalendar();
                if (ok) {
                  setCalNotice({
                    tone: 'ok',
                    text: 'Đã kết nối Google Calendar thành công! Bạn có thể bấm đồng bộ tự động hoặc từng show.',
                  });
                }
              }}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60 ${
                canUseGoogleCalendar
                  ? 'bg-[#005570] hover:bg-[#00445B] text-white'
                  : 'bg-slate-200/90 hover:bg-amber-100 text-slate-700 hover:text-amber-900 border border-slate-300'
              }`}
            >
              {!canUseGoogleCalendar ? (
                <Lock className="w-3.5 h-3.5 text-amber-700" />
              ) : (
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#E8C56E] ${
                    calendarSyncing ? 'animate-spin' : ''
                  }`}
                />
              )}
              <span>
                {canUseGoogleCalendar && calendarSyncing
                  ? 'Đang kết nối...'
                  : 'Kết nối / Cấp lại quyền Google Calendar'}
              </span>
            </button>

            <button
              type="button"
              disabled={canUseGoogleCalendar && (bulkSyncing || upcomingShows.length === 0)}
              onClick={() => {
                if (!canUseGoogleCalendar) {
                  setCalLockNoticeOpen(true);
                  return;
                }
                setBulkConfirmOpen(true);
              }}
              className="min-h-[40px] px-4 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#EAF2F5] text-[#00445B] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {!canUseGoogleCalendar ? (
                <Lock className="w-3.5 h-3.5 text-amber-700" />
              ) : (
                <CalendarCheck2 className="w-3.5 h-3.5 text-[#005570]" />
              )}
              <span>Đồng bộ tất cả show sắp tới ({upcomingShows.length})</span>
            </button>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE5EA] bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 cursor-pointer">
            <span className="inline-flex items-center gap-1.5">
              {!canUseGoogleCalendar && <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />}
              <span>Tự động đẩy lên Google Lịch khi tạo hoặc sửa Show</span>
            </span>
            <input
              type="checkbox"
              checked={canUseGoogleCalendar ? autoSyncCal : false}
              onChange={(e) => handleToggleAutoSync(e.target.checked)}
              className="w-4 h-4 accent-[#005570] shrink-0"
            />
          </label>

          {calLockNoticeOpen && !canUseGoogleCalendar && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>Tính năng dành cho Gói 1 Năm trở lên</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireUpgrade?.(
                    'Tính năng Đồng bộ Google Lịch tự động dành cho Gói 1 Năm trở lên.',
                    'yearly'
                  );
                }}
                className="min-h-[30px] px-3 rounded-lg bg-[#005570] hover:bg-[#00445B] text-white text-[11px] font-bold whitespace-nowrap"
              >
                Nâng cấp ngay
              </button>
            </div>
          )}

          {bulkConfirmOpen && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5">
              <p className="text-xs text-amber-950 leading-relaxed">
                Xác nhận đẩy / cập nhật toàn bộ <strong>{upcomingShows.length} show sắp tới</strong> lên Google Calendar chính của bạn? Các show đã đồng bộ trước đó sẽ được cập nhật đè (không tạo trùng).
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={bulkSyncing}
                  onClick={() => setBulkConfirmOpen(false)}
                  className="min-h-[34px] px-3 rounded-lg border border-amber-300 bg-white text-xs font-medium text-amber-900"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={bulkSyncing}
                  onClick={handleRunBulkSync}
                  className="min-h-[34px] px-3.5 rounded-lg bg-[#005570] hover:bg-[#00445B] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {bulkSyncing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{bulkSyncing ? 'Đang đồng bộ...' : 'Xác nhận đồng bộ'}</span>
                </button>
              </div>
            </div>
          )}

          {calNotice && (
            <div
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                calNotice.tone === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {calNotice.text}
            </div>
          )}
        </div>

        {isSuperAdmin && (
          <>
            {/* Thông báo đẩy PWA trên điện thoại */}
            <div className="px-5 py-4 border-t border-[#DCE5EA] bg-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#005570]" />
              <h4 className="font-display font-bold text-sm text-[#00445B]">
                Thông báo nhắc lịch Show (PWA)
              </h4>
            </div>
            {notifPerm === 'granted' && (
              <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Đã bật trên thiết bị này
              </span>
            )}
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Tự động kiểm tra và đẩy thông báo nhắc lịch các show diễn ra vào <strong>Ngày mai</strong> ra thanh thông báo điện thoại / máy tính (kiểm tra khi mở app và mỗi 30 phút).
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            {notifPerm !== 'granted' ? (
              <button
                type="button"
                disabled={notifBusy || notifPerm === 'unsupported'}
                onClick={handleEnableNotifications}
                className="min-h-[40px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                <Bell className="w-4 h-4 text-[#E8C56E]" />
                <span>
                  {notifBusy
                    ? 'Đang kích hoạt...'
                    : '🔔 Bật thông báo nhắc lịch trên điện thoại'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={notifBusy}
                onClick={handleSendTestNotification}
                className="min-h-[38px] px-3.5 rounded-xl border border-[#DCE5EA] bg-[#F4F7F9] hover:bg-[#EAF2F5] text-xs font-semibold text-[#005570] inline-flex items-center gap-1.5"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>Gửi thông báo thử nghiệm</span>
              </button>
            )}
          </div>

          {notifStatusMsg && (
            <div
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                notifPerm === 'granted'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {notifStatusMsg}
            </div>
          )}
        </div>

        {/* Chuyển dữ liệu từ bản cũ (JSON) */}
        <div className="px-5 pb-5 pt-4 border-t border-[#DCE5EA] bg-[#F8FAFB] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4 text-[#005570]" />
              <h4 className="font-display font-bold text-sm text-[#00445B]">
                Chuyển dữ liệu từ bản cũ (JSON)
              </h4>
            </div>
            <button
              type="button"
              onClick={handleExportBackupJson}
              className="min-h-[36px] px-3 rounded-xl border border-[#DCE5EA] bg-white hover:bg-slate-50 text-xs font-semibold text-[#005570] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất file sao lưu JSON</span>
            </button>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Chọn file <span className="font-mono-num font-semibold">.json</span> xuất từ{' '}
            <span className="font-mono-num font-semibold">getAllData()</span> của Google Apps Script cũ để đồng bộ toàn bộ Show cưới, Show gia công, Sổ Thu Chi và Gói chụp sang tài khoản hiện tại (giữ nguyên mã ID để không trùng lặp khi nhập lại).
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE5EA] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0C2330] inline-flex items-center gap-2 disabled:opacity-60"
            >
              <FileJson className="w-4 h-4 text-[#005570]" />
              <span>{selectedFileName ? selectedFileName : 'Chọn file .json từ máy'}</span>
            </button>

            <button
              type="button"
              disabled={!parsedPayload || importing}
              onClick={handleStartImport}
              className="min-h-[40px] px-4 rounded-xl bg-[#D4A742] hover:bg-[#E4BD62] text-[#002D3C] text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {importing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{importing ? 'Đang nhập dữ liệu...' : 'Tiến hành nhập dữ liệu'}</span>
            </button>
          </div>

          {parseSummary && !importResult && (
            <div className="rounded-xl border border-[#DCE5EA] bg-white px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold text-[#00445B]">Dữ liệu sẵn sàng nhập:</span>
              <span className="font-mono-num">{parseSummary.shows} Show</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-mono-num">{parseSummary.transactions} Thu Chi</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-mono-num">{parseSummary.packages} Gói chụp</span>
            </div>
          )}

          {importProgress && importing && (
            <div className="rounded-xl border border-[#DCE5EA] bg-white p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-[#00445B]">
                <span>{importProgress.phaseText}</span>
                <span className="font-mono-num font-bold">{progressPercent}%</span>
              </div>
              <progress
                value={importProgress.processed}
                max={Math.max(1, importProgress.total)}
                className="w-full h-2 rounded-full overflow-hidden accent-[#005570]"
              />
            </div>
          )}

          {importResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 flex items-start gap-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold">
                  Đã nhập thành công {importResult.totalCount} bản ghi lên Firestore!
                </div>
                <div className="font-mono-num text-emerald-800">
                  {importResult.showsCount} Show · {importResult.transactionsCount} Thu Chi ·{' '}
                  {importResult.packagesCount} Gói chụp
                </div>
              </div>
            </div>
          )}

          {importError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {importError}
            </div>
          )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
