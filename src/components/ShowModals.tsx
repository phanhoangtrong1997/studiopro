import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  canvasToSafeImage,
  isStandaloneOrMobile,
  renderA5SlipToCanvas,
} from '../lib/a5Canvas';
import {
  SERVICE_CATEGORY_OPTIONS,
  buildCoupleConfirmText,
  buildCrewDispatchText,
  buildServiceBookingTemplate,
  formatBabyDisplayName,
  formatDateVN,
  formatPhoneVN,
  formatVN,
  normalizeServiceCategory,
  parseBabyAndParent,
  parseBookingMessage,
  todayISO,
} from '../lib/utils';
import type { SaveShowInput } from '../lib/firestoreService';
import { MoneyInput } from './MoneyInput';
import type {
  EffectivePlanType,
  PackageRecord,
  ServiceCategory,
  ShowDay,
  ShowMode,
  ShowRecord,
  ShowStatus,
  StudioSettings,
} from '../types';

// ==================== 1. SHOW FORM MODAL (WEDDING + SUBCONTRACT) ====================
interface ShowFormModalProps {
  initialShow: ShowRecord | null;
  initialMode: ShowMode;
  prefillData?: Partial<SaveShowInput> | null;
  packages: PackageRecord[];
  settings: StudioSettings;
  canUseAiParser?: boolean;
  effectivePlan?: EffectivePlanType;
  maxServiceCategories?: number;
  selectedServiceCategories?: ServiceCategory[];
  onUpdateSelectedServiceCategories?: (categories: ServiceCategory[]) => Promise<void>;
  onRequireUpgrade?: (notice: string, suggestedPlan: 'monthly' | 'yearly') => void;
  onSave: (input: SaveShowInput) => Promise<void>;
  onClose: () => void;
}

function sumDayPrices(days: ShowDay[]): number {
  return days.reduce((sum, d) => sum + (Number(d.price) || 0), 0);
}

function hasAnyDayPrice(days: ShowDay[]): boolean {
  return days.some((d) => (Number(d.price) || 0) > 0);
}

function buildCombinedSanPham(days: ShowDay[], packages: PackageRecord[]): string {
  const uniquePkgs: PackageRecord[] = [];
  const seenNames = new Set<string>();
  for (const d of days) {
    const gName = (d.goiChup || '').trim();
    if (!gName || seenNames.has(gName)) continue;
    seenNames.add(gName);
    const found = packages.find((p) => p.tenGoi === gName);
    if (found) uniquePkgs.push(found);
  }
  if (uniquePkgs.length === 0) return '';
  if (uniquePkgs.length === 1) return uniquePkgs[0].sanPham;
  return uniquePkgs
    .map((p) => `${p.tenGoi}:\n${p.sanPham}`)
    .join('\n\n');
}

const CUSTOM_PKG_OPTION = '__CUSTOM_PKG__';

function hasAnyPresetPackage(days: ShowDay[], packages: PackageRecord[]): boolean {
  return days.some((d) => packages.some((p) => p.tenGoi === d.goiChup));
}

export const ShowFormModal: React.FC<ShowFormModalProps> = ({
  initialShow,
  initialMode,
  prefillData,
  packages,
  settings,
  canUseAiParser = true,
  effectivePlan = 'lifetime',
  maxServiceCategories = 4,
  selectedServiceCategories = ['Cưới'],
  onUpdateSelectedServiceCategories,
  onRequireUpgrade,
  onSave,
  onClose,
}) => {
  const today = todayISO();

  const initialWeddingPkgName = initialShow
    ? initialShow.lichChiTiet?.[0]?.goiChup || initialShow.goiChup || ''
    : prefillData?.goiChup || '';

  const fallbackNewCat: ServiceCategory =
    maxServiceCategories >= 4
      ? 'Cưới'
      : selectedServiceCategories[0] || 'Cưới';
  const initialCat =
    initialShow?.serviceCategory || prefillData?.serviceCategory
      ? normalizeServiceCategory(
          initialShow?.serviceCategory || prefillData?.serviceCategory
        )
      : fallbackNewCat;
  const initialBabyParts = parseBabyAndParent(
    initialShow
      ? initialShow
      : prefillData
      ? {
          tenKhach: prefillData.tenKhach || '',
          babyName: prefillData.babyName,
          parentName: prefillData.parentName,
        }
      : null
  );

  const [mode, setMode] = useState<ShowMode>(
    initialShow?.mode || prefillData?.mode || initialMode
  );
  const [serviceCategory, setServiceCategory] = useState<ServiceCategory>(initialCat);
  const [pendingAddCategory, setPendingAddCategory] = useState<ServiceCategory | null>(null);
  const [savingCategorySlot, setSavingCategorySlot] = useState(false);
  const [categoryLockNotice, setCategoryLockNotice] = useState(false);
  const [tenKhach, setTenKhach] = useState(
    initialShow?.tenKhach || prefillData?.tenKhach || ''
  );
  const [babyName, setBabyName] = useState(
    initialCat === 'Baby / Gia đình' ? initialBabyParts.babyName : ''
  );
  const [parentName, setParentName] = useState(
    initialCat === 'Baby / Gia đình' ? initialBabyParts.parentName : ''
  );
  const activeCatMeta =
    SERVICE_CATEGORY_OPTIONS.find((c) => c.value === serviceCategory) ||
    SERVICE_CATEGORY_OPTIONS[0];
  const [sdt, setSdt] = useState(
    formatPhoneVN(initialShow?.sdt || prefillData?.sdt || '')
  );
  const [trangThai, setTrangThai] = useState<ShowStatus>(
    initialShow?.trangThai || prefillData?.trangThai || 'Đã cọc'
  );
  const [selectedTopPkg, setSelectedTopPkg] = useState<string>(initialWeddingPkgName);
  const [tongTien, setTongTien] = useState<number>(
    initialShow?.tongTien ?? prefillData?.tongTien ?? 0
  );
  const [daThanhToan, setDaThanhToan] = useState<number>(
    initialShow?.daThanhToan ?? prefillData?.daThanhToan ?? 0
  );
  const [autoLogDeposit, setAutoLogDeposit] = useState<boolean>(!initialShow);
  const [sanPham, setSanPham] = useState(
    initialShow?.sanPham ?? prefillData?.sanPham ?? ''
  );
  const [ghiChu, setGhiChu] = useState(initialShow?.ghiChu || prefillData?.ghiChu || '');

  const defaultSelfCrewName = (settings.brandName || '').trim() || 'Tự chụp/quay';
  const initialSubDay = initialShow?.mode === 'subcontract' ? initialShow.lichChiTiet?.[0] : undefined;
  const existingSubCast =
    initialShow?.mode === 'subcontract'
      ? Math.max(0, Number(initialSubDay?.chiTho ?? initialShow.tongChiTho ?? 0) || 0)
      : 0;
  const existingSubDaChiTho = Boolean(initialSubDay?.daChiTho);

  // Subcontract fields
  const [subDate, setSubDate] = useState(
    initialShow?.ngayChup || prefillData?.ngayChup || today
  );
  const [subStart, setSubStart] = useState(
    initialShow?.gioBatDau || prefillData?.gioBatDau || '06:30'
  );
  const [subEnd, setSubEnd] = useState(
    initialShow?.gioKetThuc || prefillData?.gioKetThuc || '13:00'
  );
  const [subType, setSubType] = useState(
    initialShow?.goiChup || prefillData?.goiChup || ''
  );
  const [subLocation, setSubLocation] = useState(
    initialSubDay?.diaDiem || initialShow?.diaDiem || prefillData?.diaDiem || ''
  );
  const [subLinkMap, setSubLinkMap] = useState(
    initialSubDay?.linkMap || initialShow?.linkMap || prefillData?.linkMap || ''
  );
  const [subSelfWork, setSubSelfWork] = useState<boolean>(
    initialShow?.mode === 'subcontract' ? existingSubCast <= 0 : true
  );
  const [subCrew, setSubCrew] = useState(() => {
    const existingCrew = initialShow?.thoChup || prefillData?.thoChup || '';
    if (existingCrew) return existingCrew;
    if (!initialShow || (initialShow.mode === 'subcontract' && existingSubCast <= 0)) {
      return defaultSelfCrewName;
    }
    return '';
  });
  const [subCastCost, setSubCastCost] = useState<number>(existingSubCast);

  // Wedding multi-day schedule
  const [days, setDays] = useState<ShowDay[]>(() => {
    if (initialShow?.lichChiTiet?.length) {
      return initialShow.lichChiTiet.map((d) => ({ ...d }));
    }
    return [
      {
        ngay: prefillData?.ngayChup || today,
        tu: prefillData?.gioBatDau || '06:30',
        den: prefillData?.gioKetThuc || '13:00',
        noiDung: '',
        diaDiem: prefillData?.diaDiem || '',
        linkMap: prefillData?.linkMap || '',
        goiChup: initialWeddingPkgName,
        thoChup: prefillData?.thoChup || '',
        chiTho: 0,
        daChiTho: false,
      },
    ];
  });

  // Track which day rows are explicitly in custom text input mode
  const [customDayModes, setCustomDayModes] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    if (initialShow?.lichChiTiet?.length) {
      initialShow.lichChiTiet.forEach((d, idx) => {
        if (d.goiChup && !packages.some((p) => p.tenGoi === d.goiChup)) {
          initial[idx] = true;
        }
      });
    } else if (
      initialWeddingPkgName &&
      !packages.some((p) => p.tenGoi === initialWeddingPkgName)
    ) {
      initial[0] = true;
    }
    return initial;
  });

  // Smart parser box
  const [rawMsg, setRawMsg] = useState('');
  const [aiLockNoticeOpen, setAiLockNoticeOpen] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const syncPresetPackageTotalsAndBenefits = (
    nextDays: ShowDay[],
    overrideTotal?: number,
    forceUpdateTotal = false
  ) => {
    const combinedBenefits = buildCombinedSanPham(nextDays, packages);
    const totalFromDays = sumDayPrices(nextDays);
    if (combinedBenefits) {
      setSanPham(combinedBenefits);
    }
    if (overrideTotal !== undefined && overrideTotal > 0) {
      setTongTien(overrideTotal);
    } else if (forceUpdateTotal || totalFromDays > 0) {
      setTongTien(totalFromDays);
    }
  };

  // Picking a preset from "Chọn nhanh từ bảng giá" (Wedding mode)
  const handleQuickSelectTopPackage = (pkgName: string) => {
    if (!pkgName) return;
    const prevTop = selectedTopPkg;
    const foundPkg = packages.find((p) => p.tenGoi === pkgName);
    setSelectedTopPkg(pkgName);
    const nextCustomModes = { ...customDayModes };
    const nextDays = days.map((d, idx) => {
      if (idx === 0 || !d.goiChup.trim() || d.goiChup === prevTop) {
        nextCustomModes[idx] = false;
        return {
          ...d,
          goiChup: pkgName,
          price: foundPkg ? foundPkg.giaMacDinh : d.price,
        };
      }
      return d;
    });
    setCustomDayModes(nextCustomModes);
    setDays(nextDays);
    syncPresetPackageTotalsAndBenefits(nextDays, undefined, Boolean(foundPkg));
  };

  // Free typing in "Tên gói chụp / Dịch vụ" (Wedding mode)
  // Syncs down to days without a distinct custom package, NEVER overwrites price or benefits
  const handleCustomTopPackageInput = (text: string) => {
    const prevTop = selectedTopPkg;
    setSelectedTopPkg(text);
    const isPresetMatch = packages.some((p) => p.tenGoi === text);
    const nextCustomModes = { ...customDayModes };
    const nextDays = days.map((d, idx) => {
      if (idx === 0 || !d.goiChup.trim() || d.goiChup === prevTop) {
        nextCustomModes[idx] = Boolean(text.trim()) && !isPresetMatch;
        return { ...d, goiChup: text };
      }
      return d;
    });
    setCustomDayModes(nextCustomModes);
    setDays(nextDays);
  };

  const handleParseMessage = () => {
    if (!canUseAiParser) {
      setAiLockNoticeOpen(true);
      return;
    }
    const parsed = parseBookingMessage(rawMsg, packages);
    if (mode === 'wedding' && serviceCategory === 'Baby / Gia đình') {
      if (parsed.babyName) {
        setBabyName(parsed.babyName);
      } else if (parsed.tenKhach) {
        setBabyName(parsed.tenKhach);
      }
      if (parsed.parentName) {
        setParentName(parsed.parentName);
      }
    } else if (parsed.tenKhach) {
      setTenKhach(parsed.tenKhach);
    }
    if (parsed.sdt) setSdt(formatPhoneVN(parsed.sdt));
    if (parsed.daThanhToan !== undefined) setDaThanhToan(parsed.daThanhToan);
    if (parsed.ghiChu) setGhiChu(parsed.ghiChu);

    if (mode === 'subcontract') {
      if (parsed.ngayChup) setSubDate(parsed.ngayChup);
      if (parsed.gioBatDau) setSubStart(parsed.gioBatDau);
      if (parsed.gioKetThuc) setSubEnd(parsed.gioKetThuc);
      if (parsed.diaDiem) setSubLocation(parsed.diaDiem);
      if (parsed.linkMap) setSubLinkMap(parsed.linkMap);
      if (parsed.goiChup) setSubType(parsed.goiChup);
      if (parsed.tongTien !== undefined) setTongTien(parsed.tongTien);
    } else {
      const nextDays = days.length
        ? days.map((d) => ({ ...d }))
        : [
            {
              ngay: prefillData?.ngayChup || today,
              tu: '06:30',
              den: '13:00',
              noiDung: '',
              diaDiem: '',
              linkMap: '',
              goiChup: '',
              thoChup: '',
              chiTho: 0,
              daChiTho: false,
            },
          ];

      if (parsed.ngayChup) nextDays[0].ngay = parsed.ngayChup;
      if (parsed.gioBatDau) nextDays[0].tu = parsed.gioBatDau;
      if (parsed.gioKetThuc) nextDays[0].den = parsed.gioKetThuc;
      if (parsed.diaDiem) nextDays[0].diaDiem = parsed.diaDiem;
      if (parsed.linkMap) nextDays[0].linkMap = parsed.linkMap;

      if (parsed.goiChup) {
        const matchedPkg = packages.find((p) => p.tenGoi === parsed.goiChup);
        nextDays[0].goiChup = parsed.goiChup;
        setSelectedTopPkg(parsed.goiChup);
        setCustomDayModes((prev) => ({ ...prev, 0: !matchedPkg }));
        if (matchedPkg) {
          nextDays[0].price = matchedPkg.giaMacDinh;
          setDays(nextDays);
          syncPresetPackageTotalsAndBenefits(nextDays, parsed.tongTien, true);
        } else {
          setDays(nextDays);
          if (parsed.tongTien !== undefined) {
            setTongTien(parsed.tongTien);
          }
        }
      } else {
        setDays(nextDays);
        if (parsed.tongTien !== undefined) {
          setTongTien(parsed.tongTien);
        }
      }
    }
    setCopiedFeedback('Đã tự động tách dữ liệu vào biểu mẫu!');
    window.setTimeout(() => setCopiedFeedback(null), 2500);
  };

  const handleCopyCoupleTemplate = async () => {
    const text = initialShow
      ? buildCoupleConfirmText(initialShow, settings, packages)
      : buildServiceBookingTemplate(
          settings.brandName || 'Studio',
          mode,
          serviceCategory
        );
    const feedback =
      mode === 'subcontract'
        ? 'Đã copy mẫu gửi chủ show!'
        : serviceCategory === 'Baby / Gia đình'
        ? 'Đã copy mẫu gửi ba mẹ bé!'
        : serviceCategory === 'Makeup'
        ? 'Đã copy mẫu gửi khách Makeup!'
        : serviceCategory === 'Couple / Chụp lẻ'
        ? 'Đã copy mẫu gửi khách!'
        : 'Đã copy mẫu gửi dâu rể!';
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFeedback(feedback);
      window.setTimeout(() => setCopiedFeedback(null), 2500);
    } catch {
      setCopiedFeedback('Không thể copy tự động trên trình duyệt này.');
    }
  };

  const updateDay = (idx: number, patch: Partial<ShowDay>) => {
    const nextDays = days.map((d, i) => (i === idx ? { ...d, ...patch } : d));
    setDays(nextDays);
  };

  const handleDayPriceChange = (idx: number, price: number) => {
    const nextDays = days.map((d, i) => (i === idx ? { ...d, price } : d));
    setDays(nextDays);
    setTongTien(sumDayPrices(nextDays));
  };

  const handleDayPackageSelect = (idx: number, value: string) => {
    if (value === CUSTOM_PKG_OPTION) {
      setCustomDayModes((prev) => ({ ...prev, [idx]: true }));
      return;
    }
    setCustomDayModes((prev) => ({ ...prev, [idx]: false }));
    const foundPkg = value ? packages.find((p) => p.tenGoi === value) : undefined;
    const hadPrice = (Number(days[idx]?.price) || 0) > 0;
    const nextDays = days.map((d, i) =>
      i === idx
        ? {
            ...d,
            goiChup: value,
            price: foundPkg ? foundPkg.giaMacDinh : value === '' ? 0 : d.price,
          }
        : d
    );
    setDays(nextDays);
    if (idx === 0) setSelectedTopPkg(value);

    const combinedBenefits = buildCombinedSanPham(nextDays, packages);
    if (combinedBenefits) {
      setSanPham(combinedBenefits);
    }
    if (foundPkg || hadPrice || hasAnyDayPrice(nextDays)) {
      setTongTien(sumDayPrices(nextDays));
    }
  };

  const handleDayPackageCustomInput = (idx: number, text: string) => {
    const nextDays = days.map((d, i) => (i === idx ? { ...d, goiChup: text } : d));
    setDays(nextDays);
    if (idx === 0) setSelectedTopPkg(text);
  };

  const addDay = () => {
    const last = days[days.length - 1];
    const lastDate = last?.ngay ? new Date(`${last.ngay}T12:00:00`) : new Date();
    lastDate.setDate(lastDate.getDate() + 1);
    const nextIso = `${lastDate.getFullYear()}-${String(lastDate.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(lastDate.getDate()).padStart(2, '0')}`;
    const nextPkg = last?.goiChup || selectedTopPkg || '';
    const matchedPkg = packages.find((p) => p.tenGoi === nextPkg);
    const nextIdx = days.length;
    const newDay: ShowDay = {
      ngay: nextIso,
      tu: '06:30',
      den: '13:00',
      noiDung: '',
      diaDiem: last?.diaDiem || '',
      linkMap: last?.linkMap || '',
      goiChup: nextPkg,
      thoChup: last?.thoChup || '',
      chiTho: 0,
      daChiTho: false,
    };
    if (matchedPkg) {
      newDay.price = matchedPkg.giaMacDinh;
    }
    const nextDays: ShowDay[] = [...days, newDay];
    if (nextPkg && !matchedPkg) {
      setCustomDayModes((prev) => ({ ...prev, [nextIdx]: true }));
    }
    setDays(nextDays);
    if (hasAnyPresetPackage(nextDays, packages)) {
      const combinedBenefits = buildCombinedSanPham(nextDays, packages);
      if (combinedBenefits) setSanPham(combinedBenefits);
    }
    if (matchedPkg || hasAnyDayPrice(nextDays)) {
      setTongTien(sumDayPrices(nextDays));
    }
  };

  const removeDay = (idx: number) => {
    if (days.length <= 1) return;
    const removedHadPrice = (Number(days[idx]?.price) || 0) > 0;
    const nextDays = days.filter((_, i) => i !== idx);
    const reindexedModes: Record<number, boolean> = {};
    nextDays.forEach((_, newIdx) => {
      const oldIdx = newIdx >= idx ? newIdx + 1 : newIdx;
      if (customDayModes[oldIdx]) reindexedModes[newIdx] = true;
    });
    setCustomDayModes(reindexedModes);
    setDays(nextDays);
    if (nextDays[0]) setSelectedTopPkg(nextDays[0].goiChup);
    if (removedHadPrice || hasAnyDayPrice(nextDays)) {
      setTongTien(sumDayPrices(nextDays));
    }
    if (hasAnyPresetPackage(nextDays, packages)) {
      const combinedBenefits = buildCombinedSanPham(nextDays, packages);
      if (combinedBenefits) setSanPham(combinedBenefits);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (mode === 'subcontract') {
      if (!tenKhach.trim()) {
        setErrorMsg('Vui lòng nhập Tên Studio / Chủ show.');
        return;
      }
    } else if (serviceCategory === 'Baby / Gia đình') {
      if (!babyName.trim()) {
        setErrorMsg('Vui lòng nhập Tên bé.');
        return;
      }
    } else if (!tenKhach.trim()) {
      setErrorMsg(
        serviceCategory === 'Cưới'
          ? 'Vui lòng nhập Tên Dâu & Rể.'
          : 'Vui lòng nhập Tên khách hàng.'
      );
      return;
    }

    setSaving(true);
    try {
      if (mode === 'subcontract') {
        const effectiveCastCost = subSelfWork ? 0 : Math.max(0, Number(subCastCost) || 0);
        const finalCrew = subCrew.trim() || (subSelfWork ? defaultSelfCrewName : '');
        const cleanLocation = subLocation.trim();
        const cleanLinkMap = subLinkMap.trim();
        const singleDay: ShowDay = {
          ngay: subDate || today,
          tu: subStart || '06:30',
          den: subEnd || '13:00',
          noiDung: 'Show gia công',
          diaDiem: cleanLocation,
          linkMap: cleanLinkMap,
          goiChup: subType.trim(),
          thoChup: finalCrew,
          chiTho: effectiveCastCost,
          daChiTho: effectiveCastCost > 0 ? existingSubDaChiTho : false,
        };
        await onSave({
          id: initialShow?.id,
          mode: 'subcontract',
          tenKhach: tenKhach.trim(),
          sdt: sdt.trim(),
          ngayChup: singleDay.ngay,
          gioBatDau: singleDay.tu,
          gioKetThuc: singleDay.den,
          diaDiem: cleanLocation,
          linkMap: cleanLinkMap,
          goiChup: singleDay.goiChup,
          tongTien: Number(tongTien) || 0,
          daThanhToan: Number(daThanhToan) || 0,
          trangThai,
          ghiChu: ghiChu.trim(),
          eventId: initialShow?.eventId || prefillData?.eventId || '',
          thoChup: finalCrew,
          sanPham: '',
          lichChiTiet: [singleDay],
          autoLogDeposit,
        });
      } else {
        if (!days.length || !days[0].ngay) {
          setErrorMsg('Vui lòng chọn ít nhất một ngày chụp.');
          setSaving(false);
          return;
        }
        const effectiveCustomerName =
          serviceCategory === 'Baby / Gia đình'
            ? formatBabyDisplayName(babyName, parentName)
            : tenKhach.trim();
        await onSave({
          id: initialShow?.id,
          mode: 'wedding',
          serviceCategory,
          tenKhach: effectiveCustomerName,
          babyName: serviceCategory === 'Baby / Gia đình' ? babyName.trim() : '',
          parentName: serviceCategory === 'Baby / Gia đình' ? parentName.trim() : '',
          sdt: sdt.trim(),
          ngayChup: days[0].ngay,
          gioBatDau: days[0].tu,
          gioKetThuc: days[0].den,
          diaDiem: days[0].diaDiem,
          linkMap: days[0].linkMap,
          goiChup: days[0].goiChup,
          tongTien: Number(tongTien) || 0,
          daThanhToan: Number(daThanhToan) || 0,
          trangThai,
          ghiChu: ghiChu.trim(),
          eventId: initialShow?.eventId || prefillData?.eventId || '',
          thoChup: days[0].thoChup,
          sanPham: sanPham.trim(),
          lichChiTiet: days,
          autoLogDeposit,
        });
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể lưu show. Vui lòng thử lại.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#002B3A]/60 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-4xl bg-white border border-[#DCE5EA] rounded-2xl overflow-hidden my-4 shadow-2xl">
        <div className="px-5 py-4 border-b border-white/15 bg-gradient-to-r from-[#00445B] to-[#005570] text-white flex items-center justify-between gap-4 sticky top-0 z-10">
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold text-white">
              {initialShow ? `Cập nhật Show · ${initialShow.id}` : 'Nhận Show Mới'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-white/80 hover:bg-white/15"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-6">
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 bg-[#E7EFF3] rounded-xl">
              <button
                type="button"
                onClick={() => setMode('wedding')}
                className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'wedding'
                    ? 'bg-white text-[#00445B] shadow-sm'
                    : 'text-slate-600 hover:text-[#00445B]'
                }`}
              >
                Nhận show khách
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('subcontract');
                  if (subSelfWork && !subCrew.trim()) {
                    setSubCrew(defaultSelfCrewName);
                  }
                }}
                className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'subcontract'
                    ? 'bg-white text-[#00445B] shadow-sm'
                    : 'text-slate-600 hover:text-[#00445B]'
                }`}
              >
                Nhận show gia công / Studio
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyCoupleTemplate}
              className="min-h-[38px] px-3.5 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-xs font-semibold text-[#005570] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>
                {mode === 'subcontract'
                  ? 'Copy mẫu gửi chủ show'
                  : activeCatMeta.copyTemplateLabel}
              </span>
            </button>
          </div>

          {copiedFeedback && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
              {copiedFeedback}
            </div>
          )}

          {/* Smart Booking Message Parser Box */}
          <div className="rounded-xl bg-[#F4F7F9] border border-[#DCE5EA] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#00445B] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#B38322]" />
                Dán tin nhắn chốt lịch (tự động tách dữ liệu)
              </label>
              <button
                type="button"
                onClick={handleParseMessage}
                disabled={canUseAiParser && !rawMsg.trim()}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 transition-colors ${
                  canUseAiParser
                    ? 'bg-[#005570] text-white hover:bg-[#00445B]'
                    : 'bg-slate-200/90 text-slate-700 hover:bg-amber-100 hover:text-amber-900 border border-slate-300'
                }`}
              >
                {!canUseAiParser && <Lock className="w-3 h-3 text-amber-700" />}
                <span>Tách dữ liệu tự động</span>
              </button>
            </div>
            {aiLockNoticeOpen && !canUseAiParser && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>Tính năng dành cho Gói 1 Tháng trở lên</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequireUpgrade?.(
                      'Tính năng Tách tin nhắn chốt lịch tự động (AI) dành cho Gói 1 Tháng trở lên.',
                      'monthly'
                    );
                  }}
                  className="min-h-[28px] px-3 rounded-md bg-[#005570] hover:bg-[#00445B] text-white text-[11px] font-bold whitespace-nowrap"
                >
                  Nâng cấp ngay
                </button>
              </div>
            )}
            <textarea
              rows={3}
              value={rawMsg}
              onChange={(e) => setRawMsg(e.target.value)}
              placeholder={
                mode === 'subcontract'
                  ? 'Dán tin nhắn Zalo/Facebook của Studio hoặc chủ show kêu đi chụp (tên chủ show, ngày giờ, địa điểm, giá công nhận về)...'
                  : activeCatMeta.aiPlaceholder
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
            />
          </div>

          {mode === 'subcontract' ? (
            /* ==================== SUBCONTRACT INCOME MODE ==================== */
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    1. Tên Studio / Chủ show *
                  </label>
                  <input
                    type="text"
                    value={tenKhach}
                    onChange={(e) => setTenKhach(e.target.value)}
                    placeholder="Ví dụ: Studio Minh Anh"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    2. Thời gian (Ngày & Giờ) *
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="date"
                      value={subDate}
                      onChange={(e) => setSubDate(e.target.value)}
                      className="min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs font-mono-num focus:outline-none focus:border-slate-900"
                    />
                    <input
                      type="time"
                      value={subStart}
                      onChange={(e) => setSubStart(e.target.value)}
                      className="min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs font-mono-num focus:outline-none focus:border-slate-900"
                    />
                    <input
                      type="time"
                      value={subEnd}
                      onChange={(e) => setSubEnd(e.target.value)}
                      className="min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs font-mono-num focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2 space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    3. Tên gói chụp / Dịch vụ (tự nhập hoặc chọn nhanh từ bảng giá)
                  </label>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={subType}
                      onChange={(e) => setSubType(e.target.value)}
                      placeholder="Tự nhập tên gói hoặc chọn nhanh từ bảng giá bên cạnh..."
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#005570]"
                    />
                    <select
                      value={packages.some((p) => p.tenGoi === subType) ? subType : ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        const found = packages.find((p) => p.tenGoi === val);
                        setSubType(val);
                        if (found) setTongTien(found.giaMacDinh);
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:outline-none focus:border-[#005570]"
                    >
                      <option value="">-- Tự nhập / Chọn từ bảng giá --</option>
                      {packages.map((pkg) => (
                        <option key={pkg.id} value={pkg.tenGoi}>
                          {pkg.tenGoi} ({formatVN(pkg.giaMacDinh)}đ)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Địa điểm chụp / quay
                  </label>
                  <input
                    type="text"
                    value={subLocation}
                    onChange={(e) => setSubLocation(e.target.value)}
                    placeholder="Tên nhà hàng, địa chỉ nhà dâu rể..."
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#005570]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Link Google Maps (tuỳ chọn)
                  </label>
                  <input
                    type="url"
                    value={subLinkMap}
                    onChange={(e) => setSubLinkMap(e.target.value)}
                    placeholder="https://maps.google.com/..."
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#005570]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    4. Giá nhận show / Tiền công nhận về (VNĐ) *
                  </label>
                  <MoneyInput
                    value={tongTien}
                    onChange={setTongTien}
                    placeholder="0"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-emerald-300 bg-emerald-50/30 text-sm font-mono-num font-semibold text-emerald-900 focus:outline-none focus:border-emerald-600"
                  />
                  <p className="text-[11px] font-medium text-emerald-700">
                    Khoản THU từ Studio / Chủ show thuê mình (tính vào Sổ Thu)
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Trạng thái &amp; Đã nhận thanh toán
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={trangThai}
                      onChange={(e) => setTrangThai(e.target.value as ShowStatus)}
                      className="min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-slate-900"
                    >
                      <option value="Đã cọc">Đã nhận / Cọc</option>
                      <option value="Đã chụp">Đã chụp</option>
                      <option value="Đã giao file (Chưa tất toán)">Đã giao file (Chưa tất toán)</option>
                      <option value="Hoàn tất">Hoàn tất</option>
                      <option value="Hủy">Hủy</option>
                    </select>
                    <MoneyInput
                      value={daThanhToan}
                      onChange={setDaThanhToan}
                      placeholder="Đã nhận"
                      className="min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs font-mono-num focus:outline-none focus:border-slate-900"
                    />
                  </div>
                  {!initialShow && (
                    <label className="flex items-start gap-2 pt-0.5 text-[11px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoLogDeposit}
                        onChange={(e) => setAutoLogDeposit(e.target.checked)}
                        className="mt-0.5 accent-emerald-600"
                      />
                      <span>
                        Tự động ghi khoản đã nhận vào <strong>Sổ Thu</strong> (Tiền show gia công)
                      </span>
                    </label>
                  )}
                </div>

                <div className="sm:col-span-2 rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-800">
                      5. Thợ chụp / Ekip thực hiện
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={subSelfWork}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setSubSelfWork(checked);
                          if (checked) {
                            if (!subCrew.trim()) setSubCrew(defaultSelfCrewName);
                            setSubCastCost(0);
                          }
                        }}
                        className="w-4 h-4 accent-emerald-600 rounded"
                      />
                      <span>Tự mình trực tiếp đi làm (Không phát sinh chi thợ)</span>
                    </label>
                  </div>

                  <div className={`grid gap-3 ${subSelfWork ? 'grid-cols-1' : 'sm:grid-cols-2'}`}>
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={subCrew}
                        onChange={(e) => setSubCrew(e.target.value)}
                        placeholder={
                          subSelfWork
                            ? defaultSelfCrewName
                            : 'Tên thợ phụ / ekip thực hiện'
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-[#005570]"
                      />
                      {subSelfWork && (
                        <p className="text-[11px] text-slate-500">
                          Không phát sinh chi thợ — toàn bộ tiền công được ghi nhận là khoản Thu và không cộng vào Cast dự kiến.
                        </p>
                      )}
                    </div>

                    {!subSelfWork && (
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-amber-800">
                          Chi thợ phụ dự kiến (VNĐ)
                        </label>
                        <MoneyInput
                          value={subCastCost}
                          onChange={setSubCastCost}
                          placeholder="0"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-amber-300 bg-white text-sm font-mono-num focus:outline-none focus:border-amber-600"
                        />
                        <p className="text-[11px] text-amber-700">
                          Chỉ phần chi thợ phụ này mới tính vào Cast dự kiến / Sổ Chi.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Ghi chú thêm (nếu có)
                </label>
                <input
                  type="text"
                  value={ghiChu}
                  onChange={(e) => setGhiChu(e.target.value)}
                  placeholder="Thời gian tập trung, yêu cầu file giao cho chủ show..."
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>
          ) : (
            /* ==================== WEDDING MULTI-DAY MODE ==================== */
            <div className="space-y-5">
              {(() => {
                const isCategoryUnlocked = (catVal: ServiceCategory): boolean => {
                  if (maxServiceCategories >= 4) return true;
                  if (
                    initialShow &&
                    initialShow.mode !== 'subcontract' &&
                    normalizeServiceCategory(initialShow.serviceCategory) === catVal
                  ) {
                    return true;
                  }
                  return selectedServiceCategories.includes(catVal);
                };
                const hasOpenSlot = selectedServiceCategories.length < maxServiceCategories;
                const applyCategorySwitch = (nextCat: ServiceCategory) => {
                  if (nextCat === 'Baby / Gia đình' && serviceCategory !== 'Baby / Gia đình') {
                    if (!babyName.trim() && tenKhach.trim()) {
                      setBabyName(tenKhach.trim());
                    }
                  } else if (
                    nextCat !== 'Baby / Gia đình' &&
                    serviceCategory === 'Baby / Gia đình'
                  ) {
                    if (!tenKhach.trim() && babyName.trim()) {
                      setTenKhach(babyName.trim());
                    }
                  }
                  setServiceCategory(nextCat);
                  setCategoryLockNotice(false);
                };
                const handleConfirmAddCategory = async () => {
                  if (!pendingAddCategory) return;
                  if (!onUpdateSelectedServiceCategories) {
                    applyCategorySwitch(pendingAddCategory);
                    setPendingAddCategory(null);
                    return;
                  }
                  setSavingCategorySlot(true);
                  try {
                    const nextList = Array.from(
                      new Set([...selectedServiceCategories, pendingAddCategory])
                    ).slice(0, maxServiceCategories);
                    await onUpdateSelectedServiceCategories(nextList);
                    applyCategorySwitch(pendingAddCategory);
                    setCopiedFeedback(
                      `Đã mở khóa lĩnh vực ${pendingAddCategory} (${nextList.length}/${maxServiceCategories})!`
                    );
                    window.setTimeout(() => setCopiedFeedback(null), 2500);
                    setPendingAddCategory(null);
                  } catch (err) {
                    setErrorMsg(
                      err instanceof Error
                        ? err.message
                        : 'Không thể lưu lựa chọn lĩnh vực. Vui lòng thử lại.'
                    );
                  } finally {
                    setSavingCategorySlot(false);
                  }
                };
                const pendingMeta = pendingAddCategory
                  ? SERVICE_CATEGORY_OPTIONS.find((c) => c.value === pendingAddCategory)
                  : null;

                return (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Phân loại dịch vụ
                      </label>
                      {maxServiceCategories < 4 && (
                        <span className="text-[11px] font-semibold text-[#005570]">
                          Đang mở: {Math.min(selectedServiceCategories.length, maxServiceCategories)}/4 lĩnh vực
                          {hasOpenSlot
                            ? ` (còn ${maxServiceCategories - selectedServiceCategories.length} lượt chọn)`
                            : ''}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {SERVICE_CATEGORY_OPTIONS.map((cat) => {
                        const active = serviceCategory === cat.value;
                        const unlocked = isCategoryUnlocked(cat.value);
                        const lockedFull = !unlocked && !hasOpenSlot;
                        const availableToPick = !unlocked && hasOpenSlot;

                        return (
                          <button
                            key={cat.value}
                            type="button"
                            onClick={() => {
                              if (unlocked) {
                                setPendingAddCategory(null);
                                applyCategorySwitch(cat.value);
                              } else if (hasOpenSlot) {
                                setCategoryLockNotice(false);
                                setPendingAddCategory(cat.value);
                              } else {
                                setPendingAddCategory(null);
                                setCategoryLockNotice(true);
                              }
                            }}
                            title={
                              lockedFull
                                ? maxServiceCategories === 2
                                  ? 'Gói 1 Tháng hỗ trợ tối đa 2/4 lĩnh vực — bấm để nâng cấp'
                                  : 'Gói Miễn phí hỗ trợ 1/4 lĩnh vực — bấm để nâng cấp'
                                : availableToPick
                                ? `Bấm để chọn thêm ${cat.label} vào Studio`
                                : undefined
                            }
                            className={`min-h-[36px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                              active
                                ? cat.activeClass
                                : unlocked
                                ? cat.inactiveClass
                                : availableToPick
                                ? `${cat.inactiveClass} border-dashed`
                                : 'bg-slate-100 border-slate-300 text-slate-500 opacity-80 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-900'
                            }`}
                          >
                            {lockedFull ? (
                              <Lock className="w-3 h-3 text-amber-700 shrink-0" />
                            ) : (
                              <span
                                aria-hidden="true"
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  active ? 'bg-white' : cat.dotClass
                                }`}
                              />
                            )}
                            <span>{cat.label}</span>
                            {availableToPick && (
                              <Plus className="w-3 h-3 shrink-0 opacity-75" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {pendingAddCategory && pendingMeta && (
                      <div className="rounded-xl border border-[#005570]/30 bg-[#F4F7F9] px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#0C2330]">
                        <p className="leading-relaxed flex-1 min-w-[200px]">
                          {maxServiceCategories === 2 ? (
                            selectedServiceCategories.length === 1 ? (
                              <>
                                Gói 1 Tháng cho phép chọn <strong>2/4 lĩnh vực</strong> hoạt động. Bạn muốn chọn thêm{' '}
                                <strong>{pendingMeta.label}</strong> làm lĩnh vực thứ 2 của Studio không?
                              </>
                            ) : (
                              <>
                                Gói 1 Tháng cho phép chọn <strong>2/4 lĩnh vực</strong> hoạt động. Bạn muốn chọn{' '}
                                <strong>{pendingMeta.label}</strong> làm lĩnh vực thứ 1 của Studio không?
                              </>
                            )
                          ) : (
                            <>
                              Gói Miễn phí cho phép chọn <strong>1/4 lĩnh vực</strong> chính. Bạn muốn chọn{' '}
                              <strong>{pendingMeta.label}</strong> làm lĩnh vực chính của Studio không?
                            </>
                          )}
                        </p>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={savingCategorySlot}
                            onClick={() => setPendingAddCategory(null)}
                            className="min-h-[32px] px-3 rounded-lg border border-slate-300 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50"
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            disabled={savingCategorySlot}
                            onClick={handleConfirmAddCategory}
                            className="min-h-[32px] px-3.5 rounded-lg bg-[#005570] hover:bg-[#00445B] text-white text-[11px] font-bold disabled:opacity-60"
                          >
                            {savingCategorySlot ? 'Đang lưu...' : 'Xác nhận chọn'}
                          </button>
                        </div>
                      </div>
                    )}

                    {categoryLockNotice && maxServiceCategories < 4 && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                        <span className="inline-flex items-start gap-2 font-medium leading-relaxed flex-1 min-w-[200px]">
                          <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                          <span>
                            {effectivePlan === 'monthly'
                              ? 'Gói 1 Tháng hỗ trợ tối đa 2/4 lĩnh vực. Nâng cấp lên Gói 1 Năm để mở khóa toàn bộ 4/4 lĩnh vực (Cưới · Makeup · Baby · Couple)!'
                              : 'Gói Miễn phí hỗ trợ 1/4 lĩnh vực chính. Nâng cấp lên Gói 1 Năm để mở khóa toàn bộ 4/4 lĩnh vực (Cưới · Makeup · Baby · Couple)!'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onRequireUpgrade?.(
                              effectivePlan === 'monthly'
                                ? 'Gói 1 Tháng hỗ trợ tối đa 2/4 lĩnh vực. Nâng cấp lên Gói 1 Năm để mở khóa toàn bộ 4/4 lĩnh vực (Cưới · Makeup · Baby · Couple)!'
                                : 'Gói Miễn phí hỗ trợ 1/4 lĩnh vực. Nâng cấp lên Gói 1 Tháng (2/4) hoặc Gói 1 Năm (Full 4/4 lĩnh vực)!',
                              'yearly'
                            );
                          }}
                          className="min-h-[32px] px-3.5 rounded-lg bg-[#005570] hover:bg-[#00445B] text-white text-[11px] font-bold whitespace-nowrap shrink-0"
                        >
                          Nâng cấp Gói 1 Năm ngay
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="grid sm:grid-cols-3 gap-4">
                {serviceCategory === 'Baby / Gia đình' ? (
                  <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        Tên bé *
                      </label>
                      <input
                        type="text"
                        value={babyName}
                        onChange={(e) => setBabyName(e.target.value)}
                        placeholder="Ví dụ: Bé Bơ (1 tuổi)"
                        className="w-full min-h-[42px] px-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED]/30 text-sm focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        Tên ba mẹ bé
                      </label>
                      <input
                        type="text"
                        value={parentName}
                        onChange={(e) => setParentName(e.target.value)}
                        placeholder="Ví dụ: Anh Minh & Chị Lan"
                        className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      {serviceCategory === 'Cưới' ? 'Tên Dâu & Rể *' : 'Tên khách hàng *'}
                    </label>
                    <input
                      type="text"
                      value={tenKhach}
                      onChange={(e) => setTenKhach(e.target.value)}
                      placeholder={
                        serviceCategory === 'Cưới'
                          ? 'Ví dụ: Minh Quân & Ngọc Hân'
                          : serviceCategory === 'Makeup'
                          ? 'Ví dụ: Chị Ngọc Hân'
                          : 'Ví dụ: Minh Quân & Ngọc Hân hoặc Chị Thanh Trúc'
                      }
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Số điện thoại
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={sdt}
                    onChange={(e) => setSdt(formatPhoneVN(e.target.value))}
                    placeholder="0941 833 599"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono-num focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Gói chụp chính (tự nhập thoải mái hoặc chọn nhanh từ bảng giá)
                </label>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={selectedTopPkg}
                    onChange={(e) => handleCustomTopPackageInput(e.target.value)}
                    placeholder="Tự nhập tên gói hoặc chọn nhanh từ bảng giá bên cạnh..."
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#005570]"
                  />
                  <select
                    value={packages.some((p) => p.tenGoi === selectedTopPkg) ? selectedTopPkg : ''}
                    onChange={(e) => handleQuickSelectTopPackage(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:outline-none focus:border-[#005570]"
                  >
                    <option value="">-- Tự nhập / Chọn từ bảng giá --</option>
                    {packages.map((pkg) => (
                      <option key={pkg.id} value={pkg.tenGoi}>
                        {pkg.tenGoi} ({formatVN(pkg.giaMacDinh)}đ)
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-[11px] text-slate-500">
                  Chọn từ bảng giá sẽ tự điền Tổng tiền &amp; Quyền lợi; tự gõ tên gói sẽ giữ nguyên số tiền và quyền lợi bạn nhập.
                </p>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Tổng giá trị hợp đồng (VNĐ)
                  </label>
                  <MoneyInput
                    value={tongTien}
                    onChange={setTongTien}
                    placeholder="0"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono-num focus:outline-none focus:border-slate-900"
                  />
                  <p className="text-[11px] text-slate-500">
                    Tự cộng từ Giá gói từng ngày — vẫn sửa tay được
                  </p>
                  {hasAnyDayPrice(days) && sumDayPrices(days) !== tongTien && (
                    <button
                      type="button"
                      onClick={() => setTongTien(sumDayPrices(days))}
                      className="text-[11px] font-semibold text-[#005570] hover:underline"
                    >
                      Tổng theo ngày: {formatVN(sumDayPrices(days))} đ (Lấy lại)
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Đã thanh toán / Tiền cọc (VNĐ)
                  </label>
                  <MoneyInput
                    value={daThanhToan}
                    onChange={setDaThanhToan}
                    placeholder="0"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono-num focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Trạng thái Show
                  </label>
                  <select
                    value={trangThai}
                    onChange={(e) => setTrangThai(e.target.value as ShowStatus)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:border-slate-900"
                  >
                    <option value="Đã cọc">Đã cọc</option>
                    <option value="Đã chụp">Đã chụp</option>
                    <option value="Đã giao file (Chưa tất toán)">Đã giao file (Chưa tất toán)</option>
                    <option value="Hoàn tất">Hoàn tất</option>
                    <option value="Hủy">Hủy</option>
                  </select>
                </div>
              </div>

              {!initialShow && (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoLogDeposit}
                    onChange={(e) => setAutoLogDeposit(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Tự động ghi khoản Thu tiền cọc vào Sổ Thu Chi (nếu đã cọc &gt; 0)</span>
                </label>
              )}

              {/* Multi-day Schedule List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm font-bold text-slate-900">
                    Lịch trình theo từng ngày ({days.length} ngày)
                  </h4>
                  <button
                    type="button"
                    onClick={addDay}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm ngày chụp</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {days.map((d, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Ngày {idx + 1}
                          {d.daChiTho ? ' · Đã chi cast thợ' : ''}
                        </span>
                        {days.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeDay(idx)}
                            className="text-xs text-red-600 hover:text-red-700 inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Xóa ngày</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Ngày chụp *
                          </label>
                          <input
                            type="date"
                            value={d.ngay}
                            onChange={(e) => updateDay(idx, { ngay: e.target.value })}
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Giờ bắt đầu
                          </label>
                          <input
                            type="time"
                            value={d.tu}
                            onChange={(e) => updateDay(idx, { tu: e.target.value })}
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Giờ kết thúc
                          </label>
                          <input
                            type="time"
                            value={d.den}
                            onChange={(e) => updateDay(idx, { den: e.target.value })}
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Nội dung buổi
                          </label>
                          <input
                            type="text"
                            value={d.noiDung}
                            onChange={(e) => updateDay(idx, { noiDung: e.target.value })}
                            placeholder={activeCatMeta.sessionPlaceholder}
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Địa điểm ngày {idx + 1}
                          </label>
                          <input
                            type="text"
                            value={d.diaDiem}
                            onChange={(e) => updateDay(idx, { diaDiem: e.target.value })}
                            placeholder="Số nhà, đường, nhà hàng..."
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Link Google Maps ngày {idx + 1}
                          </label>
                          <input
                            type="url"
                            value={d.linkMap}
                            onChange={(e) => updateDay(idx, { linkMap: e.target.value })}
                            placeholder="https://maps.app.goo.gl/..."
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Gói chụp ngày {idx + 1}
                          </label>
                          {(() => {
                            const isPreset = packages.some((p) => p.tenGoi === d.goiChup);
                            const isCustomInput =
                              Boolean(customDayModes[idx]) || (Boolean(d.goiChup) && !isPreset);
                            const selectVal = isCustomInput
                              ? CUSTOM_PKG_OPTION
                              : isPreset
                              ? d.goiChup
                              : '';
                            return (
                              <>
                                <select
                                  value={selectVal}
                                  onChange={(e) =>
                                    handleDayPackageSelect(idx, e.target.value)
                                  }
                                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                                >
                                  <option value={CUSTOM_PKG_OPTION}>
                                    ✏️ Tự nhập tên gói...
                                  </option>
                                  <option value="">-- Chưa chọn gói --</option>
                                  {packages.map((pkg) => (
                                    <option key={pkg.id} value={pkg.tenGoi}>
                                      {pkg.tenGoi} ({formatVN(pkg.giaMacDinh)}đ)
                                    </option>
                                  ))}
                                </select>
                                {isCustomInput && (
                                  <input
                                    type="text"
                                    value={d.goiChup}
                                    onChange={(e) =>
                                      handleDayPackageCustomInput(idx, e.target.value)
                                    }
                                    placeholder={`Nhập tên gói riêng ngày ${idx + 1}...`}
                                    className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#005570]/40 bg-white text-xs focus:outline-none focus:border-[#005570]"
                                  />
                                )}
                              </>
                            );
                          })()}
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Giá gói ngày {idx + 1} (VNĐ)
                          </label>
                          <MoneyInput
                            value={d.price || 0}
                            onChange={(val) => handleDayPriceChange(idx, val)}
                            placeholder="0"
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num text-[#00445B] font-semibold"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Thợ chụp / Ekip
                          </label>
                          <input
                            type="text"
                            value={d.thoChup}
                            onChange={(e) => updateDay(idx, { thoChup: e.target.value })}
                            placeholder="Tên thợ (cách nhau dấu phẩy)"
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Chi thợ dự kiến (chưa tính Thực chi)
                          </label>
                          <MoneyInput
                            value={d.chiTho}
                            onChange={(val) => updateDay(idx, { chiTho: val })}
                            placeholder="0"
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Sản phẩm / Quyền lợi bàn giao (hiển thị trên Phiếu A5)
                  </label>
                  <textarea
                    rows={4}
                    value={sanPham}
                    onChange={(e) => setSanPham(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs leading-relaxed focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    {serviceCategory === 'Cưới'
                      ? 'Ghi chú nội bộ / Yêu cầu riêng của Dâu Rể'
                      : serviceCategory === 'Baby / Gia đình'
                      ? 'Ghi chú nội bộ / Yêu cầu riêng của ba mẹ bé'
                      : 'Ghi chú nội bộ / Yêu cầu riêng của khách'}
                  </label>
                  <textarea
                    rows={4}
                    value={ghiChu}
                    onChange={(e) => setGhiChu(e.target.value)}
                    placeholder={
                      serviceCategory === 'Cưới'
                        ? 'Thời gian rước dâu, lưu ý trang phục, ghi chú giao ảnh...'
                        : serviceCategory === 'Baby / Gia đình'
                        ? 'Tuổi bé, concept chụp, lưu ý trang phục & giờ ngủ của bé...'
                        : serviceCategory === 'Makeup'
                        ? 'Tone trang điểm, kiểu tóc, số lượng mặt, lưu ý da khách...'
                        : 'Concept, trang phục, đạo cụ, yêu cầu chỉnh màu & giao ảnh...'
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs leading-relaxed focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-6 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-sm font-semibold disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : initialShow ? 'Cập nhật Show' : 'Lưu Show Mới'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==================== 2. COMPLETE SHOW MODAL ====================
interface CompleteShowModalProps {
  show: ShowRecord;
  onConfirm: (payload: {
    show: ShowRecord;
    ngayThanhToan: string;
    ghiChuThanhToan: string;
    tienDonate: number;
    ghiChuDonate: string;
    autoLogCrewPay: boolean;
    ngayChiTho: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const CompleteShowModal: React.FC<CompleteShowModalProps> = ({
  show,
  onConfirm,
  onClose,
}) => {
  const today = todayISO();
  const conLai = Math.max(0, (show.tongTien || 0) - (show.daThanhToan || 0));
  const unpaidCrewDays = show.lichChiTiet.filter((d) => d.chiTho > 0 && !d.daChiTho);
  const unpaidCrewTotal = unpaidCrewDays.reduce((s, d) => s + (d.chiTho || 0), 0);

  const [ngayThanhToan, setNgayThanhToan] = useState(today);
  const [ghiChuThanhToan, setGhiChuThanhToan] = useState(
    show.mode === 'subcontract'
      ? 'Hoàn tất show gia công - Nhận đủ tiền công còn lại'
      : 'Hoàn thành show - Nhận đủ phần còn lại'
  );
  const [tienDonate, setTienDonate] = useState(0);
  const [ghiChuDonate, setGhiChuDonate] = useState(
    show.mode === 'subcontract'
      ? 'Chủ show / Khách gửi thêm tip / cafe'
      : normalizeServiceCategory(show.serviceCategory) === 'Baby / Gia đình'
      ? 'Ba mẹ bé gửi thêm tip / cafe'
      : normalizeServiceCategory(show.serviceCategory) === 'Cưới'
      ? 'Dâu rể gửi lì xì / cafe'
      : 'Khách hàng gửi thêm tip / cafe'
  );
  const [autoLogCrewPay, setAutoLogCrewPay] = useState(unpaidCrewTotal > 0);
  const [ngayChiTho, setNgayChiTho] = useState(today);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onConfirm({
        show,
        ngayThanhToan,
        ghiChuThanhToan,
        tienDonate,
        ghiChuDonate,
        autoLogCrewPay,
        ngayChiTho,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">
              Hoàn tất & Tất toán Show
            </h3>
            <p className="text-xs text-slate-500">{show.tenKhach}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">
                {show.mode === 'subcontract' ? 'Tổng công nhận:' : 'Tổng hợp đồng:'}
              </span>
              <span className="font-mono-num font-bold text-slate-900">
                {formatVN(show.tongTien)} đ
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Đã thu trước đó:</span>
              <span className="font-mono-num font-semibold text-slate-700">
                {formatVN(show.daThanhToan)} đ
              </span>
            </div>
            <div className="flex justify-between pt-1 border-t border-slate-200">
              <span className="font-semibold text-slate-900">Số tiền tất toán tự động ghi Thu:</span>
              <span className="font-mono-num font-bold text-emerald-700">
                {formatVN(conLai)} đ
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Ngày tất toán</label>
              <input
                type="date"
                value={ngayThanhToan}
                onChange={(e) => setNgayThanhToan(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Tiền lì xì / Cafe thêm</label>
              <MoneyInput
                value={tienDonate}
                onChange={setTienDonate}
                placeholder="0"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono-num"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-700">Ghi chú tất toán</label>
            <input
              type="text"
              value={ghiChuThanhToan}
              onChange={(e) => setGhiChuThanhToan(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          {tienDonate > 0 && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Ghi chú lì xì / donate</label>
              <input
                type="text"
                value={ghiChuDonate}
                onChange={(e) => setGhiChuDonate(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          )}

          {unpaidCrewTotal > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
              <label className="flex items-start gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoLogCrewPay}
                  onChange={(e) => setAutoLogCrewPay(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  {show.mode === 'subcontract'
                    ? `Tự động ghi Sổ Chi thợ phụ (${formatVN(unpaidCrewTotal)} đ cho ${unpaidCrewDays.length} ngày) và đánh dấu Đã chi thợ`
                    : `Tự động ghi Sổ Chi cast thợ (${formatVN(unpaidCrewTotal)} đ cho ${unpaidCrewDays.length} ngày) và đánh dấu Đã chi thợ`}
                </span>
              </label>
              {autoLogCrewPay && (
                <div className="flex items-center gap-2 pl-5">
                  <span className="text-xs text-slate-600">Ngày chi thợ:</span>
                  <input
                    type="date"
                    value={ngayChiTho}
                    onChange={(e) => setNgayChiTho(e.target.value)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-amber-300 bg-white text-xs font-mono-num"
                  />
                </div>
              )}
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 rounded-xl bg-[#005570] text-white text-xs font-semibold hover:bg-[#00445B] disabled:opacity-60"
            >
              {saving ? 'Đang xử lý...' : 'Xác nhận Hoàn tất Show'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==================== 3. CREW DISPATCH MODAL ====================
interface CrewDispatchModalProps {
  show: ShowRecord;
  settings: StudioSettings;
  onClose: () => void;
}

export const CrewDispatchModal: React.FC<CrewDispatchModalProps> = ({
  show,
  settings,
  onClose,
}) => {
  const [dayFilter, setDayFilter] = useState<number | 'all'>('all');
  const [copied, setCopied] = useState(false);

  const messageText = buildCrewDispatchText(show, settings, dayFilter);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore error
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">
              Gửi thông tin Show cho thợ
            </h3>
            <p className="text-xs text-slate-500">{show.tenKhach}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setDayFilter('all')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                dayFilter === 'all'
                  ? 'bg-[#005570] text-white'
                  : 'bg-[#E7EFF3] text-[#00445B] hover:bg-[#DCE5EA]'
              }`}
            >
              Tất cả các ngày ({show.lichChiTiet.length})
            </button>
            {show.lichChiTiet.map((d, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setDayFilter(idx)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  dayFilter === idx
                    ? 'bg-[#005570] text-white'
                    : 'bg-[#E7EFF3] text-[#00445B] hover:bg-[#DCE5EA]'
                }`}
              >
                Ngày {idx + 1} ({formatDateVN(d.ngay)})
              </button>
            ))}
          </div>

          <textarea
            readOnly
            rows={11}
            value={messageText}
            className="w-full rounded-xl border border-[#DCE5EA] bg-[#F4F7F9] p-3.5 text-xs font-mono-num text-[#0C2330] leading-relaxed focus:outline-none"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-[#DCE5EA] text-xs font-medium text-slate-700 hover:bg-[#F4F7F9]"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[42px] px-5 rounded-xl bg-[#005570] text-white text-xs font-semibold hover:bg-[#00445B] inline-flex items-center gap-2"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Đã copy tin nhắn!' : 'Copy gửi Zalo cho thợ'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ==================== 4. A5 SLIP CANVAS MODAL ====================
interface A5SlipModalProps {
  show: ShowRecord;
  settings: StudioSettings;
  packages: PackageRecord[];
  hideWatermark?: boolean;
  onClose: () => void;
}

interface FallbackImagePreview {
  dataUrl: string;
  blobUrl: string;
  blob: Blob;
  fileName: string;
  mime: 'image/png' | 'image/jpeg';
  title: string;
}

export const A5SlipModal: React.FC<A5SlipModalProps> = ({
  show,
  settings,
  packages,
  hideWatermark = false,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const conLai = Math.max(0, (show.tongTien || 0) - (show.daThanhToan || 0));

  const [qrAmountMode, setQrAmountMode] = useState<'conlai' | 'coc' | 'tong' | 'custom'>('conlai');
  const [customAmount, setCustomAmount] = useState<number>(conLai);
  const [qrNote, setQrNote] = useState<string>(`${show.tenKhach} ${show.id}`.slice(0, 45));
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderAttempt, setRenderAttempt] = useState(0);
  const [exportingAction, setExportingAction] = useState<'copy' | 'png' | 'jpg' | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [fallbackPreview, setFallbackPreview] = useState<FallbackImagePreview | null>(null);
  const fallbackBlobUrlRef = useRef<string | null>(null);
  const statusTimerRef = useRef<number | null>(null);

  const isBusy = rendering || exportingAction !== null;

  const effectiveAmount =
    qrAmountMode === 'conlai'
      ? conLai
      : qrAmountMode === 'coc'
      ? show.daThanhToan
      : qrAmountMode === 'tong'
      ? show.tongTien
      : customAmount;

  const showStatusNotice = (msg: string, durationMs = 5000) => {
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    setCopyStatus(msg);
    statusTimerRef.current = window.setTimeout(() => {
      setCopyStatus(null);
      statusTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        window.clearTimeout(statusTimerRef.current);
      }
      if (fallbackBlobUrlRef.current) {
        const oldUrl = fallbackBlobUrlRef.current;
        window.setTimeout(() => URL.revokeObjectURL(oldUrl), 5000);
      }
    };
  }, []);

  const openFallbackLightbox = (
    dataUrl: string,
    blob: Blob,
    fileName: string,
    mime: 'image/png' | 'image/jpeg',
    title: string
  ) => {
    if (fallbackBlobUrlRef.current) {
      const oldUrl = fallbackBlobUrlRef.current;
      window.setTimeout(() => URL.revokeObjectURL(oldUrl), 5000);
    }
    const blobUrl = URL.createObjectURL(blob);
    fallbackBlobUrlRef.current = blobUrl;
    setFallbackPreview({ dataUrl, blobUrl, blob, fileName, mime, title });
  };

  const closeFallbackLightbox = () => {
    if (fallbackBlobUrlRef.current) {
      const oldUrl = fallbackBlobUrlRef.current;
      fallbackBlobUrlRef.current = null;
      window.setTimeout(() => URL.revokeObjectURL(oldUrl), 5000);
    }
    setFallbackPreview(null);
  };

  useEffect(() => {
    let active = true;
    const render = async () => {
      if (!canvasRef.current) return;
      setRendering(true);
      setRenderError(null);
      try {
        await renderA5SlipToCanvas(canvasRef.current, {
          show,
          settings,
          packages,
          qrAmount: effectiveAmount,
          qrNote,
          showWatermark: !hideWatermark,
        });
      } catch {
        if (active) {
          setRenderError('Không thể kết xuất ảnh Phiếu A5 lúc này. Vui lòng bấm Thử lại.');
        }
      } finally {
        if (active) setRendering(false);
      }
    };
    void render();
    return () => {
      active = false;
    };
  }, [show, settings, packages, effectiveAmount, qrNote, hideWatermark, renderAttempt]);

  const triggerDesktopDownload = (blob: Blob, fileName: string) => {
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = fileName;
    link.href = blobUrl;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  };

  const tryWebShareFile = async (
    blob: Blob,
    fileName: string,
    mime: 'image/png' | 'image/jpeg',
    title: string
  ): Promise<boolean> => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return false;
    }
    try {
      const file = new File([blob], fileName, { type: mime });
      if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
        return false;
      }
      await navigator.share({
        files: [file],
        title,
      });
      return true;
    } catch {
      return false;
    }
  };

  const exportSlipImage = async (
    action: 'copy' | 'png' | 'jpg',
    mime: 'image/png' | 'image/jpeg',
    ext: 'png' | 'jpg'
  ) => {
    if (!canvasRef.current || isBusy) return;
    setExportingAction(action);
    const fileName = `Phieu-Chot-Lich-${show.id}.${ext}`;
    const shareTitle = 'Phiếu Xác Nhận Chốt Lịch';
    const mobileOrPwa = isStandaloneOrMobile();

    try {
      const { blob, dataUrl } = await canvasToSafeImage(canvasRef.current, mime, 0.94);

      if (action === 'copy') {
        if (mobileOrPwa) {
          const shared = await tryWebShareFile(blob, fileName, mime, shareTitle);
          if (shared) {
            showStatusNotice('Đã mở bảng chia sẻ! Chọn Zalo hoặc Lưu hình ảnh để gửi ngay.');
          } else {
            openFallbackLightbox(dataUrl, blob, fileName, mime, shareTitle);
          }
          return;
        }

        // Desktop clipboard copy first
        if (
          typeof navigator !== 'undefined' &&
          navigator.clipboard &&
          typeof navigator.clipboard.write === 'function' &&
          typeof ClipboardItem !== 'undefined'
        ) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            showStatusNotice('Đã copy ảnh Phiếu A5! Mở Zalo và nhấn Ctrl+V / Dán để gửi ngay.');
            return;
          } catch {
            // Fall through to Web Share / Lightbox
          }
        }

        const shared = await tryWebShareFile(blob, fileName, mime, shareTitle);
        if (shared) {
          showStatusNotice('Đã mở bảng chia sẻ! Chọn Zalo hoặc Lưu hình ảnh.');
        } else {
          openFallbackLightbox(dataUrl, blob, fileName, mime, shareTitle);
          showStatusNotice('Trình duyệt chặn copy trực tiếp — bạn có thể lưu/sao chép ảnh trong khung xem trước.');
        }
        return;
      }

      // Download PNG / JPG
      if (mobileOrPwa) {
        const shared = await tryWebShareFile(blob, fileName, mime, fileName);
        if (shared) {
          showStatusNotice(`Đã mở bảng chia sẻ cho ${fileName}! Chọn "Lưu hình ảnh" hoặc Zalo.`);
        } else {
          openFallbackLightbox(dataUrl, blob, fileName, mime, shareTitle);
        }
        return;
      }

      triggerDesktopDownload(blob, fileName);
      showStatusNotice(`Đã tải xuống ảnh ${fileName}!`);
    } catch {
      // Last-resort safeguard: try direct dataURL -> Lightbox so button never stays silent
      try {
        const rawDataUrl =
          mime === 'image/jpeg'
            ? canvasRef.current.toDataURL('image/jpeg', 0.94)
            : canvasRef.current.toDataURL('image/png');
        const res = await fetch(rawDataUrl);
        const fallbackBlob = await res.blob();
        openFallbackLightbox(rawDataUrl, fallbackBlob, fileName, mime, shareTitle);
      } catch {
        showStatusNotice(
          'Không xuất được ảnh do lỗi bảo mật trình duyệt. Hãy bấm "Thử kết xuất lại" hoặc xóa logo ngoài rồi thử lại.',
          7000
        );
      }
    } finally {
      setExportingAction(null);
    }
  };

  const handleRetryShareFromLightbox = async () => {
    if (!fallbackPreview) return;
    const shared = await tryWebShareFile(
      fallbackPreview.blob,
      fallbackPreview.fileName,
      fallbackPreview.mime,
      fallbackPreview.title
    );
    if (shared) {
      showStatusNotice('Đã mở bảng chia sẻ của thiết bị!');
    }
  };

  const canTryShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-2xl overflow-hidden my-4">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">
              Phiếu Xác Nhận Chốt Lịch (Khổ A5 · VietQR)
            </h3>
            <p className="text-xs text-slate-500">
              Thương hiệu: {settings.brandName} · Khách: {show.tenKhach}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-800">Số tiền gắn vào mã VietQR</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'conlai' as const, label: `Còn lại (${formatVN(conLai)}đ)` },
                  { id: 'coc' as const, label: `Tiền cọc (${formatVN(show.daThanhToan)}đ)` },
                  { id: 'tong' as const, label: `Tổng HĐ (${formatVN(show.tongTien)}đ)` },
                  { id: 'custom' as const, label: 'Tự nhập số tiền' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setQrAmountMode(opt.id)}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium text-left transition-colors ${
                      qrAmountMode === opt.id
                        ? 'border-[#005570] bg-[#005570] text-white'
                        : 'border-[#DCE5EA] bg-white text-[#0C2330] hover:bg-[#F4F7F9]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {qrAmountMode === 'custom' && (
                <MoneyInput
                  value={customAmount}
                  onChange={setCustomAmount}
                  placeholder="0"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#DCE5EA] text-xs font-mono-num"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#00445B]">Nội dung chuyển khoản VietQR</label>
              <input
                type="text"
                value={qrNote}
                onChange={(e) => setQrNote(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#DCE5EA] text-xs"
              />
            </div>

            {!settings.accountNumber && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Bạn chưa cấu hình Số tài khoản ngân hàng trong mục <strong>Cài đặt Studio</strong> nên mã VietQR chưa hiển thị.
              </div>
            )}

            {renderError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 space-y-2">
                <p>{renderError}</p>
                <button
                  type="button"
                  onClick={() => setRenderAttempt((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 font-semibold text-red-800 underline"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Thử kết xuất lại
                </button>
              </div>
            )}

            {copyStatus && (
              <div className="rounded-xl border border-[#DCE5EA] bg-[#F4F7F9] p-3 text-xs text-[#0C2330] font-medium">
                {copyStatus}
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={() => void exportSlipImage('copy', 'image/png', 'png')}
                disabled={isBusy}
                className="w-full min-h-[44px] rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {exportingAction === 'copy' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tạo ảnh...</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy ảnh gửi Zalo</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void exportSlipImage('png', 'image/png', 'png')}
                disabled={isBusy}
                className="w-full min-h-[44px] rounded-xl border border-[#005570]/30 bg-[#F4F7F9] hover:bg-[#EAF2F5] text-[#00445B] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {exportingAction === 'png' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tạo ảnh...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Tải ảnh PNG (Khổ A5 sắc nét)</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void exportSlipImage('jpg', 'image/jpeg', 'jpg')}
                disabled={isBusy}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-[#005570] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {exportingAction === 'jpg' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tạo ảnh...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Tải ảnh JPG (Khổ A5)</span>
                  </>
                )}
              </button>
              {isStandaloneOrMobile() && (
                <p className="text-[11px] text-slate-500 text-center leading-relaxed pt-0.5">
                  Trên điện thoại / PWA: bấm tải hoặc gửi để mở bảng chia sẻ lưu vào Ảnh hoặc gửi thẳng Zalo.
                </p>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-slate-100 rounded-2xl p-4 flex flex-col items-center justify-center">
            {rendering && (
              <div className="text-xs text-slate-600 mb-2 inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#005570]" />
                <span>Đang kết xuất Phiếu A5 & mã VietQR...</span>
              </div>
            )}
            <canvas
              ref={canvasRef}
              className="w-full max-w-[420px] h-auto rounded-lg shadow-sm border border-slate-200 bg-white"
            />
          </div>
        </div>
      </div>

      {/* Guaranteed Fallback Lightbox for iOS/Android PWA when Web Share is unavailable or cancelled */}
      {fallbackPreview && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/90 overflow-y-auto p-3 sm:p-6 flex items-start justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="Xem trước ảnh Phiếu A5 để lưu hoặc chia sẻ"
        >
          <div className="w-full max-w-md bg-white rounded-2xl overflow-hidden shadow-2xl my-4">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-display font-bold text-sm text-slate-900 truncate">
                  Lưu / Chia sẻ Phiếu A5
                </h4>
                <p className="text-[11px] text-slate-500 truncate">
                  {fallbackPreview.fileName}
                </p>
              </div>
              <button
                type="button"
                onClick={closeFallbackLightbox}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="rounded-xl bg-[#ECFEFF] border border-[#A5F3FC] px-3 py-2.5 text-xs font-semibold text-[#00445B] text-center leading-relaxed">
                Nhấn giữ vào ảnh bên dưới rồi chọn &apos;Lưu vào Ảnh&apos; (hoặc Chia sẻ)
              </div>

              <div className="bg-slate-100 rounded-xl p-2 flex items-center justify-center border border-slate-200">
                <img
                  src={fallbackPreview.dataUrl}
                  alt="Phiếu Xác Nhận Chốt Lịch A5"
                  className="w-full h-auto rounded-lg bg-white select-auto"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 pt-1">
                {canTryShare && (
                  <button
                    type="button"
                    onClick={() => void handleRetryShareFromLightbox()}
                    className="w-full min-h-[42px] rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Chia sẻ lại / Lưu vào Ảnh</span>
                  </button>
                )}
                <a
                  href={fallbackPreview.blobUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE5EA] bg-[#F4F7F9] hover:bg-[#EAF2F5] text-[#00445B] text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Mở ảnh ở tab mới</span>
                </a>
                <button
                  type="button"
                  onClick={closeFallbackLightbox}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
