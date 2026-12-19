import type { Request, Response, NextFunction } from 'express';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json';

const envProjectId = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
const serverProjectId = envProjectId || firebaseConfig.projectId;
const isCustomServerProject = Boolean(envProjectId) && envProjectId !== firebaseConfig.projectId;
const serverDatabaseId =
  (process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || '').trim() ||
  (isCustomServerProject ? '(default)' : firebaseConfig.firestoreDatabaseId || '(default)');

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: serverProjectId,
    });

export const adminAuth = getAuth(adminApp);

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  idToken?: string;
}

const ownershipCache = new Map<string, { ownerUid: string; cachedAt: number }>();
const CACHE_TTL_MS = 60_000;

export async function verifyBearerToken(token: string): Promise<DecodedIdToken> {
  return adminAuth.verifyIdToken(token);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
    return;
  }

  try {
    req.user = await verifyBearerToken(token);
    req.idToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

/**
 * Verifies that the authenticated user (idToken + uid) owns the requested shopId
 * by querying Firestore REST API with the user's own Firebase ID token so
 * Firestore security rules enforce multi-tenant ownership directly.
 */
export async function verifyShopOwnership(
  idToken: string,
  uid: string,
  shopId: string,
): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(shopId)) {
    return false;
  }

  const cacheKey = `${shopId}:${uid}`;
  const cached = ownershipCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.ownerUid === uid;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    serverProjectId,
  )}/databases/${encodeURIComponent(serverDatabaseId)}/documents/shops/${encodeURIComponent(shopId)}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });

    if (!response.ok) {
      return false;
    }

    const doc = (await response.json()) as {
      fields?: { ownerUid?: { stringValue?: string } };
    };
    const ownerUid = doc.fields?.ownerUid?.stringValue;
    if (ownerUid === uid) {
      ownershipCache.set(cacheKey, { ownerUid, cachedAt: Date.now() });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function fetchPublicShopDirectory(slug: string): Promise<{
  shopId: string;
  slug: string;
  name: string;
  maxFileSizeMb: number;
  publicUploadEnabled: boolean;
  publicLinkToken: string;
} | null> {
  if (!/^[a-z0-9-]{3,64}$/.test(slug)) {
    return null;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    serverProjectId,
  )}/databases/${encodeURIComponent(serverDatabaseId)}/documents/shopDirectory/${encodeURIComponent(slug)}`;

  try {
    const response = await fetch(url, { method: 'GET' });
    if (!response.ok) return null;

    const doc = (await response.json()) as {
      fields?: Record<
        string,
        { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }
      >;
    };
    const f = doc.fields;
    if (!f) return null;

    const maxMbRaw = f.maxFileSizeMb?.integerValue ?? f.maxFileSizeMb?.doubleValue;
    return {
      shopId: f.shopId?.stringValue ?? '',
      slug: f.slug?.stringValue ?? slug,
      name: f.name?.stringValue ?? '',
      maxFileSizeMb: maxMbRaw ? Number(maxMbRaw) : 20,
      publicUploadEnabled: Boolean(f.publicUploadEnabled?.booleanValue),
      publicLinkToken: f.publicLinkToken?.stringValue ?? '',
    };
  } catch {
    return null;
  }
}
