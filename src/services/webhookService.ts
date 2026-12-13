import { DispatchWithClients } from '../types/dispatch';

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
    timestamp: new Date().toISOString(),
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
