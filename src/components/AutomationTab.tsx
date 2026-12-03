import React, { useState, useEffect, useCallback } from 'react';
import {
  AutomationRule,
  EmailTemplate,
  Order,
  QueuedEmail,
  EmailLog,
  PlaceholderDefinition,
  Trimestre,
  TRIMESTRI,
} from '../types';
import {
  downloadAsEml,
  createOutlookWebLink,
  getMaterialConditionLabel,
  evaluateRuleForOrder,
  renderEmail,
  buildQueueItemsForRules,
  isAvvioCategory,
  isReportCategory,
} from '../utils/emailRenderer';
import {
  checkOutlookBridgeHealth,
  dispatchViaOutlookBridge,
  OutlookBridgeHealth,
} from '../services/outlookBridge';
import { generatePythonAppCode } from '../utils/pythonScriptGenerator';
import { triggerFileDownload } from '../utils/storage';
import { SUGGESTED_DEFAULT_RULES } from '../data/initialData';
import { RuleRolloverModal } from './RuleRolloverModal';
import {
  Clock,
  Plus,
  Trash2,
  Edit2,
  Download,
  AlertCircle,
  CheckCircle2,
  Zap,
  Layers,
  RefreshCw,
  Eye,
  ChevronDown,
  ChevronUp,
  Send,
  FilePlus2,
  GitBranch,
  Play,
  Loader2,
  AlertTriangle,
  Laptop,
  CalendarClock,
} from 'lucide-react';

interface AutomationTabProps {
  rules: AutomationRule[];
  templates: EmailTemplate[];
  orders: Order[];
  placeholders?: PlaceholderDefinition[];
  queuedEmails: QueuedEmail[];
  currentYear: number;
  currentQuarter: Trimestre;
  outlookSenderEmail?: string;
  onChangeOutlookSenderEmail?: (email: string) => void;
  onUpdateRule: (rule: AutomationRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onUpdateOrder?: (order: Order) => void;
  onPostSendOrderUpdate?: (
    orderId: string,
    opts: {
      template?: EmailTemplate;
      sequenzaStep?: number;
      ruleCondition?: string;
      timestamp?: string;
    }
  ) => void;
  onRolloverRules: (
    rolledRules: AutomationRule[],
    mode: 'create_copies' | 'update_in_place',
    targetYear: number,
    targetQuarter: Trimestre
  ) => void;
  onOpenNewRuleModal: () => void;
  onEditRule: (rule: AutomationRule) => void;
  onSetQueuedEmails: React.Dispatch<React.SetStateAction<QueuedEmail[]>>;
  onLogSent: (log: EmailLog, targetOrderId?: string) => void;
  autoSchedulerEnabled?: boolean;
  onChangeAutoSchedulerEnabled?: (enabled: boolean) => void;
  onScanRules?: (options?: { ignoreScheduleDate?: boolean }) => QueuedEmail[];
}

export const AutomationTab: React.FC<AutomationTabProps> = ({
  rules,
  templates,
  orders,
  placeholders,
  queuedEmails,
  currentYear,
  currentQuarter,
  outlookSenderEmail = '',
  onChangeOutlookSenderEmail,
  onUpdateRule,
  onDeleteRule,
  onUpdateOrder,
  onPostSendOrderUpdate,
  onRolloverRules,
  onOpenNewRuleModal,
  onEditRule,
  onSetQueuedEmails,
  onLogSent,
  autoSchedulerEnabled,
  onChangeAutoSchedulerEnabled,
  onScanRules,
}) => {
  const [lastCheckMessage, setLastCheckMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRolloverModalOpen, setIsRolloverModalOpen] = useState(false);
  const [expandedQueueIds, setExpandedQueueIds] = useState<Record<string, boolean>>({});
  const [bridgeHealth, setBridgeHealth] = useState<OutlookBridgeHealth | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [isMassDispatching, setIsMassDispatching] = useState<'send' | 'draft' | null>(null);
  const [dispatchingItemId, setDispatchingItemId] = useState<string | null>(null);
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);
  const [localAutoScheduler, setLocalAutoScheduler] = useState(true);
  const effectiveAutoScheduler = autoSchedulerEnabled ?? localAutoScheduler;

  const probeOutlookBridge = useCallback(async () => {
    setCheckingBridge(true);
    const res = await checkOutlookBridgeHealth();
    setBridgeHealth(res);
    setCheckingBridge(false);
    if (res?.accounts?.length && !outlookSenderEmail.trim()) {
      onChangeOutlookSenderEmail?.(res.accounts[0]);
    }
  }, [outlookSenderEmail, onChangeOutlookSenderEmail]);

  useEffect(() => {
    probeOutlookBridge();
  }, [probeOutlookBridge]);

  const toggleQueuePreview = (id: string) => {
    setExpandedQueueIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleRule = (rule: AutomationRule) => {
    onUpdateRule({
      ...rule,
      attiva: !rule.attiva,
    });
  };

  // Evaluate active rules across ALL Comuni in the list
  const scanRulesIntoQueue = useCallback(
    (options?: { silent?: boolean; ignoreScheduleDate?: boolean }): QueuedEmail[] => {
      const silent = Boolean(options?.silent);
      const ignoreScheduleDate = Boolean(options?.ignoreScheduleDate);
      const activeRules = rules.filter((r) => r.attiva);

      if (activeRules.length === 0) {
        if (!silent) {
          setErrorMessage('Non ci sono regole attive. Attiva almeno una regola per procedere.');
          setTimeout(() => setErrorMessage(null), 5000);
        }
        return [];
      }

      const newQueue = onScanRules
        ? onScanRules({ ignoreScheduleDate })
        : (() => {
            const added = buildQueueItemsForRules({
              rules,
              templates,
              orders,
              existingQueue: queuedEmails,
              placeholders,
              currentYear,
              currentQuarter,
              ignoreScheduleDate,
            });
            if (added.length > 0) {
              onSetQueuedEmails((prev) => [...prev, ...added]);
            }
            return added;
          })();

      if (!silent) {
        setLastCheckMessage(
          ignoreScheduleDate
            ? `Anteprima completa generata per ${newQueue.length} Comuni con segnalibri e date calcolate in automatico!`
            : newQueue.length > 0
            ? `Scansione completata: ${newQueue.length} email pronte in coda per il programma Outlook.`
            : 'Nessun Comune ha ancora raggiunto la data programmata o i criteri delle regole attive. Usa "Simula Coda Tutti" per visualizzarle subito.'
        );
        setTimeout(() => setLastCheckMessage(null), 6500);
      }

      return newQueue;
    },
    [rules, templates, orders, currentYear, currentQuarter, queuedEmails, placeholders, onSetQueuedEmails, onScanRules]
  );

  // Local fallback timer only if AutomationTab is rendered standalone without App-level scheduler
  useEffect(() => {
    if (onScanRules || !effectiveAutoScheduler) return;
    const interval = setInterval(() => {
      scanRulesIntoQueue({ silent: true, ignoreScheduleDate: false });
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, [onScanRules, effectiveAutoScheduler, scanRulesIntoQueue]);

  // Stamp activation / report / reminder progress on Order after dispatch
  const applyOrderPostSendUpdate = (item: QueuedEmail) => {
    const rule = rules.find((r) => r.id === item.regolaId);
    if (rule) {
      onUpdateRule({
        ...rule,
        totaleInvii: (rule.totaleInvii || 0) + 1,
      });
    }

    const template = templates.find((t) => t.id === item.templateId);
    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    const tStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const timestamp = `${dStr} ${tStr}`;

    if (onPostSendOrderUpdate) {
      onPostSendOrderUpdate(item.ordineId, {
        template,
        sequenzaStep: item.sequenzaStep,
        ruleCondition: rule?.condizioneMateriale,
        timestamp,
      });
      return;
    }

    if (!onUpdateOrder) return;
    const order = orders.find((o) => o.id === item.ordineId);
    if (!order) return;

    const isoNow = now.toISOString();
    const isAvvio =
      item.sequenzaStep === 1 ||
      rule?.condizioneMateriale === 'attivazione_da_inviare' ||
      isAvvioCategory(template?.categoria);
    const isReport = isReportCategory(template?.categoria);

    if (isAvvio) {
      onUpdateOrder({
        ...order,
        dataOraAttivazione: timestamp,
        ultimoInvio: isoNow,
        stepSequenzaCompletato: Math.max(order.stepSequenzaCompletato || 0, 1),
        stato: order.stato === 'In attesa materiale' ? 'Servizio attivo' : order.stato,
      });
    } else if (isReport) {
      onUpdateOrder({
        ...order,
        dataOraReport: timestamp,
        ultimoInvio: isoNow,
      });
    } else {
      onUpdateOrder({
        ...order,
        ultimoInvio: isoNow,
        ultimoSollecitoAt: isoNow,
        stepSequenzaCompletato: item.sequenzaStep
          ? Math.max(order.stepSequenzaCompletato || 0, item.sequenzaStep)
          : order.stepSequenzaCompletato,
      });
    }
  };

  const handleDispatchEml = (item: QueuedEmail) => {
    downloadAsEml(
      item.destinatarioEmail,
      item.oggetto,
      item.corpo,
      item.nomeComune,
      item.corpoHtml,
      outlookSenderEmail
    );

    onSetQueuedEmails((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, stato: 'Inviata' } : q))
    );

    onLogSent({
      id: `LOG-${Date.now().toString().slice(-4)}`,
      dataInvio: new Date().toISOString(),
      comune: item.nomeComune,
      email: item.destinatarioEmail,
      oggetto: item.oggetto,
      templateNome: item.templateNome,
      regolaNome: item.regolaNome,
      canale: 'Outlook Desktop (.eml)',
      stato: 'Successo',
      note: `Preparata per Outlook Desktop: ${item.motivo}`,
    }, item.ordineId);

    applyOrderPostSendUpdate(item);
  };

  const handleDispatchWeb = (item: QueuedEmail) => {
    const url = createOutlookWebLink(item.destinatarioEmail, item.oggetto, item.corpo);
    window.open(url, '_blank');

    onSetQueuedEmails((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, stato: 'Inviata' } : q))
    );

    onLogSent({
      id: `LOG-${Date.now().toString().slice(-4)}`,
      dataInvio: new Date().toISOString(),
      comune: item.nomeComune,
      email: item.destinatarioEmail,
      oggetto: item.oggetto,
      templateNome: item.templateNome,
      regolaNome: item.regolaNome,
      canale: 'Outlook Web',
      stato: 'Successo',
      note: `Compositore Outlook Web aperto: ${item.motivo}`,
    }, item.ordineId);

    applyOrderPostSendUpdate(item);
  };

  const dispatchSingleViaOutlookPc = async (
    item: QueuedEmail,
    mode: 'send' | 'draft' | 'display'
  ): Promise<boolean> => {
    if (!item.destinatarioEmail.trim()) {
      return false;
    }
    setDispatchingItemId(item.id);
    try {
      const res = await dispatchViaOutlookBridge({
        to: item.destinatarioEmail,
        subject: item.oggetto,
        body: item.corpo,
        bodyHtml: item.corpoHtml,
        mode,
        senderEmail: outlookSenderEmail.trim(),
      });

      onSetQueuedEmails((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, stato: mode === 'send' ? 'Inviata' : 'Bozza' } : q
        )
      );

      onLogSent({
        id: `LOG-PC-${Date.now().toString().slice(-5)}`,
        dataInvio: new Date().toISOString(),
        comune: item.nomeComune,
        email: item.destinatarioEmail,
        oggetto: item.oggetto,
        templateNome: item.templateNome,
        regolaNome: item.regolaNome,
        canale: 'Programma Outlook PC',
        stato: mode === 'send' ? 'Successo' : 'Bozza creata',
        note: `${res.status} (Mittente: ${res.usedAccount || outlookSenderEmail || 'predefinito'}): ${item.motivo}`,
      }, item.ordineId);

      if (mode === 'send') {
        applyOrderPostSendUpdate(item);
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Errore Ponte Outlook PC';
      setErrorMessage(`${item.nomeComune}: ${msg}`);
      return false;
    } finally {
      setDispatchingItemId(null);
    }
  };

  const handleRunAndMassOutlookPc = async (mode: 'send' | 'draft') => {
    setErrorMessage(null);
    if (!bridgeHealth?.ok) {
      setErrorMessage(
        'Ponte Outlook Desktop non rilevato sul PC. Avvia "avvia_app_windows.bat" con Microsoft Outlook aperto, oppure usa "Tutte in .EML".'
      );
      return;
    }

    let targetItems = queuedEmails.filter((q) => q.stato === 'In attesa');
    if (targetItems.length === 0) {
      targetItems = scanRulesIntoQueue({ silent: true, ignoreScheduleDate: false });
    }

    if (targetItems.length === 0) {
      setLastCheckMessage(
        'Nessun Comune soddisfa ancora i criteri/data di invio. Usa "Simula Coda Tutti" per testarli subito.'
      );
      setTimeout(() => setLastCheckMessage(null), 5000);
      return;
    }

    setIsMassDispatching(mode);
    let okCount = 0;
    for (const item of targetItems) {
      const ok = await dispatchSingleViaOutlookPc(item, mode);
      if (ok) okCount++;
    }
    setIsMassDispatching(null);

    setLastCheckMessage(
      mode === 'send'
        ? `Invio massivo completato nel programma Outlook: ${okCount}/${targetItems.length} email spedite!`
        : `Bozze salvate nel programma Outlook: ${okCount}/${targetItems.length} bozze pronte nella cartella Bozze.`
    );
    setTimeout(() => setLastCheckMessage(null), 7000);
  };

  const handleDispatchAllEml = () => {
    const pending = queuedEmails.filter((q) => q.stato === 'In attesa');
    if (pending.length === 0) return;

    pending.forEach((item, index) => {
      setTimeout(() => {
        handleDispatchEml(item);
      }, index * 220);
    });
  };

  const handleDownloadWindowsSchedulerPackage = () => {
    const jsonData = JSON.stringify(
      { orders, templates, rules, placeholders: placeholders || [] },
      null,
      2
    );
    const pyCode = generatePythonAppCode(
      orders,
      templates,
      rules,
      outlookSenderEmail,
      placeholders || []
    );
    triggerFileDownload(jsonData, 'dati_gestionale.json', 'application/json;charset=utf-8');
    setTimeout(() => {
      triggerFileDownload(pyCode, 'outlook_gestionale_app.py', 'text/x-python;charset=utf-8');
    }, 220);
    setLastCheckMessage(
      'Pacchetto scaricato! Metti dati_gestionale.json e outlook_gestionale_app.py nella stessa cartella ed esegui su Windows con Outlook aperto.'
    );
    setTimeout(() => setLastCheckMessage(null), 6500);
  };

  const handleCreateStandardSequence = () => {
    const tplAvvio =
      templates.find((t) => t.categoria === 'Avvio' || t.nome.toLowerCase().includes('avvio')) ||
      templates[0];
    const tplSollecito1 =
      templates.find(
        (t) =>
          t.nome.toLowerCase().includes('sollecito') ||
          t.categoria === 'Sollecito materiale (avvio)' ||
          t.categoria === 'Sollecito materiale (mancante)'
      ) || templates[0];
    const tplMirato =
      templates.find((t) => t.id !== tplAvvio?.id && t.id !== tplSollecito1?.id) ||
      tplSollecito1;

    if (!tplAvvio || !tplSollecito1 || !tplMirato) {
      setErrorMessage('Crea prima almeno un modello email in "Modelli" per generare la sequenza.');
      return;
    }

    const seqId = `SEQ-${Date.now().toString().slice(-5)}`;
    const stepRules: AutomationRule[] = [
      {
        id: `RULE-${seqId}-1`,
        nome: 'Step 1 · Mail Attivazione Automatica (Tutti i Comuni)',
        descrizione:
          'Invia automaticamente la Mail di Attivazione con date dinamiche (Non pagate & 003 / <2019) a tutti i Comuni non ancora attivati nel foglio corrente.',
        templateId: tplAvvio.id,
        tipoTrigger: 'materiale_non_inviato',
        condizioneMateriale: 'attivazione_da_inviare',
        soloMaterialeNonInviato: false,
        filtroStato: 'Tutti',
        soloPeriodoAttivo: true,
        sequenzaId: seqId,
        sequenzaStep: 1,
        modalitaInvioM365: 'send',
        attiva: true,
        totaleInvii: 0,
      },
      {
        id: `RULE-${seqId}-2`,
        nome: 'Step 2 · 1° Sollecito (dopo 7gg da Attivazione)',
        descrizione:
          'Dopo 7 giorni dalla Mail di Attivazione, invia un sollecito automatico chiedendo SOLO il materiale ancora mancante. Si ferma appena la cella diventa Verde.',
        templateId: tplSollecito1.id,
        tipoTrigger: 'giorni_dopo_attivazione',
        giorniOffset: 7,
        condizioneMateriale: 'qualsiasi_mancante',
        soloMaterialeNonInviato: true,
        filtroStato: 'Tutti',
        soloPeriodoAttivo: true,
        sequenzaId: seqId,
        sequenzaStep: 2,
        modalitaInvioM365: 'send',
        attiva: true,
        totaleInvii: 0,
      },
      {
        id: `RULE-${seqId}-3`,
        nome: 'Step 3 · Sollecito Mirato Finale (dopo altri 7gg)',
        descrizione:
          'Dopo altri 7 giorni dallo Step 2, invia un ultimo sollecito chiedendo solo i dati ancora su "No" o "-". Si blocca quando il materiale diventa Verde.',
        templateId: tplMirato.id,
        tipoTrigger: 'giorni_dopo_attivazione',
        giorniOffset: 7,
        condizioneMateriale: 'qualsiasi_mancante',
        soloMaterialeNonInviato: true,
        filtroStato: 'Tutti',
        soloPeriodoAttivo: true,
        sequenzaId: seqId,
        sequenzaStep: 3,
        modalitaInvioM365: 'send',
        attiva: true,
        totaleInvii: 0,
      },
    ];

    stepRules.forEach((r) => onUpdateRule(r));
    setLastCheckMessage(
      'Sequenza automatica a 3 Step creata! Elabora automaticamente TUTTI i Comuni in base allo step raggiunto.'
    );
    setTimeout(() => setLastCheckMessage(null), 6000);
  };

  const handleLoadSuggestedRules = () => {
    if (templates.length === 0) {
      setErrorMessage(
        'Prima di caricare le regole base, crea o carica almeno un modello nella scheda "Modelli".'
      );
      setTimeout(() => setErrorMessage(null), 6000);
      return;
    }
    const stamp = Date.now().toString().slice(-5);
    const tplAvvio =
      templates.find((t) => t.categoria === 'Avvio' || t.nome.toLowerCase().includes('avvio')) ||
      templates[0];
    const tplSollecito =
      templates.find(
        (t) =>
          t.categoria === 'Sollecito materiale (avvio)' ||
          t.categoria === 'Sollecito materiale (mancante)' ||
          t.nome.toLowerCase().includes('sollecito')
      ) || templates[0];
    const tplScadenza =
      templates.find(
        (t) =>
          t.categoria === 'Scadenza' ||
          t.nome.toLowerCase().includes('scad') ||
          t.id !== tplAvvio.id
      ) || tplSollecito;

    const mapped = SUGGESTED_DEFAULT_RULES.map((rule, idx) => {
      const targetTemplateId =
        rule.templateId === 'TPL-001'
          ? tplAvvio.id
          : rule.templateId === 'TPL-005'
          ? tplScadenza.id
          : tplSollecito.id;
      return {
        ...rule,
        id: `RUL-STD-${stamp}-${idx + 1}`,
        templateId: targetTemplateId,
        attiva: false,
        totaleInvii: 0,
      };
    });

    mapped.forEach((r) => onUpdateRule(r));
    setLastCheckMessage(
      `Caricate ${mapped.length} regole base suggerite (in pausa): verifica i modelli abbinati e attivale quando sei pronto.`
    );
    setTimeout(() => setLastCheckMessage(null), 6000);
  };

  const handleClearQueue = () => {
    onSetQueuedEmails([]);
  };

  const pendingCount = queuedEmails.filter((q) => q.stato === 'In attesa').length;

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Automazione Massiva su Tutti i Comuni &amp; Programma Outlook
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pianifica regole a data fissa (es. 01/01/2027) o sequenze: il sistema scorre tutti i Comuni, adatta segnalibri e date (Non pagate / 003 / &lt;2019) e prepara o invia col tuo Outlook Desktop.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleCreateStandardSequence}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-purple-800 bg-purple-50 border border-purple-200 hover:bg-purple-100 rounded-lg transition cursor-pointer"
            title="Crea la sequenza Step 1 Attivazione → Step 2 Sollecito 7gg → Step 3 Sollecito mirato per tutti i Comuni"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>+ Sequenza Standard 3 Step</span>
          </button>

          <button
            type="button"
            onClick={() => setIsRolloverModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition cursor-pointer"
            title="Ribalta le regole di automazione nel prossimo trimestre o nuovo anno"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Ribalta Trimestre / Anno</span>
          </button>

          <button
            type="button"
            onClick={() => scanRulesIntoQueue({ silent: false, ignoreScheduleDate: true })}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 hover:bg-slate-200 rounded-lg transition cursor-pointer"
            title="Genera subito in coda l'anteprima per tutti i Comuni anche se la data programmata è futura"
          >
            <Eye className="w-3.5 h-3.5 text-slate-600" />
            <span>Simula Coda Tutti</span>
          </button>

          <button
            type="button"
            onClick={() => scanRulesIntoQueue({ silent: false, ignoreScheduleDate: false })}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Scansiona Regole Attive</span>
          </button>

          <button
            type="button"
            onClick={onOpenNewRuleModal}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nuova Regola</span>
          </button>
        </div>
      </div>

      {/* Windows Outlook Desktop Program Connection & Account Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Laptop className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900">
                Collegamento al Programma Microsoft Outlook (PC Windows)
              </span>
              {bridgeHealth?.ok ? (
                <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded-md">
                  Outlook PC Connesso ({bridgeHealth.accounts.length || 1} account)
                </span>
              ) : (
                <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-700 rounded-md">
                  Ponte PC non attivo (.EML e Export Windows pronti)
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              Se sul tuo Outlook sono configurati 2 indirizzi email diversi (anche con dominio aziendale), indica qui l&apos;indirizzo mittente esatto e usa i file <strong>.EML</strong> oppure avvia <strong>App Windows Outlook</strong> per inviare/programmare al 100% senza clic.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {bridgeHealth?.accounts && bridgeHealth.accounts.length > 0 ? (
              <select
                value={outlookSenderEmail}
                onChange={(e) => onChangeOutlookSenderEmail?.(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono font-bold text-emerald-950 bg-emerald-50 border border-emerald-300 rounded-lg cursor-pointer"
                title="Account rilevato direttamente dal tuo programma Outlook su Windows"
              >
                <option value="">Account predefinito di Outlook</option>
                {bridgeHealth.accounts.map((acc) => (
                  <option key={acc} value={acc}>
                    {acc}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="email"
                value={outlookSenderEmail}
                onChange={(e) => onChangeOutlookSenderEmail?.(e.target.value)}
                placeholder="es. tuonome@tuodominio.it"
                className="w-full sm:w-64 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                title="Indirizzo mittente esatto configurato nel tuo programma Outlook"
              />
            )}

            <button
              type="button"
              onClick={probeOutlookBridge}
              disabled={checkingBridge}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              title="Verifica se il connettore locale Windows (PCCDesk_Outlook.exe) è attivo"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingBridge ? 'animate-spin' : ''}`} />
              <span>Verifica Outlook PC</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadWindowsSchedulerPackage}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition cursor-pointer"
              title="Scarica dati_gestionale.json e outlook_gestionale_app.py aggiornati per eseguire le regole a data fissa sul tuo PC"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Esporta Scheduler Outlook PC</span>
            </button>

            <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={effectiveAutoScheduler}
                onChange={(e) => {
                  if (onChangeAutoSchedulerEnabled) {
                    onChangeAutoSchedulerEnabled(e.target.checked);
                  } else {
                    setLocalAutoScheduler(e.target.checked);
                  }
                }}
                className="w-3.5 h-3.5 rounded text-blue-600 cursor-pointer"
              />
              <span>Controllo Automatico</span>
            </label>
          </div>
        </div>

        {/* Auto-dispatch status & warning bar */}
        {effectiveAutoScheduler && rules.some((r) => r.attiva && (r.modalitaInvioM365 === 'send' || r.modalitaInvioM365 === 'draft')) && (
          <div
            className={`px-3 py-2 rounded-lg border text-[11px] flex items-center gap-2 ${
              bridgeHealth?.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {bridgeHealth?.ok ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  <strong>Invio automatico attivo:</strong> le regole impostate su &ldquo;Invia automaticamente&rdquo; o &ldquo;Bozza&rdquo; vengono spedite in automatico tramite Microsoft Outlook appena raggiungono la condizione prevista.
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  <strong>Invio automatico in attesa di Outlook PC:</strong> sono presenti regole automatiche attive. Avvia <strong>PCCDesk_Outlook.exe</strong> (con Microsoft Outlook aperto) per permettere l&apos;invio automatico senza intervento manuale.
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {lastCheckMessage && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900 flex items-center gap-2 font-medium">
          <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
          <span>{lastCheckMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900 flex items-center gap-2 font-medium">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Rules Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
            Regole &amp; Pianificazioni Massivo ({rules.length})
          </h3>
          <span className="text-xs text-slate-500">
            {rules.filter((r) => r.attiva).length} attive su {rules.length}
          </span>
        </div>

        {rules.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
              <Zap className="w-5 h-5" />
            </div>
            <div className="max-w-md mx-auto space-y-1">
              <h4 className="text-sm font-bold text-slate-900">
                Nessuna regola di automazione configurata
              </h4>
              <p className="text-xs text-slate-500 leading-relaxed">
                Imposta qui le tue regole e pianificazioni automatiche sui modelli creati nella scheda <strong>Modelli</strong>. Puoi partire da zero oppure caricare le regole base suggerite.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenNewRuleModal}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Crea Prima Regola</span>
              </button>
              <button
                type="button"
                onClick={handleCreateStandardSequence}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-purple-800 bg-purple-50 border border-purple-200 hover:bg-purple-100 rounded-lg transition cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>+ Sequenza Standard 3 Step</span>
              </button>
              <button
                type="button"
                onClick={handleLoadSuggestedRules}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Carica {SUGGESTED_DEFAULT_RULES.length} Regole Base Suggerite</span>
              </button>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {rules.map((rule) => {
            const template = templates.find((t) => t.id === rule.templateId);

            return (
              <div
                key={rule.id}
                className={`bg-white rounded-xl border p-4 flex flex-col justify-between shadow-xs transition ${
                  rule.attiva ? 'border-slate-200' : 'border-slate-200 opacity-60 bg-slate-50/50'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="space-y-1">
                      <h4 className="text-xs font-bold text-slate-900 leading-snug">
                        {rule.nome}
                      </h4>
                      <div className="flex items-center gap-1 flex-wrap">
                        {rule.sequenzaStep && (
                          <span className="px-1.5 py-0.2 text-[10px] font-bold bg-purple-100 text-purple-800 rounded">
                            Step {rule.sequenzaStep} Sequenza
                          </span>
                        )}
                        {rule.soloPeriodoAttivo && (
                          <span className="px-1.5 py-0.2 text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded">
                            Foglio Attivo
                          </span>
                        )}
                        {rule.modalitaInvioM365 && rule.modalitaInvioM365 !== 'coda' && (
                          <span className="px-1.5 py-0.2 text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                            {rule.modalitaInvioM365 === 'send' ? 'Outlook PC Invio' : 'Outlook PC Bozza'}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleRule(rule)}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition cursor-pointer ${
                        rule.attiva
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {rule.attiva ? 'Attiva' : 'Pausa'}
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-500 line-clamp-2 mb-3">
                    {rule.descrizione || 'Regola automatica su tutti i Comuni in elenco'}
                  </p>

                  <div className="space-y-1.5 text-xs text-slate-700 py-2 border-t border-slate-100">
                    {(rule.annoCompetenza || rule.trimestre) && (
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Periodo:</span>
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold text-[10px]">
                          {TRIMESTRI.find((t) => t.id === rule.trimestre)?.nome || rule.trimestre || ''}{' '}
                          {rule.annoCompetenza || ''}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Modello:</span>
                      <span className="font-medium text-slate-800 truncate max-w-[160px]">
                        {template?.nome || rule.templateId}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Trigger:</span>
                      <span className="font-mono text-slate-800 text-[10px]">
                        {rule.tipoTrigger === 'materiale_non_inviato' && 'Mat. NON inviato'}
                        {rule.tipoTrigger === 'data_fissa' && `Data: ${rule.dataOraProgrammata?.replace('T', ' ') || 'Fissa'}`}
                        {rule.tipoTrigger === 'giorni_prima_scadenza' && `${rule.giorniOffset || 3} gg pre-scadenza`}
                        {rule.tipoTrigger === 'giorni_dopo_creazione' && `${rule.giorniOffset || 3} gg post-ordine`}
                        {rule.tipoTrigger === 'giorni_dopo_attivazione' && `${rule.giorniOffset || 7} gg post-attivazione`}
                        {rule.tipoTrigger === 'export_in_elaborazione_fermo' && `Export fermo >= ${rule.giorniOffset || 5} gg`}
                        {rule.tipoTrigger === 'ricorrente_settimanale' && `Settimanale (${rule.oraRicorrente || '09:00'})`}
                      </span>
                    </div>

                    <div className="flex items-start justify-between gap-2 text-[11px]">
                      <span className="text-slate-400 shrink-0">Condizione:</span>
                      <span
                        className={`text-right font-medium leading-tight ${
                          (rule.condizioneMateriale || (rule.soloMaterialeNonInviato ? 'qualsiasi_mancante' : 'tutti')) === 'tutti'
                            ? 'text-slate-600'
                            : 'text-amber-800'
                        }`}
                      >
                        {getMaterialConditionLabel(rule.condizioneMateriale, rule.soloMaterialeNonInviato)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 mt-2">
                  <span className="text-[10px] text-slate-400 font-mono">
                    Invii eseguiti: {rule.totaleInvii}
                  </span>

                  <div className="flex items-center gap-1">
                    {confirmDeleteRuleId === rule.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteRule(rule.id);
                            setConfirmDeleteRuleId(null);
                          }}
                          className="px-2 py-0.5 text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer"
                        >
                          Conferma
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRuleId(null)}
                          className="px-2 py-0.5 text-[10px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        >
                          Annulla
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditRule(rule)}
                          className="p-1 text-slate-400 hover:text-slate-700 rounded transition cursor-pointer"
                          title="Modifica regola"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRuleId(rule.id)}
                          className="p-1 text-slate-400 hover:text-red-600 rounded transition cursor-pointer"
                          title="Elimina regola"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>

      {/* Coda di Invio (Dispatch Queue) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Coda di Invio Programma Outlook ({pendingCount} in attesa)
              </h3>
              <p className="text-[11px] text-slate-500">
                Email personalizzate per ogni Comune con date dinamiche: aprili come file .EML oppure spediscile/salvale in bozza dentro il tuo programma Outlook PC.
              </p>
            </div>
          </div>

          {queuedEmails.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleClearQueue}
                className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-md transition cursor-pointer"
              >
                Svuota Coda
              </button>

              {pendingCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleDispatchAllEml}
                    className="flex items-center gap-1 px-3 py-1 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Tutte in .EML</span>
                  </button>

                  {bridgeHealth?.ok && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRunAndMassOutlookPc('draft')}
                        disabled={isMassDispatching !== null}
                        className="flex items-center gap-1 px-3 py-1 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-md transition cursor-pointer disabled:opacity-50"
                      >
                        <FilePlus2 className="w-3 h-3" />
                        <span>Salva {pendingCount} Bozze in Outlook</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRunAndMassOutlookPc('send')}
                        disabled={isMassDispatching !== null}
                        className="flex items-center gap-1 px-3 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        {isMassDispatching === 'send' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        <span>Invia Tutte via Outlook PC ({pendingCount})</span>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {queuedEmails.length === 0 ? (
          <div className="py-12 text-center text-slate-400">
            <Clock className="w-8 h-8 mx-auto text-slate-300 mb-2" />
            <p className="text-sm font-medium">Nessuna email attualmente in coda</p>
            <p className="text-xs mt-1">
              Premi <span className="font-semibold text-slate-700">&quot;Simula Coda Tutti&quot;</span> per verificare subito cosa verrà inviato a ciascun Comune, oppure{' '}
              <span className="font-semibold text-blue-700">&quot;Scansiona Regole Attive&quot;</span>.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {queuedEmails.map((item) => {
              const isExpanded = Boolean(expandedQueueIds[item.id]);
              const isItemBusy = dispatchingItemId === item.id;
              return (
                <div
                  key={item.id}
                  className="p-4 hover:bg-slate-50/70 transition-colors text-xs space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1 max-w-xl">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900">{item.nomeComune}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-600">{item.destinatarioEmail}</span>
                        <span
                          className={`px-1.5 py-0.2 text-[10px] font-semibold rounded-md ${
                            item.stato === 'Inviata'
                              ? 'bg-emerald-100 text-emerald-800'
                              : item.stato === 'Bozza'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.stato}
                        </span>
                        {item.sequenzaStep && (
                          <span className="px-1.5 py-0.2 text-[10px] font-bold bg-purple-100 text-purple-800 rounded">
                            Step {item.sequenzaStep}
                          </span>
                        )}
                        {item.isSimulation && (
                          <span className="px-1.5 py-0.2 text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300 rounded">
                            Simulazione
                          </span>
                        )}
                      </div>

                      <div className="text-slate-700 font-medium">{item.oggetto}</div>

                      <div className="text-[11px] text-amber-800 flex items-center gap-1.5 flex-wrap">
                        <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                        <span>{item.motivo}</span>
                        <span className="text-slate-400">· Modello: {item.templateNome}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <button
                        type="button"
                        onClick={() => toggleQueuePreview(item.id)}
                        className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition cursor-pointer"
                        title="Mostra/Nascondi anteprima email e date calcolate"
                      >
                        <Eye className="w-3 h-3 text-slate-500" />
                        <span>Anteprima</span>
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>

                      {item.stato === 'In attesa' ? (
                        <>
                          {bridgeHealth?.ok && (
                            <>
                              <button
                                type="button"
                                disabled={isItemBusy}
                                onClick={() => dispatchSingleViaOutlookPc(item, 'draft')}
                                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-md transition cursor-pointer disabled:opacity-50"
                              >
                                <FilePlus2 className="w-3 h-3" />
                                <span>Bozza Outlook</span>
                              </button>

                              <button
                                type="button"
                                disabled={isItemBusy}
                                onClick={() => dispatchSingleViaOutlookPc(item, 'send')}
                                className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition shadow-xs cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3 h-3" />
                                <span>Invia Outlook PC</span>
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDispatchWeb(item)}
                            className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md transition cursor-pointer"
                          >
                            Outlook Web
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDispatchEml(item)}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition shadow-xs cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            <span>.EML</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-emerald-700 font-medium flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          {item.stato === 'Bozza' ? 'Bozza salvata in Outlook' : 'Inviata con successo'}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => onSetQueuedEmails((prev) => prev.filter((q) => q.id !== item.id))}
                        className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                        title="Rimuovi dalla coda"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-2xs space-y-2">
                      <div className="text-[11px] font-semibold text-slate-700 border-b border-slate-100 pb-1.5">
                        Oggetto: <span className="text-slate-900">{item.oggetto}</span>
                      </div>
                      {item.corpoHtml ? (
                        <div
                          className="text-slate-800 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
                          style={{ fontFamily: 'Arial, sans-serif', fontSize: '10pt', lineHeight: 1.5 }}
                          dangerouslySetInnerHTML={{ __html: item.corpoHtml }}
                        />
                      ) : (
                        <div className="whitespace-pre-wrap text-slate-800 font-sans leading-relaxed">
                          {item.corpo}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <RuleRolloverModal
        isOpen={isRolloverModalOpen}
        onClose={() => setIsRolloverModalOpen(false)}
        rules={rules}
        templates={templates}
        currentYear={currentYear}
        currentQuarter={currentQuarter}
        onConfirmRollover={(rolled, mode, tYear, tQuarter) => {
          onRolloverRules(rolled, mode, tYear, tQuarter);
          const qName = TRIMESTRI.find((t) => t.id === tQuarter)?.nome || tQuarter;
          setLastCheckMessage(
            `Ribaltate ${rolled.length} regole per ${qName} ${tYear} con le nuove date configurate.`
          );
          setTimeout(() => setLastCheckMessage(null), 5000);
        }}
      />
    </div>
  );
};
