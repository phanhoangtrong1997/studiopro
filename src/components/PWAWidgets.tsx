import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'light' | 'dark';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'light' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const btnClass =
    variant === 'dark'
      ? 'inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-white/25 bg-white/10 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0'
      : 'inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#DCE5EA] bg-white text-xs font-medium text-[#005570] hover:bg-[#F4F7F9] transition-colors whitespace-nowrap shrink-0';

  return (
    <>
      {isInstallable ? (
        <button
          type="button"
          onClick={install}
          className={btnClass}
          title="Cài đặt ứng dụng lên màn hình chính"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Cài App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={btnClass}
          title="Hướng dẫn thêm vào màn hình chính"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Cài App</span>
        </button>
      )}

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#002B3A]/60 backdrop-blur-xs p-4 text-left">
          <div className="w-full max-w-sm bg-white border border-[#DCE5EA] rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#0C2330]">
                Thêm vào màn hình chính
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-slate-600 leading-relaxed list-decimal list-inside">
                <li>
                  Nhấn nút <strong className="text-[#0C2330]">Chia sẻ (Share)</strong> ở thanh công cụ Safari.
                </li>
                <li>
                  Cuộn xuống và chọn <strong className="text-[#0C2330]">Thêm vào MH chính (Add to Home Screen)</strong>.
                </li>
                <li>Nhấn <strong className="text-[#0C2330]">Thêm</strong> để dùng như ứng dụng độc lập.</li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-slate-600 leading-relaxed list-decimal list-inside">
                <li>
                  Mở menu trình duyệt Chrome / Edge (biểu tượng 3 chấm góc trên).
                </li>
                <li>
                  Chọn <strong className="text-[#0C2330]">Cài đặt ứng dụng</strong> hoặc <strong className="text-[#0C2330]">Thêm vào màn hình chính</strong>.
                </li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#005570] text-white text-sm font-semibold hover:bg-[#00445B] transition-colors"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#B38322] px-3.5 py-2 text-xs font-medium text-white shadow-sm">
      <WifiOff className="w-3.5 h-3.5" />
      <span>Đang ngoại tuyến — Dữ liệu sẽ đồng bộ khi có mạng</span>
    </div>
  );
};
