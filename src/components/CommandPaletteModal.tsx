import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Order, Trimestre, TRIMESTRI } from '../types';
import { ActiveTab } from './Navbar';
import {
  Search,
  X,
  Building2,
  Mail,
  Edit3,
  Plus,
  RotateCcw,
  Zap,
  BarChart3,
  FileText,
  BookOpen,
  History,
  Terminal,
  ArrowRight,
  KeyRound,
} from 'lucide-react';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  currentYear: number;
  currentQuarter: Trimestre;
  canUndo?: boolean;
  onUndo?: () => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onSelectOrderDetail: (order: Order) => void;
  onEditOrder: (order: Order) => void;
  onOpenSendEmail: (order: Order) => void;
  onNewOrder: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  orders,
  currentYear,
  currentQuarter,
  canUndo = false,
  onUndo,
  onNavigateTab,
  onSelectOrderDetail,
  onEditOrder,
  onOpenSendEmail,
  onNewOrder,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const matchingOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...orders].sort((a, b) => {
      const aActive = a.annoCompetenza === currentYear && a.trimestre === currentQuarter ? 0 : 1;
      const bActive = b.annoCompetenza === currentYear && b.trimestre === currentQuarter ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return a.nomeComune.localeCompare(b.nomeComune);
    });
    if (!q) return sorted.slice(0, 8);
    return sorted
      .filter((o) => {
        const refNames = o.referenti?.map((r) => r.nome).join(' ') || '';
        const emails = o.emails?.join(' ') || '';
        const hay = `${o.nomeComune} ${o.gestionale || ''} ${refNames} ${emails} ${o.anniAllineare} ${o.credenziali?.nomeUtente || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [orders, query, currentYear, currentQuarter]);

  if (!isOpen) return null;

  const quickNavItems: Array<{ id: ActiveTab; label: string; desc: string; icon: React.ReactNode }> = [
    { id: 'ordini', label: 'Ordini', desc: 'Tabella lavorazioni trimestrali', icon: <Building2 className="w-4 h-4 text-blue-600" /> },
    { id: 'automazione', label: 'Automazione Outlook', desc: 'Regole programmate e invio automatico tramite programma Outlook', icon: <Zap className="w-4 h-4 text-amber-600" /> },
    { id: 'modelli', label: 'Modelli & Segnaposto', desc: 'Editor HTML Arial 10pt e date dinamiche', icon: <FileText className="w-4 h-4 text-emerald-600" /> },
    { id: 'statistiche', label: 'Statistiche Globali & PDF', desc: 'Riepiloghi annui e riepilogo fatturazione PDF', icon: <BarChart3 className="w-4 h-4 text-indigo-600" /> },
    { id: 'registro', label: 'Registro Invii', desc: 'Storico delle email inviate e bozze', icon: <History className="w-4 h-4 text-slate-600" /> },
    { id: 'python', label: 'App Windows (Outlook)', desc: 'Motore locale Windows connesso al programma Outlook', icon: <Terminal className="w-4 h-4 text-emerald-700" /> },
    { id: 'guide', label: 'Guide Operative', desc: 'Manuale rapido illustrato', icon: <BookOpen className="w-4 h-4 text-sky-600" /> },
  ];

  const filteredNav = query.trim()
    ? quickNavItems.filter(
        (item) =>
          item.label.toLowerCase().includes(query.toLowerCase()) ||
          item.desc.toLowerCase().includes(query.toLowerCase())
      )
    : quickNavItems;

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-start justify-center pt-16 sm:pt-24 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 bg-slate-50">
          <Search className="w-5 h-5 text-blue-600 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cerca un Comune, email, referente, gestionale o una sezione (es. Ordini, Automazione)..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden"
          />
          <kbd className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-mono font-semibold text-slate-500 bg-white border border-slate-200 rounded">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto divide-y divide-slate-100">
          {/* Quick Actions */}
          <div className="p-3 bg-slate-50/50 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onNewOrder();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuovo Ordine</span>
            </button>
            {canUndo && onUndo && (
              <button
                type="button"
                onClick={() => {
                  onUndo();
                  onClose();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-lg hover:bg-amber-100 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Annulla ultima modifica (Ctrl+Z)</span>
              </button>
            )}
          </div>

          {/* Matching Entities */}
          <div className="p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-2">
              Comuni & Pratiche ({matchingOrders.length})
            </div>
            {matchingOrders.length === 0 ? (
              <div className="px-3 py-4 text-xs text-slate-400">Nessun comune corrispondente.</div>
            ) : (
              <div className="space-y-1">
                {matchingOrders.map((o) => {
                  const trimLabel = TRIMESTRI.find((t) => t.id === o.trimestre)?.nome || o.trimestre;
                  const isCurrent = o.annoCompetenza === currentYear && o.trimestre === currentQuarter;
                  return (
                    <div
                      key={o.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-slate-50 transition group"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectOrderDetail(o);
                        }}
                        className="flex-1 text-left min-w-0 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-slate-900 truncate">
                            {o.nomeComune}
                          </span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                              isCurrent
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {o.annoCompetenza} · {trimLabel}
                          </span>
                          {o.gestionale && (
                            <span className="text-[10px] text-slate-500 hidden sm:inline">
                              · {o.gestionale}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5 flex items-center gap-2">
                          <span>{o.emails?.[0] || 'Nessuna email'}</span>
                          {o.credenziali?.nomeUtente && (
                            <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-slate-400">
                              <KeyRound className="w-2.5 h-2.5" />
                              {o.credenziali.nomeUtente}
                            </span>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenSendEmail(o);
                          }}
                          title="Prepara / Invia Email"
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onEditOrder(o);
                          }}
                          title="Modifica Ordine"
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Navigation Sections */}
          {filteredNav.length > 0 && (
            <div className="p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-2">
                Vai alla Sezione
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {filteredNav.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateTab(item.id);
                    }}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-slate-100 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="shrink-0">{item.icon}</div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">{item.label}</div>
                        <div className="text-[10px] text-slate-500 truncate">{item.desc}</div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
