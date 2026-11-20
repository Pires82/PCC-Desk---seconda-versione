import React, { useState } from 'react';
import { Order, EmailTemplate, AutomationRule, PlaceholderDefinition, Trimestre } from '../types';
import {
  generatePythonAppCode,
  generateExeBuilderBat,
  generateBatRunner,
  generateRequirementsTxt,
  generateReadmeTxt,
} from '../utils/pythonScriptGenerator';
import {
  checkOutlookBridgeHealth,
  dispatchViaOutlookBridge,
  OutlookBridgeHealth,
} from '../services/outlookBridge';
import { triggerFileDownload } from '../utils/storage';
import { createZipBlob } from '../utils/zipBuilder';
import {
  Download,
  Terminal,
  Copy,
  Check,
  FileCode,
  CheckCircle2,
  Laptop,
  CalendarClock,
  Package,
  ShieldCheck,
  Activity,
  Send,
  AlertTriangle,
} from 'lucide-react';

interface PythonAppTabProps {
  orders: Order[];
  templates: EmailTemplate[];
  rules: AutomationRule[];
  placeholders?: PlaceholderDefinition[];
  outlookSenderEmail?: string;
  onChangeOutlookSenderEmail?: (email: string) => void;
  currentYear?: number;
  currentQuarter?: Trimestre;
}

export const PythonAppTab: React.FC<PythonAppTabProps> = ({
  orders,
  templates,
  rules,
  placeholders = [],
  outlookSenderEmail = '',
  onChangeOutlookSenderEmail,
  currentYear,
  currentQuarter,
}) => {
  const [activeCodeTab, setActiveCodeTab] = useState<'python' | 'exe' | 'bat' | 'req' | 'readme'>('python');
  const [copied, setCopied] = useState(false);

  const [testMode, setTestMode] = useState<boolean>(false);
  const [testRecipientEmail, setTestRecipientEmail] = useState<string>(outlookSenderEmail);
  const [appUrl, setAppUrl] = useState<string>(() =>
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : ''
  );

  const [bridgeChecking, setBridgeChecking] = useState(false);
  const [pingLoading, setPingLoading] = useState(false);
  const [bridgeHealth, setBridgeHealth] = useState<OutlookBridgeHealth | null>(null);
  const [bridgeStatusMsg, setBridgeStatusMsg] = useState<string | null>(null);
  const [bridgeErrorMsg, setBridgeErrorMsg] = useState<string | null>(null);

  const effectiveTestRecipient = testRecipientEmail.trim() || outlookSenderEmail.trim();

  const pythonCode = generatePythonAppCode(
    orders,
    templates,
    rules,
    outlookSenderEmail,
    placeholders,
    {
      currentYear,
      currentQuarter,
      testMode,
      testRecipientEmail: effectiveTestRecipient,
      appUrl,
    }
  );
  const exeBuilderCode = generateExeBuilderBat();
  const batCode = generateBatRunner();
  const reqCode = generateRequirementsTxt();
  const readmeCode = generateReadmeTxt();

  const handleDownloadPython = () => {
    triggerFileDownload(pythonCode, 'outlook_gestionale_app.py', 'text/x-python;charset=utf-8');
  };

  const handleDownloadExeBuilder = () => {
    triggerFileDownload(exeBuilderCode, 'crea_eseguibile_exe.bat', 'application/x-bat;charset=utf-8');
  };

  const handleDownloadBat = () => {
    triggerFileDownload(batCode, 'avvia_app_windows.bat', 'application/x-bat;charset=utf-8');
  };

  const handleDownloadRequirements = () => {
    triggerFileDownload(reqCode, 'requirements.txt', 'text/plain;charset=utf-8');
  };

  const handleDownloadReadme = () => {
    triggerFileDownload(readmeCode, 'README_WINDOWS.txt', 'text/plain;charset=utf-8');
  };

  const buildDataJsonString = () =>
    JSON.stringify(
      {
        orders,
        templates,
        rules,
        placeholders,
        activeYear: currentYear ?? null,
        activeQuarter: currentQuarter ?? null,
        webAppUrl: appUrl.trim(),
        testMode,
        testRecipientEmail: effectiveTestRecipient,
        dispatchedKeys: [],
      },
      null,
      2
    );

  const handleDownloadDataJson = () => {
    triggerFileDownload(buildDataJsonString(), 'dati_gestionale.json', 'application/json;charset=utf-8');
  };

  const handleDownloadAll = () => {
    const zipBlob = createZipBlob([
      { name: 'outlook_gestionale_app.py', content: pythonCode },
      { name: 'crea_eseguibile_exe.bat', content: exeBuilderCode },
      { name: 'avvia_app_windows.bat', content: batCode },
      { name: 'requirements.txt', content: reqCode },
      { name: 'dati_gestionale.json', content: buildDataJsonString() },
      { name: 'README_WINDOWS.txt', content: readmeCode },
    ]);
    triggerFileDownload(zipBlob, 'PCCDesk_Windows_Pack.zip', 'application/zip');
  };

  const handleCheckBridge = async () => {
    setBridgeChecking(true);
    setBridgeErrorMsg(null);
    setBridgeStatusMsg(null);
    const health = await checkOutlookBridgeHealth();
    setBridgeChecking(false);
    setBridgeHealth(health);
    if (!health || !health.ok) {
      setBridgeErrorMsg(
        'Nessuna risposta su 127.0.0.1:5678. Su Windows, avvia prima PCCDesk_Outlook.exe (oppure avvia_app_windows.bat).'
      );
      return;
    }
    setBridgeStatusMsg(
      `Connesso a ${health.isFrozenExe ? 'PCCDesk_Outlook.exe (.EXE)' : 'Script Python'} v${health.version || '2.x'} · Modalità: ${
        health.testMode ? 'TEST SICURO (Dry-Run)' : 'PRODUZIONE'
      } · Account Outlook rilevati: ${health.accounts.length}`
    );
  };

  const handlePingBridgeDryRun = async () => {
    setPingLoading(true);
    setBridgeErrorMsg(null);
    try {
      const target = effectiveTestRecipient || 'test@localhost';
      const res = await dispatchViaOutlookBridge({
        to: target,
        subject: 'Ping Test Dry-Run PCC Desk',
        body: 'Verifica comunicazione sicura tra Gestionale Web ed Eseguibile Windows.',
        mode: 'draft',
        senderEmail: outlookSenderEmail || undefined,
        dryRun: true,
      });
      setBridgeStatusMsg(`${res.status} (Account: ${res.usedAccount || 'simulato'})`);
    } catch (err) {
      setBridgeErrorMsg(err instanceof Error ? err.message : 'Errore test Dry-Run ponte locale.');
    } finally {
      setPingLoading(false);
    }
  };

  const getActiveCode = () => {
    switch (activeCodeTab) {
      case 'python':
        return pythonCode;
      case 'exe':
        return exeBuilderCode;
      case 'bat':
        return batCode;
      case 'req':
        return reqCode;
      case 'readme':
        return readmeCode;
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(getActiveCode());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-slate-900 text-white p-6 rounded-xl shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase tracking-wider text-blue-400 font-mono font-semibold">
                Eseguibile Windows (.EXE) + Ponte Locale Outlook
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight">
              Compilatore PCCDesk_Outlook.exe &amp; Ponte Locale Outlook
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Genera il pacchetto pronto per compilare in 1 clic <code className="text-amber-300 font-mono">PCCDesk_Outlook.exe</code> su Windows tramite PyInstaller: dialoga con <strong>Microsoft Outlook</strong> aperto sul PC tramite <code className="text-blue-300 font-mono">win32com.client</code>, seleziona esattamente il mittente con <code className="text-blue-300 font-mono">SendUsingAccount</code>, calcola le date dinamiche ed esegue regolarmente bozze, invii diretti e scheduler automatico.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              onClick={handleDownloadAll}
              className="flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-slate-900 bg-blue-400 hover:bg-blue-300 rounded-lg transition shadow-xs cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Scarica Pacchetto Unico (.ZIP)</span>
            </button>
          </div>
        </div>

        {/* Quick steps */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-6 pt-6 border-t border-slate-800 text-xs">
          <div className="p-3 bg-slate-800/60 rounded-lg border border-slate-700/60">
            <div className="font-bold text-amber-400 mb-1 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" />
              <span>01. Estrai lo ZIP &amp; crea .EXE</span>
            </div>
            <p className="text-slate-300 text-[11px]">
              Fai tasto destro su <code className="text-amber-300">PCCDesk_Windows_Pack.zip</code> → <strong>Estrai tutto</strong>, poi doppio clic su <code className="text-amber-300">crea_eseguibile_exe.bat</code> (rileva Python automaticamente).
            </p>
          </div>
          <div className="p-3 bg-slate-800/60 rounded-lg border border-slate-700/60">
            <div className="font-bold text-emerald-400 mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>02. Operativo subito su Outlook</span>
            </div>
            <p className="text-slate-300 text-[11px]">
              L&apos;eseguibile parte in <strong>Modalità Normale</strong> pronto per bozze, invii verso i destinatari configurati e scheduler 30s (con Diagnostica e Dry-Run opzionali).
            </p>
          </div>
          <div className="p-3 bg-slate-800/60 rounded-lg border border-slate-700/60">
            <div className="font-bold text-blue-400 mb-1 flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5" />
              <span>03. Verifica live Ponte 127.0.0.1:5678</span>
            </div>
            <p className="text-slate-300 text-[11px]">
              Una volta avviato <code className="text-blue-300">PCCDesk_Outlook.exe</code> su Windows, verifica qui sotto la connessione diretta dal browser prima del passaggio in produzione.
            </p>
          </div>
        </div>
      </div>

      {/* Configurazione Test Sicuro + Account Mittente + URL Gestionale + Verifica Live Ponte */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1.5">
          <label className="block text-xs font-bold text-blue-950">
            URL Interfaccia Completa (aperto automaticamente dall&apos;.EXE con grafica e impostazioni identiche a qui)
          </label>
          <p className="text-[11px] text-blue-800">
            All&apos;avvio su Windows, <code className="font-mono bg-white px-1 rounded">PCCDesk_Outlook.exe</code> apre questa esatta interfaccia in finestra Desktop dedicata (via Edge/Chrome) mantenendo attivo il Ponte Outlook (<code className="font-mono bg-white px-1 rounded">127.0.0.1:5678</code>).
          </p>
          <input
            type="url"
            value={appUrl}
            onChange={(e) => setAppUrl(e.target.value)}
            placeholder="https://..."
            className="w-full px-3 py-2 text-xs font-mono border border-blue-200 rounded-lg bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-900">
              Account Mittente nel Programma Outlook
            </label>
            <p className="text-[11px] text-slate-500">
              Indirizzo configurato in Outlook Desktop (usato per <code className="text-slate-700">SendUsingAccount</code> e verifica diagnostica).
            </p>
            <input
              type="email"
              value={outlookSenderEmail}
              onChange={(e) => onChangeOutlookSenderEmail?.(e.target.value)}
              placeholder="es. indirizzo.lavoro@dominio.it"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-900">
              Email Destinatario per Test Reale (opzionale)
            </label>
            <p className="text-[11px] text-slate-500">
              Indirizzo opzionale usato solo dal pulsante manuale &quot;Invia 1 Mail di Prova&quot; nel motore Outlook.
            </p>
            <input
              type="email"
              value={testRecipientEmail}
              onChange={(e) => setTestRecipientEmail(e.target.value)}
              placeholder={outlookSenderEmail || 'tua.email.test@dominio.it'}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <label className="inline-flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={testMode}
              onChange={(e) => setTestMode(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
            <div>
              <span className="text-xs font-bold text-slate-900 block">
                Avvia .EXE in Simulazione Dry-Run (opzionale, blocca invii reali)
              </span>
              <span className="text-[11px] text-slate-500">
                Lascia disattivato per far funzionare normalmente l&apos;eseguibile con le tue email interne e lo scheduler automatico.
              </span>
            </div>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCheckBridge}
              disabled={bridgeChecking}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition cursor-pointer disabled:opacity-60"
            >
              <Activity className="w-3.5 h-3.5 text-blue-600" />
              <span>{bridgeChecking ? 'Verifica in corso...' : 'Verifica Stato Ponte / .EXE (127.0.0.1:5678)'}</span>
            </button>

            <button
              type="button"
              onClick={handlePingBridgeDryRun}
              disabled={pingLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5 text-amber-700" />
              <span>{pingLoading ? 'Simulazione...' : 'Invia Ping Test Dry-Run al Ponte'}</span>
            </button>
          </div>
        </div>

        {(bridgeStatusMsg || bridgeErrorMsg || bridgeHealth) && (
          <div
            className={`p-3 rounded-lg border text-xs ${
              bridgeErrorMsg
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-start gap-2">
              {bridgeErrorMsg ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                {bridgeStatusMsg && <div className="font-semibold">{bridgeStatusMsg}</div>}
                {bridgeErrorMsg && <div className="font-medium">{bridgeErrorMsg}</div>}
                {bridgeHealth && bridgeHealth.ok && (
                  <div className="text-[11px] text-emerald-800 flex flex-wrap gap-x-4 gap-y-1">
                    <span>Outlook COM: {bridgeHealth.outlookAvailable ? 'Pronto' : 'Non rilevato'}</span>
                    {typeof bridgeHealth.ordersCount === 'number' && (
                      <span>Ordini caricati: {bridgeHealth.ordersCount}</span>
                    )}
                    {typeof bridgeHealth.rulesCount === 'number' && (
                      <span>Regole caricate: {bridgeHealth.rulesCount}</span>
                    )}
                    {bridgeHealth.accounts.length > 0 && (
                      <span>Account: {bridgeHealth.accounts.join(', ')}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Download Action Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          onClick={handleDownloadExeBuilder}
          className="p-4 bg-amber-50/70 rounded-xl border border-amber-300 hover:border-amber-500 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <Package className="w-5 h-5 text-amber-600 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Builder .EXE (1 Clic)</div>
            <div className="text-[11px] text-slate-600 font-mono mt-0.5">crea_eseguibile_exe.bat</div>
          </div>
          <div className="text-[11px] text-amber-700 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Compila PCCDesk_Outlook.exe
          </div>
        </button>

        <button
          onClick={handleDownloadPython}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <FileCode className="w-5 h-5 text-blue-600 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Sorgente App + Ponte PC</div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">outlook_gestionale_app.py</div>
          </div>
          <div className="text-[11px] text-blue-600 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Scarica .py
          </div>
        </button>

        <button
          onClick={handleDownloadDataJson}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <Laptop className="w-5 h-5 text-purple-600 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Dati + Config Test</div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">dati_gestionale.json</div>
          </div>
          <div className="text-[11px] text-purple-600 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Esporta JSON
          </div>
        </button>

        <button
          onClick={handleDownloadBat}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <Terminal className="w-5 h-5 text-emerald-600 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Avvio Diretto Python</div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">avvia_app_windows.bat</div>
          </div>
          <div className="text-[11px] text-emerald-600 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Scarica .bat
          </div>
        </button>

        <button
          onClick={handleDownloadReadme}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <CheckCircle2 className="w-5 h-5 text-slate-700 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Guida .EXE &amp; Test</div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">README_WINDOWS.txt</div>
          </div>
          <div className="text-[11px] text-slate-700 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Leggi guida
          </div>
        </button>
      </div>

      {/* Interactive Code Viewer */}
      <div className="bg-slate-950 text-slate-200 rounded-xl border border-slate-800 shadow-md overflow-hidden">
        {/* Code tabs */}
        <div className="flex items-center justify-between px-4 py-2 bg-slate-900/90 border-b border-slate-800">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setActiveCodeTab('python')}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition cursor-pointer ${
                activeCodeTab === 'python'
                  ? 'bg-slate-800 text-blue-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              outlook_gestionale_app.py
            </button>
            <button
              onClick={() => setActiveCodeTab('exe')}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition cursor-pointer ${
                activeCodeTab === 'exe'
                  ? 'bg-slate-800 text-amber-300 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              crea_eseguibile_exe.bat
            </button>
            <button
              onClick={() => setActiveCodeTab('bat')}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition cursor-pointer ${
                activeCodeTab === 'bat'
                  ? 'bg-slate-800 text-emerald-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              avvia_app_windows.bat
            </button>
            <button
              onClick={() => setActiveCodeTab('req')}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition cursor-pointer ${
                activeCodeTab === 'req'
                  ? 'bg-slate-800 text-purple-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              requirements.txt
            </button>
            <button
              onClick={() => setActiveCodeTab('readme')}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition cursor-pointer ${
                activeCodeTab === 'readme'
                  ? 'bg-slate-800 text-amber-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              README_WINDOWS.txt
            </button>
          </div>

          <button
            onClick={handleCopyCode}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-mono text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-md transition cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Copiato!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copia Codice</span>
              </>
            )}
          </button>
        </div>

        {/* Code Content */}
        <div className="p-4 overflow-x-auto max-h-[550px] overflow-y-auto font-mono text-xs leading-relaxed text-slate-300">
          <pre>{getActiveCode()}</pre>
        </div>
      </div>
    </div>
  );
};
