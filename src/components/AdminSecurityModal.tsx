import React, { useState, useEffect } from 'react';
import { SecurityConfig } from '../types';
import {
  MASTER_ADMIN_EMAIL,
  DEFAULT_COLLABORATOR_EMAIL,
  sha256Hex,
  verifyPassepartoutCode,
} from '../utils/security';
import { ACTIVE_FIREBASE_INFO } from '../firebase';
import {
  X,
  Shield,
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  Lock,
  Unlock,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  UserX,
  ExternalLink,
} from 'lucide-react';

interface AdminSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  securityConfig: SecurityConfig;
  cloudUserEmail?: string | null;
  sharedWorkEmail?: string;
  isSharedCollaborator?: boolean;
  ownerEmail?: string | null;
  onSaveSecurityConfig: (next: SecurityConfig, lockCurrentSession?: boolean) => void;
  onDetachWorkEmail?: () => Promise<void> | void;
  onOpenSetupWizard?: () => void;
}

export const AdminSecurityModal: React.FC<AdminSecurityModalProps> = ({
  isOpen,
  onClose,
  securityConfig,
  cloudUserEmail,
  sharedWorkEmail = '',
  isSharedCollaborator = false,
  ownerEmail = null,
  onSaveSecurityConfig,
  onDetachWorkEmail,
  onOpenSetupWizard,
}) => {
  const [adminUnlocked, setAdminUnlocked] = useState(false);

  // Admin Gate inputs
  const [emailInput, setEmailInput] = useState(MASTER_ADMIN_EMAIL);
  const [gatePassepartout, setGatePassepartout] = useState('');
  const [setupPassepartout, setSetupPassepartout] = useState('');
  const [setupPassepartoutConfirm, setSetupPassepartoutConfirm] = useState('');
  const [showGatePwd, setShowGatePwd] = useState(false);

  // Access password management
  const [newAccessPwd, setNewAccessPwd] = useState('');
  const [confirmAccessPwd, setConfirmAccessPwd] = useState('');
  const [showAccessPwd, setShowAccessPwd] = useState(false);

  // Passepartout update
  const [newPassepartout, setNewPassepartout] = useState('');
  const [confirmNewPassepartout, setConfirmNewPassepartout] = useState('');

  // Lock control & inline confirmations
  const [lockReason, setLockReason] = useState(securityConfig.lockReason || '');
  const [confirmDisablePwd, setConfirmDisablePwd] = useState(false);
  const [confirmEmergencyLock, setConfirmEmergencyLock] = useState(false);
  const [confirmDetachWork, setConfirmDetachWork] = useState(false);
  const [isDetachingWork, setIsDetachingWork] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [firstSetupAccessPwd, setFirstSetupAccessPwd] = useState('');
  const [firstSetupAccessPwdConfirm, setFirstSetupAccessPwdConfirm] = useState('');
  const [showFirstSetupPwd, setShowFirstSetupPwd] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setAdminUnlocked(false);
      setEmailInput(cloudUserEmail || securityConfig.adminEmail || MASTER_ADMIN_EMAIL);
      setGatePassepartout('');
      setSetupPassepartout('');
      setSetupPassepartoutConfirm('');
      setFirstSetupAccessPwd('');
      setFirstSetupAccessPwdConfirm('');
      setShowFirstSetupPwd(false);
      setNewAccessPwd('');
      setConfirmAccessPwd('');
      setNewPassepartout('');
      setConfirmNewPassepartout('');
      setLockReason(securityConfig.lockReason || '');
      setConfirmDisablePwd(false);
      setConfirmEmergencyLock(false);
      setConfirmDetachWork(false);
      setIsDetachingWork(false);
      setStatusMessage(null);
    }
  }, [isOpen, cloudUserEmail, securityConfig.lockReason, securityConfig.adminEmail]);

  if (!isOpen) return null;

  const isFirstSetup = !securityConfig.passepartoutHash;

  const handleFirstTimeSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    const trimmedEmail = emailInput.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setStatusMessage({
        type: 'err',
        text: `Inserisci un'email amministratore valida (predefinita: ${MASTER_ADMIN_EMAIL}).`,
      });
      return;
    }
    if (setupPassepartout.trim().length < 4) {
      setStatusMessage({
        type: 'err',
        text: 'Il Passepartout amministratore deve avere almeno 4 caratteri.',
      });
      return;
    }
    if (setupPassepartout.trim() !== setupPassepartoutConfirm.trim()) {
      setStatusMessage({ type: 'err', text: 'I due Passepartout non coincidono.' });
      return;
    }

    let nextAccessEnabled = securityConfig.accessPasswordEnabled;
    let nextAccessHash = securityConfig.accessPasswordHash;
    if (firstSetupAccessPwd.trim().length > 0 || firstSetupAccessPwdConfirm.trim().length > 0) {
      if (firstSetupAccessPwd.trim().length < 4) {
        setStatusMessage({
          type: 'err',
          text: 'La Password del Programma deve avere almeno 4 caratteri (oppure lasciala vuota se non vuoi attivarla ora).',
        });
        return;
      }
      if (firstSetupAccessPwd.trim() !== firstSetupAccessPwdConfirm.trim()) {
        setStatusMessage({ type: 'err', text: 'Le due Password del Programma non coincidono.' });
        return;
      }
      nextAccessHash = await sha256Hex(firstSetupAccessPwd);
      nextAccessEnabled = true;
    }

    const passepartoutHash = await sha256Hex(setupPassepartout);
    const updated: SecurityConfig = {
      ...securityConfig,
      adminEmail: emailInput.trim() || MASTER_ADMIN_EMAIL,
      passepartoutHash,
      accessPasswordEnabled: nextAccessEnabled,
      accessPasswordHash: nextAccessHash,
      updatedAt: new Date().toISOString(),
      updatedBy: emailInput.trim() || MASTER_ADMIN_EMAIL,
    };
    onSaveSecurityConfig(updated);
    setAdminUnlocked(true);
    setFirstSetupAccessPwd('');
    setFirstSetupAccessPwdConfirm('');
    setStatusMessage({
      type: 'ok',
      text: nextAccessEnabled
        ? 'Passepartout e Password del Programma configurati e salvati! Ora puoi anche scaricare il pacchetto .ZIP.'
        : 'Passepartout configurato! Ora puoi accedere al pannello completo e scaricare il pacchetto .ZIP.',
    });
  };

  const effectiveAdminEmail = securityConfig.adminEmail || MASTER_ADMIN_EMAIL;

  const handleVerifyAdminGate = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    const ok = await verifyPassepartoutCode(gatePassepartout, securityConfig);
    if (!ok) {
      setStatusMessage({
        type: 'err',
        text: 'Passepartout non valido. Inserisci il Passepartout corretto per verificare la provenienza della modifica.',
      });
      return;
    }
    setAdminUnlocked(true);
    setGatePassepartout('');
  };

  const handleSaveAccessPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (newAccessPwd.trim().length < 4) {
      setStatusMessage({
        type: 'err',
        text: 'La password di accesso deve contenere almeno 4 caratteri.',
      });
      return;
    }
    if (newAccessPwd.trim() !== confirmAccessPwd.trim()) {
      setStatusMessage({ type: 'err', text: 'Le due password di accesso non coincidono.' });
      return;
    }
    const hash = await sha256Hex(newAccessPwd);
    onSaveSecurityConfig({
      ...securityConfig,
      adminEmail: effectiveAdminEmail,
      accessPasswordEnabled: true,
      accessPasswordHash: hash,
      updatedAt: new Date().toISOString(),
      updatedBy: effectiveAdminEmail,
    });
    setNewAccessPwd('');
    setConfirmAccessPwd('');
    setStatusMessage({
      type: 'ok',
      text: 'Password di accesso al programma salvata e attivata!',
    });
  };

  const handleDisableAccessPassword = () => {
    onSaveSecurityConfig({
      ...securityConfig,
      adminEmail: effectiveAdminEmail,
      accessPasswordEnabled: false,
      updatedAt: new Date().toISOString(),
      updatedBy: effectiveAdminEmail,
    });
    setConfirmDisablePwd(false);
    setStatusMessage({ type: 'ok', text: 'Password di accesso disattivata.' });
  };

  const handleUpdatePassepartout = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (newPassepartout.trim().length < 4) {
      setStatusMessage({
        type: 'err',
        text: 'Il nuovo Passepartout deve contenere almeno 4 caratteri.',
      });
      return;
    }
    if (newPassepartout.trim() !== confirmNewPassepartout.trim()) {
      setStatusMessage({ type: 'err', text: 'I due Passepartout non coincidono.' });
      return;
    }
    const hash = await sha256Hex(newPassepartout);
    onSaveSecurityConfig({
      ...securityConfig,
      adminEmail: effectiveAdminEmail,
      passepartoutHash: hash,
      updatedAt: new Date().toISOString(),
      updatedBy: effectiveAdminEmail,
    });
    setNewPassepartout('');
    setConfirmNewPassepartout('');
    setStatusMessage({ type: 'ok', text: 'Passepartout amministratore aggiornato!' });
  };

  const handleToggleEmergencyLock = (lock: boolean) => {
    if (lock && !securityConfig.passepartoutHash) {
      setStatusMessage({
        type: 'err',
        text: 'Imposta prima un Passepartout amministratore prima di bloccare il programma, così potrai sbloccarlo!',
      });
      return;
    }
    const nowStr = `${new Date().toLocaleDateString('it-IT')} ${new Date().toLocaleTimeString('it-IT', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    onSaveSecurityConfig(
      {
        ...securityConfig,
        adminEmail: MASTER_ADMIN_EMAIL,
        isLocked: lock,
        lockReason: lock ? lockReason.trim() || 'Blocco amministrativo attivo' : '',
        lockedAt: lock ? nowStr : '',
        updatedAt: new Date().toISOString(),
        updatedBy: MASTER_ADMIN_EMAIL,
      },
      lock
    );
    setConfirmEmergencyLock(false);
    if (lock) {
      onClose();
    } else {
      setStatusMessage({ type: 'ok', text: 'Programma e dati SBLOCCATI!' });
    }
  };

  const handleDetachWorkAccount = async () => {
    if (!onDetachWorkEmail) return;
    setIsDetachingWork(true);
    setStatusMessage(null);
    try {
      await onDetachWorkEmail();
      setConfirmDetachWork(false);
      setStatusMessage({
        type: 'ok',
        text: `Account lavoro sganciato definitivamente! Solo ${MASTER_ADMIN_EMAIL} accede ora ai dati Firestore.`,
      });
    } catch {
      setStatusMessage({
        type: 'err',
        text: 'Impossibile completare lo sgancio su Firestore. Verifica la connessione e riprova.',
      });
    } finally {
      setIsDetachingWork(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">Password Programma, Passepartout &amp; Sicurezza</h3>
              <p className="text-xs text-slate-300">
                Utenza master: <span className="font-mono text-amber-300">{securityConfig.adminEmail || MASTER_ADMIN_EMAIL}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {statusMessage && (
            <div
              className={`p-3 rounded-lg border flex items-center gap-2 font-medium ${
                statusMessage.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage.text}</span>
            </div>
          )}

          {!adminUnlocked ? (
            isFirstSetup ? (
              <form onSubmit={handleFirstTimeSetup} className="space-y-4 bg-slate-50 p-5 rounded-xl border border-slate-200">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Configurazione Password del Programma &amp; Passepartout
                    </h4>
                    <p className="text-slate-600 mt-0.5 leading-relaxed">
                      Imposta qui il <strong>Passepartout</strong> (necessario per scaricare il programma .ZIP e sbloccare tutte le funzioni) e, se desideri, la <strong>Password di Accesso al Programma</strong>.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email Amministratore</label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono"
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5">
                  <div className="text-xs font-bold text-slate-900 flex items-center justify-between">
                    <span>1. Passepartout Amministratore (Obbligatorio per download .ZIP)</span>
                    <button
                      type="button"
                      onClick={() => setShowFirstSetupPwd((v) => !v)}
                      className="text-[11px] font-semibold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      {showFirstSetupPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showFirstSetupPwd ? 'Nascondi' : 'Mostra caratteri'}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Nuovo Passepartout *</label>
                      <input
                        type={showFirstSetupPwd ? 'text' : 'password'}
                        value={setupPassepartout}
                        onChange={(e) => setSetupPassepartout(e.target.value)}
                        placeholder="Minimo 4 caratteri..."
                        required
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Conferma Passepartout *</label>
                      <input
                        type={showFirstSetupPwd ? 'text' : 'password'}
                        value={setupPassepartoutConfirm}
                        onChange={(e) => setSetupPassepartoutConfirm(e.target.value)}
                        placeholder="Ripeti Passepartout..."
                        required
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5">
                  <div className="text-xs font-bold text-slate-900">
                    2. Password di Accesso al Programma (Opzionale, richiesta all&apos;avvio)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Password Programma</label>
                      <input
                        type={showFirstSetupPwd ? 'text' : 'password'}
                        value={firstSetupAccessPwd}
                        onChange={(e) => setFirstSetupAccessPwd(e.target.value)}
                        placeholder="Minimo 4 caratteri (opzionale)"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Conferma Password Programma</label>
                      <input
                        type={showFirstSetupPwd ? 'text' : 'password'}
                        value={firstSetupAccessPwdConfirm}
                        onChange={(e) => setFirstSetupAccessPwdConfirm(e.target.value)}
                        placeholder="Ripeti Password..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition cursor-pointer"
                >
                  Salva Password e Passepartout
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyAdminGate} className="space-y-4 bg-slate-50 p-5 rounded-xl border border-slate-200">
                <div className="flex items-start gap-2.5">
                  <Lock className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Verifica Passepartout per Modifica Sicurezza
                    </h4>
                    <p className="text-slate-600 mt-0.5">
                      Inserisci il <strong>Passepartout</strong> per verificare la provenienza dell&apos;operazione prima di modificare Password Programma, Passepartout o Blocco Totale.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Operatore / Email (audit)</label>
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="email"
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Passepartout *</label>
                    <div className="relative">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type={showGatePwd ? 'text' : 'password'}
                        value={gatePassepartout}
                        onChange={(e) => setGatePassepartout(e.target.value)}
                        placeholder="Inserisci Passepartout..."
                        autoFocus
                        required
                        className="w-full pl-8 pr-9 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGatePwd((v) => !v)}
                        className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                      >
                        {showGatePwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg transition cursor-pointer"
                >
                  Verifica Passepartout e Modifica
                </button>
              </form>
            )
          ) : (
            <>
              {/* 1. Stato attuale */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500 font-semibold">Amministratore Master</div>
                  <div className="font-mono font-bold text-slate-900 mt-0.5 truncate">{effectiveAdminEmail}</div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500 font-semibold">Password di Accesso</div>
                  <div
                    className={`font-bold mt-0.5 ${
                      securityConfig.accessPasswordEnabled ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {securityConfig.accessPasswordEnabled ? 'Attiva e Protetta' : 'Non Attiva'}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500 font-semibold">Blocco Totale Sistema</div>
                  <div
                    className={`font-bold mt-0.5 ${
                      securityConfig.isLocked ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {securityConfig.isLocked ? 'BLOCCATO' : 'Operativo / Sbloccato'}
                  </div>
                </div>
              </div>

              {/* 2. Password di accesso al programma */}
              <form onSubmit={handleSaveAccessPassword} className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">1. Password di Accesso al Programma</h4>
                    <p className="text-slate-500 text-[11px]">
                      Richiesta all'apertura del gestionale per proteggere la consultazione dei dati.
                    </p>
                  </div>
                  {securityConfig.accessPasswordEnabled && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          onSaveSecurityConfig(securityConfig, true);
                          onClose();
                        }}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md cursor-pointer"
                      >
                        Blocca Schermo Ora
                      </button>
                      {!confirmDisablePwd ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDisablePwd(true)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-md cursor-pointer"
                        >
                          Disattiva
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleDisableAccessPassword}
                            className="px-2.5 py-1 text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-md cursor-pointer"
                          >
                            Conferma Disattiva
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDisablePwd(false)}
                            className="px-2 py-1 text-[11px] font-semibold bg-white text-slate-600 border border-slate-300 rounded-md cursor-pointer"
                          >
                            Annulla
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {securityConfig.accessPasswordEnabled ? 'Nuova Password Accesso' : 'Imposta Password Accesso'}
                    </label>
                    <div className="relative">
                      <input
                        type={showAccessPwd ? 'text' : 'password'}
                        value={newAccessPwd}
                        onChange={(e) => setNewAccessPwd(e.target.value)}
                        placeholder="Minimo 4 caratteri..."
                        className="w-full pl-3 pr-8 py-1.5 border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAccessPwd((v) => !v)}
                        className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700"
                      >
                        {showAccessPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Conferma Password</label>
                    <input
                      type={showAccessPwd ? 'text' : 'password'}
                      value={confirmAccessPwd}
                      onChange={(e) => setConfirmAccessPwd(e.target.value)}
                      placeholder="Ripeti password..."
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition cursor-pointer"
                >
                  {securityConfig.accessPasswordEnabled ? 'Aggiorna Password di Accesso' : 'Attiva Password di Accesso'}
                </button>
              </form>

              {/* 3. Modifica Passepartout Amministratore */}
              <form onSubmit={handleUpdatePassepartout} className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    2. Passepartout Amministratore ({MASTER_ADMIN_EMAIL})
                  </h4>
                  <p className="text-slate-500 text-[11px]">
                    {securityConfig.passepartoutHash
                      ? 'Passepartout attivo. Puoi aggiornarlo in qualsiasi momento.'
                      : 'Nessun Passepartout impostato. Creane uno ora per abilitare lo sblocco da qualsiasi PC.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Nuovo Passepartout Admin</label>
                    <input
                      type="password"
                      value={newPassepartout}
                      onChange={(e) => setNewPassepartout(e.target.value)}
                      placeholder="Minimo 4 caratteri..."
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Conferma Passepartout</label>
                    <input
                      type="password"
                      value={confirmNewPassepartout}
                      onChange={(e) => setConfirmNewPassepartout(e.target.value)}
                      placeholder="Ripeti Passepartout..."
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-lg transition cursor-pointer"
                >
                  {securityConfig.passepartoutHash ? 'Modifica Passepartout' : 'Imposta Passepartout'}
                </button>
              </form>

              {/* 4. Blocco Totale Programma e Dati */}
              <div
                className={`p-4 rounded-xl border space-y-3 ${
                  securityConfig.isLocked
                    ? 'bg-rose-50 border-rose-300'
                    : 'bg-amber-50/60 border-amber-300'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      securityConfig.isLocked ? 'text-rose-700' : 'text-amber-700'
                    }`}
                  />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      3. Blocco Totale Programma & Dati ({MASTER_ADMIN_EMAIL})
                    </h4>
                    <p className="text-[11px] text-slate-700 mt-0.5 leading-relaxed">
                      Blocca istantaneamente l'intero gestionale e nasconde tutti i dati degli Enti su tutti i
                      dispositivi sincronizzati. Finché il blocco è attivo, nemmeno la password utente ordinaria
                      può accedere: è necessario il Passepartout di <strong>{MASTER_ADMIN_EMAIL}</strong>.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Messaggio / Motivo Blocco (opzionale)
                  </label>
                  <input
                    type="text"
                    value={lockReason}
                    onChange={(e) => setLockReason(e.target.value)}
                    placeholder="es. Blocco di sicurezza attivato dall'amministratore"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  {!securityConfig.isLocked ? (
                    !confirmEmergencyLock ? (
                      <button
                        type="button"
                        onClick={() => setConfirmEmergencyLock(true)}
                        className="flex items-center gap-1.5 px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded-lg transition shadow-xs cursor-pointer"
                      >
                        <Lock className="w-4 h-4" />
                        <span>BLOCCA TUTTO ORA</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap bg-rose-100/80 border border-rose-300 px-3 py-2 rounded-lg">
                        <span className="text-xs font-bold text-rose-950">
                          Confermi blocco totale ({MASTER_ADMIN_EMAIL})?
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleEmergencyLock(true)}
                          className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-md cursor-pointer"
                        >
                          Sì, Blocca Ora
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmEmergencyLock(false)}
                          className="px-2.5 py-1.5 bg-white text-slate-700 border border-slate-300 text-xs font-semibold rounded-md cursor-pointer"
                        >
                          Annulla
                        </button>
                      </div>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleToggleEmergencyLock(false)}
                      className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition shadow-xs cursor-pointer"
                    >
                      <Unlock className="w-4 h-4" />
                      <span>SBLOCCA TUTTO</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 5. Proprietà Dati & Sgancio Account Lavoro */}
              <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-3">
                <div className="flex items-start gap-2.5">
                  <UserX className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      4. Proprietà Dati &amp; Sgancio Account Lavoro ({MASTER_ADMIN_EMAIL})
                    </h4>
                    <p className="text-[11px] text-slate-700 mt-0.5 leading-relaxed">
                      L&apos;archivio principale appartiene a <strong>{ownerEmail || MASTER_ADMIN_EMAIL}</strong>.{' '}
                      {isSharedCollaborator
                        ? `Attualmente sei connesso dall'account lavoro (${cloudUserEmail}). Per revocare questo accesso o gestire i membri Firebase, accedi con ${MASTER_ADMIN_EMAIL}.`
                        : sharedWorkEmail
                        ? `L'account lavoro attualmente autorizzato sui tuoi dati è "${sharedWorkEmail}". Se lasci l'azienda puoi sganciarlo subito con un clic.`
                        : `Nessun account lavoro collegato: solo ${MASTER_ADMIN_EMAIL} accede ai tuoi dati.`}
                    </p>
                  </div>
                </div>

                {!isSharedCollaborator && sharedWorkEmail && onDetachWorkEmail && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {!confirmDetachWork ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDetachWork(true)}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg transition shadow-xs cursor-pointer"
                      >
                        <UserX className="w-4 h-4" />
                        <span>Sgancia {sharedWorkEmail} dai Dati</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap bg-rose-100 border border-rose-300 px-3 py-2 rounded-lg">
                        <span className="text-xs font-bold text-rose-950">
                          Confermi la revoca definitiva per {sharedWorkEmail}?
                        </span>
                        <button
                          type="button"
                          disabled={isDetachingWork}
                          onClick={handleDetachWorkAccount}
                          className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-md cursor-pointer disabled:opacity-60"
                        >
                          {isDetachingWork ? 'Sgancio...' : 'Sì, Sgancia Ora'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDetachWork(false)}
                          className="px-2.5 py-1.5 bg-white text-slate-700 border border-slate-300 text-xs font-semibold rounded-md cursor-pointer"
                        >
                          Annulla
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  <a
                    href={`https://console.firebase.google.com/project/${ACTIVE_FIREBASE_INFO.projectId}/settings/iam`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-100 transition"
                  >
                    <span>Apri Firebase Console (Utenti e autorizzazioni)</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  {onOpenSetupWizard && (
                    <button
                      type="button"
                      onClick={onOpenSetupWizard}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-900 font-semibold transition cursor-pointer"
                    >
                      Gestisci Condivisione / Progetto Firebase
                    </button>
                  )}
                  <span className="text-slate-500">
                    (Suggerimento: per un distacco completo futuro, rimuovi{' '}
                    <code className="font-mono">{DEFAULT_COLLABORATOR_EMAIL}</code> da Utenti e autorizzazioni)
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
