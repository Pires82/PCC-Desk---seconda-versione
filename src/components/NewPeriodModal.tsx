import React, { useState } from 'react';
import { Order, Trimestre, TRIMESTRI } from '../types';
import { cleanComuneName, advanceYearRange } from '../utils/emailRenderer';
import { checkServiceCoversYear, shouldOrderRollOver } from '../utils/rolloverEngine';
import { X, Calendar, Check, ArrowRight, RefreshCw, AlertCircle, Shield } from 'lucide-react';

interface NewPeriodModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  currentYear: number;
  currentQuarter: Trimestre;
  onGenerateNewPeriod: (
    newYear: number,
    newQuarter: Trimestre,
    ordersToRollover: Order[]
  ) => void;
}

export const NewPeriodModal: React.FC<NewPeriodModalProps> = ({
  isOpen,
  onClose,
  orders,
  currentYear,
  currentQuarter,
  onGenerateNewPeriod,
}) => {
  const [targetYear, setTargetYear] = useState<number>(currentYear + 1);
  const [targetQuarter, setTargetQuarter] = useState<Trimestre>('T1_APRILE');
  const [creationType, setCreationType] = useState<'new_year' | 'next_quarter'>('new_year');

  // Find unique municipalities from current dataset
  const uniqueComuniMap = new Map<string, Order>();
  orders.forEach((o) => {
    // Keep most recent version of this municipality
    if (!uniqueComuniMap.has(o.nomeComune)) {
      uniqueComuniMap.set(o.nomeComune, o);
    }
  });
  const uniqueOrders = Array.from(uniqueComuniMap.values()).sort((a, b) => {
    return cleanComuneName(a.nomeComune).localeCompare(cleanComuneName(b.nomeComune), 'it', { sensitivity: 'base' });
  });

  const [selectionError, setSelectionError] = useState<string | null>(null);

  // Pre-select orders eligible for targetYear/targetQuarter
  const [selectedOrderIds, setSelectedOrderIds] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    uniqueOrders.forEach((o) => {
      map[o.id] = shouldOrderRollOver(o, currentYear + 1, 'T1_APRILE', currentYear, orders);
    });
    return map;
  });

  if (!isOpen) return null;

  const handleTypeChange = (type: 'new_year' | 'next_quarter') => {
    setCreationType(type);
    setSelectionError(null);
    if (type === 'next_quarter') {
      let nextYr = currentYear;
      let nextQ: Trimestre = 'T2_LUGLIO';
      if (currentQuarter === 'T1_APRILE') nextQ = 'T2_LUGLIO';
      else if (currentQuarter === 'T2_LUGLIO') nextQ = 'T3_OTTOBRE';
      else if (currentQuarter === 'T3_OTTOBRE') nextQ = 'T4_GENNAIO';
      else {
        nextYr = currentYear + 1;
        nextQ = 'T1_APRILE';
      }
      setTargetYear(nextYr);
      setTargetQuarter(nextQ);

      const map: Record<string, boolean> = {};
      uniqueOrders.forEach((o) => {
        map[o.id] = shouldOrderRollOver(o, nextYr, nextQ, currentYear, orders);
      });
      setSelectedOrderIds(map);
    } else {
      const nextYr = currentYear + 1;
      setTargetYear(nextYr);
      setTargetQuarter('T1_APRILE');
      const map: Record<string, boolean> = {};
      uniqueOrders.forEach((o) => {
        map[o.id] = shouldOrderRollOver(o, nextYr, 'T1_APRILE', currentYear, orders);
      });
      setSelectedOrderIds(map);
    }
  };

  const handleTargetYearChange = (yr: number) => {
    setTargetYear(yr);
    setSelectionError(null);
    const map: Record<string, boolean> = {};
    uniqueOrders.forEach((o) => {
      map[o.id] = shouldOrderRollOver(o, yr, targetQuarter, currentYear, orders);
    });
    setSelectedOrderIds(map);
  };

  const toggleSelectOrder = (id: string) => {
    setSelectionError(null);
    setSelectedOrderIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSelectAll = (check: boolean) => {
    setSelectionError(null);
    const map: Record<string, boolean> = {};
    uniqueOrders.forEach((o) => {
      map[o.id] = check;
    });
    setSelectedOrderIds(map);
  };

  const handleGenerate = () => {
    const selectedOrders = uniqueOrders.filter((o) => selectedOrderIds[o.id]);
    if (selectedOrders.length === 0) {
      setSelectionError('Seleziona almeno un comune da includere nel nuovo foglio.');
      return;
    }

    onGenerateNewPeriod(targetYear, targetQuarter, selectedOrders);
    onClose();
  };

  const eligibleCount = uniqueOrders.filter((o) => selectedOrderIds[o.id]).length;

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-2xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Genera Nuovo Foglio di Lavorazione Pulito
              </h3>
              <p className="text-xs text-slate-500">
                Lavorazioni trimestrali (al 31/03, 30/06, 30/09, 31/12) con riporto automatico pluriennale.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs">
          {/* Step 1: Type Selection */}
          <div>
            <label className="block font-semibold text-slate-800 mb-2">
              Tipo di Creazione Periodo
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleTypeChange('new_year')}
                className={`p-3 rounded-lg border text-left transition ${
                  creationType === 'new_year'
                    ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="font-bold text-slate-900">Nuovo Anno Completo (es. {currentYear + 1})</div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Crea il 1° Trimestre pulito (al 31/03) con i comuni che hanno acquistato allineamenti per gli anni futuri.
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleTypeChange('next_quarter')}
                className={`p-3 rounded-lg border text-left transition ${
                  creationType === 'next_quarter'
                    ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="font-bold text-slate-900">Prossimo Trimestre nello Stesso Anno</div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Genera il foglio pulito per il trimestre successivo (es. al 30/06, al 30/09 o al 31/12).
                </div>
              </button>
            </div>
          </div>

          {/* Period Parameters */}
          <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Anno di Destinazione
              </label>
              <input
                type="number"
                value={targetYear}
                onChange={(e) => handleTargetYearChange(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Trimestre di Partenza (Data Situazione)
              </label>
              <select
                value={targetQuarter}
                onChange={(e) => setTargetQuarter(e.target.value as Trimestre)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {TRIMESTRI.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.nome} (al {tr.dataFotografia})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Clean sheet explanation rules */}
          <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200/80 text-[11px] text-blue-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 text-blue-600" />
              <span>Cosa include il "Foglio Pulito":</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-slate-700">
              <li>I dati base rimangono: Ente, Anni da allineare, Credenziali (SPID / Standard), Referenti e Contatti multipli.</li>
              <li><strong className="text-amber-800">Materiale reimpostato su DA RICEVERE (&quot;-&quot;) per tutti</strong>: Non pagate (-), 003 (-), Password (-), Export (-).</li>
              <li><strong className="text-slate-800">Data e ora invio mail attivazione</strong>: Azzerata (in attesa di nuovo invio per il trimestre).</li>
              <li><strong className="text-emerald-800">Ribaltamento non distruttivo</strong>: Gli enti già presenti nel periodo di destinazione restano intatti e i nuovi ricevono ID progressivi successivi.</li>
            </ul>
          </div>

          {/* Comuni list with selection */}
          {selectionError && (
            <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-[11px] font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{selectionError}</span>
            </div>
          )}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">
                Comuni da Includere ({eligibleCount} selezionati su {uniqueOrders.length}):
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectAll(true)}
                  className="text-blue-600 hover:text-blue-800 text-[11px]"
                >
                  Seleziona Tutti
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => handleSelectAll(false)}
                  className="text-slate-500 hover:text-slate-700 text-[11px]"
                >
                  Deseleziona
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg max-h-56 overflow-y-auto divide-y divide-slate-100">
              {uniqueOrders.map((o) => {
                const coversAll = checkServiceCoversYear(o.anniAllineare, targetYear);
                const coversScad = checkServiceCoversYear(o.anniScadenze, targetYear);
                const covers = coversAll || coversScad;
                const isChecked = Boolean(selectedOrderIds[o.id]);
                const cleanNameLower = cleanComuneName(o.nomeComune).toLowerCase();
                const alreadyExistsInTarget = orders.some(
                  (ex) =>
                    !ex.cestinato &&
                    ex.annoCompetenza === targetYear &&
                    ex.trimestre === targetQuarter &&
                    cleanComuneName(ex.nomeComune).toLowerCase() === cleanNameLower
                );

                return (
                  <label
                    key={o.id}
                    className="flex items-center justify-between p-2.5 hover:bg-slate-50 cursor-pointer text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectOrder(o.id)}
                        className="rounded text-blue-600 focus:ring-blue-500"
                      />
                      <div>
                        <div className="font-bold text-slate-900">{o.nomeComune}</div>
                        <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1.5 flex-wrap">
                          <span>Anni: {coversAll || o.anniAllineare !== '-' ? o.anniAllineare : o.anniScadenze}</span>
                          {targetYear !== currentYear && covers && (
                            <span className="text-blue-700 font-bold bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">
                              ➜ Diventa nel {targetYear}:{' '}
                              {coversAll
                                ? advanceYearRange(o.anniAllineare, targetYear)
                                : advanceYearRange(o.anniScadenze, targetYear)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {alreadyExistsInTarget && (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-blue-100 text-blue-800">
                          Già presente (intatto)
                        </span>
                      )}
                      {covers ? (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-100 text-emerald-800">
                          Copre {targetYear}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 text-[10px] font-medium rounded-md bg-slate-100 text-slate-600">
                          Non programmato per {targetYear}
                        </span>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-4 px-6 border-t border-slate-100 bg-slate-50/50">
          <div className="text-xs text-slate-500">
            Verranno generati <span className="font-bold text-slate-900">{eligibleCount}</span> record puliti per il {targetYear} ({TRIMESTRI.find(t => t.id === targetQuarter)?.nome}).
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition"
            >
              Annulla
            </button>
            <button
              type="button"
              onClick={handleGenerate}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>Genera Foglio Pulito</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
