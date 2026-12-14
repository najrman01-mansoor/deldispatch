export type AppPage =
  | 'dashboard'
  | 'new-dispatch'
  | 'history'
  | 'clients'
  | 'vehicles'
  | 'routes'
  | 'admin-setup'
  | 'detail';

export type ProductName =
  | 'F-18 FDG'
  | 'F-18 PSMA'
  | 'F-18 DOPA'
  | 'FAPI'
  | 'FES'
  | 'FMISO'
  | 'Other';

export const PRODUCT_OPTIONS: ProductName[] = [
  'F-18 FDG',
  'F-18 PSMA',
  'F-18 DOPA',
  'FAPI',
  'FES',
  'FMISO',
  'Other',
];

export type TransportMode = 'By Road' | 'By Air';
export type OrderUnit = 'mCi' | 'Dose';
export type DispatchStatus = 'Dispatched' | 'In Transit' | 'Delivered' | 'Cancelled';

export interface MasterClient {
  id?: string;
  name: string;
  code?: string;
  city?: string;
  contact?: string;
  rawRow: Record<string, string>;
}

export interface MasterVehicle {
  id?: string;
  vehicleNumber: string;
  driverName?: string;
  vehicleType?: string;
  rawRow: Record<string, string>;
}

export interface MasterRoute {
  id?: string;
  routeName: string;
  destination?: string;
  defaultMode?: string;
  rawRow: Record<string, string>;
}

export interface MasterDriver {
  id?: string;
  driverName: string;
  phone?: string;
  source: 'vehicle_master' | 'driver_sheet';
  rawRow?: Record<string, string>;
}

export interface MasterDataBundle {
  clients: MasterClient[];
  vehicles: MasterVehicle[];
  routes: MasterRoute[];
  drivers: MasterDriver[];
  lastRefreshedAt: string | null;
}

export interface SheetSourceConfig {
  spreadsheetId: string;
  spreadsheetTitle?: string;
  sheetName: string;
  primaryColumn: string;
  secondaryColumn?: string;
  tertiaryColumn?: string;
  driverColumn?: string;
}

export interface DriverSheetConfig extends SheetSourceConfig {
  useVehicleMasterDriverColumn: boolean;
}

export interface SheetsWorkspaceConfig {
  clientMaster: SheetSourceConfig;
  vehicleMaster: SheetSourceConfig;
  routeMaster: SheetSourceConfig;
  driverMaster: DriverSheetConfig;
  dispatchSpreadsheetId: string;
  dispatchSpreadsheetTitle?: string;
  dispatchMasterSheetName: string;
  dispatchClientsSheetName: string;
  driveFolderId: string;
  driveFolderName?: string;
  n8nWebhookEnabled: boolean;
  n8nWebhookUrl: string;
  appsScriptUrl?: string;
}

export interface ClientOrderDraft {
  localId: string;
  clientName: string;
  orderQuantity: string;
  unit: OrderUnit;
  calibrationTime: string;
  boxNumber: string;
  containerBulletsNumber: string;
}

export interface CommonDispatchDraft {
  dispatchDate: string;
  driverName: string;
  vehicleNumber: string;
  routeName: string;
  productName: ProductName | '';
  customProductName: string;
  transportMode: TransportMode | '';
  imageFile: File | null;
  imagePreviewUrl: string | null;
  uploadProgress: number;
  uploadStatus: 'idle' | 'uploading' | 'uploaded' | 'error';
  uploadError?: string;
  uploadedFileId?: string;
  uploadedFileUrl?: string;
}

export interface DispatchMasterRecord {
  dispatchId: string;
  dispatchDate: string;
  driverName: string;
  vehicleNumber: string;
  routeName: string;
  productName: string;
  transportMode: TransportMode;
  totalClients: number;
  consignmentImageId: string;
  consignmentImageUrl: string;
  createdAt: string;
  createdBy: string;
  createdByUid?: string;
  status: DispatchStatus;
  updatedAt?: string;
  updatedBy?: string;
  auditLog?: string;
  rowNumber?: number;
}

export interface DispatchClientRecord {
  clientEntryId: string;
  dispatchId: string;
  clientName: string;
  orderQuantity: number;
  unit: OrderUnit;
  calibrationTime: string;
  boxNumber: string;
  containerBulletsNumber: string;
  consignmentImageId?: string;
  consignmentImageUrl?: string;
  createdAt: string;
  createdByUid?: string;
  rowNumber?: number;
}

export interface DispatchWithClients {
  master: DispatchMasterRecord;
  clients: DispatchClientRecord[];
}

export interface DriveFileSummary {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: Array<{
    sheetId: number;
    title: string;
    rowCount: number;
  }>;
}
