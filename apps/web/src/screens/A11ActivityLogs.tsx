import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, ShieldAlert } from 'lucide-react';
import { api, type ApiActivityLog } from '../lib/api.js';
import {
  formatActivityAction,
  formatActivityDetails,
  formatActivityEntity,
  isDestructiveActivity,
} from '../lib/activityFormatter.js';
import { useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

const ACTION_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Semua Aksi' },
  { value: 'order.void', label: 'Batalkan Pesanan' },
  { value: 'order.item_void', label: 'Batal Item' },
  { value: 'discount', label: 'Diskon' },
  { value: 'receipt.reprint', label: 'Cetak Ulang' },
  { value: 'stock.', label: 'Stok & HPP' },
  { value: 'table.', label: 'Meja Biliar' },
  { value: 'rate_plan.', label: 'Tarif Meja' },
  { value: 'menu.', label: 'Menu & Resep' },
  { value: 'shift.', label: 'Shift Kasir' },
  { value: 'settings.', label: 'Pengaturan' },
  { value: 'user.', label: 'Pengguna' },
  { value: 'device.', label: 'Perangkat' },
];

export const A11ActivityLogs: React.FC = () => {
  const [logs, setLogs] = useState<ApiActivityLog[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [userOptions, setUserOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getUsers()
      .then((res) => setUserOptions(res.users.map((u) => ({ id: u.id, name: u.name }))))
      .catch(() => {
        // Manager role cannot call /users directly; fallback actors are collected from logs below
      });
  }, []);

  const loadLogs = useCallback(
    async (appendCursor?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getActivityLogs({
          userId: userFilter || undefined,
          action: actionFilter || undefined,
          from: from || undefined,
          to: to || undefined,
          limit: 50,
          cursor: appendCursor,
        });
        if (appendCursor) {
          setLogs((prev) => {
            const seen = new Set(prev.map((l) => l.id));
            return [...prev, ...res.logs.filter((l) => !seen.has(l.id))];
          });
        } else {
          setLogs(res.logs);
        }
        setUserOptions((prev) => {
          const map = new Map(prev.map((u) => [u.id, u.name]));
          for (const l of res.logs) {
            if (l.userId && l.userName && !map.has(l.userId)) {
              map.set(l.userId, l.userName);
            }
          }
          return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
        });
        setNextCursor(res.nextCursor);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat log aktivitas');
      } finally {
        setLoading(false);
      }
    },
    [userFilter, actionFilter, from, to]
  );

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useRealtimeRefresh(
    ['order.updated', 'table.updated', 'master.changed', 'sync.status'],
    () => loadLogs(),
    true
  );

  const handleExportCsv = async () => {
    const qs = new URLSearchParams({ format: 'csv' });
    if (userFilter) qs.set('userId', userFilter);
    if (actionFilter) qs.set('action', actionFilter);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    try {
      await api.downloadCsv(`/api/v1/activity-logs?${qs}`, 'log-aktivitas.csv');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh CSV log');
    }
  };

  return (
    <div className="space-y-4">
      <div className="admin-hero p-5 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Riwayat Aktivitas &amp; Keamanan
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#fbf1e6] mt-0.5">
            Log Aktivitas Sistem (Terbaru Dulu)
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="min-h-[38px] px-4 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ekspor CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void loadLogs()}
            aria-label="Muat ulang log"
            className="w-9 h-9 rounded-full border border-white/15 hover:bg-white/10 grid place-items-center text-[#faecdc] cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="admin-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {ACTION_FILTERS.map((f) => (
            <button
              key={f.value || 'all'}
              type="button"
              onClick={() => setActionFilter(f.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                actionFilter === f.value
                  ? 'bg-[#2e1f17] text-[#fbf1e6]'
                  : 'bg-[#2a1d15]/[0.05] text-[#6a5546] hover:text-[#2a1d15]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Filter pengguna"
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15]"
          >
            <option value="">Semua Pengguna</option>
            {userOptions.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15] tabular-nums"
          />
          <span className="text-[#8a786b]">s/d</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15] tabular-nums"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-600/12 border border-rose-600/25 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {/* Log List */}
      <div className="admin-card overflow-hidden">
        <div className="divide-y divide-[#2a1d15]/8">
          {logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#8a786b]">
              Belum ada aktivitas yang cocok dengan filter.
            </div>
          ) : (
            logs.map((log) => {
              const details = formatActivityDetails(log.payload);
              return (
                <div
                  key={log.id}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white/60"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-full grid place-items-center shrink-0 ${
                        isDestructiveActivity(log.action)
                          ? 'bg-rose-600/15 text-rose-700'
                          : 'bg-[#f3e2cc] text-[#7a4a2b]'
                      }`}
                    >
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#2a1d15]">
                          {formatActivityAction(log.action)}
                        </span>
                        <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[#2a1d15]/8 text-[#6a5546] font-medium">
                          {formatActivityEntity(log.entity, log.entityId)}
                        </span>
                        {log.approverName && (
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[#163B28]/12 text-[#163B28] font-semibold">
                            Disetujui: {log.approverName}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {details.length > 0 ? (
                          details.map((item) => (
                            <span
                              key={item.key}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#2a1d15]/[0.045] px-2 py-0.5 text-[11px] text-[#6a5546]"
                            >
                              <span className="font-semibold text-[#2a1d15]">{item.label}:</span>
                              <span className="truncate max-w-[260px]">{item.value}</span>
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-[#8a786b]">Tanpa rincian tambahan</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-[11px] text-[#8a786b] tabular-nums pl-11 sm:pl-0">
                    <div className="font-semibold text-[#2a1d15]">{log.userName}</div>
                    <div>{new Date(log.createdAt).toLocaleString('id-ID')}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {nextCursor && (
          <div className="p-3.5 border-t border-[#2a1d15]/8 text-center">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadLogs(nextCursor)}
              className="px-4 py-2 rounded-full bg-[#2e1f17] text-[#fbf1e6] text-xs font-semibold hover:bg-[#4a3122] transition-colors cursor-pointer"
            >
              {loading ? 'Memuat...' : 'Muat Lebih Banyak'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
