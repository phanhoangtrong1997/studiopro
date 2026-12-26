import React, { useMemo, useState } from 'react';
import { Edit3, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { formatVN } from '../lib/utils';
import type { PackageRecord } from '../types';
import { MoneyInput } from './MoneyInput';

interface PackagesTabProps {
  packages: PackageRecord[];
  isAdmin?: boolean;
  onSavePackage: (pkg: {
    id?: string;
    tenGoi: string;
    giaMacDinh: number;
    sanPham: string;
  }) => Promise<void>;
  onDeletePackage: (pkgId: string) => Promise<void>;
  onResetDefaults: () => Promise<void>;
}

export const PackagesTab: React.FC<PackagesTabProps> = ({
  packages,
  isAdmin = false,
  onSavePackage,
  onDeletePackage,
  onResetDefaults,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | 'chup' | 'quay' | 'combo'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<PackageRecord | null>(null);
  const [tenGoi, setTenGoi] = useState('');
  const [giaMacDinh, setGiaMacDinh] = useState(0);
  const [sanPham, setSanPham] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<PackageRecord | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter((p) => {
      const upper = p.tenGoi.toUpperCase();
      if (groupFilter === 'chup' && !upper.includes('[CHỤP]')) return false;
      if (groupFilter === 'quay' && !upper.includes('[QUAY]')) return false;
      if (groupFilter === 'combo' && !upper.includes('[COMBO')) return false;
      if (!q) return true;
      return (
        p.tenGoi.toLowerCase().includes(q) ||
        p.sanPham.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [packages, search, groupFilter]);

  const openNew = () => {
    setEditingPkg(null);
    setTenGoi('');
    setGiaMacDinh(3000000);
    setSanPham('');
    setModalOpen(true);
  };

  const openEdit = (pkg: PackageRecord) => {
    setEditingPkg(pkg);
    setTenGoi(pkg.tenGoi);
    setGiaMacDinh(pkg.giaMacDinh);
    setSanPham(pkg.sanPham);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenGoi.trim()) return;
    setSaving(true);
    try {
      await onSavePackage({
        id: editingPkg?.id,
        tenGoi: tenGoi.trim(),
        giaMacDinh,
        sanPham: sanPham.trim(),
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-[#00445B]">
          Bảng giá Gói chụp & Quay phim ({filtered.length})
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-xs font-semibold text-[#005570] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isAdmin ? 'Nạp 21 gói mặc định' : 'Nạp 6 gói mẫu gợi ý'}</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="min-h-[40px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm gói mới</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-[#DCE5EA] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#E7EFF3] rounded-xl">
          {[
            { id: 'all' as const, label: 'Tất cả' },
            { id: 'chup' as const, label: 'Chụp ảnh' },
            { id: 'quay' as const, label: 'Quay phim' },
            { id: 'combo' as const, label: 'Combo Quay + Chụp' },
          ].map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupFilter(g.id)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${
                groupFilter === g.id
                  ? 'bg-white text-[#00445B] shadow-sm'
                  : 'text-slate-600 hover:text-[#00445B]'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-[#005570]/60 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên gói hoặc hạng mục..."
            className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-[#DCE5EA] text-xs focus:outline-none focus:border-[#005570]"
          />
        </div>
      </div>

      {/* Package Grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((pkg) => (
          <div
            key={pkg.id}
            className="bg-white border border-[#DCE5EA] rounded-2xl p-5 flex flex-col justify-between space-y-4 hover:border-[#005570]/40 transition-colors"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono-num text-[11px] font-semibold text-[#B38322]">
                  {pkg.id}
                </span>
                <span className="font-mono-num text-base font-bold text-[#00445B]">
                  {formatVN(pkg.giaMacDinh)} đ
                </span>
              </div>
              <h3 className="font-display font-bold text-sm text-[#0C2330] leading-snug">
                {pkg.tenGoi}
              </h3>
              <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">
                {pkg.sanPham}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => openEdit(pkg)}
                className="min-h-[34px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Sửa</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(pkg)}
                className="min-h-[34px] px-3 rounded-lg border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-600 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Add/Edit Package Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-900">
                {editingPkg ? `Chỉnh sửa gói · ${editingPkg.id}` : 'Thêm gói dịch vụ mới'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Tên gói dịch vụ *</label>
                <input
                  type="text"
                  required
                  value={tenGoi}
                  onChange={(e) => setTenGoi(e.target.value)}
                  placeholder="Ví dụ: [CHỤP] Phóng sự 2 máy"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Đơn giá mặc định (VNĐ) *</label>
                <MoneyInput
                  value={giaMacDinh}
                  onChange={setGiaMacDinh}
                  placeholder="0"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono-num"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">
                  Quyền lợi & Sản phẩm bàn giao
                </label>
                <textarea
                  rows={5}
                  value={sanPham}
                  onChange={(e) => setSanPham(e.target.value)}
                  placeholder="- Ekip: ...&#10;- Sản phẩm: ..."
                  className="w-full rounded-xl border border-slate-200 p-3 text-xs leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {saving ? 'Đang lưu...' : 'Lưu gói dịch vụ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Package Confirm */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-slate-900">Xác nhận xóa gói</h3>
            <p className="text-xs text-slate-600">
              Bạn muốn xóa gói <strong>{confirmDelete.tenGoi}</strong> khỏi bảng giá Studio?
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
                onClick={async () => {
                  await onDeletePackage(confirmDelete.id);
                  setConfirmDelete(null);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                Xóa gói
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Defaults Confirm */}
      {confirmReset && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-slate-900">
              {isAdmin ? 'Nạp lại 21 gói mặc định?' : 'Nạp 6 gói mẫu gợi ý?'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isAdmin
                ? 'Thao tác này sẽ ghi đè/khôi phục 21 gói chuẩn (CHUP-01..05, QUAY-01..05, CB-01..11) vào bảng giá Admin của bạn.'
                : 'Thao tác này sẽ nạp 6 gói mẫu cơ bản chia đều cho 3 nhóm (2 Chụp ảnh, 2 Quay phim, 2 Combo) để bạn tham khảo và tự chỉnh sửa theo bảng giá riêng.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onResetDefaults();
                  setConfirmReset(false);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-xs font-semibold"
              >
                Xác nhận nạp
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
