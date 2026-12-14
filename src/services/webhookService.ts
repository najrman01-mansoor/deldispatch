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

    const rawText = await res.text();
    let body: {
      ok?: boolean;
      status?: number;
      statusText?: string;
      message?: string;
    } | null = null;

    try {
      body = JSON.parse(rawText) as {
        ok?: boolean;
        status?: number;
        statusText?: string;
        message?: string;
      };
    } catch {
      body = null;
    }

    if (body && body.ok) {
      return {
        ok: true,
        status: body.status || 200,
        message: `n8n webhook delivered (HTTP ${body.status || 200})`,
      };
    }

    if (body) {
      return {
        ok: false,
        status: body.status || res.status,
        message:
          body.message ||
          `n8n webhook returned HTTP ${body.status || res.status} ${body.statusText || ''}`.trim(),
      };
    }

    // Fallback if static host didn't serve /api/webhook/n8n JSON (e.g. 404/rewrite HTML)
    const directRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      body: JSON.stringify(payload),
    });

    if (directRes.ok) {
      return {
        ok: true,
        status: directRes.status || 200,
        message: `n8n webhook delivered (HTTP ${directRes.status || 200})`,
      };
    }

    return {
      ok: false,
      status: directRes.status || res.status,
      message: `n8n webhook returned HTTP ${directRes.status || res.status} ${directRes.statusText || ''}`.trim(),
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

  const scriptPayload = {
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
  };

  try {
    const res = await fetch('/api/sheets/apps-script', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appsScriptUrl: url,
        payload: scriptPayload,
      }),
    });

    const rawText = await res.text();
    let body: {
      ok?: boolean;
      status?: number;
      message?: string;
    } | null = null;
    try {
      body = JSON.parse(rawText) as {
        ok?: boolean;
        status?: number;
        message?: string;
      };
    } catch {
      body = null;
    }

    if (body && body.ok) {
      return {
        ok: true,
        status: body.status || 200,
        message: 'Google Sheet synced successfully via Apps Script.',
      };
    }

    if (body) {
      return {
        ok: false,
        status: body.status || res.status,
        message: body.message || 'Google Apps Script returned an error.',
      };
    }

    // Fallback when /api/sheets/apps-script is not deployed on static host
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(scriptPayload),
    });

    return {
      ok: true,
      status: 200,
      message: 'Sync request sent directly to Google Apps Script.',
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
