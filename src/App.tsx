import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Building2,
  ClipboardList,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import {
  AppPage,
  DispatchWithClients,
  MasterDataBundle,
  SheetsWorkspaceConfig,
} from './types/dispatch';
import {
  clearAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  isDispatchStorageReady,
  isMasterConfigReady,
  loadWorkspaceConfig,
  saveWorkspaceConfig,
} from './services/configStorage';
import {
  fetchAllDispatches,
  GoogleApiError,
  loadAllMasterData,
} from './services/googleSheetsDrive';
import {
  fetchDispatchesFromFirestore,
  loadMasterListsFromFirestore,
  loadSharedWorkspaceConfig,
  saveSharedWorkspaceConfig,
  syncMasterListsToFirestore,
  testFirestoreConnection,
} from './services/firestoreService';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { DashboardView } from './components/DashboardView';
import { NewDispatchView } from './components/NewDispatchView';
import { DispatchHistoryView } from './components/DispatchHistoryView';
import { MasterDataView } from './components/MasterDataView';
import { SettingsView } from './components/SettingsView';
import { DispatchDetailView } from './components/DispatchDetailView';

const OWNER_ADMIN_EMAIL = 'najaruddinmansoor785@gmail.com';

const EMPTY_MASTER_DATA: MasterDataBundle = {
  clients: [],
  vehicles: [],
  routes: [],
  drivers: [],
  lastRefreshedAt: null,
};

const NAV_ITEMS: Array<{
  id: Exclude<AppPage, 'detail' | 'admin-setup'>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-dispatch', label: 'New Dispatch', icon: PlusCircle },
  { id: 'history', label: 'Dispatch History', icon: History },
  { id: 'clients', label: 'Client Master', icon: Building2 },
  { id: 'vehicles', label: 'Vehicle Master', icon: Truck },
  { id: 'routes', label: 'Route Master', icon: MapPin },
];

export default function App() {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [selectedDispatchId, setSelectedDispatchId] = useState<string | null>(
    null
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [config, setConfig] = useState<SheetsWorkspaceConfig>(() =>
    loadWorkspaceConfig()
  );
  const [masterData, setMasterData] =
    useState<MasterDataBundle>(EMPTY_MASTER_DATA);
  const [dispatches, setDispatches] = useState<DispatchWithClients[]>([]);

  const [isRefreshingMaster, setIsRefreshingMaster] = useState(false);
  const [isLoadingDispatches, setIsLoadingDispatches] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [globalToast, setGlobalToast] = useState<string | null>(null);

  const dispatchStorageReady = useMemo(
    () => isDispatchStorageReady(config),
    [config]
  );

  // Never expose personal email address in UI or stored operator label
  const operatorLabel = useMemo(() => {
    const name = user?.displayName?.trim();
    if (name && !name.includes('@')) return name;
    return 'Shreeji Dispatch Operator';
  }, [user]);

  const isOwnerAdmin = useMemo(
    () => user?.email?.toLowerCase() === OWNER_ADMIN_EMAIL,
    [user]
  );

  // Verify Firestore connectivity on startup
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Hidden owner-only hash route (#admin) — never exposed in staff UI
  useEffect(() => {
    const syncHash = () => {
      if (window.location.hash === '#admin' && isOwnerAdmin) {
        setActivePage('admin-setup');
      }
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, [isOwnerAdmin]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
      },
      (signedInUser) => {
        setUser(signedInUser);
        setToken(null);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleApiError = useCallback((err: unknown, fallbackMessage: string) => {
    if (err instanceof GoogleApiError && err.status === 401) {
      clearAccessToken();
      setToken(null);
      setNeedsAuth(true);
      setAuthError('Your Google session expired. Please sign in again.');
      return;
    }
    setGlobalError(err instanceof Error ? err.message : fallbackMessage);
  }, []);

  const refreshMasterData = useCallback(
    async (
      overrideToken?: string,
      overrideConfig?: SheetsWorkspaceConfig,
      quiet = false
    ) => {
      const activeToken = overrideToken || token;
      const activeConfig = overrideConfig || config;

      setIsRefreshingMaster(true);
      setGlobalError(null);
      try {
        // If Google Sheets master config is mapped and user can access Sheets, load & optionally sync Sheets -> Firestore
        if (activeToken && isMasterConfigReady(activeConfig)) {
          try {
            const bundle = await loadAllMasterData(activeToken, activeConfig);
            setMasterData(bundle);
            if (isOwnerAdmin) {
              await syncMasterListsToFirestore(bundle);
            }
            if (!quiet) {
              setGlobalToast(
                `Synced ${bundle.clients.length} clients, ${bundle.vehicles.length} vehicles, ${bundle.routes.length} routes.`
              );
            }
            return;
          } catch (sheetErr) {
            if (sheetErr instanceof GoogleApiError && sheetErr.status === 401) {
              throw sheetErr;
            }
            // Fall through to shared Firestore master lists for staff phones
          }
        }

        const firestoreBundle = await loadMasterListsFromFirestore();
        if (firestoreBundle) {
          setMasterData(firestoreBundle);
          if (!quiet) {
            setGlobalToast(
              `Loaded ${firestoreBundle.clients.length} clients, ${firestoreBundle.vehicles.length} vehicles, ${firestoreBundle.routes.length} routes from database.`
            );
          }
        }
      } catch (err) {
        handleApiError(err, 'Failed to refresh Master Data.');
      } finally {
        setIsRefreshingMaster(false);
      }
    },
    [token, config, isOwnerAdmin, handleApiError]
  );

  const refreshDispatches = useCallback(
    async (overrideToken?: string, overrideConfig?: SheetsWorkspaceConfig) => {
      const activeToken = overrideToken || token;
      const activeConfig = overrideConfig || config;

      setIsLoadingDispatches(true);
      setGlobalError(null);
      try {
        // 1. Primary load from defined Firestore database
        const firestoreList = await fetchDispatchesFromFirestore();
        const mergedMap = new Map<string, DispatchWithClients>();
        for (const item of firestoreList) {
          mergedMap.set(item.master.dispatchId, item);
        }

        // 2. Optional merge from Google Sheets if configured & accessible
        if (activeToken && isDispatchStorageReady(activeConfig)) {
          try {
            const sheetList = await fetchAllDispatches(activeToken, activeConfig);
            for (const sItem of sheetList) {
              const existing = mergedMap.get(sItem.master.dispatchId);
              if (existing) {
                mergedMap.set(sItem.master.dispatchId, {
                  ...existing,
                  master: {
                    ...existing.master,
                    rowNumber: sItem.master.rowNumber,
                  },
                });
              } else {
                mergedMap.set(sItem.master.dispatchId, sItem);
              }
            }
          } catch (sheetErr) {
            if (sheetErr instanceof GoogleApiError && sheetErr.status === 401) {
              throw sheetErr;
            }
            // Staff phone may not have access to owner's sheet — Firestore remains primary
          }
        }

        const merged = Array.from(mergedMap.values()).sort((a, b) => {
          const dateCmp = b.master.dispatchDate.localeCompare(
            a.master.dispatchDate
          );
          if (dateCmp !== 0) return dateCmp;
          return b.master.createdAt.localeCompare(a.master.createdAt);
        });
        setDispatches(merged);
      } catch (err) {
        handleApiError(err, 'Failed to load dispatch history from database.');
      } finally {
        setIsLoadingDispatches(false);
      }
    },
    [token, config, handleApiError]
  );

  // Hydrate shared Firestore config, master lists, and dispatches upon login
  useEffect(() => {
    if (!token || !user) return;
    let active = true;

    (async () => {
      let effectiveConfig = config;
      try {
        const sharedCfg = await loadSharedWorkspaceConfig();
        if (sharedCfg && active) {
          effectiveConfig = sharedCfg;
          saveWorkspaceConfig(sharedCfg);
          setConfig(sharedCfg);
        } else if (
          isOwnerAdmin &&
          (isMasterConfigReady(config) || isDispatchStorageReady(config))
        ) {
          await saveSharedWorkspaceConfig(config);
        }
      } catch (err) {
        console.warn('Unable to load shared workspace config:', err);
      }

      if (!active) return;
      const fsMaster = await loadMasterListsFromFirestore().catch(() => null);
      if (fsMaster && active) {
        setMasterData(fsMaster);
      } else if (isMasterConfigReady(effectiveConfig)) {
        await refreshMasterData(token, effectiveConfig, true);
      }

      if (!active) return;
      await refreshDispatches(token, effectiveConfig);
    })();

    return () => {
      active = false;
    };
  }, [token, user]);

  useEffect(() => {
    if (!globalToast) return;
    const timer = setTimeout(() => setGlobalToast(null), 4500);
    return () => clearTimeout(timer);
  }, [globalToast]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setToken(res.accessToken);
        setNeedsAuth(false);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or failed.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setToken(null);
    setUser(null);
    setNeedsAuth(true);
    setMasterData(EMPTY_MASTER_DATA);
    setDispatches([]);
    setActivePage('dashboard');
  };

  const handleSaveConfig = async (nextConfig: SheetsWorkspaceConfig) => {
    saveWorkspaceConfig(nextConfig);
    await saveSharedWorkspaceConfig(nextConfig);
    setConfig(nextConfig);
    if (token) {
      await refreshMasterData(token, nextConfig);
      await refreshDispatches(token, nextConfig);
    }
  };

  const handleOpenDispatchDetail = (dispatchId: string) => {
    setSelectedDispatchId(dispatchId);
    setActivePage('detail');
    setMobileMenuOpen(false);
  };

  const selectedDispatch = useMemo(
    () =>
      dispatches.find((d) => d.master.dispatchId === selectedDispatchId) ||
      null,
    [dispatches, selectedDispatchId]
  );

  const pageTitle = useMemo(() => {
    if (activePage === 'detail') return 'Dispatch Detail';
    if (activePage === 'admin-setup') return 'Workspace Administration';
    return NAV_ITEMS.find((n) => n.id === activePage)?.label || 'Dashboard';
  }, [activePage]);

  if (needsAuth || !token) {
    return (
      <div className="min-h-screen bg-white flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-md bg-white border border-red-200 rounded-2xl p-8 shadow-sm">
          <div className="flex items-center gap-3 pb-5 border-b border-red-100">
            <div className="w-11 h-11 rounded-xl bg-red-800 text-white flex items-center justify-center font-display font-bold text-lg shrink-0">
              S
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">
                <span className="text-red-800">SHREEJI</span> DISPATCH MANAGER
              </h1>
              <p className="text-xs text-slate-500">
                Shreeji Imaging & Diagnostics Centre Pvt. Ltd.
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Staff Sign In
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in with Google to record daily dispatches, upload the
              consignment photo, and sync orders directly to the Shreeji
              database.
            </p>

            {authError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900">
                {authError}
              </div>
            )}

            <div className="pt-2">
              <GoogleSignInButton
                onClick={handleLogin}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
              />
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-red-800 shrink-0" />
              <span>
                Ready for mobile and desktop staff operations with central
                database storage.
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar — Dark Red & White Theme */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="px-5 py-5 border-b border-red-100">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-800 text-white flex items-center justify-center font-display font-bold text-base shrink-0">
              S
            </div>
            <div className="min-w-0">
              <div className="text-base font-extrabold tracking-tight text-red-800 truncate">
                SHREEJI
              </div>
              <div className="text-[11px] font-medium text-slate-500 truncate">
                DISPATCH MANAGEMENT SYSTEM
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              activePage === item.id ||
              (activePage === 'detail' && item.id === 'history');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-red-800 text-white shadow-xs'
                    : 'bg-red-50/60 text-red-900 hover:bg-red-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-600 space-y-3">
          <div className="truncate">
            <div className="text-[11px] text-slate-400">Active Session</div>
            <div className="font-semibold text-slate-800 truncate">
              {operatorLabel}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white border-r border-slate-200 flex flex-col h-full z-10">
            <div className="px-4 py-4 border-b border-red-100 flex items-center justify-between">
              <div>
                <div className="text-base font-extrabold text-red-800">
                  SHREEJI
                </div>
                <div className="text-[11px] font-medium text-slate-500">
                  DISPATCH MANAGER
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-white bg-red-800 hover:bg-red-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActivePage(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      isActive
                        ? 'bg-red-800 text-white'
                        : 'bg-red-50/60 text-red-900 hover:bg-red-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 text-white bg-red-800 hover:bg-red-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-red-800 truncate hidden sm:block">
                SHREEJI IMAGING & DIAGNOSTICS CENTRE PVT. LTD.
              </div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => refreshMasterData()}
              disabled={isRefreshingMaster}
              title="Reload Client, Vehicle, Route, and Driver master lists"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-40"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  isRefreshingMaster ? 'animate-spin' : ''
                }`}
              />
              <span className="hidden sm:inline">Refresh Master Data</span>
            </button>

            {activePage !== 'new-dispatch' && (
              <button
                type="button"
                onClick={() => setActivePage('new-dispatch')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>New Dispatch</span>
              </button>
            )}
          </div>
        </header>

        {/* Notifications */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
          {globalToast && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs font-medium text-emerald-800 flex items-center justify-between gap-4">
              <span>{globalToast}</span>
              <button
                type="button"
                onClick={() => setGlobalToast(null)}
                className="p-1 text-white bg-red-800 hover:bg-red-900 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {globalError && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs font-medium text-red-900 flex items-center justify-between gap-4">
              <span>{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="p-1 text-white bg-red-800 hover:bg-red-900 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activePage === 'dashboard' && (
            <DashboardView
              dispatches={dispatches}
              masterData={masterData}
              isLoadingDispatches={isLoadingDispatches}
              isRefreshingMaster={isRefreshingMaster}
              onNewDispatch={() => setActivePage('new-dispatch')}
              onOpenHistory={() => setActivePage('history')}
              onRefreshAll={() => {
                refreshMasterData();
                refreshDispatches();
              }}
              onSelectDispatch={handleOpenDispatchDetail}
            />
          )}

          {activePage === 'new-dispatch' && (
            <NewDispatchView
              token={token}
              operatorName={operatorLabel}
              config={config}
              masterData={masterData}
              existingDispatchIds={dispatches.map((d) => d.master.dispatchId)}
              dispatchStorageReady={dispatchStorageReady}
              onDispatchCreated={(created) => {
                setDispatches((prev) => [
                  created,
                  ...prev.filter(
                    (d) => d.master.dispatchId !== created.master.dispatchId
                  ),
                ]);
              }}
              onViewDispatchDetail={handleOpenDispatchDetail}
            />
          )}

          {activePage === 'history' && (
            <DispatchHistoryView
              dispatches={dispatches}
              isLoading={isLoadingDispatches}
              onSelectDispatch={handleOpenDispatchDetail}
            />
          )}

          {(activePage === 'clients' ||
            activePage === 'vehicles' ||
            activePage === 'routes') && (
            <MasterDataView
              mode={activePage}
              masterData={masterData}
            />
          )}

          {activePage === 'admin-setup' && isOwnerAdmin && (
            <SettingsView
              token={token}
              config={config}
              onSaveConfig={handleSaveConfig}
            />
          )}

          {activePage === 'detail' && selectedDispatch && (
            <DispatchDetailView
              dispatch={selectedDispatch}
              token={token}
              operatorName={operatorLabel}
              config={config}
              masterData={masterData}
              onBack={() => setActivePage('history')}
              onUpdated={() => refreshDispatches()}
            />
          )}

          {activePage === 'detail' && !selectedDispatch && (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <p className="text-sm text-slate-600">
                Selected dispatch record could not be found.
              </p>
              <button
                type="button"
                onClick={() => setActivePage('history')}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg"
              >
                Back to Dispatch History
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
