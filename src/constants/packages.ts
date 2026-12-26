import type { AppInfoConfig, BillingConfig, PricingConfig } from '../types';

export const APP_VERSION = 'v.01.13';

export const ADMIN_EMAIL = 'PhanHoangTrong1997@gmail.com';

export const DEFAULT_BRAND_NAME = 'PHANHOANGTRONG.wedding';

export const ADMIN_BANK_CONFIG: BillingConfig = {
  bankCode: 'MB',
  bankName: 'MB Bank (Ngân hàng Quân đội)',
  accountNumber: '0909000999',
  accountHolder: 'PHAN HOANG TRONG',
};

export const FREE_MONTHLY_SHOW_LIMIT = 5;

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  freeShowLimit: 5,
  monthlyPrice: 49000,
  monthlyDays: 30,
  monthlyOriginalPrice: 0,
  yearlyPrice: 390000,
  yearlyDays: 365,
  yearlyOriginalPrice: 0,
  lifetimePrice: 1200000,
  lifetimeOriginalPrice: 0,
};

export const DEFAULT_APP_INFO_CONFIG: AppInfoConfig = {
  latestVersion: APP_VERSION,
  changelog: '',
};

export const INCOME_CATEGORIES = [
  'Tiền show cưới',
  'Tiền dịch vụ Makeup',
  'Tiền chụp Baby / Gia đình',
  'Tiền chụp Couple / Chụp lẻ',
  'Tiền show gia công',
  'Tiền in hình / Album thêm',
  'Tiền lì xì / Cafe',
  'Thu nhập khác',
] as const;

export const EXPENSE_CATEGORIES = [
  'Tiền cast thợ',
  'Phát sinh thợ (xăng, ăn, giờ...)',
  'In album / Ảnh cổng',
  'Thiết bị & Bảo dưỡng',
  'Marketing / Quảng cáo',
  'Chi phí khác',
] as const;

export interface SubscriptionPlanOption {
  id: 'monthly' | 'yearly' | 'lifetime';
  name: string;
  subtitle: string;
  price: number;
  originalPrice?: number;
  durationDays?: number;
  durationLabel: string;
  features: string[];
  recommended?: boolean;
}

export function buildFreePlanInfo(pricing: PricingConfig) {
  const limit = Math.max(0, Math.round(Number(pricing.freeShowLimit) || 0));
  return {
    id: 'free' as const,
    name: 'Gói Miễn phí',
    price: 0,
    limit,
    subtitle: 'Dùng thử miễn phí lâu dài',
    durationLabel: '',
    features: [
      `Giới hạn ${limit} show/tháng · Dùng **1/4 lĩnh vực**`,
      'Lịch Show, Lịch Âm dương & Sổ Thu Chi cơ bản',
      'Phiếu xác nhận A5 (có dòng bản quyền nhỏ)',
    ],
  };
}

export function buildPlanOptions(pricing: PricingConfig): SubscriptionPlanOption[] {
  const monthlyPrice = Math.max(0, Math.round(Number(pricing.monthlyPrice) || 0));
  const monthlyDays = Math.max(1, Math.round(Number(pricing.monthlyDays) || 30));
  const monthlyOrig = Math.max(0, Math.round(Number(pricing.monthlyOriginalPrice) || 0));

  const yearlyPrice = Math.max(0, Math.round(Number(pricing.yearlyPrice) || 0));
  const yearlyDays = Math.max(1, Math.round(Number(pricing.yearlyDays) || 365));
  const yearlyOrig = Math.max(0, Math.round(Number(pricing.yearlyOriginalPrice) || 0));

  const lifetimePrice = Math.max(0, Math.round(Number(pricing.lifetimePrice) || 0));
  const lifetimeOrig = Math.max(0, Math.round(Number(pricing.lifetimeOriginalPrice) || 0));

  return [
    {
      id: 'monthly',
      name: 'Gói 1 Tháng',
      subtitle: `Linh hoạt theo mùa cưới · ${monthlyDays} ngày`,
      price: monthlyPrice,
      originalPrice: monthlyOrig > monthlyPrice ? monthlyOrig : undefined,
      durationDays: monthlyDays,
      durationLabel: '',
      features: [
        'Không giới hạn show · **Tự chọn 2/4 lĩnh vực** (Cưới, Makeup, Baby, Couple)',
        'Mở khóa **Tách tin nhắn chốt lịch AI** tự động',
        'Phiếu A5 kèm VietQR & Gửi lịch thợ 1 chạm',
      ],
    },
    {
      id: 'yearly',
      name: 'Gói 1 Năm',
      subtitle: `Tiết kiệm chi phí · ${yearlyDays} ngày`,
      price: yearlyPrice,
      originalPrice: yearlyOrig > yearlyPrice ? yearlyOrig : undefined,
      durationDays: yearlyDays,
      durationLabel: '',
      recommended: true,
      features: [
        'Đầy đủ Gói 1 Tháng + **Mở khóa Full 4/4 lĩnh vực** không giới hạn',
        'Tự động đồng bộ **Google Calendar** (nhắc 24h & 12h)',
        'Mở khóa **Biểu đồ phân tích Thu - Chi** chi tiết',
      ],
    },
    {
      id: 'lifetime',
      name: 'Gói Vĩnh Viễn',
      subtitle: 'Thanh toán 1 lần · Dùng trọn đời',
      price: lifetimePrice,
      originalPrice: lifetimeOrig > lifetimePrice ? lifetimeOrig : undefined,
      durationLabel: '',
      features: [
        '**Full 4/4 lĩnh vực** & toàn bộ tính năng Gói 1 Năm trọn đời',
        '**Xóa hoàn toàn dòng bản quyền** trên Phiếu A5 (100% thương hiệu riêng)',
        'Cập nhật tính năng mới miễn phí & hỗ trợ ưu tiên',
      ],
    },
  ];
}

export function formatCompactPriceK(amount: number): string {
  const num = Math.max(0, Math.round(Number(amount) || 0));
  if (num >= 1000) {
    const k = num / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${num}đ`;
}

export const FREE_PLAN_INFO = buildFreePlanInfo(DEFAULT_PRICING_CONFIG);

export const SUBSCRIPTION_PLANS: SubscriptionPlanOption[] =
  buildPlanOptions(DEFAULT_PRICING_CONFIG);

export interface BankOption {
  code: string;
  shortName: string;
  name: string;
}

export const VIETQR_BANKS: BankOption[] = [
  { code: 'MB', shortName: 'MB Bank', name: 'MB Bank (Ngân hàng Quân đội)' },
  { code: 'VCB', shortName: 'Vietcombank', name: 'Vietcombank' },
  { code: 'TCB', shortName: 'Techcombank', name: 'Techcombank' },
  { code: 'ACB', shortName: 'ACB', name: 'ACB (Ngân hàng Á Châu)' },
  { code: 'VPB', shortName: 'VPBank', name: 'VPBank' },
  { code: 'BIDV', shortName: 'BIDV', name: 'BIDV' },
  { code: 'ICB', shortName: 'VietinBank', name: 'VietinBank' },
  { code: 'TPB', shortName: 'TPBank', name: 'TPBank' },
  { code: 'VIB', shortName: 'VIB', name: 'VIB' },
  { code: 'STB', shortName: 'Sacombank', name: 'Sacombank' },
  { code: 'SHB', shortName: 'SHB', name: 'SHB' },
  { code: 'HDB', shortName: 'HDBank', name: 'HDBank' },
  { code: 'MSB', shortName: 'MSB', name: 'MSB' },
  { code: 'OCB', shortName: 'OCB', name: 'OCB' },
  { code: 'VBA', shortName: 'Agribank', name: 'Agribank' },
  { code: 'SCB', shortName: 'SCB', name: 'SCB' },
  { code: 'EIB', shortName: 'Eximbank', name: 'Eximbank' },
  { code: 'LPB', shortName: 'LPBank', name: 'LPBank' },
  { code: 'CAKE', shortName: 'CAKE', name: 'CAKE by VPBank' },
  { code: 'TIMO', shortName: 'Timo', name: 'Timo by Ban Viet' },
];

export interface DefaultPackageTuple {
  id: string;
  tenGoi: string;
  giaMacDinh: number;
  sanPham: string;
}

export const DEFAULT_PACKAGES: DefaultPackageTuple[] = [
  // ==================== 1. CÁC GÓI CHỤP ẢNH CƯỚI ====================
  {
    id: 'CHUP-01',
    tenGoi: '[CHỤP] Truyền thống (1 máy)',
    giaMacDinh: 3000000,
    sanPham:
      '- Ekip: 01 thợ chụp (01 buổi/ngày), đến sớm khoảng 1 tiếng, hướng dẫn tạo dáng, chụp không giới hạn file\n' +
      '- Toàn bộ ảnh (file) đã xử lí màu ánh sáng\n' +
      '- Xử lí 100 ảnh làm Album tiệc cưới & tặng 01 ảnh gia đình 40x60\n' +
      '- Giao ảnh qua Google Drive hoặc phần mềm chuyên dụng (lưu trữ 6 tháng)',
  },
  {
    id: 'CHUP-02',
    tenGoi: '[CHỤP] Phóng sự 1 máy',
    giaMacDinh: 4000000,
    sanPham:
      '- Ekip: 01 thợ chụp (01 buổi/ngày), chụp phóng sự trước lễ & ưu tiên góc lễ chính, không giới hạn file\n' +
      '- Toàn bộ ảnh (file) đã xử lí màu tỉ mỉ\n' +
      '- Xử lí 100 ảnh làm Album tiệc cưới & tặng 01 ảnh gia đình 40x60\n' +
      '- Giao ảnh qua Google Drive hoặc phần mềm chuyên dụng (lưu trữ 6 tháng)',
  },
  {
    id: 'CHUP-03',
    tenGoi: '[CHỤP] Phóng sự 2 máy',
    giaMacDinh: 7000000,
    sanPham:
      '- Ekip: 02 thợ chụp (01 buổi/ngày), bắt trọn khoảnh khắc dâu rể & gia đình, không giới hạn file\n' +
      '- Toàn bộ ảnh (file) đã xử lí màu tỉ mỉ & xử lí 120 ảnh làm Album tiệc cưới\n' +
      '- Tặng 02 ảnh gia đình 40x60 & 01 USB chép toàn bộ ảnh đã chụp\n' +
      '- Giao ảnh qua Google Drive hoặc phần mềm chuyên dụng (lưu trữ 6 tháng)',
  },
  {
    id: 'CHUP-04',
    tenGoi: '[CHỤP] Phóng sự 2 máy (Album Photobook)',
    giaMacDinh: 10000000,
    sanPham:
      '- Ekip: 02 thợ chụp (01 buổi/ngày), bắt trọn khoảnh khắc dâu rể & gia đình, không giới hạn file\n' +
      '- Toàn bộ ảnh (file) đã xử lí màu & xử lí 150 ảnh thiết kế Album tiệc cưới PHOTOBOOK\n' +
      '- Tặng 02 ảnh gia đình 40x60 & 01 USB chép toàn bộ ảnh đã chụp\n' +
      '- Giao ảnh qua Google Drive hoặc phần mềm chuyên dụng (lưu trữ 6 tháng)',
  },
  {
    id: 'CHUP-05',
    tenGoi: '[CHỤP] Phóng sự 3 máy',
    giaMacDinh: 10000000,
    sanPham:
      '- Ekip: 03 thợ chụp (01 buổi/ngày), bắt trọn mọi góc máy dâu rể & gia đình, không giới hạn file\n' +
      '- Toàn bộ ảnh (file) đã xử lí màu & xử lí 150 ảnh làm Album tiệc cưới\n' +
      '- Tặng 02 ảnh gia đình 40x60 & 01 USB chép toàn bộ ảnh đã chụp\n' +
      '- Giao ảnh qua Google Drive hoặc phần mềm chuyên dụng (lưu trữ 6 tháng)',
  },

  // ==================== 2. CÁC GÓI QUAY PHIM CƯỚI ====================
  {
    id: 'QUAY-01',
    tenGoi: '[QUAY] Phim truyền thống 1 máy',
    giaMacDinh: 3500000,
    sanPham:
      '- Ekip: 01 máy quay phim truyền thống ghi trọn buổi lễ & tiệc\n' +
      '- Sản phẩm: 01 phim truyền thống dài (từ 25 – 60 phút, tùy dữ kiện ngày cưới)\n' +
      '- Bàn giao phim chất lượng cao qua Google Drive / YouTube',
  },
  {
    id: 'QUAY-02',
    tenGoi: '[QUAY] Phim truyền thống pha phóng sự 1 máy',
    giaMacDinh: 4500000,
    sanPham:
      '- Ekip: 01 máy quay truyền thống kết hợp góc máy phóng sự hiện đại\n' +
      '- Sản phẩm: 01 phim cưới dựng phong cách truyền thống pha phóng sự (thời lượng tùy dữ kiện ngày cưới)\n' +
      '- Bàn giao phim chất lượng cao qua Google Drive / YouTube',
  },
  {
    id: 'QUAY-03',
    tenGoi: '[QUAY] Phim phóng sự 1 máy thuần',
    giaMacDinh: 5000000,
    sanPham:
      '- Ekip: 01 máy quay phim phóng sự cưới chuyên sâu\n' +
      '- Sản phẩm: 01 phim phóng sự cưới ngắn cảm xúc (dưới 15 phút, tùy dữ kiện ngày cưới)\n' +
      '- Bàn giao phim chất lượng cao qua Google Drive / YouTube',
  },
  {
    id: 'QUAY-04',
    tenGoi: '[QUAY] Phim phóng sự 2 máy thuần',
    giaMacDinh: 8000000,
    sanPham:
      '- Ekip: 02 máy quay phim phóng sự cưới đa góc máy\n' +
      '- Sản phẩm: 01 phim phóng sự cưới ngắn điện ảnh (dưới 15 phút, tùy dữ kiện ngày cưới)\n' +
      '- Bàn giao phim chất lượng cao qua Google Drive / YouTube',
  },
  {
    id: 'QUAY-05',
    tenGoi: '[QUAY] Phim phóng sự 2 máy (2 phim)',
    giaMacDinh: 9000000,
    sanPham:
      '- Ekip: 02 máy quay phim cưới trọn buổi lễ & tiệc\n' +
      '- Sản phẩm: 01 phim phóng sự ngắn (dưới 15 phút) + 01 phim truyền thống dài (25 – 60 phút)\n' +
      '- Bàn giao phim chất lượng cao qua Google Drive / YouTube',
  },

  // ==================== 3. 11 GÓI COMBO QUAY + CHỤP ====================
  {
    id: 'CB-01',
    tenGoi: '[COMBO 1] Trọn Vẹn (Chụp TT + Quay TT)',
    giaMacDinh: 6500000,
    sanPham:
      '- Ekip: 01 máy chụp Truyền thống + 01 máy quay Truyền thống (01 buổi/ngày, đến sớm 1 tiếng)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 100 ảnh làm Album tiệc cưới, tặng 01 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim truyền thống dài (25 – 60 phút, tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-02',
    tenGoi: '[COMBO 2] Giao Hòa (Chụp TT + Quay TT pha PS)',
    giaMacDinh: 7500000,
    sanPham:
      '- Ekip: 01 máy chụp Truyền thống + 01 máy quay Truyền thống pha Phóng sự (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 100 ảnh làm Album tiệc cưới, tặng 01 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim truyền thống pha phóng sự cảm xúc (thời lượng tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-03',
    tenGoi: '[COMBO 3] Khoảnh Khắc (Chụp PS 1 máy + Quay TT)',
    giaMacDinh: 7500000,
    sanPham:
      '- Ekip: 01 máy chụp Phóng sự + 01 máy quay Truyền thống (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 100 ảnh làm Album tiệc cưới, tặng 01 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim truyền thống dài (25 – 60 phút, tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-04',
    tenGoi: '[COMBO 4] Cảm Xúc (Chụp PS 1 máy + Quay TT pha PS)',
    giaMacDinh: 8500000,
    sanPham:
      '- Ekip: 01 máy chụp Phóng sự + 01 máy quay Truyền thống pha Phóng sự (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 100 ảnh làm Album tiệc cưới, tặng 01 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim truyền thống pha phóng sự (thời lượng tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-05',
    tenGoi: '[COMBO 5] Phóng Sự Tinh Gọn (Chụp PS 1 máy + Quay PS 1 máy)',
    giaMacDinh: 9000000,
    sanPham:
      '- Ekip: 01 máy chụp Phóng sự + 01 máy quay Phóng sự thuần (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 100 ảnh làm Album tiệc cưới, tặng 01 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim phóng sự cưới ngắn (dưới 15 phút, tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-06',
    tenGoi: '[COMBO 6] Lưu Giữ (Chụp PSC 2 máy + Quay TT)',
    giaMacDinh: 10500000,
    sanPham:
      '- Ekip: 02 máy chụp Phóng sự cưới + 01 máy quay Truyền thống (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 120 ảnh làm Album tiệc cưới, tặng 02 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim truyền thống dài (25 – 60 phút, tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-07',
    tenGoi: '[COMBO 7] Đa Góc Nhìn (Chụp PSC 2 máy + Quay TT pha PS)',
    giaMacDinh: 11500000,
    sanPham:
      '- Ekip: 02 máy chụp Phóng sự cưới + 01 máy quay Truyền thống pha Phóng sự (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 120 ảnh làm Album tiệc cưới, tặng 02 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim truyền thống pha phóng sự (thời lượng tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-08',
    tenGoi: '[COMBO 8] Phóng Sự Tiêu Chuẩn (Chụp PSC 2 máy + Quay PS 1 máy)',
    giaMacDinh: 12000000,
    sanPham:
      '- Ekip: 02 máy chụp Phóng sự cưới + 01 máy quay Phóng sự thuần (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 120 ảnh làm Album tiệc cưới, tặng 02 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim phóng sự cưới ngắn (dưới 15 phút, tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-09',
    tenGoi: '[COMBO 9] Phóng Sự Điện Ảnh (Chụp PSC 2 máy + Quay PSC 2 máy)',
    giaMacDinh: 16000000,
    sanPham:
      '- Ekip: 02 máy chụp Phóng sự cưới + 02 máy quay Phóng sự cưới (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 120 ảnh làm Album tiệc cưới, tặng 02 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim phóng sự ngắn (dưới 15 phút) + 01 phim truyền thống dài (25 – 60 phút)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-10',
    tenGoi: '[COMBO 10] Cao Cấp Photobook (Chụp PSC 2 máy PB + Quay PSC 2 máy)',
    giaMacDinh: 19000000,
    sanPham:
      '- Ekip: 02 máy chụp Phóng sự cưới + 02 máy quay Phóng sự cưới (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 150 ảnh làm Album PHOTOBOOK, tặng 02 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim phóng sự ngắn (dưới 15 phút) + 01 phim truyền thống dài (25 – 60 phút)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
  {
    id: 'CB-11',
    tenGoi: '[COMBO 11] Thượng Lưu 5 Máy (Chụp PSC 3 máy PB + Quay PSC 2 máy thuần)',
    giaMacDinh: 21000000,
    sanPham:
      '- Ekip: 03 máy chụp Phóng sự cưới + 02 máy quay Phóng sự thuần (01 buổi/ngày)\n' +
      '- Ảnh: Toàn bộ file chỉnh màu, xử lí 150 ảnh làm Album PHOTOBOOK, tặng 02 ảnh gia đình 40x60\n' +
      '- Phim: 01 phim phóng sự cưới ngắn đa góc máy (dưới 15 phút, tùy dữ kiện ngày cưới)\n' +
      '- Quà tặng Combo: Tặng 01 USB lưu trữ toàn bộ ảnh & phim\n' +
      '- Bàn giao: Ảnh lưu Google Drive/phần mềm (6 tháng) & USB; Phim lưu trên Google Drive, YouTube và USB',
  },
];

// ==================== BỘ 6 GÓI MẪU GỢI Ý CHO KHÁCH HÀNG (3 NHÓM x 2 GÓI) ====================
export const CUSTOMER_SAMPLE_PACKAGES: DefaultPackageTuple[] = [
  // 1. Chụp ảnh (2 gói)
  {
    id: 'SAMPLE-CHUP-01',
    tenGoi: '[CHỤP] Truyền thống (1 máy)',
    giaMacDinh: 3000000,
    sanPham:
      '- Ekip: 01 thợ chụp truyền thống (01 buổi)\n' +
      '- Bàn giao toàn bộ file đã chỉnh sáng màu cơ bản qua Google Drive\n' +
      '- (Gói mẫu gợi ý — bạn có thể tự chỉnh sửa giá & quyền lợi theo Studio của mình)',
  },
  {
    id: 'SAMPLE-CHUP-02',
    tenGoi: '[CHỤP] Phóng sự cưới (1 máy)',
    giaMacDinh: 4000000,
    sanPham:
      '- Ekip: 01 thợ chụp phóng sự cưới (01 buổi)\n' +
      '- Bàn giao toàn bộ file đã xử lý màu qua Google Drive\n' +
      '- (Gói mẫu gợi ý — bạn có thể tự chỉnh sửa giá & quyền lợi theo Studio của mình)',
  },
  // 2. Quay phim (2 gói)
  {
    id: 'SAMPLE-QUAY-01',
    tenGoi: '[QUAY] Phim truyền thống (1 máy)',
    giaMacDinh: 3500000,
    sanPham:
      '- Ekip: 01 máy quay phim truyền thống (01 buổi)\n' +
      '- Dựng 01 phim truyền thống dài, bàn giao qua Google Drive / YouTube\n' +
      '- (Gói mẫu gợi ý — bạn có thể tự chỉnh sửa giá & quyền lợi theo Studio của mình)',
  },
  {
    id: 'SAMPLE-QUAY-02',
    tenGoi: '[QUAY] Phim phóng sự cưới (1 máy)',
    giaMacDinh: 5000000,
    sanPham:
      '- Ekip: 01 máy quay phim phóng sự cưới (01 buổi)\n' +
      '- Dựng 01 phim phóng sự ngắn, bàn giao qua Google Drive / YouTube\n' +
      '- (Gói mẫu gợi ý — bạn có thể tự chỉnh sửa giá & quyền lợi theo Studio của mình)',
  },
  // 3. Combo Quay + Chụp (2 gói)
  {
    id: 'SAMPLE-COMBO-01',
    tenGoi: '[COMBO] Truyền thống (Chụp + Quay)',
    giaMacDinh: 6000000,
    sanPham:
      '- Ekip: 01 máy chụp Truyền thống + 01 máy quay Truyền thống (01 buổi)\n' +
      '- Bàn giao file ảnh chỉnh màu & phim truyền thống qua Google Drive\n' +
      '- (Gói mẫu gợi ý — bạn có thể tự chỉnh sửa giá & quyền lợi theo Studio của mình)',
  },
  {
    id: 'SAMPLE-COMBO-02',
    tenGoi: '[COMBO] Phóng sự cưới (Chụp + Quay)',
    giaMacDinh: 8500000,
    sanPham:
      '- Ekip: 01 máy chụp Phóng sự + 01 máy quay Phóng sự (01 buổi)\n' +
      '- Bàn giao file ảnh chỉnh màu & phim phóng sự qua Google Drive\n' +
      '- (Gói mẫu gợi ý — bạn có thể tự chỉnh sửa giá & quyền lợi theo Studio của mình)',
  },
];

