import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, Pencil, Plus, Radio, Trash2 } from 'lucide-react';
import { findRateCoverageGaps, parseTimeToOpMinutes } from '@coffee-and-cue/shared';
import {
  api,
  formatRp,
  type ApiPlayTable,
  type ApiRatePlan,
} from '../lib/api.js';
import { useRealtimeConnected, useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

function formatTickMinute(opMin: number): string {
  const wrapped = ((opMin % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

export function A8TablesRates() {
  const [tables, setTables] = useState<ApiPlayTable[]>([]);
  const [ratePlans, setRatePlans] = useState<ApiRatePlan[]>([]);
  const [openTime, setOpenTime] = useState('10:00');
  const [closeTime, setCloseTime] = useState('02:00');
  const [dayStartHour, setDayStartHour] = useState(6);
  const [previewTableType, setPreviewTableType] = useState<'regular' | 'vip'>('regular');
  const [previewDayType, setPreviewDayType] = useState<'weekday' | 'weekend'>('weekday');
  const sseConnected = useRealtimeConnected(true);

  // Add Table state
  const [newCode, setNewCode] = useState('');
  const [newType, setNewType] = useState<'regular' | 'vip'>('regular');
  const [newTaxCategory, setNewTaxCategory] = useState<'hiburan' | 'hiburan_khusus'>('hiburan');
  const [newRelayId, setNewRelayId] = useState('');

  // Edit Table state
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [editTableCode, setEditTableCode] = useState('');
  const [editTableType, setEditTableType] = useState<'regular' | 'vip'>('regular');
  const [editTableTax, setEditTableTax] = useState<'hiburan' | 'hiburan_khusus'>('hiburan');
  const [editTableRelay, setEditTableRelay] = useState('');
  const [editTableActive, setEditTableActive] = useState(true);

  // Add Rate Plan state
  const [rpName, setRpName] = useState('');
  const [rpTableType, setRpTableType] = useState<'regular' | 'vip'>('regular');
  const [rpDayType, setRpDayType] = useState<'weekday' | 'weekend' | 'all'>('weekday');
  const [rpStart, setRpStart] = useState('10:00');
  const [rpEnd, setRpEnd] = useState('18:00');
  const [rpPriceText, setRpPriceText] = useState('45000');

  // Edit Rate Plan state
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editRpName, setEditRpName] = useState('');
  const [editRpTableType, setEditRpTableType] = useState<'regular' | 'vip'>('regular');
  const [editRpDayType, setEditRpDayType] = useState<'weekday' | 'weekend' | 'all'>('weekday');
  const [editRpStart, setEditRpStart] = useState('10:00');
  const [editRpEnd, setEditRpEnd] = useState('18:00');
  const [editRpPriceText, setEditRpPriceText] = useState('45000');

  const [confirmDelTableId, setConfirmDelTableId] = useState<string | null>(null);
  const [confirmDelPlanId, setConfirmDelPlanId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [tRes, rRes, sRes] = await Promise.all([
        api.getLiveTables(),
        api.getRatePlans(),
        api.getSettings().catch(() => ({ settings: {} as Record<string, unknown> })),
      ]);
      setTables(tRes.tables);
      setRatePlans(rRes.ratePlans);
      const s = sRes.settings;
      if (typeof s.open_time === 'string' && s.open_time.trim()) setOpenTime(s.open_time.trim());
      if (typeof s.close_time === 'string' && s.close_time.trim()) setCloseTime(s.close_time.trim());
      if (typeof s.day_start_hour === 'number' && Number.isInteger(s.day_start_hour)) {
        setDayStartHour(s.day_start_hour);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data meja dan tarif.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeRefresh(['table.updated', 'master.changed'], load, true);

  const opWindow = useMemo(() => {
    const startMin = parseTimeToOpMinutes(openTime, dayStartHour);
    const endMin = parseTimeToOpMinutes(closeTime, dayStartHour);
    const span = Math.max(60, endMin - startMin);
    const step = span / 4;
    const ticks = [0, 1, 2, 3, 4].map((i) => formatTickMinute(Math.round(startMin + i * step)));
    return { startMin, endMin, span, ticks };
  }, [openTime, closeTime, dayStartHour]);

  const timelineBlocks = useMemo(() => {
    return ratePlans
      .filter(
        (p) =>
          p.tableType === previewTableType &&
          (p.dayType === previewDayType || p.dayType === 'all')
      )
      .map((p) => {
        const s = parseTimeToOpMinutes(p.startTime, dayStartHour);
        const e = parseTimeToOpMinutes(p.endTime, dayStartHour);
        const leftPct = Math.max(0, ((s - opWindow.startMin) / opWindow.span) * 100);
        const widthPct = Math.min(100 - leftPct, Math.max(0, ((e - s) / opWindow.span) * 100));
        return { plan: p, leftPct, widthPct };
      });
  }, [ratePlans, previewTableType, previewDayType, dayStartHour, opWindow]);

  const allCoverageGaps = useMemo(
    () =>
      findRateCoverageGaps(ratePlans, {
        openTime,
        closeTime,
        operationalDayStartHour: dayStartHour,
      }),
    [ratePlans, openTime, closeTime, dayStartHour]
  );

  const activeGaps = useMemo(
    () =>
      allCoverageGaps
        .filter((g) => g.tableType === previewTableType && g.dayType === previewDayType)
        .map((g) => {
          const leftPct = Math.max(0, ((g.startOpMinute - opWindow.startMin) / opWindow.span) * 100);
          const widthPct = Math.min(
            100 - leftPct,
            Math.max(0, ((g.endOpMinute - g.startOpMinute) / opWindow.span) * 100)
          );
          return { gap: g, leftPct, widthPct };
        }),
    [allCoverageGaps, previewTableType, previewDayType, opWindow]
  );

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await api.createTable({
        code: newCode.trim().toUpperCase(),
        type: newType,
        taxCategory: newTaxCategory,
        relayId: newRelayId.trim() || null,
        active: true,
      });
      setNewCode('');
      setNewRelayId('');
      setNotice('Meja baru ditambahkan dan disiarkan ke POS.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah meja');
    }
  };

  const startEditTable = (t: ApiPlayTable) => {
    setEditingTableId(t.id);
    setEditTableCode(t.code);
    setEditTableType(t.type);
    setEditTableTax(t.taxCategory ?? 'hiburan');
    setEditTableRelay(t.relayId ?? '');
    setEditTableActive(t.active);
    setError(null);
  };

  const handleSaveTableEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTableId || !editTableCode.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await api.updateTable(editingTableId, {
        code: editTableCode.trim().toUpperCase(),
        type: editTableType,
        taxCategory: editTableTax,
        relayId: editTableRelay.trim() || null,
        active: editTableActive,
      });
      setEditingTableId(null);
      setNotice('Konfigurasi meja diperbarui.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui meja');
    }
  };

  const startEditPlan = (p: ApiRatePlan) => {
    setEditingPlanId(p.id);
    setEditRpName(p.name);
    setEditRpTableType(p.tableType);
    setEditRpDayType(p.dayType);
    setEditRpStart(p.startTime);
    setEditRpEnd(p.endTime);
    setEditRpPriceText(String(p.pricePerHour));
    setError(null);
  };

  const handleSavePlanEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlanId) return;
    const pricePerHour = Number.parseInt(editRpPriceText.replace(/\D/g, '') || '0', 10);
    if (!editRpName.trim() || pricePerHour <= 0) return;
    setError(null);
    setNotice(null);
    try {
      await api.updateRatePlan(editingPlanId, {
        name: editRpName.trim(),
        tableType: editRpTableType,
        dayType: editRpDayType,
        startTime: editRpStart,
        endTime: editRpEnd,
        pricePerHour,
      });
      setEditingPlanId(null);
      setNotice('Paket tarif diperbarui & tervalidasi tanpa tumpang tindih.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui paket tarif');
    }
  };

  const handleDeleteTable = async (t: ApiPlayTable) => {
    if (confirmDelTableId !== t.id) {
      setConfirmDelTableId(t.id);
      window.setTimeout(() => setConfirmDelTableId((c) => (c === t.id ? null : c)), 4000);
      return;
    }
    setConfirmDelTableId(null);
    setError(null);
    try {
      await api.deleteTable(t.id);
      setNotice(`Meja ${t.code} dihapus.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus meja');
    }
  };

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const pricePerHour = Number.parseInt(rpPriceText.replace(/\D/g, '') || '0', 10);
    if (!rpName.trim() || pricePerHour <= 0) return;
    setError(null);
    setNotice(null);
    try {
      await api.createRatePlan({
        name: rpName.trim(),
        tableType: rpTableType,
        dayType: rpDayType,
        startTime: rpStart,
        endTime: rpEnd,
        pricePerHour,
      });
      setRpName('');
      setNotice('Paket tarif baru tersimpan & tervalidasi tanpa tumpang tindih.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tarif tidak valid atau tumpang tindih');
    }
  };

  const handleDeletePlan = async (p: ApiRatePlan) => {
    if (confirmDelPlanId !== p.id) {
      setConfirmDelPlanId(p.id);
      window.setTimeout(() => setConfirmDelPlanId((c) => (c === p.id ? null : c)), 4000);
      return;
    }
    setConfirmDelPlanId(null);
    setError(null);
    try {
      await api.deleteRatePlan(p.id);
      setNotice(`Paket tarif ${p.name} dihapus.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus tarif');
    }
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Meja Biliar &amp; Paket Tarif Jam Main
          </div>
          <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
            Konfigurasi meja &amp;{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
              garis waktu
            </em>{' '}
            tarif 24 jam
          </h1>
          <p className="mt-1 text-xs text-[#faecdc]/65">
            Setiap perubahan otomatis dicek agar jadwal tarif tidak bentrok dan langsung tampil di
            denah meja kasir.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold border self-start sm:self-center ${
            sseConnected
              ? 'bg-[#163B28]/50 border-[#5EB585]/45 text-[#5EB585]'
              : 'bg-white/10 border-white/20 text-[#faecdc]/75'
          }`}
        >
          <Radio className={`w-3.5 h-3.5 ${sseConnected ? 'animate-pulse' : ''}`} />
          <span>{sseConnected ? 'Realtime Terhubung' : 'Menghubungkan...'}</span>
        </span>
      </section>

      {error && (
        <div className="rounded-2xl bg-rose-600/12 border border-rose-600/25 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl bg-[#163B28] text-[#F5ECE2] px-4 py-2.5 text-xs font-semibold">
          {notice}
        </div>
      )}

      {/* 24-Hour Operational Timeline Preview */}
      <section className="admin-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#a0673f]" />
            <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
              Pratinjau Garis Waktu Tarif ({openTime} - {closeTime})
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="inline-flex rounded-full bg-[#2a1d15]/8 p-1">
              {(['regular', 'vip'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPreviewTableType(t)}
                  className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${
                    previewTableType === t ? 'bg-[#3a2619] text-[#f0cfa6]' : 'text-[#594336]'
                  }`}
                >
                  {t === 'vip' ? 'VIP' : 'Reguler'}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-full bg-[#2a1d15]/8 p-1">
              {(['weekday', 'weekend'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setPreviewDayType(d)}
                  className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${
                    previewDayType === d ? 'bg-[#3a2619] text-[#f0cfa6]' : 'text-[#594336]'
                  }`}
                >
                  {d === 'weekday' ? 'Hari Kerja' : 'Akhir Pekan'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="relative h-14 rounded-2xl bg-[#2a1d15]/8 overflow-hidden border border-[#2a1d15]/10">
            {timelineBlocks.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-rose-700 font-semibold">
                Belum ada paket tarif untuk kombinasi ini (kasir belum bisa membuka meja pada jadwal ini).
              </div>
            ) : (
              <>
                {timelineBlocks.map(({ plan, leftPct, widthPct }, idx) => (
                  <div
                    key={plan.id}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={`absolute inset-y-1 rounded-xl px-3 flex flex-col justify-center overflow-hidden text-xs font-semibold shadow-sm ${
                      idx % 2 === 0
                        ? 'bg-[#3a2619] text-[#fbf1e6]'
                        : 'bg-[#C68B59] text-[#1A100A]'
                    }`}
                  >
                    <div className="truncate font-bold">{plan.name}</div>
                    <div className="text-[10px] opacity-85 tabular-nums truncate">
                      {plan.startTime}-{plan.endTime} · {formatRp(plan.pricePerHour)}/jam
                    </div>
                  </div>
                ))}
                {activeGaps.map(({ gap, leftPct, widthPct }) => (
                  <div
                    key={`${gap.tableType}-${gap.dayType}-${gap.startTime}-${gap.endTime}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    title={`Jam belum bertarif: ${gap.startTime} - ${gap.endTime}`}
                    className="absolute inset-y-1 rounded-xl border-2 border-dashed border-rose-600 bg-rose-600/15 px-2 flex flex-col justify-center overflow-hidden text-[10px] font-bold text-rose-800"
                  >
                    <div className="truncate">Celah Tarif!</div>
                    <div className="tabular-nums truncate">
                      {gap.startTime}-{gap.endTime}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
          <div className="flex justify-between text-[11px] font-semibold text-[#635347] tabular-nums px-1">
            {opWindow.ticks.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          {allCoverageGaps.length > 0 && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-600/35 bg-rose-600/10 px-4 py-3 text-xs text-rose-900 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  Peringatan: Ditemukan {allCoverageGaps.length} celah jam operasional tanpa tarif!
                </div>
                <p className="text-[11px] leading-relaxed">
                  Kasir tidak bisa menagih sesi biliar jika melewati jam kosong berikut:{' '}
                  {allCoverageGaps
                    .slice(0, 4)
                    .map(
                      (g) =>
                        `${g.tableType === 'vip' ? 'VIP' : 'Reguler'} (${g.dayType === 'weekend' ? 'Akhir Pekan' : 'Hari Kerja'}) ${g.startTime}-${g.endTime}`
                    )
                    .join(' · ')}
                  {allCoverageGaps.length > 4 ? ` (+${allCoverageGaps.length - 4} lainnya)` : ''}.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Rate Plans CRUD */}
        <section className="lg:col-span-7 admin-card p-5 space-y-4">
          <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">Daftar Paket Tarif</h2>

          <form onSubmit={handleAddPlan} className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <input
              type="text"
              required
              value={rpName}
              onChange={(e) => setRpName(e.target.value)}
              placeholder="Nama paket tarif"
              className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            />
            <select
              value={rpTableType}
              onChange={(e) => setRpTableType(e.target.value as 'regular' | 'vip')}
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs outline-none"
            >
              <option value="regular">Reguler</option>
              <option value="vip">VIP</option>
            </select>
            <select
              value={rpDayType}
              onChange={(e) => setRpDayType(e.target.value as 'weekday' | 'weekend' | 'all')}
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs outline-none"
            >
              <option value="weekday">Hari Kerja</option>
              <option value="weekend">Akhir Pekan</option>
              <option value="all">Semua Hari</option>
            </select>
            <input
              type="text"
              value={rpStart}
              onChange={(e) => setRpStart(e.target.value)}
              placeholder="10:00"
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs tabular-nums outline-none"
            />
            <input
              type="text"
              value={rpEnd}
              onChange={(e) => setRpEnd(e.target.value)}
              placeholder="18:00"
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs tabular-nums outline-none"
            />
            <input
              type="text"
              inputMode="numeric"
              value={rpPriceText}
              onChange={(e) => setRpPriceText(e.target.value.replace(/\D/g, ''))}
              placeholder="Rp / jam"
              className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums outline-none"
            />
            <button
              type="submit"
              className="col-span-3 rounded-xl text-xs font-bold text-[#3b1a08] inline-flex items-center justify-center gap-1 cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Paket Tarif</span>
            </button>
          </form>

          {editingPlanId && (
            <form
              onSubmit={handleSavePlanEdit}
              className="rounded-2xl bg-[#fbf5ec] border border-[#a0673f]/30 p-3.5 grid grid-cols-6 gap-2"
            >
              <div className="col-span-6 flex items-center justify-between text-xs font-bold text-[#2a1d15]">
                <span>Ubah Paket Tarif</span>
                <button
                  type="button"
                  onClick={() => setEditingPlanId(null)}
                  className="text-[11px] font-semibold text-[#8a786b] cursor-pointer"
                >
                  Batal
                </button>
              </div>
              <input
                type="text"
                required
                value={editRpName}
                onChange={(e) => setEditRpName(e.target.value)}
                className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs outline-none"
              />
              <select
                value={editRpTableType}
                onChange={(e) => setEditRpTableType(e.target.value as 'regular' | 'vip')}
                className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs outline-none"
              >
                <option value="regular">Reguler</option>
                <option value="vip">VIP</option>
              </select>
              <select
                value={editRpDayType}
                onChange={(e) => setEditRpDayType(e.target.value as 'weekday' | 'weekend' | 'all')}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-xs outline-none"
              >
                <option value="weekday">Hari Kerja</option>
                <option value="weekend">Akhir Pekan</option>
                <option value="all">Semua Hari</option>
              </select>
              <input
                type="time"
                value={editRpStart}
                onChange={(e) => setEditRpStart(e.target.value)}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-xs tabular-nums outline-none"
              />
              <input
                type="time"
                value={editRpEnd}
                onChange={(e) => setEditRpEnd(e.target.value)}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-xs tabular-nums outline-none"
              />
              <input
                type="text"
                inputMode="numeric"
                value={editRpPriceText}
                onChange={(e) => setEditRpPriceText(e.target.value.replace(/\D/g, ''))}
                className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-bold tabular-nums outline-none"
              />
              <button
                type="submit"
                className="col-span-3 rounded-xl bg-[#3a2619] text-[#f0cfa6] text-xs font-bold py-1.5 cursor-pointer"
              >
                Simpan Tarif
              </button>
            </form>
          )}

          <div className="divide-y divide-[#2a1d15]/8 text-xs">
            {ratePlans.map((p) => (
              <div key={p.id} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#2a1d15]">{p.name}</div>
                  <div className="text-[11px] text-[#8a786b] tabular-nums">
                    {p.tableType.toUpperCase()} · {p.dayType} · {p.startTime}–{p.endTime}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold tabular-nums text-[#2a1d15]">
                    {formatRp(p.pricePerHour)}/jam
                  </span>
                  <button
                    type="button"
                    onClick={() => startEditPlan(p)}
                    aria-label={`Ubah tarif ${p.name}`}
                    className="p-1.5 rounded-full bg-[#2a1d15]/8 hover:bg-[#2a1d15]/15 text-[#2a1d15] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlan(p)}
                    className={`rounded-full inline-flex items-center gap-1 transition cursor-pointer ${
                      confirmDelPlanId === p.id
                        ? 'bg-rose-600 text-white px-3 py-1 text-[11px] font-bold'
                        : 'p-1.5 text-rose-700 bg-rose-500/12 hover:bg-rose-500/20'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {confirmDelPlanId === p.id && <span>Yakin Hapus?</span>}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Right: Master Tables CRUD */}
        <section className="lg:col-span-5 admin-card p-5 space-y-4">
          <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
            Daftar Meja ({tables.length})
          </h2>

          <form onSubmit={handleAddTable} className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="Kode (M09 / V03)"
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold outline-none"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as 'regular' | 'vip')}
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              <option value="regular">Reguler</option>
              <option value="vip">VIP</option>
            </select>
            <select
              value={newTaxCategory}
              onChange={(e) => setNewTaxCategory(e.target.value as 'hiburan' | 'hiburan_khusus')}
              className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              <option value="hiburan">PBJT Hiburan</option>
              <option value="hiburan_khusus">PBJT Hiburan Khusus</option>
            </select>
            <details className="col-span-2 rounded-xl bg-[#2a1d15]/[0.03] border border-[#2a1d15]/10 px-3 py-2">
              <summary className="text-[11px] font-semibold text-[#6a5546] cursor-pointer select-none">
                Opsi Lanjutan (Kontrol Lampu Otomatis)
              </summary>
              <input
                type="text"
                value={newRelayId}
                onChange={(e) => setNewRelayId(e.target.value)}
                placeholder="ID sakelar lampu otomatis (opsional)"
                className="mt-2 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-mono outline-none"
              />
            </details>
            <button
              type="submit"
              className="col-span-2 rounded-xl bg-[#3a2619] text-[#f0cfa6] px-3.5 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Meja Baru</span>
            </button>
          </form>

          {editingTableId && (
            <form
              onSubmit={handleSaveTableEdit}
              className="rounded-2xl bg-[#fbf5ec] border border-[#a0673f]/30 p-3.5 grid grid-cols-2 gap-2"
            >
              <div className="col-span-2 flex items-center justify-between text-xs font-bold text-[#2a1d15]">
                <span>Ubah Meja</span>
                <button
                  type="button"
                  onClick={() => setEditingTableId(null)}
                  className="text-[11px] font-semibold text-[#8a786b] cursor-pointer"
                >
                  Batal
                </button>
              </div>
              <input
                type="text"
                required
                value={editTableCode}
                onChange={(e) => setEditTableCode(e.target.value)}
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-semibold outline-none"
              />
              <select
                value={editTableType}
                onChange={(e) => setEditTableType(e.target.value as 'regular' | 'vip')}
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs outline-none"
              >
                <option value="regular">Reguler</option>
                <option value="vip">VIP</option>
              </select>
              <select
                value={editTableTax}
                onChange={(e) => setEditTableTax(e.target.value as 'hiburan' | 'hiburan_khusus')}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs outline-none"
              >
                <option value="hiburan">PBJT Hiburan</option>
                <option value="hiburan_khusus">PBJT Hiburan Khusus</option>
              </select>
              <details
                open={Boolean(editTableRelay)}
                className="col-span-2 rounded-xl bg-white/70 border border-[#2a1d15]/10 px-3 py-1.5"
              >
                <summary className="text-[11px] font-semibold text-[#6a5546] cursor-pointer select-none">
                  Opsi Lanjutan (Kontrol Lampu Otomatis)
                </summary>
                <input
                  type="text"
                  value={editTableRelay}
                  onChange={(e) => setEditTableRelay(e.target.value)}
                  placeholder="ID sakelar lampu otomatis (opsional)"
                  className="mt-2 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-mono outline-none"
                />
              </details>
              <label className="col-span-2 inline-flex items-center gap-2 text-xs font-semibold text-[#2a1d15]">
                <input
                  type="checkbox"
                  checked={editTableActive}
                  onChange={(e) => setEditTableActive(e.target.checked)}
                />
                <span>Meja Aktif untuk Disewa</span>
              </label>
              <button
                type="submit"
                className="col-span-2 rounded-xl bg-[#3a2619] text-[#f0cfa6] py-1.5 text-xs font-bold cursor-pointer"
              >
                Simpan Perubahan Meja
              </button>
            </form>
          )}

          <div className="divide-y divide-[#2a1d15]/8 text-xs">
            {tables.map((t) => (
              <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#2a1d15]">
                    Meja {t.code}{' '}
                    <span className="text-[10px] uppercase text-[#a0673f] font-bold">
                      ({t.type === 'vip' ? 'VIP' : 'Reguler'})
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8a786b]">
                    {t.status === 'occupied'
                      ? t.activeSession?.plannedMinutes
                        ? `Timer Mundur · Paket ${t.activeSession.plannedMinutes} mnt`
                        : 'Waktu Bebas · Sedang bermain'
                      : 'Tersedia'}
                    {t.taxCategory
                      ? ` · ${t.taxCategory === 'hiburan_khusus' ? 'PBJT Hiburan Khusus' : 'PBJT Hiburan'}`
                      : ''}
                    {t.relayId ? ` · Lampu Otomatis: ${t.relayId}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      t.status === 'occupied'
                        ? 'bg-[#163B28]/18 text-[#163B28]'
                        : 'bg-[#2a1d15]/8 text-[#594336]'
                    }`}
                  >
                    {t.status === 'occupied' ? 'Aktif' : 'Kosong'}
                  </span>
                  <button
                    type="button"
                    onClick={() => startEditTable(t)}
                    aria-label={`Ubah meja ${t.code}`}
                    className="p-1.5 rounded-full bg-[#2a1d15]/8 hover:bg-[#2a1d15]/15 text-[#2a1d15] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTable(t)}
                    className={`rounded-full inline-flex items-center gap-1 transition cursor-pointer ${
                      confirmDelTableId === t.id
                        ? 'bg-rose-600 text-white px-3 py-1 text-[11px] font-bold'
                        : 'p-1.5 text-rose-700 bg-rose-500/12 hover:bg-rose-500/20'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {confirmDelTableId === t.id && <span>Yakin?</span>}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
