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

const resolvedFirebaseConfig: FirebaseOptions & { firestoreDatabaseId: string } = {
  apiKey: env.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || firebaseAppletConfig.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || firebaseAppletConfig.storageBucket,
  messagingSenderId:
    env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseAppletConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || firebaseAppletConfig.appId,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || firebaseAppletConfig.measurementId || undefined,
  firestoreDatabaseId:
    env.VITE_FIREBASE_DATABASE_ID || firebaseAppletConfig.firestoreDatabaseId,
};

const app = getApps().length ? getApp() : initializeApp(resolvedFirebaseConfig);
export const db = getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const firebasePublicInfo = {
  projectId: resolvedFirebaseConfig.projectId || '',
  authDomain: resolvedFirebaseConfig.authDomain || '',
  firestoreDatabaseId: resolvedFirebaseConfig.firestoreDatabaseId || '',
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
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
