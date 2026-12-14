import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_N8N_WEBHOOK_URL =
  'https://finisher-pajamas-dipping.ngrok-free.dev/webhook/2f001928-9415-407e-b135-629f242d89d8';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.post('/api/webhook/n8n', async (req, res) => {
    try {
      const body = req.body || {};
      const targetUrl = String(
        body.webhookUrl || DEFAULT_N8N_WEBHOOK_URL
      ).trim();

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(targetUrl);
      } catch {
        res.status(400).json({
          ok: false,
          status: 400,
          message: 'Invalid n8n webhook URL.',
        });
        return;
      }

      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        res.status(400).json({
          ok: false,
          status: 400,
          message: 'Webhook URL must use http or https.',
        });
        return;
      }

      const upstreamRes = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
          'User-Agent': 'Shreeji-Dispatch-Manager/1.0',
        },
        body: JSON.stringify(body.payload || {}),
      });

      const responseText = await upstreamRes.text();
      res.status(200).json({
        ok: upstreamRes.ok,
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        responseBody: responseText.slice(0, 1000),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to reach n8n webhook.';
      res.status(502).json({
        ok: false,
        status: 502,
        message,
      });
    }
  });

  app.post('/api/sheets/apps-script', async (req, res) => {
    try {
      const body = req.body || {};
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
        err instanceof Error
          ? err.message
          : 'Failed to reach Google Apps Script.';
      res.status(502).json({
        ok: false,
        status: 502,
        message,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Shreeji Dispatch Manager server running on port ${PORT}`);
  });
}

startServer();
