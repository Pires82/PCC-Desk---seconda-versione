import ExcelJS from 'exceljs';
import { Order, TRIMESTRI } from '../types';
import { cleanComuneName, calcolaArretratiOrdine } from './emailRenderer';
import { getMaterialCellStatus } from './rolloverEngine';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getRowState(order: Order): 'InCorso' | 'Completato' | 'InLavorazione' | 'InAttesaOrdine' | 'Annullato' {
  if (order.rigaStato) return order.rigaStato;
  if (order.rigaCompletata) return 'Completato';
  if (order.rigaAnnullata) return 'Annullato';
  if (order.rigaInAttesaOrdine) return 'InAttesaOrdine';
  return 'InCorso';
}

const ORDER_QUARTER_ORDER: Record<string, number> = {
  T1_APRILE: 1,
  T2_LUGLIO: 2,
  T3_OTTOBRE: 3,
  T4_GENNAIO: 4,
};

function getTrimestreDisplayLabel(trimestre: string): string {
  const info = TRIMESTRI.find((t) => t.id === trimestre);
  return info ? `${info.nome} (al ${info.dataFotografia})` : trimestre || '-';
}

function getQuarterTabName(trimestre: string, year: number): string {
  switch (trimestre) {
    case 'T1_APRILE':
      return `1_Trim_31-03_${year}`.slice(0, 31);
    case 'T2_LUGLIO':
      return `2_Trim_30-06_${year}`.slice(0, 31);
    case 'T3_OTTOBRE':
      return `3_Trim_30-09_${year}`.slice(0, 31);
    case 'T4_GENNAIO':
      return `4_Trim_31-12_${year}`.slice(0, 31);
    default:
      return `${trimestre}_${year}`.replace(/[\\/*?:[\]]/g, '_').slice(0, 31);
  }
}

function sortOrdersByQuarterAndComune(list: Order[]): Order[] {
  return [...list].sort((a, b) => {
    const qa = ORDER_QUARTER_ORDER[a.trimestre] || 99;
    const qb = ORDER_QUARTER_ORDER[b.trimestre] || 99;
    if (qa !== qb) return qa - qb;
    return cleanComuneName(a.nomeComune).localeCompare(cleanComuneName(b.nomeComune), 'it', {
      sensitivity: 'base',
    });
  });
}

const COL = {
  STATO: 1,
  COMUNE: 2,
  TRIMESTRE: 3,
  ALLINEAMENTO: 4,
  SCADENZE_ANNI: 5,
  SERVIZI_SPOT: 6,
  SCAD_ACQUISTATO: 7,
  SCAD_COMPLETATO: 8,
  TIPO_CRED: 9,
  NOME_UTENTE: 10,
  PASSWORD: 11,
  REFERENTI: 12,
  EMAIL: 13,
  TELEFONI: 14,
  NON_PAGATE: 15,
  FLUSSO_003: 16,
  PASSWORD_MAT: 17,
  EXPORT: 18,
  ESITO_MAT: 19,
  ATTIVAZIONE: 20,
  FATTO_STEP_PREC: 21,
  REPORT: 22,
  FATTURAZIONE: 23,
  FINITO: 24,
  GESTIONALE: 25,
  NOTE: 26,
} as const;

const CENTER_ALIGNED_COLS = new Set<number>([
  COL.STATO,
  COL.TRIMESTRE,
  COL.SCAD_ACQUISTATO,
  COL.SCAD_COMPLETATO,
  COL.NON_PAGATE,
  COL.FLUSSO_003,
  COL.PASSWORD_MAT,
  COL.EXPORT,
  COL.ESITO_MAT,
  COL.FATTO_STEP_PREC,
  COL.FINITO,
]);

export interface BuildOrdersWorkbookOptions {
  multiTabByQuarter?: boolean;
  sheetName?: string;
}

/**
 * Exports the main Orders working sheet to .xlsx preserving exact row & cell colors
 * (Verde Completato, L In Lavorazione cell, Blu W In Attesa Ordine, Rosso Annullato,
 * Materiale Verde/Giallo/Grigio, Scadenze, Attivazione, Fatto Step Prec., Fatturazione, Finito)
 * and including the Trimestre column + optional quarterly sheets for Drive/OneDrive multi-tab sync.
 */
export async function buildOrdersXLSXBuffer(
  orders: Order[],
  currentYear: number,
  options?: BuildOrdersWorkbookOptions
): Promise<ArrayBuffer> {
  const wb = await buildOrdersWorkbook(orders, currentYear, options);
  return await wb.xlsx.writeBuffer();
}

export async function exportOrdersAsColoredXLSX(
  orders: Order[],
  filename: string,
  currentYear: number,
  options?: BuildOrdersWorkbookOptions
): Promise<void> {
  const wb = await buildOrdersWorkbook(orders, currentYear, options);
  await downloadWorkbook(wb, filename);
}

function populateOrdersWorksheet(
  sheet: ExcelJS.Worksheet,
  orders: Order[],
  referenceYear: number
): void {
  const columns: Array<{ header: string; width: number }> = [
    { header: 'Stato Riga', width: 18 },            // 1
    { header: 'Ente / Comune', width: 24 },         // 2
    { header: 'Trimestre', width: 24 },             // 3
    { header: 'Allineamento', width: 16 },          // 4
    { header: 'Scadenze Anni', width: 16 },         // 5
    { header: 'Servizi Spot (850399)', width: 24 }, // 6
    { header: 'Scad. Acquistato', width: 15 },      // 7
    { header: 'Scad. Completato', width: 15 },      // 8
    { header: 'Tipo Credenziali', width: 18 },      // 9
    { header: 'Nome Utente', width: 20 },           // 10
    { header: 'Password', width: 16 },              // 11
    { header: 'Referenti', width: 24 },             // 12
    { header: 'Email', width: 28 },                 // 13
    { header: 'Telefoni', width: 22 },              // 14
    { header: 'Non Pagate', width: 12 },            // 15
    { header: '003', width: 12 },                   // 16
    { header: 'Password Mat.', width: 13 },         // 17
    { header: 'Export', width: 15 },                // 18
    { header: 'Esito Materiale', width: 16 },       // 19
    { header: 'Data/Ora Attivazione', width: 19 },  // 20
    { header: 'Fatto Step Prec.', width: 15 },      // 21
    { header: 'Report', width: 18 },                // 22
    { header: 'Fatturazione', width: 22 },          // 23
    { header: 'Finito', width: 10 },                // 24
    { header: 'Gestionale', width: 16 },            // 25
    { header: 'Note', width: 30 },                  // 26
  ];

  sheet.columns = columns.map((c) => ({ header: c.header, width: c.width }));

  // Style Header Row
  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });

  orders.forEach((order) => {
    const cleanName = cleanComuneName(order.nomeComune);
    const rowState = getRowState(order);
    const matStatus = getMaterialCellStatus(order.materiale);
    const rowYear = order.annoCompetenza || referenceYear;
    const arretratiInfo = calcolaArretratiOrdine(order, rowYear);
    const isOltrePrimoTrimestre = order.trimestre !== 'T1_APRILE';

    const statoLabel =
      rowState === 'Completato'
        ? '✓ Completato'
        : rowState === 'InLavorazione'
        ? 'L In Lavorazione'
        : rowState === 'InAttesaOrdine'
        ? 'W In attesa ordine'
        : rowState === 'Annullato'
        ? '✕ Annullato'
        : 'In corso';

    const trimestreLabel = getTrimestreDisplayLabel(order.trimestre);

    const spotStr =
      (order.altriServizi || [])
        .map((s) => `${s.nome}${s.valore ? `: ${s.valore}` : ''}`)
        .join('\n') || '-';

    const credTipo =
      order.credenziali?.tipo === 'SPID'
        ? `SPID ${order.credenziali?.spidProvider || ''}`.trim()
        : 'MEF';

    const refsStr =
      (order.referenti || [])
        .map((r) => `${r.nome}${r.ruolo ? ` (${r.ruolo})` : ''}`)
        .join('\n') || '-';

    const emailsStr = (order.emails || []).join('\n') || '-';
    const telsStr =
      (order.telefoni || [])
        .map((t) => `${t.numero}${t.intestatario ? ` (${t.intestatario})` : ''}`)
        .join('\n') || '-';

    const matLabel =
      matStatus === 'verde' ? 'COMPLETO' : matStatus === 'giallo' ? 'MANCANTE' : '-';

    let fattStr = '-';
    if (arretratiInfo.haArretrati) {
      fattStr = order.arretratiFatturati
        ? `Arretrati Fatturati (${order.dataFattura || 'Sì'})`
        : `Arretrati da fatturare${arretratiInfo.anniArretrati ? ` (${arretratiInfo.anniArretrati})` : ''}`;
    } else if (order.dataFattura) {
      fattStr = order.dataFattura;
    } else if (order.trimestre === 'T4_GENNAIO') {
      fattStr = 'Da fatturare';
    } else {
      fattStr = 'A Gennaio';
    }

    const rowValues = [
      statoLabel,
      cleanName,
      trimestreLabel,
      order.anniAllineare || '-',
      order.anniScadenze || 'Non acquistato',
      spotStr,
      order.servizioScadenze?.acquistato || 'Sì',
      order.servizioScadenze?.completato || 'No',
      credTipo,
      order.credenziali?.nomeUtente || '-',
      order.credenziali?.password || '-',
      refsStr,
      emailsStr,
      telsStr,
      order.materiale?.nonPagate || '-',
      order.materiale?.flusso003 || '-',
      order.materiale?.passwordRicevuta || '-',
      order.materiale?.exportRicevuto === 'In elaborazione' && order.materiale?.exportData
        ? `In elaborazione ${order.materiale.exportData}`
        : order.materiale?.exportRicevuto || '-',
      matLabel,
      order.dataOraAttivazione || '-',
      isOltrePrimoTrimestre ? order.fattoStepPrecedente || 'No' : 'N/A (1° Trim.)',
      order.dataOraReport || '-',
      fattStr,
      order.finito === 'Sì' ? 'Sì' : 'No',
      order.gestionale || '-',
      order.note || '',
    ];

    const excelRow = sheet.addRow(rowValues);

    // Compute full-row base background & font color matching UI
    let rowBaseFill = 'FFFFFFFF';
    let rowBaseText = 'FF0F172A';
    if (rowState === 'Completato') {
      rowBaseFill = 'FFD1FAE5'; // emerald-100
      rowBaseText = 'FF064E3B'; // emerald-950
    } else if (rowState === 'InAttesaOrdine') {
      rowBaseFill = 'FFDBEAFE'; // blue-100
      rowBaseText = 'FF1E3A8A'; // blue-900
    } else if (rowState === 'Annullato') {
      rowBaseFill = 'FFFFE4E6'; // rose-100
      rowBaseText = 'FF881337'; // rose-900
    }

    // Apply base style to all 26 cells first
    excelRow.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBaseFill } };
      cell.font = {
        color: { argb: rowBaseText },
        bold: colIdx === COL.COMUNE || rowState === 'Completato',
        size: 10,
        name: 'Calibri',
      };
      cell.alignment = {
        vertical: 'top',
        horizontal: CENTER_ALIGNED_COLS.has(colIdx) ? 'center' : 'left',
        wrapText: true,
      };
      cell.border = THIN_BORDER;
    });

    // Helper to color a specific cell
    const styleCell = (colIdx: number, fgArgb: string, textArgb = 'FF0F172A', bold = true) => {
      const c = excelRow.getCell(colIdx);
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fgArgb } };
      c.font = { color: { argb: textArgb }, bold, size: 10, name: 'Calibri' };
    };

    // Highlight Stato + Ente/Trimestre/Servizi cells in green when "InLavorazione"
    if (rowState === 'InLavorazione') {
      styleCell(COL.STATO, 'FFA7F3D0', 'FF064E3B', true);
      styleCell(COL.COMUNE, 'FFD1FAE5', 'FF064E3B', true);
      styleCell(COL.TRIMESTRE, 'FFD1FAE5', 'FF064E3B', true);
      styleCell(COL.ALLINEAMENTO, 'FFD1FAE5', 'FF064E3B', true);
      styleCell(COL.SCADENZE_ANNI, 'FFD1FAE5', 'FF064E3B', true);
      styleCell(COL.SERVIZI_SPOT, 'FFD1FAE5', 'FF064E3B', false);
    }

    const isNeutralOrLavorazione = rowState === 'InCorso' || rowState === 'InLavorazione';

    if (isNeutralOrLavorazione) {
      if (rowState === 'InCorso') {
        styleCell(COL.TRIMESTRE, 'FFF1F5F9', 'FF334155', true);
      }

      // Scadenze Acquistato & Completato
      if ((order.servizioScadenze?.acquistato || 'Sì') === 'Sì') {
        styleCell(COL.SCAD_ACQUISTATO, 'FFD1FAE5', 'FF065F46', true);
      } else {
        styleCell(COL.SCAD_ACQUISTATO, 'FFFEF3C7', 'FF92400E', true);
      }
      if ((order.servizioScadenze?.completato || 'No') === 'Sì') {
        styleCell(COL.SCAD_COMPLETATO, 'FFD1FAE5', 'FF065F46', true);
      } else {
        styleCell(COL.SCAD_COMPLETATO, 'FFFEF3C7', 'FF92400E', true);
      }

      // Data/Ora Attivazione
      if (order.dataOraAttivazione) {
        styleCell(COL.ATTIVAZIONE, 'FFEFF6FF', 'FF1E3A8A', true);
      }

      // Fatto Step Prec.
      if (isOltrePrimoTrimestre) {
        if (order.fattoStepPrecedente === 'Sì') {
          styleCell(COL.FATTO_STEP_PREC, 'FFD1FAE5', 'FF065F46', true);
        } else {
          styleCell(COL.FATTO_STEP_PREC, 'FFFEF3C7', 'FF92400E', true);
        }
      }

      // Report
      if (order.dataOraReport) {
        styleCell(COL.REPORT, 'FFF1F5F9', 'FF0F172A', true);
      }

      // Fatturazione
      if (arretratiInfo.haArretrati) {
        if (order.arretratiFatturati) {
          styleCell(COL.FATTURAZIONE, 'FFD1FAE5', 'FF065F46', true);
        } else {
          styleCell(COL.FATTURAZIONE, 'FFFEF3C7', 'FF92400E', true);
        }
      } else if (order.dataFattura) {
        styleCell(COL.FATTURAZIONE, 'FFFEF3C7', 'FF78350F', true);
      }

      // Finito
      if (order.finito === 'Sì') {
        styleCell(COL.FINITO, 'FFD1FAE5', 'FF065F46', true);
      } else {
        styleCell(COL.FINITO, 'FFFEF3C7', 'FF92400E', true);
      }
    }

    // Materiale (15-19) — always reflects cell color (Verde / Giallo / Vuoto) just like the table cell!
    if (matStatus === 'verde') {
      for (let col = COL.NON_PAGATE; col <= COL.ESITO_MAT; col++) {
        styleCell(col, 'FFA7F3D0', 'FF064E3B', true);
      }
    } else if (matStatus === 'giallo') {
      for (let col = COL.NON_PAGATE; col <= COL.ESITO_MAT; col++) {
        styleCell(col, 'FFFDE68A', 'FF78350F', true);
      }
    } else if (isNeutralOrLavorazione) {
      for (let col = COL.NON_PAGATE; col <= COL.ESITO_MAT; col++) {
        styleCell(col, 'FFF8FAFC', 'FF64748B', false);
      }
    }
  });

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, orders.length + 1), column: columns.length },
  };
}

async function buildOrdersWorkbook(
  orders: Order[],
  currentYear: number,
  options?: BuildOrdersWorkbookOptions
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PCC Desk';
  wb.created = new Date();

  const sortedAll = sortOrdersByQuarterAndComune(orders);

  if (options?.multiTabByQuarter) {
    // Sheet 1: Full-year overview with explicit Trimestre column
    const summarySheet = wb.addWorksheet(`Riepilogo_${currentYear}`.slice(0, 31), {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    populateOrdersWorksheet(summarySheet, sortedAll, currentYear);

    // Separate tab for each of the 4 quarters of the year so every period has its own dedicated sheet
    for (const tr of TRIMESTRI) {
      const qOrders = sortedAll.filter((o) => o.trimestre === tr.id);
      const qSheet = wb.addWorksheet(getQuarterTabName(tr.id, currentYear), {
        views: [{ state: 'frozen', ySplit: 1 }],
      });
      populateOrdersWorksheet(qSheet, qOrders, currentYear);
    }
    return wb;
  }

  const sheetTitle = (options?.sheetName || `Foglio_${currentYear}`)
    .replace(/[\\/*?:[\]]/g, '_')
    .slice(0, 31);
  const sheet = wb.addWorksheet(sheetTitle, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  populateOrdersWorksheet(sheet, sortedAll, currentYear);

  return wb;
}

export interface StatsYearlyRowExport {
  anno: number;
  entiCount: number;
  ordersCount: number;
  t850252: number;
  t850354: number;
  t850244: number;
  t850399: number;
  fatturatoTot: number;
  daFatturareTot: number;
  totale: number;
}

export interface StatsEntityRowExport {
  comune: string;
  anno: number;
  dataInserimento: string;
  isFatturato: boolean;
  dataFattura: string;
  anniArretrati: string;
  importo850252: number;
  importo850354: number;
  importo850244: number;
  descrizione850399: string;
  importo850399: number;
  totale: number;
  gestionale: string;
}

export interface StatsComponentOrderExport {
  id: string;
  comune: string;
  anno: number;
  trimestre: string;
  dataInserimento: string;
  codiceDesc: string;
  dettaglioServizio: string;
  isFatturato: boolean;
  dataFattura: string;
  importo: number;
}

/**
 * Exports Statistics (Global by Year + Deduplicated by Entity + Contributing Orders)
 * to a styled multi-sheet .xlsx workbook using ExcelJS.
 */
export async function exportStatsAsColoredXLSX(params: {
  filename: string;
  yearLabel: string;
  yearlySummary: StatsYearlyRowExport[];
  entityRows: StatsEntityRowExport[];
  componentOrders: StatsComponentOrderExport[];
  totals: {
    t850252: number;
    t850354: number;
    t850244: number;
    t850399: number;
    fatturatoTot: number;
    daFatturareTot: number;
    grandTotal: number;
  };
}): Promise<void> {
  const { filename, yearLabel, yearlySummary, entityRows, componentOrders, totals } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PCC Desk';
  wb.created = new Date();

  const euroFmt = '"€" #,##0.00';

  // SHEET 1: Riepilogo Globale per Anno
  const wsYear = wb.addWorksheet('Statistiche_Globali_Anni', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsYear.columns = [
    { header: 'Anno', width: 12 },
    { header: 'Enti Unici', width: 13 },
    { header: 'Ordini Totali', width: 14 },
    { header: '850252 - Arretrati (€)', width: 22 },
    { header: '850354 - Allineamento (€)', width: 24 },
    { header: '850244 - Scadenze (€)', width: 22 },
    { header: '850399 - Altri Servizi (€)', width: 24 },
    { header: 'Già Fatturato (€)', width: 20 },
    { header: 'Da Fatturare (€)', width: 20 },
    { header: 'Totale Anno (€)', width: 20 },
  ];
  wsYear.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = THIN_BORDER;
  });
  yearlySummary.forEach((y) => {
    const r = wsYear.addRow([
      y.anno,
      y.entiCount,
      y.ordersCount,
      y.t850252,
      y.t850354,
      y.t850244,
      y.t850399,
      y.fatturatoTot,
      y.daFatturareTot,
      y.totale,
    ]);
    r.eachCell((cell, idx) => {
      cell.border = THIN_BORDER;
      if (idx >= 4) cell.numFmt = euroFmt;
      if (idx === 8) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
      if (idx === 9) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      if (idx === 10) cell.font = { bold: true };
    });
  });

  // SHEET 2: Dettaglio Enti (Anno/Codici selezionati)
  const wsEnt = wb.addWorksheet(`Enti_${yearLabel}`, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsEnt.columns = [
    { header: 'Ente / Comune', width: 26 },
    { header: 'Anno', width: 10 },
    { header: 'Data Inserimento', width: 16 },
    { header: 'Stato Fatturazione', width: 18 },
    { header: 'Data Fattura', width: 18 },
    { header: '850252 - Arretrati Anni', width: 20 },
    { header: '850252 - Arretrati (€)', width: 20 },
    { header: `850354 - Allineamento ${yearLabel} (€)`, width: 26 },
    { header: `850244 - Scadenze ${yearLabel} (€)`, width: 24 },
    { header: '850399 - Nome Servizio', width: 26 },
    { header: '850399 - Altri Servizi (€)', width: 22 },
    { header: 'Totale Ente (€)', width: 18 },
    { header: 'Gestionale', width: 18 },
  ];
  wsEnt.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = THIN_BORDER;
  });
  entityRows.forEach((e) => {
    const r = wsEnt.addRow([
      e.comune,
      e.anno,
      e.dataInserimento,
      e.isFatturato ? 'Fatturato' : 'Da Fatturare',
      e.dataFattura || '-',
      e.anniArretrati || '-',
      e.importo850252,
      e.importo850354,
      e.importo850244,
      e.descrizione850399 || '-',
      e.importo850399,
      e.totale,
      e.gestionale || '-',
    ]);
    r.eachCell((cell, idx) => {
      cell.border = THIN_BORDER;
      if ([7, 8, 9, 11, 12].includes(idx)) cell.numFmt = euroFmt;
      if (idx === 4) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: e.isFatturato ? 'FFD1FAE5' : 'FFFEF3C7' },
        };
        cell.font = { bold: true, color: { argb: e.isFatturato ? 'FF065F46' : 'FF92400E' } };
      }
      if (idx === 12) cell.font = { bold: true };
    });
  });

  const totRow = wsEnt.addRow([
    'TOTALE COMPLESSIVO',
    '',
    '',
    '',
    '',
    '',
    totals.t850252,
    totals.t850354,
    totals.t850244,
    '',
    totals.t850399,
    totals.grandTotal,
    '',
  ]);
  totRow.eachCell((cell, idx) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.font = { bold: true, color: { argb: 'FF0F172A' } };
    cell.border = THIN_BORDER;
    if ([7, 8, 9, 11, 12].includes(idx)) cell.numFmt = euroFmt;
  });

  // SHEET 3: Ordini Componenti
  const wsOrd = wb.addWorksheet('Ordini_Componenti', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsOrd.columns = [
    { header: 'ID Ordine', width: 24 },
    { header: 'Ente / Comune', width: 24 },
    { header: 'Anno', width: 10 },
    { header: 'Trimestre', width: 20 },
    { header: 'Data Inserimento', width: 16 },
    { header: 'Codice Servizio', width: 28 },
    { header: 'Dettaglio / Anni / Spot', width: 28 },
    { header: 'Stato Fatturazione', width: 18 },
    { header: 'Data Fattura', width: 18 },
    { header: 'Importo (€)', width: 16 },
  ];
  wsOrd.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF312E81' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = THIN_BORDER;
  });
  componentOrders.forEach((c) => {
    const tLabel = TRIMESTRI.find((t) => t.id === c.trimestre)?.nome || c.trimestre;
    const r = wsOrd.addRow([
      c.id,
      c.comune,
      c.anno,
      tLabel,
      c.dataInserimento,
      c.codiceDesc,
      c.dettaglioServizio,
      c.isFatturato ? 'Fatturato' : 'Da Fatturare',
      c.dataFattura || '-',
      c.importo,
    ]);
    r.eachCell((cell, idx) => {
      cell.border = THIN_BORDER;
      if (idx === 8) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: c.isFatturato ? 'FFD1FAE5' : 'FFFEF3C7' },
        };
        cell.font = { bold: true, color: { argb: c.isFatturato ? 'FF065F46' : 'FF92400E' } };
      }
      if (idx === 10) {
        cell.numFmt = euroFmt;
        cell.font = { bold: true };
      }
    });
  });

  await downloadWorkbook(wb, filename);
}
