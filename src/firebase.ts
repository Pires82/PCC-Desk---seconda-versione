import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import defaultFirebaseConfig from '../firebase-applet-config.json';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const CUSTOM_FIREBASE_STORAGE_KEY = 'omniadesk_custom_firebase_config_v1';

export interface FirebaseRuntimeConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

export function loadCustomFirebaseConfig(): FirebaseRuntimeConfig | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem(CUSTOM_FIREBASE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseRuntimeConfig>;
    if (parsed.projectId && parsed.apiKey && parsed.authDomain && parsed.appId) {
      return parsed as FirebaseRuntimeConfig;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCustomFirebaseConfig(cfg: FirebaseRuntimeConfig): void {
  localStorage.setItem(CUSTOM_FIREBASE_STORAGE_KEY, JSON.stringify(cfg));
}

export function clearCustomFirebaseConfig(): void {
  localStorage.removeItem(CUSTOM_FIREBASE_STORAGE_KEY);
}

const customOverride = loadCustomFirebaseConfig();
const firebaseConfig: FirebaseRuntimeConfig =
  customOverride || (defaultFirebaseConfig as FirebaseRuntimeConfig);

export const ACTIVE_FIREBASE_INFO = {
  projectId: firebaseConfig.projectId,
  authDomain: firebaseConfig.authDomain,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
  appId: firebaseConfig.appId,
  isCustomOverride: Boolean(customOverride),
};

const app = initializeApp(firebaseConfig);
export const db = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory ONLY cache for Google Drive OAuth access tokens (never saved to localStorage/sessionStorage)
const driveTokensInMemory = new Map<string, string>();
let drivePopupInFlight = false;

export function setDriveAccessTokenInMemory(email: string, token: string): void {
  if (!email || !token) return;
  driveTokensInMemory.set(email.toLowerCase(), token);
}

export function getDriveAccessTokenFromMemory(email: string): string | null {
  if (!email) return null;
  return driveTokensInMemory.get(email.toLowerCase()) || null;
}

export function removeDriveAccessTokenFromMemory(email: string): void {
  if (!email) return;
  driveTokensInMemory.delete(email.toLowerCase());
}

export function clearAllDriveAccessTokensFromMemory(): void {
  driveTokensInMemory.clear();
}

/**
 * Connects an additional (or existing) Google account solely to obtain a Google Drive
 * access token in memory, using a secondary Firebase App instance so the main workspace
 * user session remains untouched.
 */
export async function connectGoogleDriveAccountPopup(): Promise<{
  email: string;
  displayName?: string;
  accessToken: string;
}> {
  if (drivePopupInFlight) {
    throw new Error('C’è già una finestra di accesso Google Drive aperta.');
  }
  drivePopupInFlight = true;

  try {
    const secondaryAppName = 'omniadesk-drive-connector';
    const secondaryApp =
      getApps().find((a) => a.name === secondaryAppName) ||
      initializeApp(firebaseConfig, secondaryAppName);
    const secondaryAuth = getAuth(secondaryApp);

    const driveProvider = new GoogleAuthProvider();
    driveProvider.addScope(DRIVE_FILE_SCOPE);
    driveProvider.setCustomParameters({ prompt: 'select_account' });

    const result = await signInWithPopup(secondaryAuth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    const email = result.user.email;
    const displayName = result.user.displayName || undefined;

    // Immediately clear secondary auth state while keeping the OAuth access token strictly in memory
    await signOut(secondaryAuth).catch(() => {});

    if (!accessToken || !email) {
      throw new Error('Token Google Drive non ottenuto dal provider Google.');
    }

    setDriveAccessTokenInMemory(email, accessToken);
    return { email, displayName, accessToken };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Collegamento Google Drive annullato dall’utente.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Popup bloccato dal browser: consenti i popup per collegare Google Drive.');
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      const port = typeof window !== 'undefined' ? window.location.port : '';
      if (host === '127.0.0.1' && port) {
        throw new Error(
          `Dominio 127.0.0.1 non autorizzato da Firebase Auth. Apri l'app su http://localhost:${port}/ per collegare Google Drive senza errori.`
        );
      }
      throw new Error(
        `Dominio "${host}" non autorizzato in Firebase Authentication (auth/unauthorized-domain). Aggiungi "${host}" nei Domini Autorizzati della Console Firebase oppure usa "Collega Cartella OneDrive / Dropbox / PC" qui sotto.`
      );
    }
    throw err;
  } finally {
    drivePopupInFlight = false;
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
  path: string | null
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

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

testConnection();
