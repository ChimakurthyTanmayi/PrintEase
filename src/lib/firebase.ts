import { initializeApp, getApps, getApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  type UserCredential,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseAppletConfig from '../../firebase-applet-config.json';

const env =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

const resolvedProjectId = env.VITE_FIREBASE_PROJECT_ID?.trim() || firebaseAppletConfig.projectId;
const isCustomProject =
  Boolean(env.VITE_FIREBASE_PROJECT_ID?.trim()) &&
  env.VITE_FIREBASE_PROJECT_ID!.trim() !== firebaseAppletConfig.projectId;

// Never leak the AI Studio database ID onto a different Firebase project (e.g. printease12345).
// Standard Firebase projects use "(default)" unless VITE_FIREBASE_DATABASE_ID is explicitly set.
const resolvedDatabaseId =
  env.VITE_FIREBASE_DATABASE_ID?.trim() ||
  (isCustomProject ? '(default)' : firebaseAppletConfig.firestoreDatabaseId || '(default)');

const resolvedFirebaseConfig: FirebaseOptions = {
  apiKey: env.VITE_FIREBASE_API_KEY?.trim() || firebaseAppletConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || firebaseAppletConfig.authDomain,
  projectId: resolvedProjectId,
  storageBucket:
    env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || firebaseAppletConfig.storageBucket,
  messagingSenderId:
    env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || firebaseAppletConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID?.trim() || firebaseAppletConfig.appId,
  measurementId:
    env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || firebaseAppletConfig.measurementId || undefined,
};

const app = getApps().length ? getApp() : initializeApp(resolvedFirebaseConfig);
export const db =
  !resolvedDatabaseId || resolvedDatabaseId === '(default)'
    ? getFirestore(app)
    : getFirestore(app, resolvedDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const firebasePublicInfo = {
  projectId: resolvedFirebaseConfig.projectId || '',
  authDomain: resolvedFirebaseConfig.authDomain || '',
  firestoreDatabaseId: resolvedDatabaseId,
};

export const signInWithGoogle = (): Promise<UserCredential> =>
  signInWithPopup(auth, googleProvider);

export const signInWithGoogleRedirect = (): Promise<void> =>
  signInWithRedirect(auth, googleProvider);

export const completeGoogleRedirectSignIn = (): Promise<UserCredential | null> =>
  getRedirectResult(auth);

export const logOut = () => signOut(auth);

export interface AuthErrorDetails {
  code: string;
  message: string;
  userTitle: string;
  userMessage: string;
  isCancelled: boolean;
  canRetryWithRedirect: boolean;
}

/**
 * Logs full Firebase Auth diagnostics to the browser console and returns
 * structured user-facing guidance distinguishing cancellation from real errors.
 */
export function describeAuthError(error: unknown): AuthErrorDetails {
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    code?: unknown;
    message?: unknown;
    customData?: unknown;
  };
  const code = typeof errObj.code === 'string' ? errObj.code : 'auth/unknown';
  const message =
    typeof errObj.message === 'string'
      ? errObj.message
      : error instanceof Error
        ? error.message
        : String(error);

  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const isCancelled =
    code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';

  const context = {
    code,
    message,
    hostname,
    authDomain: firebasePublicInfo.authDomain,
    projectId: firebasePublicInfo.projectId,
    customData: errObj.customData,
  };

  if (isCancelled) {
    console.info('[PrintEase Auth] Sign-in popup cancelled:', context);
  } else {
    console.error('[PrintEase Auth] Google sign-in failed:', context);
  }

  switch (code) {
    case 'auth/popup-closed-by-user':
      return {
        code,
        message,
        userTitle: 'Sign-in cancelled',
        userMessage: 'You closed the Google sign-in window before finishing.',
        isCancelled: true,
        canRetryWithRedirect: false,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message,
        userTitle: 'Sign-in cancelled',
        userMessage: 'A previous sign-in attempt was cancelled because a new popup was requested.',
        isCancelled: true,
        canRetryWithRedirect: false,
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        message,
        userTitle: 'Domain not authorized',
        userMessage: `Add "${hostname || 'this domain'}" to Firebase Console → Authentication → Settings → Authorized domains for project "${firebasePublicInfo.projectId}".`,
        isCancelled: false,
        canRetryWithRedirect: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message,
        userTitle: 'Popup blocked by browser',
        userMessage:
          'Your browser blocked the Google sign-in popup. Allow popups for this site or use redirect sign-in below.',
        isCancelled: false,
        canRetryWithRedirect: true,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message,
        userTitle: 'Google Sign-In is disabled',
        userMessage:
          'Enable the Google provider in Firebase Console → Authentication → Sign-in method.',
        isCancelled: false,
        canRetryWithRedirect: false,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message,
        userTitle: 'Network error',
        userMessage:
          'Could not reach Firebase Authentication. Check your internet connection, VPN, or ad blocker.',
        isCancelled: false,
        canRetryWithRedirect: false,
      };
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
      return {
        code,
        message,
        userTitle: 'Invalid Firebase API key',
        userMessage:
          'Verify your Firebase Web API key in firebase-applet-config.json or VITE_FIREBASE_API_KEY in Vercel.',
        isCancelled: false,
        canRetryWithRedirect: false,
      };
    case 'auth/configuration-not-found':
      return {
        code,
        message,
        userTitle: 'Firebase Auth not configured',
        userMessage:
          'Check that Firebase Authentication is initialized for this project in the Firebase Console.',
        isCancelled: false,
        canRetryWithRedirect: false,
      };
    case 'auth/web-storage-unsupported':
    case 'auth/internal-error':
      return {
        code,
        message,
        userTitle: 'Authentication error',
        userMessage: `${message} Check third-party cookie/storage settings or try redirect sign-in below.`,
        isCancelled: false,
        canRetryWithRedirect: true,
      };
    default:
      return {
        code,
        message,
        userTitle: 'Google sign-in failed',
        userMessage: `${message} (See browser console for full Firebase error details.)`,
        isCancelled: false,
        canRetryWithRedirect: false,
      };
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  code?: string;
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface ReadableFirestoreError {
  code: string;
  message: string;
  userTitle: string;
  userMessage: string;
}

export function extractFirebaseError(error: unknown): { code: string; message: string } {
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    code?: unknown;
    message?: unknown;
    rawMessage?: unknown;
  };
  let code = typeof errObj.code === 'string' && errObj.code ? errObj.code : '';
  let message =
    typeof errObj.rawMessage === 'string' && errObj.rawMessage
      ? errObj.rawMessage
      : typeof errObj.message === 'string'
        ? errObj.message
        : error instanceof Error
          ? error.message
          : String(error);

  if (!code && message.startsWith('{')) {
    try {
      const parsed = JSON.parse(message) as { code?: string; error?: string };
      if (parsed.code) code = parsed.code;
      if (parsed.error) message = parsed.error;
    } catch {
      // Leave as-is
    }
  }

  return { code: code || 'firestore/unknown', message };
}

export function describeFirestoreError(error: unknown): ReadableFirestoreError {
  const { code, message } = extractFirebaseError(error);
  const target = `project "${firebasePublicInfo.projectId}", database "${firebasePublicInfo.firestoreDatabaseId}"`;
  console.error('Firestore Operation Error:', {
    code,
    message,
    projectId: firebasePublicInfo.projectId,
    databaseId: firebasePublicInfo.firestoreDatabaseId,
    error,
  });

  switch (code) {
    case 'permission-denied':
      return {
        code,
        message,
        userTitle: 'Permission denied',
        userMessage: `Firestore (${target}) rejected this request. Make sure the PrintEase firestore.rules are published to this Firebase project and you are signed in with a verified Google account.`,
      };
    case 'unauthenticated':
      return {
        code,
        message,
        userTitle: 'Sign-in required',
        userMessage: 'Your session expired. Please sign out and log in with Google again.',
      };
    case 'not-found':
      return {
        code,
        message,
        userTitle: 'Database or document not found',
        userMessage: `Verify Firestore ${target} exists in the Firebase Console.`,
      };
    case 'unavailable':
      return {
        code,
        message,
        userTitle: 'Cloud Firestore unavailable',
        userMessage: `Could not reach Cloud Firestore (${target}). Confirm this database exists in Firebase Console, check your internet connection/ad blocker/firewall, and try again.`,
      };
    case 'network-request-failed':
      return {
        code,
        message,
        userTitle: 'Network error',
        userMessage:
          'Unable to connect to Google/Firebase servers. Check your internet connection, VPN, or browser extensions and try again.',
      };
    case 'resource-exhausted':
      return {
        code,
        message,
        userTitle: 'Firestore quota exceeded',
        userMessage:
          'Daily free-tier Firestore quota has been reached. Quota resets at midnight Pacific time.',
      };
    case 'failed-precondition':
      return {
        code,
        message,
        userTitle: 'Firestore precondition failed',
        userMessage: `${message} Check Firestore indexes or database configuration for ${target}.`,
      };
    case 'validation/invalid-input':
      return {
        code,
        message,
        userTitle: 'Please check your shop details',
        userMessage: message,
      };
    case 'slug/conflict':
      return {
        code,
        message,
        userTitle: 'Shop link already taken',
        userMessage: 'Please try a slightly different shop name so we can create a unique QR link.',
      };
    default:
      return {
        code,
        message,
        userTitle: 'Database error',
        userMessage: message || 'Unable to complete the Firestore operation.',
      };
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const { code, message: rawMessage } = extractFirebaseError(error);
  const errInfo: FirestoreErrorInfo = {
    code,
    error: rawMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', code, rawMessage, errInfo);
  const wrapped = new Error(JSON.stringify(errInfo)) as Error & {
    code?: string;
    rawMessage?: string;
  };
  wrapped.code = code;
  wrapped.rawMessage = rawMessage;
  throw wrapped;
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
