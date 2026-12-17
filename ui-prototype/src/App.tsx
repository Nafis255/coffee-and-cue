import React, { useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { Layers, ChevronDown, ChevronUp, History } from 'lucide-react';
import {
  DEMO_MENU_ITEMS,
  DEMO_RATE_PLANS,
  INITIAL_RECIPES,
  INITIAL_TABLES,
  type PlayTable,
  type RecipeLine,
} from './data/demoData';
import { calculateSessionCharge, type OrderLineInput } from './lib/engine';
import { P1Landing } from './screens/P1Landing';
import { P1Landing as P1LandingGlass } from './screens/P1LandingGlass';
import { P2DigitalReceipt, type ReceiptPayload } from './screens/P2DigitalReceipt';
import { PosTopBar } from './components/PosTopBar';
import { K3PosHome, type ActivePosOrder } from './screens/K3PosHome';
import { K4TableMap } from './screens/K4TableMap';
import { K6Payment } from './screens/K6Payment';
import { AdminShell } from './components/AdminShell';
import { A2Dashboard } from './screens/A2Dashboard';
import { A4RecipeEditor } from './screens/A4RecipeEditor';
import { SPRING_SNAPPY } from './components/MotionPrimitives';

export type ScreenId = 'P1' | 'P2' | 'K3' | 'K4' | 'K6' | 'A2' | 'A4';

const SCREEN_META: { id: ScreenId; short: string; group: 'Publik' | 'Kasir' | 'Admin' }[] = [
  { id: 'P1', short: 'P1 Home', group: 'Publik' },
  { id: 'P2', short: 'P2 Struk', group: 'Publik' },
  { id: 'K3', short: 'K3 Kasir', group: 'Kasir' },
  { id: 'K4', short: 'K4 Meja', group: 'Kasir' },
  { id: 'K6', short: 'K6 Bayar', group: 'Kasir' },
  { id: 'A2', short: 'A2 Dashboard', group: 'Admin' },
  { id: 'A4', short: 'A4 Resep HPP', group: 'Admin' },
];

function createInitialOrder(): ActivePosOrder {
  return {
    orderNumber: '8C4D21A9',
    orderType: 'dine_in',
    dineInTable: 'Meja M-04',
    isSaved: false,
    lines: [
      {
        id: 'line-menu-1',
        name: 'Velvet Palm Espresso Latte',
        qty: 2,
        unitPrice: 28000,
        taxCategory: 'fnb',
        status: 'active',
      },
      {
        id: 'line-menu-10',
        name: 'Classic Espresso Tiramisu',
        qty: 1,
        unitPrice: 38000,
        taxCategory: 'fnb',
        status: 'active',
      },
    ],
    discount: 0,
    discountReason: '',
  };
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('P1');
  const [posDark, setPosDark] = useState<boolean>(true);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const [tables, setTables] = useState<PlayTable[]>(INITIAL_TABLES);
  const [activeOrder, setActiveOrder] = useState<ActivePosOrder>(createInitialOrder);
  const [lastReceipt, setLastReceipt] = useState<ReceiptPayload | null>(null);

  const [recipes, setRecipes] = useState<Record<string, RecipeLine[]>>(INITIAL_RECIPES);
  const [menuPrices, setMenuPrices] = useState<Record<string, number>>(() =>
    Object.fromEntries(DEMO_MENU_ITEMS.map((m) => [m.id, m.price]))
  );
  const [selectedRecipeMenuId, setSelectedRecipeMenuId] = useState<string>('menu-5');
  const [switcherMinimized, setSwitcherMinimized] = useState<boolean>(true);
  const [p1Variant, setP1Variant] = useState<'cinematic' | 'glass'>('cinematic');

  const runAutoSync = (count: number) => {
    if (count <= 0) return;
    setIsSyncing(true);
    setTimeout(() => {
      setPendingSyncCount(0);
      setIsSyncing(false);
    }, 1100);
  };

  const handleToggleOffline = () => {
    setIsOffline((prev) => {
      const next = !prev;
      if (!next && pendingSyncCount > 0) runAutoSync(pendingSyncCount);
      return next;
    });
  };

  const handleNavigate = (
    screen: ScreenId,
    opts?: {
      posDark?: boolean;
      triggerOffline?: boolean;
      addMenuId?: string;
      selectRecipeMenuId?: string;
    }
  ) => {
    if (opts?.posDark !== undefined) setPosDark(opts.posDark);
    if (opts?.triggerOffline) {
      setIsOffline(true);
      setPendingSyncCount((c) => Math.max(c, 2));
    }
    if (opts?.selectRecipeMenuId) {
      setSelectedRecipeMenuId(opts.selectRecipeMenuId);
    }
    if (opts?.addMenuId) {
      const targetItem = DEMO_MENU_ITEMS.find((m) => m.id === opts.addMenuId);
      if (targetItem) {
        setActiveOrder((prev) => {
          const existing = prev.lines.find(
            (l) => l.name === targetItem.name && l.status === 'active'
          );
          if (existing) {
            return {
              ...prev,
              lines: prev.lines.map((l) =>
                l.id === existing.id ? { ...l, qty: l.qty + 1 } : l
              ),
            };
          }
          return {
            ...prev,
            lines: [
              ...prev.lines,
              {
                id: `line-${targetItem.id}-${Date.now()}`,
                name: targetItem.name,
                qty: 1,
                unitPrice: menuPrices[targetItem.id] ?? targetItem.price,
                taxCategory: targetItem.taxCategory,
                status: 'active',
              },
            ],
          };
        });
      }
    }
    setActiveScreen(screen);
    if (screen === 'K3' || screen === 'K4' || screen === 'K6') {
      setSwitcherMinimized(true);
    }
    window.scrollTo({ top: 0 });
  };

  const handleStartTable = (tableId: string) => {
    const now = new Date();
    const orderHex = Math.random().toString(16).slice(2, 10).toUpperCase();
    setTables((prev) =>
      prev.map((tb) =>
        tb.id === tableId
          ? {
              ...tb,
              status: 'running',
              relayStatus: 'on',
              session: {
                sessionId: `ses-${Date.now()}`,
                orderId: `ord-${orderHex.toLowerCase()}`,
                guestLabel: `Tamu ${tb.code} · Walk-in`,
                startHour: now.getHours() >= 10 || now.getHours() < 2 ? now.getHours() : 16,
                startMinute: now.getMinutes(),
                elapsedMinutes: 1,
                fnbItems: [],
              },
            }
          : tb
      )
    );
    if (isOffline) setPendingSyncCount((c) => c + 1);
  };

  const handleMoveTable = (fromTableId: string, toTableId: string) => {
    const source = tables.find((t) => t.id === fromTableId);
    if (!source?.session) return;
    setTables((prev) =>
      prev.map((tb) => {
        if (tb.id === fromTableId) {
          return { ...tb, status: 'available', relayStatus: 'off', session: undefined };
        }
        if (tb.id === toTableId) {
          return { ...tb, status: source.status, relayStatus: 'on', session: { ...source.session! } };
        }
        return tb;
      })
    );
    if (isOffline) setPendingSyncCount((c) => c + 1);
  };

  const handleAddFnbToTable = (tableId: string) => {
    const tb = tables.find((t) => t.id === tableId);
    if (!tb?.session) return;
    const fnbLines: OrderLineInput[] = tb.session.fnbItems.map((it) => ({
      id: `line-${it.menuItemId}`,
      name: it.name,
      qty: it.qty,
      unitPrice: it.unitPrice,
      taxCategory: 'fnb',
      status: 'active',
    }));
    setActiveOrder({
      orderNumber: tb.session.orderId.slice(-8).toUpperCase(),
      orderType: 'table_play',
      dineInTable: '',
      linkedTableId: tb.id,
      isSaved: true,
      lines: fnbLines,
      discount: 0,
      discountReason: '',
    });
    setActiveScreen('K3');
  };

  const handleCheckoutTable = (
    tableId: string,
    dayType: 'weekday' | 'weekend',
    extraSeconds: number
  ) => {
    const tb = tables.find((t) => t.id === tableId);
    if (!tb?.session) return;

    const totalMinutes = tb.session.elapsedMinutes + Math.floor(extraSeconds / 60);
    const charge = calculateSessionCharge({
      tableType: tb.type,
      dayType,
      startHour: tb.session.startHour,
      startMinute: tb.session.startMinute,
      actualMinutes: Math.max(1, totalMinutes),
      ratePlans: DEMO_RATE_PLANS,
    });

    const lines: OrderLineInput[] = [
      {
        id: `ses-${tb.session.sessionId}`,
        name: `Sesi Biliar ${tb.code} (${charge.actualMinutes} mnt → tagih ${charge.billedMinutes} mnt)`,
        qty: 1,
        unitPrice: charge.totalAmount,
        taxCategory: 'hiburan',
        status: 'active',
        isTableSession: true,
        rateBreakdown: charge.rows,
      },
      ...tb.session.fnbItems.map((it) => ({
        id: `line-${it.menuItemId}`,
        name: it.name,
        qty: it.qty,
        unitPrice: it.unitPrice,
        taxCategory: 'fnb' as const,
        status: 'active' as const,
      })),
    ];

    setActiveOrder({
      orderNumber: tb.session.orderId.slice(-8).toUpperCase(),
      orderType: 'table_play',
      dineInTable: '',
      linkedTableId: tb.id,
      isSaved: true,
      lines,
      discount: 0,
      discountReason: '',
    });
    setActiveScreen('K6');
  };

  const handleCompletePayment = (receipt: ReceiptPayload) => {
    setLastReceipt(receipt);
    if (isOffline) setPendingSyncCount((c) => c + 1);
    if (activeOrder.linkedTableId) {
      const targetId = activeOrder.linkedTableId;
      setTables((prev) =>
        prev.map((tb) =>
          tb.id === targetId
            ? { ...tb, status: 'available', relayStatus: 'off', session: undefined }
            : tb
        )
      );
    }
    const nextHex = Math.random().toString(16).slice(2, 10).toUpperCase();
    setActiveOrder({ ...createInitialOrder(), orderNumber: nextHex, lines: [] });
    setActiveScreen('P2');
  };

  const activeCartCount = activeOrder.lines
    .filter((l) => l.status === 'active')
    .reduce((s, l) => s + l.qty, 0);
  const runningTablesCount = tables.filter((t) => t.status !== 'available').length;
  const isPosScreen = activeScreen === 'K3' || activeScreen === 'K4' || activeScreen === 'K6';
  const currentTableLabel =
    activeOrder.orderType === 'table_play'
      ? `Meja ${tables.find((t) => t.id === activeOrder.linkedTableId)?.code ?? 'B1'} (Biliar)`
      : activeOrder.orderType === 'takeaway'
        ? 'Takeaway'
        : activeOrder.dineInTable || 'Dine-In';

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`min-h-screen relative pb-20 transition-colors duration-200 ${
          isPosScreen && !posDark ? 'bg-day-stage' : 'bg-surface-base'
        }`}
      >
        {isPosScreen && (
          <PosTopBar
            activeScreen={activeScreen}
            onNavigate={(s) => handleNavigate(s)}
            isDark={posDark}
            onToggleDark={() => setPosDark((d) => !d)}
            isOffline={isOffline}
            onToggleOffline={handleToggleOffline}
            pendingSyncCount={pendingSyncCount}
            isSyncing={isSyncing}
            onSyncNow={() => runAutoSync(pendingSyncCount)}
            activeCartCount={activeCartCount}
            runningTablesCount={runningTablesCount}
          />
        )}

        <motion.div
          key={activeScreen}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
            {activeScreen === 'P1' &&
              (p1Variant === 'cinematic' ? (
                <P1Landing
                  onNavigate={handleNavigate}
                  tables={tables}
                  recipes={recipes}
                  menuPrices={menuPrices}
                  p1Variant={p1Variant}
                  onToggleP1Variant={() => setP1Variant('glass')}
                />
              ) : (
                <P1LandingGlass
                  onNavigate={handleNavigate}
                  tables={tables}
                  recipes={recipes}
                  menuPrices={menuPrices}
                />
              ))}

            {activeScreen === 'P2' && (
              <P2DigitalReceipt receipt={lastReceipt} onBack={() => setActiveScreen('K3')} />
            )}

            {activeScreen === 'K3' && (
              <K3PosHome
                isDark={posDark}
                order={activeOrder}
                tables={tables}
                onUpdateOrder={setActiveOrder}
                onProceedToPayment={() => setActiveScreen('K6')}
              />
            )}

            {activeScreen === 'K4' && (
              <K4TableMap
                isDark={posDark}
                tables={tables}
                onStartTable={handleStartTable}
                onMoveTable={handleMoveTable}
                onAddFnbToTable={handleAddFnbToTable}
                onCheckoutTable={handleCheckoutTable}
              />
            )}

            {activeScreen === 'K6' && (
              <K6Payment
                isDark={posDark}
                isOffline={isOffline}
                order={activeOrder}
                tableLabel={currentTableLabel}
                onBackToPos={() => setActiveScreen('K3')}
                onCompletePayment={handleCompletePayment}
              />
            )}

            {activeScreen === 'A2' && (
              <AdminShell
                activeScreen="A2"
                onNavigate={handleNavigate}
                roleLabel="Pemilik"
                userName="Andi Pratama"
              >
                <A2Dashboard
                  recipes={recipes}
                  menuPrices={menuPrices}
                  tables={tables}
                  onEditRecipe={(menuId) => {
                    setSelectedRecipeMenuId(menuId);
                    setActiveScreen('A4');
                  }}
                  onNavigate={handleNavigate}
                />
              </AdminShell>
            )}

            {activeScreen === 'A4' && (
              <AdminShell
                activeScreen="A4"
                onNavigate={handleNavigate}
                roleLabel="Manajer Outlet"
                userName="Rina Kusuma"
              >
                <A4RecipeEditor
                  selectedMenuId={selectedRecipeMenuId}
                  onSelectMenu={setSelectedRecipeMenuId}
                  recipes={recipes}
                  menuPrices={menuPrices}
                  onUpdateRecipe={(menuId, nextLines) =>
                    setRecipes((prev) => ({ ...prev, [menuId]: nextLines }))
                  }
                  onUpdateMenuPrice={(menuId, nextPrice) =>
                    setMenuPrices((prev) => ({ ...prev, [menuId]: nextPrice }))
                  }
                  onBackToDashboard={() => setActiveScreen('A2')}
                />
              </AdminShell>
            )}
        </motion.div>

        {/* Smoked Glass Floating Screen Switcher Dock */}
        <div
          className={`fixed bottom-3 z-50 max-w-[calc(100vw-1.5rem)] ${
            isPosScreen ? 'left-3' : 'right-3'
          }`}
        >
          {switcherMinimized ? (
            <motion.button
              whileTap={{ scale: 0.96 }}
              onClick={() => setSwitcherMinimized(false)}
              aria-label="Buka panel pindah layar prototipe"
              className="min-h-[44px] px-4 py-2 rounded-full glass-nav-dark text-ink-primary text-xs font-semibold flex items-center gap-2 hover:border-caramel-400/50 cursor-pointer"
            >
              <Layers className="w-4 h-4 text-caramel-400" aria-hidden="true" />
              <span>Pindah Layar ({activeScreen})</span>
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          ) : (
            <div className="px-2 py-1.5 rounded-full glass-nav-dark text-ink-primary flex items-center gap-1 max-w-full">
              <div className="hidden lg:flex items-center gap-1.5 pl-2.5 pr-2 border-r border-white/15 text-xs font-semibold text-caramel-300 shrink-0">
                <Layers className="w-3.5 h-3.5 text-caramel-400" aria-hidden="true" />
                <span>7 Layar</span>
              </div>
              {activeScreen === 'P1' && (
                <button
                  type="button"
                  onClick={() => setP1Variant((v) => (v === 'cinematic' ? 'glass' : 'cinematic'))}
                  title="Tukar tampilan P1 antara versi Sinematik baru & versi sebelumnya (v3)"
                  className="min-h-[44px] px-3 py-2 rounded-full text-xs font-bold whitespace-nowrap bg-white/10 hover:bg-caramel-400 hover:text-ink-on-accent text-caramel-300 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 border border-caramel-400/30"
                >
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{p1Variant === 'cinematic' ? 'Revert P1' : 'P1 Baru'}</span>
                </button>
              )}
              <div className="flex items-center gap-1 overflow-x-auto min-w-0">
                {SCREEN_META.map((s) => {
                  const active = activeScreen === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleNavigate(s.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`relative min-h-[44px] px-3 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                        active ? 'text-ink-on-accent' : 'text-ink-primary/80 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="dock-pill"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-full bg-caramel-400"
                        />
                      )}
                      <span className="relative z-10">{s.short}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setSwitcherMinimized(true)}
                aria-label="Sembunyikan panel pindah layar"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-ink-primary/75 hover:text-white hover:bg-white/10 cursor-pointer shrink-0 border-l border-white/15 ml-1"
                title="Sembunyikan dock navigasi"
              >
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </MotionConfig>
  );
}
