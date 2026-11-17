import React, { useState, useMemo } from 'react';
import { Order, TRIMESTRI } from '../types';
import { cleanComuneName } from '../utils/emailRenderer';
import {
  exportStatsAsColoredXLSX,
  StatsYearlyRowExport,
  StatsComponentOrderExport,
} from '../utils/xlsxExport';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  BarChart3,
  FileSpreadsheet,
  FileText,
  Printer,
  Filter,
  Edit2,
  Check,
  X,
  Building2,
  CheckCircle2,
  Clock,
  Globe,
  ListChecks,
} from 'lucide-react';

interface StatsTabProps {
  orders: Order[];
  currentYear: number;
  onUpdateOrder: (order: Order) => void;
  onSelectOrderDetail?: (order: Order) => void;
}

type ServiceCode = '850252' | '850354' | '850244' | '850399';
type BillingFilter = 'all' | 'fatturato' | 'da_fatturare';

interface AggregatedEntityRow {
  key: string;
  order: Order;
  relatedOrderIds: string[];
  comune: string;
  anno: number;
  dataInserimento: string;
  dataFattura: string;
  isFatturato: boolean;
  isArretratiFatturati: boolean;
  anniArretrati: string;
  importo850252: number;
  importo850354: number;
  importo850244: number;
  importo850399: number;
  descrizione850399: string;
  totale: number;
}

const QUARTER_RANK: Record<string, number> = {
  T1_APRILE: 1,
  T2_LUGLIO: 2,
  T3_OTTOBRE: 3,
  T4_GENNAIO: 4,
};

function deduplicateByYearAndComune(orders: Order[]): Array<{
  key: string;
  order: Order;
  relatedOrderIds: string[];
  comune: string;
  anno: number;
}> {
  const map = new Map<string, { order: Order; relatedIds: string[] }>();

  for (const o of orders) {
    const clean = cleanComuneName(o.nomeComune);
    const key = `${o.annoCompetenza}__${clean.toLowerCase()}`;
    const prevWrap = map.get(key);
    if (!prevWrap) {
      map.set(key, { order: o, relatedIds: [o.id] });
    } else {
      const prev = prevWrap.order;
      const relatedIds = prevWrap.relatedIds.includes(o.id)
        ? prevWrap.relatedIds
        : [...prevWrap.relatedIds, o.id];

      const prevRank = QUARTER_RANK[prev.trimestre] || 0;
      const curRank = QUARTER_RANK[o.trimestre] || 0;
      const prevHasCost =
        (prev.costiServizi?.importoArretrati || 0) +
          (prev.costiServizi?.importoAllineamento || 0) +
          (prev.costiServizi?.importoScadenze || 0) +
          (prev.costiServizi?.importoAltriServizi || 0) +
          (prev.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0) >
        0;
      const curHasCost =
        (o.costiServizi?.importoArretrati || 0) +
          (o.costiServizi?.importoAllineamento || 0) +
          (o.costiServizi?.importoScadenze || 0) +
          (o.costiServizi?.importoAltriServizi || 0) +
          (o.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0) >
        0;

      if ((curRank > prevRank && (curHasCost || !prevHasCost)) || (curHasCost && !prevHasCost)) {
        map.set(key, {
          order: {
            ...o,
            dataFattura: o.dataFattura || prev.dataFattura,
            arretratiFatturati: Boolean(o.arretratiFatturati || prev.arretratiFatturati),
          },
          relatedIds,
        });
      } else {
        map.set(key, {
          order: {
            ...prev,
            dataFattura: prev.dataFattura || o.dataFattura,
            arretratiFatturati: Boolean(prev.arretratiFatturati || o.arretratiFatturati),
          },
          relatedIds,
        });
      }
    }
  }

  return Array.from(map.entries()).map(([key, wrap]) => ({
    key,
    order: wrap.order,
    relatedOrderIds: wrap.relatedIds,
    comune: cleanComuneName(wrap.order.nomeComune),
    anno: wrap.order.annoCompetenza,
  }));
}

export const StatsTab: React.FC<StatsTabProps> = ({
  orders,
  currentYear,
  onUpdateOrder,
  onSelectOrderDetail,
}) => {
  const availableYears = useMemo(() => {
    const yrs = new Set<number>([2025, 2026, 2027, 2028, currentYear]);
    orders.forEach((o) => {
      if (o.annoCompetenza) yrs.add(o.annoCompetenza);
    });
    return Array.from(yrs).sort((a, b) => a - b);
  }, [orders, currentYear]);

  const [selectedYear, setSelectedYear] = useState<number | 'all'>(currentYear);
  const [selectedCodes, setSelectedCodes] = useState<ServiceCode[]>([]); // empty = all codes
  const [billingFilter, setBillingFilter] = useState<BillingFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [exportingXlsx, setExportingXlsx] = useState(false);

  // Inline rename for 850399 - Altri servizi (..........)
  const [editing850399Id, setEditing850399Id] = useState<string | null>(null);
  const [edit850399Label, setEdit850399Label] = useState('');
  const [edit850399Amount, setEdit850399Amount] = useState('');

  const yearLabel = selectedYear === 'all' ? 'Tutti_Anni' : String(selectedYear);
  const yearDisplay = selectedYear === 'all' ? 'Tutti gli anni' : String(selectedYear);

  const toggleCode = (code: ServiceCode) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const isCodeActive = (code: ServiceCode) =>
    selectedCodes.length === 0 || selectedCodes.includes(code);

  // 1. GLOBAL YEARLY SUMMARY ACROSS ALL YEARS
  const yearlySummary: StatsYearlyRowExport[] = useMemo(() => {
    const yearsMap = new Map<number, Order[]>();
    orders.forEach((o) => {
      const yr = o.annoCompetenza || currentYear;
      const list = yearsMap.get(yr) || [];
      list.push(o);
      yearsMap.set(yr, list);
    });

    const summary: StatsYearlyRowExport[] = [];
    for (const [anno, yrOrders] of Array.from(yearsMap.entries()).sort((a, b) => a[0] - b[0])) {
      const dedup = deduplicateByYearAndComune(yrOrders);
      let t850252 = 0;
      let t850354 = 0;
      let t850244 = 0;
      let t850399 = 0;
      let fatturatoTot = 0;
      let daFatturareTot = 0;

      for (const item of dedup) {
        const o = item.order;
        const c = o.costiServizi || {};
        const spotSum = (o.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0);
        const i252 = Number(c.importoArretrati) || 0;
        const i354 = Number(c.importoAllineamento) || 0;
        const i244 = Number(c.importoScadenze) || 0;
        const i399 = (Number(c.importoAltriServizi) || 0) + spotSum;

        t850252 += i252;
        t850354 += i354;
        t850244 += i244;
        t850399 += i399;

        const rowTot = i252 + i354 + i244 + i399;
        const isFat = Boolean(o.dataFattura && o.dataFattura.trim()) || Boolean(o.arretratiFatturati);
        if (isFat) fatturatoTot += rowTot;
        else daFatturareTot += rowTot;
      }

      summary.push({
        anno,
        entiCount: dedup.length,
        ordersCount: yrOrders.length,
        t850252,
        t850354,
        t850244,
        t850399,
        fatturatoTot,
        daFatturareTot,
        totale: t850252 + t850354 + t850244 + t850399,
      });
    }
    return summary;
  }, [orders, currentYear]);

  const globalTotals = useMemo(() => {
    return yearlySummary.reduce(
      (acc, y) => {
        acc.enti += y.entiCount;
        acc.ordini += y.ordersCount;
        acc.t850252 += y.t850252;
        acc.t850354 += y.t850354;
        acc.t850244 += y.t850244;
        acc.t850399 += y.t850399;
        acc.fatturato += y.fatturatoTot;
        acc.daFatturare += y.daFatturareTot;
        acc.totale += y.totale;
        return acc;
      },
      { enti: 0, ordini: 0, t850252: 0, t850354: 0, t850244: 0, t850399: 0, fatturato: 0, daFatturare: 0, totale: 0 }
    );
  }, [yearlySummary]);

  // 2. DEDUPLICATED ENTITY ROWS FOR SELECTED YEAR
  const aggregatedRows: AggregatedEntityRow[] = useMemo(() => {
    const relevant = orders.filter((o) =>
      selectedYear === 'all' ? true : o.annoCompetenza === selectedYear
    );
    const dedup = deduplicateByYearAndComune(relevant);

    const rows: AggregatedEntityRow[] = dedup.map(({ key, order: o, relatedOrderIds, comune, anno }) => {
      const c = o.costiServizi || {};
      const spotList = o.altriServizi || [];
      const spotSum = spotList.reduce((acc, s) => acc + (Number(s.importo) || 0), 0);
      const importo850252 = Number(c.importoArretrati) || 0;
      const importo850354 = Number(c.importoAllineamento) || 0;
      const importo850244 = Number(c.importoScadenze) || 0;
      const importo850399 = (Number(c.importoAltriServizi) || 0) + spotSum;

      const spotNames = spotList.map((s) => s.nome).filter(Boolean);
      const descParts = [c.altriServiziNome, ...spotNames].filter(Boolean);
      const descrizione850399 = descParts.join(', ');

      const isArretratiFatturati = Boolean(o.arretratiFatturati);
      const isFatturato = Boolean(o.dataFattura && o.dataFattura.trim().length > 0) || isArretratiFatturati;
      const anniArretrati = c.anniArretratiCosto || o.anniArretrati || '';
      const totale =
        (isCodeActive('850252') ? importo850252 : 0) +
        (isCodeActive('850354') ? importo850354 : 0) +
        (isCodeActive('850244') ? importo850244 : 0) +
        (isCodeActive('850399') ? importo850399 : 0);

      return {
        key,
        order: o,
        relatedOrderIds,
        comune,
        anno,
        dataInserimento: o.dataInserimento || '-',
        dataFattura: o.dataFattura || (isArretratiFatturati ? 'Arretrati Fatturati' : ''),
        isFatturato,
        isArretratiFatturati,
        anniArretrati,
        importo850252,
        importo850354,
        importo850244,
        importo850399,
        descrizione850399,
        totale,
      };
    });

    return rows.sort((a, b) => a.comune.localeCompare(b.comune, 'it'));
  }, [orders, selectedYear, selectedCodes]);

  const filteredRows = useMemo(() => {
    return aggregatedRows.filter((r) => {
      if (searchTerm.trim()) {
        const s = searchTerm.toLowerCase();
        const match =
          r.comune.toLowerCase().includes(s) ||
          r.descrizione850399.toLowerCase().includes(s) ||
          r.anniArretrati.toLowerCase().includes(s) ||
          r.order.id.toLowerCase().includes(s);
        if (!match) return false;
      }

      if (billingFilter === 'fatturato' && !r.isFatturato) return false;
      if (billingFilter === 'da_fatturare' && r.isFatturato) return false;

      if (selectedCodes.length > 0) {
        const matchesAnySelected = selectedCodes.some((code) => {
          if (code === '850252') return r.importo850252 > 0 || Boolean(r.anniArretrati);
          if (code === '850354') return r.importo850354 > 0 || (Boolean(r.order.anniAllineare) && r.order.anniAllineare !== '-');
          if (code === '850244') return r.importo850244 > 0 || r.order.servizioScadenze?.acquistato === 'Sì';
          if (code === '850399') return r.importo850399 > 0 || Boolean(r.descrizione850399);
          return true;
        });
        if (!matchesAnySelected) return false;
      }

      return true;
    });
  }, [aggregatedRows, searchTerm, billingFilter, selectedCodes]);

  // 3. COMPOSIZIONE ORDINI: breakdown per ordine e singolo codice componente
  const componentOrders: Array<StatsComponentOrderExport & { orderRef: Order }> = useMemo(() => {
    const items: Array<StatsComponentOrderExport & { orderRef: Order }> = [];

    for (const r of filteredRows) {
      const o = r.order;

      if (isCodeActive('850252') && (r.importo850252 > 0 || r.anniArretrati)) {
        items.push({
          id: o.id,
          comune: r.comune,
          anno: r.anno,
          trimestre: o.trimestre,
          dataInserimento: r.dataInserimento,
          codiceDesc: '850252 - Arretrati',
          dettaglioServizio: r.anniArretrati ? `Anni arretrati: ${r.anniArretrati}` : 'Arretrati',
          isFatturato: r.isFatturato,
          dataFattura: r.dataFattura,
          importo: r.importo850252,
          orderRef: o,
        });
      }

      if (isCodeActive('850354') && (r.importo850354 > 0 || (o.anniAllineare && o.anniAllineare !== '-'))) {
        items.push({
          id: o.id,
          comune: r.comune,
          anno: r.anno,
          trimestre: o.trimestre,
          dataInserimento: r.dataInserimento,
          codiceDesc: `850354 - Allineamento ${r.anno}`,
          dettaglioServizio: `Anni: ${o.anniAllineare || r.anno}`,
          isFatturato: r.isFatturato,
          dataFattura: r.dataFattura,
          importo: r.importo850354,
          orderRef: o,
        });
      }

      if (isCodeActive('850244') && (r.importo850244 > 0 || o.servizioScadenze?.acquistato === 'Sì')) {
        items.push({
          id: o.id,
          comune: r.comune,
          anno: r.anno,
          trimestre: o.trimestre,
          dataInserimento: r.dataInserimento,
          codiceDesc: `850244 - Scadenze ${r.anno}`,
          dettaglioServizio: `Anni: ${o.anniScadenze || r.anno}`,
          isFatturato: r.isFatturato,
          dataFattura: r.dataFattura,
          importo: r.importo850244,
          orderRef: o,
        });
      }

      if (isCodeActive('850399') && (r.importo850399 > 0 || r.descrizione850399)) {
        items.push({
          id: o.id,
          comune: r.comune,
          anno: r.anno,
          trimestre: o.trimestre,
          dataInserimento: r.dataInserimento,
          codiceDesc: `850399 - Altri servizi (${r.descrizione850399 || 'Spot'})`,
          dettaglioServizio: r.descrizione850399 || 'Servizio spot',
          isFatturato: r.isFatturato,
          dataFattura: r.dataFattura,
          importo: r.importo850399,
          orderRef: o,
        });
      }
    }

    return items;
  }, [filteredRows, selectedCodes]);

  const totals = useMemo(() => {
    let t850252 = 0;
    let t850354 = 0;
    let t850244 = 0;
    let t850399 = 0;
    let fatturatoTot = 0;
    let daFatturareTot = 0;
    let countFatturati = 0;

    for (const r of filteredRows) {
      t850252 += r.importo850252;
      t850354 += r.importo850354;
      t850244 += r.importo850244;
      t850399 += r.importo850399;
      if (r.isFatturato) {
        fatturatoTot += r.totale;
        countFatturati++;
      } else {
        daFatturareTot += r.totale;
      }
    }

    const filteredCodeTotal =
      (isCodeActive('850252') ? t850252 : 0) +
      (isCodeActive('850354') ? t850354 : 0) +
      (isCodeActive('850244') ? t850244 : 0) +
      (isCodeActive('850399') ? t850399 : 0);

    return {
      t850252,
      t850354,
      t850244,
      t850399,
      grandTotal: filteredCodeTotal,
      fatturatoTot,
      daFatturareTot,
      countFatturati,
    };
  }, [filteredRows, selectedCodes]);

  const fmtEuro = (val: number) =>
    `€ ${val.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const handleSave850399Rename = (row: AggregatedEntityRow) => {
    const newAmt = parseFloat(edit850399Amount.replace(',', '.')) || 0;
    const prevSpotSum = (row.order.altriServizi || []).reduce((a, b) => a + (Number(b.importo) || 0), 0);
    onUpdateOrder({
      ...row.order,
      costiServizi: {
        ...(row.order.costiServizi || {}),
        altriServiziNome: edit850399Label.trim(),
        importoAltriServizi:
          row.order.altriServizi && row.order.altriServizi.length > 0 && newAmt === prevSpotSum
            ? row.order.costiServizi?.importoAltriServizi || 0
            : Math.max(0, newAmt - prevSpotSum),
      },
    });
    setEditing850399Id(null);
  };

  // Styled Excel Export (.xlsx) with Global Yearly + Entity Summary + Component Orders
  const handleExportExcel = async () => {
    setExportingXlsx(true);
    try {
      await exportStatsAsColoredXLSX({
        filename: `Statistiche_Fatturato_${yearLabel}.xlsx`,
        yearLabel: yearDisplay,
        yearlySummary,
        entityRows: filteredRows.map((r) => ({
          comune: r.comune,
          anno: r.anno,
          dataInserimento: r.dataInserimento,
          isFatturato: r.isFatturato,
          dataFattura: r.dataFattura,
          anniArretrati: r.anniArretrati,
          importo850252: isCodeActive('850252') ? r.importo850252 : 0,
          importo850354: isCodeActive('850354') ? r.importo850354 : 0,
          importo850244: isCodeActive('850244') ? r.importo850244 : 0,
          descrizione850399: r.descrizione850399,
          importo850399: isCodeActive('850399') ? r.importo850399 : 0,
          totale: r.totale,
          gestionale: r.order.gestionale || '-',
        })),
        componentOrders: componentOrders.map(({ orderRef: _omit, ...rest }) => rest),
        totals: {
          t850252: isCodeActive('850252') ? totals.t850252 : 0,
          t850354: isCodeActive('850354') ? totals.t850354 : 0,
          t850244: isCodeActive('850244') ? totals.t850244 : 0,
          t850399: isCodeActive('850399') ? totals.t850399 : 0,
          fatturatoTot: totals.fatturatoTot,
          daFatturareTot: totals.daFatturareTot,
          grandTotal: totals.grandTotal,
        },
      });
    } finally {
      setExportingXlsx(false);
    }
  };

  // Multi-Table PDF Export
  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(15);
    doc.text(`PCC Desk - Statistiche Globali & Fatturato (${yearDisplay})`, 14, 15);
    doc.setFontSize(9);
    doc.setTextColor(90);
    const activeCodesLabel = selectedCodes.length === 0 ? 'Tutti i codici' : selectedCodes.join(', ');
    doc.text(
      `Generato il ${new Date().toLocaleDateString('it-IT')} | Codici: ${activeCodesLabel} | Enti: ${filteredRows.length} | Fatturato: ${fmtEuro(totals.fatturatoTot)} | Totale: ${fmtEuro(totals.grandTotal)}`,
      14,
      21
    );

    // Table 1: Global Yearly Summary
    autoTable(doc, {
      startY: 26,
      head: [[
        'Anno',
        'Enti',
        '850252 - Arretrati',
        '850354 - Allineamento',
        '850244 - Scadenze',
        '850399 - Altri servizi',
        'Già Fatturato',
        'Da Fatturare',
        'Totale Anno',
      ]],
      body: yearlySummary.map((y) => [
        String(y.anno),
        String(y.entiCount),
        fmtEuro(y.t850252),
        fmtEuro(y.t850354),
        fmtEuro(y.t850244),
        fmtEuro(y.t850399),
        fmtEuro(y.fatturatoTot),
        fmtEuro(y.daFatturareTot),
        fmtEuro(y.totale),
      ]),
      foot: [[
        'TOTALE GLOBALE',
        String(globalTotals.enti),
        fmtEuro(globalTotals.t850252),
        fmtEuro(globalTotals.t850354),
        fmtEuro(globalTotals.t850244),
        fmtEuro(globalTotals.t850399),
        fmtEuro(globalTotals.fatturato),
        fmtEuro(globalTotals.daFatturare),
        fmtEuro(globalTotals.totale),
      ]],
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [241, 245, 249], textColor: 15, fontStyle: 'bold' },
    });

    // Table 2: Entity Breakdown
    const nextY = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 8 : 70;
    autoTable(doc, {
      startY: nextY,
      head: [[
        'Ente / Comune',
        'Anno',
        '850252 - Arretrati',
        `850354 - Allineamento`,
        `850244 - Scadenze`,
        '850399 - Altri servizi',
        'Fattura',
        'Totale Selezione',
      ]],
      body: filteredRows.map((r) => [
        r.comune,
        String(r.anno),
        isCodeActive('850252') ? fmtEuro(r.importo850252) : '-',
        isCodeActive('850354') ? fmtEuro(r.importo850354) : '-',
        isCodeActive('850244') ? fmtEuro(r.importo850244) : '-',
        isCodeActive('850399')
          ? `${fmtEuro(r.importo850399)}${r.descrizione850399 ? ` (${r.descrizione850399})` : ''}`
          : '-',
        r.isFatturato ? `Sì (${r.dataFattura})` : 'Da fatturare',
        fmtEuro(r.totale),
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
    });

    // Table 3: Contributing Orders
    const nextY2 = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 8 : 130;
    autoTable(doc, {
      startY: nextY2,
      head: [[
        'ID Ordine',
        'Ente / Comune',
        'Anno / Trim.',
        'Codice Servizio',
        'Dettaglio / Anni',
        'Stato Fattura',
        'Importo',
      ]],
      body: componentOrders.map((c) => [
        c.id,
        c.comune,
        `${c.anno} (${TRIMESTRI.find((t) => t.id === c.trimestre)?.nome || c.trimestre})`,
        c.codiceDesc,
        c.dettaglioServizio,
        c.isFatturato ? `Fatturato (${c.dataFattura})` : 'Da fatturare',
        fmtEuro(c.importo),
      ]),
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [49, 46, 129], textColor: 255, fontStyle: 'bold' },
    });

    doc.save(`Statistiche_Fatturato_${yearLabel}.pdf`);
  };

  return (
    <div className="space-y-6">
      {/* Header & Export Actions */}
      <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-600" />
            <span>Statistiche Globali & Fatturato per Anno / Codice ({yearDisplay})</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Confronto globale tra tutti gli anni, filtro multi-codice per vedere quanto stai fatturando per specifici codici e composizione esatta degli ordini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exportingXlsx}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>{exportingXlsx ? 'Esportazione...' : 'Scarica Excel (.xlsx)'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPDF}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition cursor-pointer"
          >
            <FileText className="w-4 h-4 text-rose-600" />
            <span>Scarica PDF</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition cursor-pointer shadow-xs"
          >
            <Printer className="w-4 h-4" />
            <span>Stampa</span>
          </button>
        </div>
      </div>

      {/* SECTION 1: STATISTICHE GLOBALI PER ANNO (TUTTI GLI ANNI) */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
            <Globe className="w-4 h-4 text-blue-400" />
            <span>Statistiche Globali per Anno (Tutti gli Anni)</span>
          </div>
          <span className="text-[11px] text-slate-300">
            Clicca su una riga anno per filtrare il dettaglio sottostante
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-slate-800 text-[11px] font-bold uppercase">
                <th className="py-2.5 px-3">Anno</th>
                <th className="py-2.5 px-3 text-center">Enti Unici</th>
                <th className="py-2.5 px-3 text-right">850252 - Arretrati</th>
                <th className="py-2.5 px-3 text-right">850354 - Allineamento</th>
                <th className="py-2.5 px-3 text-right">850244 - Scadenze</th>
                <th className="py-2.5 px-3 text-right">850399 - Altri servizi</th>
                <th className="py-2.5 px-3 text-right">Già Fatturato</th>
                <th className="py-2.5 px-3 text-right">Da Fatturare</th>
                <th className="py-2.5 px-3 text-right">Totale Anno</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {yearlySummary.map((y) => {
                const isSelected = selectedYear === y.anno;
                return (
                  <tr
                    key={y.anno}
                    onClick={() => setSelectedYear(y.anno)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/90 font-semibold' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono font-black text-slate-900 flex items-center gap-2">
                      <span>{y.anno}</span>
                      {isSelected && <span className="px-1.5 py-0.2 text-[9px] bg-blue-600 text-white rounded">ATTIVO</span>}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-700">{y.entiCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(y.t850252)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(y.t850354)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(y.t850244)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(y.t850399)}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-800 bg-emerald-50/50">{fmtEuro(y.fatturatoTot)}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800 bg-amber-50/50">{fmtEuro(y.daFatturareTot)}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-black text-slate-950">{fmtEuro(y.totale)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr
                onClick={() => setSelectedYear('all')}
                className={`border-t-2 border-slate-300 font-black text-slate-900 cursor-pointer transition ${
                  selectedYear === 'all' ? 'bg-blue-100/80' : 'bg-slate-100 hover:bg-slate-200/70'
                }`}
              >
                <td className="py-2.5 px-3">TOTALE GLOBALE (Tutti)</td>
                <td className="py-2.5 px-3 text-center font-mono">{globalTotals.enti}</td>
                <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(globalTotals.t850252)}</td>
                <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(globalTotals.t850354)}</td>
                <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(globalTotals.t850244)}</td>
                <td className="py-2.5 px-3 text-right font-mono">{fmtEuro(globalTotals.t850399)}</td>
                <td className="py-2.5 px-3 text-right font-mono text-emerald-900">{fmtEuro(globalTotals.fatturato)}</td>
                <td className="py-2.5 px-3 text-right font-mono text-amber-900">{fmtEuro(globalTotals.daFatturare)}</td>
                <td className="py-2.5 px-3 text-right font-mono text-sm text-blue-900">{fmtEuro(globalTotals.totale)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Year & Multi-Code Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Year tabs */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-slate-700 mr-1">Anno Focus:</span>
            {availableYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setSelectedYear(yr)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                  selectedYear === yr
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {yr}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedYear('all')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                selectedYear === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Tutti gli anni
            </button>
          </div>

          {/* Search & Billing filter */}
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              placeholder="Cerca ente, ID ordine o spot..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:border-blue-500 w-56"
            />
            <select
              value={billingFilter}
              onChange={(e) => setBillingFilter(e.target.value as BillingFilter)}
              className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-700 cursor-pointer"
            >
              <option value="all">Tutti (Fatturati + Da Fatturare)</option>
              <option value="fatturato">Solo Già Fatturati</option>
              <option value="da_fatturare">Solo Da Fatturare</option>
            </select>
          </div>
        </div>

        {/* Multi-Select Service Code Filters */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1 mr-1">
            <Filter className="w-3.5 h-3.5 text-slate-500" />
            Filtra uno o più Codici:
          </span>
          <button
            type="button"
            onClick={() => setSelectedCodes([])}
            className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition cursor-pointer ${
              selectedCodes.length === 0
                ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            Tutti i codici
          </button>
          {([
            { id: '850252', label: '850252 - Arretrati' },
            { id: '850354', label: `850354 - Allineamento ${selectedYear === 'all' ? '' : selectedYear}`.trim() },
            { id: '850244', label: `850244 - Scadenze ${selectedYear === 'all' ? '' : selectedYear}`.trim() },
            { id: '850399', label: '850399 - Altri servizi' },
          ] as Array<{ id: ServiceCode; label: string }>).map((c) => {
            const active = selectedCodes.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleCode(c.id)}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition cursor-pointer flex items-center gap-1 ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {active && <Check className="w-3 h-3" />}
                <span>{c.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Cards per Codice */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setSelectedCodes([])}
          className={`p-4 rounded-xl border text-left transition cursor-pointer ${
            selectedCodes.length === 0
              ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className={`text-[11px] font-bold uppercase ${selectedCodes.length === 0 ? 'text-slate-300' : 'text-slate-500'}`}>
            Totale Selezione ({yearDisplay})
          </div>
          <div className="text-xl font-black mt-1">{fmtEuro(totals.grandTotal)}</div>
          <div className={`text-[11px] mt-1 ${selectedCodes.length === 0 ? 'text-emerald-300' : 'text-emerald-700'} font-semibold`}>
            Già Fatturato: {fmtEuro(totals.fatturatoTot)}
          </div>
        </button>

        {([
          { id: '850252', title: '850252 - Arretrati', val: totals.t850252, sub: 'Anni precedenti', activeCls: 'bg-amber-50 border-amber-500 ring-1 ring-amber-400', titleCls: 'text-amber-800' },
          { id: '850354', title: `850354 - Allineamento ${yearDisplay}`, val: totals.t850354, sub: 'Servizio annuale', activeCls: 'bg-blue-50 border-blue-500 ring-1 ring-blue-400', titleCls: 'text-blue-800' },
          { id: '850244', title: `850244 - Scadenze ${yearDisplay}`, val: totals.t850244, sub: 'Correzione scadenze', activeCls: 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-400', titleCls: 'text-emerald-800' },
          { id: '850399', title: '850399 - Altri servizi', val: totals.t850399, sub: 'Servizi spot custom', activeCls: 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-400', titleCls: 'text-indigo-800' },
        ] as Array<{ id: ServiceCode; title: string; val: number; sub: string; activeCls: string; titleCls: string }>).map((card) => {
          const isSelected = selectedCodes.includes(card.id);
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => toggleCode(card.id)}
              className={`p-4 rounded-xl border text-left transition cursor-pointer ${
                isSelected
                  ? card.activeCls
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className={`text-[11px] font-bold ${card.titleCls}`}>{card.title}</div>
              <div className="text-lg font-black text-slate-900 mt-1">{fmtEuro(card.val)}</div>
              <div className="text-[10px] text-slate-500 mt-1">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* SECTION 2: Detailed Revenue Table per Ente */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-600" />
            <span>Riepilogo per Ente — {yearDisplay} ({filteredRows.length} enti)</span>
          </div>
          {selectedCodes.length > 0 && (
            <div className="text-xs font-extrabold text-indigo-800 bg-indigo-50 px-2.5 py-1 rounded border border-indigo-200">
              Totale Codici ({selectedCodes.join(' + ')}): {fmtEuro(totals.grandTotal)}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-slate-800 text-[11px] font-bold uppercase">
                <th className="py-2.5 px-3">Ente / Comune</th>
                <th className="py-2.5 px-3 text-center">Anno</th>
                <th className="py-2.5 px-3 text-center">Fatturazione</th>
                {isCodeActive('850252') && (
                  <th className="py-2.5 px-3 text-right">850252 - Arretrati</th>
                )}
                {isCodeActive('850354') && (
                  <th className="py-2.5 px-3 text-right">850354 - Allineamento</th>
                )}
                {isCodeActive('850244') && (
                  <th className="py-2.5 px-3 text-right">850244 - Scadenze</th>
                )}
                {isCodeActive('850399') && (
                  <th className="py-2.5 px-3 text-right">850399 - Altri servizi (Nome custom)</th>
                )}
                <th className="py-2.5 px-3 text-right">Totale Ente</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Nessun dato trovato per i filtri selezionati. Inserisci i costi dei servizi nella scheda ordine di ciascun ente.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => (
                  <tr key={r.key} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-3 font-bold text-slate-900">
                      {onSelectOrderDetail ? (
                        <button
                          type="button"
                          onClick={() => onSelectOrderDetail(r.order)}
                          className="text-left text-blue-900 hover:text-blue-600 hover:underline font-bold cursor-pointer"
                        >
                          {r.comune}
                        </button>
                      ) : (
                        r.comune
                      )}
                      <div className="text-[10px] font-normal text-slate-500">
                        Ins. {r.dataInserimento} · {r.order.gestionale || 'Gestionale n.d.'}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">
                      {r.anno}
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      {r.isFatturato ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          {r.dataFattura || 'Fatturato'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                          <Clock className="w-3 h-3" />
                          Da fatturare
                        </span>
                      )}
                    </td>

                    {isCodeActive('850252') && (
                      <td className="py-2.5 px-3 text-right font-mono">
                        <div className="font-bold text-slate-900">{fmtEuro(r.importo850252)}</div>
                        {r.anniArretrati && (
                          <div className="text-[10px] text-amber-800 font-sans">Anni: {r.anniArretrati}</div>
                        )}
                      </td>
                    )}

                    {isCodeActive('850354') && (
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                        {fmtEuro(r.importo850354)}
                      </td>
                    )}

                    {isCodeActive('850244') && (
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                        {fmtEuro(r.importo850244)}
                      </td>
                    )}

                    {isCodeActive('850399') && (
                      <td className="py-2.5 px-3 text-right">
                        {editing850399Id === r.key ? (
                          <div className="space-y-1 p-1.5 bg-white border border-indigo-400 rounded text-left min-w-[190px]">
                            <input
                              type="text"
                              value={edit850399Label}
                              onChange={(e) => setEdit850399Label(e.target.value)}
                              placeholder="Nome personalizzato (es. Bonifica)"
                              autoFocus
                              className="w-full px-1.5 py-0.5 text-[11px] border border-slate-300 rounded"
                            />
                            <input
                              type="text"
                              value={edit850399Amount}
                              onChange={(e) => setEdit850399Amount(e.target.value)}
                              placeholder="Importo €"
                              className="w-full px-1.5 py-0.5 text-[11px] font-mono border border-slate-300 rounded"
                            />
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleSave850399Rename(r)}
                                className="px-2 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                              >
                                <Check className="w-3 h-3 inline" /> Salva
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditing850399Id(null)}
                                className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                              >
                                <X className="w-3 h-3 inline" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-end gap-1.5">
                            <div>
                              <div className="font-mono font-bold text-slate-900">{fmtEuro(r.importo850399)}</div>
                              <div className="text-[10px] text-indigo-800 font-medium">
                                850399 - Altri servizi ({r.descrizione850399 || '..........'})
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setEditing850399Id(r.key);
                                setEdit850399Label(r.order.costiServizi?.altriServiziNome || r.descrizione850399 || '');
                                setEdit850399Amount(String(r.importo850399 || ''));
                              }}
                              title="Modifica nome/importo 850399 - Altri servizi"
                              className="p-0.5 text-slate-400 hover:text-indigo-700 cursor-pointer print:hidden"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </td>
                    )}

                    <td className="py-2.5 px-3 text-right font-mono font-black text-slate-950 bg-slate-50/70">
                      {fmtEuro(r.totale)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900 text-xs">
                  <td colSpan={3} className="py-3 px-3">
                    TOTALE ({filteredRows.length} Enti · {totals.countFatturati} Fatturati)
                  </td>
                  {isCodeActive('850252') && (
                    <td className="py-3 px-3 text-right font-mono">{fmtEuro(totals.t850252)}</td>
                  )}
                  {isCodeActive('850354') && (
                    <td className="py-3 px-3 text-right font-mono">{fmtEuro(totals.t850354)}</td>
                  )}
                  {isCodeActive('850244') && (
                    <td className="py-3 px-3 text-right font-mono">{fmtEuro(totals.t850244)}</td>
                  )}
                  {isCodeActive('850399') && (
                    <td className="py-3 px-3 text-right font-mono">{fmtEuro(totals.t850399)}</td>
                  )}
                  <td className="py-3 px-3 text-right font-mono text-sm text-blue-900">
                    {fmtEuro(totals.grandTotal)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* SECTION 3: COMPOSIZIONE ORDINI (Da quali ordini & codici è composto l'importo) */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-4 py-3 bg-indigo-950 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-indigo-300" />
            <span>Composizione Ordini — Da quali ordini è composto ({componentOrders.length} voci)</span>
          </div>
          <span className="text-[11px] text-indigo-200 font-bold">
            Totale Voci Selezionate: {fmtEuro(componentOrders.reduce((s, c) => s + c.importo, 0))}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-slate-800 text-[11px] font-bold uppercase">
                <th className="py-2.5 px-3">ID Ordine</th>
                <th className="py-2.5 px-3">Ente / Comune</th>
                <th className="py-2.5 px-3">Anno & Trimestre</th>
                <th className="py-2.5 px-3">Data Inserimento</th>
                <th className="py-2.5 px-3">Codice Servizio</th>
                <th className="py-2.5 px-3">Dettaglio / Anni / Spot</th>
                <th className="py-2.5 px-3 text-center">Stato Fatturazione</th>
                <th className="py-2.5 px-3 text-right">Importo (€)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {componentOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Nessun ordine componente trovato per i filtri selezionati.
                  </td>
                </tr>
              ) : (
                componentOrders.map((c, idx) => {
                  const qName = TRIMESTRI.find((t) => t.id === c.trimestre)?.nome || c.trimestre;
                  return (
                    <tr key={`${c.id}-${c.codiceDesc}-${idx}`} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600">{c.id}</td>
                      <td className="py-2 px-3 font-bold text-slate-900">
                        {onSelectOrderDetail ? (
                          <button
                            type="button"
                            onClick={() => onSelectOrderDetail(c.orderRef)}
                            className="text-left text-blue-900 hover:text-blue-600 hover:underline cursor-pointer"
                          >
                            {c.comune}
                          </button>
                        ) : (
                          c.comune
                        )}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-700">
                        <span className="font-mono font-bold">{c.anno}</span> · {qName}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600">{c.dataInserimento}</td>
                      <td className="py-2 px-3 font-bold text-indigo-950">{c.codiceDesc}</td>
                      <td className="py-2 px-3 text-[11px] text-slate-700">{c.dettaglioServizio}</td>
                      <td className="py-2 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.isFatturato ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}>
                          {c.isFatturato ? `Fatturato (${c.dataFattura})` : 'Da fatturare'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                        {fmtEuro(c.importo)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
