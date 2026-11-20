import React, { useState, useEffect } from 'react';
import { AutomationRule, EmailTemplate, Trimestre, TRIMESTRI } from '../types';
import { X, Calendar, ArrowRight, CheckSquare, Square, RefreshCw, Clock, Sparkles } from 'lucide-react';

interface RuleRolloverModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: AutomationRule[];
  templates: EmailTemplate[];
  currentYear: number;
  currentQuarter: Trimestre;
  onConfirmRollover: (
    rolledRules: AutomationRule[],
    mode: 'create_copies' | 'update_in_place',
    targetYear: number,
    targetQuarter: Trimestre
  ) => void;
}

interface EditableRuleDraft {
  sourceId: string;
  selected: boolean;
  nome: string;
  tipoTrigger: AutomationRule['tipoTrigger'];
  oldDateLabel: string;
  newDataOraProgrammata: string;
  newGiorniOffset: number;
  newOraRicorrente: string;
  newGiornoSettimana: number;
}

const WEEKDAYS = [
  { val: 1, label: 'Lunedì' },
  { val: 2, label: 'Martedì' },
  { val: 3, label: 'Mercoledì' },
  { val: 4, label: 'Giovedì' },
  { val: 5, label: 'Venerdì' },
  { val: 6, label: 'Sabato' },
  { val: 0, label: 'Domenica' },
];

function getNextQuarterAndYear(q: Trimestre, y: number): { quarter: Trimestre; year: number } {
  switch (q) {
    case 'T1_APRILE':
      return { quarter: 'T2_LUGLIO', year: y };
    case 'T2_LUGLIO':
      return { quarter: 'T3_OTTOBRE', year: y };
    case 'T3_OTTOBRE':
      return { quarter: 'T4_GENNAIO', year: y };
    case 'T4_GENNAIO':
    default:
      return { quarter: 'T1_APRILE', year: y + 1 };
  }
}

function getQuarterStartDate(q: Trimestre, y: number): string {
  switch (q) {
    case 'T1_APRILE':
      return `${y}-04-01`;
    case 'T2_LUGLIO':
      return `${y}-07-01`;
    case 'T3_OTTOBRE':
      return `${y}-10-01`;
    case 'T4_GENNAIO':
      return `${y + 1}-01-07`;
  }
}

function getQuarterShortLabel(q: Trimestre): string {
  return TRIMESTRI.find((t) => t.id === q)?.nome || q;
}

function shiftDatetimeLocal(
  raw: string | undefined,
  rolloverKind: 'quarter' | 'year',
  targetQuarter: Trimestre,
  targetYear: number,
  fallbackTime = '09:30'
): string {
  const defaultDate = getQuarterStartDate(targetQuarter, targetYear);
  if (!raw || !raw.trim()) {
    return `${defaultDate}T${fallbackTime}`;
  }
  // Support YYYY-MM-DDTHH:mm
  const parsed = new Date(raw);
  if (isNaN(parsed.getTime())) {
    return `${defaultDate}T${fallbackTime}`;
  }
  const shifted = new Date(parsed.getTime());
  if (rolloverKind === 'quarter') {
    shifted.setMonth(shifted.getMonth() + 3);
  } else {
    shifted.setFullYear(targetYear);
  }
  const yyyy = shifted.getFullYear();
  const mm = String(shifted.getMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getDate()).padStart(2, '0');
  const hh = String(shifted.getHours()).padStart(2, '0');
  const min = String(shifted.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function buildUpdatedRuleName(
  origName: string,
  prevYear: number,
  targetYear: number,
  targetQuarter: Trimestre
): string {
  const qShort = getQuarterShortLabel(targetQuarter);
  let nextName = origName;
  if (prevYear !== targetYear && nextName.includes(String(prevYear))) {
    nextName = nextName.replace(new RegExp(String(prevYear), 'g'), String(targetYear));
  }
  // Replace existing "[1° Trimestre ...]" suffix if present, otherwise keep clean
  nextName = nextName.replace(/\s*\([1-4]° Trimestre[^)]*\)\s*$/i, '').trim();
  return `${nextName} (${qShort} ${targetYear})`;
}

export const RuleRolloverModal: React.FC<RuleRolloverModalProps> = ({
  isOpen,
  onClose,
  rules,
  templates,
  currentYear,
  currentQuarter,
  onConfirmRollover,
}) => {
  const [rolloverKind, setRolloverKind] = useState<'quarter' | 'year'>('quarter');
  const [targetYear, setTargetYear] = useState<number>(currentYear);
  const [targetQuarter, setTargetQuarter] = useState<Trimestre>('T2_LUGLIO');
  const [applyMode, setApplyMode] = useState<'create_copies' | 'update_in_place'>('create_copies');
  const [resetCounters, setResetCounters] = useState<boolean>(true);
  const [activateRolled, setActivateRolled] = useState<boolean>(true);
  const [drafts, setDrafts] = useState<EditableRuleDraft[]>([]);

  const rebuildDrafts = (
    kind: 'quarter' | 'year',
    tYear: number,
    tQuarter: Trimestre
  ) => {
    setDrafts(
      rules.map((r) => ({
        sourceId: r.id,
        selected: true,
        nome: buildUpdatedRuleName(r.nome, r.annoCompetenza || currentYear, tYear, tQuarter),
        tipoTrigger: r.tipoTrigger,
        oldDateLabel:
          r.dataOraProgrammata?.replace('T', ' ') ||
          (r.oraRicorrente ? `Ore ${r.oraRicorrente}` : r.giorniOffset ? `${r.giorniOffset} gg pre-scad.` : 'Non impostata'),
        newDataOraProgrammata: shiftDatetimeLocal(
          r.dataOraProgrammata,
          kind,
          tQuarter,
          tYear,
          r.oraRicorrente || '09:30'
        ),
        newGiorniOffset: r.giorniOffset || 3,
        newOraRicorrente: r.oraRicorrente || '09:30',
        newGiornoSettimana: r.giornoSettimana ?? 1,
      }))
    );
  };

  useEffect(() => {
    if (!isOpen) return;
    const nextQ = getNextQuarterAndYear(currentQuarter, currentYear);
    setRolloverKind('quarter');
    setTargetYear(nextQ.year);
    setTargetQuarter(nextQ.quarter);
    setApplyMode('create_copies');
    setResetCounters(true);
    setActivateRolled(true);
    rebuildDrafts('quarter', nextQ.year, nextQ.quarter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentYear, currentQuarter, rules]);

  if (!isOpen) return null;

  const handleKindChange = (kind: 'quarter' | 'year') => {
    setRolloverKind(kind);
    if (kind === 'quarter') {
      const nextQ = getNextQuarterAndYear(currentQuarter, currentYear);
      setTargetYear(nextQ.year);
      setTargetQuarter(nextQ.quarter);
      rebuildDrafts('quarter', nextQ.year, nextQ.quarter);
    } else {
      const nextY = currentYear + 1;
      setTargetYear(nextY);
      setTargetQuarter('T1_APRILE');
      rebuildDrafts('year', nextY, 'T1_APRILE');
    }
  };

  const handlePeriodChange = (nextY: number, nextQ: Trimestre) => {
    setTargetYear(nextY);
    setTargetQuarter(nextQ);
    rebuildDrafts(rolloverKind, nextY, nextQ);
  };

  const toggleAll = (checked: boolean) => {
    setDrafts((prev) => prev.map((d) => ({ ...d, selected: checked })));
  };

  const updateDraft = (idx: number, patch: Partial<EditableRuleDraft>) => {
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  };

  const selectedCount = drafts.filter((d) => d.selected).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = drafts.filter((d) => d.selected);
    if (chosen.length === 0) {
      alert('Seleziona almeno una regola da ribaltare.');
      return;
    }

    const stamp = Date.now().toString().slice(-5);
    const rolledRules: AutomationRule[] = chosen.map((d, idx) => {
      const orig = rules.find((r) => r.id === d.sourceId)!;
      const dtTime = d.newDataOraProgrammata.includes('T')
        ? d.newDataOraProgrammata.split('T')[1].slice(0, 5)
        : d.newOraRicorrente;

      return {
        ...orig,
        id:
          applyMode === 'create_copies'
            ? `RUL-${targetYear}-${targetQuarter.slice(0, 2)}-${stamp}${idx + 1}`
            : orig.id,
        nome: d.nome.trim() || orig.nome,
        attiva: activateRolled ? true : orig.attiva,
        annoCompetenza: targetYear,
        trimestre: targetQuarter,
        dataOraProgrammata: d.newDataOraProgrammata || undefined,
        giorniOffset: d.tipoTrigger === 'giorni_prima_scadenza' ? d.newGiorniOffset : orig.giorniOffset,
        oraRicorrente:
          d.tipoTrigger === 'ricorrente_settimanale'
            ? d.newOraRicorrente
            : dtTime || orig.oraRicorrente,
        giornoSettimana:
          d.tipoTrigger === 'ricorrente_settimanale'
            ? d.newGiornoSettimana
            : orig.giornoSettimana,
        ultimoControllo: resetCounters ? '' : orig.ultimoControllo,
        totaleInvii: resetCounters ? 0 : orig.totaleInvii,
      };
    });

    onConfirmRollover(rolledRules, applyMode, targetYear, targetQuarter);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-4xl w-full overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center border border-indigo-200">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Ribalta Automazione tra Trimestri o Anni
              </h3>
              <p className="text-xs text-slate-500">
                Trasferisci le regole nel nuovo periodo e imposta subito le nuove date e gli orari di invio.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {/* Step 1: Tipo Ribaltamento & Periodo Destinazione */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="space-y-2">
              <label className="block font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                1. Tipo di Ribaltamento
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleKindChange('quarter')}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    rolloverKind === 'quarter'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Fra Trimestri (+3 mesi)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleKindChange('year')}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    rolloverKind === 'year'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Fra Anni (+1 anno)</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Periodo attuale del gestionale: <strong>{getQuarterShortLabel(currentQuarter)} {currentYear}</strong>
              </p>
            </div>

            <div className="space-y-2">
              <label className="block font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                2. Nuovo Periodo di Destinazione
              </label>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <span className="block text-[10px] text-slate-500 mb-0.5">Anno</span>
                  <input
                    type="number"
                    min={2020}
                    max={2100}
                    value={targetYear}
                    onChange={(e) =>
                      handlePeriodChange(parseInt(e.target.value, 10) || currentYear, targetQuarter)
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-bold text-slate-900"
                  />
                </div>
                <div className="col-span-2">
                  <span className="block text-[10px] text-slate-500 mb-0.5">Trimestre</span>
                  <select
                    value={targetQuarter}
                    onChange={(e) =>
                      handlePeriodChange(targetYear, e.target.value as Trimestre)
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-slate-900"
                  >
                    {TRIMESTRI.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nome} (al {t.dataFotografia})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Step 2: Modalità di applicazione */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label
              className={`p-3 rounded-lg border cursor-pointer transition flex items-start gap-2.5 ${
                applyMode === 'create_copies'
                  ? 'bg-blue-50/70 border-blue-400 ring-1 ring-blue-300'
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="applyMode"
                checked={applyMode === 'create_copies'}
                onChange={() => setApplyMode('create_copies')}
                className="mt-0.5"
              />
              <div>
                <div className="font-bold text-slate-900">Crea nuove regole per il nuovo periodo (Consigliato)</div>
                <div className="text-[11px] text-slate-500">
                  Mantiene lo storico delle regole precedenti e crea le nuove regole con le nuove date impostate sotto.
                </div>
              </div>
            </label>

            <label
              className={`p-3 rounded-lg border cursor-pointer transition flex items-start gap-2.5 ${
                applyMode === 'update_in_place'
                  ? 'bg-amber-50/70 border-amber-400 ring-1 ring-amber-300'
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="applyMode"
                checked={applyMode === 'update_in_place'}
                onChange={() => setApplyMode('update_in_place')}
                className="mt-0.5"
              />
              <div>
                <div className="font-bold text-slate-900">Aggiorna direttamente le regole esistenti</div>
                <div className="text-[11px] text-slate-500">
                  Sovrascrive le regole selezionate con le nuove date e il nuovo trimestre/anno.
                </div>
              </div>
            </label>
          </div>

          {/* Global Checkboxes */}
          <div className="flex flex-wrap items-center gap-6 px-3 py-2 bg-slate-50 rounded-lg border border-slate-200">
            <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={resetCounters}
                onChange={(e) => setResetCounters(e.target.checked)}
                className="rounded text-indigo-600"
              />
              <span>Azzera contatore invii eseguiti (riparti da 0)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={activateRolled}
                onChange={(e) => setActivateRolled(e.target.checked)}
                className="rounded text-indigo-600"
              />
              <span>Imposta automaticamente come "Attive"</span>
            </label>
          </div>

          {/* Step 3: Impostazione Nuove Date per ogni Regola */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-indigo-600" />
                <span>3. Imposta le Nuove Date & Orari per ciascuna Regola ({selectedCount}/{drafts.length} selezionate)</span>
              </h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleAll(true)}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Seleziona tutte
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => toggleAll(false)}
                  className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  Deseleziona tutte
                </button>
              </div>
            </div>

            {drafts.length === 0 ? (
              <div className="p-6 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Nessuna regola configurata da ribaltare. Crea prima almeno una regola di automazione.
              </div>
            ) : (
              <div className="space-y-2.5">
                {drafts.map((d, idx) => {
                  const orig = rules.find((r) => r.id === d.sourceId);
                  const tpl = templates.find((t) => t.id === orig?.templateId);

                  return (
                    <div
                      key={d.sourceId}
                      className={`p-3.5 rounded-xl border transition ${
                        d.selected
                          ? 'bg-white border-indigo-200 shadow-2xs'
                          : 'bg-slate-50 border-slate-200 opacity-55'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                        {/* Checkbox + Name */}
                        <div className="flex items-start gap-2.5 flex-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => updateDraft(idx, { selected: !d.selected })}
                            className="mt-1 text-indigo-600 cursor-pointer shrink-0"
                          >
                            {d.selected ? (
                              <CheckSquare className="w-4 h-4" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                          </button>

                          <div className="flex-1 min-w-0 space-y-1">
                            <input
                              type="text"
                              value={d.nome}
                              disabled={!d.selected}
                              onChange={(e) => updateDraft(idx, { nome: e.target.value })}
                              className="w-full px-2.5 py-1 text-xs font-bold text-slate-900 border border-slate-300 rounded-md focus:outline-hidden focus:border-indigo-500"
                            />
                            <div className="flex items-center gap-2 text-[10px] text-slate-500 flex-wrap">
                              <span className="font-semibold text-slate-700">
                                Modello: {tpl?.nome || orig?.templateId}
                              </span>
                              <span>·</span>
                              <span className="font-mono">
                                Precedente: {d.oldDateLabel}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* New Date/Time Editor */}
                        <div className="flex items-center gap-2 flex-wrap lg:justify-end shrink-0">
                          <ArrowRight className="w-3.5 h-3.5 text-indigo-500 hidden lg:block" />

                          {d.tipoTrigger === 'ricorrente_settimanale' ? (
                            <div className="flex items-center gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Giorno Settimana
                                </label>
                                <select
                                  value={d.newGiornoSettimana}
                                  disabled={!d.selected}
                                  onChange={(e) =>
                                    updateDraft(idx, {
                                      newGiornoSettimana: parseInt(e.target.value, 10),
                                    })
                                  }
                                  className="px-2 py-1 text-xs border border-indigo-300 rounded-md bg-indigo-50/40 font-semibold"
                                >
                                  {WEEKDAYS.map((w) => (
                                    <option key={w.val} value={w.val}>
                                      {w.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Nuovo Orario
                                </label>
                                <input
                                  type="time"
                                  value={d.newOraRicorrente}
                                  disabled={!d.selected}
                                  onChange={(e) =>
                                    updateDraft(idx, { newOraRicorrente: e.target.value })
                                  }
                                  className="px-2 py-1 text-xs border border-indigo-300 rounded-md bg-indigo-50/40 font-mono font-bold"
                                />
                              </div>
                            </div>
                          ) : d.tipoTrigger === 'giorni_prima_scadenza' ? (
                            <div className="flex items-center gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Giorni prima scadenza
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={60}
                                  value={d.newGiorniOffset}
                                  disabled={!d.selected}
                                  onChange={(e) =>
                                    updateDraft(idx, {
                                      newGiorniOffset: parseInt(e.target.value, 10) || 1,
                                    })
                                  }
                                  className="w-20 px-2 py-1 text-xs border border-indigo-300 rounded-md bg-indigo-50/40 font-bold text-center"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Nuova Data/Ora Avvio Controllo
                                </label>
                                <input
                                  type="datetime-local"
                                  value={d.newDataOraProgrammata}
                                  disabled={!d.selected}
                                  onChange={(e) =>
                                    updateDraft(idx, { newDataOraProgrammata: e.target.value })
                                  }
                                  className="px-2 py-1 text-xs border border-indigo-300 rounded-md bg-indigo-50/40 font-mono font-semibold"
                                />
                              </div>
                            </div>
                          ) : (
                            <div>
                              <label className="block text-[10px] font-semibold text-indigo-700 mb-0.5">
                                Nuova Data & Ora Programmata *
                              </label>
                              <input
                                type="datetime-local"
                                value={d.newDataOraProgrammata}
                                disabled={!d.selected}
                                required={d.selected}
                                onChange={(e) =>
                                  updateDraft(idx, { newDataOraProgrammata: e.target.value })
                                }
                                className="px-2.5 py-1 text-xs border border-indigo-300 rounded-md bg-indigo-50/50 font-mono font-semibold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500">
            Destinazione: <strong className="text-slate-800">{getQuarterShortLabel(targetQuarter)} {targetYear}</strong>
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={selectedCount === 0}
              className="flex items-center gap-1.5 px-5 py-2 font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition shadow-xs cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Ribalta {selectedCount} Regol{selectedCount === 1 ? 'a' : 'e'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
