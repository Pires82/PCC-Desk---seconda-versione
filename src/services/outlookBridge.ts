// Client helper per dialogare con l'App Python Windows (outlook_gestionale_app.py)
// in ascolto su http://127.0.0.1:5678 mentre Microsoft Outlook è aperto sul PC.

export const OUTLOOK_BRIDGE_URL = 'http://127.0.0.1:5678';

export interface OutlookBridgeHealth {
  ok: boolean;
  outlookAvailable: boolean;
  accounts: string[];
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
        'Impossibile contattare il Ponte Outlook PC (avvia outlook_gestionale_app.py su Windows).'
    );
  }
  return data;
}
