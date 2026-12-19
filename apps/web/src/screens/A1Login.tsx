import { useState } from 'react';
import { ArrowRight, ShieldCheck, UserCog } from 'lucide-react';
import { api, saveSession, type AuthUser } from '../lib/api.js';

interface A1LoginProps {
  onLoginSuccess: (user: AuthUser) => void;
}

export function A1Login({ onLoginSuccess }: A1LoginProps) {
  const [loadingRole, setLoadingRole] = useState<'owner' | 'manager' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDemoLogin = async (role: 'owner' | 'manager') => {
    setError(null);
    setLoadingRole(role);
    try {
      const res = await api.demoLogin(role);
      saveSession(res.token, res.user);
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke server API');
    } finally {
      setLoadingRole(null);
    }
  };

  return (
    <div className="admin-stage min-h-screen flex items-center justify-center p-4 sm:p-8">
      <div className="admin-shell w-full max-w-4xl rounded-[30px] p-5 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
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
              src="/images/v2/logo-mark-white.png"
              alt="Coffee & Cue"
              className="h-11 w-auto object-contain mb-5"
            />
            <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
              A1 · Panel Pengelola
            </div>
            <h1 className="mt-2 text-3xl font-medium leading-tight text-[#fbf1e6]">
              Kendali penuh{' '}
              <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
                stok &amp; HPP
              </em>{' '}
              outlet Anda
            </h1>
            <p className="mt-3 text-xs text-[#faecdc]/70 leading-relaxed">
              Terhubung langsung ke API Coffee &amp; Cue (`apps/api`) dengan otorisasi berbasis peran
              (RBAC) dan sinkronisasi otomatis ke perangkat kasir POS.
            </p>
          </div>

          <div className="relative z-10 mt-6 flex items-center gap-2 text-[11px] text-[#e3bd8f]/80">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Sesi aman bertanda tangan HMAC-SHA256</span>
          </div>
        </div>

        {/* Right Role Selector */}
        <div className="md:col-span-7 flex flex-col justify-center space-y-4">
          <div>
            <h2 className="font-display text-3xl font-semibold text-[#2a1d15]">Masuk Pengelola</h2>
            <p className="text-xs text-[#8a786b] mt-1">
              Pilih peran untuk masuk ke workspace produksi (`apps/api` + database PGlite/PostgreSQL).
            </p>
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-600/12 border border-rose-600/25 px-4 py-3 text-xs font-semibold text-rose-800">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={loadingRole !== null}
              onClick={() => handleDemoLogin('owner')}
              className="admin-card admin-card-hov w-full p-5 text-left flex items-center justify-between gap-4 disabled:opacity-50 cursor-pointer"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-[#3a2619] text-[#f0cfa6] grid place-items-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-semibold text-sm text-[#2a1d15]">
                    Masuk sebagai Pemilik (Owner)
                  </div>
                  <div className="text-xs text-[#8a786b] mt-0.5">
                    Akses penuh: Menu, Resep &amp; HPP, Stok, Pembelian, Opname, Pengguna &amp; Pengaturan, Perangkat Kasir.
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#a0673f] shrink-0" />
            </button>

            <button
              type="button"
              disabled={loadingRole !== null}
              onClick={() => handleDemoLogin('manager')}
              className="admin-card admin-card-hov w-full p-5 text-left flex items-center justify-between gap-4 disabled:opacity-50 cursor-pointer"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-[#D9A66C]/25 text-[#7a4a2b] grid place-items-center shrink-0">
                  <UserCog className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-semibold text-sm text-[#2a1d15]">
                    Masuk sebagai Manajer Outlet
                  </div>
                  <div className="text-xs text-[#8a786b] mt-0.5">
                    Kelola Menu, Resep &amp; HPP, Stok, Pembelian, Opname, dan Perangkat Kasir (tanpa ubah Pengguna/Pengaturan).
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#a0673f] shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
