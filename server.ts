import http from 'http';
import path from 'path';
import fs from 'fs';
import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import mammoth from 'mammoth';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import {
  requireAuth,
  verifyShopOwnership,
  fetchPublicShopDirectory,
  type AuthRequest,
} from './server/auth.ts';
import {
  storeUploadedDocument,
  generateSignedUrl,
  verifySignedFileAccess,
  getOrderFilesMeta,
  purgeOrderFiles,
  runRetentionSweep,
  getStorageProviderStatus,
  createDemoPdfInVault,
  validateMagicBytes,
} from './server/storage.ts';
import { initWebSocketServer, broadcastToShop, broadcastToOrder } from './server/ws.ts';
import { getSimulatedPrintAgentStatus } from './server/printAgent.ts';
import { inspectPublicUrl, normalizeBaseUrl } from './src/lib/publicUrl.ts';

dotenv.config();

const PORT = 3000;
const MAX_SERVER_UPLOAD_MB = Number(process.env.MAX_SERVER_UPLOAD_MB || 50);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_SERVER_UPLOAD_MB * 1024 * 1024,
    files: 10,
  },
});

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  initWebSocketServer(httpServer);

  // Automatic retention sweep every 60 seconds
  setInterval(() => {
    runRetentionSweep();
  }, 60_000);

  // Health & Storage configuration summary (no secrets exposed)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: getStorageProviderStatus(),
    });
  });

  // Public runtime configuration for QR/NFC base URL (no secrets exposed)
  app.get('/api/config', (_req, res) => {
    const candidates = [
      process.env.PUBLIC_APP_URL,
      process.env.VITE_PUBLIC_APP_URL,
      process.env.APP_URL,
    ];
    let selectedUrl = '';
    for (const raw of candidates) {
      const normalized = normalizeBaseUrl(raw);
      if (normalized && inspectPublicUrl(normalized).isPubliclyAccessible) {
        selectedUrl = normalized;
        break;
      }
      if (normalized && !selectedUrl) {
        selectedUrl = normalized;
      }
    }
    const validation = inspectPublicUrl(selectedUrl);
    res.json({
      publicAppUrl: selectedUrl,
      isProduction: process.env.NODE_ENV === 'production',
      isPubliclyAccessible: validation.isPubliclyAccessible,
      warning: validation.reason || null,
    });
  });

  // Stateless DOCX text extraction for pre-submit customer preview (nothing stored or logged)
  app.post('/api/files/preview-docx', upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No file provided' });
        return;
      }
      const { valid } = validateMagicBytes(file.buffer, 'docx');
      if (!valid) {
        res.status(400).json({ error: 'Invalid DOCX file signature' });
        return;
      }
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      const cleanText = result.value.replace(/\s+\n/g, '\n').trim();
      const words = cleanText ? cleanText.split(/\s+/).length : 0;
      res.json({
        text: cleanText.slice(0, 4000) || 'DOCX document ready for printing.',
        estimatedPages: Math.max(1, Math.ceil(words / 320)),
      });
    } catch {
      res.status(400).json({ error: 'Unable to parse DOCX preview' });
    }
  });

  // Customer Document Upload -> Private Vault (no auth required, validated against active public shop)
  app.post('/api/files/upload', upload.array('files', 10), async (req, res) => {
    try {
      const shopSlug = String(req.body.shopSlug || '').trim();
      const orderId = String(req.body.orderId || '').trim();
      const linkToken = String(req.body.linkToken || '').trim();

      if (!/^[a-z0-9-]{3,64}$/.test(shopSlug) || !/^[a-zA-Z0-9_-]{6,64}$/.test(orderId)) {
        res.status(400).json({ error: 'Invalid shopSlug or orderId' });
        return;
      }

      const shopInfo = await fetchPublicShopDirectory(shopSlug);
      if (!shopInfo) {
        res.status(404).json({ error: 'Print shop storefront not found' });
        return;
      }
      if (!shopInfo.publicUploadEnabled) {
        res.status(403).json({ error: 'Public uploads are currently disabled for this shop' });
        return;
      }
      if (linkToken && shopInfo.publicLinkToken && linkToken !== shopInfo.publicLinkToken) {
        res.status(403).json({ error: 'This QR/NFC upload link has been regenerated or revoked' });
        return;
      }

      const uploadedFiles = req.files as Express.Multer.File[] | undefined;
      if (!uploadedFiles || uploadedFiles.length === 0) {
        res.status(400).json({ error: 'At least one document is required' });
        return;
      }

      const maxBytes = (shopInfo.maxFileSizeMb || 20) * 1024 * 1024;
      for (const f of uploadedFiles) {
        if (f.size > maxBytes) {
          res.status(413).json({
            error: `File "${f.originalname}" exceeds the shop limit of ${shopInfo.maxFileSizeMb} MB`,
          });
          return;
        }
      }

      const retentionHours = Number(process.env.DEFAULT_RETENTION_HOURS || 24);
      const savedMeta = [];

      for (const file of uploadedFiles) {
        const meta = await storeUploadedDocument({
          shopId: shopInfo.shopId,
          orderId,
          originalName: file.originalname,
          buffer: file.buffer,
          retentionHours,
        });
        savedMeta.push(meta);
      }

      res.json({
        shopId: shopInfo.shopId,
        orderId,
        files: savedMeta,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Upload failed';
      res.status(400).json({ error: msg });
    }
  });

  // Shop Owner: Fetch file metadata for an order (multi-tenant verified)
  app.get('/api/shops/:shopId/orders/:orderId/files', requireAuth, async (req: AuthRequest, res) => {
    const shopId = String(req.params.shopId || '');
    const orderId = String(req.params.orderId || '');
    const owns = await verifyShopOwnership(req.idToken!, req.user!.uid, shopId);
    if (!owns) {
      res.status(403).json({ error: 'Forbidden: Shop isolation check failed' });
      return;
    }

    const files = getOrderFilesMeta(shopId, orderId);
    res.json({ files });
  });

  // Shop Owner: Issue short-lived signed URL (120s TTL) for document preview/print
  app.post('/api/files/sign-url', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { shopId, orderId, fileId } = req.body as {
        shopId?: string;
        orderId?: string;
        fileId?: string;
      };
      if (!shopId || !orderId || !fileId) {
        res.status(400).json({ error: 'Missing shopId, orderId, or fileId' });
        return;
      }

      const owns = await verifyShopOwnership(req.idToken!, req.user!.uid, shopId);
      if (!owns) {
        res.status(403).json({ error: 'Forbidden: Shop isolation check failed' });
        return;
      }

      const signed = generateSignedUrl(shopId, orderId, fileId, 120);
      res.json(signed);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to generate signed URL';
      res.status(400).json({ error: msg });
    }
  });

  // Short-lived Signed Document Stream (no permanent public URLs)
  app.get('/api/files/signed/:shopId/:orderId/:fileId', (req, res) => {
    const shopId = String(req.params.shopId || '');
    const orderId = String(req.params.orderId || '');
    const fileId = String(req.params.fileId || '');
    const exp = String(req.query.exp || '');
    const sig = String(req.query.sig || '');

    const check = verifySignedFileAccess(shopId, orderId, fileId, exp, sig);
    if (!check.ok || !check.meta || !check.filePath) {
      res.status(403).json({ error: check.reason || 'Access denied' });
      return;
    }

    res.setHeader('Content-Type', check.meta.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${check.meta.originalName}"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(check.filePath).pipe(res);
  });

  // Shop Owner: Manually purge order documents (or triggered on rejection/completion)
  app.post('/api/files/purge', requireAuth, async (req: AuthRequest, res) => {
    const { shopId, orderId, reason } = req.body as {
      shopId?: string;
      orderId?: string;
      reason?: string;
    };
    if (!shopId || !orderId) {
      res.status(400).json({ error: 'Missing shopId or orderId' });
      return;
    }
    const owns = await verifyShopOwnership(req.idToken!, req.user!.uid, shopId);
    if (!owns) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const purgedCount = purgeOrderFiles(shopId, orderId, reason || 'Manual shop purge');
    broadcastToShop(shopId, { type: 'files:purged', orderId, purgedCount });
    res.json({ ok: true, purgedCount });
  });

  // Shop Owner: Run retention sweep on demand
  app.post('/api/retention/sweep', requireAuth, async (req: AuthRequest, res) => {
    const { shopId } = req.body as { shopId?: string };
    if (!shopId) {
      res.status(400).json({ error: 'Missing shopId' });
      return;
    }
    const owns = await verifyShopOwnership(req.idToken!, req.user!.uid, shopId);
    if (!owns) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const result = runRetentionSweep();
    res.json(result);
  });

  // Shop Owner: Seed sample PDF documents into vault for demo orders
  app.post('/api/demo/seed-files', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { shopId, items } = req.body as {
        shopId?: string;
        items?: Array<{
          orderId: string;
          title: string;
          subtitle: string;
          fileName: string;
          pageCount: number;
          retentionHours: number;
        }>;
      };
      if (!shopId || !Array.isArray(items)) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }

      const owns = await verifyShopOwnership(req.idToken!, req.user!.uid, shopId);
      if (!owns) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const created: Record<string, string[]> = {};
      for (const item of items.slice(0, 10)) {
        const meta = await createDemoPdfInVault({
          shopId,
          orderId: item.orderId,
          title: item.title,
          subtitle: item.subtitle,
          fileName: item.fileName,
          pageCount: item.pageCount,
          retentionHours: item.retentionHours || 24,
        });
        created[item.orderId] = [meta.fileId];
      }

      res.json({ created });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Demo file seeding failed';
      res.status(500).json({ error: msg });
    }
  });

  // Real-time event relay for customer order creation & shop status updates
  app.post('/api/events/order-created', (req, res) => {
    const { shopId, orderCode, orderId, customerName, estimatedCostInr } = req.body as {
      shopId?: string;
      orderCode?: string;
      orderId?: string;
      customerName?: string;
      estimatedCostInr?: number;
    };
    if (shopId && orderCode && orderId) {
      broadcastToShop(shopId, {
        type: 'order:created',
        orderId,
        orderCode,
        customerName: customerName || 'Walk-in Customer',
        estimatedCostInr: estimatedCostInr || 0,
      });
    }
    res.json({ ok: true });
  });

  app.post('/api/events/order-updated', requireAuth, async (req: AuthRequest, res) => {
    const { shopId, orderId, orderCode, status, printAgentStatus } = req.body as {
      shopId?: string;
      orderId?: string;
      orderCode?: string;
      status?: string;
      printAgentStatus?: string;
    };
    if (!shopId || !orderId || !orderCode) {
      res.status(400).json({ error: 'Missing fields' });
      return;
    }
    const owns = await verifyShopOwnership(req.idToken!, req.user!.uid, shopId);
    if (!owns) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    broadcastToShop(shopId, {
      type: 'order:updated',
      orderId,
      orderCode,
      status,
      printAgentStatus,
    });
    broadcastToOrder(orderCode, {
      type: 'order:status',
      orderCode,
      status,
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  });

  // Simulated Print Agent Status (MVP)
  app.get('/api/agent/status/:shopId', requireAuth, async (req: AuthRequest, res) => {
    const shopId = String(req.params.shopId || '');
    const owns = await verifyShopOwnership(req.idToken!, req.user!.uid, shopId);
    if (!owns) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json(getSimulatedPrintAgentStatus(shopId));
  });

  // QR code SVG generator endpoint (also generated directly on client for instant preview/PNG download)
  app.get('/api/qr', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    const normalized = (() => {
      try {
        const parsed = new URL(targetUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
        return parsed.toString();
      } catch {
        return '';
      }
    })();
    if (!normalized || normalized.length > 512) {
      res.status(400).json({ error: 'Invalid URL' });
      return;
    }
    try {
      const svg = await QRCode.toString(normalized, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 3,
        width: 320,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.send(svg);
    } catch {
      res.status(500).json({ error: 'QR generation failed' });
    }
  });

  // Never serve SPA HTML for unknown API routes
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PrintEase server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PrintEase server:', err);
  process.exit(1);
});
