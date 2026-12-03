import {
  Order,
  EmailTemplate,
  AutomationRule,
  PlaceholderDefinition,
  SecurityConfig,
} from '../types';
import {
  generatePythonAppCode,
  generateExeBuilderBat,
  generateBatRunner,
  generateRequirementsTxt,
  generateReadmeTxt,
} from './pythonScriptGenerator';
import { createZipBlob, ZipEntryInput } from './zipBuilder';
import { triggerFileDownload } from './storage';
import { loadCustomFirebaseConfig } from '../firebase';
import { getPreferredCloudAppUrl } from './security';

export interface LocalWindowsPackOptions {
  orders?: Order[];
  templates?: EmailTemplate[];
  rules?: AutomationRule[];
  placeholders?: PlaceholderDefinition[];
  outlookSenderEmail: string;
  currentYear?: number;
  currentQuarter?: string;
  testMode?: boolean;
  testRecipientEmail?: string;
  appUrl?: string;
  includeLocalWebApp?: boolean;
  fileName?: string;
  securityConfig?: SecurityConfig;
}

export interface LocalWindowsPackResult {
  fileName: string;
  webappIncluded: boolean;
  webappFilesCount: number;
}

interface RemoteBundleResponse {
  ok?: boolean;
  files?: Array<{ path: string; base64: string }>;
  error?: string;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function downloadLocalWindowsPack(
  opts: LocalWindowsPackOptions
): Promise<LocalWindowsPackResult> {
  const preferLocalPrimary = opts.includeLocalWebApp !== false;
  const sender = opts.outlookSenderEmail.trim();
  const effectiveTestRecipient = (opts.testRecipientEmail || sender).trim();

  let webappEntries: ZipEntryInput[] = [];
  let webappIncluded = false;

  // Always bundle the built local webapp so PCCDesk_Outlook.exe never shows a 404 page
  // even if the Cloud URL hasn't been published/shared yet or the PC is offline.
  try {
    const res = await fetch('/api/local-webapp-bundle', { method: 'GET' });
    if (res.ok) {
      const json = (await res.json()) as RemoteBundleResponse;
      if (json.ok && Array.isArray(json.files) && json.files.length > 0) {
        webappEntries = json.files.map((f) => ({
          name: f.path,
          content: base64ToUint8Array(f.base64),
        }));
        webappIncluded = true;
      }
    }
  } catch {
    webappIncluded = false;
  }

  const effectiveAppUrl = preferLocalPrimary
    ? webappIncluded
      ? 'http://localhost:5678/'
      : (opts.appUrl || '').trim()
    : (opts.appUrl || '').trim() || (webappIncluded ? 'http://localhost:5678/' : '');

  const orders = opts.orders ?? [];
  const templates = opts.templates ?? [];
  const rules = opts.rules ?? [];
  const placeholders = opts.placeholders ?? [];

  const pythonCode = generatePythonAppCode(
    orders,
    templates,
    rules,
    sender,
    placeholders,
    {
      currentYear: opts.currentYear,
      currentQuarter: opts.currentQuarter,
      testMode: Boolean(opts.testMode),
      testRecipientEmail: effectiveTestRecipient,
      appUrl: effectiveAppUrl,
    }
  );
  const exeBuilderCode = generateExeBuilderBat();
  const batCode = generateBatRunner();
  const reqCode = generateRequirementsTxt();
  const readmeCode = generateReadmeTxt();
  const dataJson = JSON.stringify(
    {
      orders,
      templates,
      rules,
      placeholders,
      activeYear: opts.currentYear ?? null,
      activeQuarter: opts.currentQuarter ?? null,
      webAppUrl: effectiveAppUrl,
      fallbackLocalUrl: webappIncluded ? 'http://localhost:5678/' : '',
      cloudWebAppUrl: getPreferredCloudAppUrl(),
      customFirebaseConfig: loadCustomFirebaseConfig() || null,
      outlookPaired: false,
      outlookSenderEmail: sender,
      autoStartWindows: true,
      testMode: Boolean(opts.testMode),
      testRecipientEmail: effectiveTestRecipient,
      securityConfig: opts.securityConfig ?? null,
      dispatchedKeys: [],
    },
    null,
    2
  );

  const entries: ZipEntryInput[] = [
    { name: 'outlook_gestionale_app.py', content: pythonCode },
    { name: 'crea_eseguibile_exe.bat', content: exeBuilderCode },
    { name: 'avvia_app_windows.bat', content: batCode },
    { name: 'requirements.txt', content: reqCode },
    { name: 'dati_gestionale.json', content: dataJson },
    { name: 'README_WINDOWS.txt', content: readmeCode },
    ...webappEntries,
  ];

  const fileName =
    opts.fileName || (webappIncluded ? 'PCCDesk_Locale_Windows.zip' : 'PCCDesk_Windows_Pack.zip');

  const zipBlob = createZipBlob(entries);
  triggerFileDownload(zipBlob, fileName, 'application/zip');

  return {
    fileName,
    webappIncluded,
    webappFilesCount: webappEntries.length,
  };
}
