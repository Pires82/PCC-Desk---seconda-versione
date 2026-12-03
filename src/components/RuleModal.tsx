import React, { useState, useEffect } from 'react';
import {
  AutomationRule,
  TriggerType,
  EmailTemplate,
  OrderStatus,
  MaterialTriggerCondition,
  M365DispatchMode,
} from '../types';
import { MATERIAL_TRIGGER_CONDITION_OPTIONS } from '../utils/emailRenderer';
import { X, Check, GitBranch, Calendar, AlertTriangle } from 'lucide-react';

interface RuleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (rule: AutomationRule) => void;
  templates: EmailTemplate[];
  initialRule?: AutomationRule | null;
}

export const RuleModal: React.FC<RuleModalProps> = ({
  isOpen,
  onClose,
  onSave,
  templates,
  initialRule,
}) => {
  const [formData, setFormData] = useState<Partial<AutomationRule>>({
    nome: '',
    descrizione: '',
    templateId: templates[0]?.id || '',
    tipoTrigger: 'materiale_non_inviato',
    attiva: true,
    soloPeriodoAttivo: true,
    dataOraProgrammata: '',
    giorniOffset: 7,
    oraRicorrente: '09:30',
    giornoSettimana: 1,
    soloMaterialeNonInviato: true,
    condizioneMateriale: 'qualsiasi_mancante',
    filtroStato: 'Tutti',
    sequenzaId: '',
    sequenzaStep: undefined,
    modalitaInvioM365: 'coda',
    totaleInvii: 0,
  });

  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setFormError(null);
    if (initialRule) {
      setFormData({
        ...initialRule,
        soloPeriodoAttivo: initialRule.soloPeriodoAttivo ?? false,
        modalitaInvioM365: initialRule.modalitaInvioM365 || 'coda',
        condizioneMateriale:
          initialRule.condizioneMateriale ||
          (initialRule.soloMaterialeNonInviato === false ? 'tutti' : 'qualsiasi_mancante'),
      });
    } else {
      const now = new Date();
      now.setDate(now.getDate() + 1);
      const defaultDateStr = now.toISOString().slice(0, 16);

      setFormData({
        nome: '',
        descrizione: '',
        templateId: templates[0]?.id || '',
        tipoTrigger: 'materiale_non_inviato',
        attiva: true,
        soloPeriodoAttivo: true,
        dataOraProgrammata: defaultDateStr,
        giorniOffset: 7,
        oraRicorrente: '09:30',
        giornoSettimana: 1,
        soloMaterialeNonInviato: true,
        condizioneMateriale: 'qualsiasi_mancante',
        filtroStato: 'Tutti',
        sequenzaId: '',
        sequenzaStep: undefined,
        modalitaInvioM365: 'coda',
        totaleInvii: 0,
      });
    }
  }, [initialRule, isOpen, templates]);

  if (!isOpen) return null;

  const hasTemplates = templates.length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasTemplates) {
      setFormError('Crea prima almeno un modello email nella scheda "Modelli".');
      return;
    }
    if (!formData.nome?.trim() || !formData.templateId) {
      setFormError('Per favore inserisci il Nome della regola e seleziona un Modello.');
      return;
    }
    setFormError(null);

    const chosenCond = (formData.condizioneMateriale as MaterialTriggerCondition) || 'qualsiasi_mancante';
    const seqStep = formData.sequenzaStep ? Number(formData.sequenzaStep) : undefined;
    const ruleToSave: AutomationRule = {
      id: initialRule ? initialRule.id : `RUL-${Date.now().toString().slice(-5)}`,
      nome: formData.nome || '',
      descrizione: formData.descrizione || '',
      templateId: formData.templateId || templates[0]?.id || '',
      tipoTrigger: (formData.tipoTrigger as TriggerType) || 'materiale_non_inviato',
      attiva: formData.attiva ?? true,
      annoCompetenza: initialRule?.annoCompetenza,
      trimestre: initialRule?.trimestre,
      soloPeriodoAttivo: Boolean(formData.soloPeriodoAttivo),
      dataOraProgrammata: formData.dataOraProgrammata,
      giorniOffset: formData.giorniOffset !== undefined ? Number(formData.giorniOffset) : undefined,
      oraRicorrente: formData.oraRicorrente,
      giornoSettimana: formData.giornoSettimana,
      soloMaterialeNonInviato:
        chosenCond !== 'tutti' &&
        chosenCond !== 'materiale_completo' &&
        chosenCond !== 'acquistato_scadenze' &&
        chosenCond !== 'acquistato_allineamento' &&
        chosenCond !== 'acquistato_altri_servizi',
      condizioneMateriale: chosenCond,
      filtroStato: formData.filtroStato || 'Tutti',
      comuniSpecifici: initialRule?.comuniSpecifici,
      sequenzaStep: seqStep,
      sequenzaId: seqStep ? (formData.sequenzaId?.trim() || initialRule?.sequenzaId || 'SEQ_MAIN') : undefined,
      modalitaInvioM365: (formData.modalitaInvioM365 as M365DispatchMode) || 'coda',
      ultimoControllo: initialRule?.ultimoControllo,
      totaleInvii: initialRule ? initialRule.totaleInvii : 0,
    };

    onSave(ruleToSave);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-2xl w-full overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {initialRule ? `Modifica Regola ${initialRule.id}` : 'Nuova Regola di Automazione'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Imposta trigger, date programmate (es. 01/01/2027), sequenze automatiche e invio tramite il programma Outlook.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {!hasTemplates && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Nessun modello email configurato</div>
                <p className="text-amber-900 mt-0.5">
                  Per creare una regola di automazione, crea o carica prima almeno un modello nella scheda <strong>Modelli</strong>.
                </p>
              </div>
            </div>
          )}

          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Nome Regola */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Titolo / Nome della Regola *
            </label>
            <input
              type="text"
              required
              placeholder="es. Sollecito materiale dopo 7gg da Attivazione"
              value={formData.nome || ''}
              onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Template Associato */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Modello Email da Inviare *
              </label>
              <select
                disabled={!hasTemplates}
                value={formData.templateId || ''}
                onChange={(e) => setFormData({ ...formData, templateId: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white disabled:bg-slate-100"
              >
                {!hasTemplates ? (
                  <option value="">Nessun modello disponibile</option>
                ) : (
                  templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      [{tpl.categoria}] {tpl.nome}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Modalità Programma Outlook Desktop */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Azione sul Programma Outlook (PC Windows)
              </label>
              <select
                value={formData.modalitaInvioM365 || 'coda'}
                onChange={(e) =>
                  setFormData({ ...formData, modalitaInvioM365: e.target.value as M365DispatchMode })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
              >
                <option value="coda">Accoda per revisione / file .EML</option>
                <option value="draft">Salva automaticamente in Bozze su Outlook</option>
                <option value="send">Invia automaticamente tramite Outlook PC</option>
              </select>
              {(formData.modalitaInvioM365 === 'send' || formData.modalitaInvioM365 === 'draft') && (
                <p className="text-[10px] text-emerald-700 mt-1 font-medium">
                  Con &ldquo;Controllo Automatico&rdquo; attivo e Microsoft Outlook aperto sul PC, l&apos;azione parte in automatico senza conferme manuali.
                </p>
              )}
            </div>
          </div>

          {/* Tipo di Trigger / Condizione */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Condizione di Innesco (Trigger)
            </label>
            <select
              value={formData.tipoTrigger || 'materiale_non_inviato'}
              onChange={(e) => {
                const nextTrigger = e.target.value as TriggerType;
                setFormData({
                  ...formData,
                  tipoTrigger: nextTrigger,
                  giorniOffset:
                    nextTrigger === 'giorni_dopo_attivazione'
                      ? 7
                      : nextTrigger === 'export_in_elaborazione_fermo'
                      ? 5
                      : formData.giorniOffset || 3,
                });
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
            >
              <option value="materiale_non_inviato">
                Controllo immediato su Materiale / Attivazione (con date dinamiche)
              </option>
              <option value="data_fissa">
                Data e Orario Programmato (es. 01/01/2027 invia automaticamente a tutti i Comuni)
              </option>
              <option value="giorni_dopo_attivazione">
                Giorni di attesa: N giorni dopo la Mail di Attivazione con dati ancora mancanti
              </option>
              <option value="export_in_elaborazione_fermo">
                Export &quot;In elaborazione&quot; fermo da N giorni
              </option>
              <option value="giorni_prima_scadenza">
                N Giorni prima della scadenza del materiale
              </option>
              <option value="ricorrente_settimanale">
                Ricorrente Settimanale ad orario fisso
              </option>
            </select>
          </div>

          {/* Dynamic trigger parameters */}
          {formData.tipoTrigger === 'giorni_dopo_attivazione' && (
            <div className="p-3 bg-amber-50/70 rounded-lg border border-amber-200">
              <label className="block text-xs font-semibold text-amber-950 mb-1">
                Giorni trascorsi dall&apos;invio della Mail di Attivazione
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={formData.giorniOffset ?? 7}
                onChange={(e) => setFormData({ ...formData, giorniOffset: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs border border-amber-300 rounded-lg bg-white font-bold"
              />
              <span className="text-[11px] text-amber-900 mt-1 block">
                Se il Comune ha ricevuto l&apos;Attivazione da più di {formData.giorniOffset ?? 7} giorni ma ha ancora materiale mancante, verrà preparato il sollecito mirato.
              </span>
            </div>
          )}

          {formData.tipoTrigger === 'export_in_elaborazione_fermo' && (
            <div className="p-3 bg-rose-50/70 rounded-lg border border-rose-200">
              <label className="block text-xs font-semibold text-rose-950 mb-1">
                Giorni minimi con Export in stato &quot;In elaborazione&quot;
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={formData.giorniOffset ?? 5}
                onChange={(e) => setFormData({ ...formData, giorniOffset: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs border border-rose-300 rounded-lg bg-white font-bold"
              />
              <span className="text-[11px] text-rose-900 mt-1 block">
                Seleziona i Comuni in cui Export è &quot;In elaborazione&quot; da almeno {formData.giorniOffset ?? 5} giorni senza sblocco.
              </span>
            </div>
          )}

          {formData.tipoTrigger === 'data_fissa' && (
            <div className="p-3 bg-blue-50/60 rounded-lg border border-blue-200 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-800">
                Data e Ora Programmata (es. 01/01/2027 09:00)
              </label>
              <input
                type="datetime-local"
                value={formData.dataOraProgrammata || ''}
                onChange={(e) => setFormData({ ...formData, dataOraProgrammata: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono"
              />
              <p className="text-[11px] text-blue-900">
                All&apos;arrivo della data/ora impostata, il programma elaborerà automaticamente <strong>tutti i Comuni in elenco</strong> sostituendo segnalibri e date dinamiche (Non pagate / 003 / &lt;2019).
              </p>
            </div>
          )}

          {formData.tipoTrigger === 'materiale_non_inviato' && (
            <div className="p-3 bg-amber-50/50 rounded-lg border border-amber-200">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Orario di Verifica
                  </label>
                  <input
                    type="time"
                    value={formData.oraRicorrente || '09:30'}
                    onChange={(e) => setFormData({ ...formData, oraRicorrente: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    A partire dalla data
                  </label>
                  <input
                    type="date"
                    value={formData.dataOraProgrammata ? formData.dataOraProgrammata.split('T')[0] : ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        dataOraProgrammata: `${e.target.value}T${formData.oraRicorrente || '09:30'}`,
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {formData.tipoTrigger === 'giorni_prima_scadenza' && (
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                Numero di giorni prima della data scadenza materiale
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={formData.giorniOffset || 3}
                onChange={(e) => setFormData({ ...formData, giorniOffset: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          )}

          {formData.tipoTrigger === 'ricorrente_settimanale' && (
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Giorno della settimana
                </label>
                <select
                  value={formData.giornoSettimana ?? 1}
                  onChange={(e) => setFormData({ ...formData, giornoSettimana: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value={1}>Lunedì</option>
                  <option value={2}>Martedì</option>
                  <option value={3}>Mercoledì</option>
                  <option value={4}>Giovedì</option>
                  <option value={5}>Venerdì</option>
                  <option value={6}>Sabato</option>
                  <option value={0}>Domenica</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Orario di esecuzione
                </label>
                <input
                  type="time"
                  value={formData.oraRicorrente || '09:00'}
                  onChange={(e) => setFormData({ ...formData, oraRicorrente: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>
          )}

          {/* Catena / Sequenza Automatica a Step */}
          <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-lg space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
              <GitBranch className="w-3.5 h-3.5 text-emerald-700" />
              <span>Sequenza Automatica a Step (Stop automatico se Materiale diventa Verde)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Ruolo nella Sequenza
                </label>
                <select
                  value={formData.sequenzaStep || ''}
                  onChange={(e) => {
                    const step = e.target.value ? Number(e.target.value) : undefined;
                    setFormData({
                      ...formData,
                      sequenzaStep: step,
                      sequenzaId: step ? (formData.sequenzaId || 'SEQ_STD') : undefined,
                      giorniOffset: step && step >= 2 ? (formData.giorniOffset || 7) : formData.giorniOffset,
                    });
                  }}
                  className="w-full px-2.5 py-1.5 text-xs border border-emerald-300 rounded-md bg-white font-semibold"
                >
                  <option value="">Regola indipendente (Nessuna sequenza)</option>
                  <option value="1">Step 1 · Mail di Attivazione iniziale</option>
                  <option value="2">Step 2 · Sollecito 1 (dopo N gg da Attivazione)</option>
                  <option value="3">Step 3 · Sollecito mirato su ciò che manca</option>
                </select>
              </div>
              {formData.sequenzaStep && formData.sequenzaStep >= 2 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Attesa in giorni prima di questo step
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={formData.giorniOffset ?? 7}
                    onChange={(e) => setFormData({ ...formData, giorniOffset: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 text-xs border border-emerald-300 rounded-md bg-white font-bold"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Filtro Target Ordini (Dinamico per tipologia dati inviati) */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="p-3 bg-indigo-50/50 border border-indigo-200 rounded-lg space-y-1.5">
              <label className="block text-xs font-bold text-indigo-950">
                Condizione Dinamica sui Dati Inviati / Mancanti:
              </label>
              <select
                value={formData.condizioneMateriale || 'qualsiasi_mancante'}
                onChange={(e) => {
                  const val = e.target.value as MaterialTriggerCondition;
                  setFormData({
                    ...formData,
                    condizioneMateriale: val,
                    soloMaterialeNonInviato:
                      val !== 'tutti' &&
                      val !== 'materiale_completo' &&
                      val !== 'acquistato_scadenze' &&
                      val !== 'acquistato_allineamento' &&
                      val !== 'acquistato_altri_servizi',
                  });
                }}
                className="w-full px-2.5 py-1.5 text-xs font-semibold border border-indigo-300 rounded-md bg-white text-slate-900"
              >
                {MATERIAL_TRIGGER_CONDITION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-indigo-800">
                {MATERIAL_TRIGGER_CONDITION_OPTIONS.find(
                  (o) => o.id === (formData.condizioneMateriale || 'qualsiasi_mancante')
                )?.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Filtra stato pratica:</span>
                <select
                  value={formData.filtroStato || 'Tutti'}
                  onChange={(e) => setFormData({ ...formData, filtroStato: e.target.value as OrderStatus | 'Tutti' })}
                  className="px-2 py-1 text-xs border border-slate-200 rounded-md bg-white text-slate-700"
                >
                  <option value="Tutti">Tutti gli stati</option>
                  <option value="In attesa materiale">In attesa materiale</option>
                  <option value="Servizio attivo">Servizio attivo</option>
                  <option value="In lavorazione">In lavorazione</option>
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formData.soloPeriodoAttivo)}
                  onChange={(e) => setFormData({ ...formData, soloPeriodoAttivo: e.target.checked })}
                  className="rounded text-blue-600 cursor-pointer"
                />
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                <span>Solo foglio / trimestre attivo</span>
              </label>
            </div>
          </div>

          {/* Toggle Attiva */}
          <div className="pt-2 flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50">
            <span className="text-xs font-semibold text-slate-800">
              Stato della Regola di Automazione:
            </span>
            <button
              type="button"
              onClick={() => setFormData({ ...formData, attiva: !formData.attiva })}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition cursor-pointer ${
                formData.attiva ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
              }`}
            >
              {formData.attiva ? 'Regola Attiva' : 'Disattivata / In Pausa'}
            </button>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={!hasTemplates}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Check className="w-4 h-4" />
              <span>Salva Regola</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
