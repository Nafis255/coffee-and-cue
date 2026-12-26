import { useCallback, useEffect, useState } from 'react';
import {
  api,
  clearSession,
  getStoredSession,
  saveSession,
  type ApiIngredient,
  type ApiMenuItem,
  type AuthUser,
} from './lib/api.js';
import { AdminShell, type AdminScreenId } from './components/AdminShell.js';
import { SmoothScroll } from './components/SmoothScroll.js';
import { useRealtimeRefresh } from './lib/useRealtimeEvents.js';
import { P1Landing } from './screens/P1LandingV2.js';
import { P2DigitalReceipt } from './screens/P2DigitalReceipt.js';
import { A1Login } from './screens/A1Login.js';
import { A2Dashboard } from './screens/A2Dashboard.js';
import { A3MenuManager } from './screens/A3MenuManager.js';
import { A4RecipeEditor } from './screens/A4RecipeEditor.js';
import { A5IngredientsStock } from './screens/A5IngredientsStock.js';
import { A6Purchases } from './screens/A6Purchases.js';
import { A7OpnameWaste } from './screens/A7OpnameWaste.js';
import { A8TablesRates } from './screens/A8TablesRates.js';
import { A9Reports } from './screens/A9Reports.js';
import { A10OrderHistory } from './screens/A10OrderHistory.js';
import { A11ActivityLogs } from './screens/A11ActivityLogs.js';
import { A12UsersSettings } from './screens/A12UsersSettings.js';
import { A13Devices } from './screens/A13Devices.js';

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [user, setUser] = useState<AuthUser | null>(() => getStoredSession()?.user ?? null);
  const [playAdminIntro, setPlayAdminIntro] = useState(false);
  const [screen, setScreen] = useState<AdminScreenId>('A2');
  const [selectedRecipeMenuId, setSelectedRecipeMenuId] = useState<string | undefined>(undefined);
  const [selectedPurchaseIngredientId, setSelectedPurchaseIngredientId] = useState<
    string | undefined
  >(undefined);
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
  const receiptMatch = pathname.match(/^\/r\/([^/]+)\/?$/);
  const receiptToken = receiptMatch ? decodeURIComponent(receiptMatch[1] ?? '') : null;

  const refreshData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const [mRes, iRes] = await Promise.all([api.getMenuItems(), api.getIngredients()]);
      setMenus(mRes.menuItems);
      setIngredients(iRes.ingredients);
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
  }, []);

  useEffect(() => {
    if (!isAdminRoute) return;
    let active = true;
    api
      .getMe()
      .then((res) => {
        if (!active) return;
        saveSession(res.user);
        setUser(res.user);
      })
      .catch(() => {
        if (!active) return;
        clearSession();
        setUser(null);
      });
    return () => {
      active = false;
    };
  }, [isAdminRoute]);

  useEffect(() => {
    if (user && isAdminRoute) {
      void refreshData();
    }
  }, [user, isAdminRoute, refreshData]);

  useRealtimeRefresh(
    ['order.updated', 'master.changed'],
    refreshData,
    Boolean(user && isAdminRoute)
  );

  const handleNavigate = useCallback((next: AdminScreenId) => {
    setScreen(next);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const handleLogout = () => {
    void api.logout().catch(() => {});
    clearSession();
    setPlayAdminIntro(false);
    setUser(null);
    setMenus([]);
    setIngredients([]);
  };

  if (receiptToken) {
    return <P2DigitalReceipt token={receiptToken} onBack={() => navigatePath('/')} />;
  }

  if (!isAdminRoute) {
    return (
      <>
        <SmoothScroll resetKey={pathname} />
        <P1Landing
          onOpenAdmin={() => navigatePath('/admin')}
          onOpenReceiptDemo={() => navigatePath('/r/demo')}
        />
      </>
    );
  }

  if (!user) {
    return (
      <A1Login
        onLoginSuccess={(loggedInUser) => {
          setPlayAdminIntro(true);
          setUser(loggedInUser);
          setScreen('A2');
        }}
      />
    );
  }

  return (
    <AdminShell
      activeScreen={screen}
      onNavigate={handleNavigate}
      user={user}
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
        <div className="admin-card p-10 text-center text-xs text-[#8a786b]">
          Memuat data dari server Coffee &amp; Cue...
        </div>
      ) : (
        <>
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
                setScreen('A4');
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
            />
          )}

          {screen === 'A6' && (
            <A6Purchases
              ingredients={ingredients}
              initialIngredientId={selectedPurchaseIngredientId}
              onRefresh={refreshData}
            />
          )}

          {screen === 'A7' && (
            <A7OpnameWaste ingredients={ingredients} onRefresh={refreshData} />
          )}

          {screen === 'A8' && <A8TablesRates />}

          {screen === 'A9' && <A9Reports />}

          {screen === 'A10' && <A10OrderHistory />}

          {screen === 'A11' && <A11ActivityLogs />}

          {screen === 'A12' && <A12UsersSettings currentUser={user} />}

          {screen === 'A13' && <A13Devices />}
        </>
      )}
    </AdminShell>
  );
}
