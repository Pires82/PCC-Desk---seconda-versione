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

/**
 * Exports the main Orders working sheet to .xlsx preserving exact row & cell colors
 * (Verde Completato, L In Lavorazione cell, Blu W In Attesa Ordine, Rosso Annullato,
 * Materiale Verde/Giallo/Grigio, Scadenze, Attivazione, Fatto Step Prec., Fatturazione, Finito).
 */
export async function buildOrdersXLSXBuffer(
  orders: Order[],
  currentYear: number
): Promise<ArrayBuffer> {
  const wb = await buildOrdersWorkbook(orders, currentYear);
  return await wb.xlsx.writeBuffer();
}

export async function exportOrdersAsColoredXLSX(
  orders: Order[],
  filename: string,
  currentYear: number
): Promise<void> {
  const wb = await buildOrdersWorkbook(orders, currentYear);
  await downloadWorkbook(wb, filename);
}

async function buildOrdersWorkbook(
  orders: Order[],
  currentYear: number
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PCC Desk';
  wb.created = new Date();

  const sheet = wb.addWorksheet(`Foglio_${currentYear}`, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const columns: Array<{ header: string; width: number }> = [
    { header: 'Stato Riga', width: 18 },           // 1
    { header: 'Ente / Comune', width: 24 },        // 2
    { header: 'Allineamento', width: 16 },         // 3
    { header: 'Scadenze Anni', width: 16 },        // 4
    { header: 'Servizi Spot (850399)', width: 24 },// 5
    { header: 'Scad. Acquistato', width: 15 },     // 6
    { header: 'Scad. Completato', width: 15 },     // 7
    { header: 'Tipo Credenziali', width: 18 },     // 8
    { header: 'Nome Utente', width: 20 },          // 9
    { header: 'Password', width: 16 },             // 10
    { header: 'Referenti', width: 24 },            // 11
    { header: 'Email', width: 28 },                // 12
    { header: 'Telefoni', width: 22 },             // 13
    { header: 'Non Pagate', width: 12 },           // 14
    { header: '003', width: 12 },                  // 15
    { header: 'Password Mat.', width: 13 },        // 16
    { header: 'Export', width: 15 },               // 17
    { header: 'Esito Materiale', width: 16 },      // 18
    { header: 'Data/Ora Attivazione', width: 19 }, // 19
    { header: 'Fatto Step Prec.', width: 15 },     // 20
    { header: 'Report', width: 18 },               // 21
    { header: 'Fatturazione', width: 22 },         // 22
    { header: 'Finito', width: 10 },               // 23
    { header: 'Gestionale', width: 16 },           // 24
    { header: 'Note', width: 30 },                 // 25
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
    const arretratiInfo = calcolaArretratiOrdine(order, currentYear);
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

    // Apply base style to all 25 cells first
    excelRow.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBaseFill } };
      cell.font = {
        color: { argb: rowBaseText },
        bold: colIdx === 2 || rowState === 'Completato',
        size: 10,
        name: 'Calibri',
      };
      cell.alignment = {
        vertical: 'top',
        horizontal: [1, 6, 7, 14, 15, 16, 17, 18, 20, 23].includes(colIdx) ? 'center' : 'left',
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

    // Column 1 & 2-5: "InLavorazione" (L - Ente verde) highlights Stato + Ente/Servizi cells in green
    if (rowState === 'InLavorazione') {
      styleCell(1, 'FFA7F3D0', 'FF064E3B', true);
      styleCell(2, 'FFD1FAE5', 'FF064E3B', true);
      styleCell(3, 'FFD1FAE5', 'FF064E3B', true);
      styleCell(4, 'FFD1FAE5', 'FF064E3B', true);
      styleCell(5, 'FFD1FAE5', 'FF064E3B', false);
    }

    // Only override individual cells when row is not full-row colored (OR for Material cell which always stands out cleanly like in UI)
    const isNeutralOrLavorazione = rowState === 'InCorso' || rowState === 'InLavorazione';

    if (isNeutralOrLavorazione) {
      // Scadenze Acquistato (6) & Completato (7)
      if ((order.servizioScadenze?.acquistato || 'Sì') === 'Sì') {
        styleCell(6, 'FFD1FAE5', 'FF065F46', true);
      } else {
        styleCell(6, 'FFFEF3C7', 'FF92400E', true);
      }
      if ((order.servizioScadenze?.completato || 'No') === 'Sì') {
        styleCell(7, 'FFD1FAE5', 'FF065F46', true);
      } else {
        styleCell(7, 'FFFEF3C7', 'FF92400E', true);
      }

      // Data/Ora Attivazione (19)
      if (order.dataOraAttivazione) {
        styleCell(19, 'FFEFF6FF', 'FF1E3A8A', true);
      }

      // Fatto Step Prec. (20)
      if (isOltrePrimoTrimestre) {
        if (order.fattoStepPrecedente === 'Sì') {
          styleCell(20, 'FFD1FAE5', 'FF065F46', true);
        } else {
          styleCell(20, 'FFFEF3C7', 'FF92400E', true);
        }
      }

      // Report (21)
      if (order.dataOraReport) {
        styleCell(21, 'FFF1F5F9', 'FF0F172A', true);
      }

      // Fatturazione (22)
      if (arretratiInfo.haArretrati) {
        if (order.arretratiFatturati) {
          styleCell(22, 'FFD1FAE5', 'FF065F46', true);
        } else {
          styleCell(22, 'FFFEF3C7', 'FF92400E', true);
        }
      } else if (order.dataFattura) {
        styleCell(22, 'FFFEF3C7', 'FF78350F', true);
      }

      // Finito (23)
      if (order.finito === 'Sì') {
        styleCell(23, 'FFD1FAE5', 'FF065F46', true);
      } else {
        styleCell(23, 'FFFEF3C7', 'FF92400E', true);
      }
    }

    // Materiale (14-18) — always reflects cell color (Verde / Giallo / Vuoto) just like the table cell!
    if (matStatus === 'verde') {
      for (let col = 14; col <= 18; col++) {
        styleCell(col, 'FFA7F3D0', 'FF064E3B', true);
      }
    } else if (matStatus === 'giallo') {
      for (let col = 14; col <= 18; col++) {
        styleCell(col, 'FFFDE68A', 'FF78350F', true);
      }
    } else if (isNeutralOrLavorazione) {
      for (let col = 14; col <= 18; col++) {
        styleCell(col, 'FFF8FAFC', 'FF64748B', false);
      }
    }
  });

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, orders.length + 1), column: columns.length },
  };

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
