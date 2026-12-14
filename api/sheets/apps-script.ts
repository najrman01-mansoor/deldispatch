interface VercelReq {
  method?: string;
  body?:
    | string
    | {
        appsScriptUrl?: string;
        payload?: unknown;
      };
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, status: 405, message: 'Method not allowed' });
    return;
  }

  try {
    let body: { appsScriptUrl?: string; payload?: unknown } = {};
    if (typeof req.body === 'string') {
      try {
        body = JSON.parse(req.body || '{}') as {
          appsScriptUrl?: string;
          payload?: unknown;
        };
      } catch {
        body = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body;
    }

    const targetUrl = String(body.appsScriptUrl || '').trim();
    if (!targetUrl) {
      res.status(400).json({
        ok: false,
        status: 400,
        message: 'Missing Google Apps Script URL.',
      });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      res.status(400).json({
        ok: false,
        status: 400,
        message: 'Invalid Google Apps Script URL.',
      });
      return;
    }

    if (
      parsedUrl.protocol !== 'https:' ||
      !parsedUrl.hostname.endsWith('script.google.com')
    ) {
      res.status(400).json({
        ok: false,
        status: 400,
        message: 'URL must be a valid https://script.google.com Web App URL.',
      });
      return;
    }

    const upstreamRes = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Shreeji-Dispatch-Manager/1.0',
      },
      redirect: 'follow',
      body: JSON.stringify(body.payload || {}),
    });

    const responseText = await upstreamRes.text();
    res.status(200).json({
      ok: upstreamRes.ok,
      status: upstreamRes.status,
      message: upstreamRes.ok
        ? 'Synced to Google Sheet.'
        : `Apps Script returned HTTP ${upstreamRes.status}`,
      responseBody: responseText.slice(0, 500),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to reach Google Apps Script.';
    res.status(502).json({ ok: false, status: 502, message });
  }
}
