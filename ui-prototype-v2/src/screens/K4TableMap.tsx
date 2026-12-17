import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Play,
  Square,
  ArrowRightLeft,
  Coffee,
  Lightbulb,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crown,
  Sparkles,
} from 'lucide-react';
import { DEMO_RATE_PLANS, type PlayTable } from '../data/demoData';
import {
  calculateSessionCharge,
  formatDuration,
  formatMinutesText,
  formatRp,
} from '../lib/engine';
import { AnimatedRupiah, SPRING_SNAPPY } from '../components/MotionPrimitives';
import { BilliardTableTopDown } from '../components/BilliardTableTopDown';

interface K4TableMapProps {
  isDark: boolean;
  tables: PlayTable[];
  onStartTable: (tableId: string) => void;
  onMoveTable: (fromTableId: string, toTableId: string) => void;
  onAddFnbToTable: (tableId: string) => void;
  onCheckoutTable: (tableId: string, dayType: 'weekday' | 'weekend', extraSeconds: number) => void;
}

export const K4TableMap: React.FC<K4TableMapProps> = ({
  isDark,
  tables,
  onStartTable,
  onMoveTable,
  onAddFnbToTable,
  onCheckoutTable,
}) => {
  const [selectedTableId, setSelectedTableId] = useState<string>(tables[0]?.id ?? 'tbl-b1');
  const [filterStatus, setFilterStatus] = useState<'all' | 'available' | 'running' | 'warning'>('all');
  const [dayType, setDayType] = useState<'weekday' | 'weekend'>('weekday');
  const [tickSeconds, setTickSeconds] = useState(0);
  const [moveTargetId, setMoveTargetId] = useState('');
  const [showMovePicker, setShowMovePicker] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setTickSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? tables[0];
  const availableTables = tables.filter((t) => t.status === 'available');

  const getTableLiveCharge = (tb: PlayTable) => {
    if (!tb.session) return null;
    const totalMinutes = tb.session.elapsedMinutes + Math.floor(tickSeconds / 60);
    return calculateSessionCharge({
      tableType: tb.type,
      dayType,
      startHour: tb.session.startHour,
      startMinute: tb.session.startMinute,
      actualMinutes: Math.max(1, totalMinutes),
      ratePlans: DEMO_RATE_PLANS,
    });
  };

  const regularTables = tables.filter(
    (t) => t.type === 'regular' && (filterStatus === 'all' || t.status === filterStatus)
  );
  const vipTables = tables.filter(
    (t) => t.type === 'vip' && (filterStatus === 'all' || t.status === filterStatus)
  );

  const selectedCharge = selectedTable ? getTableLiveCharge(selectedTable) : null;
  const selectedFnbTotal =
    selectedTable?.session?.fnbItems.reduce((s, i) => s + i.qty * i.unitPrice, 0) ?? 0;

  const stageCls = isDark
    ? 'bg-smoked-stage text-ink-primary'
    : 'bg-frosted-day-stage text-ink-parchment';
  const cardSurface = isDark
    ? 'surface-card'
    : 'pos-day-card';
  const subSurface = isDark
    ? 'bg-surface-elevated border border-border-subtle'
    : 'pos-day-sub';
  const subtleText = isDark ? 'text-ink-primary/70' : 'text-roast-700/80';
  const accentLabel = isDark ? 'text-caramel-400' : 'text-roast-700';
  const accentValue = isDark ? 'text-caramel-300' : 'text-roast-700';
  const dividerCls = isDark ? 'border-border-subtle' : 'border-roast-600/15';
  const dashedDividerCls = isDark ? 'border-caramel-400/35' : 'border-caramel-600/35';

  const selectTable = (tableId: string) => {
    setSelectedTableId(tableId);
    setShowMovePicker(false);
  };

  const renderTableCard = (tb: PlayTable) => {
    const isSelected = tb.id === selectedTable?.id;
    const charge = getTableLiveCharge(tb);
    const fnbSum = tb.session?.fnbItems.reduce((s, i) => s + i.qty * i.unitPrice, 0) ?? 0;
    const totalSeconds = (tb.session?.elapsedMinutes ?? 0) * 60 + tickSeconds;
    const remainingPkgMins =
      tb.session?.packageMinutes != null
        ? Math.max(0, tb.session.packageMinutes - (tb.session.elapsedMinutes + Math.floor(tickSeconds / 60)))
        : null;

    let statusBadge = {
      text: 'Kosong',
      cls: isDark
        ? 'bg-felt-600/35 text-felt-400 border-felt-400/35'
        : 'bg-felt-600/15 text-felt-700 border-felt-600/30',
      dot: isDark ? 'bg-felt-400' : 'bg-felt-600',
    };
    if (tb.status === 'running') {
      statusBadge = {
        text: 'Berjalan',
        cls: isDark
          ? 'bg-caramel-400/20 text-caramel-300 border-caramel-400/40'
          : 'bg-caramel-500/20 text-roast-700 border-caramel-600/40',
        dot: isDark ? 'bg-caramel-400' : 'bg-caramel-600',
      };
    } else if (tb.status === 'warning') {
      statusBadge = {
        text: remainingPkgMins != null ? `Sisa ${remainingPkgMins} mnt` : 'Hampir Habis',
        cls: 'bg-amber-400 text-ink-on-accent border-amber-500',
        dot: 'bg-rose-700',
      };
    }

    return (
      <motion.article
        layout
        transition={SPRING_SNAPPY}
        key={tb.id}
        className={`rounded-3xl p-4 transition-colors flex flex-col justify-between min-h-[220px] relative overflow-hidden ${
          isSelected
            ? isDark
              ? 'glass-caramel'
              : 'bg-parchment-50 border border-caramel-600 ring-2 ring-caramel-500 shadow-sm'
            : `${cardSurface} hover:border-caramel-400/50`
        }`}
      >
        <button
          type="button"
          onClick={() => selectTable(tb.id)}
          aria-pressed={isSelected}
          aria-label={`Pilih meja ${tb.code}, status ${statusBadge.text}`}
          className="w-full text-left flex-1 flex flex-col justify-between cursor-pointer rounded-2xl"
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div className="flex items-center gap-2">
              <span
                className={`font-display font-semibold text-2xl tracking-tight leading-none ${
                  tb.type === 'vip' ? accentLabel : ''
                }`}
              >
                {tb.code}
              </span>
              {tb.type === 'vip' && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-extrabold uppercase ${
                    isDark ? 'bg-caramel-400/20 text-caramel-300' : 'bg-caramel-500/20 text-roast-700'
                  }`}
                >
                  <Crown className="w-3 h-3" aria-hidden="true" />
                  VIP
                </span>
              )}
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold border ${statusBadge.cls}`}
            >
              <span className={`w-2 h-2 rounded-full ${statusBadge.dot}`} aria-hidden="true" />
              {statusBadge.text}
            </span>
          </div>

          {/* Realistic Top-Down 9-ft Billiard Table Visualization */}
          <div className="my-3 w-full">
            <BilliardTableTopDown
              felt={tb.type === 'vip' ? '#7e1a28' : '#17734a'}
              wood={tb.type === 'vip' ? '#2a1810' : '#4e2a17'}
              isRunning={tb.status !== 'available'}
              isWarning={tb.status === 'warning'}
              seed={tb.code.charCodeAt(tb.code.length - 1)}
              ariaLabel={`Meja biliar ${tb.code} tampak atas, status ${statusBadge.text}`}
              overlay={
                tb.session ? (
                  <div className="px-3 py-1.5 rounded-xl bg-[#120C09]/84 border border-[#D9A66C]/35 text-center shadow-lg max-w-[90%]">
                    <div className="font-semibold text-base sm:text-lg tracking-wider tabular-nums text-[#E8C79F] leading-tight">
                      {formatDuration(totalSeconds)}
                    </div>
                    <div className="text-[11px] text-[#F5ECE2]/90 truncate mt-0.5">
                      {tb.session.guestLabel}
                    </div>
                  </div>
                ) : (
                  <div className="px-3 py-1 rounded-full bg-[#120C09]/78 border border-white/15 text-[11px] font-bold text-[#F5ECE2]">
                    Meja Siap Digunakan
                  </div>
                )
              }
            />
          </div>

          {tb.session && charge && (
            <div className="flex items-end justify-between w-full text-xs tabular-nums">
              <div>
                <div className={`text-xs uppercase font-bold ${subtleText}`}>Est. Meja + F&amp;B</div>
                <div className="font-bold text-sm tabular-nums">
                  {formatRp(charge.totalAmount + fnbSum)}
                </div>
              </div>
              <div className={`flex items-center gap-1 text-xs font-semibold ${accentLabel}`}>
                <Lightbulb
                  className={`w-3.5 h-3.5 ${isDark ? 'fill-caramel-400 text-caramel-400' : 'fill-caramel-600 text-caramel-600'}`}
                  aria-hidden="true"
                />
                <span>Lampu Nyala</span>
              </div>
            </div>
          )}
        </button>

        {!tb.session && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => {
              onStartTable(tb.id);
              setSelectedTableId(tb.id);
            }}
            className="w-full min-h-[44px] rounded-full bg-felt-600 hover:bg-felt-500 text-parchment-50 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>Mulai Sesi Sekarang</span>
          </motion.button>
        )}
      </motion.article>
    );
  };

  return (
    <main className={`min-h-[calc(100vh-4rem)] ${stageCls} transition-colors duration-200`}>
      <h1 className="sr-only">Peta Meja Biliar dan Sesi Bermain</h1>
      <div className="max-w-[1440px] mx-auto grid lg:grid-cols-12 gap-5 p-4 sm:p-5 items-start">
        <div className="lg:col-span-7 xl:col-span-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter status meja">
              {(
                [
                  { id: 'all', label: `Semua (${tables.length})` },
                  { id: 'available', label: `Kosong (${tables.filter((t) => t.status === 'available').length})` },
                  { id: 'running', label: `Berjalan (${tables.filter((t) => t.status === 'running').length})` },
                  { id: 'warning', label: `Hampir Habis (${tables.filter((t) => t.status === 'warning').length})` },
                ] as const
              ).map((f) => {
                const active = filterStatus === f.id;
                return (
                  <button
                    type="button"
                    key={f.id}
                    aria-pressed={active}
                    onClick={() => setFilterStatus(f.id)}
                    className={`relative min-h-[44px] px-4 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? 'text-ink-on-accent'
                        : isDark
                          ? 'text-ink-primary/80 hover:text-ink-primary'
                          : 'text-roast-700 hover:text-ink-parchment'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="table-filter-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-caramel-400"
                      />
                    ) : (
                      <span className={`absolute inset-0 rounded-full ${subSurface}`} />
                    )}
                    <span className="relative z-10">{f.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              className={`inline-flex items-center p-1 rounded-full text-xs font-bold ${subSurface}`}
              role="group"
              aria-label="Pilih tipe hari tarif"
            >
              {(
                [
                  { id: 'weekday', label: 'Hari Kerja' },
                  { id: 'weekend', label: 'Akhir Pekan' },
                ] as const
              ).map((d) => {
                const active = dayType === d.id;
                return (
                  <button
                    type="button"
                    key={d.id}
                    aria-pressed={active}
                    onClick={() => setDayType(d.id)}
                    className={`relative min-h-[44px] px-4 rounded-full transition-colors cursor-pointer ${
                      active ? 'text-ink-on-accent' : subtleText
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="table-day-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-caramel-400"
                      />
                    )}
                    <span className="relative z-10">{d.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`px-4 py-3 rounded-2xl text-xs flex flex-wrap items-center justify-between gap-2 ${subSurface}`}>
            <span className="font-bold flex items-center gap-1.5">
              <Clock className={`w-4 h-4 ${isDark ? 'text-caramel-400' : 'text-caramel-600'}`} aria-hidden="true" />
              Tarif {dayType === 'weekday' ? 'Hari Kerja' : 'Akhir Pekan'} (Min. 60 mnt · Pembulatan 15 mnt):
            </span>
            <span className="font-mono tabular-nums">
              {dayType === 'weekday'
                ? 'Reguler Siang Rp35rb · Malam (≥17.00) Rp45rb | VIP Siang Rp65rb · Malam Rp85rb'
                : 'Reguler Akhir Pekan Rp50rb/jam | VIP Akhir Pekan Rp95rb/jam'}
            </span>
          </div>

          {regularTables.length > 0 && (
            <section className="space-y-2.5" aria-labelledby="zone-regular-heading">
              <h2
                id="zone-regular-heading"
                className={`text-xs font-extrabold uppercase tracking-wider ${accentLabel}`}
              >
                Zona Reguler ({regularTables.length} Meja)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {regularTables.map(renderTableCard)}
              </div>
            </section>
          )}

          {vipTables.length > 0 && (
            <section className="space-y-2.5" aria-labelledby="zone-vip-heading">
              <h2
                id="zone-vip-heading"
                className={`text-xs font-extrabold uppercase tracking-wider ${accentLabel}`}
              >
                Zona VIP Lounge ({vipTables.length} Meja)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {vipTables.map(renderTableCard)}
              </div>
            </section>
          )}
        </div>

        {/* Selected Table Detail Panel */}
        <aside
          aria-label="Detail meja terpilih"
          className={`lg:col-span-5 xl:col-span-4 rounded-3xl p-5 lg:sticky lg:top-20 ${cardSurface}`}
        >
          <AnimatePresence mode="wait">
            {selectedTable && (
              <motion.div
                key={selectedTable.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SPRING_SNAPPY}
                className="flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-display font-semibold text-3xl tracking-tight leading-none">{selectedTable.code}</h2>
                        <span
                          className={`text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full ${
                            isDark ? 'bg-caramel-400/20 text-caramel-300' : 'bg-caramel-500/20 text-roast-700'
                          }`}
                        >
                          {selectedTable.type === 'vip' ? 'VIP Lounge' : 'Reguler'}
                        </span>
                      </div>
                      <p className={`text-xs mt-0.5 ${subtleText}`}>
                        {selectedTable.session
                          ? `${selectedTable.session.guestLabel} · #${selectedTable.session.orderId.slice(-8).toUpperCase()}`
                          : 'Meja kosong dan siap mulai sesi baru'}
                      </p>
                    </div>

                    <div
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                        selectedTable.relayStatus === 'on'
                          ? isDark
                            ? 'bg-caramel-400/15 text-caramel-300 border-caramel-400/35'
                            : 'bg-caramel-500/15 text-roast-700 border-caramel-600/35'
                          : isDark
                            ? 'bg-surface-elevated text-ink-primary/65 border-border-subtle'
                            : 'bg-parchment-200/70 text-roast-700/80 border-roast-600/15'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Lampu {selectedTable.relayStatus === 'on' ? 'Nyala' : 'Padam'}</span>
                    </div>
                  </div>

                  {/* Top-Down Inspector Preview */}
                  <div className="px-2 pt-1 pb-2 overflow-hidden">
                    <BilliardTableTopDown
                      felt={selectedTable.type === 'vip' ? '#7e1a28' : '#17734a'}
                      wood={selectedTable.type === 'vip' ? '#2a1810' : '#4e2a17'}
                      isRunning={selectedTable.status !== 'available'}
                      isWarning={selectedTable.status === 'warning'}
                      showCue
                      seed={selectedTable.code.charCodeAt(selectedTable.code.length - 1)}
                      ariaLabel={`Pratinjau tampak atas Meja ${selectedTable.code}`}
                    />
                  </div>

                  {selectedTable.session && selectedCharge ? (
                    <>
                      {selectedTable.status === 'warning' && (
                        <div
                          role="alert"
                          className={`p-3 rounded-2xl border text-xs font-bold flex items-start gap-2 ${
                            isDark
                              ? 'bg-amber-400/15 border-amber-400/55 text-amber-200'
                              : 'bg-amber-100 border-amber-600/40 text-amber-950'
                          }`}
                        >
                          <AlertTriangle
                            className={`w-4 h-4 shrink-0 mt-0.5 ${isDark ? 'text-amber-400' : 'text-amber-700'}`}
                            aria-hidden="true"
                          />
                          <span>
                            Paket 2 jam hampir habis. Sisa waktu kurang dari 10 menit, silakan konfirmasi perpanjangan atau tutup sesi.
                          </span>
                        </div>
                      )}

                      <div className={`rounded-2xl p-4 space-y-3 ${subSurface}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${accentLabel}`}>
                            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                            Rincian Tarif Per Menit
                          </span>
                          <span className="text-xs font-semibold tabular-nums">
                            {formatMinutesText(selectedCharge.actualMinutes)} → {formatMinutesText(selectedCharge.billedMinutes)}
                          </span>
                        </div>

                        <div className="space-y-2 text-xs tabular-nums">
                          {selectedCharge.rows.map((r, i) => (
                            <div
                              key={i}
                              className={`flex items-center justify-between p-2.5 rounded-xl ${
                                isDark ? 'bg-surface-base/70' : 'bg-parchment-50 border border-roast-600/10'
                              }`}
                            >
                              <div>
                                <div className="font-bold">{r.planName}</div>
                                <div className={`text-xs tabular-nums ${subtleText}`}>
                                  {r.startLabel}–{r.endLabel} ({r.minutes} mnt × {formatRp(r.pricePerHour)}/jam)
                                </div>
                              </div>
                              <div className="font-bold text-sm tabular-nums">{formatRp(r.amount)}</div>
                            </div>
                          ))}
                        </div>

                        <div className={`flex justify-between items-center pt-2 border-t border-dashed ${dashedDividerCls} text-sm font-extrabold tabular-nums`}>
                          <span>Subtotal Sewa Meja</span>
                          <AnimatedRupiah value={selectedCharge.totalAmount} className={`font-bold tabular-nums ${accentValue}`} />
                        </div>
                      </div>

                      <div className={`rounded-2xl p-4 space-y-2.5 ${subSurface}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold uppercase tracking-wider">
                            Pesanan F&amp;B ({selectedTable.session.fnbItems.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => onAddFnbToTable(selectedTable.id)}
                            className={`min-h-[44px] px-3 rounded-xl text-xs font-bold hover:underline flex items-center gap-1.5 cursor-pointer ${accentLabel}`}
                          >
                            <Coffee className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>+ Tambah F&amp;B</span>
                          </button>
                        </div>

                        {selectedTable.session.fnbItems.length === 0 ? (
                          <p className={`text-xs ${subtleText}`}>Belum ada pesanan makanan atau minuman.</p>
                        ) : (
                          <div className="space-y-1.5 text-xs tabular-nums">
                            {selectedTable.session.fnbItems.map((it, idx) => (
                              <div key={idx} className="flex justify-between">
                                <span>
                                  {it.qty}× {it.name}
                                </span>
                                <span className="font-semibold tabular-nums">{formatRp(it.qty * it.unitPrice)}</span>
                              </div>
                            ))}
                            <div className={`flex justify-between pt-2 border-t ${dividerCls} font-bold`}>
                              <span>Subtotal F&amp;B</span>
                              <span className="tabular-nums">{formatRp(selectedFnbTotal)}</span>
                            </div>
                          </div>
                        )}
                      </div>

                      <AnimatePresence>
                        {showMovePicker && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={SPRING_SNAPPY}
                            style={{ overflow: 'hidden' }}
                            className={`rounded-2xl border ${
                              isDark
                                ? 'bg-caramel-400/15 border-caramel-400/45'
                                : 'bg-caramel-500/15 border-caramel-600/40'
                            }`}
                          >
                            <div className="p-3.5 space-y-2.5">
                              <label htmlFor="move-table-select" className="block text-xs font-bold">
                                Pindahkan {selectedTable.code} ke meja kosong:
                              </label>
                              <div className="flex gap-2">
                                <select
                                  id="move-table-select"
                                  value={moveTargetId || availableTables[0]?.id || ''}
                                  onChange={(e) => setMoveTargetId(e.target.value)}
                                  className={`flex-1 min-h-[44px] px-3 rounded-xl text-xs font-bold border ${
                                    isDark
                                      ? 'bg-surface-base text-ink-primary border-border-subtle'
                                      : 'bg-parchment-50 text-ink-parchment border-roast-600/25'
                                  }`}
                                >
                                  {availableTables.map((av) => (
                                    <option key={av.id} value={av.id}>
                                      {av.code} ({av.type === 'vip' ? 'VIP' : 'Reguler'})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const target = moveTargetId || availableTables[0]?.id;
                                    if (target) {
                                      onMoveTable(selectedTable.id, target);
                                      setSelectedTableId(target);
                                      setShowMovePicker(false);
                                    }
                                  }}
                                  className="min-h-[44px] px-4 rounded-xl bg-caramel-400 hover:bg-caramel-300 text-ink-on-accent text-xs font-extrabold cursor-pointer transition-colors"
                                >
                                  Pindah
                                </button>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </>
                  ) : (
                    <div className={`rounded-2xl p-6 text-center space-y-3 ${subSurface}`}>
                      <CheckCircle2
                        className={`w-10 h-10 mx-auto ${isDark ? 'text-felt-400' : 'text-felt-600'}`}
                        aria-hidden="true"
                      />
                      <div className="font-bold">Meja {selectedTable.code} Tersedia</div>
                      <p className={`text-xs ${subtleText}`}>
                        Menekan Mulai Sesi akan membuka pesanan baru, mencatat waktu mulai otomatis, dan menyalakan lampu meja.
                      </p>
                    </div>
                  )}
                </div>

                {selectedTable.session && selectedCharge ? (
                  <div className={`space-y-2.5 pt-3 border-t ${dividerCls}`}>
                    <div className="flex justify-between items-center text-sm font-bold tabular-nums">
                      <span className={subtleText}>Estimasi Subtotal</span>
                      <AnimatedRupiah
                        value={selectedCharge.totalAmount + selectedFnbTotal}
                        className={`text-lg font-bold tabular-nums ${accentValue}`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => setShowMovePicker((v) => !v)}
                        disabled={availableTables.length === 0}
                        aria-expanded={showMovePicker}
                        className={`min-h-[46px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ${subSurface}`}
                      >
                        <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
                        <span>Pindah Meja</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => onAddFnbToTable(selectedTable.id)}
                        className={`min-h-[46px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${subSurface}`}
                      >
                        <Coffee className="w-4 h-4" aria-hidden="true" />
                        <span>Tambah F&amp;B</span>
                      </motion.button>
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      onClick={() => onCheckoutTable(selectedTable.id, dayType, tickSeconds)}
                      className="w-full min-h-[52px] rounded-full bg-[#D9A66C] text-[#1A100A] font-semibold text-sm hover:bg-[#E8C79F] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                      <span>Selesaikan Sesi &amp; Bayar</span>
                    </motion.button>
                  </div>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onStartTable(selectedTable.id)}
                    className="w-full min-h-[52px] rounded-full bg-felt-600 hover:bg-felt-500 text-parchment-50 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Mulai Sesi {selectedTable.code}</span>
                  </motion.button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </aside>
      </div>
    </main>
  );
};
