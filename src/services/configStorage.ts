import { SheetsWorkspaceConfig } from '../types/dispatch';

const CONFIG_STORAGE_KEY = 'shreeji_dispatch_workspace_config_v1';

export const DEFAULT_WORKSPACE_CONFIG: SheetsWorkspaceConfig = {
  clientMaster: {
    spreadsheetId: '',
    spreadsheetTitle: '',
    sheetName: 'CLIENT_MASTER',
    primaryColumn: '',
    secondaryColumn: '',
    tertiaryColumn: '',
  },
  vehicleMaster: {
    spreadsheetId: '',
    spreadsheetTitle: '',
    sheetName: 'VEHICLE_MASTER',
    primaryColumn: '',
    driverColumn: '',
    secondaryColumn: '',
  },
  routeMaster: {
    spreadsheetId: '',
    spreadsheetTitle: '',
    sheetName: 'ROUTE_MASTER',
    primaryColumn: '',
    secondaryColumn: '',
    tertiaryColumn: '',
  },
  driverMaster: {
    useVehicleMasterDriverColumn: true,
    spreadsheetId: '',
    spreadsheetTitle: '',
    sheetName: 'DRIVER_MASTER',
    primaryColumn: '',
    secondaryColumn: '',
  },
  dispatchSpreadsheetId: '',
  dispatchSpreadsheetTitle: '',
  dispatchMasterSheetName: 'DISPATCH_MASTER',
  dispatchClientsSheetName: 'DISPATCH_CLIENTS',
  driveFolderId: '',
  driveFolderName: '',
  n8nWebhookEnabled: true,
  n8nWebhookUrl:
    'https://finisher-pajamas-dipping.ngrok-free.dev/webhook/2f001928-9415-407e-b135-629f242d89d8',
  appsScriptUrl: '',
};

export function loadWorkspaceConfig(): SheetsWorkspaceConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_WORKSPACE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SheetsWorkspaceConfig>;
    return {
      ...DEFAULT_WORKSPACE_CONFIG,
      ...parsed,
      clientMaster: {
        ...DEFAULT_WORKSPACE_CONFIG.clientMaster,
        ...(parsed.clientMaster || {}),
      },
      vehicleMaster: {
        ...DEFAULT_WORKSPACE_CONFIG.vehicleMaster,
        ...(parsed.vehicleMaster || {}),
      },
      routeMaster: {
        ...DEFAULT_WORKSPACE_CONFIG.routeMaster,
        ...(parsed.routeMaster || {}),
      },
      driverMaster: {
        ...DEFAULT_WORKSPACE_CONFIG.driverMaster,
        ...(parsed.driverMaster || {}),
      },
    };
  } catch {
    return DEFAULT_WORKSPACE_CONFIG;
  }
}

export function saveWorkspaceConfig(config: SheetsWorkspaceConfig): void {
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function isMasterConfigReady(config: SheetsWorkspaceConfig): boolean {
  return Boolean(
    config.clientMaster.spreadsheetId &&
      config.clientMaster.sheetName &&
      config.clientMaster.primaryColumn &&
      config.vehicleMaster.spreadsheetId &&
      config.vehicleMaster.sheetName &&
      config.vehicleMaster.primaryColumn &&
      config.routeMaster.spreadsheetId &&
      config.routeMaster.sheetName &&
      config.routeMaster.primaryColumn
  );
}

export function isDispatchStorageReady(config: SheetsWorkspaceConfig): boolean {
  return Boolean(
    config.dispatchSpreadsheetId &&
      config.dispatchMasterSheetName &&
      config.dispatchClientsSheetName
  );
}

const OPERATOR_NAME_KEY = 'shreeji_staff_operator_name_v1';

export function loadOperatorName(): string {
  try {
    const raw = localStorage.getItem(OPERATOR_NAME_KEY);
    return raw && raw.trim() ? raw.trim().slice(0, 80) : 'Shreeji Staff';
  } catch {
    return 'Shreeji Staff';
  }
}

export function saveOperatorName(name: string): void {
  try {
    const cleaned = name.trim().slice(0, 80);
    if (cleaned) {
      localStorage.setItem(OPERATOR_NAME_KEY, cleaned);
    } else {
      localStorage.removeItem(OPERATOR_NAME_KEY);
    }
  } catch {
    // ignore storage quota failures
  }
}
