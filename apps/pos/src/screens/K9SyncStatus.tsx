import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  KeyRound,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { LocalUser, OutboxMutation } from '../lib/db.js';
import { ManagerPinModal } from '../components/ManagerPinModal.js';

interface K9SyncStatusProps {
  outbox: OutboxMutation[];
  users: LocalUser[];
  isOffline: boolean;
  deviceToken: string;
  lastSyncMessage: string | null;
  clockWarning: string | null;
  theme: 'night' | 'day';
  onSaveDeviceToken: (token: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRetryMutation: (mutationId: string) => Promise<void>;
  onForceDiscardDevice: (approver: LocalUser) => Promise<void>;
}

export function K9SyncStatus({
  outbox,
  users,
  isOffline,
  deviceToken,
  lastSyncMessage,
  clockWarning,
  theme,
  onSaveDeviceToken,
  onSyncNow,
  onRetryMutation,
  onForceDiscardDevice,
}: K9SyncStatusProps) {
  const isNight = theme === 'night';
  const [tokenInput, setTokenInput] = useState(deviceToken);
  const [syncing, setSyncing] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const pending = outbox.filter((m) => m.status === 'pending');
  const applied = outbox.filter((m) => m.status === 'applied' || m.status === 'duplicate');
  const rejected = outbox.filter((m) => m.status === 'rejected');

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncNow();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl p-4 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">K9 · Status Sinkronisasi Offline</h1>
          <p className="text-xs opacity-70 mt-1">
            Seluruh transaksi disimpan lokal di IndexedDB (Dexie) dan dikirim berurutan ke <code>/api/v1/sync/push</code>.
          </p>
        </div>

        <button
          type="button"
          disabled={syncing || isOffline}
          onClick={handleSync}
          className="inline-flex items-center gap-2 rounded-full bg-[#D9A66C] px-5 py-2.5 text-xs font-bold text-[#1A100A] shadow-md transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div className="flex items-center gap-2 text-xs text-amber-400 font-semibold">
            <Clock className="h-4 w-4" />
            <span>Menunggu Kirim (Pending)</span>
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">{pending.length}</div>
        </div>
        <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
            <CheckCircle2 className="h-4 w-4" />
            <span>Tersinkron (Applied)</span>
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">{applied.length}</div>
        </div>
        <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div className="flex items-center gap-2 text-xs text-red-400 font-semibold">
            <AlertCircle className="h-4 w-4" />
            <span>Ditolak (Perlu Aksi)</span>
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">{rejected.length}</div>
        </div>
      </div>

      {clockWarning && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-xs font-semibold text-amber-300 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{clockWarning}</span>
        </div>
      )}

      {lastSyncMessage && (
        <div className="rounded-2xl border border-[#D9A66C]/30 bg-[#D9A66C]/10 px-4 py-3 text-xs">
          {lastSyncMessage}
        </div>
      )}

      {/* Device Token Pairing */}
      <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
        <div className="flex items-center gap-2 text-xs font-semibold text-[#D9A66C] mb-2">
          <KeyRound className="h-4 w-4" />
          <span>Token Perangkat (X-Device-Token)</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Tempel token dari POST /api/v1/auth/devices untuk sinkronisasi ke backend..."
            className={`flex-1 min-w-[240px] rounded-xl px-3.5 py-2 text-xs font-mono outline-none ${
              isNight ? 'bg-black/35 border border-white/15' : 'bg-white border border-[#1A100A]/15'
            }`}
          />
          <button
            type="button"
            onClick={() => onSaveDeviceToken(tokenInput.trim())}
            className={`rounded-full px-4 py-2 text-xs font-semibold cursor-pointer ${
              isNight ? 'bg-white/10 hover:bg-white/15' : 'bg-[#1A100A]/10 hover:bg-[#1A100A]/15'
            }`}
          >
            Simpan Token
          </button>
          <button
            type="button"
            disabled={isOffline}
            title={
              isOffline
                ? 'Paksa keluar perangkat hanya dapat dilakukan saat online (TDD §2.7)'
                : 'Buang antrean tertunda & cabut perangkat dengan PIN Manajer'
            }
            onClick={() => setShowDiscardModal(true)}
            className="rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-400 px-4 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Paksa Keluar &amp; Buang Antrean
          </button>
        </div>
      </div>

      <ManagerPinModal
        open={showDiscardModal}
        title="Paksa Keluar Perangkat (Buang Antrean)"
        description={`Aksi ini membuang ${pending.length} mutasi tertunda, mencabut token perangkat ini di server (device.discard), dan keluar ke layar K1. Wajib PIN Manajer/Pemilik.`}
        requiredPermission="admin:devices"
        users={users}
        theme={theme}
        onCancel={() => setShowDiscardModal(false)}
        onApprove={(approver) => {
          setShowDiscardModal(false);
          void onForceDiscardDevice(approver);
        }}
      />

      {/* Outbox Table */}
      <div className={`rounded-3xl overflow-hidden ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
        <div className="px-5 py-4 border-b border-white/10 font-semibold text-sm">
          Antrean Mutasi Perangkat ({outbox.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="opacity-65 border-b border-white/10">
              <tr>
                <th className="px-5 py-3">Seq</th>
                <th className="px-5 py-3">Perintah</th>
                <th className="px-5 py-3">Aktor</th>
                <th className="px-5 py-3">Waktu</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {outbox.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center opacity-60">
                    Belum ada mutasi tercatat di perangkat ini.
                  </td>
                </tr>
              ) : (
                [...outbox]
                  .sort((a, b) => b.seq - a.seq)
                  .map((m) => (
                    <tr key={m.mutationId}>
                      <td className="px-5 py-3 font-mono tabular-nums">#{m.seq}</td>
                      <td className="px-5 py-3 font-semibold">
                        <div>{m.type}</div>
                        {m.retryOf && (
                          <div className="text-[10px] opacity-60 font-mono">
                            retryOf: {m.retryOf.slice(0, 8)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3">{m.actorName}</td>
                      <td className="px-5 py-3 tabular-nums opacity-75">
                        {new Date(m.occurredAt).toLocaleTimeString('id-ID')}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            m.status === 'pending'
                              ? 'bg-amber-500/20 text-amber-300'
                              : m.status === 'rejected'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {m.status === 'pending'
                            ? 'Menunggu'
                            : m.status === 'rejected'
                              ? 'Ditolak'
                              : 'Tersinkron'}
                        </span>
                        {m.errorCode && (
                          <div className="mt-1 text-[11px] text-red-300">
                            {m.errorCode}: {m.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {m.status === 'rejected' && (
                          <button
                            type="button"
                            onClick={() => onRetryMutation(m.mutationId)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#D9A66C] px-3 py-1 text-[11px] font-bold text-[#1A100A] cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Kirim Ulang</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
