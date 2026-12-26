import React, { useEffect, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { Lock, Mail, Phone, Store } from 'lucide-react';
import { APP_VERSION } from '../constants/packages';
import {
  auth,
  loginWithEmail,
  registerWithEmail,
} from '../lib/firebase';
import { formatPhoneVN } from '../lib/utils';
import { BrandEmblem } from './BrandEmblem';
import { PWAInstallButton } from './PWAWidgets';

interface AuthScreenProps {
  onRegisteredProfile: (info: { studioName: string; phone: string }) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onRegisteredProfile }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [studioName, setStudioName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Bắt kết quả/lỗi trả về nếu trình duyệt dùng cơ chế chuyển hướng (signInWithRedirect)
  useEffect(() => {
    let active = true;
    getRedirectResult(auth).catch((err: unknown) => {
      if (!active) return;
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          'Tên miền này chưa được thêm vào Authorized domains trong Firebase Authentication.'
        );
      } else if (code === 'auth/account-exists-with-different-credential') {
        setErrorMsg(
          'Email này đã đăng ký bằng mật khẩu. Vui lòng đăng nhập bằng Email & Mật khẩu bên dưới.'
        );
      } else if (code && code !== 'auth/no-auth-event') {
        setErrorMsg('Không thể hoàn tất đăng nhập Google. Vui lòng thử lại.');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setLoading(true);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      await signInWithPopup(auth, provider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';

      // Tự động chuyển sang đăng nhập cùng tab nếu Cốc Cốc / điện thoại chặn Pop-up
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch {
          setErrorMsg('Không thể chuyển hướng sang trang đăng nhập Google. Vui lòng thử lại.');
        }
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setErrorMsg('Bạn đã đóng cửa sổ đăng nhập Google.');
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          'Tên miền này chưa được thêm vào Authorized domains trong Firebase Authentication.'
        );
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg('Lỗi kết nối mạng. Vui lòng kiểm tra Internet và thử lại.');
      } else {
        setErrorMsg('Không thể đăng nhập bằng Google. Vui lòng thử lại.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Vui lòng nhập đầy đủ Email và Mật khẩu.');
      return;
    }

    if (mode === 'register') {
      if (!studioName.trim()) {
        setErrorMsg('Vui lòng nhập Tên Studio / Thương hiệu của bạn.');
        return;
      }
      if (!phone.trim()) {
        setErrorMsg('Vui lòng nhập Số điện thoại liên hệ.');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Mật khẩu cần tối thiểu 6 ký tự.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        onRegisteredProfile({
          studioName: studioName.trim(),
          phone: phone.trim(),
        });
        await registerWithEmail(email, password, studioName);
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'Phương thức Email/Mật khẩu chưa được bật trong Firebase Console (Authentication > Sign-in method > Email/Password). Bạn có thể đăng nhập nhanh bằng Google bên trên.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setErrorMsg('Email này đã được đăng ký. Vui lòng chuyển sang tab Đăng nhập.');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setErrorMsg('Email hoặc mật khẩu chưa chính xác.');
      } else if (code === 'auth/invalid-email') {
        setErrorMsg('Định dạng email không hợp lệ.');
      } else {
        setErrorMsg('Đăng nhập thất bại. Vui lòng kiểm tra thông tin và thử lại.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen relative flex flex-col lg:flex-row bg-gradient-to-br from-[#003649] via-[#004D66] to-[#002B3A] overflow-hidden">
      {/* Generated Teal & Champagne Gold Hero Backdrop */}
      <img
        src="/src/assets/images/hero_teal_gold_1797431554627.jpg"
        alt="Studio Wedding Pro"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-[#003344]/85 via-[#004961]/55 to-[#002938]/75"
      />

      {/* Vietnam Airlines Left Vertical Dock (Desktop) */}
      <aside className="hidden lg:flex w-[228px] shrink-0 relative z-10 bg-[#004258]/90 backdrop-blur-md border-r border-white/15 flex-col justify-between p-6 text-white">
        <div className="space-y-5">
          <div className="flex flex-col items-start gap-3">
            <BrandEmblem className="w-11 h-11" />
            <div className="space-y-0.5">
              <div className="font-display font-bold text-base tracking-tight text-white whitespace-nowrap">
                Studio Wedding Pro
              </div>
            </div>
          </div>
          <div className="w-full h-px bg-gradient-to-r from-[#D4A742]/60 to-transparent" />
        </div>

        <div className="space-y-3 pt-6 border-t border-white/15">
          <div className="text-[11px] font-semibold tracking-wider text-[#E8C56E] uppercase">
            Tài khoản Studio
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`w-full min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-[#D4A742] text-[#002D3C]'
                  : 'border border-white/25 bg-white/8 text-white hover:bg-white/15'
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`w-full min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                mode === 'register'
                  ? 'bg-[#D4A742] text-[#002D3C]'
                  : 'border border-white/25 bg-white/8 text-white hover:bg-white/15'
              }`}
            >
              Đăng ký
            </button>
          </div>
          <div className="pt-1 flex justify-start">
            <PWAInstallButton variant="dark" />
          </div>
          <div className="pt-2 border-t border-white/10 text-[11px] font-mono-num text-white/45 tracking-wide">
            {APP_VERSION}
          </div>
        </div>
      </aside>

      {/* Mobile Compact Header */}
      <header className="lg:hidden relative z-10 w-full bg-[#004258]/90 backdrop-blur-md border-b border-white/15 px-4 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandEmblem className="w-8 h-8 shrink-0" />
          <span className="font-display font-bold text-base text-white truncate whitespace-nowrap">
            Studio Wedding Pro
          </span>
        </div>
        <PWAInstallButton variant="dark" />
      </header>

      {/* Main Hero Canvas: Minimalist Slogan + Floating Crisp White Auth Card */}
      <main className="relative z-10 flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-5 sm:px-10 lg:px-14 py-8 lg:py-12 grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left: Clean Slogan Only (No verbose text walls) */}
          <div className="lg:col-span-7 space-y-5 text-white">
            <div className="space-y-1.5">
              <p className="text-xs sm:text-sm font-semibold tracking-widest text-[#E8C56E] uppercase">
                Studio Wedding Pro
              </p>
              <p className="text-xs sm:text-sm font-medium text-white/85">
                Quản lý lịch &amp; thu chi cho Studio · Photo · Makeup · Baby
              </p>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-[1.16] text-white [text-wrap:balance] max-w-xl">
              Nâng tầm đẳng cấp quản trị Studio hiện đại
            </h1>
            <div className="w-20 h-0.5 bg-[#D4A742]" />
          </div>

          {/* Right: Crisp Floating White Auth Card */}
          <div className="lg:col-span-5">
            <div className="bg-white/95 backdrop-blur-md border border-white/70 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFF4F6] rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-white text-[#004D66] shadow-sm'
                      : 'text-slate-600 hover:text-[#004D66]'
                  }`}
                >
                  Đăng nhập
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-white text-[#004D66] shadow-sm'
                      : 'text-slate-600 hover:text-[#004D66]'
                  }`}
                >
                  Đăng ký Studio
                </button>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[46px] px-4 rounded-xl border border-[#DCE5EA] bg-white hover:bg-[#F4F7F9] text-[#0C2330] text-sm font-semibold flex items-center justify-center gap-3 transition-colors disabled:opacity-60"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>Tiếp tục với Google</span>
              </button>

              <div className="relative flex items-center justify-center">
                <div className="border-t border-[#DCE5EA] w-full" />
                <span className="bg-white px-3 text-xs text-slate-400 whitespace-nowrap">
                  hoặc bằng Email
                </span>
                <div className="border-t border-[#DCE5EA] w-full" />
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-4">
                {mode === 'register' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#0C2330]">
                        Tên Studio / Thương hiệu *
                      </label>
                      <div className="relative">
                        <Store className="w-4 h-4 text-[#005570]/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={studioName}
                          onChange={(e) => setStudioName(e.target.value)}
                          placeholder="Ví dụ: Ánh Dương Wedding Studio"
                          className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#DCE5EA] text-sm text-[#0C2330] focus:outline-none focus:border-[#005570]"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#0C2330]">
                        Số điện thoại *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-[#005570]/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          inputMode="tel"
                          value={phone}
                          onChange={(e) => setPhone(formatPhoneVN(e.target.value))}
                          placeholder="0941 833 599"
                          className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#DCE5EA] text-sm font-mono-num text-[#0C2330] focus:outline-none focus:border-[#005570]"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0C2330]">Email *</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#005570]/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="studio@email.com"
                      className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#DCE5EA] text-sm text-[#0C2330] focus:outline-none focus:border-[#005570]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0C2330]">Mật khẩu *</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#005570]/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Tối thiểu 6 ký tự"
                      className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#DCE5EA] text-sm text-[#0C2330] focus:outline-none focus:border-[#005570]"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 leading-relaxed">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] rounded-xl bg-[#005570] hover:bg-[#00445B] text-white text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  {loading
                    ? 'Đang xử lý...'
                    : mode === 'register'
                    ? 'Tạo tài khoản Studio miễn phí'
                    : 'Đăng nhập Studio'}
                </button>
              </form>
            </div>
            <div className="lg:hidden mt-4 text-center text-[11px] font-mono-num text-white/55 tracking-wide">
              {APP_VERSION}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
