// Client helper per dialogare con l'App Python Windows (outlook_gestionale_app.py)
// in ascolto su http://127.0.0.1:5678 mentre Microsoft Outlook è aperto sul PC.

import { EmailAttachmentPayload } from '../types';

export const OUTLOOK_BRIDGE_URL =
  typeof window !== 'undefined' && window.location?.port === '5678'
    ? window.location.origin
    : 'http://127.0.0.1:5678';

export interface OutlookBridgeHealth {
  ok: boolean;
  outlookAvailable: boolean;
  accounts: string[];
  paired?: boolean;
  selectedSender?: string;
  webAppUrl?: string;
  localWebAppAvailable?: boolean;
  activeYear?: number | null;
  activeQuarter?: string | null;
  version?: string;
  isFrozenExe?: boolean;
  testMode?: boolean;
  ordersCount?: number;
  rulesCount?: number;
}

export interface OutlookBridgeDispatchPayload {
  to: string;
  subject: string;
  body: string;
  bodyHtml?: string;
  mode: 'display' | 'draft' | 'send';
  senderEmail?: string;
  dryRun?: boolean;
  attachments?: EmailAttachmentPayload[];
}

export async function checkOutlookBridgeHealth(): Promise<OutlookBridgeHealth | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1600);
    const res = await fetch(`${OUTLOOK_BRIDGE_URL}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      ok: Boolean(data.ok),
      outlookAvailable: Boolean(data.outlookAvailable),
      accounts: Array.isArray(data.accounts) ? data.accounts : [],
      paired: Boolean(data.paired),
      selectedSender: typeof data.selectedSender === 'string' ? data.selectedSender : '',
      webAppUrl: typeof data.webAppUrl === 'string' ? data.webAppUrl : '',
      localWebAppAvailable: Boolean(data.localWebAppAvailable),
      activeYear: typeof data.activeYear === 'number' ? data.activeYear : null,
      activeQuarter: typeof data.activeQuarter === 'string' ? data.activeQuarter : null,
      version: data.version,
      isFrozenExe: Boolean(data.isFrozenExe),
      testMode: Boolean(data.testMode),
      ordersCount: typeof data.ordersCount === 'number' ? data.ordersCount : undefined,
      rulesCount: typeof data.rulesCount === 'number' ? data.rulesCount : undefined,
    };
  } catch {
    return null;
  }
}

export async function pairOutlookBridge(payload: {
  senderEmail: string;
  webAppUrl?: string;
}): Promise<{ ok: boolean; senderEmail?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`${OUTLOOK_BRIDGE_URL}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(
        data.error || 'Impossibile collegare il connettore Outlook su 127.0.0.1:5678.'
      );
    }
    return { ok: Boolean(data.ok), senderEmail: data.senderEmail };
  } catch (err) {
    clearTimeout(timeout);
    if (err instanceof Error && err.name !== 'AbortError') {
      throw err;
    }
    throw new Error('Connettore Outlook non raggiungibile su 127.0.0.1:5678.');
  }
}

export async function dispatchViaOutlookBridge(
  payload: OutlookBridgeDispatchPayload
): Promise<{ status: string; usedAccount?: string }> {
  const res = await fetch(`${OUTLOOK_BRIDGE_URL}/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(
      data.error ||
        'Impossibile contattare il Ponte Outlook PC (avvia PCCDesk_Outlook.exe su Windows).'
    );
  }
  return data;
}

export async function clearLocalOutlookBridgeData(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${OUTLOOK_BRIDGE_URL}/clear-local-data`, {
      method: 'POST',
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return res.ok;
  } catch {
    return false;
  }
}

export interface LocalBootstrapData {
  ok: boolean;
  orders?: unknown[];
  templates?: unknown[];
  rules?: unknown[];
  placeholders?: unknown[];
  activeYear?: number | null;
  activeQuarter?: string | null;
  outlookSenderEmail?: string;
  customFirebaseConfig?: {
    projectId: string;
    apiKey: string;
    authDomain: string;
    appId: string;
    firestoreDatabaseId?: string;
    storageBucket?: string;
    messagingSenderId?: string;
  } | null;
}

export async function fetchLocalBootstrapData(): Promise<LocalBootstrapData | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`${OUTLOOK_BRIDGE_URL}/bootstrap-data`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = (await res.json()) as LocalBootstrapData;
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function saveFirebaseConfigToBridge(
  config: LocalBootstrapData['customFirebaseConfig']
): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`${OUTLOOK_BRIDGE_URL}/save-firebase-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customFirebaseConfig: config || null }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return res.ok;
  } catch {
    return false;
  }
}

