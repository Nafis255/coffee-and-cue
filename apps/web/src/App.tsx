import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  api,
  clearSession,
  getStoredSession,
  saveSession,
  type ApiIngredient,
  type ApiMenuItem,
  type AuthUser,
} from './lib/api.js';
import {
  ADMIN_SCREEN_PATHS,
  screenFromAdminPath,
  type AdminScreenId,
} from './components/AdminShell.js';
import { useRealtimeRefresh } from './lib/useRealtimeEvents.js';
import { A1Login } from './screens/A1Login.js';

const AdminShell = lazy(() =>
  import('./components/AdminShell.js').then((m) => ({ default: m.AdminShell }))
);
const SmoothScroll = lazy(() =>
  import('./components/SmoothScroll.js').then((m) => ({ default: m.SmoothScroll }))
);
const P1Landing = lazy(() =>
  import('./screens/P1LandingV2.js').then((m) => ({ default: m.P1Landing }))
);
const P2DigitalReceipt = lazy(() =>
  import('./screens/P2DigitalReceipt.js').then((m) => ({ default: m.P2DigitalReceipt }))
);
const A2Dashboard = lazy(() =>
  import('./screens/A2Dashboard.js').then((m) => ({ default: m.A2Dashboard }))
);
const A3MenuManager = lazy(() =>
  import('./screens/A3MenuManager.js').then((m) => ({ default: m.A3MenuManager }))
);
const A4RecipeEditor = lazy(() =>
  import('./screens/A4RecipeEditor.js').then((m) => ({ default: m.A4RecipeEditor }))
);
const A5IngredientsStock = lazy(() =>
  import('./screens/A5IngredientsStock.js').then((m) => ({ default: m.A5IngredientsStock }))
);
const A6Purchases = lazy(() =>
  import('./screens/A6Purchases.js').then((m) => ({ default: m.A6Purchases }))
);
const A7OpnameWaste = lazy(() =>
  import('./screens/A7OpnameWaste.js').then((m) => ({ default: m.A7OpnameWaste }))
);
const A8TablesRates = lazy(() =>
  import('./screens/A8TablesRates.js').then((m) => ({ default: m.A8TablesRates }))
);
const A9Reports = lazy(() =>
  import('./screens/A9Reports.js').then((m) => ({ default: m.A9Reports }))
);
const A10OrderHistory = lazy(() =>
  import('./screens/A10OrderHistory.js').then((m) => ({ default: m.A10OrderHistory }))
);
const A11ActivityLogs = lazy(() =>
  import('./screens/A11ActivityLogs.js').then((m) => ({ default: m.A11ActivityLogs }))
);
const A12UsersSettings = lazy(() =>
  import('./screens/A12UsersSettings.js').then((m) => ({ default: m.A12UsersSettings }))
);
const A13Devices = lazy(() =>
  import('./screens/A13Devices.js').then((m) => ({ default: m.A13Devices }))
);

function RouteLoadingFallback({ dark = false }: { dark?: boolean }) {
  return (
    <div
      className={`min-h-screen flex items-center justify-center text-xs ${
        dark ? 'bg-[#120C09] text-[#D8C9B8]' : 'bg-[#ece5dd] text-[#6d5c50]'
      }`}
    >
      Memuat Coffee &amp; Cue...
    </div>
  );
}

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [user, setUser] = useState<AuthUser | null>(() => getStoredSession()?.user ?? null);
  const [authChecked, setAuthChecked] = useState(false);
  const [playAdminIntro, setPlayAdminIntro] = useState(false);
  const [outletName, setOutletName] = useState('Coffee & Cue Makassar');
  const [selectedRecipeMenuId, setSelectedRecipeMenuId] = useState<string | undefined>(undefined);
  const [selectedPurchaseIngredientId, setSelectedPurchaseIngredientId] = useState<
    string | undefined
  >(undefined);
  const [selectedOrderSearch, setSelectedOrderSearch] = useState<string | undefined>(undefined);
  const [menus, setMenus] = useState<ApiMenuItem[]>([]);
  const [ingredients, setIngredients] = useState<ApiIngredient[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const navigatePath = useCallback((nextPath: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const isAdminRoute = pathname.startsWith('/admin');
  const screen: AdminScreenId = isAdminRoute ? screenFromAdminPath(pathname) : 'A2';
  const receiptMatch = pathname.match(/^\/r\/([^/]+)\/?$/);
  const receiptToken = receiptMatch ? decodeURIComponent(receiptMatch[1] ?? '') : null;

  const loadOutletMeta = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/public/catalog');
      if (!res.ok) return;
      const body = (await res.json()) as { outlet?: { name?: string } };
      if (body.outlet?.name?.trim()) {
        setOutletName(body.outlet.name.trim());
      }
    } catch {
      // Non-fatal fallback
    }
  }, []);

  const refreshIngredientsOnly = useCallback(async () => {
    try {
      const iRes = await api.getIngredients();
      setIngredients(iRes.ingredients);
    } catch {
      // Silent background refresh
    }
  }, []);

  const refreshData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const [mRes, iRes] = await Promise.all([api.getMenuItems(), api.getIngredients()]);
      setMenus(mRes.menuItems);
      setIngredients(iRes.ingredients);
      void loadOutletMeta();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat data dari server API';
      setLoadError(msg);
      if (msg.toLowerCase().includes('sesi') || msg.toLowerCase().includes('autentikasi')) {
        clearSession();
        setUser(null);
      }
    } finally {
      setLoadingData(false);
    }
  }, [loadOutletMeta]);

  useEffect(() => {
    if (!isAdminRoute) return;
    let active = true;
    api
      .getMe()
      .then((res) => {
        if (!active) return;
        saveSession(res.user);
        setUser(res.user);
        setAuthChecked(true);
      })
      .catch(() => {
        if (!active) return;
        clearSession();
        setUser(null);
        setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [isAdminRoute]);

  useEffect(() => {
    if (user && authChecked && isAdminRoute) {
      void refreshData();
    }
  }, [user, authChecked, isAdminRoute, refreshData]);

  // Decouple SSE: order.updated refreshes only lightweight ingredients (avoids re-downloading 2MB Base64 menu images)
  useRealtimeRefresh(
    ['master.changed'],
    refreshData,
    Boolean(user && authChecked && isAdminRoute)
  );
  useRealtimeRefresh(
    ['order.updated'],
    refreshIngredientsOnly,
    Boolean(user && authChecked && isAdminRoute)
  );

  const handleNavigate = useCallback(
    (next: AdminScreenId) => {
      const targetPath = ADMIN_SCREEN_PATHS[next] ?? '/admin';
      navigatePath(targetPath);
    },
    [navigatePath]
  );

  const handleLogout = () => {
    void api.logout().catch(() => {});
    clearSession();
    setPlayAdminIntro(false);
    setUser(null);
    setMenus([]);
    setIngredients([]);
    navigatePath('/admin');
  };

  useEffect(() => {
    if (receiptToken) {
      document.title = `Struk Digital - ${outletName}`;
    } else if (isAdminRoute) {
      document.title = `Panel Pengelola - ${outletName}`;
    } else {
      document.title = `${outletName} - Coffee & Billiard Lounge`;
    }
  }, [receiptToken, isAdminRoute, outletName]);

  if (receiptToken) {
    return (
      <Suspense fallback={<RouteLoadingFallback dark />}>
        <P2DigitalReceipt token={receiptToken} onBack={() => navigatePath('/')} />
      </Suspense>
    );
  }

  if (!isAdminRoute) {
    return (
      <Suspense fallback={<RouteLoadingFallback dark />}>
        <SmoothScroll resetKey={pathname} />
        <P1Landing
          onOpenAdmin={() => navigatePath('/admin')}
          onOpenReceiptDemo={() => navigatePath('/r/demo')}
        />
      </Suspense>
    );
  }

  if (!user) {
    return (
      <A1Login
        onLoginSuccess={(loggedInUser) => {
          setPlayAdminIntro(true);
          setUser(loggedInUser);
          setAuthChecked(true);
        }}
      />
    );
  }

  if (!authChecked) {
    return <RouteLoadingFallback />;
  }

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <AdminShell
        activeScreen={screen}
        onNavigate={handleNavigate}
        user={user}
        outletName={outletName}
        onLogout={handleLogout}
        playIntroOnMount={playAdminIntro}
        onIntroComplete={() => setPlayAdminIntro(false)}
      >
        {loadError && (
          <div className="mb-4 rounded-2xl bg-rose-600/12 border border-rose-600/25 px-4 py-3 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void refreshData()}
              className="rounded-full bg-rose-700 text-white px-3 py-1 text-[11px] cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {loadingData && menus.length === 0 ? (
          <div className="admin-card p-10 text-center text-xs text-[#5e4d41]">
            Memuat data dari server Coffee &amp; Cue...
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="admin-card p-10 text-center text-xs text-[#5e4d41]">
                Memuat layar panel pengelola...
              </div>
            }
          >
            {screen === 'A2' && (
              <A2Dashboard
                menus={menus}
                ingredients={ingredients}
                onEditRecipe={(menuId) => {
                  setSelectedRecipeMenuId(menuId);
                  handleNavigate('A4');
                }}
                onQuickPurchase={(ingredientId) => {
                  setSelectedPurchaseIngredientId(ingredientId);
                  handleNavigate('A6');
                }}
                onNavigate={handleNavigate}
              />
            )}

            {screen === 'A3' && (
              <A3MenuManager
                menus={menus}
                onRefresh={refreshData}
                onOpenRecipe={(menuId) => {
                  setSelectedRecipeMenuId(menuId);
                  handleNavigate('A4');
                }}
              />
            )}

            {screen === 'A4' && (
              <A4RecipeEditor
                menus={menus}
                ingredients={ingredients}
                initialMenuId={selectedRecipeMenuId}
                onRefresh={refreshData}
              />
            )}

            {screen === 'A5' && (
              <A5IngredientsStock
                ingredients={ingredients}
                onRefresh={refreshData}
                onQuickPurchase={(ingredientId) => {
                  setSelectedPurchaseIngredientId(ingredientId);
                  handleNavigate('A6');
                }}
                onOpenOrder={(orderCode) => {
                  setSelectedOrderSearch(orderCode);
                  handleNavigate('A10');
                }}
              />
            )}

            {screen === 'A6' && (
              <A6Purchases
                ingredients={ingredients}
                menus={menus}
                initialIngredientId={selectedPurchaseIngredientId}
                onRefresh={refreshData}
              />
            )}

            {screen === 'A7' && (
              <A7OpnameWaste ingredients={ingredients} onRefresh={refreshData} />
            )}

            {screen === 'A8' && <A8TablesRates currentUser={user} />}

            {screen === 'A9' && <A9Reports />}

            {screen === 'A10' && (
              <A10OrderHistory
                initialSearch={selectedOrderSearch}
                onConsumeInitialSearch={() => setSelectedOrderSearch(undefined)}
              />
            )}

            {screen === 'A11' && <A11ActivityLogs />}

            {screen === 'A12' && (
              <A12UsersSettings currentUser={user} onSettingsSaved={() => void loadOutletMeta()} />
            )}

            {screen === 'A13' && <A13Devices onOpenActivityLogs={() => handleNavigate('A11')} />}
          </Suspense>
        )}
      </AdminShell>
    </Suspense>
  );
}
