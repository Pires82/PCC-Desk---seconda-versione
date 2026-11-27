import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Trimestre,
  TRIMESTRI,
  SecurityConfig,
  WorkspaceContext,
  EmailTemplate,
  AutomationRule,
  PlaceholderDefinition,
} from '../types';
import { sha256Hex, MASTER_ADMIN_EMAIL } from '../utils/security';
import {
  ACTIVE_FIREBASE_INFO,
  FirebaseRuntimeConfig,
  loadCustomFirebaseConfig,
  saveCustomFirebaseConfig,
  clearCustomFirebaseConfig,
  testConnection,
} from '../firebase';
import {
  checkOutlookBridgeHealth,
  pairOutlookBridge,
  OutlookBridgeHealth,
} from '../services/outlookBridge';
import {
  X,
  Calendar,
  Cloud,
  Mail,
  Shield,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  FileSpreadsheet,
  FolderSync,
  Eye,
  EyeOff,
  Building2,
  Lock,
  Check,
  Database,
  Flame,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  RotateCcw,
  Users,
  Plug,
  Laptop,
  KeyRound,
} from 'lucide-react';

export type InitialDataChoice = 'keep_current' | 'empty_sheet' | 'import_excel';

interface SetupWizardModalProps {
  isOpen: boolean;
  onClose: (markCompleted?: boolean, confirmedOutlookEmail?: string) => void;
  currentYear: number;
  currentQuarter: Trimestre;
  ordersCount: number;
  templates?: EmailTemplate[];
  rules?: AutomationRule[];
  placeholders?: PlaceholderDefinition[];
  cloudUserEmail: string | null;
  cloudStatus: 'local' | 'connecting' | 'synced' | 'error';
  workspaceContext?: WorkspaceContext | null;
  sharedWorkEmail?: string;
  driveTargetsCount: number;
  outlookSenderEmail: string;
  securityConfig: SecurityConfig;
  onCloudSignIn: () => Promise<void> | void;
  onSaveSharedWorkEmail?: (email: string) => Promise<void> | void;
  onOpenDriveSync: () => void;
  onOpenSecurityModal: () => void;
  onOpenPythonTab?: (outlookEmail?: string) => void;
  onSaveSecurityConfig: (next: SecurityConfig, lockCurrentSession?: boolean) => void;
  onCompleteSetup: (options: {
    year: number;
    quarter: Trimestre;
    dataChoice: InitialDataChoice;
    outlookEmail: string;
    workGoogleEmail: string;
    postAction: 'none' | 'import_excel' | 'new_order';
  }) => void;
}

const STEPS = [
  { id: 1, title: 'Utenza Email *', icon: Mail },
  { id: 2, title: 'Firebase Cloud', icon: Flame },
  { id: 3, title: 'Drive & Excel', icon: FolderSync },
  { id: 4, title: 'Password & Fine', icon: Shield },
] as const;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const SetupWizardModal: React.FC<SetupWizardModalProps> = ({
  isOpen,
  onClose,
  currentYear,
  currentQuarter,
  ordersCount,
  templates = [],
  rules = [],
  placeholders = [],
  cloudUserEmail,
  cloudStatus,
  workspaceContext,
  sharedWorkEmail = '',
  driveTargetsCount,
  outlookSenderEmail,
  securityConfig,
  onCloudSignIn,
  onSaveSharedWorkEmail,
  onOpenDriveSync,
  onOpenSecurityModal,
  onOpenPythonTab,
  onSaveSecurityConfig,
  onCompleteSetup,
}) => {
  const [step, setStep] = useState<number>(1);

  // Step 1 (Mandatory): Sender Email, Local Windows Pack & Connect-Once Outlook Connector
  const emailInputRef = useRef<HTMLInputElement>(null);
  const [emailInput, setEmailInput] = useState<string>(outlookSenderEmail);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [bridgeCheck, setBridgeCheck] = useState<{
    status: 'idle' | 'checking' | 'connected' | 'offline';
    health: OutlookBridgeHealth | null;
  }>({ status: 'idle', health: null });
  const [isPairingOutlook, setIsPairingOutlook] = useState(false);
  const [pairNotice, setPairNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Step 2 (Optional): Firebase connection test, dual-account sharing & optional custom project override
  const [fbCheckState, setFbCheckState] = useState<'idle' | 'checking' | 'ok' | 'offline'>('idle');
  const [workEmailInput, setWorkEmailInput] = useState<string>(sharedWorkEmail);
  const [isSavingShare, setIsSavingShare] = useState(false);
  const [shareNotice, setShareNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showCustomFirebase, setShowCustomFirebase] = useState(false);
  const [customJsonText, setCustomJsonText] = useState('');
  const [customFbForm, setCustomFbForm] = useState<FirebaseRuntimeConfig>({
    projectId: ACTIVE_FIREBASE_INFO.projectId,
    apiKey: '',
    authDomain: ACTIVE_FIREBASE_INFO.authDomain,
    appId: ACTIVE_FIREBASE_INFO.appId,
    firestoreDatabaseId:
      ACTIVE_FIREBASE_INFO.firestoreDatabaseId === '(default)'
        ? ''
        : ACTIVE_FIREBASE_INFO.firestoreDatabaseId,
  });
  const [fbConfigNotice, setFbConfigNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Step 4: Period, Data, Program Password & Passepartout
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<Trimestre>(currentQuarter);
  const [dataChoice, setDataChoice] = useState<InitialDataChoice>('empty_sheet');
  const [enableAccessPwd, setEnableAccessPwd] = useState<boolean>(
    securityConfig.accessPasswordEnabled
  );
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [newPassepartout, setNewPassepartout] = useState('');
  const [confirmPassepartout, setConfirmPassepartout] = useState('');
  const [showPassepartout, setShowPassepartout] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const trimmedEmail = emailInput.trim();
  const isEmailValid = EMAIL_REGEX.test(trimmedEmail);

  const handleCheckOutlookBridge = useCallback(async () => {
    setBridgeCheck((prev) => ({ ...prev, status: 'checking' }));
    setPairNotice(null);
    const health = await checkOutlookBridgeHealth();
    if (health?.ok) {
      setBridgeCheck({ status: 'connected', health });
      setEmailInput((prev) => {
        if (prev.trim()) return prev;
        if (health.selectedSender?.trim()) return health.selectedSender.trim();
        if (health.accounts.length > 0) return health.accounts[0];
        return prev;
      });
    } else {
      setBridgeCheck({ status: 'offline', health: null });
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setSelectedYear(currentYear);
      setSelectedQuarter(currentQuarter);
      setDataChoice(ordersCount === 0 ? 'empty_sheet' : 'keep_current');
      setEmailInput(outlookSenderEmail);
      setEmailError(null);
      setPairNotice(null);
      setWorkEmailInput(sharedWorkEmail);
      setShareNotice(null);
      setEnableAccessPwd(securityConfig.accessPasswordEnabled);
      setNewPwd('');
      setConfirmPwd('');
      setNewPassepartout('');
      setConfirmPassepartout('');
      setShowPassepartout(false);
      setPwdError(null);
      setIsSaving(false);
      setFbCheckState('idle');
      setFbConfigNotice(null);

      const existingCustom = loadCustomFirebaseConfig();
      if (existingCustom) {
        setCustomFbForm(existingCustom);
      } else {
        setCustomFbForm({
          projectId: '',
          apiKey: '',
          authDomain: '',
          appId: '',
          firestoreDatabaseId: '',
        });
      }

      void handleCheckOutlookBridge();
    }
  }, [
    isOpen,
    currentYear,
    currentQuarter,
    ordersCount,
    outlookSenderEmail,
    sharedWorkEmail,
    securityConfig.accessPasswordEnabled,
    handleCheckOutlookBridge,
  ]);

  if (!isOpen) return null;

  const availableYears = Array.from(
    new Set([2025, 2026, 2027, 2028, currentYear])
  ).sort((a, b) => a - b);

  const selectedQuarterInfo = TRIMESTRI.find((t) => t.id === selectedQuarter);

  const handlePairOutlookFromWizard = async () => {
    if (!isEmailValid) {
      setEmailError('Inserisci prima un indirizzo email valido da collegare a Outlook.');
      return;
    }
    setEmailError(null);
    setPairNotice(null);
    setIsPairingOutlook(true);
    try {
      const res = await pairOutlookBridge({
        senderEmail: trimmedEmail,
        webAppUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
      });
      setPairNotice({
        type: 'ok',
        text: `Outlook collegato permanentemente all'utenza "${res.senderEmail || trimmedEmail}".`,
      });
      await handleCheckOutlookBridge();
    } catch (err) {
      setPairNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Impossibile collegare il connettore Outlook su 127.0.0.1:5678.',
      });
    } finally {
      setIsPairingOutlook(false);
    }
  };

  const handleWorkLocallyNow = () => {
    if (!isEmailValid) {
      setEmailError("Inserisci un indirizzo email valido per l'invio delle mail prima di procedere.");
      emailInputRef.current?.focus();
      return;
    }
    onCompleteSetup({
      year: selectedYear,
      quarter: selectedQuarter,
      dataChoice: ordersCount === 0 ? 'empty_sheet' : 'keep_current',
      outlookEmail: trimmedEmail,
      workGoogleEmail: workEmailInput.trim().toLowerCase(),
      postAction: 'none',
    });
  };

  const handleGoToStep = (targetStep: number) => {
    if (targetStep > 1 && !isEmailValid) {
      setEmailError("Inserisci un indirizzo email valido per l'invio delle mail prima di procedere.");
      setStep(1);
      return;
    }
    setEmailError(null);
    setStep(targetStep);
  };

  const handleTestFirebaseConnection = async () => {
    setFbCheckState('checking');
    const ok = await testConnection();
    setFbCheckState(ok ? 'ok' : 'offline');
  };

  const handleParseFirebaseJson = (raw: string) => {
    setCustomJsonText(raw);
    setFbConfigNotice(null);
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      let jsonCandidate = trimmed;
      if (!trimmed.startsWith('{')) {
        const firstBrace = trimmed.indexOf('{');
        const lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          jsonCandidate = trimmed.slice(firstBrace, lastBrace + 1);
        }
      }
      jsonCandidate = jsonCandidate
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/'/g, '"')
        .replace(/,\s*}/g, '}');
      const parsed = JSON.parse(jsonCandidate) as Partial<FirebaseRuntimeConfig>;
      setCustomFbForm((prev) => ({
        projectId: parsed.projectId || prev.projectId,
        apiKey: parsed.apiKey || prev.apiKey,
        authDomain: parsed.authDomain || prev.authDomain,
        appId: parsed.appId || prev.appId,
        storageBucket: parsed.storageBucket || prev.storageBucket,
        messagingSenderId: parsed.messagingSenderId || prev.messagingSenderId,
        firestoreDatabaseId: parsed.firestoreDatabaseId ?? prev.firestoreDatabaseId,
      }));
      setFbConfigNotice({
        type: 'ok',
        text: 'Campi Firebase compilati dal JSON incollato. Premi "Salva e Ricarica App" per applicare.',
      });
    } catch {
      // Wait for user to finish pasting or edit manually
    }
  };

  const handleSaveCustomFirebase = () => {
    setFbConfigNotice(null);
    if (
      !customFbForm.projectId.trim() ||
      !customFbForm.apiKey.trim() ||
      !customFbForm.authDomain.trim() ||
      !customFbForm.appId.trim()
    ) {
      setFbConfigNotice({
        type: 'err',
        text: 'Compila Project ID, API Key, Auth Domain e App ID prima di salvare.',
      });
      return;
    }
    saveCustomFirebaseConfig({
      projectId: customFbForm.projectId.trim(),
      apiKey: customFbForm.apiKey.trim(),
      authDomain: customFbForm.authDomain.trim(),
      appId: customFbForm.appId.trim(),
      firestoreDatabaseId: customFbForm.firestoreDatabaseId?.trim() || undefined,
      storageBucket: customFbForm.storageBucket?.trim() || undefined,
      messagingSenderId: customFbForm.messagingSenderId?.trim() || undefined,
    });
    window.location.reload();
  };

  const handleResetDefaultFirebase = () => {
    clearCustomFirebaseConfig();
    window.location.reload();
  };

  const handleAuthorizeWorkEmail = async () => {
    if (!onSaveSharedWorkEmail) return;
    setShareNotice(null);
    const trimmed = workEmailInput.trim().toLowerCase();
    if (trimmed && !trimmed.includes('@')) {
      setShareNotice({
        type: 'err',
        text: 'Inserisci un indirizzo email Google valido (es. nome@azienda.it).',
      });
      return;
    }
    if (trimmed === MASTER_ADMIN_EMAIL.toLowerCase()) {
      setShareNotice({
        type: 'err',
        text: `${MASTER_ADMIN_EMAIL} è già l'account principale proprietario di Firebase.`,
      });
      return;
    }
    setIsSavingShare(true);
    try {
      await onSaveSharedWorkEmail(trimmed);
      if (!trimmed) {
        setShareNotice({
          type: 'ok',
          text: 'Secondo account rimosso. Solo il tuo account personale accede ora al database.',
        });
      } else if (cloudUserEmail && !workspaceContext?.isCollaborator) {
        setShareNotice({
          type: 'ok',
          text: `Account lavoro "${trimmed}" autorizzato in tempo reale! Quando accedi dall’ufficio con Google usando questa email vedrai gli stessi identici dati.`,
        });
      } else {
        setShareNotice({
          type: 'ok',
          text: `Email lavoro "${trimmed}" salvata. Accedi almeno una volta con "${MASTER_ADMIN_EMAIL}" per attivare il collegamento automatico su Firebase.`,
        });
      }
    } catch {
      setShareNotice({
        type: 'err',
        text: 'Impossibile aggiornare la condivisione su Firestore. Verifica le regole o la connessione.',
      });
    } finally {
      setIsSavingShare(false);
    }
  };

  const handleFinish = async (postAction: 'none' | 'import_excel' | 'new_order') => {
    if (!isEmailValid) {
      setStep(1);
      setEmailError("Inserisci un indirizzo email valido per l'invio delle mail prima di completare.");
      return;
    }
    setPwdError(null);

    if (enableAccessPwd && !securityConfig.accessPasswordHash) {
      if (newPwd.trim().length < 4) {
        setPwdError('Inserisci una password di almeno 4 caratteri oppure disattiva la protezione.');
        return;
      }
      if (newPwd.trim() !== confirmPwd.trim()) {
        setPwdError('Le due password inserite non coincidono.');
        return;
      }
    }

    if (enableAccessPwd && newPwd.trim().length > 0) {
      if (newPwd.trim().length < 4) {
        setPwdError('La nuova password deve avere almeno 4 caratteri.');
        return;
      }
      if (newPwd.trim() !== confirmPwd.trim()) {
        setPwdError('Le due password inserite non coincidono.');
        return;
      }
    }

    if (newPassepartout.trim().length > 0 || confirmPassepartout.trim().length > 0) {
      if (newPassepartout.trim().length < 4) {
        setPwdError('Il Passpartout deve avere almeno 4 caratteri.');
        return;
      }
      if (newPassepartout.trim() !== confirmPassepartout.trim()) {
        setPwdError('I due Passpartout inseriti non coincidono.');
        return;
      }
    }

    setIsSaving(true);
    try {
      const hasAccessChange =
        enableAccessPwd !== securityConfig.accessPasswordEnabled || newPwd.trim().length >= 4;
      const hasPassepartoutChange = newPassepartout.trim().length >= 4;

      if (hasAccessChange || hasPassepartoutChange) {
        const nextHash =
          newPwd.trim().length >= 4
            ? await sha256Hex(newPwd)
            : securityConfig.accessPasswordHash;
        const nextPassepartoutHash = hasPassepartoutChange
          ? await sha256Hex(newPassepartout)
          : securityConfig.passepartoutHash;

        onSaveSecurityConfig(
          {
            ...securityConfig,
            accessPasswordEnabled: enableAccessPwd,
            accessPasswordHash: nextHash,
            passepartoutHash: nextPassepartoutHash,
            updatedAt: new Date().toISOString(),
            updatedBy: cloudUserEmail || 'Configurazione guidata',
          },
          false
        );
      }

      if (bridgeCheck.status === 'connected') {
        await pairOutlookBridge({
          senderEmail: trimmedEmail,
          webAppUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
        }).catch(() => {});
      }

      onCompleteSetup({
        year: selectedYear,
        quarter: selectedQuarter,
        dataChoice,
        outlookEmail: trimmedEmail,
        workGoogleEmail: workEmailInput.trim().toLowerCase(),
        postAction,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 text-blue-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                Configurazione Guidata Generale — PCC Desk
              </h2>
              <p className="text-xs text-blue-200/90">
                Inserisci l&apos;utenza email obbligatoria per l&apos;invio e, se desideri, collega Firebase, Drive e sicurezza.
              </p>
            </div>
          </div>
          {isEmailValid && (
            <button
              type="button"
              onClick={() => onClose(true, trimmedEmail)}
              title="Chiudi configurazione guidata"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Stepper Bar */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const isActive = step === s.id;
              const isDone = step > s.id || (s.id === 1 && isEmailValid);
              const isLocked = s.id > 1 && !isEmailValid;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={isLocked}
                  onClick={() => handleGoToStep(s.id)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition ${
                    isLocked
                      ? 'bg-slate-100 border-slate-200 opacity-50 cursor-not-allowed'
                      : isActive
                      ? 'bg-white border-blue-500 shadow-2xs ring-2 ring-blue-500/15 cursor-pointer'
                      : isDone
                      ? 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-300 cursor-pointer'
                      : 'bg-white/60 border-slate-200 hover:border-slate-300 opacity-80 cursor-pointer'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : isDone
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {isDone && !isActive ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Step {s.id}
                    </div>
                    <div
                      className={`text-xs font-semibold truncate ${
                        isActive ? 'text-slate-900' : isDone ? 'text-emerald-900' : 'text-slate-600'
                      }`}
                    >
                      {s.title}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* STEP 1: Download Local Pack Immediately OR Configure Email & Outlook Connector */}
          {step === 1 && (
            <div className="space-y-4">
              {typeof window !== 'undefined' && window.location?.port === '5678' ? (
                <div className="px-3.5 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <Laptop className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>App in esecuzione in locale ({window.location.origin})</span>
                  </div>
                  {window.location.hostname === '127.0.0.1' && (
                    <button
                      type="button"
                      onClick={() => {
                        window.location.href = window.location.href.replace('127.0.0.1', 'localhost');
                      }}
                      className="px-2.5 py-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                    >
                      Passa a http://localhost:5678 (per Drive/Firebase)
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/70 text-xs text-indigo-950 flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong>Vuoi lavorare in locale sul tuo PC?</strong> Completa prima questa configurazione (inserisci qui l&apos;email e imposta <strong>Password e Passpartout</strong> nello Step 4): potrai poi scaricare il pacchetto <strong>.ZIP</strong> nella sezione separata <strong>«Scarica App (.ZIP)»</strong>, riservata a chi possiede il Passpartout.
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-600" />
                  <span>1. Utenza Email Obbligatoria per Invio Mail (Outlook)</span>
                  <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold uppercase">
                    Obbligatorio
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Indica l&apos;indirizzo email da collegare per l&apos;invio delle comunicazioni. Tutti gli step successivi sono facoltativi e possono essere saltati.
                </p>
              </div>

              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-200 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-800 block mb-1">
                    Utenza Email Invio Mail *
                  </label>
                  <input
                    ref={emailInputRef}
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => {
                      setEmailInput(e.target.value);
                      if (emailError) setEmailError(null);
                    }}
                    placeholder="es. tuo.nome@ente.it oppure ufficio@azienda.it"
                    className={`w-full px-3 py-2.5 text-xs font-mono border rounded-lg bg-white focus:outline-hidden focus:ring-2 ${
                      emailError
                        ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                        : isEmailValid
                        ? 'border-emerald-400 focus:ring-emerald-500/20 focus:border-emerald-500'
                        : 'border-slate-300 focus:ring-blue-500/20 focus:border-blue-500'
                    }`}
                  />
                  {emailError ? (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1.5 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{emailError}</span>
                    </p>
                  ) : !isEmailValid ? (
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      Obbligatorio solo se vuoi usare il gestionale in questa finestra; per scaricare lo ZIP qui sopra puoi lasciarlo vuoto.
                    </p>
                  ) : (
                    <p className="text-[11px] font-semibold text-emerald-700 mt-1.5 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Utenza email valida configurata per l&apos;invio delle mail.</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Connect-Once Windows Outlook Connector Live Status Card */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Plug className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Stato Connettore Outlook su questo PC (127.0.0.1:5678)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Lo colleghi ad Outlook solo la prima volta: poi rimane attivo nella barra di Windows vicino all&apos;orologio.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCheckOutlookBridge}
                    disabled={bridgeCheck.status === 'checking'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-blue-600 ${
                        bridgeCheck.status === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Rileva Outlook PC</span>
                  </button>
                </div>

                {bridgeCheck.status === 'connected' && bridgeCheck.health && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          Connettore PC attivo (
                          {bridgeCheck.health.outlookAvailable
                            ? 'Outlook Desktop pronto'
                            : 'Outlook Desktop non rilevato'}
                          )
                        </span>
                      </div>
                      {bridgeCheck.health.paired && (
                        <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                          Già collegato ({bridgeCheck.health.selectedSender || trimmedEmail})
                        </span>
                      )}
                    </div>

                    {bridgeCheck.health.accounts.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-emerald-800 font-semibold">
                          Account rilevati in Outlook:
                        </span>
                        {bridgeCheck.health.accounts.map((acc) => (
                          <button
                            key={acc}
                            type="button"
                            onClick={() => {
                              setEmailInput(acc);
                              setEmailError(null);
                            }}
                            className={`px-2 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition ${
                              trimmedEmail.toLowerCase() === acc.toLowerCase()
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                            }`}
                          >
                            {acc}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={!isEmailValid || isPairingOutlook}
                        onClick={handlePairOutlookFromWizard}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition cursor-pointer disabled:opacity-50"
                      >
                        <Plug className="w-3.5 h-3.5" />
                        <span>
                          {isPairingOutlook ? 'Collegamento...' : 'Collega su Outlook PC ora'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {pairNotice && (
                  <div
                    className={`p-2.5 rounded-lg text-[11px] font-semibold border ${
                      pairNotice.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                    }`}
                  >
                    {pairNotice.text}
                  </div>
                )}

                {bridgeCheck.status === 'offline' && (
                  <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    Connettore locale non ancora avviato su questo PC: scarica lo ZIP qui sopra per eseguirlo sul tuo computer.
                  </p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-950">
                <strong>Nota:</strong> modelli email e regole di automazione partono vuoti — potrai crearli o personalizzarli con calma subito dopo nelle schede principali <strong>Modelli</strong> e <strong>Automazione</strong>.
              </div>
            </div>
          )}

          {/* STEP 2: Firebase Cloud (Optional) */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-600" />
                  <span>2. Firebase Cloud &amp; Sincronizzazione Casa / Ufficio</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">
                    Facoltativo
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Se vuoi sincronizzare automaticamente ordini, modelli, regole e log tra più PC, accedi con il tuo account Google Firebase. Altrimenti puoi lavorare subito in locale.
                </p>
              </div>

              <div className="p-4 rounded-xl border border-amber-200/90 bg-amber-50/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Flame className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-xs font-bold text-slate-900">
                      Database Firebase Firestore
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        ACTIVE_FIREBASE_INFO.isCustomOverride
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {ACTIVE_FIREBASE_INFO.isCustomOverride
                        ? 'Progetto Personalizzato'
                        : 'Configurato'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleTestFirebaseConnection}
                    disabled={fbCheckState === 'checking'}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${fbCheckState === 'checking' ? 'animate-spin text-blue-600' : ''}`}
                    />
                    <span>Verifica Connessione</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="bg-white px-3 py-2 rounded-lg border border-slate-200/90">
                    <span className="text-slate-400 font-semibold uppercase text-[10px] block">
                      Proprietario Principale
                    </span>
                    <span className="font-mono font-bold text-emerald-700 break-all">
                      {MASTER_ADMIN_EMAIL}
                    </span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-lg border border-slate-200/90">
                    <span className="text-slate-400 font-semibold uppercase text-[10px] block">
                      Firebase Project ID
                    </span>
                    <span className="font-mono font-bold text-slate-800 break-all">
                      {ACTIVE_FIREBASE_INFO.projectId}
                    </span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-lg border border-slate-200/90">
                    <span className="text-slate-400 font-semibold uppercase text-[10px] block">
                      Firestore Database ID
                    </span>
                    <span className="font-mono font-bold text-slate-800 break-all">
                      {ACTIVE_FIREBASE_INFO.firestoreDatabaseId}
                    </span>
                  </div>
                </div>

                {fbCheckState === 'ok' && (
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Connessione al server Firebase Firestore attiva e raggiungibile.</span>
                  </div>
                )}

                {fbCheckState === 'offline' && (
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      Client offline o configurazione Firebase non raggiungibile. Controlla la rete o i parametri del progetto.
                    </span>
                  </div>
                )}

                {/* Google Sign-In */}
                <div className="pt-2 border-t border-amber-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Cloud className="w-3.5 h-3.5 text-blue-600" />
                      <span>Account Google connesso su questo dispositivo</span>
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      {cloudUserEmail
                        ? workspaceContext?.isCollaborator
                          ? `Connesso come ${cloudUserEmail} (Archivio condiviso con ${workspaceContext.ownerEmail}).`
                          : `Connesso come ${cloudUserEmail} — sincronizzazione attiva.`
                        : `Accedi con ${MASTER_ADMIN_EMAIL} (Casa) oppure con la tua email lavoro autorizzata (Ufficio).`}
                    </div>
                  </div>
                  {cloudUserEmail ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-bold shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{workspaceContext?.isCollaborator ? 'Condiviso Attivo' : 'Sincronizzato'}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onCloudSignIn()}
                      disabled={cloudStatus === 'connecting'}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      <Cloud className="w-4 h-4" />
                      <span>
                        {cloudStatus === 'connecting' ? 'Accesso...' : 'Accedi con Google'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Dual-Account Sharing */}
                {!workspaceContext?.isCollaborator && (
                  <div className="pt-3 border-t border-amber-200/70 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Secondo Account Google (Lavoro) sugli stessi identici dati</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Inserisci la tua <strong>email Google di lavoro</strong> usata in ufficio: entrambi gli account leggeranno e scriveranno sullo <strong>stesso identico archivio Firebase</strong>.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        value={workEmailInput}
                        onChange={(e) => setWorkEmailInput(e.target.value)}
                        placeholder="es. tuo.nome@azienda.it (lascia vuoto se non serve)"
                        className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleAuthorizeWorkEmail}
                        disabled={isSavingShare}
                        className="px-3.5 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition cursor-pointer disabled:opacity-60 shrink-0"
                      >
                        {isSavingShare ? 'Salvataggio...' : 'Autorizza Account Lavoro'}
                      </button>
                    </div>
                    {shareNotice && (
                      <div
                        className={`text-[11px] font-semibold px-3 py-2 rounded-lg border ${
                          shareNotice.type === 'ok'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border-rose-200'
                        }`}
                      >
                        {shareNotice.text}
                      </div>
                    )}
                  </div>
                )}

                {/* Expandable Custom Firebase Config Override */}
                <div className="pt-2 border-t border-amber-200/70">
                  <button
                    type="button"
                    onClick={() => setShowCustomFirebase((v) => !v)}
                    className="flex items-center justify-between w-full text-left text-[11px] font-bold text-slate-700 hover:text-blue-700 cursor-pointer"
                  >
                    <span>Usa un progetto Firebase personalizzato (opzionale / avanzato)</span>
                    {showCustomFirebase ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showCustomFirebase && (
                    <div className="mt-3 p-3.5 bg-white rounded-xl border border-slate-200 space-y-3">
                      <p className="text-[11px] text-slate-500">
                        Incolla qui l&apos;oggetto <code className="font-mono bg-slate-100 px-1 rounded">firebaseConfig</code> dalla Console Firebase oppure compila i campi manualmente.
                      </p>
                      <textarea
                        rows={3}
                        value={customJsonText}
                        onChange={(e) => handleParseFirebaseJson(e.target.value)}
                        placeholder='Incolla JSON o oggetto JS { apiKey: "...", authDomain: "...", projectId: "...", appId: "...", firestoreDatabaseId: "..." }'
                        className="w-full px-3 py-2 text-[11px] font-mono border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                            Project ID *
                          </label>
                          <input
                            type="text"
                            value={customFbForm.projectId}
                            onChange={(e) =>
                              setCustomFbForm({ ...customFbForm, projectId: e.target.value })
                            }
                            placeholder="es. mio-progetto-pcc"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                            Firestore Database ID
                          </label>
                          <input
                            type="text"
                            value={customFbForm.firestoreDatabaseId || ''}
                            onChange={(e) =>
                              setCustomFbForm({
                                ...customFbForm,
                                firestoreDatabaseId: e.target.value,
                              })
                            }
                            placeholder="Vuoto = (default)"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                            API Key *
                          </label>
                          <input
                            type="text"
                            value={customFbForm.apiKey}
                            onChange={(e) =>
                              setCustomFbForm({ ...customFbForm, apiKey: e.target.value })
                            }
                            placeholder="AIzaSy..."
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                            Auth Domain *
                          </label>
                          <input
                            type="text"
                            value={customFbForm.authDomain}
                            onChange={(e) =>
                              setCustomFbForm({ ...customFbForm, authDomain: e.target.value })
                            }
                            placeholder="progetto.firebaseapp.com"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                            App ID *
                          </label>
                          <input
                            type="text"
                            value={customFbForm.appId}
                            onChange={(e) =>
                              setCustomFbForm({ ...customFbForm, appId: e.target.value })
                            }
                            placeholder="1:123456789:web:abcdef..."
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                      </div>

                      {fbConfigNotice && (
                        <div
                          className={`text-[11px] font-semibold px-3 py-2 rounded-lg border ${
                            fbConfigNotice.type === 'ok'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200'
                          }`}
                        >
                          {fbConfigNotice.text}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {ACTIVE_FIREBASE_INFO.isCustomOverride ? (
                          <button
                            type="button"
                            onClick={handleResetDefaultFirebase}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Ripristina Firebase predefinito</span>
                          </button>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          onClick={handleSaveCustomFirebase}
                          className="px-3.5 py-1.5 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition cursor-pointer"
                        >
                          Salva e Ricarica App
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Google Drive / OneDrive / Local Folder Sync (Optional) */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FolderSync className="w-4 h-4 text-sky-600" />
                  <span>3. Salvataggio Automatico Excel su Google Drive / PC</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">
                    Facoltativo
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Collega uno o più account Google Drive oppure una cartella locale sincronizzata (OneDrive, Dropbox, rete aziendale) per mantenere aggiornato automaticamente il foglio Excel colorato.
                </p>
              </div>

              <div className="p-5 rounded-xl border border-sky-200 bg-sky-50/40 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <FileSpreadsheet className="w-4 h-4 text-sky-600" />
                      <span>Destinazioni Google Drive &amp; Cartelle PC</span>
                      {driveTargetsCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          {driveTargetsCount} destinazion{driveTargetsCount === 1 ? 'e' : 'i'} attiv{driveTargetsCount === 1 ? 'a' : 'e'}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-semibold">
                          Nessuna configurata
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Puoi collegare sia il Drive personale che quello di lavoro, scegliendo la cartella esatta di destinazione e la sincronizzazione automatica ad ogni modifica ordine.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onOpenDriveSync}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition shadow-xs cursor-pointer"
                >
                  <FolderSync className="w-4 h-4" />
                  <span>Apri Configurazione Google Drive / PC</span>
                </button>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
                Se al momento non ti serve la sincronizzazione Drive, premi semplicemente <strong>Avanti</strong>: potrai attivarla in qualsiasi momento dal pulsante <strong>Drive / Sync Excel</strong> nella barra superiore.
              </div>
            </div>
          )}

          {/* STEP 4: Period, Clean Database Choice, Security & Summary */}
          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  <span>4. Periodo di Lavoro, Archivio Iniziale &amp; Sicurezza</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Imposta anno/trimestre di partenza, scegli come iniziare con gli ordini e (se vuoi) imposta una password locale di accesso.
                </p>
              </div>

              {/* Year & Quarter */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Anno di Competenza
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {availableYears.map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setSelectedYear(yr)}
                        className={`px-4 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          selectedYear === yr
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:border-blue-400'
                        }`}
                      >
                        {yr}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Trimestre Attivo (Data Fotografia)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {TRIMESTRI.map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => setSelectedQuarter(tr.id)}
                        className={`px-3 py-2 rounded-xl border text-left transition cursor-pointer flex items-center justify-between ${
                          selectedQuarter === tr.id
                            ? 'bg-blue-50 border-blue-500 text-blue-950 ring-2 ring-blue-500/20'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold">{tr.nome}</div>
                          <div className="text-[11px] text-slate-500">
                            Situazione al {tr.dataFotografia}/{selectedYear}
                          </div>
                        </div>
                        {selectedQuarter === tr.id && (
                          <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Initial Data Choice */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                  <Database className="w-4 h-4 text-indigo-600" />
                  <span>Dati Ordini Iniziali ({ordersCount} attualmente presenti)</span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {ordersCount > 0 && (
                    <label
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        dataChoice === 'keep_current'
                          ? 'bg-blue-50/70 border-blue-500 ring-1 ring-blue-500/30'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="dataChoice"
                        checked={dataChoice === 'keep_current'}
                        onChange={() => setDataChoice('keep_current')}
                        className="mt-1 accent-blue-600"
                      />
                      <div className="text-xs">
                        <div className="font-bold text-slate-900">
                          Mantieni gli ordini attuali ({ordersCount} enti)
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          Conserva gli ordini già presenti nel tuo archivio.
                        </div>
                      </div>
                    </label>
                  )}

                  <label
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                      dataChoice === 'empty_sheet'
                        ? 'bg-slate-100 border-slate-500 ring-1 ring-slate-500/30'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="dataChoice"
                      checked={dataChoice === 'empty_sheet'}
                      onChange={() => setDataChoice('empty_sheet')}
                      className="mt-1 accent-slate-700"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-900">
                        Database vuoto (0 ordini, 0 modelli, 0 regole)
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Inserisci ordini, modelli email e regole di automazione direttamente dalle schede principali.
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                      dataChoice === 'import_excel'
                        ? 'bg-teal-50/70 border-teal-500 ring-1 ring-teal-500/30'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="dataChoice"
                      checked={dataChoice === 'import_excel'}
                      onChange={() => setDataChoice('import_excel')}
                      className="mt-1 accent-teal-600"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600" />
                        <span>Importa subito il mio file Excel (.xlsx / .csv)</span>
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Apre immediatamente la procedura di importazione guidata Excel al termine.
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Security: Program Access Password & Admin Passepartout */}
              <div className="p-4 rounded-xl border border-slate-300 bg-slate-50 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                      <Shield className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Sicurezza: Password del Programma &amp; Passpartout (Opzionale ora)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Imposta entrambi qui sotto oppure in qualsiasi momento dal pulsante <strong>Password &amp; Passpartout</strong> in alto.
                      </div>
                    </div>
                  </div>
                </div>

                {/* A) Program Password */}
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          1. Password di Accesso al Programma
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {securityConfig.accessPasswordHash
                            ? 'Password già configurata in precedenza.'
                            : 'Richiesta all’apertura del gestionale su questo dispositivo.'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEnableAccessPwd((v) => !v)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer shrink-0 ${
                        enableAccessPwd
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {enableAccessPwd ? 'Attiva' : 'Disattivata'}
                    </button>
                  </div>

                  {enableAccessPwd && (
                    <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          {securityConfig.accessPasswordHash
                            ? 'Nuova Password Programma (lascia vuoto per mantenere)'
                            : 'Password Programma (min. 4 caratteri)'}
                        </label>
                        <div className="relative">
                          <input
                            type={showPwd ? 'text' : 'password'}
                            value={newPwd}
                            onChange={(e) => setNewPwd(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3 py-1.5 pr-8 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPwd((v) => !v)}
                            className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Conferma Password Programma
                        </label>
                        <input
                          type={showPwd ? 'text' : 'password'}
                          value={confirmPwd}
                          onChange={(e) => setConfirmPwd(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* B) Passepartout */}
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          2. Passpartout (Richiesto per scaricare il programma .ZIP)
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Chiave maestra per sbloccare la sezione di download .ZIP, gestire le password e sbloccare il programma.
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        securityConfig.passepartoutHash
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {securityConfig.passepartoutHash ? 'Già configurato' : 'Non impostato'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        {securityConfig.passepartoutHash
                          ? 'Nuovo Passpartout (lascia vuoto per mantenere)'
                          : 'Imposta Passpartout (min. 4 caratteri)'}
                      </label>
                      <div className="relative">
                        <input
                          type={showPassepartout ? 'text' : 'password'}
                          value={newPassepartout}
                          onChange={(e) => setNewPassepartout(e.target.value)}
                          placeholder="Chiave segreta Passpartout..."
                          className="w-full px-3 py-1.5 pr-8 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassepartout((v) => !v)}
                          className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {showPassepartout ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Conferma Passpartout
                      </label>
                      <input
                        type={showPassepartout ? 'text' : 'password'}
                        value={confirmPassepartout}
                        onChange={(e) => setConfirmPassepartout(e.target.value)}
                        placeholder="Ripeti Passpartout..."
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                </div>

                {pwdError && (
                  <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {pwdError}
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onOpenSecurityModal}
                    className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Apri pannello completo Password, Passpartout &amp; Blocco Totale →
                  </button>
                </div>
              </div>

              {/* Summary Card */}
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2">
                <div className="text-xs font-bold text-emerald-950">Riepilogo Configurazione</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">
                      Utenza Email Invio *
                    </span>
                    <span className="font-mono font-bold text-emerald-800 truncate block">
                      {trimmedEmail}
                    </span>
                  </div>
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">
                      Firebase &amp; Cloud Sync
                    </span>
                    <span className="font-bold text-slate-900 truncate block">
                      {cloudUserEmail ? `${cloudUserEmail} (Attivo)` : 'Solo Locale'}
                    </span>
                  </div>
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">
                      Password &amp; Passpartout
                    </span>
                    <span className="font-bold text-slate-900 truncate block">
                      {enableAccessPwd ? 'Pwd Attiva' : 'Pwd Disattiva'} ·{' '}
                      {securityConfig.passepartoutHash || newPassepartout.trim().length >= 4
                        ? 'Passpartout Pronto'
                        : 'Passpartout da impostare'}
                    </span>
                  </div>
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">
                      Periodo &amp; Drive
                    </span>
                    <span className="font-bold text-slate-900 truncate block">
                      {selectedYear} · {selectedQuarterInfo?.nome}
                      {driveTargetsCount > 0 ? ` · ${driveTargetsCount} Drive` : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Indietro</span>
              </button>
            ) : !isEmailValid ? (
              <span className="text-[11px] text-rose-700 font-semibold">
                * Utenza email obbligatoria per iniziare
              </span>
            ) : (
              <button
                type="button"
                onClick={handleWorkLocallyNow}
                className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline transition cursor-pointer"
              >
                Salta gli step facoltativi e salva
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {step < 4 ? (
              <button
                type="button"
                onClick={() => handleGoToStep(Math.min(4, step + 1))}
                className={`flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white rounded-lg transition shadow-xs cursor-pointer ${
                  step === 1 && !isEmailValid
                    ? 'bg-blue-400 hover:bg-blue-500'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                <span>{step === 1 ? 'Avanti' : 'Salta / Avanti'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <>
                {dataChoice !== 'import_excel' && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleFinish('new_order')}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition cursor-pointer disabled:opacity-60"
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Salva e Aggiungi Comune</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    handleFinish(dataChoice === 'import_excel' ? 'import_excel' : 'none')
                  }
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-xs cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {dataChoice === 'import_excel'
                      ? 'Salva e Apri Importazione Excel'
                      : 'Completa Configurazione'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
