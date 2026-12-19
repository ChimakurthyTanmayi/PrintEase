import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import mammoth from 'mammoth';

export interface StoredFileMeta {
  fileId: string;
  shopId: string;
  orderId: string;
  originalName: string;
  ext: 'pdf' | 'docx' | 'jpg' | 'jpeg' | 'png';
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  docxPreviewText: string;
  purged: boolean;
  purgedReason?: string;
  createdAt: string;
  retentionExpiresAt: string;
}

const VAULT_ROOT = path.resolve(process.cwd(), '.private-vault');
const SIGNING_KEY = process.env.FILE_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');
const META_INDEX_PATH = path.resolve(VAULT_ROOT, 'files-meta.json');

function ensureVaultDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }
}

ensureVaultDir(VAULT_ROOT);

const fileMetaMap = new Map<string, StoredFileMeta>();

function loadMetaIndex(): void {
  try {
    if (fs.existsSync(META_INDEX_PATH)) {
      const raw = fs.readFileSync(META_INDEX_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoredFileMeta[];
      for (const item of parsed) {
        fileMetaMap.set(item.fileId, item);
      }
    }
  } catch {
    // Ignore corrupt index on boot
  }
}

function saveMetaIndex(): void {
  try {
    ensureVaultDir(VAULT_ROOT);
    fs.writeFileSync(META_INDEX_PATH, JSON.stringify(Array.from(fileMetaMap.values()), null, 2), {
      mode: 0o600,
    });
  } catch {
    // Ignore write failure
  }
}

loadMetaIndex();

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,128}$/;

function assertSafePathSegment(segment: string, label: string): void {
  if (!SAFE_ID_RE.test(segment)) {
    throw new Error(`Invalid ${label}`);
  }
}

function resolveVaultFilePath(shopId: string, orderId: string, fileId: string, ext: string): string {
  assertSafePathSegment(shopId, 'shopId');
  assertSafePathSegment(orderId, 'orderId');
  assertSafePathSegment(fileId, 'fileId');
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase();
  const target = path.resolve(VAULT_ROOT, shopId, orderId, `${fileId}.${safeExt}`);
  if (!target.startsWith(VAULT_ROOT + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return target;
}

export function getStorageProviderStatus() {
  const provider = (process.env.STORAGE_PROVIDER || 'local-vault').toLowerCase();
  const s3Configured = Boolean(
    process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY,
  );
  const supabaseConfigured = Boolean(
    process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
  );

  return {
    activeProvider: provider === 's3' && s3Configured
      ? 'S3 Private Bucket'
      : provider === 'supabase' && supabaseConfigured
        ? 'Supabase Private Storage'
        : 'Private Ephemeral Server Vault (MVP)',
    s3Configured,
    supabaseConfigured,
    signedUrlTtlSeconds: 120,
    publicAccessDisabled: true,
  };
}

export function validateMagicBytes(
  buffer: Buffer,
  ext: string,
): { valid: boolean; detectedMime: string } {
  if (buffer.length < 4) {
    return { valid: false, detectedMime: '' };
  }

  const normalized = ext.toLowerCase();

  // PDF: %PDF
  if (normalized === 'pdf') {
    const isPdf = buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46;
    return { valid: isPdf, detectedMime: 'application/pdf' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (normalized === 'png') {
    const isPng =
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    return { valid: isPng, detectedMime: 'image/png' };
  }

  // JPG / JPEG: FF D8 FF
  if (normalized === 'jpg' || normalized === 'jpeg') {
    const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    return { valid: isJpg, detectedMime: 'image/jpeg' };
  }

  // DOCX: PK\x03\x04 (ZIP container)
  if (normalized === 'docx') {
    const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    return {
      valid: isZip,
      detectedMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  return { valid: false, detectedMime: '' };
}

export async function storeUploadedDocument(params: {
  shopId: string;
  orderId: string;
  originalName: string;
  buffer: Buffer;
  retentionHours: number;
}): Promise<StoredFileMeta> {
  const rawExt = path.extname(params.originalName).replace('.', '').toLowerCase();
  if (!['pdf', 'docx', 'jpg', 'jpeg', 'png'].includes(rawExt)) {
    throw new Error('Unsupported file extension. Allowed: PDF, DOCX, JPG, JPEG, PNG.');
  }
  const ext = rawExt as StoredFileMeta['ext'];

  const { valid, detectedMime } = validateMagicBytes(params.buffer, ext);
  if (!valid) {
    throw new Error(`File signature mismatch: "${params.originalName}" does not match ${ext.toUpperCase()} format.`);
  }

  let pageCount = 1;
  let docxPreviewText = '';

  if (ext === 'pdf') {
    try {
      const pdfDoc = await PDFDocument.load(params.buffer, { ignoreEncryption: true });
      pageCount = Math.max(1, pdfDoc.getPageCount());
    } catch {
      pageCount = 1;
    }
  } else if (ext === 'docx') {
    try {
      const result = await mammoth.extractRawText({ buffer: params.buffer });
      const cleanText = result.value.replace(/\s+\n/g, '\n').trim();
      docxPreviewText = cleanText.slice(0, 4000);
      const wordCount = cleanText ? cleanText.split(/\s+/).length : 0;
      pageCount = Math.max(1, Math.ceil(wordCount / 320));
    } catch {
      docxPreviewText = 'DOCX document uploaded. Preview text unavailable; ready for printing.';
      pageCount = 1;
    }
  }

  const fileId = `file_${crypto.randomBytes(10).toString('hex')}`;
  const targetPath = resolveVaultFilePath(params.shopId, params.orderId, fileId, ext);
  ensureVaultDir(path.dirname(targetPath));
  fs.writeFileSync(targetPath, params.buffer, { mode: 0o600 });

  const now = new Date();
  const expiresAt = new Date(now.getTime() + Math.max(1, params.retentionHours) * 3600 * 1000);

  const sanitizedName = path
    .basename(params.originalName)
    .replace(/[^\w.\- ()]/g, '_')
    .slice(0, 120);

  const meta: StoredFileMeta = {
    fileId,
    shopId: params.shopId,
    orderId: params.orderId,
    originalName: sanitizedName || `document.${ext}`,
    ext,
    mimeType: detectedMime,
    sizeBytes: params.buffer.length,
    pageCount,
    docxPreviewText,
    purged: false,
    createdAt: now.toISOString(),
    retentionExpiresAt: expiresAt.toISOString(),
  };

  fileMetaMap.set(fileId, meta);
  saveMetaIndex();
  return meta;
}

export function generateSignedUrl(
  shopId: string,
  orderId: string,
  fileId: string,
  ttlSeconds = 120,
): { url: string; expiresAt: string } {
  const meta = fileMetaMap.get(fileId);
  if (!meta || meta.shopId !== shopId || meta.orderId !== orderId) {
    throw new Error('Document not found in shop vault');
  }
  if (meta.purged) {
    throw new Error('Document has already been purged under retention policy');
  }

  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${shopId}:${orderId}:${fileId}:${exp}`;
  const sig = crypto.createHmac('sha256', SIGNING_KEY).update(payload).digest('hex');

  return {
    url: `/api/files/signed/${encodeURIComponent(shopId)}/${encodeURIComponent(
      orderId,
    )}/${encodeURIComponent(fileId)}?exp=${exp}&sig=${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifySignedFileAccess(
  shopId: string,
  orderId: string,
  fileId: string,
  expStr: string,
  sig: string,
): { ok: boolean; meta?: StoredFileMeta; filePath?: string; reason?: string } {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return { ok: false, reason: 'Signed URL has expired' };
  }

  const payload = `${shopId}:${orderId}:${fileId}:${exp}`;
  const expected = crypto.createHmac('sha256', SIGNING_KEY).update(payload).digest('hex');
  if (
    sig.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  ) {
    return { ok: false, reason: 'Invalid signature' };
  }

  const meta = fileMetaMap.get(fileId);
  if (!meta || meta.shopId !== shopId || meta.orderId !== orderId) {
    return { ok: false, reason: 'File not found' };
  }
  if (meta.purged) {
    return { ok: false, reason: 'File purged under privacy retention policy' };
  }

  const filePath = resolveVaultFilePath(shopId, orderId, fileId, meta.ext);
  if (!fs.existsSync(filePath)) {
    return { ok: false, reason: 'File missing from vault' };
  }

  return { ok: true, meta, filePath };
}

export function getOrderFilesMeta(shopId: string, orderId: string): StoredFileMeta[] {
  const results: StoredFileMeta[] = [];
  for (const meta of fileMetaMap.values()) {
    if (meta.shopId === shopId && meta.orderId === orderId) {
      results.push(meta);
    }
  }
  return results;
}

export function getFileMeta(fileId: string): StoredFileMeta | undefined {
  return fileMetaMap.get(fileId);
}

export function purgeOrderFiles(shopId: string, orderId: string, reason: string): number {
  assertSafePathSegment(shopId, 'shopId');
  assertSafePathSegment(orderId, 'orderId');

  let purgedCount = 0;
  for (const meta of fileMetaMap.values()) {
    if (meta.shopId === shopId && meta.orderId === orderId && !meta.purged) {
      try {
        const filePath = resolveVaultFilePath(shopId, orderId, meta.fileId, meta.ext);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch {
        // Ignore missing files
      }
      meta.purged = true;
      meta.purgedReason = reason;
      meta.docxPreviewText = '';
      purgedCount += 1;
    }
  }

  const orderDir = path.resolve(VAULT_ROOT, shopId, orderId);
  if (orderDir.startsWith(VAULT_ROOT + path.sep) && fs.existsSync(orderDir)) {
    try {
      fs.rmSync(orderDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  if (purgedCount > 0) {
    saveMetaIndex();
  }
  return purgedCount;
}

export function runRetentionSweep(): { purgedFiles: number } {
  const now = Date.now();
  let purgedFiles = 0;
  for (const meta of fileMetaMap.values()) {
    if (!meta.purged && new Date(meta.retentionExpiresAt).getTime() <= now) {
      purgedFiles += purgeOrderFiles(meta.shopId, meta.orderId, 'Automatic retention expiry');
    }
  }
  return { purgedFiles };
}

/**
 * Generates real valid multi-page PDF documents inside the private vault
 * for Demo Orders so Shop Owners can test real document preview and signed URLs.
 */
export async function createDemoPdfInVault(params: {
  shopId: string;
  orderId: string;
  title: string;
  subtitle: string;
  fileName: string;
  pageCount: number;
  retentionHours: number;
}): Promise<StoredFileMeta> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const pagesToCreate = Math.max(1, Math.min(20, params.pageCount));
  for (let i = 1; i <= pagesToCreate; i++) {
    const page = pdfDoc.addPage([595, 842]); // A4 points
    page.drawRectangle({
      x: 42,
      y: 740,
      width: 511,
      height: 58,
      color: rgb(0.95, 0.96, 0.99),
    });
    page.drawText('PRINTEASE DEMO DOCUMENT', {
      x: 56,
      y: 774,
      size: 10,
      font: fontBold,
      color: rgb(0.26, 0.22, 0.79),
    });
    page.drawText(params.title, {
      x: 56,
      y: 752,
      size: 16,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    page.drawText(params.subtitle, {
      x: 56,
      y: 702,
      size: 12,
      font: fontRegular,
      color: rgb(0.28, 0.33, 0.41),
    });
    page.drawText(`Page ${i} of ${pagesToCreate}  |  Generated sample preview for workflow testing`, {
      x: 56,
      y: 668,
      size: 10,
      font: fontRegular,
      color: rgb(0.4, 0.45, 0.52),
    });

    // Clean typographic lines simulating printed document body
    for (let line = 0; line < 14; line++) {
      const y = 620 - line * 32;
      const width = line % 4 === 3 ? 310 : 470;
      page.drawRectangle({
        x: 56,
        y,
        width,
        height: 8,
        color: rgb(0.91, 0.93, 0.96),
      });
    }
  }

  const pdfBytes = await pdfDoc.save();
  return storeUploadedDocument({
    shopId: params.shopId,
    orderId: params.orderId,
    originalName: params.fileName,
    buffer: Buffer.from(pdfBytes),
    retentionHours: params.retentionHours,
  });
}
