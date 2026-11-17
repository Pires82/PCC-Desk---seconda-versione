import React, { useState } from 'react';
import { Order, EmailTemplate, AutomationRule, PlaceholderDefinition } from '../types';
import {
  generatePythonAppCode,
  generateBatRunner,
  generateRequirementsTxt,
  generateReadmeTxt,
} from '../utils/pythonScriptGenerator';
import { triggerFileDownload } from '../utils/storage';
import {
  Download,
  Terminal,
  Copy,
  Check,
  FileCode,
  CheckCircle2,
  Laptop,
  CalendarClock,
} from 'lucide-react';

interface PythonAppTabProps {
  orders: Order[];
  templates: EmailTemplate[];
  rules: AutomationRule[];
  placeholders?: PlaceholderDefinition[];
  outlookSenderEmail?: string;
  onChangeOutlookSenderEmail?: (email: string) => void;
}

export const PythonAppTab: React.FC<PythonAppTabProps> = ({
  orders,
  templates,
  rules,
  placeholders = [],
  outlookSenderEmail = '',
  onChangeOutlookSenderEmail,
}) => {
  const [activeCodeTab, setActiveCodeTab] = useState<'python' | 'bat' | 'req' | 'readme'>('python');
  const [copied, setCopied] = useState(false);

  const pythonCode = generatePythonAppCode(
    orders,
    templates,
    rules,
    outlookSenderEmail,
    placeholders
  );
  const batCode = generateBatRunner();
  const reqCode = generateRequirementsTxt();
  const readmeCode = generateReadmeTxt();

  const handleDownloadPython = () => {
    triggerFileDownload(pythonCode, 'outlook_gestionale_app.py', 'text/x-python;charset=utf-8');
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

  const handleDownloadDataJson = () => {
    const json = JSON.stringify({ orders, templates, rules, placeholders }, null, 2);
    triggerFileDownload(json, 'dati_gestionale.json', 'application/json;charset=utf-8');
  };

  const handleDownloadAll = () => {
    handleDownloadPython();
    setTimeout(handleDownloadBat, 200);
    setTimeout(handleDownloadRequirements, 400);
    setTimeout(handleDownloadDataJson, 600);
    setTimeout(handleDownloadReadme, 800);
  };

  const getActiveCode = () => {
    switch (activeCodeTab) {
      case 'python':
        return pythonCode;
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
                Programma Outlook Windows (COM + Ponte PC)
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight">
              App Windows per Programma Outlook + Scheduler Automatico Date Programmate
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Dialoga direttamente con il programma <strong>Microsoft Outlook</strong> aperto sul tuo PC (anche con indirizzi aziendali non @outlook.com) tramite <code className="text-blue-300 font-mono">win32com.client</code>: seleziona esattamente uno dei tuoi 2 indirizzi con <code className="text-blue-300 font-mono">SendUsingAccount</code>, calcola in autonomia le date (Non pagate, 003, soglia 2019), mantiene Arial 10pt ed esegue gli invii programmati (es. <strong>01/01/2027</strong>) su <strong>tutti i Comuni</strong>.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              onClick={handleDownloadAll}
              className="flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-slate-900 bg-blue-400 hover:bg-blue-300 rounded-lg transition shadow-xs cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Scarica Pacchetto Completo</span>
            </button>
          </div>
        </div>

        {/* Quick steps */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-6 pt-6 border-t border-slate-800 text-xs">
          <div className="p-3 bg-slate-800/60 rounded-lg border border-slate-700/60">
            <div className="font-bold text-blue-400 mb-1">01. Scarica nella stessa cartella</div>
            <p className="text-slate-300 text-[11px]">
              Scarica <code className="text-blue-300">outlook_gestionale_app.py</code>, <code className="text-blue-300">dati_gestionale.json</code> e <code className="text-blue-300">avvia_app_windows.bat</code>.
            </p>
          </div>
          <div className="p-3 bg-slate-800/60 rounded-lg border border-slate-700/60">
            <div className="font-bold text-emerald-400 mb-1">02. Doppio clic su .bat (Ponte PC attivo)</div>
            <p className="text-slate-300 text-[11px]">
              Apre l&apos;app Windows e attiva il Ponte Locale (<code className="text-emerald-300">127.0.0.1:5678</code>): anche questo gestionale web potrà inviare o salvare bozze dentro il tuo programma Outlook!
            </p>
          </div>
          <div className="p-3 bg-slate-800/60 rounded-lg border border-slate-700/60">
            <div className="font-bold text-amber-400 mb-1 flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5" />
              <span>03. Date dinamiche &amp; scheduler</span>
            </div>
            <p className="text-slate-300 text-[11px]">
              Controlla ogni 30s le regole a data fissa (es. 01/01/2027) e spedisce a tutti gli enti adattando date e materiali mancanti.
            </p>
          </div>
        </div>
      </div>

      {/* Outlook Sender Account Binding Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-xs font-bold text-slate-900">
            Account Mittente nel Programma Outlook (se usi 2 indirizzi diversi)
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Scrivi l&apos;indirizzo email configurato nel tuo Outlook Desktop (es. <code className="text-slate-700">nome@tuodominio.it</code>): sia lo script che i file .EML useranno solo quell&apos;account.
          </p>
        </div>
        <input
          type="email"
          value={outlookSenderEmail}
          onChange={(e) => onChangeOutlookSenderEmail?.(e.target.value)}
          placeholder="es. indirizzo.lavoro@dominio.it"
          className="w-full sm:w-80 px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
        />
      </div>

      {/* Download Action Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          onClick={handleDownloadPython}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <FileCode className="w-5 h-5 text-blue-600 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Script Python + Ponte PC</div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">outlook_gestionale_app.py</div>
          </div>
          <div className="text-[11px] text-blue-600 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Scarica .py
          </div>
        </button>

        <button
          onClick={handleDownloadBat}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <Terminal className="w-5 h-5 text-emerald-600 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Launcher Windows</div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">avvia_app_windows.bat</div>
          </div>
          <div className="text-[11px] text-emerald-600 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Scarica .bat
          </div>
        </button>

        <button
          onClick={handleDownloadDataJson}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <Laptop className="w-5 h-5 text-purple-600 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Ordini, Modelli &amp; Regole</div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">dati_gestionale.json</div>
          </div>
          <div className="text-[11px] text-purple-600 font-semibold mt-3 flex items-center gap-1">
            <Download className="w-3 h-3" /> Esporta JSON
          </div>
        </button>

        <button
          onClick={handleDownloadReadme}
          className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-xs transition text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <CheckCircle2 className="w-5 h-5 text-slate-700 mb-2 group-hover:scale-110 transition-transform" />
            <div className="text-xs font-bold text-slate-900">Guida Windows</div>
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
