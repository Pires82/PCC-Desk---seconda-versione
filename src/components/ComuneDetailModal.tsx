import React, { useState, useMemo } from 'react';
import { Order, EmailLog, TRIMESTRI, DiaryEntry } from '../types';
import { cleanComuneName } from '../utils/emailRenderer';
import { formatNowIT } from '../utils/diaryTracker';
import { exportStatsAsColoredXLSX } from '../utils/xlsxExport';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  X,
  Edit2,
  Mail,
  User,
  Phone,
  Shield,
  Calendar,
  Clock,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Euro,
  Plus,
  Send,
  History,
  Tag,
  BarChart3,
  FileSpreadsheet,
} from 'lucide-react';

interface ComuneDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order | null;
  allOrders?: Order[];
  allLogs: EmailLog[];
  onEditOrder: (order: Order) => void;
  onOpenSendEmail: (order: Order) => void;
  onUpdateOrder: (order: Order) => void;
}

const QUARTER_RANK: Record<string, number> = {
  T1_APRILE: 1,
  T2_LUGLIO: 2,
  T3_OTTOBRE: 3,
  T4_GENNAIO: 4,
};

export const ComuneDetailModal: React.FC<ComuneDetailModalProps> = ({
  isOpen,
  onClose,
  order,
  allOrders = [],
  allLogs,
  onEditOrder,
  onOpenSendEmail,
  onUpdateOrder,
}) => {
  const [showPass, setShowPass] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'diario' | 'statistiche'>('diario');
  const [diaryFilter, setDiaryFilter] = useState<'all' | 'lavorazione' | 'email' | 'modifica' | 'fatturazione'>('all');
  const [manualNote, setManualNote] = useState('');

  const cleanName = order ? cleanComuneName(order.nomeComune) : '';

  const relatedLogs = useMemo(() => {
    if (!order) return [];
    const target = cleanName.toLowerCase();
    return allLogs.filter((l) => {
      const lc = cleanComuneName(l.comune).toLowerCase();
      return lc === target || (order.emails || []).includes(l.email);
    });
  }, [order, allLogs, cleanName]);

  // All orders belonging to this Comune across all years & quarters
  const entityAllOrders = useMemo(() => {
    if (!order) return [];
    const source = allOrders.length > 0 ? allOrders : [order];
    const target = cleanName.toLowerCase();
    return source
      .filter((o) => cleanComuneName(o.nomeComune).toLowerCase() === target)
      .sort((a, b) => {
        if (b.annoCompetenza !== a.annoCompetenza) return b.annoCompetenza - a.annoCompetenza;
        return (QUARTER_RANK[b.trimestre] || 0) - (QUARTER_RANK[a.trimestre] || 0);
      });
  }, [order, allOrders, cleanName]);

  // Yearly deduplicated billing stats for this Comune
  const entityYearlyStats = useMemo(() => {
    const byYear = new Map<number, Order>();
    for (const o of entityAllOrders) {
      const prev = byYear.get(o.annoCompetenza);
      if (!prev) {
        byYear.set(o.annoCompetenza, o);
      } else {
        const prevCost =
          (prev.costiServizi?.importoArretrati || 0) +
          (prev.costiServizi?.importoAllineamento || 0) +
          (prev.costiServizi?.importoScadenze || 0) +
          (prev.costiServizi?.importoAltriServizi || 0) +
          (prev.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0);
        const curCost =
          (o.costiServizi?.importoArretrati || 0) +
          (o.costiServizi?.importoAllineamento || 0) +
          (o.costiServizi?.importoScadenze || 0) +
          (o.costiServizi?.importoAltriServizi || 0) +
          (o.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0);
        if (curCost > 0 && prevCost === 0) {
          byYear.set(o.annoCompetenza, {
            ...o,
            dataFattura: o.dataFattura || prev.dataFattura,
            arretratiFatturati: Boolean(o.arretratiFatturati || prev.arretratiFatturati),
          });
        } else {
          byYear.set(o.annoCompetenza, {
            ...prev,
            dataFattura: prev.dataFattura || o.dataFattura,
            arretratiFatturati: Boolean(prev.arretratiFatturati || o.arretratiFatturati),
          });
        }
      }
    }

    const rows = Array.from(byYear.values())
      .map((o) => {
        const c = o.costiServizi || {};
        const spotSum = (o.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0);
        const t850252 = Number(c.importoArretrati) || 0;
        const t850354 = Number(c.importoAllineamento) || 0;
        const t850244 = Number(c.importoScadenze) || 0;
        const t850399 = (Number(c.importoAltriServizi) || 0) + spotSum;
        const totale = t850252 + t850354 + t850244 + t850399;
        const isFatturato = Boolean(o.dataFattura && o.dataFattura.trim()) || Boolean(o.arretratiFatturati);
        const descrSpot = [c.altriServiziNome, ...(o.altriServizi || []).map((s) => s.nome)].filter(Boolean).join(', ');
        return {
          order: o,
          anno: o.annoCompetenza,
          t850252,
          t850354,
          t850244,
          t850399,
          totale,
          isFatturato,
          dataFattura: o.dataFattura || (o.arretratiFatturati ? 'Arretrati Fatturati' : ''),
          anniArretrati: c.anniArretratiCosto || o.anniArretrati || '',
          descrSpot,
        };
      })
      .sort((a, b) => b.anno - a.anno);

    const totals = rows.reduce(
      (acc, r) => {
        acc.t850252 += r.t850252;
        acc.t850354 += r.t850354;
        acc.t850244 += r.t850244;
        acc.t850399 += r.t850399;
        acc.totale += r.totale;
        if (r.isFatturato) acc.fatturato += r.totale;
        else acc.daFatturare += r.totale;
        return acc;
      },
      { t850252: 0, t850354: 0, t850244: 0, t850399: 0, totale: 0, fatturato: 0, daFatturare: 0 }
    );

    return { rows, totals };
  }, [entityAllOrders]);

  const combinedTimeline = useMemo(() => {
    if (!order) return [];
    const items: Array<DiaryEntry & { source: 'diary' | 'email' | 'milestone' }> = [];

    for (const entry of order.storicoModifiche || []) {
      items.push({ ...entry, source: 'diary' });
    }

    for (const log of relatedLogs) {
      items.push({
        id: `EMAIL-${log.id}`,
        dataOra: log.dataInvio,
        isoTs: log.dataInvio,
        tipo: 'email',
        titolo: `Email: ${log.templateNome || log.oggetto}`,
        dettaglio: `A: ${log.email} | Oggetto: ${log.oggetto} | Canale: ${log.canale} (${log.stato})`,
        source: 'email',
      });
    }

    const hasCreation = items.some((i) => i.tipo === 'creazione');
    if (!hasCreation && order.dataInserimento) {
      items.push({
        id: 'MS-CREAZIONE',
        dataOra: order.dataInserimento,
        tipo: 'creazione',
        titolo: 'Data Inserimento Ordine',
        dettaglio: `Ente inserito nel periodo ${order.annoCompetenza} (${TRIMESTRI.find((t) => t.id === order.trimestre)?.nome || order.trimestre})`,
        source: 'milestone',
      });
    }
    if (order.dataOraInizioLavorazione && !items.some((i) => i.dettaglio.includes(order.dataOraInizioLavorazione!))) {
      items.push({
        id: 'MS-INIZIO',
        dataOra: order.dataOraInizioLavorazione,
        tipo: 'lavorazione',
        titolo: 'Inizio Lavorazione',
        dettaglio: `Avvio lavorazione registrato alle ${order.dataOraInizioLavorazione}`,
        source: 'milestone',
      });
    }

    return items.filter((item) => {
      if (diaryFilter === 'all') return true;
      if (diaryFilter === 'lavorazione') return item.tipo === 'lavorazione' || item.tipo === 'materiale';
      if (diaryFilter === 'email') return item.tipo === 'email';
      if (diaryFilter === 'fatturazione') return item.tipo === 'fatturazione';
      if (diaryFilter === 'modifica') return item.tipo === 'modifica' || item.tipo === 'credenziali' || item.tipo === 'nota' || item.tipo === 'creazione';
      return true;
    });
  }, [order, relatedLogs, diaryFilter]);

  if (!isOpen || !order) return null;

  const handleCopy = (val: string, key: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleAddManualDiaryNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualNote.trim()) return;
    const stamp = formatNowIT();
    const entry: DiaryEntry = {
      id: `DRY-MAN-${Date.now()}`,
      dataOra: stamp.dataOra,
      isoTs: stamp.isoTs,
      tipo: 'nota',
      titolo: 'Annotazione Diario',
      dettaglio: manualNote.trim(),
    };
    onUpdateOrder({
      ...order,
      storicoModifiche: [entry, ...(order.storicoModifiche || [])].slice(0, 150),
    });
    setManualNote('');
  };

  const formatEuro = (n?: number) =>
    typeof n === 'number' && n > 0
      ? `€ ${n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : '€ 0,00';

  const handleExportComuneExcel = async () => {
    await exportStatsAsColoredXLSX({
      filename: `Statistiche_${cleanName.replace(/\s+/g, '_')}.xlsx`,
      yearLabel: 'Storico_Ente',
      yearlySummary: entityYearlyStats.rows.map((r) => ({
        anno: r.anno,
        entiCount: 1,
        ordersCount: entityAllOrders.filter((o) => o.annoCompetenza === r.anno).length,
        t850252: r.t850252,
        t850354: r.t850354,
        t850244: r.t850244,
        t850399: r.t850399,
        fatturatoTot: r.isFatturato ? r.totale : 0,
        daFatturareTot: r.isFatturato ? 0 : r.totale,
        totale: r.totale,
      })),
      entityRows: entityYearlyStats.rows.map((r) => ({
        comune: cleanName,
        anno: r.anno,
        dataInserimento: r.order.dataInserimento || '-',
        isFatturato: r.isFatturato,
        dataFattura: r.dataFattura || '-',
        anniArretrati: r.anniArretrati,
        importo850252: r.t850252,
        importo850354: r.t850354,
        importo850244: r.t850244,
        descrizione850399: r.descrSpot,
        importo850399: r.t850399,
        totale: r.totale,
        gestionale: r.order.gestionale || '-',
      })),
      componentOrders: entityAllOrders.map((o) => {
        const c = o.costiServizi || {};
        const tot =
          (Number(c.importoArretrati) || 0) +
          (Number(c.importoAllineamento) || 0) +
          (Number(c.importoScadenze) || 0) +
          (Number(c.importoAltriServizi) || 0) +
          (o.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0);
        return {
          id: o.id,
          comune: cleanName,
          anno: o.annoCompetenza,
          trimestre: o.trimestre,
          dataInserimento: o.dataInserimento || '-',
          codiceDesc: 'Tutti i codici ordine',
          dettaglioServizio: `Allin: ${o.anniAllineare || '-'} | Scad: ${o.anniScadenze || '-'}`,
          isFatturato: Boolean(o.dataFattura || o.arretratiFatturati),
          dataFattura: o.dataFattura || '-',
          importo: tot,
        };
      }),
      totals: {
        t850252: entityYearlyStats.totals.t850252,
        t850354: entityYearlyStats.totals.t850354,
        t850244: entityYearlyStats.totals.t850244,
        t850399: entityYearlyStats.totals.t850399,
        fatturatoTot: entityYearlyStats.totals.fatturato,
        daFatturareTot: entityYearlyStats.totals.daFatturare,
        grandTotal: entityYearlyStats.totals.totale,
      },
    });
  };

  const handleExportComunePDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(14);
    doc.text(`PCC Desk - Scheda & Statistiche Ente: ${cleanName}`, 14, 15);
    doc.setFontSize(9);
    doc.setTextColor(90);
    doc.text(
      `Storico Fatturato: ${formatEuro(entityYearlyStats.totals.totale)} | Fatturato: ${formatEuro(entityYearlyStats.totals.fatturato)} | Da fatturare: ${formatEuro(entityYearlyStats.totals.daFatturare)}`,
      14,
      21
    );

    autoTable(doc, {
      startY: 26,
      head: [['Anno', '850252 - Arretrati', '850354 - Allineamento', '850244 - Scadenze', '850399 - Altri Servizi', 'Fattura', 'Totale Anno']],
      body: entityYearlyStats.rows.map((r) => [
        String(r.anno),
        formatEuro(r.t850252),
        formatEuro(r.t850354),
        formatEuro(r.t850244),
        formatEuro(r.t850399),
        r.isFatturato ? `Sì (${r.dataFattura})` : 'Da fatturare',
        formatEuro(r.totale),
      ]),
      foot: [[
        'TOTALE STORICO',
        formatEuro(entityYearlyStats.totals.t850252),
        formatEuro(entityYearlyStats.totals.t850354),
        formatEuro(entityYearlyStats.totals.t850244),
        formatEuro(entityYearlyStats.totals.t850399),
        '',
        formatEuro(entityYearlyStats.totals.totale),
      ]],
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [30, 64, 175], textColor: 255 },
      footStyles: { fillColor: [241, 245, 249], textColor: 15, fontStyle: 'bold' },
    });

    doc.save(`Scheda_Statistiche_${cleanName.replace(/\s+/g, '_')}.pdf`);
  };

  const costi = order.costiServizi || {};
  const spotSum = (order.altriServizi || []).reduce((acc, s) => acc + (Number(s.importo) || 0), 0);
  const totaleOrdine =
    (Number(costi.importoArretrati) || 0) +
    (Number(costi.importoAllineamento) || 0) +
    (Number(costi.importoScadenze) || 0) +
    (Number(costi.importoAltriServizi) || 0) +
    spotSum;

  const badgeForType = (tipo: DiaryEntry['tipo']) => {
    switch (tipo) {
      case 'creazione':
        return 'bg-indigo-100 text-indigo-900 border-indigo-200';
      case 'lavorazione':
        return 'bg-emerald-100 text-emerald-900 border-emerald-200';
      case 'materiale':
        return 'bg-amber-100 text-amber-900 border-amber-200';
      case 'email':
        return 'bg-blue-100 text-blue-900 border-blue-200';
      case 'fatturazione':
        return 'bg-purple-100 text-purple-900 border-purple-200';
      case 'credenziali':
        return 'bg-sky-100 text-sky-900 border-sky-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  const trimestreLabel = TRIMESTRI.find((t) => t.id === order.trimestre)?.nome || order.trimestre;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-6xl w-full overflow-hidden flex flex-col max-h-[94vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-base shadow-xs">
              {cleanName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-extrabold text-slate-900">{cleanName}</h2>
                <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-slate-200 text-slate-800">
                  {order.annoCompetenza} · {trimestreLabel}
                </span>
                <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-blue-100 text-blue-900 border border-blue-200">
                  {order.rigaStato || 'InCorso'}
                </span>
                {entityYearlyStats.totals.totale > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-emerald-100 text-emerald-900 border border-emerald-200">
                    Tot. Storico: {formatEuro(entityYearlyStats.totals.totale)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Scheda Anagrafica Completa, Diario Dettagliato (prima → dopo) & Statistiche Fatturato Ente
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSendEmail(order);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Prepara Email</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditOrder(order);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Modifica Scheda Completa</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition cursor-pointer"
              title="Chiudi"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Two-Column Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Left Column (5 cols): Anagrafica, Servizi, Costi, Credenziali, Contatti, Lavorazione */}
          <div className="lg:col-span-5 p-5 space-y-5 bg-slate-50/40 text-xs">
            {/* Servizi & Codici Fatturazione */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Euro className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Servizi Acquistati & Costi ({order.annoCompetenza})</span>
                </h3>
                <span className="text-xs font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  Tot: {formatEuro(totaleOrdine)}
                </span>
              </div>

              <div className="space-y-2 text-[11px]">
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <div>
                    <div className="font-bold text-slate-900">850354 - Allineamento {order.annoCompetenza}</div>
                    <div className="text-slate-500">Anni: <span className="font-mono font-bold text-slate-800">{order.anniAllineare || '-'}</span></div>
                  </div>
                  <span className="font-mono font-bold text-slate-900">{formatEuro(costi.importoAllineamento)}</span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <div>
                    <div className="font-bold text-slate-900">850244 - Scadenze {order.annoCompetenza}</div>
                    <div className="text-slate-500">
                      Anni: <span className="font-mono font-bold text-slate-800">{order.anniScadenze || 'Non acquistato'}</span> ·{' '}
                      <span>Acq: <strong>{order.servizioScadenze?.acquistato || 'No'}</strong></span>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-900">{formatEuro(costi.importoScadenze)}</span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <div>
                    <div className="font-bold text-slate-900">850252 - Arretrati</div>
                    <div className="text-slate-500">
                      Anni: <span className="font-mono font-bold text-slate-800">{costi.anniArretratiCosto || order.anniArretrati || (order.haArretrati ? 'Presenti' : 'Nessuno')}</span>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-900">{formatEuro(costi.importoArretrati)}</span>
                </div>

                <div className="pt-1 space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-slate-900">
                      850399 - Altri servizi {costi.altriServiziNome ? `(${costi.altriServiziNome})` : '(Spot)'}
                    </div>
                    {Number(costi.importoAltriServizi) > 0 && (
                      <span className="font-mono font-bold text-slate-900">{formatEuro(costi.importoAltriServizi)}</span>
                    )}
                  </div>
                  {order.altriServizi && order.altriServizi.length > 0 ? (
                    <div className="space-y-1 pl-2 border-l-2 border-indigo-200 mt-1">
                      {order.altriServizi.map((s) => (
                        <div key={s.id} className="flex items-center justify-between text-[11px] bg-indigo-50/60 px-2 py-1 rounded">
                          <div>
                            <span className="font-bold text-indigo-950">{s.nome}</span>
                            {s.valore && <span className="text-indigo-700 ml-1.5 font-mono">({s.valore})</span>}
                          </div>
                          <span className="font-mono font-bold text-indigo-900">{formatEuro(s.importo)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 italic">Nessun servizio spot inserito</div>
                  )}
                </div>
              </div>
            </div>

            {/* Credenziali & Gestionale */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-blue-600" />
                  <span>Credenziali & Gestionale</span>
                </h3>
                <span className="px-2 py-0.5 bg-slate-100 text-slate-800 font-bold rounded text-[10px]">
                  {order.credenziali?.tipo === 'SPID' ? `SPID ${order.credenziali.spidProvider}` : 'MEF'}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200">
                  <div>
                    <span className="text-slate-500 font-semibold mr-1">User:</span>
                    <span className="font-mono font-bold text-slate-900">{order.credenziali?.nomeUtente || '-'}</span>
                  </div>
                  {order.credenziali?.nomeUtente && (
                    <button
                      type="button"
                      onClick={() => handleCopy(order.credenziali.nomeUtente, 'u')}
                      className="text-slate-500 hover:text-blue-700 cursor-pointer"
                    >
                      {copiedKey === 'u' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200">
                  <div>
                    <span className="text-slate-500 font-semibold mr-1">Pass:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {showPass ? (order.credenziali?.password || '-') : '••••••••'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setShowPass(!showPass)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
                      {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {order.credenziali?.password && (
                      <button
                        type="button"
                        onClick={() => handleCopy(order.credenziali.password, 'p')}
                        className="text-slate-500 hover:text-blue-700 cursor-pointer"
                      >
                        {copiedKey === 'p' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                <div className="pt-1 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 font-semibold">Software Gestionale:</span>
                  <span className="font-bold text-slate-900">{order.gestionale || 'Non impostato'}</span>
                </div>
              </div>
            </div>

            {/* Referenti & Contatti */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
              <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] border-b border-slate-100 pb-2 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-700" />
                <span>Referenti & Contatti</span>
              </h3>

              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase mb-1">Referenti</div>
                {order.referenti?.length > 0 ? (
                  <div className="space-y-1">
                    {order.referenti.map((r, i) => (
                      <div key={r.id || i} className="text-xs font-semibold text-slate-800">
                        {i + 1}. {r.nome} {r.ruolo && <span className="text-slate-500 font-normal">({r.ruolo})</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-slate-400 italic">-</div>
                )}
              </div>

              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase mb-1">Email</div>
                <div className="space-y-1">
                  {(order.emails || []).map((em, i) => (
                    <div key={i} className="flex items-center justify-between bg-slate-50 px-2 py-1 rounded border border-slate-200">
                      <span className="font-mono text-[11px] text-blue-900 break-all">{em}</span>
                      <button type="button" onClick={() => handleCopy(em, `em-${i}`)} className="text-slate-400 hover:text-blue-700 cursor-pointer ml-1">
                        {copiedKey === `em-${i}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                  <Phone className="w-3 h-3" /> Telefoni
                </div>
                {order.telefoni?.length > 0 ? (
                  <div className="space-y-1">
                    {order.telefoni.map((t, i) => (
                      <div key={t.id || i} className="font-mono text-[11px] text-slate-800">
                        <strong>{t.numero}</strong> {t.intestatario && <span className="font-sans text-slate-500">({t.intestatario})</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-slate-400 italic">-</div>
                )}
              </div>
            </div>

            {/* Date & Avanzamento */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-2">
              <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] border-b border-slate-100 pb-2 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                <span>Date Chiave & Lavorazione</span>
              </h3>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                  <div className="text-slate-500">Inserimento Ordine</div>
                  <div className="font-mono font-bold text-slate-900">{order.dataInserimento || '-'}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                  <div className="text-slate-500">Inizio Lavorazione</div>
                  <div className="font-mono font-bold text-emerald-800">{order.dataOraInizioLavorazione || '-'}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded border border-slate-200 space-y-1">
                  <div className="text-slate-500">Mail Attivazione</div>
                  <div className="font-mono font-bold text-blue-900">{order.dataOraAttivazione || '-'}</div>
                  {(order.attivazioniServizi?.allineamento ||
                    order.attivazioniServizi?.scadenze ||
                    order.attivazioniServizi?.altro) && (
                    <div className="flex flex-col gap-0.5 text-[10px] font-mono text-slate-700 pt-0.5">
                      {order.attivazioniServizi?.allineamento && (
                        <span>Allin.: {order.attivazioniServizi.allineamento}</span>
                      )}
                      {order.attivazioniServizi?.scadenze && (
                        <span>Scad.: {order.attivazioniServizi.scadenze}</span>
                      )}
                      {order.attivazioniServizi?.altro && (
                        <span>Altro: {order.attivazioniServizi.altro}</span>
                      )}
                    </div>
                  )}
                </div>
                <div className="p-2 bg-slate-50 rounded border border-slate-200 space-y-1">
                  <div className="text-slate-500">Invio Report</div>
                  <div className="font-mono font-bold text-slate-900">{order.dataOraReport || '-'}</div>
                  {(order.reportServizi?.allineamento || order.reportServizi?.scadenze) && (
                    <div className="flex flex-col gap-0.5 text-[10px] font-mono text-slate-700 pt-0.5">
                      {order.reportServizi?.allineamento && (
                        <span>Rep. Allin.: {order.reportServizi.allineamento}</span>
                      )}
                      {order.reportServizi?.scadenze && (
                        <span>Rep. Scad.: {order.reportServizi.scadenze}</span>
                      )}
                    </div>
                  )}
                </div>
                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                  <div className="text-slate-500">Data Fattura</div>
                  <div className="font-mono font-bold text-amber-900">{order.dataFattura || '-'}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                  <div className="text-slate-500">Finito</div>
                  <div className="font-bold text-slate-900">{order.finito || 'No'}</div>
                </div>
              </div>
              {order.note && (
                <div className="pt-2">
                  <div className="text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                    <FileText className="w-3 h-3" /> Note Scheda
                  </div>
                  <div className="p-2.5 bg-amber-50/60 border border-amber-200 rounded-lg text-slate-800 whitespace-pre-wrap">
                    {order.note}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column (7 cols): Switcher Diario Cronologico | Statistiche Ente */}
          <div className="lg:col-span-7 p-5 flex flex-col space-y-4 bg-white">
            {/* Sub-Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setRightTab('diario')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                    rightTab === 'diario'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Diario Modifiche ({combinedTimeline.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('statistiche')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                    rightTab === 'statistiche'
                      ? 'bg-white text-emerald-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Statistiche Ente ({entityYearlyStats.rows.length} {entityYearlyStats.rows.length === 1 ? 'Anno' : 'Anni'})</span>
                </button>
              </div>
            </div>

            {rightTab === 'diario' ? (
              <>
                <p className="text-[11px] text-slate-500 -mt-1">
                  Ogni modifica riporta cosa c'era prima e il nuovo valore con data e ora esatte (es. <em>Modifica password ... da X a Y</em>).
                </p>

                {/* Filter tabs */}
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg text-[11px]">
                  {[
                    { id: 'all', label: `Tutto (${(order.storicoModifiche?.length || 0) + relatedLogs.length})` },
                    { id: 'lavorazione', label: 'Lavorazione & Materiale' },
                    { id: 'email', label: `Mail Inviate (${relatedLogs.length})` },
                    { id: 'modifica', label: 'Modifiche & Credenziali' },
                    { id: 'fatturazione', label: 'Fatturazione & Costi' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDiaryFilter(tab.id as any)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                        diaryFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Add Manual Note to Diary */}
                <form onSubmit={handleAddManualDiaryNote} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    placeholder="Aggiungi un evento o appunto manuale al diario (es. Chiamato Dott. Rossi, attende 003)..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={!manualNote.trim()}
                    className="flex items-center gap-1 px-3 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 cursor-pointer transition shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Registra</span>
                  </button>
                </form>

                {/* Timeline List */}
                <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 max-h-[520px]">
                  {combinedTimeline.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 text-xs">
                      Nessuna attività registrata per il filtro selezionato. Ogni modifica fatta da ora in poi verrà salvata automaticamente con data, ora, valore precedente e nuovo valore.
                    </div>
                  ) : (
                    combinedTimeline.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white transition flex items-start gap-3"
                      >
                        <div className="mt-0.5 shrink-0">
                          {item.tipo === 'email' ? (
                            <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                              <Send className="w-3.5 h-3.5" />
                            </div>
                          ) : item.tipo === 'fatturazione' ? (
                            <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center">
                              <Euro className="w-3.5 h-3.5" />
                            </div>
                          ) : (
                            <div className="w-7 h-7 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center">
                              <Tag className="w-3.5 h-3.5" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 text-xs">{item.titolo}</span>
                              <span className={`px-1.5 py-0.2 text-[10px] font-bold rounded border uppercase ${badgeForType(item.tipo)}`}>
                                {item.tipo}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-slate-500 flex items-center gap-1 shrink-0">
                              <Clock className="w-3 h-3" />
                              {item.dataOra}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-800 mt-1 break-words leading-relaxed font-medium">
                            {item.dettaglio}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              /* Tab 2: Statistiche & Storico Fatturato Ente (Tutti gli Anni + Ordini Componenti + Export) */
              <div className="space-y-4 overflow-y-auto max-h-[600px] pr-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-600">
                    Riepilogo pluriennale del fatturato di <strong>{cleanName}</strong> per singolo codice e ordini collegati.
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportComuneExcel}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Excel (.xlsx)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportComunePDF}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-rose-600" />
                      <span>PDF</span>
                    </button>
                  </div>
                </div>

                {/* KPI Ente */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-900 text-white">
                    <div className="text-[10px] uppercase text-slate-300 font-bold">Totale Storico Ente</div>
                    <div className="text-base font-black mt-0.5">{formatEuro(entityYearlyStats.totals.totale)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-[10px] uppercase text-emerald-800 font-bold">Già Fatturato</div>
                    <div className="text-base font-black text-emerald-900 mt-0.5">{formatEuro(entityYearlyStats.totals.fatturato)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <div className="text-[10px] uppercase text-amber-800 font-bold">Da Fatturare</div>
                    <div className="text-base font-black text-amber-900 mt-0.5">{formatEuro(entityYearlyStats.totals.daFatturare)}</div>
                  </div>
                </div>

                {/* Yearly Breakdown Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-100 px-3 py-2 text-[11px] font-bold text-slate-800 uppercase">
                    Fatturato per Anno & Codice Servizio
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                          <th className="py-2 px-2.5">Anno</th>
                          <th className="py-2 px-2.5 text-right">850252 Arr.</th>
                          <th className="py-2 px-2.5 text-right">850354 Allin.</th>
                          <th className="py-2 px-2.5 text-right">850244 Scad.</th>
                          <th className="py-2 px-2.5 text-right">850399 Altri</th>
                          <th className="py-2 px-2.5 text-center">Fattura</th>
                          <th className="py-2 px-2.5 text-right">Totale</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {entityYearlyStats.rows.map((r) => (
                          <tr key={r.anno} className="hover:bg-slate-50">
                            <td className="py-2 px-2.5 font-mono font-bold text-slate-900">{r.anno}</td>
                            <td className="py-2 px-2.5 text-right font-mono">{formatEuro(r.t850252)}</td>
                            <td className="py-2 px-2.5 text-right font-mono">{formatEuro(r.t850354)}</td>
                            <td className="py-2 px-2.5 text-right font-mono">{formatEuro(r.t850244)}</td>
                            <td className="py-2 px-2.5 text-right font-mono">
                              <div>{formatEuro(r.t850399)}</div>
                              {r.descrSpot && <div className="text-[9px] text-indigo-700 font-sans">({r.descrSpot})</div>}
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                r.isFatturato ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                              }`}>
                                {r.isFatturato ? r.dataFattura || 'Sì' : 'No'}
                              </span>
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-black text-slate-950">{formatEuro(r.totale)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* All Quarterly Orders for this Comune */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-100 px-3 py-2 text-[11px] font-bold text-slate-800 uppercase">
                    Tutti gli Ordini / Trimestri Collegati ({entityAllOrders.length})
                  </div>
                  <div className="divide-y divide-slate-200">
                    {entityAllOrders.map((o) => {
                      const c = o.costiServizi || {};
                      const sum =
                        (Number(c.importoArretrati) || 0) +
                        (Number(c.importoAllineamento) || 0) +
                        (Number(c.importoScadenze) || 0) +
                        (Number(c.importoAltriServizi) || 0) +
                        (o.altriServizi || []).reduce((s, x) => s + (Number(x.importo) || 0), 0);
                      const qLabel = TRIMESTRI.find((t) => t.id === o.trimestre)?.nome || o.trimestre;
                      return (
                        <div key={o.id} className="p-2.5 text-[11px] flex items-center justify-between gap-2 hover:bg-slate-50">
                          <div>
                            <div className="font-bold text-slate-900">
                              {o.annoCompetenza} · {qLabel} <span className="font-mono text-[10px] text-slate-500">({o.id})</span>
                            </div>
                            <div className="text-slate-600 text-[10px]">
                              Ins: {o.dataInserimento || '-'} · Allin: {o.anniAllineare || '-'} · Scad: {o.anniScadenze || '-'} · Fattura: {o.dataFattura || (o.arretratiFatturati ? 'Arretrati' : 'Da fatturare')}
                            </div>
                          </div>
                          <div className="font-mono font-bold text-slate-900 shrink-0">{formatEuro(sum)}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
