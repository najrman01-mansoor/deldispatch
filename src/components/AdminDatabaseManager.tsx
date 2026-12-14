import React, { useMemo, useState } from 'react';
import {
  Database,
  Edit3,
  ExternalLink,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DispatchWithClients, MasterDataBundle } from '../types/dispatch';
import {
  deleteDispatchFromFirestore,
  deleteMasterItemFromFirestore,
  upsertMasterItemInFirestore,
} from '../services/firestoreService';
import {
  ActiveFirebaseConfig,
  getActiveFirebaseConfig,
  getCustomFirebaseConfig,
  resetCustomFirebaseConfig,
  saveCustomFirebaseConfig,
} from '../services/firebaseConfigManager';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminDatabaseManagerProps {
  masterData: MasterDataBundle;
  dispatches: DispatchWithClients[];
  onReloadMaster: () => Promise<void>;
  onReloadDispatches: () => Promise<void>;
}

type MasterTab = 'clients' | 'vehicles' | 'drivers' | 'routes';

export const AdminDatabaseManager: React.FC<AdminDatabaseManagerProps> = ({
  masterData,
  dispatches,
  onReloadMaster,
  onReloadDispatches,
}) => {
  const [activeTab, setActiveTab] = useState<MasterTab>('clients');
  const [masterSearch, setMasterSearch] = useState('');
  const [primaryInput, setPrimaryInput] = useState('');
  const [secondaryInput, setSecondaryInput] = useState('');
  const [tertiaryInput, setTertiaryInput] = useState('');
  const [driverInput, setDriverInput] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isMutatingMaster, setIsMutatingMaster] = useState(false);

  const [dispatchSearch, setDispatchSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'master'; listType: MasterTab; id: string; label: string }
    | { kind: 'dispatch'; dispatchId: string }
    | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const activeFb = getActiveFirebaseConfig();
  const isCustomDb = Boolean(getCustomFirebaseConfig());
  const [fbDraft, setFbDraft] = useState<ActiveFirebaseConfig>(activeFb);
  const [fbJsonInput, setFbJsonInput] = useState('');
  const [showDbSwitchConfirm, setShowDbSwitchConfirm] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const masterRows = useMemo(() => {
    const q = masterSearch.trim().toLowerCase();
    if (activeTab === 'clients') {
      return masterData.clients
        .map((c) => ({
          id: c.id || '',
          primary: c.name,
          secondary: c.code || '',
          tertiary: c.city || '',
          driver: '',
        }))
        .filter(
          (r) =>
            !q ||
            r.primary.toLowerCase().includes(q) ||
            r.secondary.toLowerCase().includes(q) ||
            r.tertiary.toLowerCase().includes(q)
        );
    }
    if (activeTab === 'vehicles') {
      return masterData.vehicles
        .map((v) => ({
          id: v.id || '',
          primary: v.vehicleNumber,
          secondary: v.vehicleType || '',
          tertiary: '',
          driver: v.driverName || '',
        }))
        .filter(
          (r) =>
            !q ||
            r.primary.toLowerCase().includes(q) ||
            r.driver.toLowerCase().includes(q) ||
            r.secondary.toLowerCase().includes(q)
        );
    }
    if (activeTab === 'drivers') {
      return masterData.drivers
        .map((d) => ({
          id: d.id || '',
          primary: d.driverName,
          secondary: d.phone || '',
          tertiary: '',
          driver: '',
        }))
        .filter(
          (r) =>
            !q ||
            r.primary.toLowerCase().includes(q) ||
            r.secondary.toLowerCase().includes(q)
        );
    }
    return masterData.routes
      .map((rt) => ({
        id: rt.id || '',
        primary: rt.routeName,
        secondary: rt.destination || '',
        tertiary: rt.defaultMode || '',
        driver: '',
      }))
      .filter(
        (r) =>
          !q ||
          r.primary.toLowerCase().includes(q) ||
          r.secondary.toLowerCase().includes(q)
      );
  }, [activeTab, masterData, masterSearch]);

  const filteredDispatches = useMemo(() => {
    const q = dispatchSearch.trim().toLowerCase();
    return dispatches.filter(({ master }) => {
      if (!q) return true;
      return (
        master.dispatchId.toLowerCase().includes(q) ||
        master.routeName.toLowerCase().includes(q) ||
        master.vehicleNumber.toLowerCase().includes(q) ||
        master.driverName.toLowerCase().includes(q) ||
        master.dispatchDate.includes(q)
      );
    });
  }, [dispatches, dispatchSearch]);

  const resetMasterForm = () => {
    setEditingId(null);
    setPrimaryInput('');
    setSecondaryInput('');
    setTertiaryInput('');
    setDriverInput('');
  };

  const handleSaveMasterItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryInput.trim()) {
      setError('Primary name / number is required.');
      return;
    }
    setIsMutatingMaster(true);
    setError(null);
    setNotice(null);
    try {
      await upsertMasterItemInFirestore(activeTab, editingId || undefined, {
        primaryValue: primaryInput,
        secondaryValue: secondaryInput,
        tertiaryValue: tertiaryInput,
        driverValue: activeTab === 'vehicles' ? driverInput : undefined,
      });
      await onReloadMaster();
      setNotice(
        editingId
          ? `Updated record "${primaryInput.trim()}" in database.`
          : `Added "${primaryInput.trim()}" to database.`
      );
      resetMasterForm();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save master record.'
      );
    } finally {
      setIsMutatingMaster(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setError(null);
    setNotice(null);
    try {
      if (deleteTarget.kind === 'master') {
        await deleteMasterItemFromFirestore(
          deleteTarget.listType,
          deleteTarget.id
        );
        await onReloadMaster();
        setNotice(`Deleted "${deleteTarget.label}" from database.`);
      } else {
        await deleteDispatchFromFirestore(deleteTarget.dispatchId);
        await onReloadDispatches();
        setNotice(
          `Deleted dispatch ${deleteTarget.dispatchId} and its client entries.`
        );
      }
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete operation failed.');
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleParseFirebaseJson = () => {
    setError(null);
    try {
      const cleaned = fbJsonInput
        .trim()
        .replace(/^const\s+\w+\s*=\s*/, '')
        .replace(/;$/, '');
      const parsed = JSON.parse(cleaned) as Partial<ActiveFirebaseConfig>;
      if (!parsed.apiKey || !parsed.projectId || !parsed.authDomain || !parsed.appId) {
        setError(
          'JSON must include apiKey, authDomain, projectId, and appId from Firebase Web App settings.'
        );
        return;
      }
      setFbDraft({
        apiKey: String(parsed.apiKey),
        authDomain: String(parsed.authDomain),
        projectId: String(parsed.projectId),
        appId: String(parsed.appId),
        firestoreDatabaseId: parsed.firestoreDatabaseId
          ? String(parsed.firestoreDatabaseId)
          : '',
        storageBucket: parsed.storageBucket ? String(parsed.storageBucket) : '',
        messagingSenderId: parsed.messagingSenderId
          ? String(parsed.messagingSenderId)
          : '',
      });
      setNotice('Parsed Firebase config fields below. Review and click Switch Database to apply.');
    } catch {
      setError('Invalid JSON format. Paste valid JSON keys with double quotes.');
    }
  };

  const handleApplyDatabaseSwitch = () => {
    if (
      !fbDraft.projectId.trim() ||
      !fbDraft.apiKey.trim() ||
      !fbDraft.authDomain.trim() ||
      !fbDraft.appId.trim()
    ) {
      setError('Project ID, API Key, Auth Domain, and App ID are required.');
      setShowDbSwitchConfirm(false);
      return;
    }
    saveCustomFirebaseConfig({
      ...fbDraft,
      firestoreDatabaseId: fbDraft.firestoreDatabaseId?.trim() || undefined,
    });
    window.location.reload();
  };

  const handleResetDatabase = () => {
    resetCustomFirebaseConfig();
    window.location.reload();
  };

  const primaryLabel =
    activeTab === 'clients'
      ? 'Client Name *'
      : activeTab === 'vehicles'
      ? 'Vehicle Number *'
      : activeTab === 'drivers'
      ? 'Driver Name *'
      : 'Route Name *';

  const secondaryLabel =
    activeTab === 'clients'
      ? 'Client Code'
      : activeTab === 'vehicles'
      ? 'Vehicle Type'
      : activeTab === 'drivers'
      ? 'Phone'
      : 'Destination';

  const tertiaryLabel =
    activeTab === 'clients'
      ? 'City / Location'
      : activeTab === 'routes'
      ? 'Default Mode'
      : null;

  const firestoreConsoleUrl = activeFb.firestoreDatabaseId
    ? `https://console.firebase.google.com/project/${activeFb.projectId}/firestore/databases/${activeFb.firestoreDatabaseId}/data`
    : `https://console.firebase.google.com/project/${activeFb.projectId}/firestore/data`;

  return (
    <div className="space-y-6">
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs font-medium text-emerald-800 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 text-white bg-red-800 hover:bg-red-900 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs font-medium text-red-900 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 text-white bg-red-800 hover:bg-red-900 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 1. Master Data Direct Editor (Add / Edit / Delete Clients, Vehicles, Drivers, Routes) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Master Data Manager (Add, Edit & Delete Database Records)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes save directly to Firestore and update all staff phones immediately.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['clients', `Clients (${masterData.clients.length})`],
                ['vehicles', `Vehicles (${masterData.vehicles.length})`],
                ['drivers', `Drivers (${masterData.drivers.length})`],
                ['routes', `Routes (${masterData.routes.length})`],
              ] as Array<[MasterTab, string]>
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setActiveTab(tab);
                  setMasterSearch('');
                  resetMasterForm();
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  activeTab === tab
                    ? 'bg-red-800 text-white'
                    : 'bg-red-50 text-red-900 hover:bg-red-800 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Add / Edit Record Form */}
        <form
          onSubmit={handleSaveMasterItem}
          className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-slate-800">
            {editingId ? `Editing Record` : `Add New Record to ${activeTab}`}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {primaryLabel}
              </label>
              <input
                type="text"
                value={primaryInput}
                onChange={(e) => setPrimaryInput(e.target.value)}
                placeholder={primaryLabel.replace(' *', '')}
                className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {secondaryLabel}
              </label>
              <input
                type="text"
                value={secondaryInput}
                onChange={(e) => setSecondaryInput(e.target.value)}
                placeholder={secondaryLabel}
                className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
              />
            </div>

            {activeTab === 'vehicles' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Default Driver Name
                </label>
                <input
                  type="text"
                  value={driverInput}
                  onChange={(e) => setDriverInput(e.target.value)}
                  placeholder="Driver Name"
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
                />
              </div>
            )}

            {tertiaryLabel && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  {tertiaryLabel}
                </label>
                <input
                  type="text"
                  value={tertiaryInput}
                  onChange={(e) => setTertiaryInput(e.target.value)}
                  placeholder={tertiaryLabel}
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={isMutatingMaster}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg disabled:opacity-50"
            >
              {editingId ? (
                <>
                  <Save className="w-3.5 h-3.5" />
                  Update Record
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  Add Record
                </>
              )}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetMasterForm}
                className="px-3 py-2 text-xs font-medium text-white bg-red-900 hover:bg-red-950 rounded-lg"
              >
                Cancel Edit
              </button>
            )}
          </div>
        </form>

        {/* Search & Table */}
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={masterSearch}
            onChange={(e) => setMasterSearch(e.target.value)}
            placeholder={`Search ${activeTab}...`}
            className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
          />
        </div>

        <div className="border border-slate-200 rounded-lg overflow-hidden max-h-80 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
              <tr>
                <th className="py-2.5 px-3">{primaryLabel.replace(' *', '')}</th>
                <th className="py-2.5 px-3">{secondaryLabel}</th>
                {activeTab === 'vehicles' && <th className="py-2.5 px-3">Driver</th>}
                {tertiaryLabel && <th className="py-2.5 px-3">{tertiaryLabel}</th>}
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {masterRows.slice(0, 150).map((row, idx) => (
                <tr key={row.id || `${row.primary}-${idx}`} className="hover:bg-slate-50">
                  <td className="py-2 px-3 font-medium text-slate-900">
                    {row.primary}
                  </td>
                  <td className="py-2 px-3 text-slate-600">
                    {row.secondary || '—'}
                  </td>
                  {activeTab === 'vehicles' && (
                    <td className="py-2 px-3 text-slate-600">
                      {row.driver || '—'}
                    </td>
                  )}
                  {tertiaryLabel && (
                    <td className="py-2 px-3 text-slate-600">
                      {row.tertiary || '—'}
                    </td>
                  )}
                  <td className="py-2 px-3 text-right whitespace-nowrap space-x-1.5">
                    {row.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(row.id);
                            setPrimaryInput(row.primary);
                            setSecondaryInput(row.secondary);
                            setTertiaryInput(row.tertiary);
                            setDriverInput(row.driver);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-red-800 hover:bg-red-900 rounded"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'master',
                              listType: activeTab,
                              id: row.id,
                              label: row.primary,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-red-900 hover:bg-red-950 rounded"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        Sync from Sheets first
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {masterRows.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="py-6 text-center text-slate-400"
                  >
                    No matching records found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Dispatch Records Manager (Delete Dispatches) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Dispatch Records Manager (Delete Dispatches)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Permanently remove test or mistaken dispatches from the Firestore database.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={dispatchSearch}
              onChange={(e) => setDispatchSearch(e.target.value)}
              placeholder="Search Dispatch ID, route..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
            />
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-hidden max-h-72 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
              <tr>
                <th className="py-2.5 px-3">Dispatch ID</th>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Route</th>
                <th className="py-2.5 px-3">Vehicle</th>
                <th className="py-2.5 px-3 text-right">Clients</th>
                <th className="py-2.5 px-3 text-right">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDispatches.slice(0, 100).map(({ master, clients }, idx) => (
                <tr key={`${master.dispatchId}-${idx}`} className="hover:bg-slate-50">
                  <td className="py-2 px-3 font-mono font-semibold text-red-800">
                    {master.dispatchId}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-600">
                    {master.dispatchDate}
                  </td>
                  <td className="py-2 px-3 text-slate-900 truncate max-w-[180px]">
                    {master.routeName}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-700">
                    {master.vehicleNumber}
                  </td>
                  <td className="py-2 px-3 text-right font-mono">
                    {clients.length || master.totalClients}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          kind: 'dispatch',
                          dispatchId: master.dispatchId,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-red-900 hover:bg-red-950 rounded"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {filteredDispatches.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    No dispatches found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Firebase Database Connection & Switcher */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-red-800" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Firebase Database Connection
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Active Project:{' '}
                <span className="font-mono text-slate-800">{activeFb.projectId}</span>{' '}
                · Database:{' '}
                <span className="font-mono text-slate-800">
                  {activeFb.firestoreDatabaseId || '(default)'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={firestoreConsoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Firebase Database
            </a>
            {isCustomDb && (
              <button
                type="button"
                onClick={handleResetDatabase}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-900 hover:bg-red-950 rounded-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset to Default Database
              </button>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Quick Paste Replacement Firebase Web Config JSON (Optional)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <textarea
                rows={2}
                value={fbJsonInput}
                onChange={(e) => setFbJsonInput(e.target.value)}
                placeholder='{"apiKey":"...","authDomain":"...","projectId":"...","appId":"...","firestoreDatabaseId":"(default)"}'
                className="flex-1 p-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
              />
              <button
                type="button"
                onClick={handleParseFirebaseJson}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg whitespace-nowrap self-start sm:self-stretch"
              >
                Load JSON
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">Project ID</label>
              <input
                type="text"
                value={fbDraft.projectId}
                onChange={(e) =>
                  setFbDraft((p) => ({ ...p, projectId: e.target.value }))
                }
                className="w-full h-9 px-2.5 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">
                Firestore Database ID (blank for default)
              </label>
              <input
                type="text"
                value={fbDraft.firestoreDatabaseId || ''}
                onChange={(e) =>
                  setFbDraft((p) => ({
                    ...p,
                    firestoreDatabaseId: e.target.value,
                  }))
                }
                placeholder="(default)"
                className="w-full h-9 px-2.5 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Auth Domain</label>
              <input
                type="text"
                value={fbDraft.authDomain}
                onChange={(e) =>
                  setFbDraft((p) => ({ ...p, authDomain: e.target.value }))
                }
                className="w-full h-9 px-2.5 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Web API Key</label>
              <input
                type="text"
                value={fbDraft.apiKey}
                onChange={(e) =>
                  setFbDraft((p) => ({ ...p, apiKey: e.target.value }))
                }
                className="w-full h-9 px-2.5 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-slate-600 mb-1">App ID</label>
              <input
                type="text"
                value={fbDraft.appId}
                onChange={(e) =>
                  setFbDraft((p) => ({ ...p, appId: e.target.value }))
                }
                className="w-full h-9 px-2.5 font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-slate-500">
              Runtime database override applies immediately to this browser; to update the default database for all staff phones permanently, update <code>firebase-applet-config.json</code>.
            </p>
            <button
              type="button"
              onClick={() => setShowDbSwitchConfirm(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              Switch & Reload Database
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === 'dispatch'
            ? `Delete Dispatch ${deleteTarget.dispatchId}?`
            : `Delete "${deleteTarget?.label || ''}"?`
        }
        description={
          deleteTarget?.kind === 'dispatch'
            ? 'This permanently removes the dispatch record, all associated client orders, and its consignment image from Firestore.'
            : 'This permanently deletes this master data entry from Firestore.'
        }
        confirmLabel="Permanently Delete"
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={showDbSwitchConfirm}
        title="Switch Active Firebase Database?"
        description={`The app will reload and connect to project "${fbDraft.projectId}". Ensure Anonymous Auth, Google Auth, and Firestore Rules are enabled on that project.`}
        confirmLabel="Switch & Reload"
        onConfirm={handleApplyDatabaseSwitch}
        onCancel={() => setShowDbSwitchConfirm(false)}
      />
    </div>
  );
};
