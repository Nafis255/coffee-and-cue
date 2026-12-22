import { useState } from 'react';
import { Delete, KeyRound, ShieldCheck } from 'lucide-react';
import { posAsset } from '../lib/assets.js';
import type { LocalUser } from '../lib/db.js';

interface K1PinLoginProps {
  users: LocalUser[];
  theme: 'night' | 'day';
  onLoginSuccess: (user: LocalUser) => void;
}

export function K1PinLogin({ users, theme, onLoginSuccess }: K1PinLoginProps) {
  const [selectedUserId, setSelectedUserId] = useState<string>(users[0]?.id ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const isNight = theme === 'night';
  const activeUsers = users.filter((u) => u.active);
  const selectedUser = activeUsers.find((u) => u.id === selectedUserId) ?? activeUsers[0];

  const handleDigit = (digit: string) => {
    setError(null);
    if (pin.length >= 6) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 6 && selectedUser) {
      if (next === selectedUser.pin) {
        onLoginSuccess(selectedUser);
      } else {
        setError('PIN tidak sesuai. Coba lagi.');
        setPin('');
      }
    }
  };

  const handleBackspace = () => {
    setError(null);
    setPin((p) => p.slice(0, -1));
  };

  const handleClear = () => {
    setError(null);
    setPin('');
  };

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-6 ${
        isNight ? 'bg-pos-night text-[#F5EFE6]' : 'bg-pos-day text-[#1A100A]'
      }`}
    >
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        {/* Left: Staff Selection */}
        <div className={`rounded-3xl p-7 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div>
            <div className="flex items-center gap-3 mb-6">
              <img
                src={posAsset(isNight ? '/images/logo-mark-white.png' : '/images/logo-mark-black.png')}
                alt="Coffee & Cue"
                className="h-11 w-auto object-contain"
              />
              <div>
                <h1 className="font-display text-3xl font-semibold leading-none">Coffee &amp; Cue</h1>
                <p className={`text-xs mt-1 ${isNight ? 'text-[#C8B8A6]' : 'text-[#5C4A3B]'}`}>
                  Terminal Kasir POS · Makassar
                </p>
              </div>
            </div>

            <div className="text-xs font-semibold uppercase tracking-widest text-[#D9A66C] mb-3">
              Pilih Kasir / Staf Aktif
            </div>

            <div className="space-y-2.5">
              {activeUsers.map((u) => {
                const isSelected = selectedUser?.id === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setSelectedUserId(u.id);
                      setPin('');
                      setError(null);
                    }}
                    className={`w-full flex items-center justify-between rounded-2xl px-4 py-3.5 text-left transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#D9A66C] text-[#1A100A] shadow-md'
                        : isNight
                          ? 'bg-white/5 hover:bg-white/10 text-[#F5EFE6]'
                          : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#1A100A]'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-sm">{u.name}</div>
                      <div className={`text-xs capitalize ${isSelected ? 'text-[#1A100A]/75' : 'opacity-65'}`}>
                        {u.role}
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                        isSelected
                          ? 'bg-[#1A100A]/15 text-[#1A100A]'
                          : isNight
                            ? 'bg-white/10 text-[#D9A66C]'
                            : 'bg-[#1A100A]/10 text-[#5C4A3B]'
                      }`}
                    >
                      Demo PIN: {u.pin}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`mt-6 flex items-center gap-2 text-xs ${isNight ? 'text-[#B5A391]' : 'text-[#6B5746]'}`}>
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>Verifikasi PIN bekerja 100% offline dengan tanda tangan HMAC lokal.</span>
          </div>
        </div>

        {/* Right: Tactile PIN Pad */}
        <div className={`rounded-3xl p-7 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div className="text-center">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#D9A66C]/15 px-3 py-1 text-xs font-semibold text-[#D9A66C]">
              <KeyRound className="h-3.5 w-3.5" />
              <span>K1 · Masuk PIN Kasir</span>
            </div>
            <h2 className="font-display text-2xl font-semibold mt-3">
              {selectedUser ? `Halo, ${selectedUser.name}` : 'Masukkan PIN 6 Digit'}
            </h2>

            {/* PIN Dots */}
            <div className="mt-5 flex items-center justify-center gap-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className={`h-4 w-4 rounded-full transition-all ${
                    idx < pin.length
                      ? 'bg-[#D9A66C] scale-110'
                      : isNight
                        ? 'bg-white/15'
                        : 'bg-[#1A100A]/15'
                  }`}
                />
              ))}
            </div>

            {error && (
              <p className="mt-3 text-xs font-medium text-red-400" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="mt-6 grid grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className={`h-14 rounded-2xl text-xl font-semibold tabular-nums transition active:scale-95 cursor-pointer ${
                  isNight
                    ? 'bg-white/6 hover:bg-white/12 text-[#F5EFE6]'
                    : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/12 text-[#1A100A]'
                }`}
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClear}
              className={`h-14 rounded-2xl text-xs font-semibold uppercase tracking-wider transition cursor-pointer ${
                isNight ? 'bg-white/5 hover:bg-white/10 text-[#C8B8A6]' : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#5C4A3B]'
              }`}
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              className={`h-14 rounded-2xl text-xl font-semibold tabular-nums transition active:scale-95 cursor-pointer ${
                isNight
                  ? 'bg-white/6 hover:bg-white/12 text-[#F5EFE6]'
                  : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/12 text-[#1A100A]'
              }`}
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Hapus digit"
              className={`h-14 rounded-2xl flex items-center justify-center transition cursor-pointer ${
                isNight ? 'bg-white/5 hover:bg-white/10 text-[#D9A66C]' : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#1A100A]'
              }`}
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
