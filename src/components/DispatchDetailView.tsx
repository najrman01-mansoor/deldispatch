import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  History,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  DispatchClientRecord,
  DispatchMasterRecord,
  DispatchStatus,
  DispatchWithClients,
  MasterDataBundle,
  OrderUnit,
  SheetsWorkspaceConfig,
  TransportMode,
} from '../types/dispatch';
import { PrivateDriveImage } from './PrivateDriveImage';
import { ConfirmDialog } from './ConfirmDialog';
import { SearchableSelect } from './SearchableSelect';
import { isValidRailwayTime, RailwayTimeInput } from './RailwayTimeInput';
import { updateDispatchRecord } from '../services/googleSheetsDrive';
import {
  deleteDispatchFromFirestore,
  updateDispatchInFirestore,
} from '../services/firestoreService';
import {
  syncDispatchViaAppsScript,
  triggerN8nWebhook,
} from '../services/webhookService';
import { formatIstDisplayDateTime } from '../utils/istTime';

interface DispatchDetailViewProps {
  dispatch: DispatchWithClients;
  token: string | null;
  operatorName: string;
  config: SheetsWorkspaceConfig;
  masterData: MasterDataBundle;
  isAdminSession?: boolean;
  onBack: () => void;
  onUpdated: () => Promise<void>;
  onDeleted?: () => Promise<void>;
}

const STATUS_OPTIONS: DispatchStatus[] = [
  'Dispatched',
  'In Transit',
  'Delivered',
  'Cancelled',
];

export const DispatchDetailView: React.FC<DispatchDetailViewProps> = ({
  dispatch,
  token,
  operatorName,
  config,
  masterData,
  isAdminSession = false,
  onBack,
  onUpdated,
  onDeleted,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editMaster, setEditMaster] = useState<DispatchMasterRecord>(
    dispatch.master
  );
  const [editClients, setEditClients] = useState<DispatchClientRecord[]>(
    dispatch.clients
  );
  const [editReason, setEditReason] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const driverOptions = useMemo(
    () =>
      masterData.drivers.map((d) => ({
        value: d.driverName,
        subtitle: d.phone || undefined,
      })),
    [masterData.drivers]
  );

  const vehicleOptions = useMemo(
    () =>
      masterData.vehicles.map((v) => ({
        value: v.vehicleNumber,
        subtitle: v.driverName || undefined,
      })),
    [masterData.vehicles]
  );

  const routeOptions = useMemo(
    () =>
      masterData.routes.map((r) => ({
        value: r.routeName,
        subtitle: r.destination || undefined,
      })),
    [masterData.routes]
  );

  const startEditing = () => {
    setEditMaster({ ...dispatch.master });
    setEditClients(dispatch.clients.map((c) => ({ ...c })));
    setEditReason('');
    setError(null);
    setSavedNotice(null);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setError(null);
  };

  const handleRequestSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!editReason.trim()) {
      setError('Please enter a brief reason for this edit (recorded in Audit Trail).');
      return;
    }
    for (const c of editClients) {
      if (!c.orderQuantity || c.orderQuantity <= 0) {
        setError(`Order quantity for ${c.clientName} must be greater than 0.`);
        return;
      }
      if (!isValidRailwayTime(c.calibrationTime)) {
        setError(
          `Calibration time for ${c.clientName} must be valid 24-hour railway time (e.g. 13:30).`
        );
        return;
      }
    }
    setShowConfirm(true);
  };

  const handleConfirmSave = async () => {
    setIsSaving(true);
    setError(null);
    try {
      // 1. Primary update in Firestore database
      await updateDispatchInFirestore(
        editMaster,
        editClients,
        operatorName,
        editReason.trim()
      );

      // 2. Optional update in Google Sheets if row exists and user has access
      if (token && config.dispatchSpreadsheetId && editMaster.rowNumber) {
        try {
          await updateDispatchRecord(
            token,
            config,
            editMaster,
            editClients,
            operatorName,
            editReason.trim()
          );
        } catch (sheetErr) {
          console.warn('Google Sheets update skipped or failed:', sheetErr);
        }
      } else if (config.appsScriptUrl) {
        try {
          await syncDispatchViaAppsScript(
            config.appsScriptUrl,
            config,
            'dispatch.updated',
            { master: editMaster, clients: editClients }
          );
        } catch (appsErr) {
          console.warn('Apps Script sheet update skipped or failed:', appsErr);
        }
      }

      // 3. Trigger n8n webhook
      if (config.n8nWebhookEnabled && config.n8nWebhookUrl) {
        await triggerN8nWebhook(config.n8nWebhookUrl, 'dispatch.updated', {
          master: editMaster,
          clients: editClients,
        });
      }

      setShowConfirm(false);
      setIsEditing(false);
      setSavedNotice('Dispatch record updated in database and logged in Audit Trail.');
      await onUpdated();
    } catch (err) {
      setShowConfirm(false);
      setError(
        err instanceof Error ? err.message : 'Failed to update dispatch record.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const auditEntries = useMemo(() => {
    const raw = dispatch.master.auditLog || '';
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .reverse();
  }, [dispatch.master.auditLog]);

  return (
    <div className="space-y-6">
      {/* Top Back + Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <div>
            <h2 className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {dispatch.master.dispatchId}
            </h2>
            <p className="text-xs text-slate-500">
              Created by {dispatch.master.createdBy || 'Operator'} ·{' '}
              {dispatch.master.createdAt
                ? formatIstDisplayDateTime(dispatch.master.createdAt)
                : dispatch.master.dispatchDate}
            </p>
          </div>
        </div>

        {!isEditing && (
          <div className="flex items-center gap-2">
            {isAdminSession && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Dispatch
              </button>
            )}
            <button
              type="button"
              onClick={startEditing}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Dispatch
            </button>
          </div>
        )}
      </div>

      {savedNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center gap-2 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-900">
          {error}
        </div>
      )}

      <form onSubmit={handleRequestSave} className="space-y-6">
        {/* Common Dispatch Details + Single Consignment Picture */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">
              Common Dispatch Details
            </h3>
            <span
              className={`text-xs font-semibold ${
                dispatch.master.status === 'Delivered'
                  ? 'text-emerald-700'
                  : dispatch.master.status === 'Cancelled'
                  ? 'text-red-900'
                  : dispatch.master.status === 'In Transit'
                  ? 'text-amber-700'
                  : 'text-red-800'
              }`}
            >
              Status: {isEditing ? editMaster.status : dispatch.master.status}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8">
              {!isEditing ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm">
                  <div>
                    <div className="text-xs text-slate-500">Dispatch Date</div>
                    <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                      {dispatch.master.dispatchDate}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Route / Destination</div>
                    <div className="mt-1 font-semibold text-slate-900">
                      {dispatch.master.routeName}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Vehicle Number</div>
                    <div className="mt-1 font-mono font-semibold text-slate-900">
                      {dispatch.master.vehicleNumber}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Driver Name</div>
                    <div className="mt-1 font-medium text-slate-900">
                      {dispatch.master.driverName}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Product Name</div>
                    <div className="mt-1 font-medium text-slate-900">
                      {dispatch.master.productName}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Transport Mode</div>
                    <div className="mt-1 font-medium text-slate-900">
                      {dispatch.master.transportMode}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Total Clients</div>
                    <div className="mt-1 font-mono font-semibold text-red-800 tabular-nums">
                      {dispatch.clients.length}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <div className="text-xs text-slate-500">Last Updated</div>
                    <div className="mt-1 text-xs text-slate-700">
                      {dispatch.master.updatedAt
                        ? `${formatIstDisplayDateTime(dispatch.master.updatedAt)} (${
                            dispatch.master.updatedBy || 'Operator'
                          })`
                        : 'Not modified'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Status
                    </label>
                    <select
                      value={editMaster.status}
                      onChange={(e) =>
                        setEditMaster((prev) => ({
                          ...prev,
                          status: e.target.value as DispatchStatus,
                        }))
                      }
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <SearchableSelect
                      label="Driver Name"
                      value={editMaster.driverName}
                      onChange={(val) =>
                        setEditMaster((prev) => ({ ...prev, driverName: val }))
                      }
                      options={driverOptions}
                    />
                  </div>

                  <div>
                    <SearchableSelect
                      label="Vehicle Number"
                      value={editMaster.vehicleNumber}
                      onChange={(val) =>
                        setEditMaster((prev) => ({ ...prev, vehicleNumber: val }))
                      }
                      options={vehicleOptions}
                    />
                  </div>

                  <div>
                    <SearchableSelect
                      label="Route Name"
                      value={editMaster.routeName}
                      onChange={(val) =>
                        setEditMaster((prev) => ({ ...prev, routeName: val }))
                      }
                      options={routeOptions}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Transport Mode
                    </label>
                    <select
                      value={editMaster.transportMode}
                      onChange={(e) =>
                        setEditMaster((prev) => ({
                          ...prev,
                          transportMode: e.target.value as TransportMode,
                        }))
                      }
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
                    >
                      <option value="By Road">By Road</option>
                      <option value="By Air">By Air</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Audit Trail Edit Note <span className="text-red-800">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Reason for edit (e.g. Updated delivery status)"
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Single Dispatch Consignment Picture */}
            <div className="lg:col-span-4">
              <div className="text-xs font-medium text-slate-700 mb-1.5">
                Consignment Picture
              </div>
              <PrivateDriveImage
                dispatchId={dispatch.master.dispatchId}
                fileId={dispatch.master.consignmentImageId}
                webViewLink={dispatch.master.consignmentImageUrl}
                token={token}
                alt={`Consignment photo for ${dispatch.master.dispatchId}`}
                onExpand={(url) => setLightboxUrl(url)}
                className="w-full h-44 object-cover rounded-lg"
              />
            </div>
          </div>
        </section>

        {/* Client Orders */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Associated Client Orders ({dispatch.clients.length})
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(isEditing ? editClients : dispatch.clients).map((client, idx) => (
              <div
                key={client.clientEntryId || idx}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-4"
              >
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div>
                    <div className="text-xs font-mono text-red-800 tabular-nums">
                      {client.clientEntryId}
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 mt-0.5">
                      {client.clientName}
                    </h4>
                  </div>
                  <div className="text-right font-mono font-bold text-slate-900 tabular-nums text-sm">
                    {client.orderQuantity} {client.unit}
                  </div>
                </div>

                {!isEditing ? (
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">
                        Calibration Time (24h)
                      </span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {client.calibrationTime || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Box / Bag No.</span>
                      <span className="font-mono font-medium text-slate-900">
                        {client.boxNumber || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">
                        Container / Bullets
                      </span>
                      <span className="font-mono font-medium text-slate-900">
                        {client.containerBulletsNumber || '—'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-slate-600 block mb-1">
                        Quantity
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          step="any"
                          value={client.orderQuantity}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setEditClients((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, orderQuantity: val } : item
                              )
                            );
                          }}
                          className="w-full h-8 px-2 border border-slate-300 rounded font-mono"
                        />
                        <select
                          value={client.unit}
                          onChange={(e) => {
                            const u = e.target.value as OrderUnit;
                            setEditClients((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, unit: u } : item
                              )
                            );
                          }}
                          className="h-8 px-2 border border-slate-300 rounded bg-white"
                        >
                          <option value="mCi">mCi</option>
                          <option value="Dose">Dose</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-600 block mb-1">
                        Calibration Time (24h)
                      </label>
                      <RailwayTimeInput
                        compact
                        value={client.calibrationTime}
                        onChange={(val) =>
                          setEditClients((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, calibrationTime: val }
                                : item
                            )
                          )
                        }
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 block mb-1">
                        Box / Bag No.
                      </label>
                      <input
                        type="text"
                        value={client.boxNumber}
                        onChange={(e) =>
                          setEditClients((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, boxNumber: e.target.value }
                                : item
                            )
                          )
                        }
                        className="w-full h-8 px-2 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 block mb-1">
                        Container / Bullets No.
                      </label>
                      <input
                        type="text"
                        value={client.containerBulletsNumber}
                        onChange={(e) =>
                          setEditClients((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    containerBulletsNumber: e.target.value,
                                  }
                                : item
                            )
                          )
                        }
                        className="w-full h-8 px-2 border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {isEditing && (
          <div className="flex items-center justify-end gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <button
              type="button"
              onClick={cancelEditing}
              className="px-4 py-2 text-sm font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors"
            >
              <Save className="w-4 h-4" />
              Save Changes
            </button>
          </div>
        )}
      </form>

      {/* Audit Trail */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center gap-2 pb-3 mb-3 border-b border-slate-100">
          <History className="w-4 h-4 text-red-800" />
          <h3 className="text-sm font-semibold text-slate-900">Audit Trail</h3>
        </div>
        {auditEntries.length === 0 ? (
          <p className="text-xs text-slate-500">
            Created by {dispatch.master.createdBy || 'Operator'} on{' '}
            {dispatch.master.createdAt
              ? formatIstDisplayDateTime(dispatch.master.createdAt)
              : dispatch.master.dispatchDate}
          </p>
        ) : (
          <ul className="space-y-2 text-xs text-slate-700 font-mono">
            {auditEntries.map((entry, idx) => (
              <li
                key={idx}
                className="py-1.5 px-3 bg-slate-50 border border-slate-100 rounded-md"
              >
                {entry}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Confirmation Dialog for Database Mutation */}
      <ConfirmDialog
        open={showConfirm}
        title={`Update Dispatch ${dispatch.master.dispatchId}?`}
        description={`This will update the dispatch record and ${editClients.length} client order(s) in the database and append an entry to the Audit Trail.`}
        confirmLabel="Confirm & Save"
        busy={isSaving}
        onConfirm={handleConfirmSave}
        onCancel={() => setShowConfirm(false)}
      />

      <ConfirmDialog
        open={showDeleteConfirm}
        title={`Delete Dispatch ${dispatch.master.dispatchId}?`}
        description="This permanently deletes this dispatch record, all associated client orders, and its consignment image from Firestore."
        confirmLabel="Permanently Delete"
        busy={isDeleting}
        onConfirm={async () => {
          setIsDeleting(true);
          try {
            await deleteDispatchFromFirestore(dispatch.master.dispatchId);
            setShowDeleteConfirm(false);
            if (onDeleted) {
              await onDeleted();
            } else {
              await onUpdated();
              onBack();
            }
          } catch (err) {
            setShowDeleteConfirm(false);
            setError(
              err instanceof Error
                ? err.message
                : 'Failed to delete dispatch record.'
            );
          } finally {
            setIsDeleting(false);
          }
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* Lightbox for Consignment Image */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2 bg-red-800 hover:bg-red-900 text-white rounded-full"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full consignment preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-lg shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
