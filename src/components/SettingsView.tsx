import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FolderPlus,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  Webhook,
} from 'lucide-react';
import {
  DispatchWithClients,
  DriveFileSummary,
  MasterDataBundle,
  SheetsWorkspaceConfig,
  SpreadsheetMetadata,
} from '../types/dispatch';
import {
  createDriveFolder,
  createStarterDispatchSpreadsheet,
  ensureDispatchSheetsExist,
  extractDriveFolderId,
  extractSpreadsheetId,
  getSheetHeaders,
  getSpreadsheetMetadata,
  listUserDriveFolders,
  listUserSpreadsheets,
} from '../services/googleSheetsDrive';
import {
  DEFAULT_N8N_WEBHOOK_URL,
  syncDispatchViaAppsScript,
  triggerN8nWebhook,
} from '../services/webhookService';
import { getIstIsoString } from '../utils/istTime';
import { ConfirmDialog } from './ConfirmDialog';
import { AdminDatabaseManager } from './AdminDatabaseManager';

interface SettingsViewProps {
  token: string | null;
  config: SheetsWorkspaceConfig;
  masterData: MasterDataBundle;
  dispatches: DispatchWithClients[];
  onSaveConfig: (next: SheetsWorkspaceConfig) => Promise<void>;
  onReloadMaster: () => Promise<void>;
  onReloadDispatches: () => Promise<void>;
  onConnectWorkspace?: () => Promise<void>;
}

function guessColumn(headers: string[], keywords: string[]): string {
  for (const kw of keywords) {
    const exact = headers.find((h) => h.toLowerCase() === kw);
    if (exact) return exact;
  }
  for (const kw of keywords) {
    const partial = headers.find((h) => h.toLowerCase().includes(kw));
    if (partial) return partial;
  }
  return headers[0] || '';
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  token,
  config,
  masterData,
  dispatches,
  onSaveConfig,
  onReloadMaster,
  onReloadDispatches,
  onConnectWorkspace,
}) => {
  const [draft, setDraft] = useState<SheetsWorkspaceConfig>(config);
  const [driveSheets, setDriveSheets] = useState<DriveFileSummary[]>([]);
  const [driveFolders, setDriveFolders] = useState<DriveFileSummary[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);

  const [metaCache, setMetaCache] = useState<Record<string, SpreadsheetMetadata>>({});
  const [headerCache, setHeaderCache] = useState<Record<string, string[]>>({});

  const [isSaving, setIsSaving] = useState(false);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [isTestingWebhook, setIsTestingWebhook] = useState(false);
  const [webhookTestStatus, setWebhookTestStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [isTestingAppsScript, setIsTestingAppsScript] = useState(false);
  const [appsScriptTestStatus, setAppsScriptTestStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [copiedAppsScript, setCopiedAppsScript] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCreateSpreadsheetConfirm, setShowCreateSpreadsheetConfirm] =
    useState(false);
  const [showCreateFolderConfirm, setShowCreateFolderConfirm] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const loadDriveCatalog = async () => {
    if (!token) return;
    setLoadingDrive(true);
    setError(null);
    try {
      const [sheets, folders] = await Promise.all([
        listUserSpreadsheets(token),
        listUserDriveFolders(token),
      ]);
      setDriveSheets(sheets);
      setDriveFolders(folders);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to list spreadsheets from Google Drive.'
      );
    } finally {
      setLoadingDrive(false);
    }
  };

  useEffect(() => {
    if (token) {
      loadDriveCatalog();
    }
  }, [token]);

  const inspectSpreadsheet = async (rawId: string): Promise<SpreadsheetMetadata | null> => {
    if (!token || !rawId.trim()) return null;
    const id = extractSpreadsheetId(rawId);
    if (metaCache[id]) return metaCache[id];
    const meta = await getSpreadsheetMetadata(token, id);
    setMetaCache((prev) => ({ ...prev, [id]: meta }));
    return meta;
  };

  const inspectSheetHeaders = async (
    rawId: string,
    sheetName: string
  ): Promise<string[]> => {
    if (!token || !rawId.trim() || !sheetName) return [];
    const id = extractSpreadsheetId(rawId);
    const key = `${id}::${sheetName}`;
    if (headerCache[key]) return headerCache[key];
    const headers = await getSheetHeaders(token, id, sheetName);
    setHeaderCache((prev) => ({ ...prev, [key]: headers }));
    return headers;
  };

  useEffect(() => {
    if (!token) return;
    const ids = new Set(
      [
        draft.clientMaster.spreadsheetId,
        draft.vehicleMaster.spreadsheetId,
        draft.routeMaster.spreadsheetId,
        draft.driverMaster.spreadsheetId,
        draft.dispatchSpreadsheetId,
      ].filter(Boolean)
    );
    ids.forEach((id) => {
      inspectSpreadsheet(id).catch(() => {});
    });
    if (draft.clientMaster.spreadsheetId && draft.clientMaster.sheetName) {
      inspectSheetHeaders(
        draft.clientMaster.spreadsheetId,
        draft.clientMaster.sheetName
      ).catch(() => {});
    }
    if (draft.vehicleMaster.spreadsheetId && draft.vehicleMaster.sheetName) {
      inspectSheetHeaders(
        draft.vehicleMaster.spreadsheetId,
        draft.vehicleMaster.sheetName
      ).catch(() => {});
    }
    if (draft.routeMaster.spreadsheetId && draft.routeMaster.sheetName) {
      inspectSheetHeaders(
        draft.routeMaster.spreadsheetId,
        draft.routeMaster.sheetName
      ).catch(() => {});
    }
    if (
      !draft.driverMaster.useVehicleMasterDriverColumn &&
      draft.driverMaster.spreadsheetId &&
      draft.driverMaster.sheetName
    ) {
      inspectSheetHeaders(
        draft.driverMaster.spreadsheetId,
        draft.driverMaster.sheetName
      ).catch(() => {});
    }
  }, [token]);

  const handleSelectMasterSpreadsheet = async (
    section: 'clientMaster' | 'vehicleMaster' | 'routeMaster' | 'driverMaster',
    rawId: string
  ) => {
    setError(null);
    const id = extractSpreadsheetId(rawId);
    setDraft((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        spreadsheetId: id,
      },
    }));

    if (!id || !token) return;
    try {
      const meta = await inspectSpreadsheet(id);
      if (!meta) return;
      const defaultTab =
        meta.sheets.find((s) =>
          section === 'clientMaster'
            ? s.title.toLowerCase().includes('client')
            : section === 'vehicleMaster'
            ? s.title.toLowerCase().includes('vehicle')
            : section === 'routeMaster'
            ? s.title.toLowerCase().includes('route')
            : s.title.toLowerCase().includes('driver')
        )?.title ||
        meta.sheets[0]?.title ||
        '';

      const headers = defaultTab
        ? await inspectSheetHeaders(id, defaultTab)
        : [];

      setDraft((prev) => {
        const current = prev[section];
        let primary = current.primaryColumn;
        let secondary = current.secondaryColumn;
        let tertiary = current.tertiaryColumn;
        let driverCol = current.driverColumn;

        if (headers.length > 0) {
          if (section === 'clientMaster') {
            primary = guessColumn(headers, [
              'client_name',
              'client name',
              'hospital',
              'customer',
              'name',
            ]);
            secondary = headers.find(
              (h) =>
                h !== primary &&
                (h.toLowerCase().includes('code') ||
                  h.toLowerCase().includes('id'))
            );
            tertiary = headers.find(
              (h) =>
                h !== primary &&
                (h.toLowerCase().includes('city') ||
                  h.toLowerCase().includes('location') ||
                  h.toLowerCase().includes('address'))
            );
          } else if (section === 'vehicleMaster') {
            primary = guessColumn(headers, [
              'vehicle_number',
              'vehicle no',
              'vehicle',
              'reg',
              'registration',
            ]);
            driverCol = headers.find(
              (h) => h !== primary && h.toLowerCase().includes('driver')
            );
            secondary = headers.find(
              (h) =>
                h !== primary &&
                h !== driverCol &&
                (h.toLowerCase().includes('type') ||
                  h.toLowerCase().includes('model'))
            );
          } else if (section === 'routeMaster') {
            primary = guessColumn(headers, [
              'route_name',
              'route',
              'destination',
              'location',
            ]);
            secondary = headers.find(
              (h) =>
                h !== primary &&
                (h.toLowerCase().includes('destination') ||
                  h.toLowerCase().includes('city'))
            );
            tertiary = headers.find(
              (h) =>
                h !== primary &&
                h !== secondary &&
                h.toLowerCase().includes('mode')
            );
          } else {
            primary = guessColumn(headers, ['driver_name', 'driver', 'name']);
            secondary = headers.find(
              (h) =>
                h !== primary &&
                (h.toLowerCase().includes('phone') ||
                  h.toLowerCase().includes('mobile'))
            );
          }
        }

        return {
          ...prev,
          [section]: {
            ...prev[section],
            spreadsheetId: id,
            spreadsheetTitle: meta.title,
            sheetName: defaultTab,
            primaryColumn: primary || '',
            secondaryColumn: secondary || '',
            tertiaryColumn: tertiary || '',
            driverColumn: driverCol || '',
          },
        };
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to inspect spreadsheet.'
      );
    }
  };

  const handleSelectTab = async (
    section: 'clientMaster' | 'vehicleMaster' | 'routeMaster' | 'driverMaster',
    sheetName: string
  ) => {
    const id = draft[section].spreadsheetId;
    setDraft((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        sheetName,
        primaryColumn: '',
      },
    }));
    if (!id || !sheetName || !token) return;
    try {
      const headers = await inspectSheetHeaders(id, sheetName);
      setDraft((prev) => ({
        ...prev,
        [section]: {
          ...prev[section],
          sheetName,
          primaryColumn: headers[0] || '',
        },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read headers.');
    }
  };

  const handleApplySameSpreadsheetToAll = async () => {
    const id = draft.clientMaster.spreadsheetId;
    if (!id) return;
    await handleSelectMasterSpreadsheet('vehicleMaster', id);
    await handleSelectMasterSpreadsheet('routeMaster', id);
    setDraft((prev) => ({
      ...prev,
      dispatchSpreadsheetId: prev.dispatchSpreadsheetId || id,
    }));
    setStatusMessage(
      'Applied the same spreadsheet across Vehicle Master, Route Master, and Dispatch Operations. Review each tab and column below.'
    );
  };

  const handleCreateStarterSpreadsheet = async () => {
    if (!token) return;
    setIsProvisioning(true);
    setError(null);
    try {
      const created = await createStarterDispatchSpreadsheet(token);
      setMetaCache((prev) => ({ ...prev, [created.spreadsheetId]: created }));
      setDriveSheets((prev) => [
        { id: created.spreadsheetId, name: created.title },
        ...prev,
      ]);
      setDraft((prev) => ({
        ...prev,
        dispatchSpreadsheetId: created.spreadsheetId,
        dispatchSpreadsheetTitle: created.title,
        dispatchMasterSheetName: 'DISPATCH_MASTER',
        dispatchClientsSheetName: 'DISPATCH_CLIENTS',
      }));
      setStatusMessage(
        `Created "${created.title}" with DISPATCH_MASTER and DISPATCH_CLIENTS tabs.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to create starter dispatch spreadsheet.'
      );
    } finally {
      setIsProvisioning(false);
      setShowCreateSpreadsheetConfirm(false);
    }
  };

  const handleCreateDriveFolder = async () => {
    if (!token) return;
    setIsProvisioning(true);
    setError(null);
    try {
      const folder = await createDriveFolder(
        token,
        'Shreeji Consignment Images'
      );
      setDriveFolders((prev) => [folder, ...prev]);
      setDraft((prev) => ({
        ...prev,
        driveFolderId: folder.id,
        driveFolderName: folder.name,
      }));
      setStatusMessage(
        `Created Google Drive folder "${folder.name}" for consignment images.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create Drive folder.'
      );
    } finally {
      setIsProvisioning(false);
      setShowCreateFolderConfirm(false);
    }
  };

  const handleTestWebhook = async () => {
    setIsTestingWebhook(true);
    setWebhookTestStatus(null);
    const url = draft.n8nWebhookUrl.trim() || DEFAULT_N8N_WEBHOOK_URL;
    const res = await triggerN8nWebhook(url, 'webhook.test', {
      test: true,
      message: 'Connection test from SHREEJI DISPATCH MANAGER',
      sampleCalibrationTime: '13:30',
      sampleIstTimestamp: getIstIsoString(),
    });
    setWebhookTestStatus({ ok: res.ok, message: res.message });
    setIsTestingWebhook(false);
  };

  const APPS_SCRIPT_CODE = `function doPost(e) {
  var data = JSON.parse(e.postData.contents || '{}');
  if (data.event === 'sheets.test') {
    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  }
  var ss = data.spreadsheetId ? SpreadsheetApp.openById(data.spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet();
  var masterName = data.dispatchMasterSheetName || 'DISPATCH_MASTER';
  var clientsName = data.dispatchClientsSheetName || 'DISPATCH_CLIENTS';
  var masterSheet = ss.getSheetByName(masterName) || ss.insertSheet(masterName);
  var clientsSheet = ss.getSheetByName(clientsName) || ss.insertSheet(clientsName);
  if (masterSheet.getLastRow() === 0) {
    masterSheet.appendRow(['Dispatch_ID','Dispatch_Date','Driver_Name','Vehicle_Number','Route_Name','Product_Name','Transport_Mode','Total_Clients','Consignment_Image_ID','Consignment_Image_URL','Created_At','Created_By','Status','Updated_At','Updated_By','Audit_Log']);
  }
  if (clientsSheet.getLastRow() === 0) {
    clientsSheet.appendRow(['Client_Entry_ID','Dispatch_ID','Client_Name','Order_Quantity','Unit','Calibration_Time','Box_Number','Container_Bullets_Number','Consignment_Image_ID','Consignment_Image_URL','Created_At']);
  }
  if (data.masterRow && data.masterRow.length) {
    var mVals = masterSheet.getDataRange().getValues();
    var mRowIdx = -1;
    for (var i = 1; i < mVals.length; i++) {
      if (String(mVals[i][0]) === String(data.dispatchId)) { mRowIdx = i + 1; break; }
    }
    if (mRowIdx > 0) {
      masterSheet.getRange(mRowIdx, 1, 1, data.masterRow.length).setValues([data.masterRow]);
    } else {
      masterSheet.appendRow(data.masterRow);
    }
  }
  if (data.clientRows && data.clientRows.length) {
    var cVals = clientsSheet.getDataRange().getValues();
    data.clientRows.forEach(function(row) {
      var cRowIdx = -1;
      for (var j = 1; j < cVals.length; j++) {
        if (String(cVals[j][0]) === String(row[0])) { cRowIdx = j + 1; break; }
      }
      if (cRowIdx > 0) {
        clientsSheet.getRange(cRowIdx, 1, 1, row.length).setValues([row]);
      } else {
        clientsSheet.appendRow(row);
      }
    });
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;

  const handleTestAppsScript = async () => {
    const url = (draft.appsScriptUrl || '').trim();
    if (!url) {
      setAppsScriptTestStatus({
        ok: false,
        message: 'Paste your Google Apps Script Web App URL first.',
      });
      return;
    }
    setIsTestingAppsScript(true);
    setAppsScriptTestStatus(null);
    const res = await syncDispatchViaAppsScript(url, draft, 'sheets.test');
    setAppsScriptTestStatus({ ok: res.ok, message: res.message });
    setIsTestingAppsScript(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    setStatusMessage(null);

    try {
      if (token && draft.dispatchSpreadsheetId) {
        await ensureDispatchSheetsExist(
          token,
          draft.dispatchSpreadsheetId,
          draft.dispatchMasterSheetName || 'DISPATCH_MASTER',
          draft.dispatchClientsSheetName || 'DISPATCH_CLIENTS'
        );
      }
      await onSaveConfig(draft);
      setStatusMessage(
        'Configuration saved and master data refreshed from Google Sheets.'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save configuration or verify Google Sheets.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const renderMasterSection = (
    title: string,
    description: string,
    section: 'clientMaster' | 'vehicleMaster' | 'routeMaster',
    options: { showDriverCol?: boolean; thirdLabel?: string; secondLabel: string }
  ) => {
    const cfg = draft[section];
    const cleanId = extractSpreadsheetId(cfg.spreadsheetId || '');
    const meta = cleanId ? metaCache[cleanId] : undefined;
    const headers =
      cleanId && cfg.sheetName
        ? headerCache[`${cleanId}::${cfg.sheetName}`] || []
        : [];

    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{description}</p>
          </div>
          {section === 'clientMaster' && cfg.spreadsheetId && (
            <button
              type="button"
              onClick={handleApplySameSpreadsheetToAll}
              className="px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors"
            >
              Use this spreadsheet for all tabs
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Select Existing Google Spreadsheet
            </label>
            <select
              value={cleanId}
              onChange={(e) =>
                handleSelectMasterSpreadsheet(section, e.target.value)
              }
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
            >
              <option value="">-- Choose from your Google Drive --</option>
              {driveSheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Or Paste Spreadsheet ID / URL
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Paste Google Sheet URL or ID..."
                value={cfg.spreadsheetId}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [section]: {
                      ...prev[section],
                      spreadsheetId: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              />
              <button
                type="button"
                onClick={() =>
                  handleSelectMasterSpreadsheet(section, cfg.spreadsheetId)
                }
                className="px-3 h-10 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg whitespace-nowrap transition-colors"
              >
                Load Tabs
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Sheet / Tab Name
            </label>
            {meta ? (
              <select
                value={cfg.sheetName}
                onChange={(e) => handleSelectTab(section, e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              >
                <option value="">-- Select Tab --</option>
                {meta.sheets.map((s) => (
                  <option key={s.sheetId} value={s.title}>
                    {s.title}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={cfg.sheetName}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [section]: { ...prev[section], sheetName: e.target.value },
                  }))
                }
                placeholder="e.g. CLIENT_MASTER"
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Primary Name / Number Column <span className="text-red-600">*</span>
            </label>
            {headers.length > 0 ? (
              <select
                value={cfg.primaryColumn}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [section]: {
                      ...prev[section],
                      primaryColumn: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              >
                <option value="">-- Select Column --</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={cfg.primaryColumn}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [section]: {
                      ...prev[section],
                      primaryColumn: e.target.value,
                    },
                  }))
                }
                placeholder="Exact column header in Row 1"
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {options.secondLabel} (Optional)
            </label>
            {headers.length > 0 ? (
              <select
                value={cfg.secondaryColumn || ''}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [section]: {
                      ...prev[section],
                      secondaryColumn: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              >
                <option value="">-- None --</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={cfg.secondaryColumn || ''}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [section]: {
                      ...prev[section],
                      secondaryColumn: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              />
            )}
          </div>

          {options.showDriverCol && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Driver Name Column in Vehicle Master (Optional)
              </label>
              {headers.length > 0 ? (
                <select
                  value={cfg.driverColumn || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      [section]: {
                        ...prev[section],
                        driverColumn: e.target.value,
                      },
                    }))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
                >
                  <option value="">-- None --</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={cfg.driverColumn || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      [section]: {
                        ...prev[section],
                        driverColumn: e.target.value,
                      },
                    }))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
                />
              )}
            </div>
          )}

          {options.thirdLabel && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                {options.thirdLabel} (Optional)
              </label>
              {headers.length > 0 ? (
                <select
                  value={cfg.tertiaryColumn || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      [section]: {
                        ...prev[section],
                        tertiaryColumn: e.target.value,
                      },
                    }))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
                >
                  <option value="">-- None --</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={cfg.tertiaryColumn || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      [section]: {
                        ...prev[section],
                        tertiaryColumn: e.target.value,
                      },
                    }))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
                />
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <form onSubmit={handleSave} className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Google Sheets, Drive & n8n Webhook Settings
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Connect your existing Master Spreadsheets, Dispatch Database Sheet,
            Drive Image Folder, and n8n automation webhook.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onConnectWorkspace && (
            <button
              type="button"
              onClick={onConnectWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors"
            >
              {token ? 'Switch Google Sheets Account' : 'Connect Google Sheets & Drive'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            {showGuide ? 'Hide Setup Guide' : 'Beginner Setup Guide'}
          </button>
          <button
            type="button"
            onClick={loadDriveCatalog}
            disabled={loadingDrive || !token}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingDrive ? 'animate-spin' : ''}`}
            />
            Reload Drive List
          </button>
        </div>
      </div>

      {showGuide && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-5 space-y-2.5 text-xs text-red-950 leading-relaxed">
          <h3 className="text-sm font-semibold">
            Quick Setup Guide for Shreeji Dispatch Manager
          </h3>
          <p>
            1. <strong>Master Data Sheets:</strong> Pick your existing Google
            Sheets for Clients (500+), Vehicles (200+), and Routes from the
            dropdowns below, or paste the Google Sheet URL directly. Then choose
            the tab name and exact column name from Row 1.
          </p>
          <p>
            2. <strong>Dispatch Operations Sheet:</strong> Choose an existing
            spreadsheet or click <em>Create Dispatch Spreadsheet</em>. Saving
            will automatically create <code>DISPATCH_MASTER</code> and{' '}
            <code>DISPATCH_CLIENTS</code> tabs with all required headers.
          </p>
          <p>
            3. <strong>Google Drive Folder:</strong> Select an existing folder or
            create a dedicated <em>Shreeji Consignment Images</em> folder. All
            uploaded consignment photos stay private to your authorized Google
            Workspace users.
          </p>
          <p>
            4. <strong>n8n Automation Webhook:</strong> Every new or updated
            dispatch automatically sends a structured JSON payload to your
            configured n8n webhook URL.
          </p>
        </div>
      )}

      {statusMessage && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center gap-2 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Master Data Connections */}
      {renderMasterSection(
        'A. Client Master Connection (500+ Records)',
        'Read-only connection to your existing Client Master sheet.',
        'clientMaster',
        { secondLabel: 'Client Code Column', thirdLabel: 'City / Location Column' }
      )}

      {renderMasterSection(
        'B. Vehicle Master Connection (200+ Records)',
        'Read-only connection to your existing Vehicle Master sheet.',
        'vehicleMaster',
        { secondLabel: 'Vehicle Type Column', showDriverCol: true }
      )}

      {renderMasterSection(
        'C. Route Master Connection',
        'Read-only connection to your existing Route / Destination sheet.',
        'routeMaster',
        { secondLabel: 'Destination Column', thirdLabel: 'Default Mode Column' }
      )}

      {/* D. Driver Data Source */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="pb-3 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">
            D. Driver Data Source
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Choose whether Driver Names come from the Vehicle Master driver
            column or a separate Driver Master sheet.
          </p>
        </div>

        <div className="flex flex-wrap gap-4 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              checked={draft.driverMaster.useVehicleMasterDriverColumn}
              onChange={() =>
                setDraft((prev) => ({
                  ...prev,
                  driverMaster: {
                    ...prev.driverMaster,
                    useVehicleMasterDriverColumn: true,
                  },
                }))
              }
            />
            <span>Use Driver Name column from Vehicle Master</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              checked={!draft.driverMaster.useVehicleMasterDriverColumn}
              onChange={() =>
                setDraft((prev) => ({
                  ...prev,
                  driverMaster: {
                    ...prev.driverMaster,
                    useVehicleMasterDriverColumn: false,
                  },
                }))
              }
            />
            <span>Connect a separate Driver Master sheet/tab</span>
          </label>
        </div>

        {!draft.driverMaster.useVehicleMasterDriverColumn && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Driver Spreadsheet
              </label>
              <select
                value={extractSpreadsheetId(draft.driverMaster.spreadsheetId || '')}
                onChange={(e) =>
                  handleSelectMasterSpreadsheet('driverMaster', e.target.value)
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">-- Choose Spreadsheet --</option>
                {driveSheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Driver Tab Name
              </label>
              <select
                value={draft.driverMaster.sheetName}
                onChange={(e) => handleSelectTab('driverMaster', e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">-- Select Tab --</option>
                {(
                  metaCache[
                    extractSpreadsheetId(draft.driverMaster.spreadsheetId || '')
                  ]?.sheets || []
                ).map((s) => (
                  <option key={s.sheetId} value={s.title}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Driver Name Column
              </label>
              <select
                value={draft.driverMaster.primaryColumn}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    driverMaster: {
                      ...prev.driverMaster,
                      primaryColumn: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">-- Select Column --</option>
                {(
                  headerCache[
                    `${extractSpreadsheetId(
                      draft.driverMaster.spreadsheetId || ''
                    )}::${draft.driverMaster.sheetName}`
                  ] || []
                ).map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* E. Dispatch Database & Google Drive Storage */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              E. Dispatch Records Spreadsheet & Consignment Image Drive Folder
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Where new DISPATCH_MASTER, DISPATCH_CLIENTS rows, and consignment
              photos are stored.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!token || isProvisioning}
              onClick={() => setShowCreateSpreadsheetConfirm(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Dispatch Spreadsheet
            </button>
            <button
              type="button"
              disabled={!token || isProvisioning}
              onClick={() => setShowCreateFolderConfirm(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg disabled:opacity-50"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Create Drive Image Folder
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Dispatch Operations Spreadsheet <span className="text-red-600">*</span>
            </label>
            <select
              value={extractSpreadsheetId(draft.dispatchSpreadsheetId || '')}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  dispatchSpreadsheetId: e.target.value,
                }))
              }
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">-- Choose Spreadsheet --</option>
              {driveSheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Or Paste Dispatch Spreadsheet URL / ID
            </label>
            <input
              type="text"
              placeholder="Spreadsheet URL or ID..."
              value={draft.dispatchSpreadsheetId}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  dispatchSpreadsheetId: e.target.value,
                }))
              }
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Dispatch Master Tab Name
            </label>
            <input
              type="text"
              value={draft.dispatchMasterSheetName}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  dispatchMasterSheetName: e.target.value,
                }))
              }
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Dispatch Clients Tab Name
            </label>
            <input
              type="text"
              value={draft.dispatchClientsSheetName}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  dispatchClientsSheetName: e.target.value,
                }))
              }
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Consignment Images Google Drive Folder
            </label>
            <select
              value={extractDriveFolderId(draft.driveFolderId || '')}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  driveFolderId: e.target.value,
                }))
              }
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">-- My Drive Root (or select folder) --</option>
              {driveFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Or Paste Drive Folder URL / ID
            </label>
            <input
              type="text"
              placeholder="Google Drive folder URL or ID..."
              value={draft.driveFolderId}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  driveFolderId: e.target.value,
                }))
              }
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">
                Direct Staff-to-Google-Sheet Sync (Google Apps Script Web App URL)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Allows normal staff users (without Google login) to write directly into your Google Sheet immediately on submit. Admin opens also auto-sync any pending rows.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAppsScriptCode((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors"
            >
              {showAppsScriptCode ? 'Hide Script Code' : 'Get Apps Script Code'}
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
            <div className="flex-1">
              <input
                type="url"
                value={draft.appsScriptUrl || ''}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    appsScriptUrl: e.target.value,
                  }))
                }
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              />
            </div>
            <button
              type="button"
              disabled={isTestingAppsScript}
              onClick={handleTestAppsScript}
              className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {isTestingAppsScript ? 'Testing...' : 'Test Sheet Sync'}
            </button>
          </div>

          {appsScriptTestStatus && (
            <div
              className={`px-3.5 py-2 rounded-lg border text-xs ${
                appsScriptTestStatus.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {appsScriptTestStatus.message}
            </div>
          )}

          {showAppsScriptCode && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-700">
                <span>
                  In your Google Sheet: <strong>Extensions → Apps Script</strong>, paste this code, click <strong>Deploy → New deployment → Web app</strong> (Execute as: <strong>Me</strong>, Who has access: <strong>Anyone</strong>), and paste the <code>/exec</code> URL above.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(APPS_SCRIPT_CODE);
                    setCopiedAppsScript(true);
                    setTimeout(() => setCopiedAppsScript(false), 2000);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded shrink-0"
                >
                  {copiedAppsScript ? 'Copied!' : 'Copy Code'}
                </button>
              </div>
              <pre className="text-[11px] font-mono bg-white border border-slate-200 rounded p-2.5 overflow-x-auto max-h-48 text-slate-800">
                {APPS_SCRIPT_CODE}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* F. n8n Automation Webhook */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-red-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                F. n8n Automation Webhook Connection
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatically sends dispatch & client order payloads to your n8n
                workflow on submit and edit.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.n8nWebhookEnabled}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  n8nWebhookEnabled: e.target.checked,
                }))
              }
              className="accent-red-600 w-4 h-4"
            />
            <span>Enable n8n Webhook</span>
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="n8n-webhook-url"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              n8n Webhook Endpoint URL
            </label>
            <input
              id="n8n-webhook-url"
              type="url"
              value={draft.n8nWebhookUrl}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  n8nWebhookUrl: e.target.value,
                }))
              }
              placeholder={DEFAULT_N8N_WEBHOOK_URL}
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
            />
          </div>

          <button
            type="button"
            disabled={isTestingWebhook}
            onClick={handleTestWebhook}
            className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {isTestingWebhook ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Testing...
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                Test Webhook
              </>
            )}
          </button>
        </div>

        {webhookTestStatus && (
          <div
            className={`px-3.5 py-2.5 rounded-lg border text-xs ${
              webhookTestStatus.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {webhookTestStatus.message}
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors disabled:opacity-60"
        >
          {isSaving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Saving & Syncing Master Data...
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              Save Configuration & Load Master Data
            </>
          )}
        </button>
      </div>

      <ConfirmDialog
        open={showCreateSpreadsheetConfirm}
        title="Create New Dispatch Spreadsheet in Google Drive?"
        description="This will create a new Google Spreadsheet named 'SHREEJI DISPATCH MANAGER — Operations' with DISPATCH_MASTER and DISPATCH_CLIENTS tabs in your Google Drive."
        confirmLabel="Create Spreadsheet"
        busy={isProvisioning}
        onConfirm={handleCreateStarterSpreadsheet}
        onCancel={() => setShowCreateSpreadsheetConfirm(false)}
      />

      <ConfirmDialog
        open={showCreateFolderConfirm}
        title="Create Consignment Images Folder in Google Drive?"
        description="This will create a private folder named 'Shreeji Consignment Images' in your Google Drive for storing consignment photographs."
        confirmLabel="Create Folder"
        busy={isProvisioning}
        onConfirm={handleCreateDriveFolder}
        onCancel={() => setShowCreateFolderConfirm(false)}
      />
      </form>

      <AdminDatabaseManager
        masterData={masterData}
        dispatches={dispatches}
        onReloadMaster={onReloadMaster}
        onReloadDispatches={onReloadDispatches}
      />
    </div>
  );
};
