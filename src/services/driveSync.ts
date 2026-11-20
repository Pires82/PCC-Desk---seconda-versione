import { Order, DriveSyncTarget } from '../types';
import { buildOrdersXLSXBuffer } from '../utils/xlsxExport';
import { getDriveAccessTokenFromMemory } from '../firebase';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Tracks explicit in-session user confirmations before overwriting existing Drive files
const confirmedOverwriteTargetIds = new Set<string>();

export function markTargetOverwriteConfirmed(targetId: string): void {
  confirmedOverwriteTargetIds.add(targetId);
}

export function isTargetOverwriteConfirmed(targetId: string): boolean {
  return confirmedOverwriteTargetIds.has(targetId);
}

/**
 * Builds a multipart/related payload for Google Drive v3 file upload/update.
 */
function buildDriveMultipartBody(
  metadata: Record<string, unknown>,
  fileBuffer: ArrayBuffer
): { boundary: string; body: Blob } {
  const boundary = `-------omniadesk_boundary_${Date.now()}`;
  const metaPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${XLSX_MIME}\r\n\r\n`;
  const closePart = `\r\n--${boundary}--`;

  const body = new Blob([metaPart, fileBuffer, closePart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  return { boundary, body };
}

/**
 * Uploads a new Excel workbook or updates an existing workbook on a specific Google Drive account.
 */
export async function syncWorkbookToGoogleDriveAccount(params: {
  target: DriveSyncTarget;
  orders: Order[];
  currentYear: number;
}): Promise<{ fileId: string; syncedAt: string }> {
  const { target, orders, currentYear } = params;
  const accessToken = getDriveAccessTokenFromMemory(target.email);
  if (!accessToken) {
    throw new Error(`Sessione Google Drive scaduta per ${target.email}. Riconnetti l'utenza.`);
  }

  const buffer = await buildOrdersXLSXBuffer(orders, currentYear, { multiTabByQuarter: true });
  const metadata = {
    name: target.fileName || `PCCDesk_Lavorazioni_${currentYear}.xlsx`,
    mimeType: XLSX_MIME,
  };
  const { boundary, body } = buildDriveMultipartBody(metadata, buffer);

  // If fileId exists, update existing file (PATCH); otherwise create new (POST)
  const isUpdate = Boolean(target.fileId);
  const url = isUpdate
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(target.fileId!)}?uploadType=multipart`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;

  let res = await fetch(url, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  // If fileId was deleted manually on Drive (404), recreate cleanly
  if (isUpdate && res.status === 404) {
    res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401) {
      throw new Error(`Autorizzazione scaduta per ${target.email}. Clicca Riconnetti.`);
    }
    throw new Error(`Errore Google Drive (${res.status}): ${errText || res.statusText}`);
  }

  const json = (await res.json()) as { id?: string };
  const nowStr = new Date().toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return {
    fileId: json.id || target.fileId || '',
    syncedAt: `${new Date().toLocaleDateString('it-IT')} ${nowStr}`,
  };
}

// Local / Cross-Platform Synced Folder Handle (OneDrive, Dropbox, Google Drive Desktop, SharePoint, PC)
export interface LocalFileSyncHandle {
  fileName: string;
  handle: FileSystemFileHandle;
  lastSyncedAt?: string;
}

export function isFileSystemSyncSupported(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

export async function pickLocalPlatformExcelFile(suggestedName: string): Promise<LocalFileSyncHandle> {
  const win = window as unknown as {
    showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>;
  };
  if (!win.showSaveFilePicker) {
    throw new Error(
      'Il browser attuale non supporta la scrittura diretta su cartella locale/OneDrive. Usa Chrome o Edge desktop, oppure usa il salvataggio su Google Drive.'
    );
  }
  const handle = await win.showSaveFilePicker({
    suggestedName,
    types: [
      {
        description: 'Cartella di lavoro Excel (.xlsx)',
        accept: {
          [XLSX_MIME]: ['.xlsx'],
        },
      },
    ],
  });
  return {
    fileName: handle.name || suggestedName,
    handle,
  };
}

export async function writeWorkbookToLocalHandle(
  handle: FileSystemFileHandle,
  orders: Order[],
  currentYear: number
): Promise<string> {
  const buffer = await buildOrdersXLSXBuffer(orders, currentYear, { multiTabByQuarter: true });
  const writable = await handle.createWritable();
  await writable.write(buffer);
  await writable.close();
  const nowStr = new Date().toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return `${new Date().toLocaleDateString('it-IT')} ${nowStr}`;
}
