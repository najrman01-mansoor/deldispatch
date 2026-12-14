import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PlusCircle,
  RefreshCw,
  Settings,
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
  connectWorkspaceGoogleSignIn,
  initAuth,
  logout,
  retryAnonymousSession,
  switchSheetsGoogleAccount,
} from './services/googleAuth';
import { getCustomFirebaseConfig } from './services/firebaseConfigManager';
import {
  isDispatchStorageReady,
  isMasterConfigReady,
  loadOperatorName,
  loadWorkspaceConfig,
  saveOperatorName,
  saveWorkspaceConfig,
} from './services/configStorage';
import {
  appendExistingDispatchToSheets,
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

function checkAdminUrlRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return (
    window.location.hash === '#admin' ||
    window.location.pathname === '/admin' ||
    window.location.pathname === '/admin/' ||
    params.get('admin') === '1' ||
    params.get('admin') === 'true'
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [dbAuthWarning, setDbAuthWarning] = useState<string | null>(null);
  const [isConnectingAdmin, setIsConnectingAdmin] = useState(false);

  const [operatorName, setOperatorName] = useState<string>(() =>
    loadOperatorName()
  );

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    checkAdminUrlRequested()
  );
  const [activePage, setActivePage] = useState<AppPage>(() =>
    checkAdminUrlRequested() ? 'admin-setup' : 'dashboard'
  );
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

  const effectiveOperatorLabel = useMemo(() => {
    const clean = operatorName.trim();
    if (clean && !clean.includes('@')) return clean;
    const displayName = user?.displayName?.trim();
    if (displayName && !displayName.includes('@')) return displayName;
    return 'Shreeji Staff';
  }, [operatorName, user]);

  const hasCustomFirebase = useMemo(() => Boolean(getCustomFirebaseConfig()), []);

  const isOwnerAdmin = useMemo(
    () =>
      Boolean(
        user &&
          !user.isAnonymous &&
          user.emailVerified &&
          (hasCustomFirebase || user.email?.toLowerCase() === OWNER_ADMIN_EMAIL)
      ),
    [user, hasCustomFirebase]
  );

  const isNonAdminSignedIn = Boolean(
    user && !user.isAnonymous && !isOwnerAdmin
  );

  // Settings & destructive controls are visible ONLY when opened via Admin link AND signed in as Admin
  const isAdminSession = isAdminRoute && isOwnerAdmin;

  const visibleNavItems = useMemo(() => {
    if (!isAdminSession) return NAV_ITEMS;
    return [
      ...NAV_ITEMS,
      { id: 'admin-setup' as const, label: 'Settings', icon: Settings },
    ];
  }, [isAdminSession]);

  const handleOperatorNameChange = (val: string) => {
    setOperatorName(val);
    saveOperatorName(val);
  };

  // Verify Firestore connectivity on startup
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Hidden owner-only admin URL detection (?admin=1, /admin, or #admin)
  useEffect(() => {
    const syncAdminUrl = () => {
      if (checkAdminUrlRequested()) {
        setIsAdminRoute(true);
        setActivePage('admin-setup');
      }
    };
    syncAdminUrl();
    window.addEventListener('hashchange', syncAdminUrl);
    window.addEventListener('popstate', syncAdminUrl);
    return () => {
      window.removeEventListener('hashchange', syncAdminUrl);
      window.removeEventListener('popstate', syncAdminUrl);
    };
  }, []);

  // Silent staff session initialization — no login screen required
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setDbAuthWarning(null);
      },
      (warningMessage) => {
        setDbAuthWarning(warningMessage);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleApiError = useCallback((err: unknown, fallbackMessage: string) => {
    if (err instanceof GoogleApiError && err.status === 401) {
      clearAccessToken();
      setToken(null);
      setGlobalError(
        'Google Sheets session expired. Reconnect in Admin setup if syncing spreadsheets.'
      );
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
        // Optional Google Sheets -> Firestore sync when owner Workspace token is connected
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
        const firestoreList = await fetchDispatchesFromFirestore();
        const mergedMap = new Map<string, DispatchWithClients>();
        for (const item of firestoreList) {
          mergedMap.set(item.master.dispatchId, item);
        }

        if (activeToken && isDispatchStorageReady(activeConfig)) {
          try {
            let sheetList = await fetchAllDispatches(activeToken, activeConfig);
            const sheetIds = new Set(sheetList.map((s) => s.master.dispatchId));
            if (isOwnerAdmin) {
              const missingInSheets = firestoreList.filter(
                (f) => !sheetIds.has(f.master.dispatchId)
              );
              if (missingInSheets.length > 0) {
                for (const missingItem of missingInSheets) {
                  try {
                    await appendExistingDispatchToSheets(
                      activeToken,
                      activeConfig,
                      missingItem
                    );
                  } catch (syncErr) {
                    console.warn(
                      `Failed to sync ${missingItem.master.dispatchId} to Google Sheets:`,
                      syncErr
                    );
                  }
                }
                sheetList = await fetchAllDispatches(activeToken, activeConfig);
              }
            }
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

  // Hydrate shared Firestore config, master lists, and dispatches when Firebase session is ready
  useEffect(() => {
    if (!user) return;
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
      } else if (token && isMasterConfigReady(effectiveConfig)) {
        await refreshMasterData(token, effectiveConfig, true);
      }

      if (!active) return;
      await refreshDispatches(token || undefined, effectiveConfig);
    })();

    return () => {
      active = false;
    };
  }, [user, token]);

  useEffect(() => {
    if (!globalToast) return;
    const timer = setTimeout(() => setGlobalToast(null), 4500);
    return () => clearTimeout(timer);
  }, [globalToast]);

  const handleRetryDatabaseConnection = async () => {
    setDbAuthWarning(null);
    try {
      const u = await retryAnonymousSession();
      if (u) {
        setUser(u);
        setGlobalToast('Connected to Shreeji central database.');
      }
    } catch (err) {
      setDbAuthWarning(
        err instanceof Error
          ? err.message
          : 'Unable to start database session.'
      );
    }
  };

  const handleConnectWorkspace = async () => {
    setIsConnectingAdmin(true);
    setGlobalError(null);
    try {
      const res = await connectWorkspaceGoogleSignIn();
      setUser(res.user);
      setToken(res.accessToken);
      setDbAuthWarning(null);
      if (
        hasCustomFirebase ||
        res.user.email?.toLowerCase() === OWNER_ADMIN_EMAIL
      ) {
        setGlobalToast('Admin session & Google Sheets access connected.');
      } else {
        setGlobalError(
          'This Google account is not authorized as administrator. Sign in with the Shreeji administrator account.'
        );
      }
    } catch (err) {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'Failed to sign in to Admin.'
      );
    } finally {
      setIsConnectingAdmin(false);
    }
  };

  const handleSwitchSheetsAccount = async () => {
    setGlobalError(null);
    try {
      const nextToken = await switchSheetsGoogleAccount();
      setToken(nextToken);
      setGlobalToast('Google Sheets & Drive account switched successfully.');
    } catch (err) {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'Failed to switch Google Sheets & Drive account.'
      );
    }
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

  const handleExitAdminMode = async () => {
    await logout();
    setToken(null);
    setUser(null);
    setIsAdminRoute(false);
    setActivePage('dashboard');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/');
    }
    try {
      await retryAnonymousSession();
    } catch {
      // handled by initAuth listener if needed
    }
  };

  const pageTitle = useMemo(() => {
    if (activePage === 'detail') return 'Dispatch Detail';
    if (activePage === 'admin-setup') return 'Admin Settings';
    return NAV_ITEMS.find((n) => n.id === activePage)?.label || 'Dashboard';
  }, [activePage]);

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
          {visibleNavItems.map((item) => {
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

        <div className="p-4 border-t border-slate-200 text-xs text-slate-600 space-y-2.5">
          <div className="space-y-1.5">
            <label
              htmlFor="sidebar-staff-name"
              className="block text-[11px] font-medium text-slate-500"
            >
              Staff Name (Optional)
            </label>
            <input
              id="sidebar-staff-name"
              type="text"
              value={operatorName}
              onChange={(e) => handleOperatorNameChange(e.target.value)}
              placeholder="Shreeji Staff"
              maxLength={60}
              className="w-full h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-800"
            />
          </div>
          {isAdminSession && (
            <button
              type="button"
              onClick={handleExitAdminMode}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Exit Admin Mode
            </button>
          )}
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
              {visibleNavItems.map((item) => {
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
            <div className="p-4 border-t border-slate-200 space-y-2.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="mobile-staff-name"
                  className="block text-[11px] font-medium text-slate-500"
                >
                  Staff Name (Optional)
                </label>
                <input
                  id="mobile-staff-name"
                  type="text"
                  value={operatorName}
                  onChange={(e) => handleOperatorNameChange(e.target.value)}
                  placeholder="Shreeji Staff"
                  maxLength={60}
                  className="w-full h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-800"
                />
              </div>
              {isAdminSession && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleExitAdminMode();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Exit Admin Mode
                </button>
              )}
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
          {dbAuthWarning && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Database Setup Needed: </span>
                  <span>{dbAuthWarning}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRetryDatabaseConnection}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg whitespace-nowrap"
              >
                Retry Connection
              </button>
            </div>
          )}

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
              operatorName={effectiveOperatorLabel}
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

          {activePage === 'admin-setup' && isAdminRoute && (
            isOwnerAdmin ? (
              <SettingsView
                token={token}
                config={config}
                masterData={masterData}
                dispatches={dispatches}
                onSaveConfig={handleSaveConfig}
                onReloadMaster={() => refreshMasterData(undefined, undefined, true)}
                onReloadDispatches={() => refreshDispatches()}
                onConnectWorkspace={
                  token ? handleSwitchSheetsAccount : handleConnectWorkspace
                }
              />
            ) : (
              <div className="max-w-md mx-auto bg-white border border-red-200 rounded-2xl p-6 space-y-4 text-center">
                <h2 className="text-base font-bold text-slate-900">
                  Admin Login
                </h2>
                <p className="text-xs text-slate-600">
                  Sign in with your administrator Google account to manage
                  database records, Google Sheets, Drive folders, and webhook
                  settings.
                </p>
                {isNonAdminSignedIn && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-900">
                    Signed-in account is not authorized as administrator. Please
                    sign in with your Shreeji administrator Google account.
                  </div>
                )}
                <GoogleSignInButton
                  onClick={handleConnectWorkspace}
                  disabled={isConnectingAdmin}
                  label={
                    isConnectingAdmin
                      ? 'Signing in...'
                      : 'Sign in as Admin (Google)'
                  }
                />
                <button
                  type="button"
                  onClick={handleExitAdminMode}
                  className="w-full px-4 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors"
                >
                  Back to Staff Dashboard
                </button>
              </div>
            )
          )}

          {activePage === 'detail' && selectedDispatch && (
            <DispatchDetailView
              dispatch={selectedDispatch}
              token={token}
              operatorName={effectiveOperatorLabel}
              config={config}
              masterData={masterData}
              isAdminSession={isAdminSession}
              onBack={() => setActivePage('history')}
              onUpdated={() => refreshDispatches()}
              onDeleted={async () => {
                setSelectedDispatchId(null);
                setActivePage('history');
                await refreshDispatches();
              }}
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
