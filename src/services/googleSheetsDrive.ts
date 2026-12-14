import {
  CommonDispatchDraft,
  ClientOrderDraft,
  DispatchClientRecord,
  DispatchMasterRecord,
  DispatchStatus,
  DispatchWithClients,
  DriveFileSummary,
  MasterClient,
  MasterDataBundle,
  MasterDriver,
  MasterRoute,
  MasterVehicle,
  OrderUnit,
  SheetsWorkspaceConfig,
  SpreadsheetMetadata,
  TransportMode,
} from '../types/dispatch';
import { getIstIsoString } from '../utils/istTime';

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3/files';

export const DISPATCH_MASTER_HEADERS = [
  'Dispatch_ID',
  'Dispatch_Date',
  'Driver_Name',
  'Vehicle_Number',
  'Route_Name',
  'Product_Name',
  'Transport_Mode',
  'Total_Clients',
  'Consignment_Image_ID',
  'Consignment_Image_URL',
  'Created_At',
  'Created_By',
  'Status',
  'Updated_At',
  'Updated_By',
  'Audit_Log',
];

export const DISPATCH_CLIENTS_HEADERS = [
  'Client_Entry_ID',
  'Dispatch_ID',
  'Client_Name',
  'Order_Quantity',
  'Unit',
  'Calibration_Time',
  'Box_Number',
  'Container_Bullets_Number',
  'Consignment_Image_ID',
  'Consignment_Image_URL',
  'Created_At',
];

export class GoogleApiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'GoogleApiError';
    this.status = status;
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match?.[1]) return match[1];
  return trimmed;
}

export function extractDriveFolderId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
  if (match?.[1]) return match[1];
  return trimmed;
}

function quoteSheetName(sheetName: string): string {
  const escaped = sheetName.replace(/'/g, "''");
  return `'${escaped}'`;
}

async function googleFetch<T>(
  url: string,
  token: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `Google API request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // Ignore JSON parse failure
    }
    if (res.status === 401) {
      message = 'Your Google session expired. Please sign in with Google again.';
    }
    throw new GoogleApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export async function listUserSpreadsheets(
  token: string
): Promise<DriveFileSummary[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const url = `${DRIVE_BASE}/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=100&fields=files(id,name,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const data = await googleFetch<{ files?: DriveFileSummary[] }>(url, token);
  return data.files || [];
}

export async function listUserDriveFolders(
  token: string
): Promise<DriveFileSummary[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.folder' and trashed=false"
  );
  const url = `${DRIVE_BASE}/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=100&fields=files(id,name,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const data = await googleFetch<{ files?: DriveFileSummary[] }>(url, token);
  return data.files || [];
}

export async function createDriveFolder(
  token: string,
  folderName: string
): Promise<DriveFileSummary> {
  const url = `${DRIVE_BASE}/files?fields=id,name`;
  return googleFetch<DriveFileSummary>(url, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
}

export async function getSpreadsheetMetadata(
  token: string,
  rawId: string
): Promise<SpreadsheetMetadata> {
  const spreadsheetId = extractSpreadsheetId(rawId);
  const url = `${SHEETS_BASE}/${encodeURIComponent(
    spreadsheetId
  )}?fields=spreadsheetId,properties.title,sheets(properties(sheetId,title,gridProperties.rowCount))`;
  const data = await googleFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number };
      };
    }>;
  }>(url, token);

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    sheets: (data.sheets || []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet1',
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
    })),
  };
}

export async function getSheetHeaders(
  token: string,
  rawSpreadsheetId: string,
  sheetName: string
): Promise<string[]> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  const range = encodeURIComponent(`${quoteSheetName(sheetName)}!1:1`);
  const url = `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}`;
  const data = await googleFetch<{ values?: string[][] }>(url, token);
  const headerRow = data.values?.[0] || [];
  return headerRow.map((h) => String(h || '').trim()).filter(Boolean);
}

export async function readSheetRows(
  token: string,
  rawSpreadsheetId: string,
  sheetName: string
): Promise<{ headers: string[]; rows: Array<{ rowNumber: number; data: Record<string, string> }> }> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  const range = encodeURIComponent(`${quoteSheetName(sheetName)}!A1:ZZ`);
  const url = `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}?majorDimension=ROWS`;
  const data = await googleFetch<{ values?: string[][] }>(url, token);
  const values = data.values || [];
  if (values.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = values[0].map((cell, idx) => {
    const clean = String(cell ?? '').trim();
    return clean || `Column_${idx + 1}`;
  });

  const rows: Array<{ rowNumber: number; data: Record<string, string> }> = [];
  for (let i = 1; i < values.length; i++) {
    const rawRow = values[i] || [];
    const hasAnyValue = rawRow.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const record: Record<string, string> = {};
    for (let colIdx = 0; colIdx < headers.length; colIdx++) {
      record[headers[colIdx]] = String(rawRow[colIdx] ?? '').trim();
    }
    rows.push({
      rowNumber: i + 1,
      data: record,
    });
  }

  return { headers, rows };
}

export async function loadAllMasterData(
  token: string,
  config: SheetsWorkspaceConfig
): Promise<MasterDataBundle> {
  const [clientSheet, vehicleSheet, routeSheet, driverSheet] = await Promise.all([
    readSheetRows(token, config.clientMaster.spreadsheetId, config.clientMaster.sheetName),
    readSheetRows(token, config.vehicleMaster.spreadsheetId, config.vehicleMaster.sheetName),
    readSheetRows(token, config.routeMaster.spreadsheetId, config.routeMaster.sheetName),
    !config.driverMaster.useVehicleMasterDriverColumn &&
    config.driverMaster.spreadsheetId &&
    config.driverMaster.sheetName &&
    config.driverMaster.primaryColumn
      ? readSheetRows(token, config.driverMaster.spreadsheetId, config.driverMaster.sheetName)
      : Promise.resolve(null),
  ]);

  const seenClients = new Set<string>();
  const clients: MasterClient[] = [];
  for (const row of clientSheet.rows) {
    const name = (row.data[config.clientMaster.primaryColumn] || '').trim();
    if (!name) continue;
    const norm = name.toLowerCase();
    if (seenClients.has(norm)) continue;
    seenClients.add(norm);
    clients.push({
      name,
      code: config.clientMaster.secondaryColumn
        ? row.data[config.clientMaster.secondaryColumn] || undefined
        : undefined,
      city: config.clientMaster.tertiaryColumn
        ? row.data[config.clientMaster.tertiaryColumn] || undefined
        : undefined,
      rawRow: row.data,
    });
  }

  const seenVehicles = new Set<string>();
  const vehicles: MasterVehicle[] = [];
  const driverMap = new Map<string, MasterDriver>();

  for (const row of vehicleSheet.rows) {
    const vehicleNumber = (row.data[config.vehicleMaster.primaryColumn] || '').trim();
    const driverNameFromVehicle = config.vehicleMaster.driverColumn
      ? (row.data[config.vehicleMaster.driverColumn] || '').trim()
      : '';

    if (driverNameFromVehicle) {
      const dNorm = driverNameFromVehicle.toLowerCase();
      if (!driverMap.has(dNorm)) {
        driverMap.set(dNorm, {
          driverName: driverNameFromVehicle,
          source: 'vehicle_master',
          rawRow: row.data,
        });
      }
    }

    if (!vehicleNumber) continue;
    const vNorm = vehicleNumber.toLowerCase();
    if (seenVehicles.has(vNorm)) continue;
    seenVehicles.add(vNorm);
    vehicles.push({
      vehicleNumber,
      driverName: driverNameFromVehicle || undefined,
      vehicleType: config.vehicleMaster.secondaryColumn
        ? row.data[config.vehicleMaster.secondaryColumn] || undefined
        : undefined,
      rawRow: row.data,
    });
  }

  if (driverSheet) {
    for (const row of driverSheet.rows) {
      const driverName = (row.data[config.driverMaster.primaryColumn] || '').trim();
      if (!driverName) continue;
      const dNorm = driverName.toLowerCase();
      if (!driverMap.has(dNorm)) {
        driverMap.set(dNorm, {
          driverName,
          phone: config.driverMaster.secondaryColumn
            ? row.data[config.driverMaster.secondaryColumn] || undefined
            : undefined,
          source: 'driver_sheet',
          rawRow: row.data,
        });
      }
    }
  }

  const seenRoutes = new Set<string>();
  const routes: MasterRoute[] = [];
  for (const row of routeSheet.rows) {
    const routeName = (row.data[config.routeMaster.primaryColumn] || '').trim();
    if (!routeName) continue;
    const rNorm = routeName.toLowerCase();
    if (seenRoutes.has(rNorm)) continue;
    seenRoutes.add(rNorm);
    routes.push({
      routeName,
      destination: config.routeMaster.secondaryColumn
        ? row.data[config.routeMaster.secondaryColumn] || undefined
        : undefined,
      defaultMode: config.routeMaster.tertiaryColumn
        ? row.data[config.routeMaster.tertiaryColumn] || undefined
        : undefined,
      rawRow: row.data,
    });
  }

  clients.sort((a, b) => a.name.localeCompare(b.name));
  vehicles.sort((a, b) => a.vehicleNumber.localeCompare(b.vehicleNumber));
  routes.sort((a, b) => a.routeName.localeCompare(b.routeName));
  const drivers = Array.from(driverMap.values()).sort((a, b) =>
    a.driverName.localeCompare(b.driverName)
  );

  return {
    clients,
    vehicles,
    routes,
    drivers,
    lastRefreshedAt: getIstIsoString(),
  };
}

export async function ensureDispatchSheetsExist(
  token: string,
  rawSpreadsheetId: string,
  masterSheetName: string,
  clientsSheetName: string
): Promise<void> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  const meta = await getSpreadsheetMetadata(token, spreadsheetId);
  const existingTitles = new Set(meta.sheets.map((s) => s.title));

  const addSheetRequests: Array<{ addSheet: { properties: { title: string } } }> = [];
  if (!existingTitles.has(masterSheetName)) {
    addSheetRequests.push({ addSheet: { properties: { title: masterSheetName } } });
  }
  if (!existingTitles.has(clientsSheetName)) {
    addSheetRequests.push({ addSheet: { properties: { title: clientsSheetName } } });
  }

  if (addSheetRequests.length > 0) {
    await googleFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: addSheetRequests }),
      }
    );
  }

  // Ensure headers exist in row 1 if empty
  const [masterHeaders, clientsHeaders] = await Promise.all([
    getSheetHeaders(token, spreadsheetId, masterSheetName).catch(() => []),
    getSheetHeaders(token, spreadsheetId, clientsSheetName).catch(() => []),
  ]);

  if (masterHeaders.length === 0) {
    const range = encodeURIComponent(`${quoteSheetName(masterSheetName)}!A1`);
    await googleFetch(
      `${SHEETS_BASE}/${encodeURIComponent(
        spreadsheetId
      )}/values/${range}?valueInputOption=USER_ENTERED`,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [DISPATCH_MASTER_HEADERS] }),
      }
    );
  }

  if (clientsHeaders.length === 0) {
    const range = encodeURIComponent(`${quoteSheetName(clientsSheetName)}!A1`);
    await googleFetch(
      `${SHEETS_BASE}/${encodeURIComponent(
        spreadsheetId
      )}/values/${range}?valueInputOption=USER_ENTERED`,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [DISPATCH_CLIENTS_HEADERS] }),
      }
    );
  }
}

export async function createStarterDispatchSpreadsheet(
  token: string
): Promise<SpreadsheetMetadata> {
  const created = await googleFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number };
      };
    }>;
  }>(`${SHEETS_BASE}`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title: 'SHREEJI DISPATCH MANAGER — Operations' },
      sheets: [
        { properties: { title: 'DISPATCH_MASTER' } },
        { properties: { title: 'DISPATCH_CLIENTS' } },
      ],
    }),
  });

  await ensureDispatchSheetsExist(
    token,
    created.spreadsheetId,
    'DISPATCH_MASTER',
    'DISPATCH_CLIENTS'
  );

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || 'SHREEJI DISPATCH MANAGER — Operations',
    sheets: (created.sheets || []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || '',
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
    })),
  };
}

export function uploadConsignmentImage(
  token: string,
  file: File,
  folderId: string,
  targetFileName: string,
  onProgress: (percent: number) => void
): Promise<{ fileId: string; webViewLink: string }> {
  const attemptUpload = (useFolderId: string) =>
    new Promise<{ fileId: string; webViewLink: string }>((resolve, reject) => {
      const metadata: Record<string, unknown> = {
        name: targetFileName,
        mimeType: file.type || 'image/jpeg',
      };
      const cleanFolderId = extractDriveFolderId(useFolderId || '');
      if (cleanFolderId) {
        metadata.parents = [cleanFolderId];
      }

      const form = new FormData();
      form.append(
        'metadata',
        new Blob([JSON.stringify(metadata)], { type: 'application/json' })
      );
      form.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open(
        'POST',
        `${DRIVE_UPLOAD_BASE}?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`
      );
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
          onProgress(pct);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as {
              id: string;
              webViewLink?: string;
            };
            onProgress(100);
            resolve({
              fileId: parsed.id,
              webViewLink:
                parsed.webViewLink ||
                `https://drive.google.com/file/d/${parsed.id}/view`,
            });
          } catch {
            reject(
              new GoogleApiError('Invalid response from Google Drive upload.', xhr.status)
            );
          }
        } else {
          let msg = `Image upload failed (${xhr.status})`;
          try {
            const err = JSON.parse(xhr.responseText);
            if (err?.error?.message) msg = err.error.message;
          } catch {
            // ignore
          }
          reject(new GoogleApiError(msg, xhr.status));
        }
      };

      xhr.onerror = () => {
        reject(
          new GoogleApiError('Network error while uploading image to Google Drive.', 0)
        );
      };

      xhr.send(form);
    });

  return attemptUpload(folderId).catch((err) => {
    if (
      folderId &&
      err instanceof GoogleApiError &&
      (err.status === 403 || err.status === 404)
    ) {
      // Staff phone may not have access to owner's folder; upload to staff Drive root instead
      return attemptUpload('');
    }
    throw err;
  });
}

const imageBlobUrlCache = new Map<string, string>();

export async function fetchPrivateDriveImageUrl(
  token: string,
  fileId: string
): Promise<string> {
  if (!fileId) throw new Error('Missing Drive file ID');
  const cached = imageBlobUrlCache.get(fileId);
  if (cached) return cached;

  const res = await fetch(
    `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw new GoogleApiError(
      `Unable to load consignment image (${res.status})`,
      res.status
    );
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  imageBlobUrlCache.set(fileId, objectUrl);
  return objectUrl;
}

export async function generateNextDispatchId(
  token: string,
  rawSpreadsheetId: string,
  masterSheetName: string,
  dispatchDate: string
): Promise<string> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  const datePart = dispatchDate.replace(/-/g, '');
  const prefix = `SHJ-${datePart}-`;

  const range = encodeURIComponent(`${quoteSheetName(masterSheetName)}!A2:A`);
  const url = `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}`;
  const data = await googleFetch<{ values?: string[][] }>(url, token);
  const existingIds = new Set<string>();
  let maxSeq = 0;

  for (const row of data.values || []) {
    const id = String(row[0] ?? '').trim();
    if (!id) continue;
    existingIds.add(id);
    if (id.startsWith(prefix)) {
      const suffix = id.slice(prefix.length);
      const num = parseInt(suffix, 10);
      if (!Number.isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  let candidateNum = maxSeq + 1;
  let candidateId = `${prefix}${String(candidateNum).padStart(3, '0')}`;
  while (existingIds.has(candidateId)) {
    candidateNum += 1;
    candidateId = `${prefix}${String(candidateNum).padStart(3, '0')}`;
  }
  return candidateId;
}

export async function submitDispatchToSheets(
  token: string,
  config: SheetsWorkspaceConfig,
  common: CommonDispatchDraft,
  clients: ClientOrderDraft[],
  createdBy: string,
  explicitDispatchId?: string
): Promise<DispatchWithClients> {
  const spreadsheetId = extractSpreadsheetId(config.dispatchSpreadsheetId);
  await ensureDispatchSheetsExist(
    token,
    spreadsheetId,
    config.dispatchMasterSheetName,
    config.dispatchClientsSheetName
  );

  const dispatchId =
    explicitDispatchId ||
    (await generateNextDispatchId(
      token,
      spreadsheetId,
      config.dispatchMasterSheetName,
      common.dispatchDate
    ));

  const nowIso = getIstIsoString();
  const resolvedProduct =
    common.productName === 'Other' && common.customProductName.trim()
      ? `Other: ${common.customProductName.trim()}`
      : common.productName;

  const masterRecord: DispatchMasterRecord = {
    dispatchId,
    dispatchDate: common.dispatchDate,
    driverName: common.driverName,
    vehicleNumber: common.vehicleNumber,
    routeName: common.routeName,
    productName: resolvedProduct,
    transportMode: common.transportMode as TransportMode,
    totalClients: clients.length,
    consignmentImageId: common.uploadedFileId || '',
    consignmentImageUrl: common.uploadedFileUrl || '',
    createdAt: nowIso,
    createdBy,
    status: 'Dispatched',
    updatedAt: nowIso,
    updatedBy: createdBy,
    auditLog: `${nowIso} | ${createdBy} | Created dispatch with ${clients.length} client(s)`,
  };

  const masterRow = [
    masterRecord.dispatchId,
    masterRecord.dispatchDate,
    masterRecord.driverName,
    masterRecord.vehicleNumber,
    masterRecord.routeName,
    masterRecord.productName,
    masterRecord.transportMode,
    String(masterRecord.totalClients),
    masterRecord.consignmentImageId,
    masterRecord.consignmentImageUrl,
    masterRecord.createdAt,
    masterRecord.createdBy,
    masterRecord.status,
    masterRecord.updatedAt || '',
    masterRecord.updatedBy || '',
    masterRecord.auditLog || '',
  ];

  const clientRecords: DispatchClientRecord[] = clients.map((c, index) => ({
    clientEntryId: `${dispatchId}-C${String(index + 1).padStart(3, '0')}`,
    dispatchId,
    clientName: c.clientName,
    orderQuantity: Number(c.orderQuantity),
    unit: c.unit,
    calibrationTime: c.calibrationTime,
    boxNumber: c.boxNumber.trim(),
    containerBulletsNumber: c.containerBulletsNumber.trim(),
    consignmentImageId: '',
    consignmentImageUrl: '',
    createdAt: nowIso,
  }));

  const clientRows = clientRecords.map((cr) => [
    cr.clientEntryId,
    cr.dispatchId,
    cr.clientName,
    String(cr.orderQuantity),
    cr.unit,
    cr.calibrationTime,
    cr.boxNumber,
    cr.containerBulletsNumber,
    '',
    '',
    cr.createdAt,
  ]);

  // Append DISPATCH_MASTER first
  const masterRange = encodeURIComponent(
    `${quoteSheetName(config.dispatchMasterSheetName)}!A:P`
  );
  await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(
      spreadsheetId
    )}/values/${masterRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [masterRow] }),
    }
  );

  // Batch append all DISPATCH_CLIENTS rows
  const clientsRange = encodeURIComponent(
    `${quoteSheetName(config.dispatchClientsSheetName)}!A:K`
  );
  await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(
      spreadsheetId
    )}/values/${clientsRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: clientRows }),
    }
  );

  return { master: masterRecord, clients: clientRecords };
}

export async function appendExistingDispatchToSheets(
  token: string,
  config: SheetsWorkspaceConfig,
  dispatch: DispatchWithClients
): Promise<void> {
  if (!config.dispatchSpreadsheetId) return;
  const spreadsheetId = extractSpreadsheetId(config.dispatchSpreadsheetId);
  await ensureDispatchSheetsExist(
    token,
    spreadsheetId,
    config.dispatchMasterSheetName,
    config.dispatchClientsSheetName
  );

  const master = dispatch.master;
  const createdIst = getIstIsoString(master.createdAt);
  const updatedIst = master.updatedAt ? getIstIsoString(master.updatedAt) : createdIst;

  const masterRow = [
    master.dispatchId,
    master.dispatchDate,
    master.driverName,
    master.vehicleNumber,
    master.routeName,
    master.productName,
    master.transportMode,
    String(dispatch.clients.length || master.totalClients),
    master.consignmentImageId || '',
    master.consignmentImageUrl || '',
    createdIst,
    master.createdBy,
    master.status,
    updatedIst,
    master.updatedBy || master.createdBy,
    master.auditLog || '',
  ];

  const masterRange = encodeURIComponent(
    `${quoteSheetName(config.dispatchMasterSheetName)}!A:P`
  );
  await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(
      spreadsheetId
    )}/values/${masterRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [masterRow] }),
    }
  );

  if (dispatch.clients.length > 0) {
    const clientRows = dispatch.clients.map((cr) => [
      cr.clientEntryId,
      cr.dispatchId,
      cr.clientName,
      String(cr.orderQuantity),
      cr.unit,
      cr.calibrationTime,
      cr.boxNumber,
      cr.containerBulletsNumber,
      cr.consignmentImageId || '',
      cr.consignmentImageUrl || '',
      getIstIsoString(cr.createdAt),
    ]);
    const clientsRange = encodeURIComponent(
      `${quoteSheetName(config.dispatchClientsSheetName)}!A:K`
    );
    await googleFetch(
      `${SHEETS_BASE}/${encodeURIComponent(
        spreadsheetId
      )}/values/${clientsRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: clientRows }),
      }
    );
  }
}

export async function fetchAllDispatches(
  token: string,
  config: SheetsWorkspaceConfig
): Promise<DispatchWithClients[]> {
  if (!config.dispatchSpreadsheetId) return [];
  const spreadsheetId = extractSpreadsheetId(config.dispatchSpreadsheetId);

  const meta = await getSpreadsheetMetadata(token, spreadsheetId);
  const existingTitles = new Set(meta.sheets.map((s) => s.title));
  if (
    !existingTitles.has(config.dispatchMasterSheetName) ||
    !existingTitles.has(config.dispatchClientsSheetName)
  ) {
    return [];
  }

  const [masterSheet, clientsSheet] = await Promise.all([
    readSheetRows(token, spreadsheetId, config.dispatchMasterSheetName),
    readSheetRows(token, spreadsheetId, config.dispatchClientsSheetName),
  ]);

  const clientsByDispatchId = new Map<string, DispatchClientRecord[]>();
  for (const row of clientsSheet.rows) {
    const d = row.data;
    const dispatchId = d['Dispatch_ID'] || '';
    if (!dispatchId) continue;
    const record: DispatchClientRecord = {
      clientEntryId: d['Client_Entry_ID'] || '',
      dispatchId,
      clientName: d['Client_Name'] || '',
      orderQuantity: parseFloat(d['Order_Quantity'] || '0') || 0,
      unit: (d['Unit'] === 'Dose' ? 'Dose' : 'mCi') as OrderUnit,
      calibrationTime: d['Calibration_Time'] || '',
      boxNumber: d['Box_Number'] || '',
      containerBulletsNumber: d['Container_Bullets_Number'] || '',
      consignmentImageId: d['Consignment_Image_ID'] || '',
      consignmentImageUrl: d['Consignment_Image_URL'] || '',
      createdAt: d['Created_At'] || '',
      rowNumber: row.rowNumber,
    };
    const arr = clientsByDispatchId.get(dispatchId) || [];
    arr.push(record);
    clientsByDispatchId.set(dispatchId, arr);
  }

  const results: DispatchWithClients[] = [];
  for (const row of masterSheet.rows) {
    const d = row.data;
    const dispatchId = d['Dispatch_ID'] || '';
    if (!dispatchId) continue;
    const assocClients = clientsByDispatchId.get(dispatchId) || [];
    const fallbackClientImg = assocClients.find((c) => c.consignmentImageId);
    const master: DispatchMasterRecord = {
      dispatchId,
      dispatchDate: d['Dispatch_Date'] || '',
      driverName: d['Driver_Name'] || '',
      vehicleNumber: d['Vehicle_Number'] || '',
      routeName: d['Route_Name'] || '',
      productName: d['Product_Name'] || '',
      transportMode: (d['Transport_Mode'] === 'By Air'
        ? 'By Air'
        : 'By Road') as TransportMode,
      totalClients:
        parseInt(d['Total_Clients'] || '', 10) || assocClients.length,
      consignmentImageId:
        d['Consignment_Image_ID'] ||
        fallbackClientImg?.consignmentImageId ||
        '',
      consignmentImageUrl:
        d['Consignment_Image_URL'] ||
        fallbackClientImg?.consignmentImageUrl ||
        '',
      createdAt: d['Created_At'] || '',
      createdBy: d['Created_By'] || '',
      status: (['Dispatched', 'In Transit', 'Delivered', 'Cancelled'].includes(
        d['Status'] || ''
      )
        ? d['Status']
        : 'Dispatched') as DispatchStatus,
      updatedAt: d['Updated_At'] || '',
      updatedBy: d['Updated_By'] || '',
      auditLog: d['Audit_Log'] || '',
      rowNumber: row.rowNumber,
    };
    results.push({ master, clients: assocClients });
  }

  results.sort((a, b) => {
    const dateCmp = b.master.dispatchDate.localeCompare(a.master.dispatchDate);
    if (dateCmp !== 0) return dateCmp;
    return b.master.createdAt.localeCompare(a.master.createdAt);
  });

  return results;
}

export async function updateDispatchRecord(
  token: string,
  config: SheetsWorkspaceConfig,
  updatedMaster: DispatchMasterRecord,
  updatedClients: DispatchClientRecord[],
  editorName: string,
  auditSummary: string
): Promise<void> {
  const spreadsheetId = extractSpreadsheetId(config.dispatchSpreadsheetId);
  if (!updatedMaster.rowNumber) {
    throw new Error('Cannot update dispatch row without sheet row reference.');
  }

  const nowIso = getIstIsoString();
  const auditEntry = `${nowIso} | ${editorName} | ${auditSummary}`;
  const combinedAuditLog = updatedMaster.auditLog
    ? `${updatedMaster.auditLog}\n${auditEntry}`
    : auditEntry;

  const masterRow = [
    updatedMaster.dispatchId,
    updatedMaster.dispatchDate,
    updatedMaster.driverName,
    updatedMaster.vehicleNumber,
    updatedMaster.routeName,
    updatedMaster.productName,
    updatedMaster.transportMode,
    String(updatedClients.length),
    updatedMaster.consignmentImageId || '',
    updatedMaster.consignmentImageUrl || '',
    updatedMaster.createdAt,
    updatedMaster.createdBy,
    updatedMaster.status,
    nowIso,
    editorName,
    combinedAuditLog,
  ];

  const masterRange = encodeURIComponent(
    `${quoteSheetName(config.dispatchMasterSheetName)}!A${updatedMaster.rowNumber}:P${updatedMaster.rowNumber}`
  );
  await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(
      spreadsheetId
    )}/values/${masterRange}?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [masterRow] }),
    }
  );

  // Update each client row that has a rowNumber
  for (const c of updatedClients) {
    if (!c.rowNumber) continue;
    const clientRow = [
      c.clientEntryId,
      c.dispatchId,
      c.clientName,
      String(c.orderQuantity),
      c.unit,
      c.calibrationTime,
      c.boxNumber,
      c.containerBulletsNumber,
      c.consignmentImageId || '',
      c.consignmentImageUrl || '',
      c.createdAt,
    ];
    const clientRange = encodeURIComponent(
      `${quoteSheetName(config.dispatchClientsSheetName)}!A${c.rowNumber}:K${c.rowNumber}`
    );
    await googleFetch(
      `${SHEETS_BASE}/${encodeURIComponent(
        spreadsheetId
      )}/values/${clientRange}?valueInputOption=USER_ENTERED`,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [clientRow] }),
      }
    );
  }
}
