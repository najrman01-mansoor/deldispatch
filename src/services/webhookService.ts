import { DispatchWithClients, SheetsWorkspaceConfig } from '../types/dispatch';
import { getIstIsoString } from '../utils/istTime';

export const DEFAULT_N8N_WEBHOOK_URL =
  'https://finisher-pajamas-dipping.ngrok-free.dev/webhook/2f001928-9415-407e-b135-629f242d89d8';

export interface WebhookTriggerResult {
  ok: boolean;
  status: number;
  message: string;
}

export async function triggerN8nWebhook(
  webhookUrl: string,
  event: 'dispatch.created' | 'dispatch.updated' | 'webhook.test',
  dispatchData: DispatchWithClients | Record<string, unknown>
): Promise<WebhookTriggerResult> {
  const url = (webhookUrl || DEFAULT_N8N_WEBHOOK_URL).trim();
  const payload = {
    event,
    company: 'SHREEJI IMAGING & DIAGNOSTICS CENTRE PVT. LTD.',
    application: 'SHREEJI DISPATCH MANAGER',
    timestamp: getIstIsoString(),
    timeZone: 'Asia/Kolkata (IST +05:30)',
    data: dispatchData,
  };

  try {
    const res = await fetch('/api/webhook/n8n', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookUrl: url, payload }),
    });

    const body = (await res.json()) as {
      ok?: boolean;
      status?: number;
      statusText?: string;
      message?: string;
    };

    if (body.ok) {
      return {
        ok: true,
        status: body.status || 200,
        message: `n8n webhook delivered (HTTP ${body.status || 200})`,
      };
    }

    return {
      ok: false,
      status: body.status || res.status,
      message:
        body.message ||
        `n8n webhook returned HTTP ${body.status || res.status} ${body.statusText || ''}`.trim(),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message:
        err instanceof Error
          ? err.message
          : 'Network error contacting n8n webhook.',
    };
  }
}

export async function syncDispatchViaAppsScript(
  appsScriptUrl: string,
  config: SheetsWorkspaceConfig,
  event: 'dispatch.created' | 'dispatch.updated' | 'sheets.test',
  dispatch?: DispatchWithClients
): Promise<WebhookTriggerResult> {
  const url = appsScriptUrl.trim();
  if (!url) {
    return { ok: false, status: 400, message: 'Apps Script URL is empty.' };
  }

  const masterRow = dispatch
    ? [
        dispatch.master.dispatchId,
        dispatch.master.dispatchDate,
        dispatch.master.driverName,
        dispatch.master.vehicleNumber,
        dispatch.master.routeName,
        dispatch.master.productName,
        dispatch.master.transportMode,
        String(dispatch.clients.length),
        dispatch.master.consignmentImageId || '',
        dispatch.master.consignmentImageUrl || '',
        getIstIsoString(dispatch.master.createdAt),
        dispatch.master.createdBy,
        dispatch.master.status,
        dispatch.master.updatedAt
          ? getIstIsoString(dispatch.master.updatedAt)
          : getIstIsoString(),
        dispatch.master.updatedBy || dispatch.master.createdBy,
        dispatch.master.auditLog || '',
      ]
    : [];

  const clientRows = dispatch
    ? dispatch.clients.map((c) => [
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
        getIstIsoString(c.createdAt),
      ])
    : [];

  try {
    const res = await fetch('/api/sheets/apps-script', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appsScriptUrl: url,
        payload: {
          event,
          timestamp: getIstIsoString(),
          spreadsheetId: config.dispatchSpreadsheetId || '',
          dispatchMasterSheetName:
            config.dispatchMasterSheetName || 'DISPATCH_MASTER',
          dispatchClientsSheetName:
            config.dispatchClientsSheetName || 'DISPATCH_CLIENTS',
          dispatchId: dispatch?.master.dispatchId || '',
          masterRow,
          clientRows,
          dispatch,
        },
      }),
    });

    const body = (await res.json()) as {
      ok?: boolean;
      status?: number;
      message?: string;
    };

    if (body.ok) {
      return {
        ok: true,
        status: body.status || 200,
        message: 'Google Sheet synced successfully via Apps Script.',
      };
    }

    return {
      ok: false,
      status: body.status || res.status,
      message:
        body.message || 'Google Apps Script returned an error.',
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message:
        err instanceof Error
          ? err.message
          : 'Network error reaching Google Apps Script.',
    };
  }
}
