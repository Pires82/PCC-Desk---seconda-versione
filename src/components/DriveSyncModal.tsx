import React, { useState } from 'react';
import { DriveSyncTarget } from '../types';
import { ACTIVE_FIREBASE_INFO, getDriveAccessTokenFromMemory } from '../firebase';
import { getPreferredCloudAppUrl } from '../utils/security';
import {
  LocalFileSyncHandle,
  isFileSystemSyncSupported,
  isTargetOverwriteConfirmed,
  markTargetOverwriteConfirmed,
} from '../services/driveSync';
import {
  X,
  Cloud,
  FolderSync,
  Plus,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
} from 'lucide-react';

interface DriveSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentYear: number;
  driveTargets: DriveSyncTarget[];
  localHandles: LocalFileSyncHandle[];
  isSyncingNow: boolean;
  onConnectDriveAccount: () => Promise<void>;
  onReconnectDriveTarget: (target: DriveSyncTarget) => Promise<void>;
  onUpdateDriveTarget: (target: DriveSyncTarget) => void;
  onDeleteDriveTarget: (targetId: string) => void;
  onSyncSingleDriveTarget: (target: DriveSyncTarget) => Promise<void>;
  onSyncAllTargetsNow: () => Promise<void>;
  onAddLocalPlatformHandle: () => Promise<void>;
  onSyncLocalHandle: (idx: number) => Promise<void>;
  onRemoveLocalHandle: (idx: number) => void;
}

export const DriveSyncModal: React.FC<DriveSyncModalProps> = ({
  isOpen,
  onClose,
  currentYear,
  driveTargets,
  localHandles,
  isSyncingNow,
  onConnectDriveAccount,
  onReconnectDriveTarget,
  onUpdateDriveTarget,
  onDeleteDriveTarget,
  onSyncSingleDriveTarget,
  onSyncAllTargetsNow,
  onAddLocalPlatformHandle,
  onSyncLocalHandle,
  onRemoveLocalHandle,
}) => {
  const [confirmingOverwriteId, setConfirmingOverwriteId] = useState<string | null>(null);
  const [pendingActionTarget, setPendingActionTarget] = useState<{
    type: 'sync_now' | 'enable_auto';
    target: DriveSyncTarget;
  } | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const fsSupported = isFileSystemSyncSupported();

  const handleConnectClick = async () => {
    setErrMsg(null);
    setBusyMessage('Collegamento account Google Drive...');
    try {
      await onConnectDriveAccount();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Collegamento Google Drive annullato.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleReconnectClick = async (target: DriveSyncTarget) => {
    setErrMsg(null);
    setBusyMessage(`Riconnessione account ${target.email}...`);
    try {
      await onReconnectDriveTarget(target);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Riconnessione Google Drive annullata.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleSyncDriveClick = async (target: DriveSyncTarget) => {
    setErrMsg(null);
    if (target.fileId && !isTargetOverwriteConfirmed(target.id)) {
      setConfirmingOverwriteId(target.id);
      setPendingActionTarget({ type: 'sync_now', target });
      return;
    }
    try {
      await onSyncSingleDriveTarget(target);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Errore durante il salvataggio su Drive.');
    }
  };

  const handleToggleAutoSync = (target: DriveSyncTarget) => {
    const nextAuto = !target.autoSync;
    if (nextAuto && target.fileId && !isTargetOverwriteConfirmed(target.id)) {
      setConfirmingOverwriteId(target.id);
      setPendingActionTarget({ type: 'enable_auto', target: { ...target, autoSync: true } });
      return;
    }
    onUpdateDriveTarget({ ...target, autoSync: nextAuto });
  };

  const handleConfirmOverwrite = async () => {
    if (!pendingActionTarget) return;
    const { type, target } = pendingActionTarget;
    markTargetOverwriteConfirmed(target.id);
    setConfirmingOverwriteId(null);
    setPendingActionTarget(null);
    setErrMsg(null);

    if (type === 'enable_auto') {
      onUpdateDriveTarget(target);
    }
    try {
      await onSyncSingleDriveTarget(target);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Errore durante il salvataggio su Drive.');
    }
  };

  const handleAddLocalClick = async () => {
    setErrMsg(null);
    try {
      await onAddLocalPlatformHandle();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Selezione file locale/OneDrive annullata.');
    }
  };

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-3xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-800 to-teal-800 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center">
              <FolderSync className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">
                Salvataggio Excel su Google Drive (Multi-Utenza) & Altre Piattaforme
              </h3>
              <p className="text-xs text-emerald-100">
                Esporta e mantieni aggiornato in tempo reale il file Excel (.xlsx) con colonna Trimestre e fogli separati per ciascun trimestre su Drive, OneDrive, Dropbox o PC.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/75 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-xs">
          {errMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 space-y-2.5 font-medium">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errMsg}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {typeof window !== 'undefined' &&
                  window.location.hostname === '127.0.0.1' &&
                  errMsg.includes('localhost') && (
                    <button
                      type="button"
                      onClick={() => {
                        window.location.href = window.location.href.replace('127.0.0.1', 'localhost');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                    >
                      <span>Apri subito su http://localhost:{window.location.port || '5678'}/</span>
                    </button>
                  )}
                {(errMsg.includes('unauthorized-domain') ||
                  errMsg.includes('Domini Autorizzati') ||
                  errMsg.includes('non autorizzato')) && (
                  <>
                    <a
                      href={
                        ACTIVE_FIREBASE_INFO.isCustomOverride
                          ? `https://console.firebase.google.com/project/${ACTIVE_FIREBASE_INFO.projectId}/authentication/settings`
                          : 'https://console.firebase.google.com/'
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition"
                    >
                      <span>
                        {ACTIVE_FIREBASE_INFO.isCustomOverride
                          ? 'Autorizza "localhost" in Firebase Console'
                          : 'Apri Console Firebase (progetto personale)'}
                      </span>
                    </a>
                    <a
                      href={getPreferredCloudAppUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-800 bg-white hover:bg-slate-100 border border-rose-300 rounded-lg transition"
                    >
                      <span>Apri App Cloud (se già condivisa)</span>
                    </a>
                  </>
                )}
              </div>
            </div>
          )}

          {busyMessage && (
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 font-medium">
              {busyMessage}
            </div>
          )}

          {/* Section 1: Google Drive Multi-Account */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-blue-600" />
                  <span>Utenze Google Drive Collegate ({driveTargets.length})</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  Puoi collegare uno o più account Google Drive diversi; ciascuno manterrà una copia .xlsx aggiornata.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {driveTargets.length > 0 && (
                  <button
                    type="button"
                    onClick={onSyncAllTargetsNow}
                    disabled={isSyncingNow}
                    className="flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold rounded-lg transition cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
                    <span>Sincronizza Tutte Ora</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleConnectClick}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition shadow-xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Collega Account Google Drive</span>
                </button>
              </div>
            </div>

            {driveTargets.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-slate-500">
                Nessun account Google Drive collegato. Clicca <strong>"Collega Account Google Drive"</strong> per
                salvare automaticamente il foglio Excel su Drive.
              </div>
            ) : (
              <div className="space-y-2.5">
                {driveTargets.map((target) => {
                  const hasToken = Boolean(getDriveAccessTokenFromMemory(target.email));
                  const isConfirming = confirmingOverwriteId === target.id;
                  return (
                    <div
                      key={target.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900">{target.email}</span>
                            {target.displayName && (
                              <span className="text-[11px] text-slate-500">({target.displayName})</span>
                            )}
                            {hasToken ? (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800">
                                Sessione Drive Attiva
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-800">
                                Da Riconnettere
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                            {target.lastSyncedAt ? (
                              <span className="flex items-center gap-1 text-emerald-700 font-medium">
                                <CheckCircle2 className="w-3 h-3" /> Ultimo salvataggio: {target.lastSyncedAt}
                              </span>
                            ) : (
                              <span>Mai sincronizzato</span>
                            )}
                            {target.fileId && (
                              <span className="font-mono text-[10px] text-slate-400">
                                File ID: {target.fileId.slice(0, 12)}...
                              </span>
                            )}
                          </div>
                          {target.lastStatus === 'error' && target.lastError && (
                            <div className="text-[11px] text-rose-700 font-medium">{target.lastError}</div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {!hasToken && (
                            <button
                              type="button"
                              onClick={() => handleReconnectClick(target)}
                              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-md cursor-pointer"
                            >
                              Riconnetti
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSyncDriveClick(target)}
                            disabled={isSyncingNow}
                            className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-md cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Salva Ora</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteDriveTarget(target.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 cursor-pointer"
                            title="Rimuovi utenza Drive"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-slate-200/80">
                        <div className="flex-1 flex items-center gap-2">
                          <label className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                            Nome File Drive:
                          </label>
                          <input
                            type="text"
                            value={target.fileName}
                            onChange={(e) =>
                              onUpdateDriveTarget({ ...target, fileName: e.target.value })
                            }
                            placeholder={`PCCDesk_Lavorazioni_${currentYear}.xlsx`}
                            className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono"
                          />
                        </div>

                        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={target.autoSync}
                            onChange={() => handleToggleAutoSync(target)}
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          <span>Aggiornamento in Tempo Reale</span>
                        </label>
                      </div>

                      {isConfirming && (
                        <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className="text-[11px] font-medium">
                            Il file <strong>{target.fileName}</strong> esiste già su Drive ({target.email}). Confermi di volerlo sovrascrivere con il foglio aggiornato?
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingOverwriteId(null);
                                setPendingActionTarget(null);
                              }}
                              className="px-2.5 py-1 bg-white border border-slate-300 text-slate-700 rounded-md font-semibold cursor-pointer"
                            >
                              Annulla
                            </button>
                            <button
                              type="button"
                              onClick={handleConfirmOverwrite}
                              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold cursor-pointer"
                            >
                              Conferma Sovrascrittura
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Other Platforms (OneDrive, Dropbox, SharePoint, Local Folder) */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-teal-600" />
                  <span>Altre Piattaforme (OneDrive, Dropbox, SharePoint, Cartella PC) ({localHandles.length})</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  Seleziona un percorso nella tua cartella sincronizzata OneDrive, Dropbox o Google Drive Desktop per aggiornare automaticamente il file .xlsx ad ogni modifica.
                </p>
              </div>

              <button
                type="button"
                onClick={handleAddLocalClick}
                disabled={!fsSupported}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-lg transition shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Collega Cartella OneDrive / Dropbox / PC</span>
              </button>
            </div>

            {!fsSupported ? (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                Il tuo browser attuale non supporta la scrittura diretta su cartelle locali. Usa Chrome o Edge desktop per sincronizzare OneDrive/Dropbox, oppure usa Google Drive sopra.
              </div>
            ) : localHandles.length === 0 ? (
              <div className="p-5 text-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-slate-500">
                Nessuna cartella locale/OneDrive collegata in questa sessione. Clicca il pulsante verde acqua sopra per scegliere dove salvare e aggiornare automaticamente il file Excel.
              </div>
            ) : (
              <div className="space-y-2">
                {localHandles.map((lh, idx) => (
                  <div
                    key={`${lh.fileName}-${idx}`}
                    className="p-3 rounded-xl border border-teal-200 bg-teal-50/50 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-bold text-slate-900 font-mono">{lh.fileName}</div>
                      <div className="text-[11px] text-teal-800">
                        {lh.lastSyncedAt
                          ? `Aggiornato automaticamente: ${lh.lastSyncedAt}`
                          : 'Collegato · Sync in tempo reale attivo'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSyncLocalHandle(idx)}
                        className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-md cursor-pointer"
                      >
                        Aggiorna Ora
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveLocalHandle(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
