import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
  Order,
  Trimestre,
  SpidProvider,
  SPID_PROVIDERS,
  ReferenteItem,
  TelefonoItem,
  MaterialeDettaglio,
  StatoRigaEvidenziazione,
  OrderStatus,
} from '../types';
import { cleanComuneName, calcolaArretratiOrdine } from './emailRenderer';
import { createCleanMaterial, getMaterialCellStatus, checkServiceCoversYear } from './rolloverEngine';
import { formatNowIT } from './diaryTracker';

export type ImportTargetField =
  | 'ignore'
  | 'comune'
  | 'servizioScadenze'
  | 'trasmessoScadenze'
  | 'utente'
  | 'password'
  | 'materiale'
  | 'referente'
  | 'email'
  | 'numero'
  | 'mailAttivazione'
  | 'fattoSecondoStep'
  | 'note'
  | 'report'
  | 'finito'
  | 'fatturabile'
  | 'gestionale';

export const IMPORT_FIELD_LABELS: Record<ImportTargetField, string> = {
  ignore: '-- Ignora colonna --',
  comune: 'Comune + Anni',
  servizioScadenze: 'Servizio scadenze (Sì/No)',
  trasmessoScadenze: 'Trasmesso scadenze - 2 step (Sì/No)',
  utente: 'Utente / SPID',
  password: 'Password',
  materiale: 'Materiale (es. Chiuso)',
  referente: 'Referente',
  email: 'Email',
  numero: 'Numero telefono',
  mailAttivazione: 'Mail di attivazione',
  fattoSecondoStep: 'Fatto step precedente',
  note: 'Note',
  report: 'Report (Data)',
  finito: 'Finito (Sì/No)',
  fatturabile: 'Fatturabile / Fattura',
  gestionale: 'Gestionale',
};

export interface RawCellData {
  text: string;
  fillArgb?: string;
}

export interface ParsedSheetData {
  name: string;
  rows: RawCellData[][];
  maxCols: number;
}

export interface DetectedColumn {
  colIndex: number; // 0-based (0 = A, 6 = G, ...)
  colLetter: string;
  headerText: string;
  field: ImportTargetField;
  ignoredAsColG?: boolean;
}

export interface ParsedImportRow {
  rowNumber: number; // 1-based Excel row number
  order: Order;
  isUpdateMatch: boolean;
  existingOrderId?: string;
  badges: string[];
  rawRowPreview: string;
}

export function indexToColLetter(idx: number): string {
  let n = idx + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function normalizeHeader(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDateObjIT(d: Date, includeTime = false): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  if (includeTime) {
    const hh = d.getUTCHours();
    const min = d.getUTCMinutes();
    if (hh !== 0 || min !== 0) {
      return `${dd}/${mm}/${yyyy} ${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  }
  return `${dd}/${mm}/${yyyy}`;
}

function extractExcelJSCellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';

  if (val instanceof Date) {
    return formatDateObjIT(val, true);
  }

  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text || '').join('').trim();
    }
    if ('hyperlink' in val || 'text' in val) {
      const t = (val as { text?: unknown; hyperlink?: string }).text;
      if (t !== undefined && t !== null) {
        if (typeof t === 'object' && 'richText' in (t as Record<string, unknown>)) {
          const rt = (t as { richText: Array<{ text?: string }> }).richText;
          return rt.map((p) => p.text || '').join('').trim();
        }
        return String(t).trim();
      }
      return String((val as { hyperlink?: string }).hyperlink || '').trim();
    }
    if ('result' in val) {
      const res = (val as { result?: unknown }).result;
      if (res instanceof Date) return formatDateObjIT(res, true);
      if (res !== undefined && res !== null) return String(res).trim();
      return '';
    }
    if ('error' in val) {
      return '';
    }
  }

  if (typeof val === 'number') {
    // Check if cell number format looks like a date
    const fmt = (cell.numFmt || '').toLowerCase();
    if (val > 20000 && val < 80000 && (fmt.includes('d') || fmt.includes('m') || fmt.includes('y'))) {
      const utcDays = Math.floor(val - 25569);
      const d = new Date(utcDays * 86400 * 1000);
      return formatDateObjIT(d, false);
    }
    return String(val).trim();
  }

  if (typeof val === 'boolean') {
    return val ? 'SI' : 'NO';
  }

  return String(val).trim();
}

function extractExcelJSCellFillArgb(cell: ExcelJS.Cell): string | undefined {
  const fill = cell.fill;
  if (!fill || fill.type !== 'pattern') return undefined;
  const fg = fill.fgColor as { argb?: string; theme?: number; tint?: number } | undefined;
  if (!fg) return undefined;
  if (fg.argb && fg.argb.length >= 6) {
    return fg.argb.toUpperCase();
  }
  return undefined;
}

/**
 * Reads an uploaded .xlsx, .xls, or .csv file into structured sheets with cell text & fill color.
 */
export async function inspectSpreadsheetFile(file: File): Promise<ParsedSheetData[]> {
  const lower = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (lower.endsWith('.xlsx')) {
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const sheets: ParsedSheetData[] = [];

      wb.eachSheet((ws) => {
        const rows: RawCellData[][] = [];
        let maxCols = 0;
        const rowCount = ws.actualRowCount || ws.rowCount;
        const colCount = ws.actualColumnCount || ws.columnCount || 20;

        for (let r = 1; r <= rowCount; r++) {
          const excelRow = ws.getRow(r);
          const rowCells: RawCellData[] = [];
          let rowHasAny = false;
          for (let c = 1; c <= colCount; c++) {
            const cell = excelRow.getCell(c);
            const text = extractExcelJSCellText(cell);
            const fillArgb = extractExcelJSCellFillArgb(cell);
            if (text !== '') rowHasAny = true;
            rowCells.push({ text, fillArgb });
          }
          if (rowHasAny || r <= 3) {
            maxCols = Math.max(maxCols, rowCells.length);
            rows.push(rowCells);
          }
        }

        // Trim trailing completely empty columns
        let actualMaxCol = 0;
        rows.forEach((row) => {
          for (let i = row.length - 1; i >= 0; i--) {
            if (row[i].text.trim() !== '') {
              actualMaxCol = Math.max(actualMaxCol, i + 1);
              break;
            }
          }
        });

        const trimmedRows = rows.map((row) => row.slice(0, Math.max(actualMaxCol, 1)));
        if (trimmedRows.length > 0 && actualMaxCol > 0) {
          sheets.push({
            name: ws.name,
            rows: trimmedRows,
            maxCols: actualMaxCol,
          });
        }
      });

      if (sheets.length > 0) return sheets;
    } catch (e) {
      console.warn('ExcelJS load fallback to SheetJS:', e);
    }
  }

  // Fallback for .xls, .csv, or non-standard .xlsx via SheetJS
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheets: ParsedSheetData[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
    if (!aoa || aoa.length === 0) continue;

    let maxCols = 0;
    const rows: RawCellData[][] = aoa
      .map((arr) => {
        const line = (arr || []).map((v) => ({
          text: v === null || v === undefined ? '' : String(v).trim(),
        }));
        maxCols = Math.max(maxCols, line.length);
        return line;
      })
      .filter((r) => r.some((c) => c.text !== ''));

    if (rows.length > 0) {
      sheets.push({
        name,
        rows: rows.map((r) => {
          while (r.length < maxCols) r.push({ text: '' });
          return r;
        }),
        maxCols,
      });
    }
  }
  return sheets;
}

export function findHeaderRowIndex(rows: RawCellData[][]): number {
  const limit = Math.min(rows.length, 6);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    let score = 0;
    for (const cell of rows[i]) {
      const h = normalizeHeader(cell.text);
      if (!h) continue;
      if (h === 'comune' || h.includes('comune') || h === 'ente') score += 5;
      if (h.includes('scadenze')) score += 2;
      if (h === 'utente' || h.includes('utente')) score += 2;
      if (h === 'password') score += 2;
      if (h === 'materiale') score += 2;
      if (h === 'referente') score += 2;
      if (h === 'email') score += 2;
      if (h === 'report') score += 2;
      if (h === 'finito') score += 2;
      if (h === 'gestionale') score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function matchHeaderToField(header: string): ImportTargetField {
  const h = normalizeHeader(header);
  if (!h) return 'ignore';

  if (h === 'comune' || h === 'ente' || h === 'nome comune' || h === 'ente / comune') return 'comune';
  if (h.includes('trasmesso') || (h.includes('scadenze') && h.includes('step'))) return 'trasmessoScadenze';
  if (h.includes('servizio scadenze') || h === 'scadenze') return 'servizioScadenze';
  if (h.includes('attivazione') || h.includes('mail di attivazione')) return 'mailAttivazione';
  if (h.includes('fatto secondo step') || h.includes('fatto step') || h.includes('step precedente')) return 'fattoSecondoStep';
  if (h === 'utente' || h === 'nome utente' || h === 'username' || h === 'user') return 'utente';
  if (h === 'password' || h === 'pwd' || h === 'pass') return 'password';
  if (h === 'materiale' || h === 'stato materiale') return 'materiale';
  if (h === 'referente' || h === 'referenti' || h === 'contatto') return 'referente';
  if (h === 'email' || h === 'emails' || h === 'e-mail' || h === 'mail' || h === 'pec') return 'email';
  if (h === 'numero' || h === 'numeri' || h === 'telefono' || h === 'telefoni' || h === 'tel') return 'numero';
  if (h === 'note' || h === 'nota' || h === 'annotazioni') return 'note';
  if (h === 'report' || h === 'data report') return 'report';
  if (h === 'finito') return 'finito';
  if (h.includes('fatturabil') || h.includes('fatturazion') || h === 'fattura' || h === 'data fattura') return 'fatturabile';
  if (h === 'gestionale' || h.includes('software')) return 'gestionale';
  if (h === 'dati' || h.includes('ho i dati')) return 'ignore';

  return 'ignore';
}

export function detectColumnsFromSheet(
  sheet: ParsedSheetData,
  headerRowIdx: number,
  ignoreColumnG: boolean
): DetectedColumn[] {
  const headerRow = sheet.rows[headerRowIdx] || [];
  const cols: DetectedColumn[] = [];

  for (let i = 0; i < sheet.maxCols; i++) {
    const colLetter = indexToColLetter(i);
    const headerText = headerRow[i]?.text || '';
    const isColG = i === 6; // 0-based index 6 is Excel Column G

    if (isColG && ignoreColumnG) {
      cols.push({
        colIndex: i,
        colLetter,
        headerText,
        field: 'ignore',
        ignoredAsColG: true,
      });
      continue;
    }

    const field = matchHeaderToField(headerText);
    cols.push({
      colIndex: i,
      colLetter,
      headerText,
      field,
      ignoredAsColG: false,
    });
  }

  return cols;
}

function parseYesNo(raw: string, fallback: 'Sì' | 'No' = 'No'): 'Sì' | 'No' {
  const v = normalizeHeader(raw);
  if (!v) return fallback;
  if (['si', 's', 'yes', 'y', 'true', '1', 'x', 'fatto', 'ok'].includes(v)) return 'Sì';
  if (['no', 'n', 'false', '0'].includes(v)) return 'No';
  return fallback;
}

function parseComuneAndYears(
  raw: string,
  targetYear: number,
  scadenzeAcq: 'Sì' | 'No'
): { nomeComune: string; anniAllineare: string; anniScadenze: string } {
  const trimmed = (raw || '').trim();
  const parenGroups = [...trimmed.matchAll(/\(([^)]+)\)/g)].map((m) => m[1].trim());
  const baseNameRaw = trimmed.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const nomeComune = cleanComuneName(baseNameRaw || trimmed);

  let anniAllineare = '';
  let anniScadenze = '';

  for (const grp of parenGroups) {
    const lower = grp.toLowerCase();
    const normRange = grp
      .replace(/scadenz[ea]/gi, '')
      .replace(/\s*-\s*/g, ' - ')
      .replace(/\s+/g, ' ')
      .trim();

    if (lower.includes('scadenz')) {
      const matchYears = normRange.match(/(\d{4}(?:\s*-\s*\d{4})?)/);
      anniScadenze = matchYears ? matchYears[1].replace(/\s*-\s*/, ' - ') : normRange || String(targetYear);
    } else if (!anniAllineare) {
      const matchYears = normRange.match(/(\d{4}(?:\s*-\s*\d{4})?)/);
      anniAllineare = matchYears ? matchYears[1].replace(/\s*-\s*/, ' - ') : normRange;
    }
  }

  if (!anniAllineare) {
    anniAllineare = String(targetYear);
  }

  if (!anniScadenze) {
    anniScadenze = scadenzeAcq === 'Sì' ? anniAllineare : 'Non acquistato';
  }

  return { nomeComune, anniAllineare, anniScadenze };
}

function detectSpidProvider(text: string): SpidProvider {
  const lower = text.toLowerCase();
  if (lower.includes('poste')) return 'Poste Italiane';
  if (lower.includes('infocert')) return 'InfoCert';
  if (lower.includes('aruba')) return 'Aruba ID';
  if (lower.includes('namirial')) return 'Namirial';
  if (lower.includes('register') || lower.includes('spiditalia')) return 'Register.it / SpidItalia';
  if (lower.includes('sielte')) return 'Sielte';
  if (lower.includes('intesa')) return 'Intesa';
  if (lower.includes('tim')) return 'TIM';
  if (lower.includes('lepida')) return 'Lepida';
  const found = SPID_PROVIDERS.find((p) => lower.includes(p.toLowerCase()));
  return found || 'Altro';
}

function parseUtenteCredentials(rawUser: string, rawPass: string): Order['credenziali'] {
  const cleanUser = (rawUser || '').trim();
  const cleanPass = (rawPass || '').trim();

  if (!cleanUser) {
    return {
      tipo: 'MEF',
      nomeUtente: '',
      password: cleanPass,
    };
  }

  const lines = cleanUser
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLineLower = (lines[0] || '').toLowerCase();

  if (firstLineLower.includes('spid') || cleanUser.toLowerCase().startsWith('spid')) {
    const provider = detectSpidProvider(lines[0] || cleanUser);
    let actualUsername = '';
    if (lines.length >= 2) {
      actualUsername = lines.slice(1).join(' ').trim();
    } else {
      const colonIdx = cleanUser.indexOf(':');
      if (colonIdx >= 0) {
        actualUsername = cleanUser.slice(colonIdx + 1).trim();
      } else {
        actualUsername = cleanUser.replace(/spid\s*\w*/i, '').trim();
      }
    }
    return {
      tipo: 'SPID',
      spidProvider: provider,
      nomeUtente: actualUsername,
      password: cleanPass,
    };
  }

  return {
    tipo: 'MEF',
    nomeUtente: lines.join(' ').trim(),
    password: cleanPass,
  };
}

function parseMaterialeCell(raw: string): MaterialeDettaglio {
  const clean = (raw || '').trim();
  if (!clean || clean === '-') {
    return createCleanMaterial();
  }

  const lower = clean.toLowerCase();
  if (
    lower === 'chiuso' ||
    lower === 'completo' ||
    lower === 'ok' ||
    lower === 'si' ||
    lower === 'sì' ||
    lower.includes('tutto ricevuto')
  ) {
    return {
      nonPagate: 'Sì',
      flusso003: 'Sì',
      passwordRicevuta: 'Sì',
      exportRicevuto: 'Sì',
    };
  }

  if (lower === 'mancante' || lower === 'no' || lower === 'incompleto') {
    return {
      nonPagate: 'No',
      flusso003: 'No',
      passwordRicevuta: 'No',
      exportRicevuto: 'No',
    };
  }

  // Try structured multi-line / labeled values (e.g. "Non pagate: Sì | 003: Fare senza")
  const mat = createCleanMaterial();
  let matchedStructured = false;
  const lines = clean.split(/[\r\n|;]+/);
  for (const line of lines) {
    const l = line.toLowerCase();
    const valYesNo = l.includes('fare senza')
      ? ('Fare senza' as const)
      : l.includes('si') || l.includes('sì')
      ? ('Sì' as const)
      : l.includes('no')
      ? ('No' as const)
      : undefined;

    if (l.includes('non pagate') || l.includes('non_pagate')) {
      if (valYesNo) mat.nonPagate = valYesNo;
      matchedStructured = true;
    } else if (l.includes('003')) {
      if (valYesNo) mat.flusso003 = valYesNo;
      matchedStructured = true;
    } else if (l.includes('password')) {
      if (valYesNo === 'Sì' || valYesNo === 'No') mat.passwordRicevuta = valYesNo;
      matchedStructured = true;
    } else if (l.includes('export')) {
      if (l.includes('elaborazione')) {
        mat.exportRicevuto = 'In elaborazione';
        const dMatch = l.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
        if (dMatch) mat.exportData = dMatch[1];
      } else if (valYesNo === 'Sì' || valYesNo === 'No') {
        mat.exportRicevuto = valYesNo;
      }
      matchedStructured = true;
    }
  }

  if (matchedStructured) return mat;

  // Fallback for "chiuso" contained in text
  if (lower.includes('chiuso') || lower.includes('complet')) {
    return {
      nonPagate: 'Sì',
      flusso003: 'Sì',
      passwordRicevuta: 'Sì',
      exportRicevuto: 'Sì',
    };
  }

  return createCleanMaterial();
}

function parseReferentiCell(raw: string): ReferenteItem[] {
  const clean = (raw || '').trim();
  if (!clean || clean === '-') return [];
  return clean
    .split(/[\r\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((entry, idx) => {
      const roleMatch = entry.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      if (roleMatch) {
        return {
          id: `REF_IMP_${Date.now()}_${idx}`,
          nome: roleMatch[1].trim(),
          ruolo: roleMatch[2].trim(),
        };
      }
      return {
        id: `REF_IMP_${Date.now()}_${idx}`,
        nome: entry,
      };
    });
}

function parseEmailsCell(raw: string): string[] {
  const clean = (raw || '').trim();
  if (!clean || clean === '-') return [];
  const tokens = clean
    .split(/[\r\n;,|\s]+/)
    .map((t) => t.trim().replace(/^mailto:/i, ''))
    .filter((t) => t.includes('@') && t.includes('.'));
  return Array.from(new Set(tokens)).slice(0, 30);
}

function parseTelefoniCell(raw: string): TelefonoItem[] {
  const clean = (raw || '').trim();
  if (!clean || clean === '-') return [];
  return clean
    .split(/[\r\n;|]+/)
    .map((s) => s.trim())
    .filter((s) => s && s !== '-')
    .slice(0, 20)
    .map((entry, idx) => {
      const parenMatch = entry.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      if (parenMatch) {
        return {
          id: `TEL_IMP_${Date.now()}_${idx}`,
          numero: parenMatch[1].trim(),
          intestatario: parenMatch[2].trim(),
        };
      }
      return {
        id: `TEL_IMP_${Date.now()}_${idx}`,
        numero: entry,
      };
    });
}

function parseDateText(raw: string): string | undefined {
  const clean = (raw || '').trim();
  if (!clean || clean === '-' || clean.toLowerCase() === 'n.d.') return undefined;
  return clean;
}

function classifyFillArgb(argb?: string): 'green' | 'blue' | 'red' | 'neutral' {
  if (!argb) return 'neutral';
  const hex = argb.length === 8 ? argb.slice(2) : argb;
  if (hex.length !== 6) return 'neutral';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  // White / near-white / gray
  if (Math.abs(r - g) < 12 && Math.abs(g - b) < 12 && Math.abs(r - b) < 12) {
    return 'neutral';
  }
  if (g >= r + 12 && g >= b + 10) return 'green';
  if (b >= r + 18 && b >= g + 8) return 'blue';
  if (r >= g + 22 && r >= b + 18) return 'red';
  return 'neutral';
}

export function buildOrdersFromMappedRows(params: {
  sheet: ParsedSheetData;
  headerRowIdx: number;
  columns: DetectedColumn[];
  targetYear: number;
  targetQuarter: Trimestre;
  existingOrders: Order[];
}): ParsedImportRow[] {
  const { sheet, headerRowIdx, columns, targetYear, targetQuarter, existingOrders } = params;
  const stamp = formatNowIT();
  const results: ParsedImportRow[] = [];

  const getVal = (row: RawCellData[], field: ImportTargetField): string => {
    const col = columns.find((c) => c.field === field);
    if (!col) return '';
    return row[col.colIndex]?.text || '';
  };

  const getFill = (row: RawCellData[], field: ImportTargetField): string | undefined => {
    const col = columns.find((c) => c.field === field);
    if (!col) return undefined;
    return row[col.colIndex]?.fillArgb;
  };

  const todayISO = new Date().toISOString().split('T')[0];

  for (let r = headerRowIdx + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r];
    const rawComune = getVal(row, 'comune');
    if (!rawComune.trim()) continue;

    // Skip repeated header or summary rows if any
    const normComune = normalizeHeader(rawComune);
    if (normComune === 'comune' || normComune === 'totale' || normComune === 'totale complessivo') {
      continue;
    }

    const scadAcq = parseYesNo(getVal(row, 'servizioScadenze'), 'No');
    const scadComp = parseYesNo(getVal(row, 'trasmessoScadenze'), 'No');
    const { nomeComune, anniAllineare, anniScadenze } = parseComuneAndYears(
      rawComune,
      targetYear,
      scadAcq
    );

    const credenziali = parseUtenteCredentials(getVal(row, 'utente'), getVal(row, 'password'));
    const materiale = parseMaterialeCell(getVal(row, 'materiale'));
    const referenti = parseReferentiCell(getVal(row, 'referente'));
    const emails = parseEmailsCell(getVal(row, 'email'));
    const telefoni = parseTelefoniCell(getVal(row, 'numero'));

    const dataOraAttivazione = parseDateText(getVal(row, 'mailAttivazione'));
    const fattoStepPrecedente = parseYesNo(getVal(row, 'fattoSecondoStep'), 'No');
    let note = getVal(row, 'note').trim();
    const dataOraReport = parseDateText(getVal(row, 'report'));
    const finito = parseYesNo(getVal(row, 'finito'), 'No');

    const rawFatturabile = getVal(row, 'fatturabile').trim();
    let dataFattura: string | undefined;
    if (rawFatturabile) {
      if (/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(rawFatturabile)) {
        dataFattura = rawFatturabile;
      } else if (normalizeHeader(rawFatturabile) === 'no') {
        note = note ? `${note}\nFatturabile: No` : 'Fatturabile: No';
      }
    }

    const gestionale = getVal(row, 'gestionale').trim() || undefined;

    // Arretrati detection
    const arrCheck = calcolaArretratiOrdine({ anniAllineare, annoCompetenza: targetYear }, targetYear);

    // Row color / status detection from Comune cell (or Utente/Password cell)
    const rowColor = classifyFillArgb(getFill(row, 'comune') || getFill(row, 'utente'));
    let rigaStato: StatoRigaEvidenziazione = 'InCorso';
    let rigaCompletata = false;
    let rigaAnnullata = false;
    let rigaInAttesaOrdine = false;
    let stato: OrderStatus = 'In attesa materiale';

    const matStatus = getMaterialCellStatus(materiale);

    if (rowColor === 'red') {
      rigaStato = 'Annullato';
      rigaAnnullata = true;
      stato = 'Annullato';
    } else if (rowColor === 'blue') {
      rigaStato = 'InAttesaOrdine';
      rigaInAttesaOrdine = true;
      stato = 'In attesa ordine';
    } else if (rowColor === 'green' && finito === 'Sì') {
      rigaStato = 'Completato';
      rigaCompletata = true;
      stato = 'Completato';
    } else if (rowColor === 'green') {
      rigaStato = 'InLavorazione';
      stato = 'In lavorazione';
    } else if (finito === 'Sì') {
      rigaStato = 'Completato';
      rigaCompletata = true;
      stato = 'Completato';
    } else if (dataOraAttivazione) {
      stato = 'Servizio attivo';
    } else if (matStatus === 'verde') {
      stato = 'Materiale ricevuto';
    }

    // Check existing match by Comune + Year + Quarter
    const existingMatch = existingOrders.find(
      (o) =>
        cleanComuneName(o.nomeComune).toLowerCase() === nomeComune.toLowerCase() &&
        o.annoCompetenza === targetYear &&
        o.trimestre === targetQuarter
    );

    const newId =
      existingMatch?.id ||
      `ORD-${targetYear}-${targetQuarter.slice(0, 2)}-IMP-${results.length + 1}-${Date.now().toString().slice(-4)}`;

    const order: Order = {
      id: newId,
      nomeComune,
      anniAllineare,
      anniScadenze,
      annoCompetenza: targetYear,
      trimestre: targetQuarter,
      servizioScadenze: {
        acquistato: scadAcq === 'Sì' || checkServiceCoversYear(anniScadenze, targetYear) ? 'Sì' : 'No',
        completato: scadComp,
      },
      altriServizi: existingMatch?.altriServizi || [],
      costiServizi: existingMatch?.costiServizi,
      credenziali,
      referenti,
      emails,
      telefoni,
      materiale,
      dataOraInizioLavorazione: existingMatch?.dataOraInizioLavorazione || dataOraAttivazione,
      dataOraAttivazione,
      fattoStepPrecedente,
      dataOraReport,
      dataFattura: dataFattura || existingMatch?.dataFattura,
      haArretrati: arrCheck.haArretrati,
      arretratiFatturati: existingMatch?.arretratiFatturati || false,
      anniArretrati: arrCheck.anniArretrati,
      finito,
      gestionale,
      note: note || undefined,
      rigaStato,
      rigaCompletata,
      rigaAnnullata,
      rigaInAttesaOrdine,
      dataInserimento: existingMatch?.dataInserimento || todayISO,
      stato,
      storicoModifiche: [
        {
          id: `DRY-IMP-${Date.now()}-${results.length}`,
          dataOra: stamp.dataOra,
          isoTs: stamp.isoTs,
          tipo: existingMatch ? ('modifica' as const) : ('creazione' as const),
          titolo: existingMatch ? 'Aggiornato da Importazione Excel' : 'Importato da Excel',
          dettaglio: `Importazione massiva riga ${r + 1} (${sheet.name}) il ${stamp.dataOra}. Credenziali: ${credenziali.tipo}${credenziali.spidProvider ? ` (${credenziali.spidProvider})` : ''}, Materiale: ${matStatus === 'verde' ? 'Completo' : matStatus === 'giallo' ? 'Mancante' : 'Vuoto'}.`,
        },
        ...(existingMatch?.storicoModifiche || []),
      ].slice(0, 150),
    };

    const badges: string[] = [];
    if (credenziali.tipo === 'SPID') {
      badges.push(`SPID ${credenziali.spidProvider || ''}`.trim());
    } else {
      badges.push('MEF');
    }
    if (arrCheck.haArretrati) badges.push(`Arretrati ${arrCheck.anniArretrati}`);
    if (order.servizioScadenze.acquistato === 'Sì') badges.push('Scadenze Sì');
    if (rowColor === 'green') badges.push('Riga Verde');
    else if (rowColor === 'blue') badges.push('Riga Blu');
    else if (rowColor === 'red') badges.push('Riga Rossa');

    results.push({
      rowNumber: r + 1,
      order,
      isUpdateMatch: Boolean(existingMatch),
      existingOrderId: existingMatch?.id,
      badges,
      rawRowPreview: rawComune,
    });
  }

  return results;
}
