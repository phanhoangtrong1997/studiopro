import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  LogOut,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  buildFreePlanInfo,
  buildPlanOptions,
} from '../constants/packages';
import {
  fetchMyPendingPaymentRequest,
  submitPaymentRequest,
} from '../lib/firestoreService';
import { buildVietQRUrl, formatVN } from '../lib/utils';
import type {
  BillingConfig,
  LicenseStatus,
  PaymentRequest,
  PricingConfig,
  StudioAccount,
} from '../types';
import { BrandEmblem } from './BrandEmblem';

interface PaywallScreenProps {
  account: StudioAccount;
  license: LicenseStatus;
  billingConfig: BillingConfig;
  pricingConfig: PricingConfig;
  isModal?: boolean;
  initialPlanId?: 'monthly' | 'yearly' | 'lifetime';
  limitNotice?: string | null;
  monthlyUsedCount?: number;
  onClose?: () => void;
  onRefreshLicense: () => Promise<void>;
  onLogout: () => Promise<void>;
}

function renderFeatureText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-[#0C2330]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const PaywallScreen: React.FC<PaywallScreenProps> = ({
  account,
  license,
  billingConfig,
  pricingConfig,
  isModal = false,
  initialPlanId = 'yearly',
  limitNotice = null,
  monthlyUsedCount,
  onClose,
  onRefreshLicense,
  onLogout,
}) => {
  const freePlanInfo = useMemo(
    () => buildFreePlanInfo(pricingConfig),
    [pricingConfig]
  );
  const plans = useMemo(() => buildPlanOptions(pricingConfig), [pricingConfig]);
  const [selectedPlanId, setSelectedPlanId] = useState<'monthly' | 'yearly' | 'lifetime'>(
    initialPlanId
  );

  useEffect(() => {
    setSelectedPlanId(initialPlanId);
  }, [initialPlanId]);
  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) || plans[1] || plans[0],
    [plans, selectedPlanId]
  );
  const [copiedNote, setCopiedNote] = useState(false);
  const [checking, setChecking] = useState(false);
  const [pendingRequest, setPendingRequest] = useState<PaymentRequest | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    tone: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (license.isLocked) return;
    fetchMyPendingPaymentRequest(account.uid)
      .then((req) => {
        if (!cancelled) setPendingRequest(req);
      })
      .catch(() => {
        // Ignore silent fetch error
      });
    return () => {
      cancelled = true;
    };
  }, [account.uid, license.isLocked]);

  const studioIdentifier =
    account.phone?.replace(/\s+/g, '') || account.uid.slice(0, 8).toUpperCase();
  const transferContent = `MUAAPP ${studioIdentifier}`;
  const qrUrl = buildVietQRUrl(
    billingConfig.bankCode,
    billingConfig.accountNumber,
    selectedPlan.price,
    transferContent,
    billingConfig.accountHolder
  );

  const handleCopyContent = async () => {
    try {
      await navigator.clipboard.writeText(transferContent);
      setCopiedNote(true);
      window.setTimeout(() => setCopiedNote(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleCheckAgain = async () => {
    setChecking(true);
    try {
      await onRefreshLicense();
    } finally {
      setChecking(false);
    }
  };

  const handleConfirmTransfer = async () => {
    setChecking(true);
    setActionNotice(null);
    try {
      const result = await submitPaymentRequest({
        uid: account.uid,
        studioName: account.studioName,
        email: account.email,
        phone: account.phone || '',
        plan: selectedPlan.id,
        planName: selectedPlan.name,
        amount: selectedPlan.price,
        transferMemo: transferContent,
      });

      await onRefreshLicense();
      const latestPending = await fetchMyPendingPaymentRequest(account.uid);
      setPendingRequest(latestPending);

      if (latestPending) {
        setActionNotice({
          tone: result.alreadyPending ? 'warning' : 'info',
          text: 'Yêu cầu của bạn đã được gửi và đang chờ Admin kiểm tra kích hoạt!',
        });
      }
    } catch (err) {
      setActionNotice({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Không thể gửi yêu cầu xác nhận chuyển khoản. Vui lòng thử lại.',
      });
    } finally {
      setChecking(false);
    }
  };

  const statusText =
    license.isFree && typeof monthlyUsedCount === 'number'
      ? `Gói Miễn phí · Đã dùng ${monthlyUsedCount}/${freePlanInfo.limit} show tháng này`
      : license.label;

  const innerContent = (
    <div className="w-full max-w-5xl mx-auto bg-white border border-[#DCE5EA] rounded-2xl overflow-hidden shadow-xl">
      <div className="px-6 py-5 border-b border-white/15 bg-gradient-to-r from-[#00445B] to-[#005A78] text-white flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <BrandEmblem className="w-10 h-10 shrink-0" />
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              {license.isLocked && <ShieldAlert className="w-5 h-5 text-red-300" />}
              <h2 className="font-display text-lg sm:text-xl font-bold">
                {license.isLocked
                  ? 'Tài khoản Studio đang tạm khóa'
                  : 'Gia hạn & Nâng cấp Bản quyền'}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-white/80">
              <strong className="text-[#E8C56E]">{account.studioName}</strong> · {account.email} ·{' '}
              {statusText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isModal && onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3 rounded-xl bg-white/12 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <X className="w-4 h-4" />
              <span>Đóng</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[40px] px-3 rounded-xl bg-white/12 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <LogOut className="w-4 h-4" />
              <span>Đăng xuất</span>
            </button>
          )}
        </div>
      </div>

      {license.isLocked ? (
        <div className="p-8 text-center space-y-4">
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Tài khoản Studio của bạn hiện đang tạm khóa. Vui lòng liên hệ quản trị viên để mở khóa lại.
          </p>
          <button
            type="button"
            onClick={handleCheckAgain}
            disabled={checking}
            className="min-h-[44px] px-5 rounded-xl bg-[#005570] text-white text-sm font-semibold hover:bg-[#00445B] inline-flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>Kiểm tra lại trạng thái</span>
          </button>
        </div>
      ) : (
        <div className="p-6 sm:p-8 space-y-6">
          {limitNotice && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex items-start gap-3 text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm font-semibold leading-relaxed">
                {limitNotice}
              </div>
            </div>
          )}

          {pendingRequest && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs sm:text-sm font-bold text-amber-950">
                    ⏳ Đang chờ Admin duyệt thanh toán
                  </div>
                  <div className="text-xs text-amber-900">
                    Gói <span className="font-semibold">{pendingRequest.planName}</span> ·{' '}
                    <span className="font-mono-num font-semibold">
                      {formatVN(pendingRequest.amount)} đ
                    </span>{' '}
                    · Nội dung CK:{' '}
                    <span className="font-mono-num font-bold">{pendingRequest.transferMemo}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCheckAgain}
                disabled={checking}
                className="min-h-[36px] px-3 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-xs font-semibold text-amber-900 inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                <span>Kiểm tra kích hoạt</span>
              </button>
            </div>
          )}

          <div className="grid lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-4">
              <h3 className="text-xs font-bold text-[#00445B] uppercase tracking-wider">
                1. So sánh quyền lợi & Chọn gói nâng cấp
              </h3>

              {/* Thẻ thông tin Gói Miễn phí để khách so sánh */}
              <div className="p-4 rounded-xl border border-[#DCE5EA] bg-[#F8FAFB]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display font-bold text-sm text-[#0C2330]">
                        {freePlanInfo.name}
                      </span>
                      {license.isFree && (
                        <span className="text-[11px] font-semibold text-[#005570]">
                          · Đang sử dụng
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {freePlanInfo.subtitle}
                      {freePlanInfo.durationLabel ? ` · ${freePlanInfo.durationLabel}` : ''}
                    </p>
                  </div>
                  <div className="font-mono-num text-base font-bold text-slate-700">
                    0 đ
                  </div>
                </div>
                <ul className="mt-2.5 space-y-1">
                  {freePlanInfo.features.map((f) => (
                    <li key={f} className="text-xs text-slate-600 flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{renderFeatureText(f)}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* 3 Gói trả phí chọn thanh toán */}
              <div className="space-y-3">
                {plans.map((plan) => {
                  const isSelected = selectedPlan.id === plan.id;
                  const hasDiscount =
                    typeof plan.originalPrice === 'number' &&
                    plan.originalPrice > plan.price;
                  const discountPct = hasDiscount
                    ? Math.round(
                        (((plan.originalPrice || 0) - plan.price) /
                          (plan.originalPrice || 1)) *
                          100
                      )
                    : 0;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors ${
                        isSelected
                          ? 'border-[#005570] bg-[#005570]/[0.05] ring-1 ring-[#005570]/25'
                          : 'border-[#DCE5EA] bg-white hover:border-[#005570]/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-display font-bold text-base text-[#0C2330]">
                              {plan.name}
                            </span>
                            {plan.recommended && (
                              <span className="px-2 py-0.5 rounded-full bg-[#D4A742]/20 border border-[#D4A742]/50 text-[10px] font-bold text-[#8A6112] whitespace-nowrap">
                                Phổ biến nhất
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {plan.subtitle}
                            {plan.durationLabel ? ` · ${plan.durationLabel}` : ''}
                          </p>
                        </div>
                        <div className="text-right">
                          {hasDiscount && (
                            <div className="flex items-center justify-end gap-1.5 text-[11px] font-mono-num">
                              <span className="text-slate-400 line-through">
                                {formatVN(plan.originalPrice || 0)} đ
                              </span>
                              {discountPct > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                                  -{discountPct}%
                                </span>
                              )}
                            </div>
                          )}
                          <div className="font-mono-num text-lg font-bold text-[#00445B]">
                            {formatVN(plan.price)} đ
                          </div>
                        </div>
                      </div>
                      <ul className="mt-3 space-y-1">
                        {plan.features.map((f) => (
                          <li key={f} className="text-xs text-slate-600 flex items-center gap-2">
                            <Check className="w-3.5 h-3.5 text-[#005570] shrink-0" />
                            <span>{renderFeatureText(f)}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#F4F7F9] border border-[#DCE5EA] rounded-2xl p-5 space-y-4">
              <h3 className="text-xs font-bold text-[#00445B] uppercase tracking-wider">
                2. Quét mã VietQR thanh toán
              </h3>

              <div className="bg-white border border-[#DCE5EA] rounded-xl p-4 flex flex-col items-center">
                {qrUrl ? (
                  <img
                    src={qrUrl}
                    alt="Mã VietQR thanh toán gói Studio"
                    referrerPolicy="no-referrer"
                    className="w-56 h-56 object-contain"
                  />
                ) : (
                  <div className="w-56 h-56 flex items-center justify-center text-xs text-slate-500 text-center">
                    Admin chưa cấu hình tài khoản ngân hàng VietQR
                  </div>
                )}
                <div className="mt-3 text-center space-y-0.5">
                  <div className="text-xs font-semibold text-[#0C2330]">
                    {billingConfig.bankName || billingConfig.bankCode}
                  </div>
                  <div className="font-mono-num text-sm font-bold text-[#00445B]">
                    STK: {billingConfig.accountNumber}
                  </div>
                  <div className="text-xs text-slate-600">
                    Chủ TK: {billingConfig.accountHolder}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-[#DCE5EA]">
                  <span className="text-slate-600">Gói đã chọn:</span>
                  <span className="font-semibold text-[#0C2330]">{selectedPlan.name}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-[#DCE5EA]">
                  <span className="text-slate-600">Số tiền:</span>
                  <span className="font-mono-num font-bold text-[#00445B]">
                    {formatVN(selectedPlan.price)} đ
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-600">Nội dung CK:</span>
                  <button
                    type="button"
                    onClick={handleCopyContent}
                    className="inline-flex items-center gap-1.5 font-mono-num font-bold text-[#005570] hover:text-[#003D52]"
                  >
                    <span>{transferContent}</span>
                    {copiedNote ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleConfirmTransfer}
                disabled={checking}
                className="w-full min-h-[44px] rounded-xl bg-[#005570] text-white text-sm font-semibold hover:bg-[#00445B] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                <span>Tôi đã chuyển khoản — Kiểm tra kích hoạt</span>
              </button>

              {actionNotice && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium leading-relaxed ${
                    actionNotice.tone === 'error'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : actionNotice.tone === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {actionNotice.text}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 bg-[#002B3A]/65 backdrop-blur-xs overflow-y-auto p-4 sm:p-6 flex items-start sm:items-center justify-center">
        {innerContent}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F7F9] p-4 sm:p-8 flex items-center justify-center">
      {innerContent}
    </div>
  );
};
