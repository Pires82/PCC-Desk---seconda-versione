import React, { useState, useEffect, useRef } from 'react';
import {
  Order,
  EmailTemplate,
  EmailLog,
  PlaceholderDefinition,
  TemplateCategoria,
  EmailAttachmentPayload,
} from '../types';
import {
  renderEmail,
  downloadAsEml,
  createMailtoLink,
  createOutlookWebLink,
  calculateOrderEmailDates,
  isAvvioCategory,
  isReportCategory,
} from '../utils/emailRenderer';
import { wrapEmailHtmlDocument } from '../utils/htmlSanitizer';
import {
  checkOutlookBridgeHealth,
  dispatchViaOutlookBridge,
  OutlookBridgeHealth,
} from '../services/outlookBridge';
import {
  X,
  Send,
  Download,
  ExternalLink,
  Mail,
  CheckCircle2,
  Copy,
  Check,
  Clock,
  Calendar,
  FilePlus2,
  AlertCircle,
  Loader2,
  Laptop,
  RefreshCw,
  Paperclip,
  Trash2,
  AlertTriangle,
} from 'lucide-react';

interface SendEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order | null;
  templates: EmailTemplate[];
  placeholders?: PlaceholderDefinition[];
  outlookSenderEmail?: string;
  onChangeOutlookSenderEmail?: (email: string) => void;
  onLogSent: (log: EmailLog, targetOrderId?: string) => void;
  onPostSendOrderUpdate?: (
    orderId: string,
    opts: { template?: EmailTemplate; timestamp?: string }
  ) => void;
  preferredCategory?: TemplateCategoria;
}

type PendingDispatchAction =
  | { kind: 'bridge'; mode: 'display' | 'draft' | 'send' }
  | { kind: 'eml' }
  | { kind: 'web' }
  | { kind: 'mailto' };

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SendEmailModal: React.FC<SendEmailModalProps> = ({
  isOpen,
  onClose,
  order,
  templates,
  placeholders,
  outlookSenderEmail = '',
  onChangeOutlookSenderEmail,
  onLogSent,
  onPostSendOrderUpdate,
  preferredCategory,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || ''
  );
  const [copied, setCopied] = useState<boolean>(false);
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [bridgeHealth, setBridgeHealth] = useState<OutlookBridgeHealth | null>(null);
  const [sendingPcMode, setSendingPcMode] = useState<'send' | 'draft' | 'display' | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [attachments, setAttachments] = useState<EmailAttachmentPayload[]>([]);
  const [pendingReportConfirmAction, setPendingReportConfirmAction] =
    useState<PendingDispatchAction | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const probeLocalBridge = async () => {
    setCheckingBridge(true);
    const res = await checkOutlookBridgeHealth();
    setBridgeHealth(res);
    setCheckingBridge(false);
    if (res?.accounts?.length && !outlookSenderEmail.trim()) {
      onChangeOutlookSenderEmail?.(res.accounts[0]);
    }
  };

  useEffect(() => {
    if (isOpen) {
      probeLocalBridge();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (templates.length === 0) {
      setSelectedTemplateId('');
      return;
    }
    if (preferredCategory) {
      const matched =
        templates.find((t) => t.categoria === preferredCategory) ||
        (preferredCategory === 'Avvio'
          ? templates.find(
              (t) =>
                t.nome.toLowerCase().includes('avvio') ||
                t.nome.toLowerCase().includes('attivaz')
            )
          : undefined);
      if (matched) {
        setSelectedTemplateId(matched.id);
        return;
      }
    }
    if (!templates.some((t) => t.id === selectedTemplateId)) {
      setSelectedTemplateId(templates[0].id);
    }
  }, [templates, selectedTemplateId, isOpen, preferredCategory, order?.id]);

  useEffect(() => {
    if (!isOpen) {
      setAttachments([]);
      setPendingReportConfirmAction(null);
      setErrorNotice(null);
      setSentNotice(null);
    }
  }, [isOpen, order?.id]);

  if (!isOpen || !order) return null;

  const hasTemplates = templates.length > 0;
  const currentTemplate = templates.find((t) => t.id === selectedTemplateId) || templates[0];
  const rendered = currentTemplate
    ? renderEmail(currentTemplate, order, placeholders)
    : { to: order.emails.join('; '), subject: '', body: '', bodyHtml: undefined };
  const emailDates = calculateOrderEmailDates(order);

  const isCurrentAvvio = isAvvioCategory(currentTemplate?.categoria);
  const isCurrentReport = isReportCategory(currentTemplate?.categoria);
  const requiresReportAttachmentWarning = isCurrentReport && attachments.length !== 3;

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setErrorNotice(null);

    const readOne = (file: File): Promise<EmailAttachmentPayload> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const commaIdx = result.indexOf(',');
          const contentBase64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : '';
          resolve({
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            contentBase64,
            size: file.size,
          });
        };
        reader.onerror = () => reject(new Error(`Impossibile leggere "${file.name}"`));
        reader.readAsDataURL(file);
      });

    try {
      const parsed = await Promise.all(Array.from(fileList).map(readOne));
      setAttachments((prev) => [...prev, ...parsed]);
      setPendingReportConfirmAction(null);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Errore nel caricamento allegati.');
    } finally {
      e.target.value = '';
    }
  };

  const handleRemoveAttachment = (idx: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== idx));
    setPendingReportConfirmAction(null);
  };

  const recordPostSendUpdate = () => {
    if (!onPostSendOrderUpdate || !currentTemplate) return;
    if (isCurrentAvvio || isCurrentReport) {
      const now = new Date();
      const dStr = now.toLocaleDateString('it-IT');
      const tStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      onPostSendOrderUpdate(order.id, {
        template: currentTemplate,
        timestamp: `${dStr} ${tStr}`,
      });
    }
  };

  const handleDesktopOutlookAction = async (
    mode: 'display' | 'draft' | 'send',
    skipWarning = false
  ) => {
    setErrorNotice(null);
    if (!currentTemplate) {
      setErrorNotice('Nessun modello email configurato. Crea prima un modello nella scheda Modelli.');
      return;
    }
    if (!rendered.to.trim()) {
      setErrorNotice("Nessun indirizzo email destinatario valido presente sull'ente.");
      return;
    }
    if (!skipWarning && requiresReportAttachmentWarning) {
      setPendingReportConfirmAction({ kind: 'bridge', mode });
      return;
    }
    setPendingReportConfirmAction(null);
    setSendingPcMode(mode);
    try {
      const res = await dispatchViaOutlookBridge({
        to: rendered.to,
        subject: rendered.subject,
        body: rendered.body,
        bodyHtml: rendered.bodyHtml,
        mode,
        senderEmail: outlookSenderEmail.trim(),
        attachments: attachments.length > 0 ? attachments : undefined,
      });
      onLogSent({
        id: `LOG-${Date.now().toString().slice(-5)}`,
        dataInvio: new Date().toISOString(),
        comune: order.nomeComune,
        email: rendered.to,
        oggetto: rendered.subject,
        templateNome: currentTemplate.nome,
        canale: 'Programma Outlook PC',
        stato: mode === 'send' ? 'Successo' : 'Bozza creata',
        note: `${res.status}${
          attachments.length > 0 ? ` · ${attachments.length} allegati` : ''
        } (Mittente: ${res.usedAccount || outlookSenderEmail || 'predefinito'})`,
      }, order.id);
      if (mode === 'send' || mode === 'display') {
        recordPostSendUpdate();
      }
      setSentNotice(
        `${res.status} nel programma Microsoft Outlook${
          res.usedAccount ? ` (${res.usedAccount})` : ''
        }!`
      );
      setTimeout(() => setSentNotice(null), 5000);
    } catch (err) {
      setErrorNotice(
        err instanceof Error
          ? `${err.message} Puoi comunque cliccare ".EML" per aprire l'email subito nel programma Outlook.`
          : 'Ponte Outlook PC non avviato.'
      );
    } finally {
      setSendingPcMode(null);
    }
  };

  const handleDownloadEml = (skipWarning = false) => {
    if (!currentTemplate) return;
    if (!skipWarning && requiresReportAttachmentWarning) {
      setPendingReportConfirmAction({ kind: 'eml' });
      return;
    }
    setPendingReportConfirmAction(null);
    downloadAsEml(
      rendered.to,
      rendered.subject,
      rendered.body,
      order.nomeComune,
      rendered.bodyHtml,
      outlookSenderEmail,
      attachments.length > 0 ? attachments : undefined
    );

    const log: EmailLog = {
      id: `LOG-${Date.now().toString().slice(-4)}`,
      dataInvio: new Date().toISOString(),
      comune: order.nomeComune,
      email: rendered.to,
      oggetto: rendered.subject,
      templateNome: currentTemplate.nome,
      canale: 'Outlook Desktop (.eml)',
      stato: 'Bozza creata',
      note: `File .EML generato per apertura immediata nel programma Microsoft Outlook${
        attachments.length > 0 ? ` (${attachments.length} allegati inclusi)` : ''
      }.`,
    };
    onLogSent(log, order.id);
    recordPostSendUpdate();
    setSentNotice(
      'File .EML scaricato! Doppio clic per aprirlo pronto nel tuo programma Microsoft Outlook.'
    );
    setTimeout(() => setSentNotice(null), 4000);
  };

  const handleOpenOutlookWeb = (skipWarning = false) => {
    if (!currentTemplate) return;
    if (!skipWarning && requiresReportAttachmentWarning) {
      setPendingReportConfirmAction({ kind: 'web' });
      return;
    }
    setPendingReportConfirmAction(null);
    const url = createOutlookWebLink(rendered.to, rendered.subject, rendered.body);
    window.open(url, '_blank');

    onLogSent({
      id: `LOG-${Date.now().toString().slice(-4)}`,
      dataInvio: new Date().toISOString(),
      comune: order.nomeComune,
      email: rendered.to,
      oggetto: rendered.subject,
      templateNome: currentTemplate.nome,
      canale: 'Outlook Web',
      stato: 'Successo',
      note: 'Aperto compositore web Outlook.',
    }, order.id);
    recordPostSendUpdate();
  };

  const handleMailto = (skipWarning = false) => {
    if (!currentTemplate) return;
    if (!skipWarning && requiresReportAttachmentWarning) {
      setPendingReportConfirmAction({ kind: 'mailto' });
      return;
    }
    setPendingReportConfirmAction(null);
    const url = createMailtoLink(rendered.to, rendered.subject, rendered.body);
    window.location.href = url;

    onLogSent({
      id: `LOG-${Date.now().toString().slice(-4)}`,
      dataInvio: new Date().toISOString(),
      comune: order.nomeComune,
      email: rendered.to,
      oggetto: rendered.subject,
      templateNome: currentTemplate.nome,
      canale: 'Mailto Client',
      stato: 'Successo',
      note: 'Invocato client posta predefinito di Windows.',
    }, order.id);
    recordPostSendUpdate();
  };

  const handleConfirmPendingReportAction = () => {
    if (!pendingReportConfirmAction) return;
    const action = pendingReportConfirmAction;
    setPendingReportConfirmAction(null);
    if (action.kind === 'bridge') {
      handleDesktopOutlookAction(action.mode, true);
    } else if (action.kind === 'eml') {
      handleDownloadEml(true);
    } else if (action.kind === 'web') {
      handleOpenOutlookWeb(true);
    } else if (action.kind === 'mailto') {
      handleMailto(true);
    }
  };

  const handleCopyBody = async () => {
    const plainFull = `Oggetto: ${rendered.subject}\n\n${rendered.body}`;
    try {
      if (rendered.bodyHtml && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const htmlDoc = wrapEmailHtmlDocument(rendered.bodyHtml);
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([htmlDoc], { type: 'text/html' }),
            'text/plain': new Blob([rendered.body], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(plainFull);
      }
    } catch {
      navigator.clipboard.writeText(plainFull);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-3xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Invia con Programma Outlook - {order.nomeComune}
              </h3>
              <p className="text-xs text-slate-500">
                Destinatari: <span className="font-mono text-slate-700">{rendered.to}</span> · Anni:{' '}
                {order.anniAllineare}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notices */}
        {sentNotice && (
          <div className="px-6 py-2 bg-emerald-50 border-b border-emerald-100 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{sentNotice}</span>
          </div>
        )}
        {errorNotice && (
          <div className="px-6 py-2 bg-rose-50 border-b border-rose-100 text-xs text-rose-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorNotice}</span>
          </div>
        )}

        {/* Content */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Dynamic Dates Calculated Strip */}
          <div className="p-2.5 bg-indigo-50/80 border border-indigo-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 flex-wrap">
              <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="font-bold text-indigo-950">Date Email Calcolate:</span>
              <span className="px-2 py-0.5 rounded bg-white border border-indigo-200 font-semibold text-slate-800">
                Non pagate al {emailDates.dataNonPagate}
              </span>
              <span className="px-2 py-0.5 rounded bg-white border border-indigo-200 font-semibold text-slate-800">
                003 {emailDates.periodo003}
              </span>
              {emailDates.hasPre2019Arrears && (
                <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 font-bold text-amber-900">
                  Arretrati &lt;2019: 003 dal 01/01/2019
                </span>
              )}
              {emailDates.includePreviousQuarters && !emailDates.hasPre2019Arrears && (
                <span className="px-2 py-0.5 rounded bg-sky-100 border border-sky-300 font-semibold text-sky-900">
                  Include trimestri precedenti (Step prec.: No)
                </span>
              )}
            </div>
          </div>

          {/* Windows Outlook Desktop Program Connection Strip */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Laptop className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Programma Outlook su Windows (2 indirizzi aziendali)</span>
                {bridgeHealth?.ok ? (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                    Outlook PC Connesso
                  </span>
                ) : (
                  <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 text-[10px] font-semibold">
                    Modalità .EML / Offline
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                {bridgeHealth?.ok
                  ? 'Ponte Windows attivo: puoi inviare o creare bozze direttamente dentro il programma Outlook sul PC.'
                  : 'Con ".EML" apri subito la bozza in Outlook. Per l\'invio automatico senza clic avvia l\'app Windows dalla scheda App Python.'}
              </div>
            </div>

            <button
              type="button"
              onClick={probeLocalBridge}
              disabled={checkingBridge}
              className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${checkingBridge ? 'animate-spin' : ''}`} />
              <span>Verifica Outlook PC</span>
            </button>
          </div>

          {!hasTemplates && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-950 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs">
                <div className="font-bold">Nessun modello email configurato</div>
                <p className="text-amber-900 mt-0.5">
                  Vai nella scheda principale <strong>Modelli</strong> per creare il tuo primo modello email (o caricare i modelli base) prima di inviare o generare bozze.
                </p>
              </div>
            </div>
          )}

          {/* Template & Sender Selector */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                Seleziona Modello Email da Utilizzare
              </label>
              <select
                disabled={!hasTemplates}
                value={selectedTemplateId}
                onChange={(e) => {
                  setSelectedTemplateId(e.target.value);
                  setPendingReportConfirmAction(null);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white disabled:bg-slate-100 disabled:text-slate-400"
              >
                {!hasTemplates ? (
                  <option value="">Nessun modello presente</option>
                ) : (
                  templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      [{tpl.categoria}] {tpl.nome}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                Account Mittente nel Programma Outlook
              </label>
              {bridgeHealth?.accounts && bridgeHealth.accounts.length > 0 ? (
                <div className="flex gap-1.5">
                  <select
                    value={outlookSenderEmail}
                    onChange={(e) => onChangeOutlookSenderEmail?.(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs font-mono font-bold border border-emerald-300 rounded-lg bg-emerald-50 text-slate-900"
                  >
                    <option value="">Predefinito di Outlook</option>
                    {bridgeHealth.accounts.map((acc) => (
                      <option key={acc} value={acc}>
                        {acc}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <input
                  type="email"
                  value={outlookSenderEmail}
                  onChange={(e) => onChangeOutlookSenderEmail?.(e.target.value)}
                  placeholder="es. tuonome@tuodominio.it (uno dei 2 account Outlook)"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
                />
              )}
            </div>
          </div>

          {/* Rendered Subject */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Oggetto Email (Generato con dati dell&apos;ordine)
            </label>
            <div className="px-3 py-2 font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg select-all">
              {rendered.subject}
            </div>
          </div>

          {/* Rendered Body */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-slate-700">
                Corpo del Messaggio (Anteprima con segnaposto sostituiti)
              </label>
              <button
                type="button"
                onClick={handleCopyBody}
                className="text-blue-600 hover:text-blue-800 flex items-center gap-1 font-medium cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-600">Copiato negli appunti</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{rendered.bodyHtml ? 'Copia con formattazione' : 'Copia testo'}</span>
                  </>
                )}
              </button>
            </div>
            {rendered.bodyHtml ? (
              <div
                className="px-3.5 py-3 text-slate-800 bg-white border border-slate-200 rounded-lg max-h-60 overflow-y-auto"
                style={{ fontFamily: 'Arial, sans-serif', fontSize: '10pt' }}
                dangerouslySetInnerHTML={{ __html: rendered.bodyHtml }}
              />
            ) : (
              <pre className="px-3.5 py-3 text-slate-800 bg-slate-50 border border-slate-200 rounded-lg font-sans whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto select-all">
                {rendered.body}
              </pre>
            )}
          </div>

          {/* File Attachments Section */}
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Paperclip className="w-3.5 h-3.5 text-slate-600" />
                <span className="font-semibold text-slate-800">
                  Allegati Email ({attachments.length})
                </span>
                {isCurrentReport && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      attachments.length === 3
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    Report: {attachments.length}/3 file previsti
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={attachmentInputRef}
                  type="file"
                  multiple
                  onChange={handleAttachFiles}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => attachmentInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition cursor-pointer"
                >
                  <Paperclip className="w-3 h-3" />
                  <span>Allega file...</span>
                </button>
              </div>
            </div>

            {attachments.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-200 rounded-md text-[11px] text-slate-800"
                  >
                    <span className="font-medium truncate max-w-[180px]" title={att.name}>
                      {att.name}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      ({formatFileSize(att.size ?? 0)})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(idx)}
                      title={`Rimuovi ${att.name}`}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Nessun file allegato. Gli allegati vengono inclusi automaticamente in{' '}
                <strong>Outlook PC</strong> e nei file <strong>.EML</strong>.
              </p>
            )}
          </div>

          {/* Material recap */}
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div>
              <span className="text-slate-500 block">Non pagate:</span>
              <span className="font-bold text-slate-800">{order.materiale?.nonPagate}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Tracciato 003:</span>
              <span className="font-bold text-slate-800">{order.materiale?.flusso003}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Password:</span>
              <span className="font-bold text-slate-800">{order.materiale?.passwordRicevuta}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Export:</span>
              <span className="font-bold text-slate-800">
                {order.materiale?.exportRicevuto === 'In elaborazione' && order.materiale?.exportData
                  ? `In elaborazione ${order.materiale.exportData}`
                  : order.materiale?.exportRicevuto}
              </span>
            </div>
          </div>

          {/* Report 3-Attachment Inline Warning Confirmation */}
          {pendingReportConfirmAction && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    Attenzione: numero di allegati diverso da 3 ({attachments.length} allegat
                    {attachments.length === 1 ? 'o' : 'i'})
                  </div>
                  <p className="text-[11px] text-amber-900 mt-0.5">
                    Le email della categoria Report prevedono normalmente 3 file allegati. Vuoi allegare altri file o procedere comunque con l&apos;invio?
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => attachmentInputRef.current?.click()}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-blue-50 rounded-md cursor-pointer"
                >
                  Allega file
                </button>
                <button
                  type="button"
                  onClick={() => setPendingReportConfirmAction(null)}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPendingReportAction}
                  className="px-3 py-1.5 text-[11px] font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-md cursor-pointer"
                >
                  Procedi comunque
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-500">
            {isCurrentAvvio ? (
              <span className="text-blue-700 font-semibold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Aggiornerà data e ora di attivazione ({currentTemplate?.categoria})
              </span>
            ) : isCurrentReport ? (
              <span className="text-emerald-700 font-semibold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Aggiornerà data e ora del Report ({currentTemplate?.categoria})
              </span>
            ) : (
              'Invia o salva bozza nel programma Microsoft Outlook'
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={!hasTemplates}
              onClick={() => handleMailto(false)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
              <span>Mailto</span>
            </button>

            <button
              disabled={!hasTemplates}
              onClick={() => handleOpenOutlookWeb(false)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
              <span>Outlook Web</span>
            </button>

            <button
              disabled={!hasTemplates}
              onClick={() => handleDownloadEml(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Apri in Outlook (.EML)</span>
            </button>

            {bridgeHealth?.ok && (
              <>
                <button
                  type="button"
                  disabled={!hasTemplates || sendingPcMode !== null}
                  onClick={() => handleDesktopOutlookAction('draft', false)}
                  className="flex items-center gap-1.5 px-3 py-1.5 font-semibold text-indigo-900 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {sendingPcMode === 'draft' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FilePlus2 className="w-3.5 h-3.5" />
                  )}
                  <span>Bozza su Outlook PC</span>
                </button>
                <button
                  type="button"
                  disabled={!hasTemplates || sendingPcMode !== null}
                  onClick={() => handleDesktopOutlookAction('send', false)}
                  className="flex items-center gap-1.5 px-4 py-1.5 font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {sendingPcMode === 'send' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Invia via Outlook PC</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
