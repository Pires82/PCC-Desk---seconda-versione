import React, { useState } from 'react';
import { Order } from '../types';
import { cleanComuneName } from '../utils/emailRenderer';
import {
  X,
  ExternalLink,
  Shield,
  Copy,
  Check,
  Eye,
  EyeOff,
  Zap,
  KeyRound,
  FileCode,
  HelpCircle,
  Terminal,
} from 'lucide-react';

interface LoginAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order | null;
}

export const buildMefLoginUrl = (username?: string, password?: string): string => {
  const u = username || '';
  const p = password || '';
  return `https://access.rgs.mef.gov.it/rl/login?bmctx=F2FB8F406FB497AA416B2B165BEBBF27&password=${encodeURIComponent(p)}&contextType=external&max_authn_level=4&username=${encodeURIComponent(u)}&challenge_url=https%3A%2F%2Faccess.rgs.mef.gov.it%2Frl%2Flogin&request_id=-8556742056258047909&authn_try_count=0&locale=it_IT&resource_url=https%253A%252F%252Faccess.rgs.mef.gov.it%252Fcoauth%252Frest%252Fprivate%252Fauthorize%252Fargs`;
};

export const SPID_MEF_LOGIN_URL = 'https://access.rgs.mef.gov.it/rl/login';

export const LoginAssistantModal: React.FC<LoginAssistantModalProps> = ({
  isOpen,
  onClose,
  order,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [bookmarkletMode, setBookmarkletMode] = useState<'ente' | 'universale'>('ente');

  if (!isOpen || !order) return null;

  const isSpid = order.credenziali?.tipo === 'SPID';
  const cleanName = cleanComuneName(order.nomeComune);
  const username = order.credenziali?.nomeUtente || '';
  const password = order.credenziali?.password || '';
  const provider = order.credenziali?.spidProvider || 'Poste Italiane';

  const loginUrl = isSpid
    ? SPID_MEF_LOGIN_URL
    : buildMefLoginUrl(username, password);

  const handleCopy = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2500);
  };

  // Generate JavaScript Bookmarklet for 1-click autofill and auto-focusing on the Captcha input
  const entityBookmarkletCode = `javascript:(function(){
  var u=${JSON.stringify(username)};
  var p=${JSON.stringify(password)};
  var isSpid=${isSpid ? 'true' : 'false'};
  function fill(el,val){if(!el)return;el.focus();el.value=val;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}
  var userField=document.querySelector('input[name="username"],input[name="user"],input[id*="username"],input[id*="user"]');
  if(userField)fill(userField,u);
  var passField=document.querySelector('input[type="password"],input[name="password"],input[id*="pass"]');
  if(passField)fill(passField,p);
  if(isSpid){var spidBtn=document.querySelector('a.italia-it-button,button[id*="spid"],.spid-select,[data-spid-idp]');if(spidBtn)spidBtn.click();}
  var captchaField=document.querySelector('input[name*="captcha" i],input[id*="captcha" i],input[name*="codice" i],input[placeholder*="captcha" i]');
  if(captchaField){captchaField.focus();captchaField.select();}
})();`.replace(/\n\s*/g, ' ');

  const universalBookmarkletCode = `javascript:(async function(){
  try{
    var txt=await navigator.clipboard.readText();
    var d=JSON.parse(txt);
    if(!d||!d.pccdesk){alert('Prima clicca "Copia Credenziali Autofill" su PCC Desk!');return;}
    function fill(el,val){if(!el)return;el.focus();el.value=val;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}
    var userField=document.querySelector('input[name="username"],input[name="user"],input[id*="username"],input[id*="user"]');
    if(userField)fill(userField,d.u||'');
    var passField=document.querySelector('input[type="password"],input[name="password"],input[id*="pass"]');
    if(passField)fill(passField,d.p||'');
    if(d.spid){var spidBtn=document.querySelector('a.italia-it-button,button[id*="spid"],.spid-select,[data-spid-idp]');if(spidBtn)spidBtn.click();}
    var captchaField=document.querySelector('input[name*="captcha" i],input[id*="captcha" i],input[name*="codice" i],input[placeholder*="captcha" i]');
    if(captchaField){captchaField.focus();captchaField.select();}
  }catch(e){alert('Consenti accesso agli appunti o usa il segnalibro diretto per questo ente.');}
})();`.replace(/\n\s*/g, ' ');

  const activeBookmarkletCode =
    bookmarkletMode === 'ente' ? entityBookmarkletCode : universalBookmarkletCode;

  const universalPayload = JSON.stringify({
    pccdesk: true,
    ente: cleanName,
    u: username,
    p: password,
    spid: isSpid,
    provider,
  });

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white shadow-2xs ${
              isSpid ? 'bg-blue-600' : 'bg-emerald-600'
            }`}>
              {isSpid ? <Shield className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span>Accesso & Autocompilazione {isSpid ? 'SPID' : 'MEF'}:</span>
                <span className="text-blue-700">{cleanName}</span>
              </h3>
              <p className="text-xs text-slate-500">
                Credenziali pronte, apertura portale governativo e configurazione Segnalibro 1-Clic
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

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs text-slate-700">
          {/* Box Credenziali Pronte */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
              <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                Credenziali di Accesso Configurate
              </span>
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md ${
                isSpid
                  ? 'bg-blue-100 text-blue-900 border border-blue-200'
                  : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
              }`}>
                {isSpid ? `SPID Provider: ${provider}` : 'Accesso MEF Standard'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Username */}
              <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                <div className="flex items-center justify-between text-slate-500 mb-1">
                  <span className="font-semibold text-[10px]">Nome Utente / Username</span>
                  {copiedKey === 'user' ? (
                    <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> Copiato!
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleCopy(username, 'user')}
                      className="text-slate-400 hover:text-blue-600 transition cursor-pointer"
                      title="Copia Username"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="font-mono font-bold text-slate-900 text-xs select-all truncate">
                  {username || <span className="text-slate-400 font-normal italic">Non impostato</span>}
                </div>
              </div>

              {/* Password */}
              <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                <div className="flex items-center justify-between text-slate-500 mb-1">
                  <span className="font-semibold text-[10px]">Password Segreta</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="text-slate-400 hover:text-slate-700 transition cursor-pointer"
                      title={showPassword ? 'Nascondi' : 'Mostra'}
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {copiedKey === 'pass' ? (
                      <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-0.5">
                        <Check className="w-3 h-3" /> Copiata!
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCopy(password, 'pass')}
                        className="text-slate-400 hover:text-blue-600 transition cursor-pointer"
                        title="Copia Password"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="font-mono font-bold text-slate-900 text-xs select-all truncate">
                  {password ? (showPassword ? password : '••••••••••••') : <span className="text-slate-400 font-normal italic">Non impostata</span>}
                </div>
              </div>
            </div>
          </div>

          {/* Azione Principale: Tasto Accedi Diretto */}
          <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/70 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-blue-600" />
                  <span>1. Apri il Portale Governativo</span>
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {isSpid
                    ? 'Apre il portale MEF per l\'autenticazione tramite SPID.'
                    : 'Apre il link MEF in una nuova scheda.'}
                </p>
              </div>

              <a
                href={loginUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleCopy(username, 'user')}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 shadow-xs transition shrink-0 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Apri Portale MEF ({isSpid ? 'SPID' : 'Credenziali'})</span>
              </a>
            </div>
          </div>

          {/* Sezione Compilazione Automatica 1-Clic & Focus Captcha */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                <FileCode className="w-4 h-4 text-indigo-600" />
                <span>2. Come salvare il Segnalibro 1-Clic (Bookmarklet) nei Preferiti</span>
              </h4>

              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => setBookmarkletMode('ente')}
                  className={`px-2 py-1 text-[10px] font-bold rounded-md transition cursor-pointer ${
                    bookmarkletMode === 'ente'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Solo per {cleanName}
                </button>
                <button
                  type="button"
                  onClick={() => setBookmarkletMode('universale')}
                  className={`px-2 py-1 text-[10px] font-bold rounded-md transition cursor-pointer ${
                    bookmarkletMode === 'universale'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Unico per tutti gli Enti
                </button>
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-[11px] text-amber-900 flex items-start gap-2">
              <HelpCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Cos'è e perché va salvato nei Preferiti:</strong> un "Bookmarklet" non è un normale sito web, ma un piccolo comando JavaScript da salvare nella barra dei preferiti. Quando ti trovi sulla pagina di login del MEF, clicchi quel preferito e lui compila al volo <strong>Username</strong>, <strong>Password</strong> e mette il cursore nel <strong>Captcha</strong>.
              </div>
            </div>

            {bookmarkletMode === 'universale' && (
              <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-[11px] text-indigo-950 font-medium">
                  Prima di cliccare il preferito universale sul MEF, premi questo tasto per copiare le credenziali di <strong>{cleanName}</strong>:
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(universalPayload, 'payload')}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-[11px] shrink-0 flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'payload' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Credenziali Copiate!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copia Credenziali Autofill</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Codice URL Visibile + Pulsante Copia + Pulsante Trascinabile */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 text-[11px]">
                  Metodo 1 (Consigliato): Copia il codice URL e incollalo in un nuovo Preferito
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(activeBookmarkletCode, 'bmk')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition shadow-2xs cursor-pointer"
                >
                  {copiedKey === 'bmk' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Codice URL Copiato!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copia Codice URL Preferito</span>
                    </>
                  )}
                </button>
              </div>

              {/* Box con il link/codice visibile */}
              <input
                type="text"
                readOnly
                value={activeBookmarkletCode}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="w-full px-2.5 py-1.5 font-mono text-[10px] text-slate-700 bg-white border border-slate-300 rounded select-all focus:outline-none focus:border-indigo-500"
                title="Clicca per selezionare tutto il codice"
              />

              {/* Procedura passo passo Edge / Chrome */}
              <div className="text-[11px] text-slate-700 space-y-1 pt-1 bg-white p-2.5 rounded border border-slate-200/80">
                <div className="font-bold text-slate-900 mb-1">Come salvarlo nei Preferiti (Chrome o Microsoft Edge):</div>
                <div><strong>1.</strong> Premi <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-300 rounded font-mono text-[10px]">Ctrl</kbd> + <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-300 rounded font-mono text-[10px]">Shift</kbd> + <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-300 rounded font-mono text-[10px]">B</kbd> per mostrare la barra dei preferiti in alto.</div>
                <div><strong>2.</strong> Fai <strong>tasto destro</strong> sulla barra dei preferiti (nello spazio vuoto) e clicca <strong>"Aggiungi pagina..."</strong>.</div>
                <div><strong>3.</strong> Nel campo <strong>Nome</strong> scrivi <code className="bg-slate-100 px-1 rounded">{bookmarkletMode === 'ente' ? `MEF ${cleanName}` : 'Autofill MEF'}</code>.</div>
                <div><strong>4.</strong> Nel campo <strong>URL</strong> cancella quello che c'è e incolla (<kbd className="px-1 py-0.5 bg-slate-100 border border-slate-300 rounded font-mono text-[10px]">Ctrl</kbd> + <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-300 rounded font-mono text-[10px]">V</kbd>) il codice copiato qui sopra, poi premi <strong>Salva</strong>.</div>
                <div><strong>5.</strong> Quando sei sulla scheda del portale MEF, clicca quel preferito: compilerà utente, password e metterà il cursore sul Captcha!</div>
              </div>

              {/* Opzione trascinamento diretto (usando ref per bypassare blocco React 19) */}
              <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-200">
                <span className="text-[11px] text-slate-600">
                  Oppure (se il browser lo consente) trascina questo pulsante sulla barra dei preferiti:
                </span>
                <a
                  ref={(el) => {
                    if (el) {
                      el.setAttribute('href', activeBookmarkletCode);
                    }
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    handleCopy(activeBookmarkletCode, 'bmk');
                  }}
                  className="px-3 py-1 text-[11px] font-bold text-indigo-800 bg-indigo-100 hover:bg-indigo-200 border border-indigo-300 rounded-md inline-flex items-center gap-1 cursor-grab active:cursor-grabbing"
                  title="Trascina nella barra dei preferiti, oppure clicca per copiare il codice"
                >
                  <span>⚡ {bookmarkletMode === 'ente' ? `MEF ${cleanName}` : 'Autofill MEF'}</span>
                </a>
              </div>
            </div>
          </div>

          {/* Sezione Python Desktop Automation */}
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2">
            <div className="flex items-center gap-1.5 text-slate-900 font-bold text-xs">
              <Terminal className="w-4 h-4 text-slate-700" />
              <span>Alternativa 100% Automatica (senza preferiti): App Windows Python</span>
            </div>
            <p className="text-[11px] text-slate-600">
              Se vuoi evitare del tutto il Segnalibro del browser, nella scheda <em>"App Windows (Python)"</em> in alto c'è l'app desktop per Windows: aprendo il MEF da lì, Python controlla direttamente Edge/Chrome, inserisce user e password in automatico e ti mostra una finestrella per scrivere solo il Captcha!
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between">
          <div className="text-[11px] text-slate-500">
            Ente: <strong className="text-slate-800">{cleanName}</strong> | Anni: <strong className="text-slate-800">{order.anniAllineare}</strong>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer"
          >
            Chiudi
          </button>
        </div>
      </div>
    </div>
  );
};
