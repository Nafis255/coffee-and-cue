import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { api, saveSession, type AuthUser } from '../lib/api.js';

interface A1LoginProps {
  onLoginSuccess: (user: AuthUser) => void;
}

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

export function A1Login({ onLoginSuccess }: A1LoginProps) {
  const [email, setEmail] = useState(IS_DEMO_MODE ? 'andi@coffeecue.id' : '');
  const [password, setPassword] = useState(IS_DEMO_MODE ? 'CoffeeCue2026!' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [loadingRole, setLoadingRole] = useState<'owner' | 'manager' | null>(null);
  const [transitioningToIntro, setTransitioningToIntro] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const triggerIntroTransition = (loggedInUser: AuthUser) => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      onLoginSuccess(loggedInUser);
      return;
    }
    setTransitioningToIntro(true);
    transitionTimerRef.current = window.setTimeout(() => {
      onLoginSuccess(loggedInUser);
    }, 360);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittingForm(true);
    try {
      const res = await api.passwordLogin(email.trim(), password);
      saveSession(res.user);
      triggerIntroTransition(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan email dan kata sandi');
      setSubmittingForm(false);
    }
  };

  const handleDemoLogin = async (role: 'owner' | 'manager') => {
    setError(null);
    setLoadingRole(role);
    try {
      const res = await api.demoLogin(role);
      saveSession(res.user);
      triggerIntroTransition(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke server API');
      setLoadingRole(null);
    }
  };

  const isBusy = submittingForm || loadingRole !== null || transitioningToIntro;

  return (
    <div className="admin-stage relative min-h-screen flex items-center justify-center p-4 sm:p-8 overflow-hidden">
      <motion.div
        aria-hidden="true"
        initial={false}
        animate={{ opacity: transitioningToIntro ? 1 : 0 }}
        transition={{ duration: 0.36, ease: [0.4, 0, 0.2, 1] }}
        className="fixed inset-0 z-30 pointer-events-none"
        style={{
          background:
            'radial-gradient(60% 55% at 50% 50%, #5a3a26 0%, #2b1b12 45%, #140b06 100%)',
        }}
      />
      <motion.div
        initial={false}
        animate={
          transitioningToIntro
            ? { opacity: 0, scale: 0.96, y: -6 }
            : { opacity: 1, scale: 1, y: 0 }
        }
        transition={{ duration: 0.34, ease: [0.4, 0, 0.2, 1] }}
        className="admin-shell relative z-10 w-full max-w-4xl rounded-[30px] p-5 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch"
      >
        {/* Left Espresso Hero Card */}
        <div className="md:col-span-5 admin-hero p-6 sm:p-7 flex flex-col justify-between relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -bottom-16 w-56 h-56 rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(227,189,143,0.22), transparent 70%)',
            }}
          />
          <div className="relative z-10">
            <img
              src="/images/v2/logo-mark-white.webp"
              alt="Coffee & Cue"
              className="h-11 w-auto object-contain mb-5"
            />
            <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
              Panel Pengelola
            </div>
            <h1 className="mt-2 text-3xl font-medium leading-tight text-[#fbf1e6]">
              Kendali penuh{' '}
              <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
                operasional &amp; laporan
              </em>{' '}
              outlet Anda
            </h1>
            <p className="mt-3 text-xs text-[#faecdc]/75 leading-relaxed">
              {IS_DEMO_MODE
                ? 'Masuk menggunakan email dan kata sandi (sesi aman selama 12 jam) atau gunakan pintasan peran demo di bawah.'
                : 'Masuk menggunakan email dan kata sandi akun pengelola Anda (sesi aman selama 12 jam).'}
            </p>
          </div>

          <div className="relative z-10 mt-6 flex items-center gap-2 text-[11px] text-[#e3bd8f]/85">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Kunci otomatis 5 menit setelah 5x salah kata sandi</span>
          </div>
        </div>

        {/* Right Form + Quick Demo Selector */}
        <div className="md:col-span-7 flex flex-col justify-center space-y-4">
          <div>
            <h2 className="font-display text-3xl font-semibold text-[#2a1d15]">Masuk Pengelola</h2>
            {IS_DEMO_MODE && (
              <p className="text-xs text-[#5e4d41] mt-1">
                Akun demo: <span className="font-mono text-[#2a1d15]">andi@coffeecue.id</span> atau{' '}
                <span className="font-mono text-[#2a1d15]">rina@coffeecue.id</span>
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-rose-600/12 border border-rose-600/25 px-4 py-3 text-xs font-semibold text-rose-800"
            >
              {error}
            </div>
          )}

          <form onSubmit={handlePasswordSubmit} className="admin-card p-4 sm:p-5 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-[#2a1d15]">
                Email
                <div className="relative mt-1">
                  <Mail className="w-3.5 h-3.5 text-[#5e4d41] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={IS_DEMO_MODE ? 'andi@coffeecue.id' : 'nama@outletanda.id'}
                    className="w-full min-h-[42px] rounded-xl bg-white border border-[#2a1d15]/15 pl-9 pr-3 py-2 text-xs font-normal text-[#2a1d15]"
                  />
                </div>
              </label>

              <label className="block text-xs font-semibold text-[#2a1d15]">
                Kata Sandi
                <div className="relative mt-1">
                  <KeyRound className="w-3.5 h-3.5 text-[#5e4d41] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full min-h-[42px] rounded-xl bg-white border border-[#2a1d15]/15 pl-9 pr-11 py-2 text-xs font-normal text-[#2a1d15]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-[#5e4d41] hover:text-[#2a1d15] hover:bg-[#2a1d15]/8 grid place-items-center cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[44px] rounded-full text-xs font-semibold text-[#fbf1e6] bg-[#2e1f17] hover:bg-[#432d21] disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {submittingForm && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e3bd8f]" />}
              <span>{submittingForm ? 'Memverifikasi...' : 'Masuk dengan Email & Kata Sandi'}</span>
              {!submittingForm && <ArrowRight className="w-3.5 h-3.5 text-[#e3bd8f]" />}
            </button>

            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => setShowForgotHelp((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5e4d41] hover:text-[#2a1d15] cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Lupa kata sandi?</span>
              </button>
              {showForgotHelp && (
                <p className="mt-2 rounded-xl bg-[#efe7de]/80 border border-[#2a1d15]/10 px-3 py-2 text-[11px] text-[#4a3a2f] leading-relaxed">
                  Untuk keamanan outlet, pengaturan ulang kata sandi dilakukan oleh Pemilik melalui
                  menu <strong>Pengaturan &gt; Staf &amp; Akses</strong>. Jika Pemilik lupa kata
                  sandi utama, hubungi administrator sistem server outlet.
                </p>
              )}
            </div>
          </form>

          {IS_DEMO_MODE && (
            <>
              <div className="text-[11px] uppercase tracking-[0.12em] text-[#5e4d41] font-semibold pt-1">
                Pintasan Demo Satu Klik
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDemoLogin('owner')}
                  className="admin-card admin-card-hov p-3.5 min-h-[60px] text-left flex items-center justify-between gap-3 disabled:opacity-60 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#3a2619] text-[#f0cfa6] grid place-items-center shrink-0">
                      {loadingRole === 'owner' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-[#2a1d15] truncate">
                        {loadingRole === 'owner' ? 'Memverifikasi...' : 'Pemilik'}
                      </div>
                      <div className="text-[11px] text-[#5e4d41] truncate">Andi Pratama</div>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[#8a532c] shrink-0" />
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDemoLogin('manager')}
                  className="admin-card admin-card-hov p-3.5 min-h-[60px] text-left flex items-center justify-between gap-3 disabled:opacity-60 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#D9A66C]/25 text-[#7a4a2b] grid place-items-center shrink-0">
                      {loadingRole === 'manager' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <UserCog className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-[#2a1d15] truncate">
                        {loadingRole === 'manager' ? 'Memverifikasi...' : 'Manajer Outlet'}
                      </div>
                      <div className="text-[11px] text-[#5e4d41] truncate">Rina Kusuma</div>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[#8a532c] shrink-0" />
                </button>
              </div>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}
