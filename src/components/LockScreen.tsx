import React, { useState } from 'react';
import { SecurityConfig } from '../types';
import {
  MASTER_ADMIN_EMAIL,
  verifyAccessPassword,
  verifyAdminPassepartout,
  isVerifiedGoogleAdmin,
} from '../utils/security';
import { ShieldAlert, Lock, KeyRound, Mail, Eye, EyeOff, ArrowRight, ShieldCheck } from 'lucide-react';

interface LockScreenProps {
  securityConfig: SecurityConfig;
  cloudUserEmail?: string | null;
  onUnlockSession: (openAdminAfter?: boolean) => void;
  onAdminEmergencyUnlockAll: () => void;
  onCloudSignIn?: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({
  securityConfig,
  cloudUserEmail,
  onUnlockSession,
  onAdminEmergencyUnlockAll,
  onCloudSignIn,
}) => {
  const isSystemLocked = securityConfig.isLocked;
  const [mode, setMode] = useState<'password' | 'admin'>(
    isSystemLocked || !securityConfig.accessPasswordEnabled ? 'admin' : 'password'
  );

  // Access Password state
  const [accessInput, setAccessInput] = useState('');
  const [showAccessPwd, setShowAccessPwd] = useState(false);

  // Admin Passepartout state
  const [adminEmailInput, setAdminEmailInput] = useState(MASTER_ADMIN_EMAIL);
  const [passepartoutInput, setPassepartoutInput] = useState('');
  const [showPassepartout, setShowPassepartout] = useState(false);
  const [openSecurityAfter, setOpenSecurityAfter] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const googleAdminVerified = isVerifiedGoogleAdmin(cloudUserEmail);

  const handleAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (securityConfig.isLocked) {
      setErrorMsg('Il programma è bloccato dall\'amministratore. Utilizza il Passpartout.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await verifyAccessPassword(accessInput, securityConfig);
      if (!ok) {
        setErrorMsg('Password di accesso errata. Riprova.');
        return;
      }
      setAccessInput('');
      onUnlockSession(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (adminEmailInput.trim().toLowerCase() !== MASTER_ADMIN_EMAIL.toLowerCase()) {
      setErrorMsg(`Accesso amministratore consentito esclusivamente a ${MASTER_ADMIN_EMAIL}.`);
      return;
    }

    if (!securityConfig.passepartoutHash && !googleAdminVerified) {
      setErrorMsg(
        `Passpartout non ancora configurato. Accedi con Google (${MASTER_ADMIN_EMAIL}) per sbloccare e impostarlo.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const ok = await verifyAdminPassepartout(adminEmailInput, passepartoutInput, securityConfig);
      if (!ok) {
        setErrorMsg(`Credenziali Passpartout non valide per ${MASTER_ADMIN_EMAIL}.`);
        return;
      }
      setPassepartoutInput('');
      if (isSystemLocked) {
        onAdminEmergencyUnlockAll();
      }
      onUnlockSession(openSecurityAfter);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAdminUnlock = () => {
    if (!googleAdminVerified) return;
    if (isSystemLocked) {
      onAdminEmergencyUnlockAll();
    }
    onUnlockSession(true);
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Top Security Header */}
        <div
          className={`px-6 py-5 text-white ${
            isSystemLocked
              ? 'bg-gradient-to-r from-rose-700 to-red-800'
              : 'bg-gradient-to-r from-slate-900 to-blue-900'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              {isSystemLocked ? (
                <ShieldAlert className="w-6 h-6 text-white" />
              ) : (
                <Lock className="w-6 h-6 text-white" />
              )}
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                {isSystemLocked ? 'Programma e Dati Bloccati' : 'PCC Desk · Accesso Protetto'}
              </h1>
              <p className="text-xs text-white/80 mt-0.5">
                {isSystemLocked
                  ? `Blocco amministrativo attivo (${MASTER_ADMIN_EMAIL})`
                  : 'Inserisci la password di accesso o usa il Passpartout amministratore'}
              </p>
              <p className="text-[11px] text-blue-200 font-semibold mt-1">
                Developed by Andrea Piredda
              </p>
            </div>
          </div>

          {isSystemLocked && (
            <div className="mt-3 p-2.5 rounded-lg bg-black/25 border border-white/15 text-xs space-y-0.5">
              {securityConfig.lockReason && (
                <div>
                  <span className="font-semibold">Motivo:</span> {securityConfig.lockReason}
                </div>
              )}
              {securityConfig.lockedAt && (
                <div className="text-[11px] text-white/75">Bloccato il: {securityConfig.lockedAt}</div>
              )}
              <div className="text-[11px] text-amber-200 font-medium pt-0.5">
                Tutti i dati e le schede Enti sono nascosti fino allo sblocco dell'amministratore.
              </div>
            </div>
          )}
        </div>

        {/* Mode Switcher when not globally locked */}
        {!isSystemLocked && securityConfig.accessPasswordEnabled && (
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('password');
                setErrorMsg(null);
              }}
              className={`py-2.5 px-3 transition cursor-pointer ${
                mode === 'password'
                  ? 'bg-white text-blue-700 border-b-2 border-blue-600'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Password Programma
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('admin');
                setErrorMsg(null);
              }}
              className={`py-2.5 px-3 transition cursor-pointer ${
                mode === 'admin'
                  ? 'bg-white text-slate-900 border-b-2 border-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Passpartout Admin
            </button>
          </div>
        )}

        <div className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
              {errorMsg}
            </div>
          )}

          {mode === 'password' && !isSystemLocked ? (
            <form onSubmit={handleAccessSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password di Accesso al Programma
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type={showAccessPwd ? 'text' : 'password'}
                    value={accessInput}
                    onChange={(e) => setAccessInput(e.target.value)}
                    placeholder="Inserisci la password di accesso..."
                    autoFocus
                    required
                    className="w-full pl-9 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAccessPwd((v) => !v)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 p-0.5"
                    tabIndex={-1}
                  >
                    {showAccessPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition shadow-xs cursor-pointer disabled:opacity-60"
              >
                <span>Accedi a PCC Desk</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              {googleAdminVerified && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Sessione Google verificata: {cloudUserEmail}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleGoogleAdminUnlock}
                    className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    {isSystemLocked
                      ? 'Sblocca Tutto come Amministratore'
                      : 'Entra e Apri Pannello Sicurezza'}
                  </button>
                </div>
              )}

              <form onSubmit={handleAdminSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Amministratore
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      value={adminEmailInput}
                      onChange={(e) => setAdminEmailInput(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 font-medium focus:outline-hidden focus:ring-2 focus:ring-slate-500/20 focus:border-slate-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Passpartout Amministratore
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type={showPassepartout ? 'text' : 'password'}
                      value={passepartoutInput}
                      onChange={(e) => setPassepartoutInput(e.target.value)}
                      placeholder={`Inserisci il Passpartout di ${MASTER_ADMIN_EMAIL}...`}
                      autoFocus
                      required
                      className="w-full pl-9 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-rose-500/20 focus:border-rose-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassepartout((v) => !v)}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 p-0.5"
                      tabIndex={-1}
                    >
                      {showPassepartout ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={openSecurityAfter}
                    onChange={(e) => setOpenSecurityAfter(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Apri subito pannello gestione password & blocco dopo lo sblocco</span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 text-white text-sm font-semibold rounded-lg transition shadow-xs cursor-pointer disabled:opacity-60 ${
                    isSystemLocked ? 'bg-rose-700 hover:bg-rose-800' : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  <span>
                    {isSystemLocked ? 'Sblocca Tutto con Passpartout' : 'Accedi con Passpartout Admin'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              {!googleAdminVerified && onCloudSignIn && (
                <div className="pt-2 border-t border-slate-100 text-center">
                  <button
                    type="button"
                    onClick={onCloudSignIn}
                    className="text-xs text-blue-600 hover:text-blue-800 font-semibold hover:underline cursor-pointer"
                  >
                    Oppure accedi con Account Google ({MASTER_ADMIN_EMAIL}) per sincronizzare / sbloccare
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
