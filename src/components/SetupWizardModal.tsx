import React, { useState, useEffect } from 'react';
import {
  Trimestre,
  TRIMESTRI,
  SecurityConfig,
  WorkspaceContext,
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
} from 'lucide-react';

export type InitialDataChoice = 'keep_current' | 'empty_sheet' | 'import_excel';

interface SetupWizardModalProps {
  isOpen: boolean;
  onClose: (markCompleted?: boolean) => void;
  currentYear: number;
  currentQuarter: Trimestre;
  ordersCount: number;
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
  { id: 1, title: 'Periodo & Dati', icon: Calendar },
  { id: 2, title: 'Firebase & Cloud', icon: Flame },
  { id: 3, title: 'Posta Outlook', icon: Mail },
  { id: 4, title: 'Sicurezza & Fine', icon: Shield },
] as const;

export const SetupWizardModal: React.FC<SetupWizardModalProps> = ({
  isOpen,
  onClose,
  currentYear,
  currentQuarter,
  ordersCount,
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

  // Step 1: Year, Quarter, Initial Data
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<Trimestre>(currentQuarter);
  const [dataChoice, setDataChoice] = useState<InitialDataChoice>('keep_current');

  // Step 2: Firebase connection test, dual-account sharing & optional custom project override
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

  // Step 3: Outlook Sender Email & Bridge Status
  const [emailInput, setEmailInput] = useState<string>(outlookSenderEmail);
  const [bridgeCheck, setBridgeCheck] = useState<{
    status: 'idle' | 'checking' | 'connected' | 'offline';
    health: OutlookBridgeHealth | null;
  }>({ status: 'idle', health: null });

  // Step 4: Quick Access Password Setup
  const [enableAccessPwd, setEnableAccessPwd] = useState<boolean>(
    securityConfig.accessPasswordEnabled
  );
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setSelectedYear(currentYear);
      setSelectedQuarter(currentQuarter);
      setDataChoice(ordersCount === 0 ? 'empty_sheet' : 'keep_current');
      setEmailInput(outlookSenderEmail);
      setBridgeCheck({ status: 'idle', health: null });
      setWorkEmailInput(sharedWorkEmail);
      setShareNotice(null);
      setEnableAccessPwd(securityConfig.accessPasswordEnabled);
      setNewPwd('');
      setConfirmPwd('');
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
    }
  }, [
    isOpen,
    currentYear,
    currentQuarter,
    outlookSenderEmail,
    sharedWorkEmail,
    securityConfig.accessPasswordEnabled,
  ]);

  if (!isOpen) return null;

  const availableYears = Array.from(
    new Set([2025, 2026, 2027, 2028, currentYear])
  ).sort((a, b) => a - b);

  const selectedQuarterInfo = TRIMESTRI.find((t) => t.id === selectedQuarter);

  const handleTestFirebaseConnection = async () => {
    setFbCheckState('checking');
    const ok = await testConnection();
    setFbCheckState(ok ? 'ok' : 'offline');
  };

  const handleCheckOutlookBridge = async () => {
    setBridgeCheck((prev) => ({ ...prev, status: 'checking' }));
    const health = await checkOutlookBridgeHealth();
    if (health?.ok) {
      setBridgeCheck({ status: 'connected', health });
      if (!emailInput.trim() && health.accounts.length > 0) {
        setEmailInput(health.accounts[0]);
      }
    } else {
      setBridgeCheck({ status: 'offline', health: null });
    }
  };

  const handleParseFirebaseJson = (raw: string) => {
    setCustomJsonText(raw);
    setFbConfigNotice(null);
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      // Also accept JS object snippet pasted from Firebase console by normalizing unquoted keys if needed
      let jsonCandidate = trimmed;
      if (!trimmed.startsWith('{')) {
        const firstBrace = trimmed.indexOf('{');
        const lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          jsonCandidate = trimmed.slice(firstBrace, lastBrace + 1);
        }
      }
      jsonCandidate = jsonCandidate.replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":').replace(/'/g, '"').replace(/,\s*}/g, '}');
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

    setIsSaving(true);
    try {
      if (enableAccessPwd !== securityConfig.accessPasswordEnabled || newPwd.trim().length >= 4) {
        const nextHash =
          newPwd.trim().length >= 4
            ? await sha256Hex(newPwd)
            : securityConfig.accessPasswordHash;

        onSaveSecurityConfig(
          {
            ...securityConfig,
            accessPasswordEnabled: enableAccessPwd,
            accessPasswordHash: nextHash,
            updatedAt: new Date().toISOString(),
            updatedBy: cloudUserEmail || 'Configurazione guidata',
          },
          false
        );
      }

      onCompleteSetup({
        year: selectedYear,
        quarter: selectedQuarter,
        dataChoice,
        outlookEmail: emailInput.trim(),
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
                Configurazione Guidata PCC Desk
              </h2>
              <p className="text-xs text-blue-200/90">
                Imposta periodo di lavoro, Firebase Cloud, posta Outlook e sicurezza in 4 rapidi passaggi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(true)}
            title="Salta configurazione guidata"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper Bar */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const isActive = step === s.id;
              const isDone = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                    isActive
                      ? 'bg-white border-blue-500 shadow-2xs ring-2 ring-blue-500/15'
                      : isDone
                      ? 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-300'
                      : 'bg-white/60 border-slate-200 hover:border-slate-300 opacity-75'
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
                    {isDone ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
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
          {/* STEP 1: Periodo & Dati */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  1. Scegli Anno Esercizio e Trimestre Attivo
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tutte le date dinamiche (Non Pagate, Flusso 003 e scadenze) si aggiorneranno in base a questa scelta.
                </p>

                <div className="mt-3 space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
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
                          className={`px-3 py-2.5 rounded-xl border text-left transition cursor-pointer flex items-center justify-between ${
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
              </div>

              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Database className="w-4 h-4 text-indigo-600" />
                  Dati Iniziali degli Enti ({ordersCount} attualmente presenti)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Scegli se mantenere i dati presenti o partire da un foglio pulito / file Excel.
                </p>

                <div className="mt-3 grid grid-cols-1 gap-2.5">
                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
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
                        Consigliato per esplorare subito l'app con gli esempi già pronti o mantenere i tuoi dati salvati.
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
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
                        Svuota gli esempi e importa il mio file Excel (.xlsx / .csv)
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Rimuove i dati di esempio e apre subito la procedura di importazione guidata Excel al termine.
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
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
                        Database vuoto (0 enti — gli ordini li inserisco io)
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Svuota definitivamente eventuali ordini esistenti mantenendo intatti modelli email, segnaposto e regole.
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Firebase & Cloud Sync + Drive */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-600" />
                  2. Configurazione Firebase & Sincronizzazione Casa / Ufficio
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Firebase Firestore & Authentication gestiscono il salvataggio in tempo reale di ordini, modelli, regole e log tra tutti i tuoi dispositivi.
                </p>
              </div>

              {/* Firebase Project Status & Auth Card */}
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

                {/* Google Sign-In for Firebase Workspace */}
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

                {/* Dual-Account Workspace Sharing (Personal + Work on SAME data) */}
                {!workspaceContext?.isCollaborator && (
                  <div className="pt-3 border-t border-amber-200/70 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Secondo Account Google (Lavoro) sugli stessi identici dati</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Inserisci la tua <strong>email Google di lavoro</strong> usata in ufficio: entrambi gli account (personale <code className="font-mono bg-white px-1 rounded">{MASTER_ADMIN_EMAIL}</code> da casa e lavoro dall’ufficio) leggeranno e scriveranno sullo <strong>stesso identico archivio Firebase</strong>.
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
                        Se vuoi collegare un tuo progetto Firebase esterno, incolla qui l’oggetto <code className="font-mono bg-slate-100 px-1 rounded">firebaseConfig</code> dalla Console Firebase oppure compila i campi manualmente.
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

              {/* Google Drive / OneDrive Card */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <FolderSync className="w-4 h-4 text-sky-600" />
                      <span>Salvataggio automatico Excel (.xlsx) su Google Drive (2 account) / PC</span>
                      {driveTargetsCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 text-[10px] font-bold">
                          {driveTargetsCount} attiv{driveTargetsCount === 1 ? 'o' : 'i'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Facoltativo: puoi collegare sia il Drive personale sia il Drive di lavoro (o una cartella OneDrive/Dropbox) per aggiornare automaticamente il foglio Excel colorato.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onOpenDriveSync}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-sky-900 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition cursor-pointer"
                >
                  <FolderSync className="w-3.5 h-3.5 text-sky-600" />
                  <span>Configura destinazioni Drive / OneDrive</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Outlook & Email */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-600" />
                  3. Posta di Lavoro & Mittente Outlook (Solo invio email)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  L'invio delle email tramite Outlook usa <strong>esclusivamente</strong> il tuo indirizzo di lavoro, separato dall'account personale ({MASTER_ADMIN_EMAIL}) usato per Firebase.
                </p>
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Email di Lavoro Mittente Outlook
                  </label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="es. nome.cognome@azienda.it"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Outlook e l'App Python useranno solo questa casella di lavoro per spedire le email ai Comuni.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Collegamento Outlook Desktop PC (http://127.0.0.1:5678)
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Verifica se l&apos;eseguibile Windows PCCDesk_Outlook.exe è attivo e rileva gli account Outlook configurati.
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
                    <span>Verifica Ponte Outlook</span>
                  </button>
                </div>

                {bridgeCheck.status === 'connected' && bridgeCheck.health && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-2">
                    <div className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        Ponte Outlook attivo ({bridgeCheck.health.outlookAvailable ? 'Outlook Desktop pronto' : 'Outlook non rilevato'})
                      </span>
                    </div>
                    {bridgeCheck.health.accounts.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-emerald-800 font-semibold">Seleziona account:</span>
                        {bridgeCheck.health.accounts.map((acc) => (
                          <button
                            key={acc}
                            type="button"
                            onClick={() => setEmailInput(acc)}
                            className={`px-2 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition ${
                              emailInput.trim().toLowerCase() === acc.toLowerCase()
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                            }`}
                          >
                            {acc}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {bridgeCheck.status === 'offline' && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    Ponte locale non rilevato su questo PC in questo momento. Puoi comunque scaricare o avviare l&apos;eseguibile dalla scheda <strong>App Python</strong> dopo la configurazione.
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/60 space-y-2.5 text-xs text-blue-950">
                <div className="font-bold">Canali di invio disponibili in PCC Desk:</div>
                <ul className="space-y-1 text-blue-900/90 list-disc pl-4">
                  <li>
                    <strong>Outlook Web & File .eml:</strong> funzionano subito senza installazioni aggiuntive.
                  </li>
                  <li>
                    <strong>Microsoft 365 OAuth:</strong> invio diretto dal browser se configurato.
                  </li>
                  <li>
                    <strong>Eseguibile Outlook Desktop (scheda &quot;App Python&quot;):</strong> collega il tuo Outlook desktop locale (solo posta lavoro) per invii massivi e automatici.
                  </li>
                </ul>
                {onOpenPythonTab && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenPythonTab(emailInput.trim())}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Vai alla scheda App Python / Outlook (.EXE)</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: Sicurezza & Riepilogo */}
          {step === 4 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-600" />
                  4. Protezione Accesso & Riepilogo Finale
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Scegli se proteggere l'apertura del gestionale con una password locale e verifica le impostazioni prima di iniziare.
                </p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Richiedi password all'apertura del programma
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {securityConfig.accessPasswordHash
                          ? 'Password già configurata in precedenza.'
                          : 'Imposta una password di accesso (opzionale).'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEnableAccessPwd((v) => !v)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      enableAccessPwd
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {enableAccessPwd ? 'Attiva' : 'Disattivata'}
                  </button>
                </div>

                {enableAccessPwd && (
                  <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        {securityConfig.accessPasswordHash
                          ? 'Nuova Password (lascia vuoto per mantenere)'
                          : 'Password di Accesso (min. 4 caratteri)'}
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
                        Conferma Password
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
                    Apri impostazioni avanzate sicurezza & passpartout amministratore →
                  </button>
                </div>
              </div>

              {/* Summary Card */}
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2">
                <div className="text-xs font-bold text-emerald-950">Riepilogo Configurazione</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">Periodo Attivo</span>
                    <span className="font-bold text-slate-900">
                      {selectedYear} · {selectedQuarterInfo?.nome}
                    </span>
                  </div>
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">Dati Iniziali</span>
                    <span className="font-bold text-slate-900">
                      {dataChoice === 'keep_current'
                        ? `Mantieni (${ordersCount} enti)`
                        : dataChoice === 'import_excel'
                        ? 'Svuota e Importa Excel'
                        : 'Foglio vuoto (0 enti)'}
                    </span>
                  </div>
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">Firebase & Cloud Sync</span>
                    <span className="font-bold text-slate-900 truncate block">
                      {ACTIVE_FIREBASE_INFO.projectId} · {cloudUserEmail || 'Locale'}
                    </span>
                  </div>
                  <div className="bg-white/90 px-3 py-2 rounded-lg border border-emerald-100">
                    <span className="text-slate-500 block text-[10px] font-semibold uppercase">Mittente Outlook</span>
                    <span className="font-bold text-slate-900 truncate block">
                      {emailInput.trim() || 'Da selezionare all’invio'}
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
            ) : (
              <button
                type="button"
                onClick={() => onClose(true)}
                className="px-3 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 transition cursor-pointer"
              >
                Salta per ora
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(4, s + 1))}
                className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
              >
                <span>Avanti</span>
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
