import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Order,
  Trimestre,
  TRIMESTRI,
  StatoMaterialeConFareSenza,
  StatoSemplice,
  SpidProvider,
  SPID_PROVIDERS,
} from '../types';
import { exportOrdersAsColoredXLSX } from '../utils/xlsxExport';
import {
  formatDateIT,
  isMaterialeMancante,
  cleanComuneName,
  COMMON_GESTIONALI,
  calcolaArretratiOrdine,
  getActivationWaitDays,
  getStalledExportDays,
  isServiceValuePurchased,
  isAllineamentoAcquistato,
  isScadenzeAcquistato,
} from '../utils/emailRenderer';
import {
  Search,
  Download,
  Mail,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  Check,
  X,
  Plus,
  CheckCircle2,
  XCircle,
  FileSpreadsheet,
  Calendar,
  Clock,
  Shield,
  Layers,
  Copy,
  Zap,
  GripVertical,
  FileText,
  Filter,
  Upload,
  RotateCcw,
  Hourglass,
  Archive,
  ChevronDown,
  AlertTriangle,
} from 'lucide-react';
import { ImportExcelModal, ImportMergeMode } from './ImportExcelModal';

const buildMefLoginUrl = (username?: string, password?: string): string => {
  const u = username || '';
  const p = password || '';
  return `https://access.rgs.mef.gov.it/rl/login?bmctx=F2FB8F406FB497AA416B2B165BEBBF27&password=${encodeURIComponent(p)}&contextType=external&max_authn_level=4&username=${encodeURIComponent(u)}&challenge_url=https%3A%2F%2Faccess.rgs.mef.gov.it%2Frl%2Flogin&request_id=-8556742056258047909&authn_try_count=0&locale=it_IT&resource_url=https%253A%252F%252Faccess.rgs.mef.gov.it%252Fcoauth%252Frest%252Fprivate%252Fauthorize%252Fargs`;
};

const SPID_MEF_LOGIN_URL = 'https://access.rgs.mef.gov.it/rl/login';
import {
  getMaterialCellStatus,
  createCleanMaterial,
  checkServiceCoversYear,
  shouldOrderRollOver,
  isOrderLavorabile,
  stripArretratiFromYearRange,
  extractArretratiRange,
} from '../utils/rolloverEngine';

interface OrdersTabProps {
  orders: Order[];
  trashedOrders?: Order[];
  currentYear: number;
  currentQuarter: Trimestre;
  onSelectYear: (year: number) => void;
  onSelectQuarter: (quarter: Trimestre) => void;
  onUpdateOrder: (order: Order) => void;
  onDeleteOrder: (orderId: string) => void;
  onDeleteMultipleOrders?: (orderIds: string[]) => void;
  onRestoreOrders?: (orderIds: string[]) => void;
  onPermanentDeleteOrders?: (orderIds: string[]) => void;
  onEmptyAllOrders?: () => void;
  onEditOrder: (order: Order) => void;
  onOpenSendEmail: (order: Order) => void;
  onOpenDetailModal?: (order: Order) => void;
  onImportOrders: (
    imported: Order[],
    mode: ImportMergeMode,
    targetYear: number,
    targetQuarter: Trimestre
  ) => void;
  onOpenNewPeriodModal: () => void;
  onGenerateNewPeriod?: (
    newYear: number,
    newQuarter: Trimestre,
    ordersToRollover: Order[]
  ) => void;
  canUndo?: boolean;
  onUndo?: () => void;
  openImportTrigger?: number;
  newOrderResetTrigger?: number;
}

export const OrdersTab: React.FC<OrdersTabProps> = ({
  orders,
  trashedOrders = [],
  currentYear,
  currentQuarter,
  onSelectYear,
  onSelectQuarter,
  onUpdateOrder,
  onDeleteOrder,
  onDeleteMultipleOrders,
  onRestoreOrders,
  onPermanentDeleteOrders,
  onEmptyAllOrders,
  onEditOrder,
  onOpenSendEmail,
  onOpenDetailModal,
  onImportOrders,
  onOpenNewPeriodModal,
  onGenerateNewPeriod,
  canUndo = false,
  onUndo,
  openImportTrigger = 0,
  newOrderResetTrigger = 0,
}) => {
  const [confirmEmptyDb, setConfirmEmptyDb] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [materialFilter, setMaterialFilter] = useState<'all' | 'lavorabili' | 'mancante' | 'completo'>('all');
  const [rowStatusFilter, setRowStatusFilter] = useState<'all' | 'incorso' | 'completati' | 'inlavorazione' | 'in_attesa' | 'annullati'>('all');

  // Excel-style Header Column Filters
  const [colLavorabileFilter, setColLavorabileFilter] = useState<'all' | 'si' | 'no'>('all');
  const [colScadenzeFilter, setColScadenzeFilter] = useState<'all' | 'acquistato_si' | 'acquistato_no' | 'completato_si' | 'completato_no'>('all');
  const [colStepPrecFilter, setColStepPrecFilter] = useState<'all' | 'si' | 'no'>('all');
  const [colReportFilter, setColReportFilter] = useState<'all' | 'inserito' | 'mancante'>('all');
  const [colFatturaFilter, setColFatturaFilter] = useState<'all' | 'fatturato' | 'da_fatturare' | 'con_arretrati'>('all');
  const [colFinitoFilter, setColFinitoFilter] = useState<'all' | 'si' | 'no'>('all');
  const [colGestionaleFilter, setColGestionaleFilter] = useState<string>('all');

  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  useEffect(() => {
    if (openImportTrigger > 0) {
      setIsImportModalOpen(true);
    }
  }, [openImportTrigger]);

  useEffect(() => {
    if (newOrderResetTrigger > 0) {
      setSearchTerm('');
      setMaterialFilter('all');
      setRowStatusFilter('all');
      setColLavorabileFilter('all');
      setColScadenzeFilter('all');
      setColStepPrecFilter('all');
      setColReportFilter('all');
      setColFatturaFilter('all');
      setColFinitoFilter('all');
      setColGestionaleFilter('all');
    }
  }, [newOrderResetTrigger]);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [accessToast, setAccessToast] = useState<{
    comune: string;
    tipo: 'MEF' | 'SPID';
    spidProvider?: string;
    username: string;
    password: string;
    autoCopied: 'both' | 'user' | 'pass' | 'none';
  } | null>(null);

  // Inline editing state for Note
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [customNoteText, setCustomNoteText] = useState('');

  // Inline editing state for Credenziali
  const [editingCredId, setEditingCredId] = useState<string | null>(null);
  const [editCredData, setEditCredData] = useState<{
    tipo: 'MEF' | 'SPID';
    nomeUtente: string;
    password: string;
    spidProvider: SpidProvider;
  }>({
    tipo: 'MEF',
    nomeUtente: '',
    password: '',
    spidProvider: 'Poste Italiane',
  });

  // Inline editing state for Ente & Servizi
  const [editingEnteId, setEditingEnteId] = useState<string | null>(null);
  const [editEnteData, setEditEnteData] = useState<{
    nomeComune: string;
    anniAllineare: string;
    anniScadenze: string;
  }>({
    nomeComune: '',
    anniAllineare: '',
    anniScadenze: '',
  });

  // Inline quick-add/edit for Spot Services (altriServizi)
  const [addingSpotId, setAddingSpotId] = useState<string | null>(null);
  const [newSpotNome, setNewSpotNome] = useState('');
  const [newSpotValore, setNewSpotValore] = useState('');
  const [editingSpotTarget, setEditingSpotTarget] = useState<{ orderId: string; index: number } | null>(null);
  const [editSpotData, setEditSpotData] = useState<{ nome: string; valore: string }>({ nome: '', valore: '' });

  // Drag & Drop reordering state for Referenti, Emails, Telefoni
  const [dragItem, setDragItem] = useState<{
    orderId: string;
    type: 'referenti' | 'emails' | 'telefoni';
    index: number;
  } | null>(null);

  // Inline quick-add/edit for Email
  const [addingEmailId, setAddingEmailId] = useState<string | null>(null);
  const [newEmailText, setNewEmailText] = useState('');
  const [editingEmailTarget, setEditingEmailTarget] = useState<{ orderId: string; index: number } | null>(null);
  const [editEmailValue, setEditEmailValue] = useState('');

  // Inline quick-add/edit for Tel
  const [addingTelId, setAddingTelId] = useState<string | null>(null);
  const [newTelNumero, setNewTelNumero] = useState('');
  const [newTelIntestatario, setNewTelIntestatario] = useState('');
  const [editingTelTarget, setEditingTelTarget] = useState<{ orderId: string; index: number } | null>(null);
  const [editTelData, setEditTelData] = useState<{ numero: string; intestatario: string }>({ numero: '', intestatario: '' });

  // Inline quick-add/edit for Referenti
  const [addingRefId, setAddingRefId] = useState<string | null>(null);
  const [newRefNome, setNewRefNome] = useState('');
  const [newRefRuolo, setNewRefRuolo] = useState('');
  const [editingRefTarget, setEditingRefTarget] = useState<{ orderId: string; index: number } | null>(null);
  const [editRefData, setEditRefData] = useState<{ nome: string; ruolo: string }>({ nome: '', ruolo: '' });

  // Inline editing for Attivazione, Report, Fattura dates
  const [editingDateTarget, setEditingDateTarget] = useState<{
    orderId: string;
    field: 'dataOraAttivazione' | 'dataOraReport' | 'dataFattura';
  } | null>(null);
  const [editDateValue, setEditDateValue] = useState('');

  const [rolloverConfirm, setRolloverConfirm] = useState<{
    isOpen: boolean;
    type: 'quarter' | 'year';
    targetYear: number;
    targetQuarter: Trimestre;
    targetLabel: string;
    count: number;
    newCount: number;
    alreadyPresentCount: number;
  } | null>(null);

  // Archive dropdown state
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const archiveMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isArchiveOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (archiveMenuRef.current && !archiveMenuRef.current.contains(ev.target as Node)) {
        setIsArchiveOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setIsArchiveOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isArchiveOpen]);

  // Multi-selection & Deletion confirmation state
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { mode: 'single'; orderId: string; label: string }
    | { mode: 'selected'; orderIds: string[] }
    | null
  >(null);

  // Cestino (Trash Bin) state
  const [isTrashModalOpen, setIsTrashModalOpen] = useState(false);
  const [trashSearchTerm, setTrashSearchTerm] = useState('');
  const [selectedTrashIds, setSelectedTrashIds] = useState<Set<string>>(new Set());
  const [confirmPermanentIds, setConfirmPermanentIds] = useState<string[] | null>(null);

  useEffect(() => {
    setSelectedOrderIds(new Set());
  }, [currentYear, currentQuarter]);

  useEffect(() => {
    const validIds = new Set(trashedOrders.map((o) => o.id));
    setSelectedTrashIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(Array.from(prev).filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [trashedOrders]);

  const handleExecuteAccedi = async (order: Order, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const username = order.credenziali?.nomeUtente || '';
    const password = order.credenziali?.password || '';
    let autoCopied: 'both' | 'user' | 'pass' | 'none' = 'none';

    // Copia sequenziale per Ditto: prima Password, attendi 140ms, poi Username (in cima agli appunti per Ctrl+V)
    if (username && password) {
      try {
        await navigator.clipboard.writeText(password);
        await new Promise((resolve) => setTimeout(resolve, 140));
        await navigator.clipboard.writeText(username);
        autoCopied = 'both';
        setCopiedField('toast-user');
        setTimeout(() => setCopiedField((prev) => (prev === 'toast-user' ? null : prev)), 2500);
      } catch {
        // Fallback se il browser blocca la scrittura clipboard
        navigator.clipboard.writeText(username).catch(() => {});
        autoCopied = 'user';
      }
    } else if (username) {
      try {
        await navigator.clipboard.writeText(username);
        autoCopied = 'user';
        setCopiedField('toast-user');
        setTimeout(() => setCopiedField((prev) => (prev === 'toast-user' ? null : prev)), 2500);
      } catch {
        // ignore
      }
    } else if (password) {
      try {
        await navigator.clipboard.writeText(password);
        autoCopied = 'pass';
        setCopiedField('toast-pass');
        setTimeout(() => setCopiedField((prev) => (prev === 'toast-pass' ? null : prev)), 2500);
      } catch {
        // ignore
      }
    }

    const isSpidLogin = order.credenziali?.tipo === 'SPID';
    const portalUrl = isSpidLogin
      ? SPID_MEF_LOGIN_URL
      : buildMefLoginUrl(username, password);

    // Open portal in new tab after clipboard sequence completes
    const a = document.createElement('a');
    a.href = portalUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    setAccessToast({
      comune: cleanComuneName(order.nomeComune),
      tipo: isSpidLogin ? 'SPID' : 'MEF',
      spidProvider: order.credenziali?.spidProvider,
      username,
      password,
      autoCopied,
    });
  };

  const handleCopyEmail = (email: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    navigator.clipboard.writeText(email);
    setCopiedEmail(email);
    setTimeout(() => {
      setCopiedEmail((prev) => (prev === email ? null : prev));
    }, 2000);
  };

  const handleCopyField = (text: string, key: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(key);
    setTimeout(() => {
      setCopiedField((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  // Current working year(s) (>= calendarYear) vs Previous years in Archivio (< calendarYear)
  const calendarYear = new Date().getFullYear();
  const orderYears = Array.from(new Set(orders.map((o) => o.annoCompetenza || calendarYear)));

  const workingYears = Array.from(
    new Set([
      calendarYear,
      ...orderYears.filter((y) => y >= calendarYear),
      ...(currentYear >= calendarYear ? [currentYear] : []),
    ])
  ).sort((a, b) => a - b);

  const archiveYears = Array.from(
    new Set([
      calendarYear - 1,
      calendarYear - 2,
      ...orderYears.filter((y) => y < calendarYear),
      ...(currentYear < calendarYear ? [currentYear] : []),
    ])
  )
    .filter((y) => y < calendarYear)
    .sort((a, b) => b - a);

  const yearOrderCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const o of orders) {
      const yr = o.annoCompetenza || calendarYear;
      map.set(yr, (map.get(yr) || 0) + 1);
    }
    return map;
  }, [orders, calendarYear]);

  // Filter orders by active Year and Quarter
  const currentPeriodOrders = orders.filter(
    (o) => (o.annoCompetenza || calendarYear) === currentYear && (o.trimestre || 'T1_APRILE') === currentQuarter
  );

  // Prune selected IDs that no longer exist in currentPeriodOrders
  useEffect(() => {
    setSelectedOrderIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(currentPeriodOrders.map((o) => o.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [currentPeriodOrders]);

  const togglePasswordVisibility = (id: string) => {
    setVisiblePasswords((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Helper to determine active row state
  const getOrderRowState = (order: Order): 'InCorso' | 'Completato' | 'InLavorazione' | 'InAttesaOrdine' | 'Annullato' => {
    if (order.rigaStato) return order.rigaStato;
    if (order.rigaCompletata) return 'Completato';
    if (order.rigaAnnullata) return 'Annullato';
    if (order.rigaInAttesaOrdine) return 'InAttesaOrdine';
    return 'InCorso';
  };

  // Toggle row state (Verde ✓ Completato, L In Lavorazione, Blu W In attesa ordine, Rosso ✕ Annullato)
  const handleSetRowState = (order: Order, targetState: 'Completato' | 'InLavorazione' | 'InAttesaOrdine' | 'Annullato') => {
    const currentState = getOrderRowState(order);
    const nextState = currentState === targetState ? 'InCorso' : targetState;
    const nextFinito: StatoSemplice =
      nextState === 'Completato'
        ? 'Sì'
        : currentState === 'Completato'
        ? 'No'
        : order.finito;

    const updated: Order = {
      ...order,
      rigaStato: nextState,
      rigaCompletata: nextState === 'Completato',
      rigaAnnullata: nextState === 'Annullato',
      rigaInAttesaOrdine: nextState === 'InAttesaOrdine',
      finito: nextFinito,
      stato:
        nextState === 'Completato'
          ? 'Completato'
          : nextState === 'InLavorazione'
          ? 'In lavorazione'
          : nextState === 'InAttesaOrdine'
          ? 'In attesa ordine'
          : nextState === 'Annullato'
          ? 'Annullato'
          : order.dataOraAttivazione?.trim()
          ? 'Servizio attivo'
          : 'In attesa materiale',
    };
    onUpdateOrder(updated);
  };

  // Inline editing state for Gestionale without opening modal
  const [editingGestionaleId, setEditingGestionaleId] = useState<string | null>(null);
  const [customGestionaleText, setCustomGestionaleText] = useState('');

  // Quick update for Gestionale directly from the table
  const handleUpdateGestionale = (order: Order, val: string) => {
    onUpdateOrder({
      ...order,
      gestionale: val.trim() || undefined,
    });
    setEditingGestionaleId(null);
    setCustomGestionaleText('');
  };

  // Quick set Fatturazione to today
  const handleSetFatturazioneNow = (order: Order) => {
    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    onUpdateOrder({
      ...order,
      dataFattura: dStr,
    });
  };

  // Handler for Fattura Arretrati
  const handleFatturaArretrati = (order: Order) => {
    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    onUpdateOrder({
      ...order,
      dataFattura: dStr,
      arretratiFatturati: true,
    });
  };

  const handleToggleArretratiFatturati = (order: Order) => {
    onUpdateOrder({
      ...order,
      arretratiFatturati: !order.arretratiFatturati,
    });
  };

  // Handler for saving Note inline
  const handleSaveNote = (order: Order, text: string) => {
    onUpdateOrder({
      ...order,
      note: text.trim() || undefined,
    });
    setEditingNoteId(null);
    setCustomNoteText('');
  };

  // Handler for saving Credenziali inline
  const handleStartEditCred = (order: Order) => {
    setEditingCredId(order.id);
    setEditCredData({
      tipo: order.credenziali?.tipo === 'SPID' ? 'SPID' : 'MEF',
      nomeUtente: order.credenziali?.nomeUtente || '',
      password: order.credenziali?.password || '',
      spidProvider: order.credenziali?.spidProvider || 'Poste Italiane',
    });
  };

  const handleSaveCred = (order: Order) => {
    onUpdateOrder({
      ...order,
      credenziali: {
        tipo: editCredData.tipo,
        nomeUtente: editCredData.nomeUtente.trim(),
        password: editCredData.password.trim(),
        spidProvider: editCredData.tipo === 'SPID' ? editCredData.spidProvider : undefined,
      },
    });
    setEditingCredId(null);
  };

  // Handler for saving Ente & Servizi inline
  const handleStartEditEnte = (order: Order) => {
    setEditingEnteId(order.id);
    setEditEnteData({
      nomeComune: cleanComuneName(order.nomeComune),
      anniAllineare: order.anniAllineare || '',
      anniScadenze: order.anniScadenze || '',
    });
  };

  const handleSaveEnte = (order: Order) => {
    const cleanName = cleanComuneName(editEnteData.nomeComune);
    if (!cleanName) return;
    const nextAnniAll = editEnteData.anniAllineare.trim() || '-';
    const nextAnniScad = editEnteData.anniScadenze.trim() || 'Non acquistato';
    const nextScadPurchased = isServiceValuePurchased(nextAnniScad);
    onUpdateOrder({
      ...order,
      nomeComune: cleanName,
      anniAllineare: nextAnniAll,
      anniScadenze: nextAnniScad,
      servizioScadenze: {
        acquistato: nextScadPurchased ? 'Sì' : 'No',
        completato: nextScadPurchased ? order.servizioScadenze?.completato || 'No' : 'No',
      },
    });
    setEditingEnteId(null);
  };

  // Handlers for adding/removing Email inline
  const handleAddEmailInline = (order: Order, email: string) => {
    const clean = email.trim();
    if (!clean) return;
    const current = order.emails ? [...order.emails] : [];
    if (!current.includes(clean)) {
      current.push(clean);
    }
    onUpdateOrder({ ...order, emails: current });
    setAddingEmailId(null);
    setNewEmailText('');
  };

  const handleRemoveEmailInline = (order: Order, index: number) => {
    const current = order.emails ? [...order.emails] : [];
    current.splice(index, 1);
    onUpdateOrder({ ...order, emails: current });
  };

  // Handlers for adding/removing Tel inline
  const handleAddTelInline = (order: Order, num: string, intestatario: string) => {
    const cleanNum = num.trim();
    if (!cleanNum) return;
    const current = order.telefoni ? [...order.telefoni] : [];
    current.push({
      id: Date.now().toString(),
      numero: cleanNum,
      intestatario: intestatario.trim() || undefined,
    });
    onUpdateOrder({ ...order, telefoni: current });
    setAddingTelId(null);
    setNewTelNumero('');
    setNewTelIntestatario('');
  };

  const handleRemoveTelInline = (order: Order, index: number) => {
    const current = order.telefoni ? [...order.telefoni] : [];
    current.splice(index, 1);
    onUpdateOrder({ ...order, telefoni: current });
  };

  // Handlers for editing existing Email & Tel inline
  const handleSaveEditEmailInline = (order: Order, index: number) => {
    const clean = editEmailValue.trim();
    if (!clean) return;
    const current = order.emails ? [...order.emails] : [];
    current[index] = clean;
    onUpdateOrder({ ...order, emails: current });
    setEditingEmailTarget(null);
    setEditEmailValue('');
  };

  const handleSaveEditTelInline = (order: Order, index: number) => {
    const cleanNum = editTelData.numero.trim();
    if (!cleanNum) return;
    const current = order.telefoni ? [...order.telefoni] : [];
    current[index] = {
      ...current[index],
      numero: cleanNum,
      intestatario: editTelData.intestatario.trim() || undefined,
    };
    onUpdateOrder({ ...order, telefoni: current });
    setEditingTelTarget(null);
  };

  // Handlers for Referenti inline
  const handleAddRefInline = (order: Order) => {
    const cleanNome = newRefNome.trim();
    if (!cleanNome) return;
    const current = order.referenti ? [...order.referenti] : [];
    current.push({
      id: `REF_${Date.now()}`,
      nome: cleanNome,
      ruolo: newRefRuolo.trim() || undefined,
    });
    onUpdateOrder({ ...order, referenti: current });
    setAddingRefId(null);
    setNewRefNome('');
    setNewRefRuolo('');
  };

  const handleSaveEditRefInline = (order: Order, index: number) => {
    const cleanNome = editRefData.nome.trim();
    if (!cleanNome) return;
    const current = order.referenti ? [...order.referenti] : [];
    current[index] = {
      ...current[index],
      nome: cleanNome,
      ruolo: editRefData.ruolo.trim() || undefined,
    };
    onUpdateOrder({ ...order, referenti: current });
    setEditingRefTarget(null);
  };

  const handleRemoveRefInline = (order: Order, index: number) => {
    const current = order.referenti ? [...order.referenti] : [];
    current.splice(index, 1);
    onUpdateOrder({ ...order, referenti: current });
  };

  // Handlers for Spot Services inline (altriServizi)
  const handleAddSpotInline = (order: Order) => {
    const cleanNome = newSpotNome.trim();
    if (!cleanNome) return;
    const current = order.altriServizi ? [...order.altriServizi] : [];
    current.push({
      id: `SPOT_${Date.now()}`,
      nome: cleanNome,
      valore: newSpotValore.trim() || undefined,
    });
    onUpdateOrder({ ...order, altriServizi: current });
    setAddingSpotId(null);
    setNewSpotNome('');
    setNewSpotValore('');
  };

  const handleSaveEditSpotInline = (order: Order, index: number) => {
    const cleanNome = editSpotData.nome.trim();
    if (!cleanNome) return;
    const current = order.altriServizi ? [...order.altriServizi] : [];
    current[index] = {
      ...current[index],
      nome: cleanNome,
      valore: editSpotData.valore.trim() || undefined,
    };
    onUpdateOrder({ ...order, altriServizi: current });
    setEditingSpotTarget(null);
  };

  const handleRemoveSpotInline = (order: Order, index: number) => {
    const current = order.altriServizi ? [...order.altriServizi] : [];
    current.splice(index, 1);
    onUpdateOrder({ ...order, altriServizi: current });
  };

  // Drag & Drop Reorder helper for Referenti, Emails, Telefoni
  const handleReorderList = (
    order: Order,
    type: 'referenti' | 'emails' | 'telefoni',
    fromIndex: number,
    toIndex: number
  ) => {
    if (fromIndex === toIndex) return;
    if (type === 'referenti') {
      const list = [...(order.referenti || [])];
      const [moved] = list.splice(fromIndex, 1);
      if (moved) {
        list.splice(toIndex, 0, moved);
        onUpdateOrder({ ...order, referenti: list });
      }
    } else if (type === 'emails') {
      const list = [...(order.emails || [])];
      const [moved] = list.splice(fromIndex, 1);
      if (moved !== undefined) {
        list.splice(toIndex, 0, moved);
        onUpdateOrder({ ...order, emails: list });
      }
    } else if (type === 'telefoni') {
      const list = [...(order.telefoni || [])];
      const [moved] = list.splice(fromIndex, 1);
      if (moved) {
        list.splice(toIndex, 0, moved);
        onUpdateOrder({ ...order, telefoni: list });
      }
    }
  };

  // Handler for saving inline date edits (Attivazione, Report, Fatturazione)
  const handleSaveInlineDate = (
    order: Order,
    field: 'dataOraAttivazione' | 'dataOraReport' | 'dataFattura'
  ) => {
    const val = editDateValue.trim();
    onUpdateOrder({
      ...order,
      [field]: val || undefined,
    });
    setEditingDateTarget(null);
    setEditDateValue('');
  };

  // Inline update for Material items
  const handleUpdateMaterialItem = (
    order: Order,
    field: 'nonPagate' | 'flusso003' | 'passwordRicevuta' | 'exportRicevuto',
    val: string
  ) => {
    const updatedMaterial = {
      ...order.materiale,
      [field]: val,
    };

    if (field === 'exportRicevuto') {
      if (val === 'In elaborazione') {
        const wasAlreadyInElab = order.materiale?.exportRicevuto === 'In elaborazione';
        updatedMaterial.exportData =
          wasAlreadyInElab && order.materiale?.exportData
            ? order.materiale.exportData
            : new Date().toLocaleDateString('it-IT');
      } else {
        updatedMaterial.exportData = undefined;
      }
    }

    const updated: Order = {
      ...order,
      materiale: updatedMaterial,
    };
    onUpdateOrder(updated);
  };

  // Inline update for Servizio Scadenze (Acquistato / Completato)
  const handleUpdateScadenzeItem = (
    order: Order,
    field: 'acquistato' | 'completato',
    val: 'Sì' | 'No'
  ) => {
    const currentlyPurchased = isScadenzeAcquistato(order);
    const nextAcquistato: 'Sì' | 'No' = field === 'acquistato' ? val : currentlyPurchased ? 'Sì' : 'No';
    const nextCompletato: 'Sì' | 'No' =
      field === 'completato'
        ? val
        : nextAcquistato === 'No'
        ? 'No'
        : order.servizioScadenze?.completato || 'No';

    let nextAnniScadenze = order.anniScadenze;
    if (field === 'acquistato') {
      if (val === 'No') {
        nextAnniScadenze = 'Non acquistato';
      } else if (!isServiceValuePurchased(order.anniScadenze)) {
        nextAnniScadenze = isAllineamentoAcquistato(order)
          ? order.anniAllineare
          : String(order.annoCompetenza || currentYear);
      }
    }

    const updated: Order = {
      ...order,
      anniScadenze: nextAnniScadenze,
      servizioScadenze: {
        acquistato: nextAcquistato,
        completato: nextCompletato,
      },
    };
    onUpdateOrder(updated);
  };

  // Inline update for Fatto Step Precedente
  const handleUpdateStepPrecedente = (order: Order, val: StatoSemplice) => {
    onUpdateOrder({
      ...order,
      fattoStepPrecedente: val,
    });
  };

  // Inline update for Finito
  const handleUpdateFinito = (order: Order, val: StatoSemplice) => {
    const isDone = val === 'Sì';
    const currentState = getOrderRowState(order);
    const nextState = isDone
      ? 'Completato'
      : currentState === 'Completato'
      ? 'InCorso'
      : currentState;
    onUpdateOrder({
      ...order,
      finito: val,
      rigaStato: nextState,
      rigaCompletata: nextState === 'Completato',
      rigaAnnullata: nextState === 'Annullato',
      rigaInAttesaOrdine: nextState === 'InAttesaOrdine',
      stato:
        nextState === 'Completato'
          ? 'Completato'
          : currentState === 'Completato'
          ? order.dataOraAttivazione?.trim()
            ? 'Servizio attivo'
            : 'In attesa materiale'
          : order.stato,
    });
  };

  // Set activation now
  const handleSetAttivazioneNow = (order: Order) => {
    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    const tStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    onUpdateOrder({
      ...order,
      dataOraAttivazione: `${dStr} ${tStr}`,
    });
  };

  // Set report now (relevant for T4_GENNAIO)
  const handleSetReportNow = (order: Order) => {
    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    const tStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    onUpdateOrder({
      ...order,
      dataOraReport: `${dStr} ${tStr}`,
    });
  };

  const availableGestionali = Array.from(
    new Set(currentPeriodOrders.map((o) => o.gestionale).filter(Boolean) as string[])
  ).sort((a, b) => a.localeCompare(b, 'it'));

  const { usedGestionaliAll, standardOnlyGestionali } = useMemo(() => {
    const seen = new Map<string, string>();
    orders.forEach((o) => {
      const g = (o.gestionale || '').trim();
      if (!g) return;
      const key = g.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, g);
      }
    });
    const used = Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'it'));
    const std = COMMON_GESTIONALI.filter((g) => !seen.has(g.toLowerCase()));
    return { usedGestionaliAll: used, standardOnlyGestionali: std };
  }, [orders]);

  const hasActiveColFilters =
    colLavorabileFilter !== 'all' ||
    colScadenzeFilter !== 'all' ||
    colStepPrecFilter !== 'all' ||
    colReportFilter !== 'all' ||
    colFatturaFilter !== 'all' ||
    colFinitoFilter !== 'all' ||
    colGestionaleFilter !== 'all';

  const hasAnyActiveFilter =
    Boolean(searchTerm.trim()) ||
    materialFilter !== 'all' ||
    rowStatusFilter !== 'all' ||
    hasActiveColFilters;

  const resetColFilters = () => {
    setColLavorabileFilter('all');
    setColScadenzeFilter('all');
    setColStepPrecFilter('all');
    setColReportFilter('all');
    setColFatturaFilter('all');
    setColFinitoFilter('all');
    setColGestionaleFilter('all');
  };

  // Search, filter, and ALPHABETICAL SORTING (strictly enforced as requested)
  const filteredAndSortedOrders = useMemo(() => currentPeriodOrders
    .filter((o) => {
      const term = searchTerm.toLowerCase();
      const cleanName = cleanComuneName(o.nomeComune).toLowerCase();
      const allEmails = o.emails?.join(' ').toLowerCase() || '';
      const allTels = o.telefoni?.map((t) => `${t.numero} ${t.intestatario || ''}`).join(' ').toLowerCase() || '';
      const allRefs = o.referenti?.map((r) => r.nome.toLowerCase()).join(' ') || '';
      const allSpots = [
        ...(o.altriServizi?.map((s) => `${s.nome} ${s.valore || ''}`) || []),
        o.costiServizi?.altriServiziNome || '',
      ]
        .join(' ')
        .toLowerCase();
      const gest = (o.gestionale || '').toLowerCase();

      const matchSearch =
        cleanName.includes(term) ||
        allEmails.includes(term) ||
        allTels.includes(term) ||
        allRefs.includes(term) ||
        allSpots.includes(term) ||
        gest.includes(term) ||
        (o.anniAllineare || '').toLowerCase().includes(term) ||
        (o.anniScadenze || '').toLowerCase().includes(term);

      const isMancante = isMaterialeMancante(o.materiale);
      const isLavorabile = isOrderLavorabile(o);
      const matchMaterial =
        materialFilter === 'all' ||
        (materialFilter === 'lavorabili' && isLavorabile) ||
        (materialFilter === 'mancante' && isMancante) ||
        (materialFilter === 'completo' && !isMancante);

      const oState = getOrderRowState(o);
      const matchRowStatus =
        rowStatusFilter === 'all' ||
        (rowStatusFilter === 'completati' && oState === 'Completato') ||
        (rowStatusFilter === 'inlavorazione' && oState === 'InLavorazione') ||
        (rowStatusFilter === 'in_attesa' && oState === 'InAttesaOrdine') ||
        (rowStatusFilter === 'annullati' && oState === 'Annullato') ||
        (rowStatusFilter === 'incorso' && oState === 'InCorso');

      // Excel-style column filters
      const matchColLavorabile =
        colLavorabileFilter === 'all' ||
        (colLavorabileFilter === 'si' && isLavorabile) ||
        (colLavorabileFilter === 'no' && !isLavorabile);

      const scadAcq = isScadenzeAcquistato(o) ? 'Sì' : 'No';
      const scadComp = o.servizioScadenze?.completato || 'No';
      const matchColScadenze =
        colScadenzeFilter === 'all' ||
        (colScadenzeFilter === 'acquistato_si' && scadAcq === 'Sì') ||
        (colScadenzeFilter === 'acquistato_no' && scadAcq === 'No') ||
        (colScadenzeFilter === 'completato_si' && scadComp === 'Sì') ||
        (colScadenzeFilter === 'completato_no' && scadComp === 'No');

      const stepVal = o.fattoStepPrecedente || 'No';
      const matchColStepPrec =
        colStepPrecFilter === 'all' ||
        (colStepPrecFilter === 'si' && stepVal === 'Sì') ||
        (colStepPrecFilter === 'no' && stepVal === 'No');

      const hasReport = Boolean(o.dataOraReport && o.dataOraReport.trim() !== '');
      const matchColReport =
        colReportFilter === 'all' ||
        (colReportFilter === 'inserito' && hasReport) ||
        (colReportFilter === 'mancante' && !hasReport);

      const isBilled = Boolean(o.dataFattura && o.dataFattura.trim() !== '') || Boolean(o.arretratiFatturati);
      const hasArr = calcolaArretratiOrdine(o, currentYear).haArretrati;
      const matchColFattura =
        colFatturaFilter === 'all' ||
        (colFatturaFilter === 'fatturato' && isBilled) ||
        (colFatturaFilter === 'da_fatturare' && !isBilled) ||
        (colFatturaFilter === 'con_arretrati' && hasArr);

      const isFinito = o.finito === 'Sì';
      const matchColFinito =
        colFinitoFilter === 'all' ||
        (colFinitoFilter === 'si' && isFinito) ||
        (colFinitoFilter === 'no' && !isFinito);

      const matchColGestionale =
        colGestionaleFilter === 'all' ||
        (colGestionaleFilter === '__NONE__' && !o.gestionale) ||
        o.gestionale === colGestionaleFilter;

      return (
        matchSearch &&
        matchMaterial &&
        matchRowStatus &&
        matchColLavorabile &&
        matchColScadenze &&
        matchColStepPrec &&
        matchColReport &&
        matchColFattura &&
        matchColFinito &&
        matchColGestionale
      );
    })
    .sort((a, b) => {
      // Alphabetical sorting by clean name (e.g. Cernusco, Desio, Legnano, Rho, Sesto)
      const nameA = cleanComuneName(a.nomeComune);
      const nameB = cleanComuneName(b.nomeComune);
      return nameA.localeCompare(nameB, 'it', { sensitivity: 'base' });
    }), [
    currentPeriodOrders,
    searchTerm,
    materialFilter,
    rowStatusFilter,
    colLavorabileFilter,
    colScadenzeFilter,
    colStepPrecFilter,
    colReportFilter,
    colFatturaFilter,
    colFinitoFilter,
    colGestionaleFilter,
    currentYear,
  ]);

  const resetAllFilters = () => {
    setSearchTerm('');
    setMaterialFilter('all');
    setRowStatusFilter('all');
    resetColFilters();
  };

  // Multi-select & delete handlers
  const visibleOrderIds = filteredAndSortedOrders.map((o) => o.id);
  const selectedVisibleCount = visibleOrderIds.filter((id) => selectedOrderIds.has(id)).length;
  const allVisibleSelected =
    visibleOrderIds.length > 0 && selectedVisibleCount === visibleOrderIds.length;
  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < visibleOrderIds.length;

  const toggleSelectOrder = (orderId: string) => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleOrderIds.forEach((id) => next.delete(id));
      } else {
        visibleOrderIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleExecuteDeleteConfirm = () => {
    if (!deleteConfirm) return;
    if (deleteConfirm.mode === 'single') {
      onDeleteOrder(deleteConfirm.orderId);
      setSelectedOrderIds((prev) => {
        if (!prev.has(deleteConfirm.orderId)) return prev;
        const next = new Set(prev);
        next.delete(deleteConfirm.orderId);
        return next;
      });
    } else {
      const ids = deleteConfirm.orderIds;
      if (onDeleteMultipleOrders) {
        onDeleteMultipleOrders(ids);
      } else {
        ids.forEach((id) => onDeleteOrder(id));
      }
      setSelectedOrderIds(new Set());
    }
    setDeleteConfirm(null);
  };

  const filteredTrashedOrders = useMemo(() => {
    const q = trashSearchTerm.trim().toLowerCase();
    if (!q) return trashedOrders;
    return trashedOrders.filter((o) => {
      const name = cleanComuneName(o.nomeComune).toLowerCase();
      const yr = String(o.annoCompetenza || '');
      const gest = (o.gestionale || '').toLowerCase();
      const anni = (o.anniAllineare || '').toLowerCase();
      return name.includes(q) || yr.includes(q) || gest.includes(q) || anni.includes(q);
    });
  }, [trashedOrders, trashSearchTerm]);

  const [exportingXlsx, setExportingXlsx] = useState(false);

  const handleExportXLSX = async () => {
    setExportingXlsx(true);
    try {
      await exportOrdersAsColoredXLSX(
        filteredAndSortedOrders,
        `Foglio_${currentYear}_${currentQuarter}_${new Date().toISOString().split('T')[0]}.xlsx`,
        currentYear,
        { sheetName: `${currentQuarter.slice(0, 2)}_${currentYear}` }
      );
    } finally {
      setExportingXlsx(false);
    }
  };

  const handleExportYearMultiTabXLSX = async () => {
    setExportingXlsx(true);
    try {
      const yearOrders = orders.filter((o) => (o.annoCompetenza || currentYear) === currentYear);
      await exportOrdersAsColoredXLSX(
        yearOrders,
        `Foglio_${currentYear}_Tutti_Trimestri_${new Date().toISOString().split('T')[0]}.xlsx`,
        currentYear,
        { multiTabByQuarter: true }
      );
    } finally {
      setExportingXlsx(false);
    }
  };

  // Stats
  const totalInPeriod = currentPeriodOrders.length;
  const lavorabiliCount = currentPeriodOrders.filter((o) => isOrderLavorabile(o)).length;
  const missingInPeriod = currentPeriodOrders.filter((o) => isMaterialeMancante(o.materiale)).length;
  const completedRows = currentPeriodOrders.filter((o) => getOrderRowState(o) === 'Completato').length;
  const inLavorazioneRows = currentPeriodOrders.filter((o) => getOrderRowState(o) === 'InLavorazione').length;
  const inAttesaRows = currentPeriodOrders.filter((o) => getOrderRowState(o) === 'InAttesaOrdine').length;
  const cancelledRows = currentPeriodOrders.filter((o) => getOrderRowState(o) === 'Annullato').length;

  const isQuartoTrimestre = currentQuarter === 'T4_GENNAIO';
  const isOltrePrimoTrimestre = currentQuarter !== 'T1_APRILE';

  const countRolloverImpact = (sourceList: Order[], tYear: number, tQuarter: Trimestre) => {
    const existingTargetNames = new Set(
      orders
        .filter((o) => o.annoCompetenza === tYear && o.trimestre === tQuarter)
        .map((o) => cleanComuneName(o.nomeComune).toLowerCase())
    );
    const seen = new Set<string>();
    let newCount = 0;
    let alreadyPresentCount = 0;
    for (const o of sourceList) {
      const name = cleanComuneName(o.nomeComune).toLowerCase();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      if (existingTargetNames.has(name)) alreadyPresentCount++;
      else newCount++;
    }
    return { newCount, alreadyPresentCount };
  };

  const handleInitiateQuarterRollover = () => {
    let nextQuarter: Trimestre = 'T2_LUGLIO';
    let nextYear = currentYear;
    let label = `2° Trimestre (al 30/06/${currentYear})`;
    if (currentQuarter === 'T1_APRILE') {
      nextQuarter = 'T2_LUGLIO';
      label = `2° Trimestre (al 30/06/${currentYear})`;
    } else if (currentQuarter === 'T2_LUGLIO') {
      nextQuarter = 'T3_OTTOBRE';
      label = `3° Trimestre (al 30/09/${currentYear})`;
    } else if (currentQuarter === 'T3_OTTOBRE') {
      nextQuarter = 'T4_GENNAIO';
      label = `4° Trimestre (al 31/12/${currentYear})`;
    } else {
      nextQuarter = 'T1_APRILE';
      nextYear = currentYear + 1;
      label = `1° Trimestre (al 31/03/${nextYear})`;
    }

    const eligibleQuarterOrders = currentPeriodOrders.filter((o) =>
      shouldOrderRollOver(o, nextYear, nextQuarter, currentYear, orders)
    );
    const impact = countRolloverImpact(eligibleQuarterOrders, nextYear, nextQuarter);
    setRolloverConfirm({
      isOpen: true,
      type: 'quarter',
      targetYear: nextYear,
      targetQuarter: nextQuarter,
      targetLabel: label,
      count: eligibleQuarterOrders.length,
      newCount: impact.newCount,
      alreadyPresentCount: impact.alreadyPresentCount,
    });
  };

  const handleInitiateYearRollover = () => {
    const nextYear = currentYear + 1;
    const eligibleOrders = currentPeriodOrders.filter((o) =>
      shouldOrderRollOver(o, nextYear, 'T1_APRILE', currentYear, orders)
    );

    const impact = countRolloverImpact(eligibleOrders, nextYear, 'T1_APRILE');
    setRolloverConfirm({
      isOpen: true,
      type: 'year',
      targetYear: nextYear,
      targetQuarter: 'T1_APRILE',
      targetLabel: `Anno ${nextYear} - 1° Trimestre (al 31/03/${nextYear})`,
      count: eligibleOrders.length,
      newCount: impact.newCount,
      alreadyPresentCount: impact.alreadyPresentCount,
    });
  };

  const handleExecuteRollover = () => {
    if (!rolloverConfirm || !onGenerateNewPeriod) return;
    const ordersToPass = currentPeriodOrders.length > 0 ? currentPeriodOrders : orders;
    onGenerateNewPeriod(rolloverConfirm.targetYear, rolloverConfirm.targetQuarter, ordersToPass);
    setRolloverConfirm(null);
  };

  return (
    <div className="space-y-4">
      {/* Pinned Top Controls (Period, Filter Counters, Search & Actions) */}
      <div className="lg:sticky lg:top-[106px] z-20 bg-slate-50/95 backdrop-blur-sm pb-2 pt-0.5 -mx-1 px-1 space-y-2.5 border-b border-slate-200/70">
      {/* Year & Quarter Selector Strip - Fluent Windows 11 Design */}
      <div className="bg-white/95 backdrop-blur-md p-3 rounded-xl border border-slate-200/90 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Period controls */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Anno Esercizio:
            </span>
            {/* Anno corrente di lavorazione (+ eventuali anni futuri) */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              {workingYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => onSelectYear(yr)}
                  className={`px-3 py-1 text-xs font-bold rounded-md transition cursor-pointer ${
                    currentYear === yr
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>

            {/* Archivio con tutti gli anni precedenti */}
            <div className="relative" ref={archiveMenuRef}>
              <button
                type="button"
                onClick={() => setIsArchiveOpen((prev) => !prev)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition cursor-pointer ${
                  currentYear < calendarYear
                    ? 'bg-amber-50 border-amber-400 text-amber-900 shadow-2xs ring-1 ring-amber-400/30'
                    : 'bg-slate-100/90 border-slate-200 text-slate-700 hover:bg-slate-200/80 hover:text-slate-900'
                }`}
                title="Apri archivio degli anni precedenti"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>
                  {currentYear < calendarYear ? `Archivio: ${currentYear}` : 'Archivio'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    isArchiveOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isArchiveOpen && (
                <div className="absolute left-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-xl z-40 py-1.5 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Anni Precedenti
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium">
                      &lt; {calendarYear}
                    </span>
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1">
                    {archiveYears.map((yr) => {
                      const count = yearOrderCounts.get(yr) || 0;
                      const isActive = currentYear === yr;
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => {
                            onSelectYear(yr);
                            setIsArchiveOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition cursor-pointer ${
                            isActive
                              ? 'bg-amber-50 text-amber-900 font-bold'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="font-mono tabular-nums font-bold">{yr}</span>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                              count > 0
                                ? 'bg-slate-100 text-slate-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {count === 0 ? 'Vuoto' : `${count} ${count === 1 ? 'ente' : 'enti'}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <span className="text-slate-300 hidden sm:inline">|</span>

          {/* Trimestri */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg flex-wrap">
            {TRIMESTRI.map((tr) => (
              <button
                key={tr.id}
                onClick={() => onSelectQuarter(tr.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition whitespace-nowrap cursor-pointer ${
                  currentQuarter === tr.id
                    ? 'bg-white text-slate-900 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tr.nome} (al {tr.dataFotografia})
              </button>
            ))}
          </div>
        </div>

        {/* Generate Clean Sheet & Direct Rollover Actions */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            onClick={handleInitiateQuarterRollover}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition shadow-2xs cursor-pointer"
            title="Ribalta tutti i comuni nel prossimo trimestre con materiale pulito 'No' e date azzerate"
          >
            <span>⏩ Ribalta nel Prossimo Trimestre</span>
          </button>

          <button
            onClick={handleInitiateYearRollover}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 rounded-lg transition shadow-2xs cursor-pointer"
            title="Ribalta nel nuovo anno successivo avanzando automaticamente gli ordini pluriennali"
          >
            <span>🎆 Nuovo Anno ({currentYear + 1})</span>
          </button>

          <button
            onClick={onOpenNewPeriodModal}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer"
            title="Configura manualmente o personalizza il periodo di destinazione"
          >
            <Calendar className="w-3.5 h-3.5 text-slate-500" />
            <span>Altro Periodo...</span>
          </button>
        </div>
      </div>

      {/* Interactive Filter Counters ("Enti foglio", "Lavorabili", "Mat. Mancante", "Completati", ecc.) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
        {/* 1. Enti foglio (Tutti) */}
        <button
          type="button"
          onClick={() => {
            setMaterialFilter('all');
            setRowStatusFilter('all');
          }}
          className={`relative p-3 rounded-xl border text-center flex flex-col items-center justify-center transition cursor-pointer shadow-2xs ${
            materialFilter === 'all' && rowStatusFilter === 'all'
              ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-500/30'
              : 'bg-white border-slate-200/90 hover:border-blue-300 hover:bg-slate-50/80'
          }`}
          title="Clicca per mostrare TUTTI gli enti nel foglio"
        >
          {materialFilter === 'all' && rowStatusFilter === 'all' && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-blue-600"></span>
          )}
          <div className="text-[11px] text-slate-600 font-semibold text-center">
            Enti Foglio
          </div>
          <div className="text-xl font-bold text-slate-900 mt-0.5 font-mono tabular-nums text-center">
            {totalInPeriod}
          </div>
        </button>

        {/* 1b. Lavorabili (Materiale pronto per essere lavorato) */}
        <button
          type="button"
          onClick={() => {
            setMaterialFilter('lavorabili');
            setRowStatusFilter('all');
          }}
          className={`relative p-3 rounded-xl border text-center flex flex-col items-center justify-center transition cursor-pointer shadow-2xs ${
            materialFilter === 'lavorabili'
              ? 'bg-emerald-50/90 border-emerald-500 ring-2 ring-emerald-500/30'
              : 'bg-white border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/40'
          }`}
          title="Clicca per mostrare SOLO gli enti LAVORABILI (materiale pronto e non completati/annullati)"
        >
          {materialFilter === 'lavorabili' && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-emerald-600"></span>
          )}
          <div className="text-[11px] text-emerald-900 font-bold text-center">
            Lavorabili
          </div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5 font-mono tabular-nums text-center">
            {lavorabiliCount}
          </div>
        </button>

        {/* 2. Materiale mancante */}
        <button
          type="button"
          onClick={() => {
            setMaterialFilter('mancante');
            setRowStatusFilter('all');
          }}
          className={`relative p-3 rounded-xl border text-center flex flex-col items-center justify-center transition cursor-pointer shadow-2xs ${
            materialFilter === 'mancante'
              ? 'bg-amber-50/90 border-amber-500 ring-2 ring-amber-500/30'
              : 'bg-white border-amber-200 hover:border-amber-400 hover:bg-amber-50/40'
          }`}
          title="Clicca per mostrare SOLO gli enti con MATERIALE MANCANTE"
        >
          {materialFilter === 'mancante' && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-amber-600"></span>
          )}
          <div className="text-[11px] text-amber-900 font-bold text-center">
            Mat. Mancante
          </div>
          <div className="text-xl font-bold text-amber-600 mt-0.5 font-mono tabular-nums text-center">
            {missingInPeriod}
          </div>
        </button>

        {/* 3. Completati */}
        <button
          type="button"
          onClick={() => {
            setRowStatusFilter('completati');
            setMaterialFilter('all');
          }}
          className={`relative p-3 rounded-xl border text-center flex flex-col items-center justify-center transition cursor-pointer shadow-2xs ${
            rowStatusFilter === 'completati'
              ? 'bg-emerald-50/90 border-emerald-500 ring-2 ring-emerald-500/30'
              : 'bg-white border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/40'
          }`}
          title="Clicca per mostrare SOLO gli enti COMPLETATI"
        >
          {rowStatusFilter === 'completati' && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-emerald-600"></span>
          )}
          <div className="text-[11px] text-emerald-900 font-bold text-center">
            Completati
          </div>
          <div className="text-xl font-bold text-emerald-600 mt-0.5 font-mono tabular-nums text-center">
            {completedRows}
          </div>
        </button>

        {/* 4. In Lavorazione */}
        <button
          type="button"
          onClick={() => {
            setRowStatusFilter('inlavorazione');
            setMaterialFilter('all');
          }}
          className={`relative p-3 rounded-xl border text-center flex flex-col items-center justify-center transition cursor-pointer shadow-2xs ${
            rowStatusFilter === 'inlavorazione'
              ? 'bg-emerald-50/90 border-emerald-600 ring-2 ring-emerald-600/30'
              : 'bg-white border-slate-200/90 hover:border-emerald-400 hover:bg-emerald-50/30'
          }`}
          title="Clicca per mostrare SOLO gli enti IN LAVORAZIONE"
        >
          {rowStatusFilter === 'inlavorazione' && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-emerald-600"></span>
          )}
          <div className="text-[11px] text-emerald-950 font-bold text-center">
            In Lavorazione
          </div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5 font-mono tabular-nums text-center">
            {inLavorazioneRows}
          </div>
        </button>

        {/* 5. In Attesa Ordine */}
        <button
          type="button"
          onClick={() => {
            setRowStatusFilter('in_attesa');
            setMaterialFilter('all');
          }}
          className={`relative p-3 rounded-xl border text-center flex flex-col items-center justify-center transition cursor-pointer shadow-2xs ${
            rowStatusFilter === 'in_attesa'
              ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-500/30'
              : 'bg-white border-blue-200 hover:border-blue-400 hover:bg-blue-50/40'
          }`}
          title="Clicca per mostrare SOLO gli enti IN ATTESA ORDINE"
        >
          {rowStatusFilter === 'in_attesa' && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-blue-600"></span>
          )}
          <div className="text-[11px] text-blue-900 font-bold text-center">
            In Attesa Ordine
          </div>
          <div className="text-xl font-bold text-blue-600 mt-0.5 font-mono tabular-nums text-center">
            {inAttesaRows}
          </div>
        </button>

        {/* 6. Annullati */}
        <button
          type="button"
          onClick={() => {
            setRowStatusFilter('annullati');
            setMaterialFilter('all');
          }}
          className={`relative p-3 rounded-xl border text-center flex flex-col items-center justify-center transition cursor-pointer shadow-2xs ${
            rowStatusFilter === 'annullati'
              ? 'bg-rose-50/90 border-rose-500 ring-2 ring-rose-500/30'
              : 'bg-white border-rose-200 hover:border-rose-400 hover:bg-rose-50/40'
          }`}
          title="Clicca per mostrare SOLO gli ordini ANNULLATI"
        >
          {rowStatusFilter === 'annullati' && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-rose-600"></span>
          )}
          <div className="text-[11px] text-rose-900 font-bold text-center">
            Annullati
          </div>
          <div className="text-xl font-bold text-rose-600 mt-0.5 font-mono tabular-nums text-center">
            {cancelledRows}
          </div>
        </button>
      </div>

      {/* Action Bar + 1-Click Saved Filter Presets */}
      <div className="bg-white p-2.5 rounded-xl border border-slate-200/90 shadow-2xs space-y-2">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Search + Active Column Filter Reset */}
          <div className="flex items-center gap-2 flex-1 flex-wrap">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Cerca ente (senza comune di), referente, tel, email, gestionale..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
              />
            </div>
            {hasAnyActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition cursor-pointer shrink-0"
                title="Rimuovi tutti i filtri attivi"
              >
                <X className="w-3.5 h-3.5" />
                <span>Pulisci filtri</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {canUndo && onUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition cursor-pointer"
                title="Annulla ultima modifica o azione massiva (Ctrl+Z)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Annulla (Ctrl+Z)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition cursor-pointer"
              title="Importa massivamente Comuni e dati da un file Excel (.xlsx, .xls, .csv)"
            >
              <Upload className="w-3.5 h-3.5 text-teal-600" />
              <span>Importa Excel</span>
            </button>

            <button
              onClick={handleExportXLSX}
              disabled={exportingXlsx}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition cursor-pointer disabled:opacity-50"
              title="Esporta il trimestre corrente in Excel (.xlsx) mantenendo tutti i colori originali delle righe e delle celle"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>{exportingXlsx ? 'Esportazione...' : 'Esporta Excel (.xlsx)'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportYearMultiTabXLSX}
              disabled={exportingXlsx}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition cursor-pointer disabled:opacity-50"
              title={`Esporta l'intero anno ${currentYear} in Excel (.xlsx) con Riepilogo e 1 foglio separato per ciascuno dei 4 trimestri`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
              <span>Esporta {currentYear} (4 Trimestri)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setConfirmPermanentIds(null);
                setTrashSearchTerm('');
                setSelectedTrashIds(new Set());
                setIsTrashModalOpen(true);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition cursor-pointer ${
                trashedOrders.length > 0
                  ? 'text-slate-800 bg-slate-100 border-slate-300 hover:bg-slate-200/80'
                  : 'text-slate-600 bg-slate-50 border-slate-200 hover:bg-slate-100'
              }`}
              title="Apri il Cestino per visualizzare, ripristinare o eliminare definitivamente le voci rimosse"
            >
              <Trash2 className="w-3.5 h-3.5 text-slate-600" />
              <span>Cestino</span>
              {trashedOrders.length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-600 text-white font-mono tabular-nums leading-none">
                  {trashedOrders.length}
                </span>
              )}
            </button>

            {onEmptyAllOrders && (orders.length > 0 || trashedOrders.length > 0) && (
              <button
                type="button"
                onClick={() => setConfirmEmptyDb((v) => !v)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition cursor-pointer"
                title="Svuota completamente tutti gli ordini (esempio o vecchi) dal database"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Svuota Database</span>
              </button>
            )}
          </div>
        </div>

        {confirmEmptyDb && onEmptyAllOrders && (
          <div className="pt-2.5 border-t border-rose-200/80 flex flex-wrap items-center justify-between gap-2 bg-rose-50/90 -mx-1 px-3 py-2.5 rounded-lg border border-rose-200">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-950">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                Vuoi svuotare definitivamente tutti gli ordini ({orders.length + trashedOrders.length} totali) e i log invio dal database per ripartire da zero?
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmEmptyDb(false)}
                className="px-3 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEmptyDb(false);
                  onEmptyAllOrders();
                }}
                className="px-3 py-1 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition cursor-pointer"
              >
                Conferma Svuota Database
              </button>
            </div>
          </div>
        )}

        {/* Multi-row selection action bar */}
        {selectedOrderIds.size > 0 && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-rose-50/70 -mx-1 px-3 py-2 rounded-lg border border-rose-200/80">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-950">
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-rose-600 text-white font-mono tabular-nums font-bold">
                {selectedOrderIds.size}
              </span>
              <span>
                {selectedOrderIds.size === 1
                  ? 'voce selezionata'
                  : 'voci selezionate'}
              </span>
              {!allVisibleSelected && filteredAndSortedOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedOrderIds(new Set(visibleOrderIds))}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline ml-2 cursor-pointer"
                >
                  Seleziona tutte le visibili ({filteredAndSortedOrders.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedOrderIds(new Set())}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline ml-2 cursor-pointer"
              >
                Deseleziona
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                setDeleteConfirm({
                  mode: 'selected',
                  orderIds: Array.from(selectedOrderIds),
                })
              }
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition shadow-xs cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Elimina selezionati ({selectedOrderIds.size})</span>
            </button>
          </div>
        )}
      </div>
      </div>

      {/* Main Full Gestionale Table - Windows 11 Modern Table Styling */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/95 border-b border-slate-200 text-slate-800 uppercase tracking-wider text-[11px] font-bold">
                <th className="py-2.5 px-2.5 w-9 text-center">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someVisibleSelected;
                    }}
                    onChange={toggleSelectAllVisible}
                    disabled={filteredAndSortedOrders.length === 0}
                    aria-label="Seleziona o deseleziona tutte le voci visibili"
                    title="Seleziona / deseleziona tutte le righe visibili"
                    className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:opacity-40"
                  />
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap text-center">Stato</th>
                <th className="py-2.5 px-3 min-w-[160px] text-center">Ente / Servizi</th>
                <th className="py-2.5 px-3 min-w-[130px] text-center">Servizio Scadenze</th>
                <th className="py-2.5 px-3 min-w-[140px] text-center">Credenziali Accesso</th>
                <th className="py-2.5 px-3 min-w-[140px] text-center">Referenti</th>
                <th className="py-2.5 px-3 min-w-[200px] text-center">Contatti (Email & Tel)</th>
                <th className="py-2.5 px-3 min-w-[240px] text-center">Materiale Inviato (4 Voci)</th>
                <th className="py-2.5 px-3 min-w-[125px] text-center">Data/Ora Attivazione</th>
                <th className="py-2.5 px-3 min-w-[100px] text-center">Fatto Step Prec.</th>
                <th className="py-2.5 px-3 min-w-[120px] text-center">Report</th>
                <th className="py-2.5 px-3 min-w-[130px] text-center">Fatturazione</th>
                <th className="py-2.5 px-3 min-w-[70px] text-center">Finito</th>
                <th className="py-2.5 px-3 min-w-[110px] text-center">Gestionale</th>
                <th className="py-2.5 px-3 min-w-[120px] text-center">Note</th>
                <th className="py-2.5 px-3 text-center">Azioni Outlook</th>
              </tr>

              {/* Excel-Style Header Filter Row */}
              <tr className="bg-slate-50/95 border-b border-slate-300 text-[10px]">
                <th className="py-1.5 px-2"></th>
                <th className="py-1.5 px-2 text-center font-medium text-slate-400">
                  <Filter className="w-3 h-3 mx-auto text-slate-400" />
                </th>
                <th className="py-1.5 px-2">
                  <select
                    value={colLavorabileFilter}
                    onChange={(e) => setColLavorabileFilter(e.target.value as any)}
                    className={`w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                      colLavorabileFilter !== 'all'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                    title="Filtra lavorabili (Excel)"
                  >
                    <option value="all">Lavorabili: Tutti</option>
                    <option value="si">Lavorabile: Sì</option>
                    <option value="no">Lavorabile: No</option>
                  </select>
                </th>
                <th className="py-1.5 px-2">
                  <select
                    value={colScadenzeFilter}
                    onChange={(e) => setColScadenzeFilter(e.target.value as any)}
                    className={`w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                      colScadenzeFilter !== 'all'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                    title="Filtra Servizio Scadenze"
                  >
                    <option value="all">Scad.: Tutti</option>
                    <option value="acquistato_si">Acquistato: Sì</option>
                    <option value="acquistato_no">Acquistato: No</option>
                    <option value="completato_si">Completato: Sì</option>
                    <option value="completato_no">Completato: No</option>
                  </select>
                </th>
                <th className="py-1.5 px-2"></th>
                <th className="py-1.5 px-2"></th>
                <th className="py-1.5 px-2"></th>
                <th className="py-1.5 px-2"></th>
                <th className="py-1.5 px-2"></th>
                <th className="py-1.5 px-2">
                  <select
                    value={colStepPrecFilter}
                    onChange={(e) => setColStepPrecFilter(e.target.value as any)}
                    className={`w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                      colStepPrecFilter !== 'all'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                    title="Filtra Fatto Step Precedente"
                  >
                    <option value="all">Step: Tutti</option>
                    <option value="si">Sì</option>
                    <option value="no">No</option>
                  </select>
                </th>
                <th className="py-1.5 px-2">
                  <select
                    value={colReportFilter}
                    onChange={(e) => setColReportFilter(e.target.value as any)}
                    className={`w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                      colReportFilter !== 'all'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                    title="Filtra Data Report"
                  >
                    <option value="all">Report: Tutti</option>
                    <option value="inserito">Inserito</option>
                    <option value="mancante">Mancante</option>
                  </select>
                </th>
                <th className="py-1.5 px-2">
                  <select
                    value={colFatturaFilter}
                    onChange={(e) => setColFatturaFilter(e.target.value as any)}
                    className={`w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                      colFatturaFilter !== 'all'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                    title="Filtra Fatturazione"
                  >
                    <option value="all">Fatt.: Tutti</option>
                    <option value="fatturato">Fatturato</option>
                    <option value="da_fatturare">Da fatturare</option>
                    <option value="con_arretrati">Con arretrati</option>
                  </select>
                </th>
                <th className="py-1.5 px-2">
                  <select
                    value={colFinitoFilter}
                    onChange={(e) => setColFinitoFilter(e.target.value as any)}
                    className={`w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                      colFinitoFilter !== 'all'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                    title="Filtra Finito"
                  >
                    <option value="all">Tutti</option>
                    <option value="si">Sì</option>
                    <option value="no">No</option>
                  </select>
                </th>
                <th className="py-1.5 px-2">
                  <select
                    value={colGestionaleFilter}
                    onChange={(e) => setColGestionaleFilter(e.target.value)}
                    className={`w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                      colGestionaleFilter !== 'all'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                    title="Filtra Gestionale"
                  >
                    <option value="all">Gest.: Tutti</option>
                    <option value="__NONE__">Non impostato</option>
                    {availableGestionali.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </th>
                <th className="py-1.5 px-2"></th>
                <th className="py-1.5 px-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredAndSortedOrders.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-12 text-center text-slate-400">
                    {currentPeriodOrders.length > 0 && hasAnyActiveFilter ? (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-slate-600">
                          Ci sono {currentPeriodOrders.length} enti in {currentYear} ({TRIMESTRI.find((t) => t.id === currentQuarter)?.nome}), ma sono nascosti dai filtri attivi.
                        </p>
                        <button
                          type="button"
                          onClick={resetAllFilters}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Mostra tutti gli enti (Pulisci filtri)</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm font-medium">Nessun ente trovato per l&apos;anno {currentYear} ({TRIMESTRI.find((t) => t.id === currentQuarter)?.nome})</p>
                        <p className="text-xs mt-1">Usa &quot;+ Nuovo Ordine&quot;, &quot;Altro Periodo...&quot; o &quot;Importa Excel&quot; per caricare le lavorazioni.</p>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                filteredAndSortedOrders.map((order) => {
                  const cleanName = cleanComuneName(order.nomeComune);
                  const isSpid = order.credenziali?.tipo === 'SPID';
                  const rowState = getOrderRowState(order);
                  const waitDays = getActivationWaitDays(order);
                  const stalledExportDays = getStalledExportDays(order);
                  const isSelected = selectedOrderIds.has(order.id);

                  // Row highlight styling: Green if completed, Blue if in attesa ordine, Red if cancelled, standard otherwise
                  let rowBgClass = 'hover:bg-slate-50/80';
                  if (rowState === 'Completato') {
                    rowBgClass = 'bg-emerald-50/90 text-emerald-950 border-l-4 border-l-emerald-600 hover:bg-emerald-100/70';
                  } else if (rowState === 'InAttesaOrdine') {
                    rowBgClass = 'bg-blue-50/90 text-blue-950 border-l-4 border-l-blue-600 hover:bg-blue-100/70';
                  } else if (rowState === 'Annullato') {
                    rowBgClass = 'bg-rose-50/90 text-rose-950 border-l-4 border-l-rose-600 hover:bg-rose-100/70';
                  }

                  return (
                    <tr
                      key={order.id}
                      className={`transition-colors text-xs ${rowBgClass} ${
                        isSelected ? 'ring-2 ring-inset ring-rose-400/70 bg-rose-50/40' : ''
                      }`}
                    >
                      {/* Checkbox selezione multipla */}
                      <td className="py-2.5 px-2.5 align-top text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOrder(order.id)}
                          aria-label={`Seleziona ${cleanName}`}
                          className="w-3.5 h-3.5 mt-1 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                        />
                      </td>

                      {/* 0. Stato (L Lavorazione, ✓ Verde, W Blu, ✕ Rosso) */}
                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          {/* In lavorazione (L - Ente verde) */}
                          <button
                            type="button"
                            onClick={() => handleSetRowState(order, 'InLavorazione')}
                            className={`w-6 h-6 flex items-center justify-center rounded-md transition font-black text-xs cursor-pointer ${
                              rowState === 'InLavorazione'
                                ? 'bg-emerald-600 text-white shadow-xs ring-1 ring-emerald-700'
                                : 'text-slate-400 hover:text-emerald-700 hover:bg-emerald-100 font-bold'
                            }`}
                            title="Segna ordine IN LAVORAZIONE (L - evidenzia la sola cella Ente/Servizi in verde)"
                          >
                            L
                          </button>

                          {/* Complete Checkmark (Verde ✓) */}
                          <button
                            type="button"
                            onClick={() => handleSetRowState(order, 'Completato')}
                            className={`p-1 rounded-md transition font-bold cursor-pointer ${
                              rowState === 'Completato'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'text-slate-400 hover:text-emerald-700 hover:bg-emerald-100'
                            }`}
                            title="Segna ordine come COMPLETATO (evidenzia tutta la riga in verde)"
                          >
                            <Check className="w-4 h-4 stroke-[2.5]" />
                          </button>

                          {/* In attesa ordine (Blu W) */}
                          <button
                            type="button"
                            onClick={() => handleSetRowState(order, 'InAttesaOrdine')}
                            className={`w-6 h-6 flex items-center justify-center rounded-md transition font-black text-xs cursor-pointer ${
                              rowState === 'InAttesaOrdine'
                                ? 'bg-blue-600 text-white shadow-xs ring-1 ring-blue-700'
                                : 'text-slate-400 hover:text-blue-700 hover:bg-blue-100 font-bold'
                            }`}
                            title="Segna ordine come IN ATTESA ORDINE (evidenzia tutta la riga in blu)"
                          >
                            W
                          </button>

                          {/* Cancel Cross (Rosso ✕) */}
                          <button
                            type="button"
                            onClick={() => handleSetRowState(order, 'Annullato')}
                            className={`p-1 rounded-md transition font-bold cursor-pointer ${
                              rowState === 'Annullato'
                                ? 'bg-rose-600 text-white shadow-xs'
                                : 'text-slate-400 hover:text-rose-700 hover:bg-rose-100'
                            }`}
                            title="Segna ordine come ANNULLATO (evidenzia tutta la riga in rosso)"
                          >
                            <X className="w-4 h-4 stroke-[2.5]" />
                          </button>
                        </div>
                        {rowState === 'Completato' && (
                          <div className="text-[10px] text-emerald-700 font-bold mt-1 text-center">
                            Completato
                          </div>
                        )}
                        {rowState === 'InLavorazione' && (
                          <div className="text-[10px] text-emerald-800 font-bold mt-1 text-center">
                            In Lavorazione
                          </div>
                        )}
                        {rowState === 'InAttesaOrdine' && (
                          <div className="text-[10px] text-blue-700 font-bold mt-1 text-center">
                            In attesa ordine
                          </div>
                        )}
                        {rowState === 'Annullato' && (
                          <div className="text-[10px] text-rose-700 font-bold mt-1 text-center">
                            Annullato
                          </div>
                        )}
                      </td>

                      {/* 1. Ente / Servizi (Modifica rapida inline, o evidenziazione verde se InLavorazione) */}
                      <td className={`py-2.5 px-3 align-top transition-colors min-w-[170px] ${
                        rowState === 'InLavorazione'
                          ? 'bg-emerald-100/90 text-emerald-950 border-l-4 border-l-emerald-600 rounded-r-md shadow-2xs'
                          : ''
                      }`}>
                        {editingEnteId === order.id ? (
                          <div className="space-y-1.5 p-2 bg-white rounded-lg border border-blue-400 shadow-sm text-slate-800">
                            <div>
                              <label className="text-[10px] font-bold text-slate-600 block">Nome Ente:</label>
                              <input
                                type="text"
                                value={editEnteData.nomeComune}
                                onChange={(e) => setEditEnteData({ ...editEnteData, nomeComune: e.target.value })}
                                className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded focus:border-blue-500 focus:outline-none"
                                placeholder="Nome comune..."
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-600 block">Allineamento:</label>
                              <input
                                type="text"
                                value={editEnteData.anniAllineare}
                                onChange={(e) => setEditEnteData({ ...editEnteData, anniAllineare: e.target.value })}
                                className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded focus:border-blue-500 focus:outline-none"
                                placeholder="es. 2026-2028 o 2015-2026"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-600 block">Scadenze:</label>
                              <input
                                type="text"
                                value={editEnteData.anniScadenze}
                                onChange={(e) => setEditEnteData({ ...editEnteData, anniScadenze: e.target.value })}
                                className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded focus:border-blue-500 focus:outline-none"
                                placeholder="es. 2026-2028 o Non acquistato"
                              />
                            </div>
                            <div className="flex items-center gap-1 justify-end pt-1">
                              <button
                                type="button"
                                onClick={() => handleSaveEnte(order)}
                                className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold flex items-center gap-1"
                              >
                                <Check className="w-3 h-3" /> Salva
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingEnteId(null)}
                                className="px-1.5 py-0.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded text-[10px]"
                              >
                                Annulla
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-start justify-between gap-1 group">
                              <button
                                type="button"
                                onClick={() => onOpenDetailModal?.(order)}
                                className={`text-left font-bold text-sm leading-snug hover:text-blue-700 hover:underline flex items-center gap-1 cursor-pointer ${
                                  rowState === 'InLavorazione' ? 'text-emerald-950 font-black' : 'text-slate-900'
                                }`}
                                title="Apri scheda anagrafica completa e diario modifiche"
                              >
                                <span>{cleanName}</span>
                                <FileText className="w-3 h-3 text-slate-400 group-hover:text-blue-600 shrink-0" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartEditEnte(order)}
                                className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded opacity-70 group-hover:opacity-100 transition cursor-pointer shrink-0"
                                title="Modifica rapida ente e anni servizi"
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                              </button>
                            </div>
                            <div className="text-[11px] text-slate-700 mt-1 space-y-0.5">
                              {isAllineamentoAcquistato(order) && (
                                <div>
                                  <span className="text-slate-500 font-medium">Allineamento: </span>
                                  <span className={`font-mono font-bold ${
                                    rowState === 'InLavorazione' ? 'text-emerald-900' : 'text-blue-900'
                                  }`}>
                                    {order.anniAllineare}
                                  </span>
                                </div>
                              )}
                              {isScadenzeAcquistato(order) && (
                                <div>
                                  <span className="text-slate-500 font-medium">Scadenze: </span>
                                  <span className="font-mono font-bold text-slate-800">
                                    {isServiceValuePurchased(order.anniScadenze)
                                      ? order.anniScadenze
                                      : order.annoCompetenza || currentYear}
                                  </span>
                                </div>
                              )}

                              {/* Servizi Spot autonomi sotto il nome del comune */}
                              {(!order.altriServizi || order.altriServizi.length === 0) &&
                                order.costiServizi?.altriServiziNome?.trim() && (
                                  <div
                                    className={`space-y-1 ${
                                      isAllineamentoAcquistato(order) || isScadenzeAcquistato(order)
                                        ? 'pt-1 mt-1 border-t border-slate-200/70'
                                        : ''
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1 text-[10px] bg-indigo-50/80 border border-indigo-200/80 rounded px-1.5 py-0.5">
                                      <div className="truncate">
                                        <span className="font-bold text-indigo-900">
                                          {order.costiServizi.altriServiziNome.trim()}:
                                        </span>{' '}
                                        <span className="font-mono text-indigo-800">Attivo</span>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              {order.altriServizi && order.altriServizi.length > 0 && (
                                <div
                                  className={`space-y-1 ${
                                    isAllineamentoAcquistato(order) || isScadenzeAcquistato(order)
                                      ? 'pt-1 mt-1 border-t border-slate-200/70'
                                      : ''
                                  }`}
                                >
                                  {order.altriServizi.map((spot, sIdx) => {
                                    const isEditingSpot =
                                      editingSpotTarget?.orderId === order.id && editingSpotTarget.index === sIdx;
                                    if (isEditingSpot) {
                                      return (
                                        <div key={spot.id || sIdx} className="p-1 bg-white border border-blue-400 rounded space-y-1">
                                          <input
                                            type="text"
                                            value={editSpotData.nome}
                                            onChange={(e) => setEditSpotData({ ...editSpotData, nome: e.target.value })}
                                            placeholder="Nome servizio spot..."
                                            autoFocus
                                            className="w-full px-1 py-0.5 text-[10px] font-bold border border-slate-300 rounded"
                                          />
                                          <input
                                            type="text"
                                            value={editSpotData.valore}
                                            onChange={(e) => setEditSpotData({ ...editSpotData, valore: e.target.value })}
                                            placeholder="Anno / dettaglio..."
                                            className="w-full px-1 py-0.5 text-[10px] border border-slate-300 rounded"
                                          />
                                          <div className="flex items-center justify-end gap-1">
                                            <button
                                              type="button"
                                              onClick={() => handleSaveEditSpotInline(order, sIdx)}
                                              className="px-1.5 py-0.5 bg-emerald-600 text-white rounded text-[9px] font-bold cursor-pointer"
                                            >
                                              Salva
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingSpotTarget(null)}
                                              className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[9px] cursor-pointer"
                                            >
                                              Annulla
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    }

                                    return (
                                      <div key={spot.id || sIdx} className="flex items-center justify-between gap-1 text-[10px] bg-indigo-50/80 border border-indigo-200/80 rounded px-1.5 py-0.5 group/spot">
                                        <div className="truncate">
                                          <span className="font-bold text-indigo-900">{spot.nome}:</span>{' '}
                                          <span className="font-mono text-indigo-800">{spot.valore || 'Attivo'}</span>
                                        </div>
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingSpotTarget({ orderId: order.id, index: sIdx });
                                              setEditSpotData({ nome: spot.nome, valore: spot.valore || '' });
                                            }}
                                            className="p-0.5 text-slate-400 hover:text-blue-700 rounded cursor-pointer"
                                            title="Modifica servizio spot"
                                          >
                                            <Edit2 className="w-2.5 h-2.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleRemoveSpotInline(order, sIdx)}
                                            className="p-0.5 text-slate-300 hover:text-rose-600 rounded opacity-0 group-hover/spot:opacity-100 transition cursor-pointer"
                                            title="Rimuovi servizio spot"
                                          >
                                            <X className="w-2.5 h-2.5" />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {addingSpotId === order.id ? (
                                <div className="p-1.5 mt-1 bg-slate-50 border border-indigo-300 rounded space-y-1">
                                  <input
                                    type="text"
                                    value={newSpotNome}
                                    onChange={(e) => setNewSpotNome(e.target.value)}
                                    placeholder="Nome servizio (es. Bonifica)"
                                    autoFocus
                                    className="w-full px-1.5 py-0.5 text-[10px] font-semibold border border-slate-300 rounded bg-white"
                                  />
                                  <input
                                    type="text"
                                    value={newSpotValore}
                                    onChange={(e) => setNewSpotValore(e.target.value)}
                                    placeholder="Anno / nota (opzionale)"
                                    className="w-full px-1.5 py-0.5 text-[10px] border border-slate-300 rounded bg-white"
                                  />
                                  <div className="flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleAddSpotInline(order)}
                                      className="px-1.5 py-0.5 bg-emerald-600 text-white rounded text-[9px] font-bold cursor-pointer"
                                    >
                                      Aggiungi
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setAddingSpotId(null)}
                                      className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[9px] cursor-pointer"
                                    >
                                      Annulla
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingSpotId(order.id);
                                    setNewSpotNome('');
                                    setNewSpotValore('');
                                  }}
                                  className="text-[10px] text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-0.5 pt-0.5 cursor-pointer"
                                >
                                  <Plus className="w-2.5 h-2.5" /> Servizio spot
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* 2. Servizio Scadenze (Acquistato e Completato in grassetto) */}
                      <td className="py-2.5 px-3 align-top">
                        {(() => {
                          const scadAcqVal: 'Sì' | 'No' = isScadenzeAcquistato(order) ? 'Sì' : 'No';
                          const scadCompVal: 'Sì' | 'No' =
                            order.servizioScadenze?.completato === 'Sì' ? 'Sì' : 'No';
                          return (
                            <div className="space-y-1.5 p-1.5 bg-white/70 rounded-lg border border-slate-200">
                              <div className="flex items-center justify-between gap-1 text-[11px]">
                                <span className="font-bold text-slate-800">Acquistato:</span>
                                <select
                                  value={scadAcqVal}
                                  onChange={(e) =>
                                    handleUpdateScadenzeItem(order, 'acquistato', e.target.value as 'Sì' | 'No')
                                  }
                                  className={`px-1.5 py-0.5 font-bold rounded-md border text-[11px] cursor-pointer ${
                                    scadAcqVal === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                      : 'bg-amber-100 text-amber-900 border-amber-300'
                                  }`}
                                >
                                  <option value="Sì">Sì</option>
                                  <option value="No">No</option>
                                </select>
                              </div>

                              {scadAcqVal === 'Sì' && (
                                <div className="flex items-center justify-between gap-1 text-[11px]">
                                  <span className="font-bold text-slate-800">Completato:</span>
                                  <select
                                    value={scadCompVal}
                                    onChange={(e) =>
                                      handleUpdateScadenzeItem(order, 'completato', e.target.value as 'Sì' | 'No')
                                    }
                                    className={`px-1.5 py-0.5 font-bold rounded-md border text-[11px] cursor-pointer ${
                                      scadCompVal === 'Sì'
                                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                        : 'bg-amber-100 text-amber-900 border-amber-300'
                                    }`}
                                  >
                                    <option value="Sì">Sì</option>
                                    <option value="No">No</option>
                                  </select>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* 3. Credenziali Accesso (MEF o SPID con Fornitore) - Modifica rapida inline */}
                      <td className="py-2.5 px-3 align-top text-center min-w-[160px]">
                        {editingCredId === order.id ? (
                          <div className="space-y-1.5 p-2 bg-white rounded-lg border border-blue-400 shadow-sm text-left text-slate-800">
                            <div>
                              <label className="text-[10px] font-bold text-slate-600 block">Tipo Credenziali:</label>
                              <select
                                value={editCredData.tipo}
                                onChange={(e) => setEditCredData({ ...editCredData, tipo: e.target.value as 'MEF' | 'SPID' })}
                                className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded"
                              >
                                <option value="MEF">MEF</option>
                                <option value="SPID">SPID</option>
                              </select>
                            </div>
                            {editCredData.tipo === 'SPID' && (
                              <div>
                                <label className="text-[10px] font-bold text-slate-600 block">Fornitore SPID:</label>
                                <select
                                  value={editCredData.spidProvider}
                                  onChange={(e) => setEditCredData({ ...editCredData, spidProvider: e.target.value as SpidProvider })}
                                  className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded"
                                >
                                  {SPID_PROVIDERS.map((p) => (
                                    <option key={p} value={p}>{p}</option>
                                  ))}
                                </select>
                              </div>
                            )}
                            <div>
                              <label className="text-[10px] font-bold text-slate-600 block">Nome Utente:</label>
                              <input
                                type="text"
                                value={editCredData.nomeUtente}
                                onChange={(e) => setEditCredData({ ...editCredData, nomeUtente: e.target.value })}
                                className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded"
                                placeholder="Username..."
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-600 block">Password:</label>
                              <input
                                type="text"
                                value={editCredData.password}
                                onChange={(e) => setEditCredData({ ...editCredData, password: e.target.value })}
                                className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded"
                                placeholder="Password..."
                              />
                            </div>
                            <div className="flex items-center gap-1 justify-end pt-1">
                              <button
                                type="button"
                                onClick={() => handleSaveCred(order)}
                                className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold flex items-center gap-1"
                              >
                                <Check className="w-3 h-3" /> Salva
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCredId(null)}
                                className="px-1.5 py-0.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded text-[10px]"
                              >
                                Annulla
                              </button>
                            </div>
                          </div>
                        ) : isSpid ? (
                          <div className="space-y-1.5 text-center group">
                            <div className="flex justify-center items-center gap-1">
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 border border-blue-200">
                                <Shield className="w-3 h-3" />
                                SPID {order.credenziali.spidProvider}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleStartEditCred(order)}
                                className="p-0.5 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded opacity-60 group-hover:opacity-100 transition cursor-pointer"
                                title="Modifica rapida credenziali e fornitore SPID"
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                              </button>
                            </div>

                            {/* User with Copy */}
                            <div className="flex items-center justify-center gap-1 font-mono text-[11px] text-slate-900 font-bold text-center">
                              <span className="font-extrabold text-slate-950">User: </span>
                              <span className="truncate max-w-[120px]">{order.credenziali?.nomeUtente || '-'}</span>
                              {order.credenziali?.nomeUtente && (
                                <button
                                  type="button"
                                  onClick={(e) => handleCopyField(order.credenziali.nomeUtente, `${order.id}-user`, e)}
                                  className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded transition cursor-pointer"
                                  title="Copia Nome Utente"
                                >
                                  {copiedField === `${order.id}-user` ? (
                                    <span className="text-[9px] text-emerald-700 bg-emerald-100 px-1 py-0.2 rounded font-sans font-bold">Copiato!</span>
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>

                            {/* Pass with Eye & Copy */}
                            <div className="flex items-center justify-center gap-1 font-mono text-[11px] text-slate-900 font-bold text-center">
                              <span className="font-extrabold text-slate-950">Pass: </span>
                              <span>
                                {visiblePasswords[order.id] ? order.credenziali?.password : '••••••'}
                              </span>
                              {order.credenziali?.password && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => togglePasswordVisibility(order.id)}
                                    className="text-slate-400 hover:text-slate-700 p-0.5 rounded hover:bg-slate-100 cursor-pointer"
                                    title="Mostra / Nascondi password"
                                  >
                                    {visiblePasswords[order.id] ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleCopyField(order.credenziali.password, `${order.id}-pass`, e)}
                                    className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded transition cursor-pointer"
                                    title="Copia Password"
                                  >
                                    {copiedField === `${order.id}-pass` ? (
                                      <span className="text-[9px] text-emerald-700 bg-emerald-100 px-1 py-0.2 rounded font-sans font-bold">Copiata!</span>
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </>
                              )}
                            </div>

                            {/* Tasto Accedi sotto le credenziali (Blu per tutti, denominato solo "Accedi") */}
                            <div className="pt-1.5 flex items-center justify-center">
                              <button
                                type="button"
                                onClick={(e) => handleExecuteAccedi(order, e)}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-md transition shadow-2xs cursor-pointer"
                                title="Apri la pagina di login e copia automaticamente Username negli appunti"
                              >
                                <Zap className="w-3 h-3 fill-white" />
                                <span>Accedi</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1.5 text-center group">
                            <div className="flex justify-center items-center gap-1">
                              <span className="inline-block px-2.5 py-0.5 bg-slate-100 text-slate-900 rounded font-black text-[10px] border border-slate-300 uppercase tracking-wide">
                                MEF
                              </span>
                              <button
                                type="button"
                                onClick={() => handleStartEditCred(order)}
                                className="p-0.5 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded opacity-60 group-hover:opacity-100 transition cursor-pointer"
                                title="Modifica rapida credenziali MEF o passa a SPID"
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                              </button>
                            </div>

                            {/* User with Copy */}
                            <div className="flex items-center justify-center gap-1 font-mono text-[11px] text-slate-900 font-bold text-center">
                              <span className="font-extrabold text-slate-950">User: </span>
                              <span className="truncate max-w-[120px]">{order.credenziali?.nomeUtente || '-'}</span>
                              {order.credenziali?.nomeUtente && (
                                <button
                                  type="button"
                                  onClick={(e) => handleCopyField(order.credenziali.nomeUtente, `${order.id}-user`, e)}
                                  className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded transition cursor-pointer"
                                  title="Copia Nome Utente"
                                >
                                  {copiedField === `${order.id}-user` ? (
                                    <span className="text-[9px] text-emerald-700 bg-emerald-100 px-1 py-0.2 rounded font-sans font-bold">Copiato!</span>
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>

                            {/* Pass with Eye & Copy */}
                            <div className="flex items-center justify-center gap-1 font-mono text-[11px] text-slate-900 font-bold text-center">
                              <span className="font-extrabold text-slate-950">Pass: </span>
                              <span>
                                {visiblePasswords[order.id] ? order.credenziali?.password : '••••••'}
                              </span>
                              {order.credenziali?.password && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => togglePasswordVisibility(order.id)}
                                    className="text-slate-400 hover:text-slate-700 p-0.5 rounded hover:bg-slate-100 cursor-pointer"
                                    title="Mostra / Nascondi password"
                                  >
                                    {visiblePasswords[order.id] ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleCopyField(order.credenziali.password, `${order.id}-pass`, e)}
                                    className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded transition cursor-pointer"
                                    title="Copia Password"
                                  >
                                    {copiedField === `${order.id}-pass` ? (
                                      <span className="text-[9px] text-emerald-700 bg-emerald-100 px-1 py-0.2 rounded font-sans font-bold">Copiata!</span>
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </>
                              )}
                            </div>

                            {/* Tasto Accedi sotto le credenziali (Blu per tutti, denominato solo "Accedi") */}
                            <div className="pt-1.5 flex items-center justify-center">
                              <button
                                type="button"
                                onClick={(e) => handleExecuteAccedi(order, e)}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-md transition shadow-2xs cursor-pointer"
                                title="Apri la pagina di login e copia automaticamente Username negli appunti"
                              >
                                <Zap className="w-3 h-3 fill-white" />
                                <span>Accedi</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </td>

                      {/* 4. Referenti (Con matitina per modifica rapida e aggiunta/rimozione inline) */}
                      <td className="py-2.5 px-3 align-top min-w-[155px]">
                        <div className="space-y-1.5">
                          {order.referenti && order.referenti.length > 0 ? (
                            order.referenti.map((ref, idx) => {
                              const isEditingThisRef =
                                editingRefTarget?.orderId === order.id && editingRefTarget.index === idx;
                              if (isEditingThisRef) {
                                return (
                                  <div key={idx} className="space-y-1 p-1.5 bg-white rounded border border-blue-400 shadow-2xs">
                                    <input
                                      type="text"
                                      value={editRefData.nome}
                                      onChange={(e) => setEditRefData({ ...editRefData, nome: e.target.value })}
                                      placeholder="Nome referente..."
                                      autoFocus
                                      className="w-full px-1.5 py-0.5 text-[11px] font-semibold border border-slate-300 rounded focus:outline-none"
                                    />
                                    <input
                                      type="text"
                                      value={editRefData.ruolo}
                                      onChange={(e) => setEditRefData({ ...editRefData, ruolo: e.target.value })}
                                      placeholder="Ruolo (es. Ragioniere)"
                                      className="w-full px-1.5 py-0.5 text-[10px] border border-slate-300 rounded focus:outline-none"
                                    />
                                    <div className="flex items-center gap-1 justify-end">
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEditRefInline(order, idx)}
                                        className="px-2 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                                      >
                                        Salva
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingRefTarget(null)}
                                        className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                                      >
                                        Annulla
                                      </button>
                                    </div>
                                  </div>
                                );
                              }
                              return (
                                <div
                                  key={ref.id || idx}
                                  draggable
                                  onDragStart={() => setDragItem({ orderId: order.id, type: 'referenti', index: idx })}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={() => {
                                    if (dragItem && dragItem.orderId === order.id && dragItem.type === 'referenti') {
                                      handleReorderList(order, 'referenti', dragItem.index, idx);
                                    }
                                    setDragItem(null);
                                  }}
                                  onDragEnd={() => setDragItem(null)}
                                  className="flex items-start justify-between gap-1 text-[11px] leading-snug group rounded px-1 py-0.5 hover:bg-slate-100/80 transition"
                                >
                                  <div className="flex items-start gap-1">
                                    <span
                                      className="text-slate-300 group-hover:text-slate-500 cursor-grab active:cursor-grabbing mt-0.5 shrink-0"
                                      title="Trascina per riordinare"
                                    >
                                      <GripVertical className="w-3 h-3" />
                                    </span>
                                    <div>
                                      <div className="font-semibold text-slate-900">{ref.nome}</div>
                                      {ref.ruolo && <div className="text-[10px] text-slate-500">{ref.ruolo}</div>}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingRefTarget({ orderId: order.id, index: idx });
                                        setEditRefData({ nome: ref.nome, ruolo: ref.ruolo || '' });
                                      }}
                                      title="Modifica referente"
                                      className="p-0.5 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                                    >
                                      <Edit2 className="w-2.5 h-2.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveRefInline(order, idx)}
                                      title="Rimuovi referente"
                                      className="p-0.5 text-slate-300 hover:text-rose-600 rounded opacity-0 group-hover:opacity-100 transition cursor-pointer"
                                    >
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <span className="text-slate-400 text-[11px] block">-</span>
                          )}

                          {addingRefId === order.id ? (
                            <div className="space-y-1 p-1.5 bg-slate-50 rounded border border-blue-300">
                              <input
                                type="text"
                                value={newRefNome}
                                onChange={(e) => setNewRefNome(e.target.value)}
                                placeholder="Nome e Cognome..."
                                autoFocus
                                className="w-full px-1.5 py-0.5 text-[11px] border border-slate-300 rounded focus:outline-none bg-white"
                              />
                              <input
                                type="text"
                                value={newRefRuolo}
                                onChange={(e) => setNewRefRuolo(e.target.value)}
                                placeholder="Ruolo (opzionale)"
                                className="w-full px-1.5 py-0.5 text-[10px] border border-slate-300 rounded focus:outline-none bg-white"
                              />
                              <div className="flex items-center gap-1 justify-end">
                                <button
                                  type="button"
                                  onClick={() => handleAddRefInline(order)}
                                  className="px-2 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                                >
                                  Salva
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAddingRefId(null)}
                                  className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                                >
                                  Annulla
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setAddingRefId(order.id);
                                setNewRefNome('');
                                setNewRefRuolo('');
                              }}
                              className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5 cursor-pointer"
                            >
                              <Plus className="w-2.5 h-2.5" /> Aggiungi Referente
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 5. Contatti (Email e Telefoni con matitina modifica inline, copia e aggiunta rapida) */}
                      <td className="py-2.5 px-3 align-top min-w-[220px]">
                        <div className="space-y-2">
                          {/* Emails - completamente visibili, copiabili e modificabili con matitina */}
                          <div className="space-y-1">
                            {order.emails && order.emails.length > 0 ? (
                              order.emails.map((em, idx) => {
                                const isCopied = copiedEmail === em;
                                const isEditingThisEmail =
                                  editingEmailTarget?.orderId === order.id && editingEmailTarget.index === idx;

                                if (isEditingThisEmail) {
                                  return (
                                    <div key={idx} className="flex items-center gap-1 p-1 bg-white border border-blue-400 rounded">
                                      <input
                                        type="email"
                                        value={editEmailValue}
                                        onChange={(e) => setEditEmailValue(e.target.value)}
                                        autoFocus
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') handleSaveEditEmailInline(order, idx);
                                          else if (e.key === 'Escape') setEditingEmailTarget(null);
                                        }}
                                        className="w-full px-1.5 py-0.5 text-[11px] font-mono border border-slate-300 rounded focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEditEmailInline(order, idx)}
                                        className="p-1 bg-emerald-600 text-white rounded cursor-pointer"
                                        title="Salva email"
                                      >
                                        <Check className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingEmailTarget(null)}
                                        className="p-1 bg-slate-200 text-slate-700 rounded cursor-pointer"
                                        title="Annulla"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  );
                                }

                                return (
                                  <div
                                    key={em + idx}
                                    draggable
                                    onDragStart={() => setDragItem({ orderId: order.id, type: 'emails', index: idx })}
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={() => {
                                      if (dragItem && dragItem.orderId === order.id && dragItem.type === 'emails') {
                                        handleReorderList(order, 'emails', dragItem.index, idx);
                                      }
                                      setDragItem(null);
                                    }}
                                    onDragEnd={() => setDragItem(null)}
                                    className="flex items-center justify-between gap-1 p-1 bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded transition group"
                                  >
                                    <span
                                      className="text-slate-300 group-hover:text-slate-500 cursor-grab active:cursor-grabbing shrink-0"
                                      title="Trascina per riordinare email"
                                    >
                                      <GripVertical className="w-3 h-3" />
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => handleCopyEmail(em, e)}
                                      title="Clicca per copiare l'email negli appunti"
                                      className="text-left font-mono text-[11px] text-blue-900 hover:text-blue-950 font-semibold break-all flex-1 cursor-pointer"
                                    >
                                      {em}
                                    </button>
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => handleCopyEmail(em, e)}
                                        title={isCopied ? "Email copiata!" : "Copia email"}
                                        className={`p-1 rounded transition cursor-pointer ${
                                          isCopied
                                            ? 'bg-emerald-600 text-white'
                                            : 'text-slate-400 hover:text-blue-700 hover:bg-blue-100'
                                        }`}
                                      >
                                        {isCopied ? (
                                          <span className="flex items-center gap-0.5 text-[9px] font-bold text-white px-0.5">
                                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                                          </span>
                                        ) : (
                                          <Copy className="w-2.5 h-2.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingEmailTarget({ orderId: order.id, index: idx });
                                          setEditEmailValue(em);
                                        }}
                                        title="Modifica indirizzo email"
                                        className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-100 rounded transition cursor-pointer"
                                      >
                                        <Edit2 className="w-2.5 h-2.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveEmailInline(order, idx)}
                                        title="Rimuovi email"
                                        className="p-1 text-slate-300 hover:text-rose-600 rounded opacity-0 group-hover:opacity-100 transition cursor-pointer"
                                      >
                                        <X className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <span className="text-slate-400 text-[11px] block">-</span>
                            )}

                            {/* Inline Add Email */}
                            {addingEmailId === order.id ? (
                              <div className="flex items-center gap-1 pt-1">
                                <input
                                  type="email"
                                  value={newEmailText}
                                  onChange={(e) => setNewEmailText(e.target.value)}
                                  placeholder="nuova@email.it"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleAddEmailInline(order, newEmailText);
                                    else if (e.key === 'Escape') setAddingEmailId(null);
                                  }}
                                  className="w-full px-1.5 py-0.5 text-[11px] font-mono border border-blue-400 rounded focus:outline-none bg-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddEmailInline(order, newEmailText)}
                                  className="p-1 bg-emerald-600 text-white rounded text-[10px] cursor-pointer"
                                  title="Aggiungi email"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAddingEmailId(null)}
                                  className="p-1 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                                  title="Annulla"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAddingEmailId(order.id);
                                  setNewEmailText('');
                                }}
                                className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5 mt-0.5 cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" /> Aggiungi Email
                              </button>
                            )}
                          </div>

                          {/* Phones with Owner Name & Edit Pencil */}
                          <div className="space-y-1 pt-1 border-t border-slate-200/60">
                            {order.telefoni?.map((tel, idx) => {
                              const isEditingThisTel =
                                editingTelTarget?.orderId === order.id && editingTelTarget.index === idx;
                              if (isEditingThisTel) {
                                return (
                                  <div key={idx} className="space-y-1 p-1 bg-white rounded border border-blue-400">
                                    <input
                                      type="text"
                                      value={editTelData.numero}
                                      onChange={(e) => setEditTelData({ ...editTelData, numero: e.target.value })}
                                      placeholder="Numero tel..."
                                      autoFocus
                                      className="w-full px-1.5 py-0.5 text-[10px] font-mono border border-slate-300 rounded focus:outline-none"
                                    />
                                    <input
                                      type="text"
                                      value={editTelData.intestatario}
                                      onChange={(e) => setEditTelData({ ...editTelData, intestatario: e.target.value })}
                                      placeholder="Intestatario (es. Dott. Rossi)"
                                      className="w-full px-1.5 py-0.5 text-[10px] border border-slate-300 rounded focus:outline-none"
                                    />
                                    <div className="flex items-center gap-1 justify-end">
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEditTelInline(order, idx)}
                                        className="px-2 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                                      >
                                        Salva
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingTelTarget(null)}
                                        className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                                      >
                                        Annulla
                                      </button>
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div
                                  key={tel.id || idx}
                                  draggable
                                  onDragStart={() => setDragItem({ orderId: order.id, type: 'telefoni', index: idx })}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={() => {
                                    if (dragItem && dragItem.orderId === order.id && dragItem.type === 'telefoni') {
                                      handleReorderList(order, 'telefoni', dragItem.index, idx);
                                    }
                                    setDragItem(null);
                                  }}
                                  onDragEnd={() => setDragItem(null)}
                                  className="flex items-center justify-between text-[10px] font-mono text-slate-700 leading-tight group rounded px-0.5 py-0.5 hover:bg-slate-100/80 transition"
                                >
                                  <div className="flex items-center gap-1">
                                    <span
                                      className="text-slate-300 group-hover:text-slate-500 cursor-grab active:cursor-grabbing shrink-0"
                                      title="Trascina per riordinare numero"
                                    >
                                      <GripVertical className="w-2.5 h-2.5" />
                                    </span>
                                    <div>
                                      <span className="font-semibold">{tel.numero}</span>
                                      {tel.intestatario && (
                                        <span className="text-slate-500 font-sans ml-1">
                                          ({tel.intestatario})
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingTelTarget({ orderId: order.id, index: idx });
                                        setEditTelData({
                                          numero: tel.numero,
                                          intestatario: tel.intestatario || '',
                                        });
                                      }}
                                      title="Modifica numero o intestatario"
                                      className="p-0.5 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                                    >
                                      <Edit2 className="w-2.5 h-2.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveTelInline(order, idx)}
                                      title="Rimuovi numero"
                                      className="p-0.5 text-slate-300 hover:text-rose-600 rounded opacity-0 group-hover:opacity-100 transition cursor-pointer"
                                    >
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}

                            {/* Inline Add Tel */}
                            {addingTelId === order.id ? (
                              <div className="space-y-1 p-1 bg-slate-50 rounded border border-blue-300 pt-1">
                                <input
                                  type="text"
                                  value={newTelNumero}
                                  onChange={(e) => setNewTelNumero(e.target.value)}
                                  placeholder="Numero tel..."
                                  autoFocus
                                  className="w-full px-1.5 py-0.5 text-[10px] font-mono border border-slate-300 rounded focus:outline-none bg-white"
                                />
                                <input
                                  type="text"
                                  value={newTelIntestatario}
                                  onChange={(e) => setNewTelIntestatario(e.target.value)}
                                  placeholder="Nome intestatario (es. Dott. Rossi)"
                                  className="w-full px-1.5 py-0.5 text-[10px] border border-slate-300 rounded focus:outline-none bg-white"
                                />
                                <div className="flex items-center gap-1 justify-end">
                                  <button
                                    type="button"
                                    onClick={() => handleAddTelInline(order, newTelNumero, newTelIntestatario)}
                                    className="px-2 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                                  >
                                    Salva
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAddingTelId(null)}
                                    className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                                  >
                                    Annulla
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAddingTelId(order.id);
                                  setNewTelNumero('');
                                  setNewTelIntestatario('');
                                }}
                                className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5 cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" /> Aggiungi Tel
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 6. Materiale Inviato (4 Voci: Non pagate, 003, Password, Export - In Grassetto e Centrate) */}
                      {(() => {
                        const matStatus = getMaterialCellStatus(order.materiale);
                        return (
                          <td
                            className={`py-2.5 px-3 align-top transition-colors ${
                              matStatus === 'verde'
                                ? 'bg-emerald-100/95 text-emerald-950 border border-emerald-300'
                                : matStatus === 'giallo'
                                ? 'bg-amber-100/95 text-amber-950 border border-amber-300'
                                : 'bg-slate-50/60 text-slate-600'
                            }`}
                          >
                            {matStatus === 'vuoto' ? (
                              <div className="text-center font-bold text-base font-mono text-slate-400 mb-1">
                                -
                              </div>
                            ) : null}

                            <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-white/80 rounded-lg border border-slate-200">
                              {/* Non pagate */}
                              <div className="text-center">
                                <span className="text-[10px] font-bold text-slate-800 text-center block mb-0.5">Non pagate:</span>
                                <select
                                  value={order.materiale?.nonPagate || '-'}
                                  onChange={(e) => handleUpdateMaterialItem(order, 'nonPagate', e.target.value)}
                                  className={`w-full px-1 py-0.5 text-[10px] font-bold text-center rounded border cursor-pointer ${
                                    order.materiale?.nonPagate === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                      : order.materiale?.nonPagate === 'No'
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : order.materiale?.nonPagate === 'Fare senza'
                                      ? 'bg-sky-100 text-sky-900 border-sky-300'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  <option value="-">-</option>
                                  <option value="Sì">Sì</option>
                                  <option value="No">No</option>
                                  <option value="Fare senza">Fare senza</option>
                                </select>
                              </div>

                              {/* 003 */}
                              <div className="text-center">
                                <span className="text-[10px] font-bold text-slate-800 text-center block mb-0.5">003:</span>
                                <select
                                  value={order.materiale?.flusso003 || '-'}
                                  onChange={(e) => handleUpdateMaterialItem(order, 'flusso003', e.target.value)}
                                  className={`w-full px-1 py-0.5 text-[10px] font-bold text-center rounded border cursor-pointer ${
                                    order.materiale?.flusso003 === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                      : order.materiale?.flusso003 === 'No'
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : order.materiale?.flusso003 === 'Fare senza'
                                      ? 'bg-sky-100 text-sky-900 border-sky-300'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  <option value="-">-</option>
                                  <option value="Sì">Sì</option>
                                  <option value="No">No</option>
                                  <option value="Fare senza">Fare senza</option>
                                </select>
                              </div>

                              {/* Password */}
                              <div className="text-center">
                                <span className="text-[10px] font-bold text-slate-800 text-center block mb-0.5">Password:</span>
                                <select
                                  value={order.materiale?.passwordRicevuta || '-'}
                                  onChange={(e) => handleUpdateMaterialItem(order, 'passwordRicevuta', e.target.value)}
                                  className={`w-full px-1 py-0.5 text-[10px] font-bold text-center rounded border cursor-pointer ${
                                    order.materiale?.passwordRicevuta === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                      : order.materiale?.passwordRicevuta === 'No'
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  <option value="-">-</option>
                                  <option value="Sì">Sì</option>
                                  <option value="No">No</option>
                                </select>
                              </div>

                              {/* Export: non fondamentale, 3 scelte: Sì, No, In elaborazione (più '-') */}
                              <div className="text-center">
                                <span className="text-[10px] font-bold text-slate-800 text-center block mb-0.5">Export:</span>
                                <select
                                  value={order.materiale?.exportRicevuto || '-'}
                                  onChange={(e) => handleUpdateMaterialItem(order, 'exportRicevuto', e.target.value)}
                                  className={`w-full px-1 py-0.5 text-[10px] font-bold text-center rounded border cursor-pointer ${
                                    order.materiale?.exportRicevuto === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                      : order.materiale?.exportRicevuto === 'No'
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : order.materiale?.exportRicevuto === 'In elaborazione'
                                      ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  <option value="-">-</option>
                                  <option value="Sì">Sì</option>
                                  <option value="No">No</option>
                                  <option value="In elaborazione">
                                    {order.materiale?.exportRicevuto === 'In elaborazione' &&
                                    order.materiale?.exportData
                                      ? `In elaborazione ${order.materiale.exportData}`
                                      : 'In elaborazione'}
                                  </option>
                                </select>
                                {stalledExportDays !== null && stalledExportDays >= 5 && (
                                  <div
                                    className="mt-1 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[9px] font-bold"
                                    title={`Export in elaborazione dal ${order.materiale?.exportData} (${stalledExportDays} giorni fa)`}
                                  >
                                    <span>⚠️ Fermo {stalledExportDays} gg</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        );
                      })()}

                      {/* 7. Data e Ora Mail di Attivazione (con matitina modifica inline + alert giorni attesa) */}
                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        {editingDateTarget?.orderId === order.id && editingDateTarget.field === 'dataOraAttivazione' ? (
                          <div className="space-y-1 min-w-[125px]">
                            <input
                              type="text"
                              value={editDateValue}
                              onChange={(e) => setEditDateValue(e.target.value)}
                              placeholder="gg/mm/aaaa hh:mm"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveInlineDate(order, 'dataOraAttivazione');
                                else if (e.key === 'Escape') setEditingDateTarget(null);
                              }}
                              className="w-full px-1.5 py-0.5 text-[11px] font-mono border border-blue-400 rounded focus:outline-none bg-white"
                            />
                            <div className="flex items-center gap-1 justify-end">
                              <button
                                type="button"
                                onClick={() => handleSaveInlineDate(order, 'dataOraAttivazione')}
                                className="px-1.5 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                              >
                                Salva
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingDateTarget(null)}
                                className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                              >
                                Annulla
                              </button>
                            </div>
                          </div>
                        ) : order.dataOraAttivazione ||
                          order.attivazioniServizi?.allineamento ||
                          order.attivazioniServizi?.scadenze ||
                          order.attivazioniServizi?.altro ? (
                          <div className="space-y-1">
                            {order.dataOraAttivazione && (
                              <div className="font-mono text-slate-900 font-bold text-[11px] bg-blue-50/80 px-2 py-1 rounded border border-blue-200 flex items-center justify-between gap-1">
                                <span>{order.dataOraAttivazione}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDateTarget({ orderId: order.id, field: 'dataOraAttivazione' });
                                    setEditDateValue(order.dataOraAttivazione || '');
                                  }}
                                  title="Modifica data/ora attivazione"
                                  className="text-slate-400 hover:text-blue-700 cursor-pointer"
                                >
                                  <Edit2 className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            )}
                            {(order.attivazioniServizi?.allineamento ||
                              order.attivazioniServizi?.scadenze ||
                              order.attivazioniServizi?.altro) && (
                              <div className="flex flex-col gap-0.5 text-[9.5px] font-mono">
                                {order.attivazioniServizi?.allineamento && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-900 border border-sky-200">
                                    Allin: {order.attivazioniServizi.allineamento}
                                  </span>
                                )}
                                {order.attivazioniServizi?.scadenze && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200">
                                    Scad: {order.attivazioniServizi.scadenze}
                                  </span>
                                )}
                                {order.attivazioniServizi?.altro && (
                                  <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-900 border border-teal-200">
                                    Altro: {order.attivazioniServizi.altro}
                                  </span>
                                )}
                              </div>
                            )}
                            {waitDays !== null &&
                              waitDays >= 7 &&
                              isMaterialeMancante(order.materiale) &&
                              rowState !== 'Completato' &&
                              rowState !== 'Annullato' && (
                                <div
                                  className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[9px] font-bold"
                                  title={`Attesa materiale da ${waitDays} giorni dopo la Mail di Attivazione`}
                                >
                                  <Hourglass className="w-2.5 h-2.5 text-amber-700" />
                                  <span>Attesa {waitDays} gg</span>
                                </div>
                              )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSetAttivazioneNow(order)}
                              className="text-[10px] text-blue-600 hover:text-blue-800 underline font-medium cursor-pointer"
                            >
                              Segna inviata ora
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDateTarget({ orderId: order.id, field: 'dataOraAttivazione' });
                                setEditDateValue('');
                              }}
                              title="Inserisci data/ora manualmente"
                              className="p-0.5 text-slate-400 hover:text-blue-700 rounded cursor-pointer"
                            >
                              <Edit2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* 8. Fatto Step Precedente (Valido da T2 in poi) */}
                      <td className="py-2.5 px-3 align-top">
                        {isOltrePrimoTrimestre ? (
                          <select
                            value={order.fattoStepPrecedente || 'No'}
                            onChange={(e) => handleUpdateStepPrecedente(order, e.target.value as StatoSemplice)}
                            className={`w-full px-2 py-0.5 text-[11px] font-bold rounded border cursor-pointer ${
                              order.fattoStepPrecedente === 'Sì'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : 'bg-amber-100 text-amber-900 border-amber-300'
                            }`}
                          >
                            <option value="Sì">Sì</option>
                            <option value="No">No</option>
                          </select>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic block">
                            N/A (1° Trim.)
                          </span>
                        )}
                      </td>

                      {/* 9. Report (Sempre inseribile e modificabile con matitina) */}
                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        {editingDateTarget?.orderId === order.id && editingDateTarget.field === 'dataOraReport' ? (
                          <div className="space-y-1 min-w-[125px]">
                            <input
                              type="text"
                              value={editDateValue}
                              onChange={(e) => setEditDateValue(e.target.value)}
                              placeholder="gg/mm/aaaa hh:mm"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveInlineDate(order, 'dataOraReport');
                                else if (e.key === 'Escape') setEditingDateTarget(null);
                              }}
                              className="w-full px-1.5 py-0.5 text-[11px] font-mono border border-blue-400 rounded focus:outline-none bg-white"
                            />
                            <div className="flex items-center gap-1 justify-end">
                              <button
                                type="button"
                                onClick={() => handleSaveInlineDate(order, 'dataOraReport')}
                                className="px-1.5 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                              >
                                Salva
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingDateTarget(null)}
                                className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                              >
                                Annulla
                              </button>
                            </div>
                          </div>
                        ) : order.dataOraReport ||
                          order.reportServizi?.allineamento ||
                          order.reportServizi?.scadenze ? (
                          <div className="space-y-1">
                            {order.dataOraReport && (
                              <div className="font-mono text-slate-900 font-bold text-[11px] bg-slate-100 px-2 py-0.5 rounded border border-slate-300 flex items-center justify-between gap-1">
                                <span>{order.dataOraReport}</span>
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSetReportNow(order)}
                                    title="Aggiorna ad adesso"
                                    className="text-slate-400 hover:text-blue-700 cursor-pointer"
                                  >
                                    <Clock className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingDateTarget({ orderId: order.id, field: 'dataOraReport' });
                                      setEditDateValue(order.dataOraReport || '');
                                    }}
                                    title="Modifica data/ora report"
                                    className="text-slate-400 hover:text-blue-700 cursor-pointer"
                                  >
                                    <Edit2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                            {(order.reportServizi?.allineamento || order.reportServizi?.scadenze) && (
                              <div className="flex flex-col gap-0.5 text-[9.5px] font-mono">
                                {order.reportServizi?.allineamento && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200">
                                    Rep. Allin: {order.reportServizi.allineamento}
                                  </span>
                                )}
                                {order.reportServizi?.scadenze && (
                                  <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200">
                                    Rep. Scad: {order.reportServizi.scadenze}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSetReportNow(order)}
                              className="text-[10px] text-blue-700 hover:text-blue-900 underline font-semibold cursor-pointer"
                            >
                              Imposta Report Ora
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDateTarget({ orderId: order.id, field: 'dataOraReport' });
                                setEditDateValue('');
                              }}
                              title="Inserisci data/ora manualmente"
                              className="p-0.5 text-slate-400 hover:text-blue-700 rounded cursor-pointer"
                            >
                              <Edit2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* 10. Fatturazione (Automatic Arretrati or Gennaio + matitina) */}
                      <td className="py-2.5 px-3 align-top whitespace-nowrap min-w-[140px]">
                        {(() => {
                          const arretratiInfo = calcolaArretratiOrdine(order, currentYear);
                          const canFatturare = isQuartoTrimestre || arretratiInfo.haArretrati;

                          if (editingDateTarget?.orderId === order.id && editingDateTarget.field === 'dataFattura') {
                            return (
                              <div className="space-y-1 min-w-[125px]">
                                <input
                                  type="text"
                                  value={editDateValue}
                                  onChange={(e) => setEditDateValue(e.target.value)}
                                  placeholder="gg/mm/aaaa"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveInlineDate(order, 'dataFattura');
                                    else if (e.key === 'Escape') setEditingDateTarget(null);
                                  }}
                                  className="w-full px-1.5 py-0.5 text-[11px] font-mono border border-blue-400 rounded focus:outline-none bg-white"
                                />
                                <div className="flex items-center gap-1 justify-end">
                                  <button
                                    type="button"
                                    onClick={() => handleSaveInlineDate(order, 'dataFattura')}
                                    className="px-1.5 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                                  >
                                    Salva
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingDateTarget(null)}
                                    className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                                  >
                                    Annulla
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div className="space-y-1.5">
                              {/* Automatic Arretrati banner/badge if past years exist */}
                              {arretratiInfo.haArretrati && (
                                <div className="space-y-1">
                                  <div className="text-[10px] font-black text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded flex items-center justify-between gap-1 shadow-2xs">
                                    <span>⚠️ Arretrati {arretratiInfo.anniArretrati ? `(${arretratiInfo.anniArretrati})` : ''}</span>
                                  </div>

                                  {order.arretratiFatturati ? (
                                    <div className="p-1 bg-emerald-50 border border-emerald-300 rounded text-center">
                                      <div className="text-[10px] font-extrabold text-emerald-800 flex items-center justify-center gap-1">
                                        <Check className="w-3 h-3 stroke-[3]" />
                                        <span>Arretrati Fatturati</span>
                                      </div>
                                      <div className="text-[9px] font-mono text-emerald-700 flex items-center justify-center gap-1">
                                        <span>{order.dataFattura || 'Fatturato'}</span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingDateTarget({ orderId: order.id, field: 'dataFattura' });
                                            setEditDateValue(order.dataFattura || '');
                                          }}
                                          title="Modifica data fattura"
                                          className="text-slate-400 hover:text-blue-700 cursor-pointer"
                                        >
                                          <Edit2 className="w-2.5 h-2.5" />
                                        </button>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleToggleArretratiFatturati(order)}
                                        className="text-[9px] text-slate-500 hover:text-rose-700 underline block mx-auto mt-0.5 cursor-pointer"
                                        title="Annulla stato arretrati fatturati"
                                      >
                                        Annulla
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleFatturaArretrati(order)}
                                      className="w-full px-2 py-1 text-[11px] font-bold text-white bg-amber-600 hover:bg-amber-700 active:bg-amber-800 rounded shadow-2xs flex items-center justify-center gap-1 cursor-pointer transition"
                                      title="Fattura gli arretrati adesso (al prossimo ribaltamento rimarrà solo l'anno corrente)"
                                    >
                                      <Zap className="w-3 h-3 fill-white" />
                                      <span>Fattura Arretrati</span>
                                    </button>
                                  )}
                                </div>
                              )}

                              {/* Standard quarter billing for Q4 or when arretrati don't apply */}
                              {!arretratiInfo.haArretrati && (
                                canFatturare ? (
                                  order.dataFattura ? (
                                    <div className="font-mono text-slate-900 font-bold text-[11px] bg-amber-50 px-2 py-0.5 rounded border border-amber-300 flex items-center justify-between gap-1">
                                      <span>{order.dataFattura}</span>
                                      <div className="flex items-center gap-0.5">
                                        <button
                                          type="button"
                                          onClick={() => handleSetFatturazioneNow(order)}
                                          title="Aggiorna ad oggi"
                                          className="text-amber-700 hover:text-amber-900 cursor-pointer"
                                        >
                                          <Clock className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingDateTarget({ orderId: order.id, field: 'dataFattura' });
                                            setEditDateValue(order.dataFattura || '');
                                          }}
                                          title="Modifica data fattura"
                                          className="text-slate-400 hover:text-blue-700 cursor-pointer"
                                        >
                                          <Edit2 className="w-2.5 h-2.5" />
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleSetFatturazioneNow(order)}
                                        className="text-[10px] text-emerald-800 hover:text-emerald-950 underline font-bold cursor-pointer"
                                      >
                                        Imposta Fatturazione Oggi
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingDateTarget({ orderId: order.id, field: 'dataFattura' });
                                          setEditDateValue('');
                                        }}
                                        title="Inserisci data manualmente"
                                        className="p-0.5 text-slate-400 hover:text-blue-700 rounded cursor-pointer"
                                      >
                                        <Edit2 className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  )
                                ) : (
                                  <div>
                                    <span className="text-[10px] text-slate-400 italic font-semibold block">
                                      A Gennaio
                                    </span>
                                    <span className="text-[9px] text-slate-400 block">
                                      (Nessun arretrato)
                                    </span>
                                  </div>
                                )
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* 11. Finito (Sì/No - chiaro e mai troncato a "N") */}
                      <td className="py-2.5 px-3 align-top text-center min-w-[75px]">
                        <button
                          type="button"
                          onClick={() => handleUpdateFinito(order, order.finito === 'Sì' ? 'No' : 'Sì')}
                          className={`w-full min-w-[65px] px-2.5 py-1 text-xs font-bold rounded-md border transition text-center shadow-2xs cursor-pointer ${
                            order.finito === 'Sì'
                              ? 'bg-emerald-100 text-emerald-900 border-emerald-300 hover:bg-emerald-200'
                              : 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                          }`}
                          title="Clicca per cambiare tra Sì e No"
                        >
                          {order.finito === 'Sì' ? 'Sì' : 'No'}
                        </button>
                      </td>

                      {/* 12. Gestionale (Modifica e selezione rapida in linea senza aprire il modal) */}
                      <td className="py-2.5 px-3 align-top min-w-[130px]">
                        {editingGestionaleId === order.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={customGestionaleText}
                              onChange={(e) => setCustomGestionaleText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  handleUpdateGestionale(order, customGestionaleText);
                                } else if (e.key === 'Escape') {
                                  setEditingGestionaleId(null);
                                }
                              }}
                              autoFocus
                              placeholder="Nome gestionale..."
                              className="w-full px-1.5 py-0.5 text-[11px] font-bold text-slate-900 bg-white border border-blue-500 rounded focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleUpdateGestionale(order, customGestionaleText)}
                              className="p-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px]"
                              title="Salva gestionale"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGestionaleId(null)}
                              className="p-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded text-[10px]"
                              title="Annulla"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <select
                              value={order.gestionale || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__CUSTOM__') {
                                  setEditingGestionaleId(order.id);
                                  setCustomGestionaleText(order.gestionale || '');
                                } else {
                                  handleUpdateGestionale(order, val);
                                }
                              }}
                              className="w-full px-1.5 py-0.5 text-[11px] font-bold text-slate-900 bg-white border border-slate-300 rounded hover:border-slate-400 focus:border-blue-500 cursor-pointer"
                            >
                              <option value="" className="font-normal">- Non impostato -</option>
                              {usedGestionaliAll.length > 0 && (
                                <optgroup label="Suggeriti (già inseriti)">
                                  {usedGestionaliAll.map((g) => (
                                    <option key={`used-${g}`} value={g} className="font-bold">
                                      {g}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {standardOnlyGestionali.length > 0 && (
                                <optgroup label={usedGestionaliAll.length > 0 ? 'Altri gestionali comuni' : 'Gestionali comuni'}>
                                  {standardOnlyGestionali.map((g) => (
                                    <option key={`std-${g}`} value={g} className="font-bold">
                                      {g}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {order.gestionale &&
                                !usedGestionaliAll.some(
                                  (g) => g.toLowerCase() === order.gestionale?.trim().toLowerCase()
                                ) &&
                                !standardOnlyGestionali.some(
                                  (g) => g.toLowerCase() === order.gestionale?.trim().toLowerCase()
                                ) && (
                                  <option value={order.gestionale} className="font-bold">
                                    {order.gestionale}
                                  </option>
                                )}
                              <option value="__CUSTOM__" className="font-normal">✏️ Digita altro...</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGestionaleId(order.id);
                                setCustomGestionaleText(order.gestionale || '');
                              }}
                              className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded"
                              title="Modifica nome gestionale"
                            >
                              <Edit2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* 13. Note (Modifica rapida con clic diretto dalla tabella) */}
                      <td className="py-2.5 px-3 align-top min-w-[140px]">
                        {editingNoteId === order.id ? (
                          <div className="space-y-1">
                            <textarea
                              value={customNoteText}
                              onChange={(e) => setCustomNoteText(e.target.value)}
                              rows={2}
                              autoFocus
                              placeholder="Scrivi nota per l'ente..."
                              className="w-full p-1.5 text-[11px] border border-blue-400 rounded focus:outline-none bg-white text-slate-800 shadow-2xs"
                            />
                            <div className="flex items-center gap-1 justify-end">
                              <button
                                type="button"
                                onClick={() => handleSaveNote(order, customNoteText)}
                                className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                <Check className="w-2.5 h-2.5" /> Salva
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="px-1.5 py-0.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded text-[10px] cursor-pointer"
                              >
                                Annulla
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div
                            onClick={() => {
                              setEditingNoteId(order.id);
                              setCustomNoteText(order.note || '');
                            }}
                            className="group cursor-pointer p-1 rounded hover:bg-blue-50/70 transition border border-transparent hover:border-blue-200"
                            title="Clicca per modificare la nota"
                          >
                            <div className="flex items-start justify-between gap-1">
                              <div className="text-[11px] text-slate-700 line-clamp-2 max-w-[130px]">
                                {order.note || <span className="text-slate-400 italic">Nessuna nota (clicca)</span>}
                              </div>
                              <Edit2 className="w-2.5 h-2.5 text-slate-400 group-hover:text-blue-600 shrink-0 mt-0.5 opacity-60 group-hover:opacity-100" />
                            </div>
                          </div>
                        )}
                      </td>

                      {/* 13. Azioni Outlook */}
                      <td className="py-2.5 px-3 align-top text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => onOpenSendEmail(order)}
                            className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-md transition shadow-2xs"
                            title="Prepara o invia email Outlook per questo comune"
                          >
                            <Mail className="w-3.5 h-3.5 text-blue-600" />
                            <span>Mail</span>
                          </button>

                          <button
                            onClick={() => onEditOrder(order)}
                            className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 rounded transition"
                            title="Modifica ordine completo"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() =>
                              setDeleteConfirm({
                                mode: 'single',
                                orderId: order.id,
                                label: cleanName,
                              })
                            }
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition cursor-pointer"
                            title="Elimina voce"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal (Single / Multi-Select / Clear Quarter) */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-100 bg-rose-50/70 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {deleteConfirm.mode === 'single'
                      ? `Spostare ${deleteConfirm.label} nel Cestino?`
                      : `Spostare ${deleteConfirm.orderIds.length} voci selezionate nel Cestino?`}
                  </h3>
                  <p className="text-xs text-slate-600">
                    Potrai ripristinarle in qualsiasi momento dal pulsante Cestino
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-white/70 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              {deleteConfirm.mode === 'single' && (
                <p className="leading-relaxed">
                  Stai per spostare nel Cestino la scheda dell&apos;ente{' '}
                  <strong>{deleteConfirm.label}</strong> dal trimestre{' '}
                  <strong>
                    {TRIMESTRI.find((t) => t.id === currentQuarter)?.nome} {currentYear}
                  </strong>
                  .
                </p>
              )}

              {deleteConfirm.mode === 'selected' && (
                <p className="leading-relaxed">
                  Stai per spostare nel Cestino <strong>{deleteConfirm.orderIds.length}</strong>{' '}
                  {deleteConfirm.orderIds.length === 1 ? 'scheda selezionata' : 'schede selezionate'} da{' '}
                  <strong>
                    {TRIMESTRI.find((t) => t.id === currentQuarter)?.nome} {currentYear}
                  </strong>
                  .
                </p>
              )}

              <div className="bg-amber-50/80 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-900">
                Le voci eliminate finiscono nel <strong>Cestino</strong> (sincronizzato su Cloud): puoi
                ripristinarle al loro posto oppure eliminarle definitivamente da lì.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  onClick={handleExecuteDeleteConfirm}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {deleteConfirm.mode === 'single'
                      ? 'Sposta nel Cestino'
                      : `Sposta nel Cestino (${deleteConfirm.orderIds.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cestino (Trash Bin) Modal */}
      {isTrashModalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-3xl w-full overflow-hidden flex flex-col max-h-[88vh] animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4.5 h-4.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Cestino</h3>
                    <span className="px-2 py-0.5 text-[11px] font-mono font-bold rounded-full bg-slate-200 text-slate-800">
                      {trashedOrders.length} {trashedOrders.length === 1 ? 'voce' : 'voci'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Ripristina le voci eliminate nel rispettivo anno e trimestre oppure eliminale definitivamente.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsTrashModalOpen(false);
                  setConfirmPermanentIds(null);
                }}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search & Bulk Controls */}
            {trashedOrders.length > 0 && (
              <div className="px-5 py-3 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-2 w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={trashSearchTerm}
                    onChange={(e) => setTrashSearchTerm(e.target.value)}
                    placeholder="Cerca ente, anno o gestionale nel cestino..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {selectedTrashIds.size > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onRestoreOrders?.(Array.from(selectedTrashIds));
                          setSelectedTrashIds(new Set());
                          setConfirmPermanentIds(null);
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Ripristina selezionati ({selectedTrashIds.size})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmPermanentIds(Array.from(selectedTrashIds))}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Elimina definit. ({selectedTrashIds.size})</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onRestoreOrders?.(trashedOrders.map((o) => o.id));
                      setSelectedTrashIds(new Set());
                      setConfirmPermanentIds(null);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Ripristina tutto</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmPermanentIds(trashedOrders.map((o) => o.id))}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Svuota Cestino</span>
                  </button>
                </div>
              </div>
            )}

            {/* Inline Confirmation Banner for Permanent Deletion */}
            {confirmPermanentIds && confirmPermanentIds.length > 0 && (
              <div className="px-5 py-3 bg-rose-50 border-b border-rose-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-rose-900">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    Confermi l&apos;<strong>eliminazione definitiva</strong> di{' '}
                    <strong>{confirmPermanentIds.length}</strong>{' '}
                    {confirmPermanentIds.length === 1 ? 'voce' : 'voci'}? Non sarà più possibile
                    ripristinarle dal Cestino.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmPermanentIds(null)}
                    className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                  >
                    Annulla
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onPermanentDeleteOrders?.(confirmPermanentIds);
                      setConfirmPermanentIds(null);
                      setSelectedTrashIds(new Set());
                    }}
                    className="px-3 py-1 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
                  >
                    Conferma Elimina Definitivamente
                  </button>
                </div>
              </div>
            )}

            {/* Trash List Body */}
            <div className="flex-1 overflow-y-auto p-4">
              {trashedOrders.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <Trash2 className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-semibold text-slate-700">Il Cestino è vuoto</div>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Quando elimini uno o più ordini dalla tabella, compariranno qui pronti per essere
                    ripristinati in caso di necessità.
                  </p>
                </div>
              ) : filteredTrashedOrders.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Nessuna voce trovata nel cestino per &ldquo;{trashSearchTerm}&rdquo;.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 text-[11px] font-bold uppercase tracking-wider">
                        <th className="py-2 px-3 w-9 text-center">
                          <input
                            type="checkbox"
                            checked={
                              filteredTrashedOrders.length > 0 &&
                              filteredTrashedOrders.every((o) => selectedTrashIds.has(o.id))
                            }
                            onChange={() => {
                              const allSelected =
                                filteredTrashedOrders.length > 0 &&
                                filteredTrashedOrders.every((o) => selectedTrashIds.has(o.id));
                              setSelectedTrashIds((prev) => {
                                const next = new Set(prev);
                                if (allSelected) {
                                  filteredTrashedOrders.forEach((o) => next.delete(o.id));
                                } else {
                                  filteredTrashedOrders.forEach((o) => next.add(o.id));
                                }
                                return next;
                              });
                            }}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                            aria-label="Seleziona tutto nel cestino"
                          />
                        </th>
                        <th className="py-2 px-3">Ente / Comune</th>
                        <th className="py-2 px-3 whitespace-nowrap">Anno &amp; Trimestre</th>
                        <th className="py-2 px-3 whitespace-nowrap">Servizi / Anni</th>
                        <th className="py-2 px-3 whitespace-nowrap">Eliminato il</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Azioni</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTrashedOrders.map((item) => {
                        const qLabel =
                          TRIMESTRI.find((t) => t.id === item.trimestre)?.nome || item.trimestre;
                        const trashedDateLabel = item.cestinatoAt
                          ? new Date(item.cestinatoAt).toLocaleString('it-IT', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '-';
                        return (
                          <tr key={item.id} className="hover:bg-slate-50/80 transition">
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={selectedTrashIds.has(item.id)}
                                onChange={() =>
                                  setSelectedTrashIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(item.id)) next.delete(item.id);
                                    else next.add(item.id);
                                    return next;
                                  })
                                }
                                className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900">
                                {cleanComuneName(item.nomeComune)}
                              </div>
                              {item.gestionale && (
                                <span className="inline-block mt-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                  {item.gestionale}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="font-mono font-bold text-slate-800">
                                {item.annoCompetenza}
                              </span>
                              <span className="text-slate-500 ml-1.5 text-[11px]">· {qLabel}</span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600">
                              {item.anniAllineare || '-'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-slate-500 font-mono">
                              {trashedDateLabel}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onRestoreOrders?.([item.id])}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition cursor-pointer"
                                  title={`Ripristina in ${item.annoCompetenza} · ${qLabel}`}
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Ripristina</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmPermanentIds([item.id])}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-md transition cursor-pointer"
                                  title="Elimina definitivamente"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-500">
              <span>
                Il ripristino riporta la voce nel suo anno/trimestre originale con tutti i dati intatti.
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsTrashModalOpen(false);
                  setConfirmPermanentIds(null);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rollover Confirmation Modal */}
      {rolloverConfirm && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold">
                  {rolloverConfirm.type === 'quarter' ? '⏩' : '🎆'}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {rolloverConfirm.type === 'quarter'
                      ? 'Ribaltamento nel Prossimo Trimestre'
                      : `Ribaltamento nel Nuovo Anno ${rolloverConfirm.targetYear}`}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Generazione foglio di lavoro pulito per {rolloverConfirm.targetLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRolloverConfirm(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 space-y-1.5">
                <div className="font-bold text-blue-950 flex items-center justify-between">
                  <span>Periodo Attuale:</span>
                  <span className="font-mono text-blue-900">Anno {currentYear} ({currentQuarter})</span>
                </div>
                <div className="font-bold text-emerald-950 flex items-center justify-between">
                  <span>Nuovo Periodo Generato:</span>
                  <span className="font-mono text-emerald-900">{rolloverConfirm.targetLabel}</span>
                </div>
                <div className="font-bold text-slate-800 flex items-center justify-between pt-1 border-t border-blue-200/60">
                  <span>Nuovi Enti da Aggiungere:</span>
                  <span className="font-bold text-blue-800">
                    {rolloverConfirm.newCount} Comuni
                    {rolloverConfirm.alreadyPresentCount > 0 && (
                      <span className="text-emerald-700 font-semibold ml-1">
                        ({rolloverConfirm.alreadyPresentCount} già presenti restano intatti)
                      </span>
                    )}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-bold text-slate-900">Cosa accade durante il ribaltamento:</div>
                <ul className="space-y-1.5 text-slate-600">
                  <li className="flex items-start gap-2">
                    <span className="text-emerald-600 font-bold">✓</span>
                    <span><strong>Modalità non distruttiva:</strong> Eventuali enti già presenti nel periodo di destinazione restano intatti e i nuovi ricevono ID progressivi successivi.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-emerald-600 font-bold">✓</span>
                    <span><strong>Anagrafica mantenuta:</strong> Nomi enti, credenziali (MEF/SPID con user e password), referenti, telefoni, email e gestionali rimangono invariati.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-emerald-600 font-bold">✓</span>
                    <span><strong>Avanzamento anni automatico:</strong> Gli ordini con contratti pluriennali (es. 2026-2028) nel nuovo anno {rolloverConfirm.targetYear} avanzano a {rolloverConfirm.targetYear}-2028.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 font-bold">↺</span>
                    <span><strong>Materiale pulito:</strong> Tutte e 4 le voci (Non pagate, 003, Password, Export) vengono reimpostate su <strong>&quot;-&quot; (Da ricevere)</strong>.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 font-bold">↺</span>
                    <span><strong>Date azzerate:</strong> Data/ora attivazione, report e fatturazione vengono pulite per accogliere le nuove date.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-blue-600 font-bold">✓</span>
                    <span><strong>Stato riga:</strong> Reimpostato su &quot;In corso&quot;, pronto per le lavorazioni.</span>
                  </li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRolloverConfirm(null)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  onClick={handleExecuteRollover}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Conferma Ribaltamento Immediato</span>
                  <span>⏩</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick-Copy Floating Bar per Login (non bloccante) */}
      {accessToast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white p-3.5 rounded-xl shadow-2xl border border-slate-700 w-80 max-w-[92vw] animate-in slide-in-from-bottom-5 duration-200 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div className="text-xs">
                <div className="font-bold text-slate-100 leading-tight">
                  Accesso {accessToast.comune}
                </div>
                <div className="text-[10px] text-emerald-400 font-medium mt-0.5">
                  {accessToast.autoCopied === 'both'
                    ? '✓ User & Password copiati per Ditto! (Ctrl+V = User, 2° slot Ditto = Password)'
                    : accessToast.autoCopied === 'user'
                    ? '✓ Username già copiato! Premi Ctrl+V sul portale.'
                    : accessToast.autoCopied === 'pass'
                    ? '✓ Password già copiata! Premi Ctrl+V.'
                    : accessToast.tipo === 'SPID'
                    ? `Seleziona SPID ${accessToast.spidProvider || ''}`
                    : 'Portale aperto in nuova scheda.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAccessToast(null)}
              className="text-slate-400 hover:text-white p-1 rounded cursor-pointer"
              title="Chiudi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800">
            <button
              type="button"
              disabled={!accessToast.username}
              onClick={(e) => handleCopyField(accessToast.username, 'toast-user', e)}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                copiedField === 'toast-user'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
              }`}
              title={accessToast.username || 'Nessuno username'}
            >
              {copiedField === 'toast-user' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>User Copiato!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-blue-400" />
                  <span>Copia User</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!accessToast.password}
              onClick={(e) => handleCopyField(accessToast.password, 'toast-pass', e)}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                copiedField === 'toast-pass'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}
              title="Copia la password negli appunti"
            >
              {copiedField === 'toast-pass' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Pass Copiata!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copia Password</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <ImportExcelModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        currentYear={currentYear}
        currentQuarter={currentQuarter}
        existingOrders={orders}
        onConfirmImport={onImportOrders}
      />
    </div>
  );
};
