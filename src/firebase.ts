import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfigJson from '../firebase-applet-config.json';

function readViteEnv(key: string): string {
  if (typeof import.meta === 'undefined' || !import.meta.env) return '';
  const raw = (import.meta.env as Record<string, unknown>)[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

function normalizeBucketName(rawBucket: unknown, projectId: unknown): string {
  const bucketStr = typeof rawBucket === 'string' ? rawBucket.trim() : '';
  if (bucketStr) {
    return bucketStr.replace(/^gs:\/\//i, '').replace(/\/+$/, '');
  }
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  return pid ? `${pid}.firebasestorage.app` : '';
}

// Primary & canonical Firebase configuration from firebase-applet-config.json (gen-lang-client-0600433059)
const configJson = firebaseConfigJson as Record<string, any>;
const resolvedProjectId = typeof configJson.projectId === 'string' ? configJson.projectId.trim() : '';
const resolvedApiKey = typeof configJson.apiKey === 'string' ? configJson.apiKey.trim() : '';
const resolvedAuthDomain = typeof configJson.authDomain === 'string' ? configJson.authDomain.trim() : '';
const resolvedStorageBucket = normalizeBucketName(configJson.storageBucket, resolvedProjectId);
const resolvedMessagingSenderId =
  typeof configJson.messagingSenderId === 'string' ? configJson.messagingSenderId.trim() : '';
const resolvedAppId = typeof configJson.appId === 'string' ? configJson.appId.trim() : '';
const resolvedMeasurementId =
  typeof configJson.measurementId === 'string' ? configJson.measurementId.trim() : '';
const resolvedFirestoreDatabaseId =
  typeof configJson.firestoreDatabaseId === 'string' ? configJson.firestoreDatabaseId.trim() : '';

const firebaseConfig = {
  apiKey: resolvedApiKey,
  authDomain: resolvedAuthDomain,
  projectId: resolvedProjectId,
  storageBucket: resolvedStorageBucket,
  messagingSenderId: resolvedMessagingSenderId,
  appId: resolvedAppId,
  ...(resolvedMeasurementId ? { measurementId: resolvedMeasurementId } : {})
};

export interface FirebaseConfigDiagnostics {
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  authDomain: string;
  apiKeyPresent: boolean;
  ignoredStaleEnvVars: string[];
}

export function getFirebaseConfigDiagnostics(): FirebaseConfigDiagnostics {
  const ignoredStaleEnvVars: string[] = [];
  const envProjectId = readViteEnv('VITE_FIREBASE_PROJECT_ID');
  const envStorageBucket = readViteEnv('VITE_FIREBASE_STORAGE_BUCKET');
  const envDatabaseUrl = readViteEnv('VITE_FIREBASE_DATABASE_URL');
  const envAppId = readViteEnv('VITE_FIREBASE_APP_ID');

  if (envProjectId && envProjectId !== resolvedProjectId) {
    ignoredStaleEnvVars.push(
      `VITE_FIREBASE_PROJECT_ID="${envProjectId}" ignored (locked to "${resolvedProjectId}").`
    );
  }
  if (envStorageBucket && envStorageBucket !== resolvedStorageBucket) {
    ignoredStaleEnvVars.push(
      `VITE_FIREBASE_STORAGE_BUCKET="${envStorageBucket}" ignored (locked to "${resolvedStorageBucket}").`
    );
  }
  if (envDatabaseUrl) {
    ignoredStaleEnvVars.push(`VITE_FIREBASE_DATABASE_URL="${envDatabaseUrl}" ignored.`);
  }
  if (envAppId && envAppId !== resolvedAppId) {
    ignoredStaleEnvVars.push(
      `VITE_FIREBASE_APP_ID="${envAppId}" ignored (locked to "${resolvedAppId}").`
    );
  }

  return {
    projectId: resolvedProjectId,
    firestoreDatabaseId: resolvedFirestoreDatabaseId || '(default)',
    storageBucket: resolvedStorageBucket,
    authDomain: resolvedAuthDomain,
    apiKeyPresent: Boolean(firebaseConfig.apiKey),
    ignoredStaleEnvVars
  };
}

// Initialize a single Firebase App instance safely (no duplicate initialization)
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firebase Auth
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Initialize Cloud Firestore bound explicitly to firestoreDatabaseId from firebase-applet-config.json
function createFirestore() {
  const dbId = resolvedFirestoreDatabaseId || undefined;
  try {
    const firestoreSettings = {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      }),
      experimentalForceLongPolling: true
    };
    return dbId
      ? initializeFirestore(app, firestoreSettings, dbId)
      : initializeFirestore(app, firestoreSettings);
  } catch {
    return dbId ? getFirestore(app, dbId) : getFirestore(app);
  }
}

export const db = createFirestore();

export function getConfiguredStorageBucket(): string {
  return resolvedStorageBucket || (app.options.storageBucket || '').replace(/^gs:\/\//i, '');
}

export function getConfiguredProjectId(): string {
  return String(firebaseConfig.projectId || app.options.projectId || '');
}

export function getConfiguredFirestoreDatabaseId(): string {
  return resolvedFirestoreDatabaseId || '(default)';
}

// Initialize Firebase Storage bound explicitly to the configured bucket
export const storage = resolvedStorageBucket
  ? getStorage(app, `gs://${resolvedStorageBucket}`)
  : getStorage(app);

try {
  // Balanced timeouts: enough for legitimate product uploads while avoiding multi-minute hangs
  storage.maxUploadRetryTime = 15000;
  storage.maxOperationRetryTime = 10000;
} catch (e) {
  console.debug('Storage retry time config notice:', e);
}

// Standard Operation Types for Error Handling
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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified || null,
      isAnonymous: auth.currentUser?.isAnonymous || null,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };

  // Log detailed error context for debugging
  console.warn('Firestore Operation Notice:', JSON.stringify(errInfo));

  // If the database connection is closing, hidden, unavailable, or offline, do not crash the app
  if (
    errorMessage.toLowerCase().includes('closing') ||
    errorMessage.toLowerCase().includes('hidden') ||
    errorMessage.toLowerCase().includes('offline') ||
    errorMessage.toLowerCase().includes('unavailable')
  ) {
    return;
  }

  throw new Error(JSON.stringify(errInfo));
}

// Connection test helper
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'system', 'connection'));
  } catch (error: any) {
    // Gracefully handle background/offline/unavailable states during initial healthcheck
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    } else {
      console.debug('Firestore connection check notice:', error?.message || error);
    }
  }
}

// Safely invoke connection check without uncaught promise rejection
testConnection().catch(() => {});

