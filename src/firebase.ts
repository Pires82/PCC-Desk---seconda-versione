import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  setPersistence,
  inMemoryPersistence,
} from 'firebase/auth';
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
  oAuthClientId?: string;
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

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
  scope?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    prompt?: string;
    callback: (resp: GisTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => GisTokenClient;
}

function getGoogleOAuth2(): GoogleAccountsOAuth2 | null {
  const win = window as unknown as {
    google?: { accounts?: { oauth2?: GoogleAccountsOAuth2 } };
  };
  return win.google?.accounts?.oauth2 || null;
}

async function ensureGisLoaded(timeoutMs = 3500): Promise<GoogleAccountsOAuth2 | null> {
  if (typeof window === 'undefined') return null;
  const existing = getGoogleOAuth2();
  if (existing) return existing;

  return new Promise((resolve) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const api = getGoogleOAuth2();
      if (api) {
        clearInterval(timer);
        resolve(api);
      } else if (Date.now() - start >= timeoutMs) {
        clearInterval(timer);
        resolve(null);
      }
    }, 100);
  });
}

async function connectDriveViaGis(
  clientId: string,
  loginHint?: string
): Promise<{ email: string; displayName?: string; accessToken: string }> {
  const oauth2 = await ensureGisLoaded();
  if (!oauth2) {
    throw new Error('GIS_UNAVAILABLE');
  }

  const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
    let settled = false;
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: `${DRIVE_FILE_SCOPE} https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile`,
      prompt: 'select_account consent',
      callback: (resp) => {
        if (settled) return;
        settled = true;
        resolve(resp);
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        reject(new Error(err?.type || err?.message || 'GIS_POPUP_ERROR'));
      },
    });

    client.requestAccessToken({
      prompt: 'select_account consent',
      ...(loginHint ? { hint: loginHint } : {}),
    });
  });

  if (tokenResp.error || !tokenResp.access_token) {
    const errCode = tokenResp.error || 'missing_token';
    const desc = tokenResp.error_description || '';
    throw new Error(`GIS_OAUTH_ERROR:${errCode}:${desc}`);
  }

  const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenResp.access_token}` },
  });
  if (!userRes.ok) {
    throw new Error('Impossibile leggere il profilo Google collegato per Drive.');
  }
  const userInfo = (await userRes.json()) as { email?: string; name?: string };
  const email = (userInfo.email || '').trim();
  if (!email) {
    throw new Error('Email account Google Drive non ricevuta da Google.');
  }

  setDriveAccessTokenInMemory(email, tokenResp.access_token);
  return {
    email,
    displayName: userInfo.name || undefined,
    accessToken: tokenResp.access_token,
  };
}

/**
 * Connects an additional (or existing) Google account solely to obtain a Google Drive
 * access token in memory. Tries direct Google Identity Services OAuth popup first
 * (avoids Firebase Auth handler storage partitioning / auto-closing in Edge/Chrome --app=),
 * and falls back cleanly to Firebase secondary Auth popup when needed.
 */
export async function connectGoogleDriveAccountPopup(loginHint?: string): Promise<{
  email: string;
  displayName?: string;
  accessToken: string;
}> {
  if (drivePopupInFlight) {
    throw new Error('C’è già una finestra di accesso Google Drive aperta.');
  }
  drivePopupInFlight = true;

  try {
    const clientId = (firebaseConfig.oAuthClientId || '').trim();
    if (clientId) {
      try {
        return await connectDriveViaGis(clientId, loginHint);
      } catch (gisErr) {
        const msg = gisErr instanceof Error ? gisErr.message : String(gisErr);
        // Only surface hard user/admin denial errors immediately; otherwise try Firebase Auth popup fallback
        if (msg.includes('access_denied') || msg.includes('admin_policy_enforced')) {
          throw new Error(
            'Accesso Google Drive negato dalle policy dell’account Google Workspace o dall’utente (access_denied). Se il tuo dominio aziendale blocca app non verificate, usa "Collega Cartella Google Drive Desktop / OneDrive" qui sotto.'
          );
        }
        if (msg === 'popup_failed_to_open') {
          throw new Error(
            'Popup bloccato dal browser: consenti i popup per questo sito e riprova.'
          );
        }
        if (msg === 'popup_closed') {
          // On localhost/Edge --app=, check Firebase fallback only if GIS was unavailable;
          // if GIS opened and closed immediately, let user know or try Firebase fallback if origin blocked.
          console.warn('GIS Drive popup closed, trying Firebase Auth fallback:', msg);
        } else {
          console.warn('GIS Drive flow fallback to Firebase popup:', msg);
        }
      }
    }

    const secondaryAppName = 'omniadesk-drive-connector';
    const secondaryApp =
      getApps().find((a) => a.name === secondaryAppName) ||
      initializeApp(firebaseConfig, secondaryAppName);
    const secondaryAuth = getAuth(secondaryApp);
    await setPersistence(secondaryAuth, inMemoryPersistence).catch(() => {});

    const driveProvider = new GoogleAuthProvider();
    driveProvider.addScope(DRIVE_FILE_SCOPE);
    driveProvider.setCustomParameters({
      prompt: 'select_account consent',
      ...(loginHint ? { login_hint: loginHint } : {}),
    });

    const result = await signInWithPopup(secondaryAuth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    const email = result.user.email;
    const displayName = result.user.displayName || undefined;

    await signOut(secondaryAuth).catch(() => {});

    if (!accessToken || !email) {
      throw new Error(
        'Token Google Drive non rilasciato da Google. Riprova spuntando il permesso "Google Drive" nella schermata di consenso.'
      );
    }

    setDriveAccessTokenInMemory(email, accessToken);
    return { email, displayName, accessToken };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error(
        'La finestra di accesso Google Drive si è chiusa prima di completare l’autorizzazione. Possibili cause: (1) l’account aziendale Google Workspace blocca app esterne non verificate, oppure (2) la modalità finestra "--app=" di Edge/Chrome isola i popup. Puoi collegare il Drive aziendale istantaneamente tramite "Google Drive per Desktop" usando il pulsante verde acqua qui sotto.'
      );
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
        `Dominio "${host}" non autorizzato in Firebase Authentication (auth/unauthorized-domain). Aggiungi "${host}" nei Domini Autorizzati della Console Firebase oppure usa "Collega Cartella Google Drive Desktop / OneDrive" qui sotto.`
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
