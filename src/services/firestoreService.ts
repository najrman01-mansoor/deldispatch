import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getActiveFirebaseConfig } from './firebaseConfigManager';
import { app, auth } from './googleAuth';
import {
  ClientOrderDraft,
  CommonDispatchDraft,
  DispatchClientRecord,
  DispatchMasterRecord,
  DispatchStatus,
  DispatchWithClients,
  MasterClient,
  MasterDataBundle,
  MasterDriver,
  MasterRoute,
  MasterVehicle,
  OrderUnit,
  SheetsWorkspaceConfig,
  TransportMode,
} from '../types/dispatch';
import { DEFAULT_WORKSPACE_CONFIG } from './configStorage';
import { getIstIsoString } from '../utils/istTime';

const configuredDbId = getActiveFirebaseConfig().firestoreDatabaseId;
export const db = configuredDbId
  ? getFirestore(app, configuredDbId)
  : getFirestore(app);

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue =
  (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Firestore client is offline. Check Firebase configuration.');
    }
  }
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return getIstIsoString(val.toDate());
  }
  if (typeof val === 'string') return getIstIsoString(val);
  return getIstIsoString();
}

export async function loadSharedWorkspaceConfig(): Promise<SheetsWorkspaceConfig | null> {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  const path = 'workspace_config/default';
  try {
    const snap = await getDoc(doc(db, 'workspace_config', 'default'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      ...DEFAULT_WORKSPACE_CONFIG,
      clientMaster: {
        spreadsheetId: String(d.clientSpreadsheetId || ''),
        sheetName: String(d.clientSheetName || 'CLIENT_MASTER'),
        primaryColumn: String(d.clientPrimaryColumn || ''),
        secondaryColumn: String(d.clientSecondaryColumn || ''),
        tertiaryColumn: String(d.clientTertiaryColumn || ''),
      },
      vehicleMaster: {
        spreadsheetId: String(d.vehicleSpreadsheetId || ''),
        sheetName: String(d.vehicleSheetName || 'VEHICLE_MASTER'),
        primaryColumn: String(d.vehiclePrimaryColumn || ''),
        driverColumn: String(d.vehicleDriverColumn || ''),
        secondaryColumn: String(d.vehicleSecondaryColumn || ''),
      },
      routeMaster: {
        spreadsheetId: String(d.routeSpreadsheetId || ''),
        sheetName: String(d.routeSheetName || 'ROUTE_MASTER'),
        primaryColumn: String(d.routePrimaryColumn || ''),
        secondaryColumn: String(d.routeSecondaryColumn || ''),
        tertiaryColumn: String(d.routeTertiaryColumn || ''),
      },
      driverMaster: {
        useVehicleMasterDriverColumn:
          typeof d.useVehicleDriverColumn === 'boolean'
            ? d.useVehicleDriverColumn
            : true,
        spreadsheetId: String(d.driverSpreadsheetId || ''),
        sheetName: String(d.driverSheetName || 'DRIVER_MASTER'),
        primaryColumn: String(d.driverPrimaryColumn || ''),
      },
      dispatchSpreadsheetId: String(d.dispatchSpreadsheetId || ''),
      dispatchMasterSheetName: String(
        d.dispatchMasterSheetName || 'DISPATCH_MASTER'
      ),
      dispatchClientsSheetName: String(
        d.dispatchClientsSheetName || 'DISPATCH_CLIENTS'
      ),
      driveFolderId: String(d.driveFolderId || ''),
      n8nWebhookEnabled:
        typeof d.n8nWebhookEnabled === 'boolean' ? d.n8nWebhookEnabled : true,
      n8nWebhookUrl: String(
        d.n8nWebhookUrl || DEFAULT_WORKSPACE_CONFIG.n8nWebhookUrl
      ),
      appsScriptUrl: String(d.appsScriptUrl || ''),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSharedWorkspaceConfig(
  config: SheetsWorkspaceConfig
): Promise<void> {
  const path = 'workspace_config/default';
  try {
    await setDoc(doc(db, 'workspace_config', 'default'), {
      orgId: 'SHREEJI',
      clientSpreadsheetId: config.clientMaster.spreadsheetId.slice(0, 128),
      clientSheetName: config.clientMaster.sheetName.slice(0, 120),
      clientPrimaryColumn: config.clientMaster.primaryColumn.slice(0, 120),
      clientSecondaryColumn: (config.clientMaster.secondaryColumn || '').slice(
        0,
        120
      ),
      clientTertiaryColumn: (config.clientMaster.tertiaryColumn || '').slice(
        0,
        120
      ),
      vehicleSpreadsheetId: config.vehicleMaster.spreadsheetId.slice(0, 128),
      vehicleSheetName: config.vehicleMaster.sheetName.slice(0, 120),
      vehiclePrimaryColumn: config.vehicleMaster.primaryColumn.slice(0, 120),
      vehicleDriverColumn: (config.vehicleMaster.driverColumn || '').slice(
        0,
        120
      ),
      vehicleSecondaryColumn: (config.vehicleMaster.secondaryColumn || '').slice(
        0,
        120
      ),
      routeSpreadsheetId: config.routeMaster.spreadsheetId.slice(0, 128),
      routeSheetName: config.routeMaster.sheetName.slice(0, 120),
      routePrimaryColumn: config.routeMaster.primaryColumn.slice(0, 120),
      routeSecondaryColumn: (config.routeMaster.secondaryColumn || '').slice(
        0,
        120
      ),
      routeTertiaryColumn: (config.routeMaster.tertiaryColumn || '').slice(
        0,
        120
      ),
      useVehicleDriverColumn: config.driverMaster.useVehicleMasterDriverColumn,
      driverSpreadsheetId: config.driverMaster.spreadsheetId.slice(0, 128),
      driverSheetName: config.driverMaster.sheetName.slice(0, 120),
      driverPrimaryColumn: config.driverMaster.primaryColumn.slice(0, 120),
      dispatchSpreadsheetId: config.dispatchSpreadsheetId.slice(0, 128),
      dispatchMasterSheetName: config.dispatchMasterSheetName.slice(0, 120),
      dispatchClientsSheetName: config.dispatchClientsSheetName.slice(0, 120),
      driveFolderId: config.driveFolderId.slice(0, 128),
      n8nWebhookEnabled: config.n8nWebhookEnabled,
      n8nWebhookUrl: config.n8nWebhookUrl.slice(0, 512),
      appsScriptUrl: (config.appsScriptUrl || '').slice(0, 512),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncMasterListsToFirestore(
  bundle: MasterDataBundle
): Promise<void> {
  const writeCategory = async (
    listType: 'clients' | 'vehicles' | 'routes' | 'drivers',
    items: Array<{
      primaryValue: string;
      secondaryValue?: string;
      tertiaryValue?: string;
      driverValue?: string;
    }>
  ) => {
    const path = `master_lists/${listType}/items`;
    try {
      await setDoc(doc(db, 'master_lists', listType), {
        updatedAt: serverTimestamp(),
      });
      const CHUNK = 400;
      for (let start = 0; start < items.length; start += CHUNK) {
        const batch = writeBatch(db);
        const slice = items.slice(start, start + CHUNK);
        slice.forEach((item, offset) => {
          const itemId = `${listType}_${String(start + offset + 1).padStart(
            5,
            '0'
          )}`;
          const payload: Record<string, string> = {
            orgId: 'SHREEJI',
            listType,
            primaryValue: item.primaryValue.slice(0, 200),
          };
          if (item.secondaryValue) {
            payload.secondaryValue = item.secondaryValue.slice(0, 200);
          }
          if (item.tertiaryValue) {
            payload.tertiaryValue = item.tertiaryValue.slice(0, 200);
          }
          if (item.driverValue) {
            payload.driverValue = item.driverValue.slice(0, 160);
          }
          batch.set(doc(db, 'master_lists', listType, 'items', itemId), payload);
        });
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  await Promise.all([
    writeCategory(
      'clients',
      bundle.clients.map((c) => ({
        primaryValue: c.name,
        secondaryValue: c.code,
        tertiaryValue: c.city,
      }))
    ),
    writeCategory(
      'vehicles',
      bundle.vehicles.map((v) => ({
        primaryValue: v.vehicleNumber,
        driverValue: v.driverName,
        secondaryValue: v.vehicleType,
      }))
    ),
    writeCategory(
      'routes',
      bundle.routes.map((r) => ({
        primaryValue: r.routeName,
        secondaryValue: r.destination,
        tertiaryValue: r.defaultMode,
      }))
    ),
    writeCategory(
      'drivers',
      bundle.drivers.map((d) => ({
        primaryValue: d.driverName,
        secondaryValue: d.phone,
      }))
    ),
  ]);
}

export async function loadMasterListsFromFirestore(): Promise<MasterDataBundle | null> {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;

  const readList = async (
    listType: 'clients' | 'vehicles' | 'routes' | 'drivers'
  ) => {
    const path = `master_lists/${listType}/items`;
    try {
      const q = query(
        collection(db, 'master_lists', listType, 'items'),
        where('orgId', '==', 'SHREEJI'),
        limit(5000)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Record<string, unknown>));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  };

  const [clientDocs, vehicleDocs, routeDocs, driverDocs] = await Promise.all([
    readList('clients'),
    readList('vehicles'),
    readList('routes'),
    readList('drivers'),
  ]);

  if (
    clientDocs.length === 0 &&
    vehicleDocs.length === 0 &&
    routeDocs.length === 0 &&
    driverDocs.length === 0
  ) {
    return null;
  }

  const clients: MasterClient[] = clientDocs
    .map((d) => ({
      id: String(d.id || ''),
      name: String(d.primaryValue || ''),
      code: d.secondaryValue ? String(d.secondaryValue) : undefined,
      city: d.tertiaryValue ? String(d.tertiaryValue) : undefined,
      rawRow: {},
    }))
    .filter((c) => c.name)
    .sort((a, b) => a.name.localeCompare(b.name));

  const vehicles: MasterVehicle[] = vehicleDocs
    .map((d) => ({
      id: String(d.id || ''),
      vehicleNumber: String(d.primaryValue || ''),
      driverName: d.driverValue ? String(d.driverValue) : undefined,
      vehicleType: d.secondaryValue ? String(d.secondaryValue) : undefined,
      rawRow: {},
    }))
    .filter((v) => v.vehicleNumber)
    .sort((a, b) => a.vehicleNumber.localeCompare(b.vehicleNumber));

  const routes: MasterRoute[] = routeDocs
    .map((d) => ({
      id: String(d.id || ''),
      routeName: String(d.primaryValue || ''),
      destination: d.secondaryValue ? String(d.secondaryValue) : undefined,
      defaultMode: d.tertiaryValue ? String(d.tertiaryValue) : undefined,
      rawRow: {},
    }))
    .filter((r) => r.routeName)
    .sort((a, b) => a.routeName.localeCompare(b.routeName));

  const drivers: MasterDriver[] = driverDocs
    .map((d) => ({
      id: String(d.id || ''),
      driverName: String(d.primaryValue || ''),
      phone: d.secondaryValue ? String(d.secondaryValue) : undefined,
      source: 'driver_sheet' as const,
      rawRow: {},
    }))
    .filter((dr) => dr.driverName)
    .sort((a, b) => a.driverName.localeCompare(b.driverName));

  return {
    clients,
    vehicles,
    routes,
    drivers,
    lastRefreshedAt: getIstIsoString(),
  };
}

export async function generateNextFirestoreDispatchId(
  dispatchDate: string,
  extraKnownIds: string[] = []
): Promise<string> {
  const path = 'dispatches';
  const datePart = dispatchDate.replace(/-/g, '');
  const prefix = `SHJ-${datePart}-`;

  try {
    const q = query(
      collection(db, 'dispatches'),
      where('orgId', '==', 'SHREEJI'),
      where('dispatchDate', '==', dispatchDate),
      limit(500)
    );
    const snap = await getDocs(q);
    const existingIds = new Set<string>();
    let maxSeq = 0;

    const recordId = (id: string) => {
      if (!id) return;
      existingIds.add(id);
      if (id.startsWith(prefix)) {
        const num = parseInt(id.slice(prefix.length), 10);
        if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
      }
    };

    for (const d of snap.docs) {
      recordId(String(d.data().dispatchId || d.id || ''));
    }
    for (const knownId of extraKnownIds) {
      recordId(knownId);
    }

    let nextNum = maxSeq + 1;
    let candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
    while (existingIds.has(candidate)) {
      nextNum += 1;
      candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
    }
    return candidate;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchConsignmentImageFromFirestore(
  dispatchId: string
): Promise<string | null> {
  const uid = auth.currentUser?.uid;
  if (!uid || !dispatchId) return null;
  const path = `consignment_images/${dispatchId}`;
  try {
    const snap = await getDoc(doc(db, 'consignment_images', dispatchId));
    if (!snap.exists()) return null;
    const dataUrl = snap.data().dataUrl;
    return typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')
      ? dataUrl
      : null;
  } catch (error) {
    console.warn(`Unable to load consignment image at ${path}:`, error);
    return null;
  }
}

export async function saveDispatchToFirestore(
  common: CommonDispatchDraft,
  clients: ClientOrderDraft[],
  operatorName: string,
  explicitDispatchId?: string,
  extraKnownIds: string[] = [],
  compressedImage?: {
    fileName: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    dataUrl: string;
  }
): Promise<DispatchWithClients> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required to save dispatch.');
  }

  const dispatchId =
    explicitDispatchId ||
    (await generateNextFirestoreDispatchId(common.dispatchDate, extraKnownIds));

  const resolvedProduct =
    common.productName === 'Other' && common.customProductName.trim()
      ? `Other: ${common.customProductName.trim()}`
      : common.productName;

  const nowIso = getIstIsoString();
  const safeOperator = operatorName.slice(0, 120) || 'Shreeji Dispatch Operator';
  const auditEntry = `${nowIso} | ${safeOperator} | Created dispatch with ${clients.length} client(s)`;

  const resolvedImageId = (
    common.uploadedFileId || (compressedImage ? `db:${dispatchId}` : '')
  ).slice(0, 128);
  const resolvedImageUrl = (common.uploadedFileUrl || '').slice(0, 512);

  const batch = writeBatch(db);
  const dispatchRef = doc(db, 'dispatches', dispatchId);

  batch.set(dispatchRef, {
    dispatchId,
    orgId: 'SHREEJI',
    dispatchDate: common.dispatchDate,
    driverName: common.driverName.slice(0, 160),
    vehicleNumber: common.vehicleNumber.slice(0, 64),
    routeName: common.routeName.slice(0, 200),
    productName: resolvedProduct.slice(0, 120),
    transportMode: common.transportMode as TransportMode,
    totalClients: clients.length,
    consignmentImageId: resolvedImageId,
    consignmentImageUrl: resolvedImageUrl,
    status: 'Dispatched',
    createdByUid: uid,
    createdByName: safeOperator,
    createdAt: serverTimestamp(),
    auditLog: auditEntry.slice(0, 4000),
  });

  if (compressedImage?.dataUrl) {
    const imageRef = doc(db, 'consignment_images', dispatchId);
    batch.set(imageRef, {
      dispatchId,
      orgId: 'SHREEJI',
      fileName: compressedImage.fileName.slice(0, 160),
      mimeType: compressedImage.mimeType,
      dataUrl: compressedImage.dataUrl,
      createdByUid: uid,
      createdAt: serverTimestamp(),
    });
  }

  const clientRecords: DispatchClientRecord[] = clients.map((c, index) => {
    const clientEntryId = `${dispatchId}-C${String(index + 1).padStart(
      3,
      '0'
    )}`;
    const clientRef = doc(
      db,
      'dispatches',
      dispatchId,
      'clients',
      clientEntryId
    );
    batch.set(clientRef, {
      clientEntryId,
      dispatchId,
      orgId: 'SHREEJI',
      clientName: c.clientName.slice(0, 200),
      orderQuantity: Number(c.orderQuantity),
      unit: c.unit,
      calibrationTime: c.calibrationTime,
      boxNumber: c.boxNumber.trim().slice(0, 80),
      containerBulletsNumber: c.containerBulletsNumber.trim().slice(0, 80),
      createdByUid: uid,
      createdAt: serverTimestamp(),
    });

    return {
      clientEntryId,
      dispatchId,
      clientName: c.clientName,
      orderQuantity: Number(c.orderQuantity),
      unit: c.unit,
      calibrationTime: c.calibrationTime,
      boxNumber: c.boxNumber.trim(),
      containerBulletsNumber: c.containerBulletsNumber.trim(),
      createdAt: nowIso,
      createdByUid: uid,
    };
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `dispatches/${dispatchId}`);
  }

  const masterRecord: DispatchMasterRecord = {
    dispatchId,
    dispatchDate: common.dispatchDate,
    driverName: common.driverName,
    vehicleNumber: common.vehicleNumber,
    routeName: common.routeName,
    productName: resolvedProduct,
    transportMode: common.transportMode as TransportMode,
    totalClients: clients.length,
    consignmentImageId: resolvedImageId,
    consignmentImageUrl: resolvedImageUrl,
    createdAt: nowIso,
    createdBy: safeOperator,
    createdByUid: uid,
    status: 'Dispatched',
    auditLog: auditEntry,
  };

  return { master: masterRecord, clients: clientRecords };
}

export async function fetchDispatchesFromFirestore(): Promise<
  DispatchWithClients[]
> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];

  const path = 'dispatches';
  try {
    const q = query(
      collection(db, 'dispatches'),
      where('orgId', '==', 'SHREEJI'),
      limit(200)
    );
    const snap = await getDocs(q);

    const results: DispatchWithClients[] = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data();
        const dispatchId = String(data.dispatchId || d.id);
        const clientsSnap = await getDocs(
          query(
            collection(db, 'dispatches', dispatchId, 'clients'),
            where('orgId', '==', 'SHREEJI'),
            limit(200)
          )
        );
        const clients: DispatchClientRecord[] = clientsSnap.docs.map((cd) => {
          const cData = cd.data();
          return {
            clientEntryId: String(cData.clientEntryId || cd.id),
            dispatchId,
            clientName: String(cData.clientName || ''),
            orderQuantity: Number(cData.orderQuantity || 0),
            unit: (cData.unit === 'Dose' ? 'Dose' : 'mCi') as OrderUnit,
            calibrationTime: String(cData.calibrationTime || ''),
            boxNumber: String(cData.boxNumber || ''),
            containerBulletsNumber: String(
              cData.containerBulletsNumber || ''
            ),
            createdAt: timestampToIso(cData.createdAt),
            createdByUid: String(cData.createdByUid || ''),
          };
        });

        clients.sort((a, b) =>
          a.clientEntryId.localeCompare(b.clientEntryId)
        );

        const master: DispatchMasterRecord = {
          dispatchId,
          dispatchDate: String(data.dispatchDate || ''),
          driverName: String(data.driverName || ''),
          vehicleNumber: String(data.vehicleNumber || ''),
          routeName: String(data.routeName || ''),
          productName: String(data.productName || ''),
          transportMode: (data.transportMode === 'By Air'
            ? 'By Air'
            : 'By Road') as TransportMode,
          totalClients: Number(data.totalClients || clients.length),
          consignmentImageId: String(data.consignmentImageId || ''),
          consignmentImageUrl: String(data.consignmentImageUrl || ''),
          createdAt: timestampToIso(data.createdAt),
          createdBy: String(data.createdByName || 'Operator'),
          createdByUid: String(data.createdByUid || ''),
          status: (['Dispatched', 'In Transit', 'Delivered', 'Cancelled'].includes(
            String(data.status || '')
          )
            ? data.status
            : 'Dispatched') as DispatchStatus,
          updatedAt: data.updatedAt ? timestampToIso(data.updatedAt) : undefined,
          updatedBy: data.updatedByName ? String(data.updatedByName) : undefined,
          auditLog: data.auditLog ? String(data.auditLog) : undefined,
        };

        return { master, clients };
      })
    );

    results.sort((a, b) => {
      const dateCmp = b.master.dispatchDate.localeCompare(
        a.master.dispatchDate
      );
      if (dateCmp !== 0) return dateCmp;
      return b.master.createdAt.localeCompare(a.master.createdAt);
    });

    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateDispatchInFirestore(
  updatedMaster: DispatchMasterRecord,
  updatedClients: DispatchClientRecord[],
  operatorName: string,
  auditSummary: string
): Promise<void> {
  const path = `dispatches/${updatedMaster.dispatchId}`;
  const nowIso = getIstIsoString();
  const safeOperator = operatorName.slice(0, 120) || 'Shreeji Dispatch Operator';
  const entry = `${nowIso} | ${safeOperator} | ${auditSummary}`;
  const combinedAudit = updatedMaster.auditLog
    ? `${updatedMaster.auditLog}\n${entry}`
    : entry;

  const batch = writeBatch(db);
  batch.update(doc(db, 'dispatches', updatedMaster.dispatchId), {
    driverName: updatedMaster.driverName.slice(0, 160),
    vehicleNumber: updatedMaster.vehicleNumber.slice(0, 64),
    routeName: updatedMaster.routeName.slice(0, 200),
    transportMode: updatedMaster.transportMode,
    status: updatedMaster.status,
    updatedAt: serverTimestamp(),
    updatedByName: safeOperator,
    auditLog: combinedAudit.slice(0, 4000),
  });

  for (const c of updatedClients) {
    batch.update(
      doc(
        db,
        'dispatches',
        updatedMaster.dispatchId,
        'clients',
        c.clientEntryId
      ),
      {
        orderQuantity: Number(c.orderQuantity),
        unit: c.unit,
        calibrationTime: c.calibrationTime,
        boxNumber: c.boxNumber.slice(0, 80),
        containerBulletsNumber: c.containerBulletsNumber.slice(0, 80),
      }
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertMasterItemInFirestore(
  listType: 'clients' | 'vehicles' | 'routes' | 'drivers',
  existingId: string | undefined,
  item: {
    primaryValue: string;
    secondaryValue?: string;
    tertiaryValue?: string;
    driverValue?: string;
  }
): Promise<string> {
  const itemId =
    existingId && /^[a-zA-Z0-9_-]+$/.test(existingId)
      ? existingId
      : `${listType}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `master_lists/${listType}/items/${itemId}`;
  try {
    await setDoc(
      doc(db, 'master_lists', listType),
      { updatedAt: serverTimestamp() },
      { merge: true }
    );
    const payload: Record<string, string> = {
      orgId: 'SHREEJI',
      listType,
      primaryValue: item.primaryValue.trim().slice(0, 200),
    };
    if (item.secondaryValue?.trim()) {
      payload.secondaryValue = item.secondaryValue.trim().slice(0, 200);
    }
    if (item.tertiaryValue?.trim()) {
      payload.tertiaryValue = item.tertiaryValue.trim().slice(0, 200);
    }
    if (item.driverValue?.trim()) {
      payload.driverValue = item.driverValue.trim().slice(0, 160);
    }
    await setDoc(doc(db, 'master_lists', listType, 'items', itemId), payload);
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMasterItemFromFirestore(
  listType: 'clients' | 'vehicles' | 'routes' | 'drivers',
  itemId: string
): Promise<void> {
  const path = `master_lists/${listType}/items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'master_lists', listType, 'items', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteDispatchFromFirestore(
  dispatchId: string
): Promise<void> {
  const path = `dispatches/${dispatchId}`;
  try {
    const clientsSnap = await getDocs(
      query(
        collection(db, 'dispatches', dispatchId, 'clients'),
        where('orgId', '==', 'SHREEJI'),
        limit(250)
      )
    );
    const batch = writeBatch(db);
    for (const cDoc of clientsSnap.docs) {
      batch.delete(cDoc.ref);
    }
    batch.delete(doc(db, 'consignment_images', dispatchId));
    batch.delete(doc(db, 'dispatches', dispatchId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
