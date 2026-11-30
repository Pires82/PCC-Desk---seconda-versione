import React, { useState, useEffect, useMemo } from 'react';
import {
  Order,
  Trimestre,
  TRIMESTRI,
  TipoCredenziali,
  SpidProvider,
  StatoMaterialeConFareSenza,
  StatoSemplice,
  StatoExport,
  ReferenteItem,
  TelefonoItem,
  ServizioSpotItem,
} from '../types';
import {
  cleanComuneName,
  calcolaArretratiOrdine,
  calculateOrderEmailDates,
  getDataSituazioneTrimestre,
  COMMON_GESTIONALI,
  isServiceValuePurchased,
  isAllineamentoAcquistato,
  isScadenzeAcquistato,
} from '../utils/emailRenderer';
import {
  inferPeriodFromOrderDate,
  extractMaxOrderedYear,
} from '../utils/rolloverEngine';
import {
  X,
  Check,
  Plus,
  Trash2,
  Shield,
  User,
  Mail,
  Phone,
  GripVertical,
  Euro,
  Calendar,
  History,
  Search,
  RotateCcw,
  Send,
} from 'lucide-react';

interface OrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (order: Order, options?: { openActivationEmail?: boolean }) => void;
  initialOrder?: Order | null;
  currentYear?: number;
  currentQuarter?: Trimestre;
  allOrders?: Order[];
}

const QUARTER_SORT_RANK: Record<Trimestre, number> = {
  T1_APRILE: 1,
  T2_LUGLIO: 2,
  T3_OTTOBRE: 3,
  T4_GENNAIO: 4,
};

interface HistoricalComuneProfile {
  key: string;
  nomeComune: string;
  latestOrder: Order;
  sourceYear: number;
  sourceQuarterLabel: string;
  credenziali: Order['credenziali'];
  referenti: ReferenteItem[];
  emails: string[];
  telefoni: TelefonoItem[];
  gestionale: string;
  meseAcquisto?: string;
}

const SPID_PROVIDERS: SpidProvider[] = [
  'Poste Italiane',
  'InfoCert',
  'Aruba ID',
  'Namirial',
  'Register.it / SpidItalia',
  'Sielte',
  'Intesa',
  'TIM',
  'Lepida',
  'Altro',
];

export const OrderModal: React.FC<OrderModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialOrder,
  currentYear = 2026,
  currentQuarter = 'T1_APRILE',
  allOrders = [],
}) => {
  const [nomeComune, setNomeComune] = useState('');
  const [anniAllineare, setAnniAllineare] = useState('2026 - 2028');
  const [anniScadenze, setAnniScadenze] = useState('2026 - 2028');
  const [annoCompetenza, setAnnoCompetenza] = useState<number>(currentYear);
  const [trimestre, setTrimestre] = useState<Trimestre>(currentQuarter);

  // Servizi acquistati indipendentemente (Allineamento, Scadenze, Altri Servizi)
  const [allineamentoAcquistato, setAllineamentoAcquistato] = useState<boolean>(true);
  const [altriServiziAcquistato, setAltriServiziAcquistato] = useState<boolean>(false);

  // Servizio scadenze (Acquistato e Completato)
  const [scadenzeAcquistato, setScadenzeAcquistato] = useState<'Sì' | 'No'>('Sì');
  const [scadenzeCompletato, setScadenzeCompletato] = useState<'Sì' | 'No'>('No');
  const [hasEditedAnniScadenze, setHasEditedAnniScadenze] = useState<boolean>(false);

  // Servizi Spot aggiuntivi (850399)
  const [altriServizi, setAltriServizi] = useState<ServizioSpotItem[]>([]);

  // Data Inserimento & Costi Servizi (850252, 850354, 850244, 850399)
  const [dataInserimento, setDataInserimento] = useState(new Date().toISOString().split('T')[0]);
  const [importoArretrati, setImportoArretrati] = useState('');
  const [anniArretratiCosto, setAnniArretratiCosto] = useState('');
  const [importoAllineamento, setImportoAllineamento] = useState('');
  const [importoScadenze, setImportoScadenze] = useState('');
  const [altriServiziNome, setAltriServiziNome] = useState('');
  const [importoAltriServizi, setImportoAltriServizi] = useState('');

  // Credenziali
  const [tipoCredenziali, setTipoCredenziali] = useState<TipoCredenziali>('Standard');
  const [nomeUtente, setNomeUtente] = useState('');
  const [password, setPassword] = useState('');
  const [spidProvider, setSpidProvider] = useState<SpidProvider>('Poste Italiane');
  const [spidTelefonoOtp, setSpidTelefonoOtp] = useState('');
  const [spidNote, setSpidNote] = useState('');

  // Referenti molteplici
  const [referenti, setReferenti] = useState<ReferenteItem[]>([
    { id: '1', nome: '', ruolo: '' },
  ]);

  // Contatti molteplici (Emails e Telefoni con Intestatario)
  const [emails, setEmails] = useState<string[]>(['']);
  const [telefoni, setTelefoni] = useState<TelefonoItem[]>([
    { id: '1', numero: '', intestatario: '' },
  ]);

  // Drag & Drop state inside modal
  const [dragState, setDragState] = useState<{ list: 'ref' | 'email' | 'tel'; index: number } | null>(null);

  // Materiale (4 voci: all'inserimento nuovo ordine impostate automaticamente su 'No')
  const [nonPagate, setNonPagate] = useState<StatoMaterialeConFareSenza>('No');
  const [flusso003, setFlusso003] = useState<StatoMaterialeConFareSenza>('No');
  const [passwordRicevuta, setPasswordRicevuta] = useState<StatoSemplice>('No');
  const [exportRicevuto, setExportRicevuto] = useState<StatoExport>('No');
  const [exportData, setExportData] = useState('');

  // Attivazione & Step precedente & Report & Fattura & Finito & Gestionale & Note
  const [dataOraAttivazione, setDataOraAttivazione] = useState('');
  const [fattoStepPrecedente, setFattoStepPrecedente] = useState<StatoSemplice>('No');
  const [dataOraReport, setDataOraReport] = useState('');
  const [dataFattura, setDataFattura] = useState('');
  const [haArretrati, setHaArretrati] = useState(false);
  const [finito, setFinito] = useState<StatoSemplice>('No');
  const [gestionale, setGestionale] = useState('');
  const [isCustomGestionaleInput, setIsCustomGestionaleInput] = useState(false);
  const [meseAcquisto, setMeseAcquisto] = useState(
    () =>
      inferPeriodFromOrderDate(new Date().toISOString().split('T')[0], currentYear)
        ?.meseAcquistoLabel || '01/01 - 30/04 (1° Trimestre)'
  );
  const [note, setNote] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [recoveredBanner, setRecoveredBanner] = useState<{
    nomeComune: string;
    sourceYear: number;
    sourceQuarterLabel: string;
    hasPassword: boolean;
  } | null>(null);

  const autoFinestraAcquisto = useMemo(
    () => inferPeriodFromOrderDate(dataInserimento, annoCompetenza),
    [dataInserimento, annoCompetenza]
  );

  // Gestionali precedentemente inseriti negli ordini + gestionali comuni
  const usedGestionali = useMemo(() => {
    const seen = new Map<string, string>();
    for (const o of allOrders) {
      const raw = (o.gestionale || '').trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, raw);
      }
    }
    return Array.from(seen.values()).sort((a, b) =>
      a.localeCompare(b, 'it', { sensitivity: 'base' })
    );
  }, [allOrders]);

  const standardOnlyGestionali = useMemo(() => {
    const usedKeys = new Set(usedGestionali.map((g) => g.toLowerCase()));
    return COMMON_GESTIONALI.filter((g) => !usedKeys.has(g.toLowerCase()));
  }, [usedGestionali]);

  const allDropdownGestionaliKeys = useMemo(() => {
    return new Set(
      [...usedGestionali, ...COMMON_GESTIONALI].map((g) => g.trim().toLowerCase())
    );
  }, [usedGestionali]);

  const historicalComuni = useMemo<HistoricalComuneProfile[]>(() => {
    const grouped = new Map<string, Order[]>();
    for (const o of allOrders) {
      if (o.cestinato) continue;
      if (initialOrder && o.id === initialOrder.id) continue;
      const cleanName = cleanComuneName(o.nomeComune);
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      const arr = grouped.get(key) || [];
      arr.push(o);
      grouped.set(key, arr);
    }

    const profiles: HistoricalComuneProfile[] = [];
    grouped.forEach((list, key) => {
      const sorted = [...list].sort((a, b) => {
        const yearDiff = (b.annoCompetenza || 0) - (a.annoCompetenza || 0);
        if (yearDiff !== 0) return yearDiff;
        const qDiff =
          (QUARTER_SORT_RANK[b.trimestre] || 0) - (QUARTER_SORT_RANK[a.trimestre] || 0);
        if (qDiff !== 0) return qDiff;
        return (b.dataInserimento || '').localeCompare(a.dataInserimento || '');
      });

      const latest = sorted[0];
      const latestCred = latest.credenziali || { tipo: 'MEF', nomeUtente: '', password: '' };
      const bestCredOrder =
        sorted.find(
          (o) =>
            Boolean(o.credenziali?.password?.trim()) &&
            Boolean(o.credenziali?.nomeUtente?.trim())
        ) ||
        sorted.find((o) => Boolean(o.credenziali?.password?.trim())) ||
        sorted.find((o) => Boolean(o.credenziali?.nomeUtente?.trim())) ||
        latest;

      const credenziali: Order['credenziali'] =
        latestCred.password?.trim() && latestCred.nomeUtente?.trim()
          ? { ...latestCred }
          : {
              ...(bestCredOrder.credenziali || latestCred),
              tipo: latestCred.tipo || bestCredOrder.credenziali?.tipo || 'MEF',
              nomeUtente:
                latestCred.nomeUtente?.trim() || bestCredOrder.credenziali?.nomeUtente || '',
              password:
                latestCred.password?.trim() || bestCredOrder.credenziali?.password || '',
            };

      const bestReferenti =
        sorted.find(
          (o) =>
            o.referenti &&
            o.referenti.some((r) => r.nome.trim() && r.nome.trim() !== 'Ufficio Tributi')
        )?.referenti ||
        sorted.find((o) => o.referenti && o.referenti.some((r) => r.nome.trim()))?.referenti ||
        [];

      const bestEmails =
        sorted.find(
          (o) =>
            o.emails &&
            o.emails.some((em) => em.trim() && em.trim() !== 'tributi@comune.ente.it')
        )?.emails ||
        sorted.find((o) => o.emails && o.emails.some((em) => em.trim()))?.emails ||
        [];

      const bestTelefoni =
        sorted.find((o) => o.telefoni && o.telefoni.some((t) => t.numero.trim()))?.telefoni || [];

      const bestGestionale =
        sorted.find((o) => Boolean(o.gestionale?.trim()))?.gestionale?.trim() || '';

      const bestMeseAcquisto =
        sorted.find((o) => Boolean(o.meseAcquisto?.trim()))?.meseAcquisto || undefined;

      const qLabel =
        TRIMESTRI.find((t) => t.id === latest.trimestre)?.nome || latest.trimestre;

      profiles.push({
        key,
        nomeComune: cleanComuneName(latest.nomeComune),
        latestOrder: latest,
        sourceYear: latest.annoCompetenza,
        sourceQuarterLabel: qLabel,
        credenziali,
        referenti: bestReferenti.filter((r) => r.nome.trim()),
        emails: bestEmails.filter((em) => em.trim()),
        telefoni: bestTelefoni.filter((t) => t.numero.trim()),
        gestionale: bestGestionale,
        meseAcquisto: bestMeseAcquisto,
      });
    });

    return profiles.sort((a, b) =>
      a.nomeComune.localeCompare(b.nomeComune, 'it', { sensitivity: 'base' })
    );
  }, [allOrders, initialOrder]);

  const filteredHistoricalComuni = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return historicalComuni;
    return historicalComuni.filter(
      (p) =>
        p.nomeComune.toLowerCase().includes(q) ||
        String(p.sourceYear).includes(q) ||
        (p.gestionale || '').toLowerCase().includes(q)
    );
  }, [historicalComuni, historySearch]);

  const matchedByTypedName = useMemo(() => {
    if (initialOrder) return null;
    const typed = cleanComuneName(nomeComune).trim().toLowerCase();
    if (typed.length < 2) return null;
    return historicalComuni.find((p) => p.key === typed) || null;
  }, [initialOrder, nomeComune, historicalComuni]);

  const applyHistoricalProfile = (profile: HistoricalComuneProfile) => {
    setNomeComune(profile.nomeComune);
    setTipoCredenziali(profile.credenziali.tipo === 'SPID' ? 'SPID' : 'MEF');
    setNomeUtente(profile.credenziali.nomeUtente || '');
    setPassword(profile.credenziali.password || '');
    if (profile.credenziali.spidProvider) {
      setSpidProvider(profile.credenziali.spidProvider);
    }
    setSpidTelefonoOtp(profile.credenziali.spidTelefonoOtp || '');
    setSpidNote(profile.credenziali.spidNote || '');

    setReferenti(
      profile.referenti.length > 0
        ? profile.referenti.map((r, idx) => ({
            id: r.id || `REF-${Date.now()}-${idx}`,
            nome: r.nome,
            ruolo: r.ruolo || '',
          }))
        : [{ id: '1', nome: '', ruolo: 'Responsabile Tributi' }]
    );

    setEmails(profile.emails.length > 0 ? [...profile.emails] : ['']);
    setTelefoni(
      profile.telefoni.length > 0
        ? profile.telefoni.map((t, idx) => ({
            id: t.id || `TEL-${Date.now()}-${idx}`,
            numero: t.numero,
            intestatario: t.intestatario || '',
          }))
        : [{ id: '1', numero: '', intestatario: '' }]
    );

    if (profile.gestionale) {
      setGestionale(profile.gestionale);
      setIsCustomGestionaleInput(
        !allDropdownGestionaliKeys.has(profile.gestionale.trim().toLowerCase())
      );
    }

    setErrorMessage(null);
    setRecoveredBanner({
      nomeComune: profile.nomeComune,
      sourceYear: profile.sourceYear,
      sourceQuarterLabel: profile.sourceQuarterLabel,
      hasPassword: Boolean(profile.credenziali.password?.trim()),
    });
  };

  useEffect(() => {
    if (initialOrder) {
      setNomeComune(cleanComuneName(initialOrder.nomeComune));
      const hasAllin = isAllineamentoAcquistato(initialOrder);
      const hasScad = isScadenzeAcquistato(initialOrder);
      const hasAltri = Boolean(
        (initialOrder.altriServizi && initialOrder.altriServizi.length > 0) ||
          initialOrder.costiServizi?.altriServiziNome?.trim() ||
          (Number(initialOrder.costiServizi?.importoAltriServizi) || 0) > 0
      );

      setAllineamentoAcquistato(hasAllin);
      setAnniAllineare(hasAllin ? initialOrder.anniAllineare || '' : '');
      setScadenzeAcquistato(hasScad ? 'Sì' : 'No');
      setAnniScadenze(
        hasScad
          ? initialOrder.anniScadenze || String(initialOrder.annoCompetenza || currentYear)
          : 'Non acquistato'
      );
      setAnnoCompetenza(initialOrder.annoCompetenza || currentYear);
      setTrimestre(initialOrder.trimestre || currentQuarter);

      // Servizio scadenze
      setScadenzeCompletato(hasScad ? initialOrder.servizioScadenze?.completato || 'No' : 'No');
      setHasEditedAnniScadenze(true);
      setAltriServiziAcquistato(hasAltri);

      // Servizi spot & Costi
      setAltriServizi(initialOrder.altriServizi ? initialOrder.altriServizi.map((s) => ({ ...s })) : []);
      setDataInserimento(initialOrder.dataInserimento || new Date().toISOString().split('T')[0]);
      setImportoArretrati(
        initialOrder.costiServizi?.importoArretrati ? String(initialOrder.costiServizi.importoArretrati) : ''
      );
      setAnniArretratiCosto(
        initialOrder.costiServizi?.anniArretratiCosto || initialOrder.anniArretrati || ''
      );
      setImportoAllineamento(
        initialOrder.costiServizi?.importoAllineamento ? String(initialOrder.costiServizi.importoAllineamento) : ''
      );
      setImportoScadenze(
        initialOrder.costiServizi?.importoScadenze ? String(initialOrder.costiServizi.importoScadenze) : ''
      );
      setAltriServiziNome(initialOrder.costiServizi?.altriServiziNome || '');
      setImportoAltriServizi(
        initialOrder.costiServizi?.importoAltriServizi ? String(initialOrder.costiServizi.importoAltriServizi) : ''
      );

      // Credenziali
      setTipoCredenziali(initialOrder.credenziali?.tipo || 'Standard');
      setNomeUtente(initialOrder.credenziali?.nomeUtente || '');
      setPassword(initialOrder.credenziali?.password || '');
      setSpidProvider(initialOrder.credenziali?.spidProvider || 'Poste Italiane');
      setSpidTelefonoOtp(initialOrder.credenziali?.spidTelefonoOtp || '');
      setSpidNote(initialOrder.credenziali?.spidNote || '');

      // Referenti
      setReferenti(
        initialOrder.referenti && initialOrder.referenti.length > 0
          ? initialOrder.referenti
          : [{ id: '1', nome: '', ruolo: '' }]
      );

      // Emails & Telefoni
      setEmails(
        initialOrder.emails && initialOrder.emails.length > 0
          ? initialOrder.emails
          : ['']
      );
      setTelefoni(
        initialOrder.telefoni && initialOrder.telefoni.length > 0
          ? initialOrder.telefoni
          : [{ id: '1', numero: '', intestatario: '' }]
      );

      // Materiale
      setNonPagate(initialOrder.materiale?.nonPagate || '-');
      setFlusso003(initialOrder.materiale?.flusso003 || '-');
      setPasswordRicevuta(initialOrder.materiale?.passwordRicevuta || '-');
      setExportRicevuto(initialOrder.materiale?.exportRicevuto || '-');
      setExportData(initialOrder.materiale?.exportData || '');

      // Nuovi campi
      setDataOraAttivazione(initialOrder.dataOraAttivazione || '');
      setFattoStepPrecedente(initialOrder.fattoStepPrecedente || 'No');
      setDataOraReport(initialOrder.dataOraReport || '');
      setDataFattura(initialOrder.dataFattura || '');
      setHaArretrati(initialOrder.haArretrati ?? false);
      setFinito(initialOrder.finito || 'No');
      const initDate = initialOrder.dataInserimento || new Date().toISOString().split('T')[0];
      const initCompYear = initialOrder.annoCompetenza || currentYear;
      const initGest = (initialOrder.gestionale || '').trim();
      setGestionale(initGest);
      setIsCustomGestionaleInput(
        Boolean(initGest && !allDropdownGestionaliKeys.has(initGest.toLowerCase()))
      );
      setMeseAcquisto(
        inferPeriodFromOrderDate(initDate, initCompYear)?.meseAcquistoLabel ||
          initialOrder.meseAcquisto ||
          '01/01 - 30/04 (1° Trimestre)'
      );
      setNote(initialOrder.note || '');
      setErrorMessage(null);
    } else {
      // New Order defaults
      const todayIso = new Date().toISOString().split('T')[0];
      setNomeComune('');
      setAllineamentoAcquistato(true);
      setAnniAllineare('2026 - 2028');
      setScadenzeAcquistato('Sì');
      setAnniScadenze('2026 - 2028');
      setAltriServiziAcquistato(false);
      setAnnoCompetenza(currentYear);
      setTrimestre(currentQuarter);

      setScadenzeCompletato('No');
      setHasEditedAnniScadenze(false);
      setAltriServizi([]);
      setDataInserimento(todayIso);
      setImportoArretrati('');
      setAnniArretratiCosto('');
      setImportoAllineamento('');
      setImportoScadenze('');
      setAltriServiziNome('');
      setImportoAltriServizi('');

      setTipoCredenziali('Standard');
      setNomeUtente('');
      setPassword('');
      setSpidProvider('Poste Italiane');
      setSpidTelefonoOtp('');
      setSpidNote('');

      setReferenti([{ id: '1', nome: '', ruolo: 'Responsabile Tributi' }]);
      setEmails(['']);
      setTelefoni([{ id: '1', numero: '', intestatario: '' }]);

      setNonPagate('No');
      setFlusso003('No');
      setPasswordRicevuta('No');
      setExportRicevuto('No');
      setExportData('');

      setDataOraAttivazione('');
      setFattoStepPrecedente('No');
      setDataOraReport('');
      setDataFattura('');
      setHaArretrati(false);
      setFinito('No');
      setGestionale('');
      setIsCustomGestionaleInput(false);
      setMeseAcquisto(
        inferPeriodFromOrderDate(todayIso, currentYear)?.meseAcquistoLabel ||
          '01/01 - 30/04 (1° Trimestre)'
      );
      setNote('');
      setErrorMessage(null);
      setHistorySearch('');
      setRecoveredBanner(null);
    }
  }, [initialOrder, isOpen, currentYear, currentQuarter, allDropdownGestionaliKeys]);

  useEffect(() => {
    if (isOpen && initialOrder) {
      setHistorySearch('');
      setRecoveredBanner(null);
    }
  }, [isOpen, initialOrder]);

  if (!isOpen) return null;

  // Handlers for dynamic lists
  const handleAddReferente = () => {
    setReferenti([...referenti, { id: Date.now().toString(), nome: '', ruolo: '' }]);
  };

  const handleRemoveReferente = (index: number) => {
    if (referenti.length <= 1) return;
    setReferenti(referenti.filter((_, i) => i !== index));
  };

  const handleReferenteChange = (index: number, field: 'nome' | 'ruolo', value: string) => {
    const updated = [...referenti];
    updated[index][field] = value;
    setReferenti(updated);
  };

  const handleAddEmail = () => {
    setEmails([...emails, '']);
  };

  const handleRemoveEmail = (index: number) => {
    if (emails.length <= 1) return;
    setEmails(emails.filter((_, i) => i !== index));
  };

  const handleEmailChange = (index: number, val: string) => {
    const updated = [...emails];
    updated[index] = val;
    setEmails(updated);
  };

  const handleAddTelefono = () => {
    setTelefoni([...telefoni, { id: Date.now().toString(), numero: '', intestatario: '' }]);
  };

  const handleRemoveTelefono = (index: number) => {
    if (telefoni.length <= 1) return;
    setTelefoni(telefoni.filter((_, i) => i !== index));
  };

  const handleTelefonoChange = (index: number, field: 'numero' | 'intestatario', val: string) => {
    const updated = [...telefoni];
    updated[index][field] = val;
    setTelefoni(updated);
  };

  const handleAddSpotService = () => {
    setAltriServizi([
      ...altriServizi,
      { id: `SPOT-${Date.now().toString().slice(-5)}`, nome: '', valore: String(annoCompetenza), importo: 0, completato: 'No' },
    ]);
  };

  const handleSpotServiceChange = (
    index: number,
    field: keyof ServizioSpotItem,
    val: string | number
  ) => {
    const updated = [...altriServizi];
    updated[index] = { ...updated[index], [field]: val };
    setAltriServizi(updated);
  };

  const handleRemoveSpotService = (index: number) => {
    setAltriServizi(altriServizi.filter((_, i) => i !== index));
  };

  const handleReorderList = (list: 'ref' | 'email' | 'tel', fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    if (list === 'ref') {
      const next = [...referenti];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setReferenti(next);
    } else if (list === 'email') {
      const next = [...emails];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setEmails(next);
    } else if (list === 'tel') {
      const next = [...telefoni];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setTelefoni(next);
    }
  };

  const handleSetAttivazioneNow = () => {
    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    const tStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    setDataOraAttivazione(`${dStr} ${tStr}`);
  };

  const handleSetReportNow = () => {
    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    const tStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    setDataOraReport(`${dStr} ${tStr}`);
  };

  const saveOrder = (openActivationEmail: boolean) => {
    const cleanName = cleanComuneName(nomeComune);
    if (!cleanName) {
      setErrorMessage('Per favore inserisci il Nome dell\'Ente prima di salvare.');
      return;
    }

    const cleanEmails = emails.map((m) => m.trim()).filter((m) => m.length > 0);
    if (openActivationEmail && cleanEmails.length === 0) {
      setErrorMessage(
        'Per inviare la mail di attivazione inserisci almeno un indirizzo email valido nella sezione Contatti, oppure usa "Salva Scheda Ente".'
      );
      return;
    }
    const cleanTelefoni = telefoni.filter((t) => t.numero.trim().length > 0);
    const cleanReferenti = referenti.filter((r) => r.nome.trim().length > 0);

    const parseAmt = (v: string) => {
      const n = parseFloat((v || '').replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
    };

    const cleanAltri = altriServiziAcquistato
      ? altriServizi
          .filter((s) => s.nome.trim().length > 0)
          .map((s) => ({
            ...s,
            nome: s.nome.trim(),
            valore: (s.valore || '').trim(),
            importo: parseFloat(String(s.importo || 0).replace(',', '.')) || 0,
          }))
      : [];

    const hasAllineamento = allineamentoAcquistato;
    const hasScadenze = scadenzeAcquistato === 'Sì';
    const hasCostAltri =
      altriServiziAcquistato &&
      (altriServiziNome.trim().length > 0 || parseAmt(importoAltriServizi) > 0);
    const hasAltri = cleanAltri.length > 0 || hasCostAltri;

    if (hasAllineamento && !isServiceValuePurchased(anniAllineare)) {
      setErrorMessage(
        'Inserisci gli "Anni Allineamento" (es. 2026 - 2028) oppure disattiva il servizio Allineamento se non acquistato.'
      );
      return;
    }

    if (altriServiziAcquistato && !hasAltri) {
      setErrorMessage(
        'Hai selezionato "Altri Servizi (850399)": inserisci il nome del servizio spot oppure deselezionalo.'
      );
      return;
    }

    if (!hasAllineamento && !hasScadenze && !hasAltri) {
      setErrorMessage(
        'Seleziona almeno un servizio acquistato tra Allineamento, Servizio Scadenze o Altri Servizi.'
      );
      return;
    }

    const effectiveAnniAllineare = hasAllineamento ? anniAllineare.trim() : '-';
    const effectiveAnniScadenze = hasScadenze
      ? isServiceValuePurchased(anniScadenze)
        ? anniScadenze.trim()
        : String(annoCompetenza)
      : 'Non acquistato';

    const baseRigaStato = initialOrder?.rigaStato || 'InCorso';
    const resolvedRigaStato =
      finito === 'Sì' && baseRigaStato !== 'Annullato'
        ? 'Completato'
        : finito !== 'Sì' && baseRigaStato === 'Completato'
        ? 'InCorso'
        : baseRigaStato;
    const resolvedRigaCompletata = resolvedRigaStato === 'Completato';
    const resolvedRigaAnnullata = resolvedRigaStato === 'Annullato';
    const resolvedRigaInAttesa = resolvedRigaStato === 'InAttesaOrdine';
    const resolvedStato =
      resolvedRigaStato === 'Completato'
        ? 'Completato'
        : resolvedRigaStato === 'Annullato'
        ? 'Annullato'
        : resolvedRigaStato === 'InAttesaOrdine'
        ? 'In attesa ordine'
        : resolvedRigaStato === 'InLavorazione'
        ? 'In lavorazione'
        : baseRigaStato === 'Completato' || initialOrder?.stato === 'Completato'
        ? dataOraAttivazione.trim()
          ? 'Servizio attivo'
          : 'In attesa materiale'
        : initialOrder?.stato || (dataOraAttivazione.trim() ? 'Servizio attivo' : 'In attesa materiale');

    const effectiveDataInserimento =
      dataInserimento || (initialOrder ? initialOrder.dataInserimento : new Date().toISOString().split('T')[0]);
    const resolvedFinestra = inferPeriodFromOrderDate(effectiveDataInserimento, annoCompetenza);
    const resolvedMeseAcquisto = resolvedFinestra?.meseAcquistoLabel || meseAcquisto;

    const existingIds = new Set(allOrders.map((o) => o.id));
    const qPrefix = trimestre.slice(0, 2);
    let generatedNewId = `ORD-${annoCompetenza}-${qPrefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    while (existingIds.has(generatedNewId)) {
      generatedNewId = `ORD-${annoCompetenza}-${qPrefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    }

    const detectedArretrati = calcolaArretratiOrdine(
      {
        anniAllineare: effectiveAnniAllineare,
        anniScadenze: effectiveAnniScadenze,
        servizioScadenze: {
          acquistato: hasScadenze ? 'Sì' : 'No',
          completato: hasScadenze ? scadenzeCompletato : 'No',
        },
        anniArretrati: anniArretratiCosto.trim(),
        haArretrati,
      },
      annoCompetenza
    );
    const effectiveHaArretrati = haArretrati || detectedArretrati.haArretrati;

    const savedOrder: Order = {
      id: initialOrder ? initialOrder.id : generatedNewId,
      nomeComune: cleanName,
      anniAllineare: effectiveAnniAllineare,
      anniScadenze: effectiveAnniScadenze,
      annoCompetenza,
      trimestre,
      servizioScadenze: {
        acquistato: hasScadenze ? 'Sì' : 'No',
        completato: hasScadenze ? scadenzeCompletato : 'No',
      },
      altriServizi: cleanAltri,
      costiServizi: {
        importoArretrati: parseAmt(importoArretrati),
        anniArretratiCosto: anniArretratiCosto.trim(),
        importoAllineamento: hasAllineamento ? parseAmt(importoAllineamento) : 0,
        importoScadenze: hasScadenze ? parseAmt(importoScadenze) : 0,
        altriServiziNome: altriServiziAcquistato ? altriServiziNome.trim() : '',
        importoAltriServizi: altriServiziAcquistato ? parseAmt(importoAltriServizi) : 0,
      },
      credenziali: {
        tipo: tipoCredenziali,
        nomeUtente: nomeUtente.trim(),
        password: password.trim(),
        spidProvider: tipoCredenziali === 'SPID' ? spidProvider : undefined,
        spidTelefonoOtp: tipoCredenziali === 'SPID' ? spidTelefonoOtp.trim() : undefined,
        spidNote: tipoCredenziali === 'SPID' ? spidNote.trim() : undefined,
      },
      referenti: cleanReferenti.length > 0 ? cleanReferenti : [{ id: '1', nome: 'Ufficio Tributi', ruolo: '' }],
      emails: cleanEmails.length > 0 ? cleanEmails : ['tributi@comune.ente.it'],
      telefoni: cleanTelefoni,
      materiale: {
        nonPagate,
        flusso003,
        passwordRicevuta,
        exportRicevuto,
        exportData:
          exportRicevuto === 'In elaborazione'
            ? exportData.trim() || new Date().toLocaleDateString('it-IT')
            : undefined,
      },
      dataOraInizioLavorazione: initialOrder?.dataOraInizioLavorazione,
      dataOraAttivazione: dataOraAttivazione.trim() || undefined,
      fattoStepPrecedente,
      dataOraReport: dataOraReport.trim() || undefined,
      dataFattura: dataFattura.trim() || undefined,
      haArretrati: effectiveHaArretrati,
      arretratiFatturati: initialOrder?.arretratiFatturati,
      anniArretrati:
        anniArretratiCosto.trim() ||
        detectedArretrati.anniArretrati ||
        initialOrder?.anniArretrati,
      finito,
      gestionale: gestionale.trim() || undefined,
      meseAcquisto: resolvedMeseAcquisto,
      note: note.trim() || undefined,
      rigaStato: resolvedRigaStato,
      rigaCompletata: resolvedRigaCompletata,
      rigaAnnullata: resolvedRigaAnnullata,
      rigaInAttesaOrdine: resolvedRigaInAttesa,
      dataScadenzaMateriale: initialOrder?.dataScadenzaMateriale,
      dataInserimento: effectiveDataInserimento,
      stato: resolvedStato,
      ultimoInvio: initialOrder?.ultimoInvio,
      ultimoSollecitoAt: initialOrder?.ultimoSollecitoAt,
      stepSequenzaCompletato: initialOrder?.stepSequenzaCompletato,
      storicoModifiche: initialOrder?.storicoModifiche,
      cestinato: initialOrder?.cestinato,
      cestinatoAt: initialOrder?.cestinatoAt,
    };

    onSave(savedOrder, { openActivationEmail });
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveOrder(false);
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-3xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {initialOrder ? `Modifica Scheda Ente ${initialOrder.id}` : 'Nuovo Ordine · Solo Anagrafica Ente'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {initialOrder
                ? 'Gestione allineamento, correzione scadenze, credenziali portale, referenti, contatti, materiale, avanzamento, report e fatturazione.'
                : 'Inserisci anagrafica, servizi, referenti e contatti. Puoi anche inviare subito (facoltativamente) la mail di attivazione; credenziali, materiale, report e fatturazione si gestiscono in seguito.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error message banner */}
        {errorMessage && (
          <div className="bg-rose-50 text-rose-800 px-6 py-2.5 text-xs font-bold border-b border-rose-200 flex items-center justify-between">
            <span>⚠ {errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-rose-500 hover:text-rose-800"
            >
              ✕
            </button>
          </div>
        )}

        {/* Modal Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-6 overflow-y-auto flex-1 text-xs">
          {/* Recupera Anagrafiche + Password da Anni Precedenti (solo su Nuovo Ordine) */}
          {!initialOrder && historicalComuni.length > 0 && (
            <div className="p-3.5 bg-indigo-50/80 border border-indigo-200 rounded-xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <History className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-indigo-950 text-xs">
                      Cliente già gestito in passato? Recupera Anagrafiche + Password
                    </div>
                    <div className="text-[11px] text-indigo-700">
                      Importa automaticamente credenziali (MEF/SPID), password, referenti, email, telefoni e gestionale dall&apos;ultimo anno elaborato.
                    </div>
                  </div>
                </div>
                <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded-full bg-white text-indigo-800 border border-indigo-200">
                  {historicalComuni.length} Comuni in storico
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-indigo-400" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Filtra Comune o anno (es. Desio, 2024)..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>

                <select
                  value=""
                  onChange={(e) => {
                    const selected = historicalComuni.find((p) => p.key === e.target.value);
                    if (selected) applyHistoricalProfile(selected);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-indigo-300 rounded-lg text-slate-800 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  <option value="">
                    -- Seleziona Comune per recuperare dati ({filteredHistoricalComuni.length}) --
                  </option>
                  {filteredHistoricalComuni.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.nomeComune} · Ultimo: {p.sourceYear} ({p.sourceQuarterLabel})
                      {p.credenziali.password ? ' · Pass ✓' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Confirmation Banner when historical profile was loaded */}
          {recoveredBanner && (
            <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center justify-between gap-3 text-xs text-emerald-950">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Dati recuperati per <strong>{recoveredBanner.nomeComune}</strong> dall&apos;elaborazione{' '}
                  <strong>
                    {recoveredBanner.sourceYear} ({recoveredBanner.sourceQuarterLabel})
                  </strong>
                  {recoveredBanner.hasPassword
                    ? ' (anagrafiche + credenziali e password inclusi).'
                    : ' (anagrafiche e contatti caricati).'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRecoveredBanner(null)}
                className="text-emerald-700 hover:text-emerald-950 p-1 rounded cursor-pointer"
                title="Chiudi avviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Sezione 1: Ente & Servizi Acquistati */}
          <div className="space-y-3">
            <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1">
              1. Ente e Servizi (Allineamento & Scadenze)
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">
                  Nome Ente *
                </label>
                <input
                  type="text"
                  required
                  placeholder="es. Sant'Elpidio a Mare oppure Cernusco sul Naviglio"
                  value={nomeComune}
                  onChange={(e) => {
                    setNomeComune(e.target.value);
                    setErrorMessage(null);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-bold"
                />

                {matchedByTypedName &&
                  recoveredBanner?.nomeComune.toLowerCase() !== matchedByTypedName.key && (
                    <div className="mt-2 p-2.5 bg-indigo-50 border border-indigo-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] text-indigo-950">
                        Trovato storico per <strong>{matchedByTypedName.nomeComune}</strong> ·
                        Ultimo anno: <strong>{matchedByTypedName.sourceYear}</strong> (
                        {matchedByTypedName.sourceQuarterLabel})
                        {matchedByTypedName.credenziali.password ? ' · Password salvata ✓' : ''}
                      </div>
                      <button
                        type="button"
                        onClick={() => applyHistoricalProfile(matchedByTypedName)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-[11px] font-bold transition cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Recupera Anagrafiche + Password</span>
                      </button>
                    </div>
                  )}
              </div>

              {/* Selezione Servizi Acquistati (Allineamento, Scadenze, Altri Servizi - anche singolarmente) */}
              <div className="md:col-span-3 p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                    Servizi Acquistati nell&apos;Ordine *
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Puoi acquistare anche solo Scadenze, solo Altri Servizi oppure più servizi insieme.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {/* Toggle 1: Allineamento */}
                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = !allineamentoAcquistato;
                      setAllineamentoAcquistato(nextVal);
                      setErrorMessage(null);
                      if (nextVal && !isServiceValuePurchased(anniAllineare)) {
                        setAnniAllineare(
                          isServiceValuePurchased(anniScadenze)
                            ? anniScadenze
                            : `${annoCompetenza} - ${annoCompetenza + 2}`
                        );
                      }
                      if (!nextVal) {
                        setImportoAllineamento('');
                      }
                    }}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-bold transition cursor-pointer ${
                      allineamentoAcquistato
                        ? 'bg-blue-50 border-blue-400 text-blue-950 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    <span>Allineamento (850354)</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                        allineamentoAcquistato
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {allineamentoAcquistato ? 'Acquistato' : 'Escluso'}
                    </span>
                  </button>

                  {/* Toggle 2: Scadenze */}
                  <button
                    type="button"
                    onClick={() => {
                      const nextOn = scadenzeAcquistato !== 'Sì';
                      setErrorMessage(null);
                      if (nextOn) {
                        setScadenzeAcquistato('Sì');
                        if (!isServiceValuePurchased(anniScadenze)) {
                          setAnniScadenze(
                            allineamentoAcquistato && isServiceValuePurchased(anniAllineare)
                              ? anniAllineare
                              : `${annoCompetenza} - ${annoCompetenza + 2}`
                          );
                        }
                      } else {
                        setScadenzeAcquistato('No');
                        setScadenzeCompletato('No');
                        setAnniScadenze('Non acquistato');
                        setImportoScadenze('');
                      }
                    }}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-bold transition cursor-pointer ${
                      scadenzeAcquistato === 'Sì'
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-950 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    <span>Scadenze (850244)</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                        scadenzeAcquistato === 'Sì'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {scadenzeAcquistato === 'Sì' ? 'Acquistato' : 'Escluso'}
                    </span>
                  </button>

                  {/* Toggle 3: Altri Servizi / Spot */}
                  <button
                    type="button"
                    onClick={() => {
                      const nextOn = !altriServiziAcquistato;
                      setAltriServiziAcquistato(nextOn);
                      setErrorMessage(null);
                      if (nextOn) {
                        if (altriServizi.length === 0 && !altriServiziNome.trim()) {
                          setAltriServizi([
                            {
                              id: `SPOT-${Date.now().toString().slice(-5)}`,
                              nome: '',
                              valore: String(annoCompetenza),
                              importo: 0,
                              completato: 'No',
                            },
                          ]);
                        }
                      } else {
                        setAltriServizi([]);
                        setAltriServiziNome('');
                        setImportoAltriServizi('');
                      }
                    }}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-bold transition cursor-pointer ${
                      altriServiziAcquistato
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-950 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    <span>Altri Servizi (850399)</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                        altriServiziAcquistato
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {altriServiziAcquistato ? 'Acquistato' : 'Escluso'}
                    </span>
                  </button>
                </div>
              </div>

              {allineamentoAcquistato && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Anni Allineamento *
                  </label>
                  <input
                    type="text"
                    placeholder="es. 2026 - 2028"
                    value={anniAllineare}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setAnniAllineare(nextVal);
                      if (!initialOrder && !hasEditedAnniScadenze && scadenzeAcquistato === 'Sì') {
                        setAnniScadenze(nextVal);
                      }
                      setErrorMessage(null);
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              {scadenzeAcquistato === 'Sì' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Anni Correzione Scadenze *
                  </label>
                  <input
                    type="text"
                    placeholder="es. 2026 - 2028"
                    value={anniScadenze}
                    onChange={(e) => {
                      setHasEditedAnniScadenze(true);
                      setAnniScadenze(e.target.value);
                      setErrorMessage(null);
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div className={!allineamentoAcquistato && scadenzeAcquistato !== 'Sì' ? 'md:col-span-3' : !allineamentoAcquistato || scadenzeAcquistato !== 'Sì' ? 'md:col-span-2' : ''}>
                <label className="block font-semibold text-slate-700 mb-1">
                  Software Gestionale Ente
                </label>
                {isCustomGestionaleInput ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      list="gestionali-list"
                      placeholder="Scrivi nome gestionale..."
                      value={gestionale}
                      onChange={(e) => setGestionale(e.target.value)}
                      autoFocus
                      className="w-full px-3 py-2 text-xs border border-blue-400 rounded-lg bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomGestionaleInput(false);
                        if (!allDropdownGestionaliKeys.has(gestionale.trim().toLowerCase())) {
                          setGestionale('');
                        }
                      }}
                      className="px-2.5 py-2 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg whitespace-nowrap cursor-pointer"
                      title="Torna al menu a tendina"
                    >
                      Menu
                    </button>
                  </div>
                ) : (
                  <select
                    value={gestionale}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__CUSTOM__') {
                        setIsCustomGestionaleInput(true);
                        setGestionale('');
                      } else {
                        setGestionale(val);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white cursor-pointer"
                  >
                    <option value="">-- Seleziona Gestionale --</option>
                    {usedGestionali.length > 0 && (
                      <optgroup label="Suggeriti (già inseriti negli ordini)">
                        {usedGestionali.map((g) => (
                          <option key={`used-${g}`} value={g}>
                            {g}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {standardOnlyGestionali.length > 0 && (
                      <optgroup label={usedGestionali.length > 0 ? 'Altri gestionali comuni' : 'Gestionali comuni'}>
                        {standardOnlyGestionali.map((g) => (
                          <option key={`std-${g}`} value={g}>
                            {g}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <option value="__CUSTOM__">✏️ Scrivi altro gestionale...</option>
                  </select>
                )}
                <datalist id="gestionali-list">
                  {[...usedGestionali, ...standardOnlyGestionali].map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </div>

            </div>

            {/* Servizio scadenze sub-card (solo in modifica scheda esistente, se acquistato) */}
            {Boolean(initialOrder) && scadenzeAcquistato === 'Sì' && (
              <div className="p-3 bg-emerald-50/50 rounded-lg border border-emerald-200 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="text-xs font-bold text-emerald-950">
                  Stato Servizio Correzione Scadenze (850244)
                </div>
                <div>
                  <label className="block font-bold text-slate-900 text-[11px] mb-1">
                    Scadenze Completato:
                  </label>
                  <select
                    value={scadenzeCompletato}
                    onChange={(e) => setScadenzeCompletato(e.target.value as 'Sì' | 'No')}
                    className={`w-full px-2.5 py-1 text-xs font-bold rounded-md border ${
                      scadenzeCompletato === 'Sì'
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        : 'bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    <option value="Sì">Sì</option>
                    <option value="No">No</option>
                  </select>
                </div>
              </div>
            )}

            {/* Servizi Spot Aggiuntivi (850399) */}
            {altriServiziAcquistato && (
              <div className="p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-bold text-indigo-950 text-xs">Servizi Spot / Altri Servizi (850399)</span>
                    <span className="text-[10px] text-indigo-700 ml-2">Visibili sotto il nome dell&apos;ente nella tabella ordini</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSpotService}
                    className="flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-[11px] font-bold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Aggiungi Servizio</span>
                  </button>
                </div>

                {altriServizi.length === 0 ? (
                  <p className="text-[11px] text-slate-500 italic">Nessuna riga spot aggiunta (puoi anche compilare il riquadro 850399 qui sotto).</p>
                ) : (
                  <div className="space-y-2">
                    {altriServizi.map((spot, idx) => (
                      <div key={spot.id || idx} className="grid grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-indigo-200/80">
                        <input
                          type="text"
                          placeholder="Nome servizio (es. Bonifica, Supporto...)"
                          value={spot.nome}
                          onChange={(e) => handleSpotServiceChange(idx, 'nome', e.target.value)}
                          className="col-span-5 px-2 py-1 text-xs font-semibold border border-slate-300 rounded"
                        />
                        <input
                          type="text"
                          placeholder="Dettaglio / Anno"
                          value={spot.valore || ''}
                          onChange={(e) => handleSpotServiceChange(idx, 'valore', e.target.value)}
                          className="col-span-3 px-2 py-1 text-xs border border-slate-300 rounded font-mono"
                        />
                        <div className="col-span-3 relative">
                          <span className="absolute left-2 top-1.5 text-slate-400 font-bold">€</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            value={spot.importo || ''}
                            onChange={(e) => handleSpotServiceChange(idx, 'importo', parseFloat(e.target.value) || 0)}
                            className="w-full pl-5 pr-2 py-1 text-xs font-mono font-bold border border-slate-300 rounded"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveSpotService(idx)}
                          className="col-span-1 p-1 text-slate-400 hover:text-rose-600 flex justify-center cursor-pointer"
                          title="Rimuovi servizio spot"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Data Inserimento Ordine & Costi Servizi per Statistiche (850252, 850354, 850244, 850399) */}
            <div className="p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/70 pb-2">
                <h5 className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                  <Euro className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Data Inserimento Ordine, Periodo & Costi Servizi</span>
                </h5>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[11px] font-bold text-slate-700">Data Ordine:</label>
                  <input
                    type="date"
                    value={dataInserimento}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setDataInserimento(nextDate);
                      const inferred = inferPeriodFromOrderDate(nextDate, annoCompetenza);
                      if (inferred) {
                        setMeseAcquisto(inferred.meseAcquistoLabel);
                        if (!initialOrder) {
                          setTrimestre(inferred.trimestre);
                          setAnnoCompetenza(inferred.annoCompetenza);
                        }
                      }
                    }}
                    className="px-2 py-1 text-xs font-mono font-bold border border-slate-300 rounded bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const inferred = inferPeriodFromOrderDate(dataInserimento, annoCompetenza);
                      if (!inferred) return;
                      setTrimestre(inferred.trimestre);
                      setAnnoCompetenza(inferred.annoCompetenza);
                      setMeseAcquisto(inferred.meseAcquistoLabel);
                    }}
                    title="Imposta automaticamente Trimestre e Anno di competenza in base alla Data Ordine"
                    className="px-2 py-1 text-[10px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer transition"
                  >
                    Adatta trimestre a data
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-2.5 bg-white rounded-lg border border-emerald-200/70">
                <div>
                  <label className="block font-bold text-slate-700 text-[11px] mb-1">
                    Anno Foglio Attivo (Competenza):
                  </label>
                  <input
                    type="number"
                    min={2020}
                    max={2040}
                    value={annoCompetenza}
                    onChange={(e) => setAnnoCompetenza(parseInt(e.target.value, 10) || currentYear)}
                    className="w-full px-2.5 py-1 text-xs font-mono font-bold border border-slate-300 rounded bg-white"
                  />
                  <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                    È l&apos;anno del foglio in cui gestisci l&apos;ordine (es. 2026 per ordini inseriti oggi, anche se gli anni acquistati sono arretrati).
                  </p>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 text-[11px] mb-1">
                    Trimestre / Step Attivo:
                  </label>
                  <select
                    value={trimestre}
                    onChange={(e) => setTrimestre(e.target.value as Trimestre)}
                    className="w-full px-2.5 py-1 text-xs font-semibold border border-slate-300 rounded bg-white"
                  >
                    {TRIMESTRI.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nome} (Situazione al {getDataSituazioneTrimestre(t.id, annoCompetenza)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {autoFinestraAcquisto && (
                <div className="px-3 py-2 bg-white rounded-lg border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="text-slate-700">
                    <span className="font-bold text-emerald-950">Finestra Acquisto &amp; Ribaltamento Automatico (da Data Ordine):</span>{' '}
                    <span className="font-mono font-bold text-emerald-800">
                      {autoFinestraAcquisto.trimestreNumero}° Trimestre ({autoFinestraAcquisto.finestraDescrizione})
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold text-[10px]">
                    {autoFinestraAcquisto.meseAcquistoLabel}
                  </span>
                </div>
              )}

              {!initialOrder && (() => {
                const maxOrdYr = extractMaxOrderedYear({
                  anniAllineare: allineamentoAcquistato ? anniAllineare : '-',
                  anniScadenze: scadenzeAcquistato === 'Sì' ? anniScadenze : 'Non acquistato',
                  servizioScadenze: { acquistato: scadenzeAcquistato, completato: scadenzeCompletato },
                  anniArretrati: anniArretratiCosto,
                });
                const targetInsertionYear = autoFinestraAcquisto?.annoCompetenza || annoCompetenza;
                if (maxOrdYr !== null && maxOrdYr < targetInsertionYear) {
                  return (
                    <div className="px-3 py-2 bg-amber-50 rounded-lg border border-amber-300 text-[11px] text-amber-950">
                      <span className="font-bold">Ordine di soli arretrati (ultimo anno {maxOrdYr}):</span>{' '}
                      verrà inserito automaticamente sia nel{' '}
                      <strong>4° Trimestre {maxOrdYr}</strong> (ultimo anno ordine) che nel{' '}
                      <strong>
                        {autoFinestraAcquisto?.trimestreNumero || 1}° Trimestre {targetInsertionYear}
                      </strong>{' '}
                      (finestra della Data Ordine). Al completamento (&quot;Finito: Sì&quot;), scomparirà nei ribaltamenti successivi.
                    </div>
                  );
                }
                return null;
              })()}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* 850252 - Arretrati */}
                <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5">
                  <label className="block font-extrabold text-amber-900 text-[11px]">
                    850252 - Arretrati:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Anni (es. 2018-2025)"
                      value={anniArretratiCosto}
                      onChange={(e) => setAnniArretratiCosto(e.target.value)}
                      className="px-2 py-1 text-xs border border-slate-300 rounded font-mono"
                    />
                    <div className="relative">
                      <span className="absolute left-2 top-1.5 text-slate-400 font-bold">€</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Importo €"
                        value={importoArretrati}
                        onChange={(e) => setImportoArretrati(e.target.value)}
                        className="w-full pl-5 pr-2 py-1 text-xs font-mono font-bold border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                </div>

                {/* 850354 - Allineamento Anno */}
                {allineamentoAcquistato && (
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block font-extrabold text-blue-900 text-[11px]">
                      850354 - Allineamento {annoCompetenza}:
                    </label>
                    <div className="relative">
                      <span className="absolute left-2 top-1.5 text-slate-400 font-bold">€</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Importo € Allineamento"
                        value={importoAllineamento}
                        onChange={(e) => setImportoAllineamento(e.target.value)}
                        className="w-full pl-5 pr-2 py-1 text-xs font-mono font-bold border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                {/* 850244 - Scadenze Anno */}
                {scadenzeAcquistato === 'Sì' && (
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block font-extrabold text-emerald-900 text-[11px]">
                      850244 - Scadenze {annoCompetenza}:
                    </label>
                    <div className="relative">
                      <span className="absolute left-2 top-1.5 text-slate-400 font-bold">€</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Importo € Scadenze"
                        value={importoScadenze}
                        onChange={(e) => setImportoScadenze(e.target.value)}
                        className="w-full pl-5 pr-2 py-1 text-xs font-mono font-bold border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                {/* 850399 - Altri servizi (nome personalizzabile) */}
                {altriServiziAcquistato && (
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block font-extrabold text-indigo-900 text-[11px]">
                      850399 - Altri servizi ({altriServiziNome || '..........'}):
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Sostituisci i puntini..."
                        value={altriServiziNome}
                        onChange={(e) => setAltriServiziNome(e.target.value)}
                        className="px-2 py-1 text-xs border border-slate-300 rounded"
                      />
                      <div className="relative">
                        <span className="absolute left-2 top-1.5 text-slate-400 font-bold">€</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Importo extra €"
                          value={importoAltriServizi}
                          onChange={(e) => setImportoAltriServizi(e.target.value)}
                          className="w-full pl-5 pr-2 py-1 text-xs font-mono font-bold border border-slate-300 rounded"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sezione 2: Credenziali di Accesso (solo dopo creazione ordine / attivazione) */}
          {Boolean(initialOrder) && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-blue-600" />
                  <span>2. Credenziali di Accesso</span>
                </h4>

                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setTipoCredenziali('MEF')}
                    className={`px-3 py-1 text-[11px] font-bold rounded-md transition ${
                      tipoCredenziali === 'MEF' || tipoCredenziali === 'Standard'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Credenziali MEF
                  </button>
                  <button
                    type="button"
                    onClick={() => setTipoCredenziali('SPID')}
                    className={`px-3 py-1 text-[11px] font-bold rounded-md transition ${
                      tipoCredenziali === 'SPID'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Credenziali SPID
                  </button>
                </div>
              </div>

              {tipoCredenziali === 'SPID' ? (
                <div className="p-3.5 bg-blue-50/60 rounded-xl border border-blue-200 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-slate-900 text-xs mb-1">
                        Fornitore SPID *
                      </label>
                      <select
                        value={spidProvider}
                        onChange={(e) => setSpidProvider(e.target.value as SpidProvider)}
                        className="w-full px-3 py-1.5 text-xs border border-blue-300 rounded-lg bg-white font-bold text-slate-800"
                      >
                        {SPID_PROVIDERS.map((pr) => (
                          <option key={pr} value={pr}>
                            {pr}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-900 text-xs mb-1">
                        Nome Utente (SPID) *
                      </label>
                      <input
                        type="text"
                        placeholder="es. RSSMRA80A01F205X"
                        value={nomeUtente}
                        onChange={(e) => setNomeUtente(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs border border-blue-300 rounded-lg bg-white font-mono font-bold"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-900 text-xs mb-1">
                        Password (SPID) *
                      </label>
                      <input
                        type="text"
                        placeholder="Password account SPID"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs border border-blue-300 rounded-lg bg-white font-mono font-bold"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <div>
                    <label className="block font-bold text-slate-900 text-xs mb-1">
                      Nome Utente Portale MEF *
                    </label>
                    <input
                      type="text"
                      placeholder="es. tributi_mef_ente"
                      value={nomeUtente}
                      onChange={(e) => setNomeUtente(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-900 text-xs mb-1">
                      Password Portale MEF *
                    </label>
                    <input
                      type="text"
                      placeholder="Password portale MEF"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono font-bold"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sezione Referenti (A parte fra credenziali e contatti) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1">
              <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-700" />
                <span>{initialOrder ? '3. Referenti Ente (A parte)' : '2. Referenti Ente (A parte)'}</span>
              </h4>
              <button
                type="button"
                onClick={handleAddReferente}
                className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
              >
                <Plus className="w-3 h-3" />
                <span>Aggiungi Referente</span>
              </button>
            </div>

            <div className="space-y-2">
              {referenti.map((ref, idx) => (
                <div
                  key={ref.id || idx}
                  draggable
                  onDragStart={() => setDragState({ list: 'ref', index: idx })}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragState?.list === 'ref') handleReorderList('ref', dragState.index, idx);
                    setDragState(null);
                  }}
                  className="flex items-center gap-2 bg-slate-50/70 p-1 rounded-lg border border-transparent hover:border-slate-200"
                >
                  <span className="cursor-grab text-slate-400 hover:text-slate-600 px-0.5" title="Trascina per riordinare">
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    placeholder="Nome e Cognome referente (es. Dott. Roberto Mariani)"
                    value={ref.nome}
                    onChange={(e) => handleReferenteChange(idx, 'nome', e.target.value)}
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-medium bg-white"
                  />
                  <input
                    type="text"
                    placeholder="Ruolo / Ufficio (es. Resp. Tributi)"
                    value={ref.ruolo || ''}
                    onChange={(e) => handleReferenteChange(idx, 'ruolo', e.target.value)}
                    className="w-48 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                  {referenti.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveReferente(idx)}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Sezione Contatti (Email e Telefoni con Intestatario - Drag & Drop) */}
          <div className="space-y-3">
            <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1">
              {initialOrder
                ? '4. Contatti (Email e Telefoni con Intestatario · Trascina per ordinare)'
                : '3. Contatti (Email e Telefoni con Intestatario · Trascina per ordinare)'}
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Emails */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-700 flex items-center gap-1">
                    <Mail className="w-3 h-3 text-slate-500" />
                    <span>Indirizzi Email</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddEmail}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                  >
                    + Aggiungi Email
                  </button>
                </div>

                <div className="space-y-1.5">
                  {emails.map((em, idx) => (
                    <div
                      key={idx}
                      draggable
                      onDragStart={() => setDragState({ list: 'email', index: idx })}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragState?.list === 'email') handleReorderList('email', dragState.index, idx);
                        setDragState(null);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <span className="cursor-grab text-slate-400 hover:text-slate-600" title="Trascina per riordinare">
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type="email"
                        placeholder="es. tributi@comune.ente.it"
                        value={em}
                        onChange={(e) => handleEmailChange(idx, e.target.value)}
                        className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      {emails.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveEmail(idx)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Telefoni con intestatario */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-700 flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-500" />
                    <span>Telefoni (con Intestatario)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddTelefono}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                  >
                    + Aggiungi Telefono
                  </button>
                </div>

                <div className="space-y-1.5">
                  {telefoni.map((tel, idx) => (
                    <div
                      key={tel.id || idx}
                      draggable
                      onDragStart={() => setDragState({ list: 'tel', index: idx })}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragState?.list === 'tel') handleReorderList('tel', dragState.index, idx);
                        setDragState(null);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <span className="cursor-grab text-slate-400 hover:text-slate-600" title="Trascina per riordinare">
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type="tel"
                        placeholder="Numero (es. 0362 3921)"
                        value={tel.numero}
                        onChange={(e) => handleTelefonoChange(idx, 'numero', e.target.value)}
                        className="w-32 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Nome intestatario (es. Mariani)"
                        value={tel.intestatario || ''}
                        onChange={(e) => handleTelefonoChange(idx, 'intestatario', e.target.value)}
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      {telefoni.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveTelefono(idx)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {Boolean(initialOrder) && (
            <>
              {/* Sezione 5: Materiale Inviato (4 Voci) */}
              <div className="space-y-3">
                <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1">
                  5. Materiale Inviato (4 Voci)
                </h4>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                <label className="block font-bold text-center text-slate-900 text-[11px] mb-1">Non pagate:</label>
                <select
                  value={nonPagate}
                  onChange={(e) => setNonPagate(e.target.value as StatoMaterialeConFareSenza)}
                  className={`w-full px-2 py-1 text-xs font-bold text-center rounded-md border cursor-pointer ${
                    nonPagate === 'Sì'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : nonPagate === 'No'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : nonPagate === 'Fare senza'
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

              <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                <label className="block font-bold text-center text-slate-900 text-[11px] mb-1">003:</label>
                <select
                  value={flusso003}
                  onChange={(e) => setFlusso003(e.target.value as StatoMaterialeConFareSenza)}
                  className={`w-full px-2 py-1 text-xs font-bold text-center rounded-md border cursor-pointer ${
                    flusso003 === 'Sì'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : flusso003 === 'No'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : flusso003 === 'Fare senza'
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

              <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                <label className="block font-bold text-center text-slate-900 text-[11px] mb-1">Password:</label>
                <select
                  value={passwordRicevuta}
                  onChange={(e) => setPasswordRicevuta(e.target.value as StatoSemplice)}
                  className={`w-full px-2 py-1 text-xs font-bold text-center rounded-md border cursor-pointer ${
                    passwordRicevuta === 'Sì'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : passwordRicevuta === 'No'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  <option value="-">-</option>
                  <option value="Sì">Sì</option>
                  <option value="No">No</option>
                </select>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                <label className="block font-bold text-center text-slate-900 text-[11px] mb-1">Export:</label>
                <select
                  value={exportRicevuto}
                  onChange={(e) => {
                    const nextVal = e.target.value as StatoExport;
                    setExportRicevuto(nextVal);
                    if (nextVal === 'In elaborazione') {
                      if (exportRicevuto !== 'In elaborazione' || !exportData.trim()) {
                        setExportData(new Date().toLocaleDateString('it-IT'));
                      }
                    } else {
                      setExportData('');
                    }
                  }}
                  className={`w-full px-2 py-1 text-xs font-bold text-center rounded-md border cursor-pointer ${
                    exportRicevuto === 'Sì'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : exportRicevuto === 'No'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : exportRicevuto === 'In elaborazione'
                      ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  <option value="-">-</option>
                  <option value="Sì">Sì</option>
                  <option value="No">No</option>
                  <option value="In elaborazione">
                    {exportRicevuto === 'In elaborazione' && exportData
                      ? `In elaborazione ${exportData}`
                      : 'In elaborazione'}
                  </option>
                </select>
                {exportRicevuto === 'In elaborazione' && (
                  <input
                    type="text"
                    value={exportData}
                    onChange={(e) => setExportData(e.target.value)}
                    placeholder="gg/mm/aaaa"
                    className="mt-1.5 w-full px-2 py-0.5 text-[11px] font-mono text-center border border-indigo-300 rounded bg-white text-indigo-950"
                    title="Data automatica Export in elaborazione"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Sezione 6: Step, Attivazione, Report, Fattura & Finito */}
          <div className="space-y-3">
            <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1">
              6. Avanzamento Lavorazioni (Attivazione, Step, Report, Fattura, Finito)
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Data e ora attivazione */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">Data/Ora Attivazione</label>
                  <button
                    type="button"
                    onClick={handleSetAttivazioneNow}
                    className="text-[10px] text-blue-600 font-semibold hover:underline"
                  >
                    Imposta Ora
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="es. 24/10/2026 10:30"
                  value={dataOraAttivazione}
                  onChange={(e) => setDataOraAttivazione(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
                />
              </div>

              {/* Fatto step precedente */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Fatto Step Precedente (da T2 in poi)
                </label>
                <select
                  value={fattoStepPrecedente}
                  onChange={(e) => setFattoStepPrecedente(e.target.value as StatoSemplice)}
                  className={`w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border ${
                    fattoStepPrecedente === 'Sì'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : 'bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                >
                  <option value="Sì">Sì</option>
                  <option value="No">No</option>
                </select>
              </div>

              {/* Finito */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Finito (Lavorazione Conclusa)
                </label>
                <select
                  value={finito}
                  onChange={(e) => setFinito(e.target.value as StatoSemplice)}
                  className={`w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border ${
                    finito === 'Sì'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : 'bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                >
                  <option value="Sì">Sì</option>
                  <option value="No">No</option>
                </select>
              </div>

              {/* Data e ora Report (Inseribile SEMPRE anche al 1° Trimestre) */}
              <div className="md:col-span-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <span className="font-bold text-slate-900 text-xs">Data e Ora Invio Report</span>
                    <span className="text-[10px] text-emerald-700 font-semibold ml-2">
                      (Inseribile sempre in qualsiasi trimestre)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSetReportNow}
                    className="text-[10px] text-blue-700 font-bold hover:underline"
                  >
                    Imposta Adesso
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="es. 15/04/2026 11:30"
                  value={dataOraReport}
                  onChange={(e) => setDataOraReport(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                />
              </div>

              {/* Fatturazione: Solo a Gennaio (4° Trimestre) a meno che non ci siano arretrati (calcolati in automatico) */}
              <div className="md:col-span-3 p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                {(() => {
                  const autoArretrati = calcolaArretratiOrdine({ anniAllineare, haArretrati }, annoCompetenza);
                  const canFatturare = trimestre === 'T4_GENNAIO' || autoArretrati.haArretrati || haArretrati;

                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-900 text-xs">Data Fatturazione</span>
                          <span className="text-[11px] text-slate-500 ml-2">
                            (Inseribile a Gennaio, oppure subito se presenti arretrati)
                          </span>
                        </div>

                        {autoArretrati.haArretrati ? (
                          <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                            ⚠️ Arretrati rilevati automaticamente: {autoArretrati.anniArretrati || 'Precedenti'}
                          </span>
                        ) : (
                          <label className="flex items-center gap-1.5 px-2.5 py-1 bg-white rounded-md border border-slate-300 text-[11px] font-semibold text-slate-700 cursor-pointer hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={haArretrati}
                              onChange={(e) => setHaArretrati(e.target.checked)}
                              className="rounded text-blue-600 focus:ring-blue-500"
                            />
                            <span>Forza Arretrati Manualmente</span>
                          </label>
                        )}
                      </div>

                      {autoArretrati.haArretrati && (
                        <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 p-2 rounded">
                          L'ordine include anni precedenti al {annoCompetenza} (anni arretrati da fatturare: <strong>{autoArretrati.anniArretrati}</strong>). La fatturazione è automaticamente abilitata senza dover attendere Gennaio.
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <input
                            type="text"
                            disabled={!canFatturare}
                            placeholder={
                              canFatturare
                                ? "es. 20/01/2027 oppure 2027-01-20"
                                : "Disponibile solo a Gennaio (nessun anno arretrato rilevato nell'ordine)"
                            }
                            value={dataFattura}
                            onChange={(e) => setDataFattura(e.target.value)}
                            className={`w-full px-3 py-1.5 text-xs rounded-lg border font-mono ${
                              canFatturare
                                ? 'bg-white border-slate-300 text-slate-900'
                                : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                            }`}
                          />
                        </div>
                        {canFatturare && (
                          <button
                            type="button"
                            onClick={() => {
                              const now = new Date();
                              setDataFattura(now.toLocaleDateString('it-IT'));
                            }}
                            className="px-3 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition whitespace-nowrap"
                          >
                            Imposta Oggi
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Anteprima Date Email Calcolate Automaticamente */}
            {(() => {
              const previewDates = calculateOrderEmailDates({
                annoCompetenza,
                trimestre,
                anniAllineare,
                anniArretrati: anniArretratiCosto || initialOrder?.anniArretrati,
                costiServizi: { anniArretratiCosto },
                fattoStepPrecedente,
                haArretrati,
                arretratiFatturati: initialOrder?.arretratiFatturati,
                materiale: { nonPagate, flusso003, passwordRicevuta, exportRicevuto },
              });
              return (
                <div className="p-3 bg-blue-50/70 rounded-lg border border-blue-200 space-y-1.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="font-bold text-blue-950 text-xs flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-blue-600" />
                      <span>Anteprima Date Calcolate per Email (Non pagate & Flusso 003)</span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {previewDates.hasPre2019Arrears && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-900 border border-amber-300">
                          Arretrati &lt; 2019 esenti 003
                        </span>
                      )}
                      {previewDates.includePreviousQuarters && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-100 text-indigo-900 border border-indigo-300">
                          Include trimestri prec.
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="px-2.5 py-1.5 bg-white rounded border border-blue-200/80">
                      <span className="text-slate-500">Fatture non pagate al:</span>{' '}
                      <strong className="font-mono text-slate-900">{previewDates.dataNonPagate}</strong>
                    </div>
                    <div className="px-2.5 py-1.5 bg-white rounded border border-blue-200/80">
                      <span className="text-slate-500">Pagamenti Flusso 003:</span>{' '}
                      <strong className="font-mono text-slate-900">{previewDates.periodo003}</strong>
                    </div>
                  </div>
                </div>
              );
            })()}
            </div>
          </>
          )}

          {/* Sezione Note Varie */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {initialOrder ? '7. Note Varie Operative' : '4. Note Varie Operative'}
            </label>
            <textarea
              rows={2}
              placeholder="Inserisci note varie sull'ente, accordi, particolarità..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            >
              Annulla
            </button>
            {!initialOrder && (
              <button
                type="button"
                onClick={() => saveOrder(true)}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-xs cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Salva e Invia Mail Attivazione</span>
              </button>
            )}
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Salva Scheda Ente</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
