import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Clock, Pencil, Plus, Radio, Save, Trash2 } from 'lucide-react';
import { findRateCoverageGaps, parseTimeToOpMinutes } from '@coffee-and-cue/shared';
import {
  api,
  formatRp,
  type ApiPlayTable,
  type ApiRatePlan,
  type AuthUser,
} from '../lib/api.js';
import { CurrencyInput } from '../components/CurrencyInput.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';
import { useRealtimeConnected, useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

interface A8TablesRatesProps {
  currentUser?: AuthUser;
}

const DAY_TYPE_LABELS: Record<'weekday' | 'weekend' | 'all', string> = {
  weekday: 'Hari Kerja',
  weekend: 'Akhir Pekan',
  all: 'Semua Hari',
};

function formatTickMinute(opMin: number): string {
  const wrapped = ((opMin % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

export function A8TablesRates({ currentUser }: A8TablesRatesProps) {
  const isOwner = currentUser?.role === 'owner';
  const [tables, setTables] = useState<ApiPlayTable[]>([]);
  const [ratePlans, setRatePlans] = useState<ApiRatePlan[]>([]);
  const [openTime, setOpenTime] = useState('10:00');
  const [closeTime, setCloseTime] = useState('02:00');
  const [dayStartHour, setDayStartHour] = useState(6);
  const [sessionMinMinutes, setSessionMinMinutes] = useState('60');
  const [sessionRoundUpMinutes, setSessionRoundUpMinutes] = useState('15');
  const [holidaysText, setHolidaysText] = useState('');
  const [showRulesPanel, setShowRulesPanel] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [previewTableType, setPreviewTableType] = useState<'regular' | 'vip'>('regular');
  const [previewDayType, setPreviewDayType] = useState<'weekday' | 'weekend'>('weekday');
  const sseConnected = useRealtimeConnected(true);

  // Add Table state
  const [newCode, setNewCode] = useState('');
  const [newType, setNewType] = useState<'regular' | 'vip'>('regular');
  const [newTaxCategory, setNewTaxCategory] = useState<'hiburan' | 'hiburan_khusus'>('hiburan');

  // Edit Table state
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [editTableVersion, setEditTableVersion] = useState<number | undefined>(undefined);
  const [editTableCode, setEditTableCode] = useState('');
  const [editTableType, setEditTableType] = useState<'regular' | 'vip'>('regular');
  const [editTableTax, setEditTableTax] = useState<'hiburan' | 'hiburan_khusus'>('hiburan');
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
  const [editPlanVersion, setEditPlanVersion] = useState<number | undefined>(undefined);
  const [editRpName, setEditRpName] = useState('');
  const [editRpTableType, setEditRpTableType] = useState<'regular' | 'vip'>('regular');
  const [editRpDayType, setEditRpDayType] = useState<'weekday' | 'weekend' | 'all'>('weekday');
  const [editRpStart, setEditRpStart] = useState('10:00');
  const [editRpEnd, setEditRpEnd] = useState('18:00');
  const [editRpPriceText, setEditRpPriceText] = useState('45000');

  const [busyAction, setBusyAction] = useState(false);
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
      if (typeof s.session_minimum_minutes === 'number') {
        setSessionMinMinutes(String(s.session_minimum_minutes));
      }
      if (typeof s.session_round_up_minutes === 'number') {
        setSessionRoundUpMinutes(String(s.session_round_up_minutes));
      }
      if (Array.isArray(s.holidays)) {
        setHolidaysText(s.holidays.filter((v): v is string => typeof v === 'string').join(', '));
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
    const specificPlans = ratePlans.filter(
      (p) => p.tableType === previewTableType && p.dayType === previewDayType
    );
    const fallbackAllPlans = ratePlans.filter(
      (p) => p.tableType === previewTableType && p.dayType === 'all'
    );
    const activePlans = specificPlans.length > 0 ? specificPlans : fallbackAllPlans;
    return activePlans.map((p) => {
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

  const handleSaveBilliardRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || savingRules) return;
    const minM = Number.parseInt(sessionMinMinutes, 10);
    const roundM = Number.parseInt(sessionRoundUpMinutes, 10);
    if (!Number.isInteger(minM) || minM < 1 || minM > 480) {
      setError('Minimum durasi sesi harus antara 1 sampai 480 menit.');
      return;
    }
    if (!Number.isInteger(roundM) || roundM < 1 || roundM > 120) {
      setError('Pembulatan sesi harus antara 1 sampai 120 menit.');
      return;
    }
    const holidays = holidaysText
      .split(/[\n,]+/)
      .map((v) => v.trim())
      .filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v));
    setSavingRules(true);
    setError(null);
    setNotice(null);
    try {
      await api.putSettingsBulk([
        { key: 'open_time', value: openTime },
        { key: 'close_time', value: closeTime },
        { key: 'session_minimum_minutes', value: minM },
        { key: 'session_round_up_minutes', value: roundM },
        { key: 'holidays', value: holidays },
      ]);
      setNotice('Aturan jam buka biliar, pembulatan durasi, dan daftar hari libur tersimpan.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan aturan biliar.');
    } finally {
      setSavingRules(false);
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || busyAction) return;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      await api.createTable({
        code: newCode.trim().toUpperCase(),
        type: newType,
        taxCategory: newTaxCategory,
        active: true,
      });
      setNewCode('');
      setNotice('Meja baru ditambahkan dan disiarkan ke kasir.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah meja');
    } finally {
      setBusyAction(false);
    }
  };

  const startEditTable = (t: ApiPlayTable) => {
    setEditingTableId(t.id);
    setEditTableVersion(t.version);
    setEditTableCode(t.code);
    setEditTableType(t.type);
    setEditTableTax(t.taxCategory ?? 'hiburan');
    setEditTableActive(t.active);
    setError(null);
  };

  const handleSaveTableEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTableId || !editTableCode.trim() || busyAction) return;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateTable(editingTableId, {
        code: editTableCode.trim().toUpperCase(),
        type: editTableType,
        taxCategory: editTableTax,
        active: editTableActive,
        ...(editTableVersion !== undefined ? { version: editTableVersion } : {}),
      });
      setEditingTableId(null);
      setEditTableVersion(undefined);
      setNotice('Konfigurasi meja diperbarui.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui meja');
    } finally {
      setBusyAction(false);
    }
  };

  const startEditPlan = (p: ApiRatePlan) => {
    setEditingPlanId(p.id);
    setEditPlanVersion(p.version);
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
    if (!editingPlanId || busyAction) return;
    const pricePerHour = Number.parseInt(editRpPriceText.replace(/\D/g, '') || '0', 10);
    if (!editRpName.trim() || pricePerHour <= 0) return;
    setBusyAction(true);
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
        ...(editPlanVersion !== undefined ? { version: editPlanVersion } : {}),
      });
      setEditingPlanId(null);
      setEditPlanVersion(undefined);
      setNotice('Paket tarif diperbarui & tervalidasi tanpa tumpang tindih.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui paket tarif');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteTable = async (t: ApiPlayTable) => {
    if (busyAction) return;
    if (confirmDelTableId !== t.id) {
      setConfirmDelTableId(t.id);
      window.setTimeout(() => setConfirmDelTableId((c) => (c === t.id ? null : c)), 4000);
      return;
    }
    setConfirmDelTableId(null);
    setBusyAction(true);
    setError(null);
    try {
      await api.deleteTable(t.id);
      setNotice(`Meja ${t.code} dihapus.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus meja');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    const pricePerHour = Number.parseInt(rpPriceText.replace(/\D/g, '') || '0', 10);
    if (!rpName.trim() || pricePerHour <= 0) return;
    setBusyAction(true);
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
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeletePlan = async (p: ApiRatePlan) => {
    if (busyAction) return;
    if (confirmDelPlanId !== p.id) {
      setConfirmDelPlanId(p.id);
      window.setTimeout(() => setConfirmDelPlanId((c) => (c === p.id ? null : c)), 4000);
      return;
    }
    setConfirmDelPlanId(null);
    setBusyAction(true);
    setError(null);
    try {
      await api.deleteRatePlan(p.id);
      setNotice(`Paket tarif ${p.name} dihapus.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus tarif');
    } finally {
      setBusyAction(false);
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
        <FeedbackBanner
          tone="error"
          message={error}
          action={
            error.toLowerCase().includes('muat ulang')
              ? {
                  label: 'Muat Ulang Data',
                  onClick: () => {
                    setEditingTableId(null);
                    setEditingPlanId(null);
                    setError(null);
                    void load();
                  },
                }
              : undefined
          }
          onDismiss={() => setError(null)}
        />
      )}
      {notice && (
        <FeedbackBanner tone="success" message={notice} onDismiss={() => setNotice(null)} />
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

          {isOwner && (
            <div className="mt-3 pt-3 border-t border-[#2a1d15]/10">
              <button
                type="button"
                onClick={() => setShowRulesPanel((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7a4a2b] hover:text-[#2a1d15] cursor-pointer"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>
                  {showRulesPanel
                    ? 'Sembunyikan Aturan Jam, Pembulatan & Hari Libur'
                    : 'Atur Jam Buka, Minimum Sesi, Pembulatan & Hari Libur'}
                </span>
              </button>
              {showRulesPanel && (
                <form
                  onSubmit={handleSaveBilliardRules}
                  className="mt-3 rounded-2xl bg-[#fbf5ec] border border-[#2a1d15]/10 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5e4d41] mb-1">
                      Jam Buka
                    </label>
                    <input
                      type="time"
                      value={openTime}
                      onChange={(e) => setOpenTime(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5e4d41] mb-1">
                      Jam Tutup
                    </label>
                    <input
                      type="time"
                      value={closeTime}
                      onChange={(e) => setCloseTime(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5e4d41] mb-1">
                      Minimum Sesi (Menit)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={480}
                      step={1}
                      value={sessionMinMinutes}
                      onChange={(e) => setSessionMinMinutes(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5e4d41] mb-1">
                      Pembulatan (Menit)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      step={1}
                      value={sessionRoundUpMinutes}
                      onChange={(e) => setSessionRoundUpMinutes(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-[#5e4d41] mb-1">
                      Tanggal Hari Libur Nasional (tarif Akhir Pekan, pisahkan koma YYYY-MM-DD)
                    </label>
                    <input
                      type="text"
                      value={holidaysText}
                      onChange={(e) => setHolidaysText(e.target.value)}
                      placeholder="2026-01-01, 2026-08-17, 2026-12-25"
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingRules}
                    className="col-span-2 sm:col-span-1 min-h-[36px] rounded-xl bg-[#3a2619] text-[#f0cfa6] px-4 py-1.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingRules ? 'Menyimpan...' : 'Simpan Aturan'}</span>
                  </button>
                </form>
              )}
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
              className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
            />
            <select
              value={rpTableType}
              onChange={(e) => setRpTableType(e.target.value as 'regular' | 'vip')}
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs"
            >
              <option value="regular">Reguler</option>
              <option value="vip">VIP</option>
            </select>
            <select
              value={rpDayType}
              onChange={(e) => setRpDayType(e.target.value as 'weekday' | 'weekend' | 'all')}
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs"
            >
              <option value="weekday">Hari Kerja</option>
              <option value="weekend">Akhir Pekan</option>
              <option value="all">Semua Hari</option>
            </select>
            <input
              type="time"
              value={rpStart}
              onChange={(e) => setRpStart(e.target.value)}
              aria-label="Jam mulai tarif"
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs tabular-nums"
            />
            <input
              type="time"
              value={rpEnd}
              onChange={(e) => setRpEnd(e.target.value)}
              aria-label="Jam selesai tarif"
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-2 text-xs tabular-nums"
            />
            <CurrencyInput
              value={rpPriceText}
              onValueChange={setRpPriceText}
              placeholder="Rp / jam"
              ariaLabel="Tarif per jam (Rp)"
              className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums"
            />
            <button
              type="submit"
              disabled={busyAction}
              className="col-span-3 rounded-xl text-xs font-bold text-[#3b1a08] inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{busyAction ? 'Menyimpan...' : 'Tambah Paket Tarif'}</span>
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
                  className="text-[11px] font-semibold text-[#5e4d41] cursor-pointer"
                >
                  Batal
                </button>
              </div>
              <input
                type="text"
                required
                value={editRpName}
                onChange={(e) => setEditRpName(e.target.value)}
                className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs"
              />
              <select
                value={editRpTableType}
                onChange={(e) => setEditRpTableType(e.target.value as 'regular' | 'vip')}
                className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs"
              >
                <option value="regular">Reguler</option>
                <option value="vip">VIP</option>
              </select>
              <select
                value={editRpDayType}
                onChange={(e) => setEditRpDayType(e.target.value as 'weekday' | 'weekend' | 'all')}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-xs"
              >
                <option value="weekday">Hari Kerja</option>
                <option value="weekend">Akhir Pekan</option>
                <option value="all">Semua Hari</option>
              </select>
              <input
                type="time"
                value={editRpStart}
                onChange={(e) => setEditRpStart(e.target.value)}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-xs tabular-nums"
              />
              <input
                type="time"
                value={editRpEnd}
                onChange={(e) => setEditRpEnd(e.target.value)}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-xs tabular-nums"
              />
              <CurrencyInput
                value={editRpPriceText}
                onValueChange={setEditRpPriceText}
                ariaLabel="Edit tarif per jam (Rp)"
                className="col-span-3 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-bold tabular-nums"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="col-span-3 rounded-xl bg-[#3a2619] text-[#f0cfa6] text-xs font-bold py-1.5 disabled:opacity-50 cursor-pointer"
              >
                {busyAction ? 'Menyimpan...' : 'Simpan Tarif'}
              </button>
            </form>
          )}

          <div className="divide-y divide-[#2a1d15]/8 text-xs">
            {ratePlans.map((p) => (
              <div key={p.id} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#2a1d15]">{p.name}</div>
                  <div className="text-[11px] text-[#5e4d41] tabular-nums">
                    {p.tableType === 'vip' ? 'VIP' : 'Reguler'} · {DAY_TYPE_LABELS[p.dayType]} ·{' '}
                    {p.startTime}-{p.endTime}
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
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as 'regular' | 'vip')}
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
            >
              <option value="regular">Reguler</option>
              <option value="vip">VIP</option>
            </select>
            <select
              value={newTaxCategory}
              onChange={(e) => setNewTaxCategory(e.target.value as 'hiburan' | 'hiburan_khusus')}
              className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
            >
              <option value="hiburan">PBJT Hiburan</option>
              <option value="hiburan_khusus">PBJT Hiburan Khusus</option>
            </select>
            <button
              type="submit"
              disabled={busyAction}
              className="col-span-2 rounded-xl bg-[#3a2619] text-[#f0cfa6] px-3.5 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{busyAction ? 'Menyimpan...' : 'Tambah Meja Baru'}</span>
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
                  className="text-[11px] font-semibold text-[#5e4d41] cursor-pointer"
                >
                  Batal
                </button>
              </div>
              <input
                type="text"
                required
                value={editTableCode}
                onChange={(e) => setEditTableCode(e.target.value)}
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-semibold"
              />
              <select
                value={editTableType}
                onChange={(e) => setEditTableType(e.target.value as 'regular' | 'vip')}
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs"
              >
                <option value="regular">Reguler</option>
                <option value="vip">VIP</option>
              </select>
              <select
                value={editTableTax}
                onChange={(e) => setEditTableTax(e.target.value as 'hiburan' | 'hiburan_khusus')}
                className="col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs"
              >
                <option value="hiburan">PBJT Hiburan</option>
                <option value="hiburan_khusus">PBJT Hiburan Khusus</option>
              </select>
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
                disabled={busyAction}
                className="col-span-2 rounded-xl bg-[#3a2619] text-[#f0cfa6] py-1.5 text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {busyAction ? 'Menyimpan...' : 'Simpan Perubahan Meja'}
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
                  <div className="text-[11px] text-[#5e4d41]">
                    {!t.active
                      ? 'Dinonaktifkan (tidak tampil di kasir)'
                      : t.status === 'occupied'
                        ? t.activeSession?.plannedMinutes
                          ? `Timer Mundur · Paket ${t.activeSession.plannedMinutes} mnt`
                          : 'Waktu Bebas · Sedang bermain'
                        : 'Tersedia'}
                    {t.taxCategory
                      ? ` · ${t.taxCategory === 'hiburan_khusus' ? 'PBJT Hiburan Khusus' : 'PBJT Hiburan'}`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      !t.active
                        ? 'bg-rose-600/12 text-rose-800'
                        : t.status === 'occupied'
                          ? 'bg-[#163B28]/18 text-[#163B28]'
                          : 'bg-[#2a1d15]/8 text-[#594336]'
                    }`}
                  >
                    {!t.active ? 'Nonaktif' : t.status === 'occupied' ? 'Aktif' : 'Kosong'}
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
