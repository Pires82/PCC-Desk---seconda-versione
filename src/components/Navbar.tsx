import React from 'react';
import {
  Plus,
  Mail,
  Cloud,
  CloudOff,
  LogOut,
  Loader2,
  BarChart3,
  FolderSync,
  Shield,
  BookOpen,
  Search,
  Sparkles,
  Lock,
  Download,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { MASTER_ADMIN_EMAIL } from '../utils/security';

export type ActiveTab =
  | 'ordini'
  | 'modelli'
  | 'automazione'
  | 'statistiche'
  | 'python'
  | 'registro'
  | 'guide';

interface NavbarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onNewOrder: () => void;
  pendingCount?: number;
  cloudUserEmail?: string | null;
  cloudStatus?: 'local' | 'connecting' | 'synced' | 'error';
  onCloudSignIn?: () => void;
  onCloudSignOut?: () => void;
  onOpenDriveSync?: () => void;
  driveSyncActiveCount?: number;
  onOpenSecurityModal?: () => void;
  isPasswordProtected?: boolean;
  onOpenCommandPalette?: () => void;
  onOpenSetupWizard?: () => void;
  isSharedCollaborator?: boolean;
  ownerEmail?: string | null;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onTabChange,
  onNewOrder,
  pendingCount = 0,
  cloudUserEmail = null,
  cloudStatus = 'local',
  onCloudSignIn,
  onCloudSignOut,
  onOpenDriveSync,
  driveSyncActiveCount = 0,
  onOpenSecurityModal,
  isPasswordProtected = false,
  onOpenCommandPalette,
  onOpenSetupWizard,
  isSharedCollaborator = false,
  ownerEmail = null,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 shadow-2xs">
      <div className="w-full px-4 sm:px-6 lg:px-8">
        {/* Row 1: Brand on left + Utility/Action buttons aligned top-right */}
        <div className="flex items-center justify-between gap-3 py-2.5">
          {/* Brand wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Mail className="w-5 h-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap leading-tight">
                PCC Desk
              </span>
              <span className="text-[11px] text-slate-600 font-semibold tracking-tight -mt-0.5 whitespace-nowrap">
                Developed by Andrea Piredda
              </span>
            </div>
          </div>

          {/* Right Utility & Action Controls: Cerca Ctrl+K, PWA, Cloud Sync, Drive, Sicurezza, + Nuovo Ordine */}
          <div className="flex items-center justify-end gap-2 flex-wrap">
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="Ricerca rapida Comuni e comandi (Ctrl+K)"
                className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden lg:inline">Cerca</span>
                <kbd className="hidden xl:inline-block px-1.5 py-0.2 text-[10px] font-mono font-bold text-slate-500 bg-white border border-slate-300 rounded">
                  Ctrl+K
                </kbd>
              </button>
            )}

            <PWAInstallButton />

            {cloudUserEmail ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                {cloudStatus === 'connecting' ? (
                  <Loader2 className="w-3.5 h-3.5 text-emerald-600 animate-spin" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <span className="hidden sm:inline font-semibold max-w-[160px] truncate" title={cloudUserEmail}>
                  {cloudUserEmail}
                </span>
                {isSharedCollaborator ? (
                  <span
                    className="hidden md:inline px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-bold"
                    title={`Collaboratore · I dati appartengono all'account principale ${ownerEmail || MASTER_ADMIN_EMAIL}`}
                  >
                    Collaboratore · Dati di {ownerEmail || MASTER_ADMIN_EMAIL}
                  </span>
                ) : cloudUserEmail.trim().toLowerCase() === MASTER_ADMIN_EMAIL.toLowerCase() ? (
                  <span
                    className="hidden md:inline px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold"
                    title="Account principale proprietario di tutti i dati"
                  >
                    Principale
                  </span>
                ) : null}
                <span className="sm:hidden font-semibold">Cloud</span>
                <button
                  type="button"
                  onClick={onCloudSignOut}
                  title="Disconnetti sincronizzazione Cloud"
                  className="ml-1 p-1 text-emerald-700 hover:text-rose-700 hover:bg-white rounded transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onCloudSignIn}
                disabled={cloudStatus === 'connecting'}
                className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                title="Accedi con Google per sincronizzare i dati in tempo reale tra Casa e Ufficio"
              >
                {cloudStatus === 'connecting' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span className="hidden md:inline">Sincronizza Casa/Ufficio</span>
                <span className="md:hidden">Sincronizza</span>
              </button>
            )}

            {onOpenDriveSync && (
              <button
                type="button"
                onClick={onOpenDriveSync}
                title="Salvataggio Excel in Tempo Reale su Google Drive (multi-utenza) & OneDrive"
                className={`flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border transition whitespace-nowrap shrink-0 cursor-pointer ${
                  driveSyncActiveCount > 0
                    ? 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                <FolderSync className={`w-3.5 h-3.5 ${driveSyncActiveCount > 0 ? 'text-sky-600' : 'text-slate-500'}`} />
                <span className="hidden sm:inline">Drive</span>
                {driveSyncActiveCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-sky-600 text-white text-[10px] font-bold">
                    {driveSyncActiveCount}
                  </span>
                )}
              </button>
            )}

            {onOpenSecurityModal && (
              <button
                type="button"
                onClick={onOpenSecurityModal}
                title="Imposta Password Programma, Passepartout & Blocco Amministratore"
                className={`flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border transition whitespace-nowrap shrink-0 cursor-pointer ${
                  isPasswordProtected
                    ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                <Shield className={`w-3.5 h-3.5 ${isPasswordProtected ? 'text-amber-600' : 'text-slate-500'}`} />
                <span className="hidden sm:inline">Password &amp; Passepartout</span>
              </button>
            )}

            {onOpenSetupWizard && (
              <button
                type="button"
                onClick={onOpenSetupWizard}
                title="Procedura guidata di configurazione iniziale"
                className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">Configura</span>
              </button>
            )}

            <button
              onClick={onNewOrder}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 active:scale-98 transition shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nuovo Ordine</span>
            </button>
          </div>
        </div>

        {/* Row 2: Dedicated Main Navigation Menu Bar */}
        <nav className="flex items-center gap-1.5 py-2 border-t border-slate-100 overflow-x-auto no-scrollbar text-xs sm:text-sm font-medium text-slate-600">
          <button
            onClick={() => onTabChange('ordini')}
            title="Ordini"
            className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ordini'
                ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            Ordini
          </button>
          <button
            onClick={() => onTabChange('modelli')}
            title="Modelli & Segnaposto"
            className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'modelli'
                ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            Modelli
          </button>
          <button
            onClick={() => onTabChange('automazione')}
            title="Regole & Automazione"
            className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 relative cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'automazione'
                ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>Automazione</span>
            {pendingCount > 0 && (
              <span
                className={`px-1.5 py-0.2 text-[10px] font-bold rounded-full ${
                  activeTab === 'automazione'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {pendingCount}
              </span>
            )}
          </button>
          <button
            onClick={() => onTabChange('statistiche')}
            title="Statistiche Globali per Anno, Codici & Export"
            className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer border ${
              activeTab === 'statistiche'
                ? 'bg-indigo-600 text-white border-indigo-600 font-semibold shadow-xs'
                : 'bg-indigo-50/70 text-indigo-800 border-indigo-200 hover:bg-indigo-100 font-semibold'
            }`}
          >
            <BarChart3 className={`w-3.5 h-3.5 ${activeTab === 'statistiche' ? 'text-white' : 'text-indigo-600'}`} />
            <span>Statistiche Globali</span>
          </button>
          <button
            onClick={() => onTabChange('python')}
            title="Sezione riservata (protetta da Passepartout) per scaricare il programma .ZIP e connettore Outlook"
            className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'python'
                ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Download className="w-3.5 h-3.5 text-emerald-500" />
            <span>Scarica App (.ZIP)</span>
            <Lock className={`w-3 h-3 ${activeTab === 'python' ? 'text-amber-300' : 'text-amber-600'}`} />
          </button>
          <button
            onClick={() => onTabChange('registro')}
            title="Registro Invii"
            className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'registro'
                ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            Registro
          </button>
          <button
            onClick={() => onTabChange('guide')}
            title="Guide illustrate e manuale d'uso del programma"
            className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'guide'
                ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Guide</span>
          </button>
        </nav>
      </div>
    </header>
  );
};
