import { Order, MaterialeDettaglio, PlaceholderDefinition } from '../types';
import { triggerFileDownload } from './storage';
import {
  sanitizeTemplateHtml,
  escapeHtml,
  htmlToPlainText,
  wrapEmailHtmlDocument,
} from './htmlSanitizer';

export interface RenderedEmail {
  to: string;
  subject: string;
  body: string;
  bodyHtml?: string;
}

export const cleanComuneName = (name: string): string => {
  if (!name) return '';
  return name.replace(/^Comune\s+di\s+/i, '').trim();
};

export const COMMON_GESTIONALI = [
  'Maggioli',
  'Halley',
  'Civilia Open',
  'Kibernetes',
  'Siscom',
  'APKappa',
  'Gaspari',
  'Engineering',
  'StudioK',
];

export interface ArretratiDettaglio {
  haArretrati: boolean;
  anniArretrati?: string; // e.g. "2015 - 2026"
  anniAllineareOriginali?: string;
  isDaAnni: boolean;
}

/**
 * Calculates whether an order has arrears based on its alignment years range.
 * E.g. in 2027, if anniAllineare is "2015 - 2028", years 2015-2026 are arrears.
 */
export const calcolaArretratiOrdine = (order: Partial<Order>, currentYear?: number): ArretratiDettaglio => {
  const annoRif = order.annoCompetenza || currentYear || new Date().getFullYear();
  const anniStr = order.anniAllineare || '';

  // Match ranges like "2015 - 2028" or "2015-2028"
  const match = anniStr.match(/(\d{4})\s*-\s*(\d{4})/);
  if (match) {
    const start = parseInt(match[1], 10);
    const end = parseInt(match[2], 10);

    // If starting year is strictly before the current active year, past years are arrears
    if (start < annoRif) {
      const fineArretrati = Math.min(end, annoRif - 1);
      const label = start === fineArretrati ? `${start}` : `${start} - ${fineArretrati}`;
      return {
        haArretrati: true,
        anniArretrati: label,
        anniAllineareOriginali: anniStr,
        isDaAnni: true,
      };
    }
  }

  // Fallback to manual flag if present
  if (order.haArretrati) {
    return {
      haArretrati: true,
      anniArretrati: undefined,
      anniAllineareOriginali: anniStr,
      isDaAnni: false,
    };
  }

  return { haArretrati: false, isDaAnni: false };
};

/**
 * Advances a multi-year order range when transitioning to a new year.
 * E.g. An order with "2026 - 2028" in 2026 becomes "2027 - 2028" in 2027.
 */
export const advanceYearRange = (rangeStr: string | undefined, targetYear: number): string => {
  if (!rangeStr) return String(targetYear);
  const match = rangeStr.match(/(\d{4})\s*-\s*(\d{4})/);
  if (match) {
    const start = parseInt(match[1], 10);
    const end = parseInt(match[2], 10);

    // If start is before targetYear and the range covers or passes targetYear
    if (start < targetYear && end >= targetYear) {
      if (end === targetYear) {
        return `${targetYear}`;
      }
      return `${targetYear} - ${end}`;
    }
  }
  return rangeStr;
};

export const isMaterialeMancante = (mat?: Partial<MaterialeDettaglio>): boolean => {
  if (!mat) return true;
  // Solo Non pagate, 003 e Password sono fondamentali
  if (mat.nonPagate === 'No' || mat.nonPagate === '-') return true;
  if (mat.flusso003 === 'No' || mat.flusso003 === '-') return true;
  if (mat.passwordRicevuta === 'No' || mat.passwordRicevuta === '-') return true;
  return false;
};

export const getDataSituazioneTrimestre = (trimestre?: string, anno?: number): string => {
  const y = anno || new Date().getFullYear();
  switch (trimestre) {
    case 'T1_APRILE':
      return `31/03/${y}`;
    case 'T2_LUGLIO':
      return `30/06/${y}`;
    case 'T3_OTTOBRE':
      return `30/09/${y}`;
    case 'T4_GENNAIO':
      return `31/12/${y}`;
    default:
      return `31/03/${y}`;
  }
};

export interface OrderEmailDates {
  dataNonPagate: string;
  data003Da: string;
  data003A: string;
  periodo003: string;
  haArretrati: boolean;
  anniArretrati: string;
  hasPre2019Arrears: boolean;
  notaArretratiPre2019: string;
  includePreviousQuarters: boolean;
  isFirstQuarter: boolean;
}

const getQuarterStartDayMonth = (trimestre?: string): string => {
  switch (trimestre) {
    case 'T1_APRILE':
      return '01/01';
    case 'T2_LUGLIO':
      return '01/04';
    case 'T3_OTTOBRE':
      return '01/07';
    case 'T4_GENNAIO':
      return '01/10';
    default:
      return '01/01';
  }
};

const extractMinYearFromStrings = (values: Array<string | undefined>): number | null => {
  let minYear: number | null = null;
  for (const raw of values) {
    if (!raw) continue;
    const matches = raw.match(/\b(19\d\d|20\d\d)\b/g);
    if (!matches) continue;
    for (const m of matches) {
      const y = parseInt(m, 10);
      if (y >= 1990 && y <= 2100) {
        if (minYear === null || y < minYear) {
          minYear = y;
        }
      }
    }
  }
  return minYear;
};

/**
 * Calcola automaticamente le date esatte per le richieste email (Non Pagate e Flusso 003)
 * analizzando anno competenza, trimestre, step precedente, e anni arretrati (soglia 2019):
 * - T1 2027 (senza arretrati): Non pagate al 31/03/2027, 003 dal 01/01/2027 al 31/03/2027.
 * - Ordine inserito a Maggio 2027 (T2, step precedente = No): Non pagate al 30/06/2027, 003 dal 01/01/2027 al 30/06/2027.
 * - Ordine in T2 con T1 già fatto (step precedente = Sì): Non pagate al 30/06/2027, 003 dal 01/04/2027 al 30/06/2027.
 * - Arretrati 2015-2027 inseriti a Settembre 2027 (T3, step precedente = No): Non pagate al 30/09/2027, 003 dal 01/01/2019 al 30/09/2027.
 */
export const calculateOrderEmailDates = (order: Partial<Order>): OrderEmailDates => {
  const anno = order.annoCompetenza || new Date().getFullYear();
  const trim = order.trimestre || 'T1_APRILE';
  const dataFotografia = getDataSituazioneTrimestre(trim, anno);
  const isFirstQuarter = trim === 'T1_APRILE';
  const stepPrecFatto = order.fattoStepPrecedente === 'Sì';
  const includePreviousQuarters = !isFirstQuarter && !stepPrecFatto;

  const autoArretrati = calcolaArretratiOrdine(order, anno);
  const minYearDetected = extractMinYearFromStrings([
    order.anniAllineare,
    order.anniArretrati,
    order.costiServizi?.anniArretratiCosto,
  ]);
  const hasPendingArrears =
    !order.arretratiFatturati &&
    ((minYearDetected !== null && minYearDetected < anno) || Boolean(order.haArretrati));

  let data003Da = `01/01/${anno}`;
  let hasPre2019Arrears = false;

  if (!isFirstQuarter && stepPrecFatto) {
    // Lo step precedente è già allineato: sullo 003 servono solo i pagamenti del trimestre corrente
    data003Da = `${getQuarterStartDayMonth(trim)}/${anno}`;
  } else if (hasPendingArrears && minYearDetected !== null && minYearDetected < anno) {
    // Arretrati presenti non ancora allineati: per le fatture < 2019 non servono i dati di pagamento sullo 003
    const effectiveStartYear = Math.max(minYearDetected, 2019);
    hasPre2019Arrears = minYearDetected < 2019;
    data003Da = `01/01/${effectiveStartYear}`;
  } else {
    // Caso T1 oppure ordine inserito/non ancora lavorato da T2/T3/T4: parte dal 01/01 dell'anno corrente
    data003Da = `01/01/${anno}`;
  }

  const anniArretratiLabel =
    autoArretrati.anniArretrati ||
    order.anniArretrati ||
    order.costiServizi?.anniArretratiCosto ||
    (order.haArretrati ? 'Presenti' : 'Nessuno');

  const notaArretratiPre2019 = hasPre2019Arrears
    ? 'Per le fatture degli anni precedenti al 2019 non sono richiesti i dati di pagamento sullo 003 (verranno considerate già pagate).'
    : '';

  return {
    dataNonPagate: dataFotografia,
    data003Da,
    data003A: dataFotografia,
    periodo003: `dal ${data003Da} al ${dataFotografia}`,
    haArretrati: Boolean(autoArretrati.haArretrati || order.haArretrati),
    anniArretrati: anniArretratiLabel,
    hasPre2019Arrears,
    notaArretratiPre2019,
    includePreviousQuarters,
    isFirstQuarter,
  };
};

export const getMaterialeMancanteList = (
  mat?: Partial<MaterialeDettaglio>,
  order?: Partial<Order>
): string[] => {
  const dates = order ? calculateOrderEmailDates(order) : null;
  if (!mat) {
    return dates
      ? [
          `Password di accesso al portale`,
          `Fatture non pagate al ${dates.dataNonPagate}`,
          `Flusso 003 (pagamenti ${dates.periodo003})`,
        ]
      : ['Tutto il materiale (Non pervenuto)'];
  }
  const list: string[] = [];
  if (mat.nonPagate === 'No' || mat.nonPagate === '-') {
    list.push(dates ? `Non pagate al ${dates.dataNonPagate}` : 'Non pagate');
  }
  if (mat.flusso003 === 'No' || mat.flusso003 === '-') {
    list.push(dates ? `Flusso 003 (pagamenti ${dates.periodo003})` : 'Flusso 003');
  }
  if (mat.passwordRicevuta === 'No' || mat.passwordRicevuta === '-') {
    list.push('Password di accesso');
  }
  if (mat.exportRicevuto === 'In elaborazione') list.push('Export (In elaborazione)');
  return list;
};

/**
 * Genera l'elenco dinamico per la MAIL DI ATTIVAZIONE:
 * - Password richiesta SEMPRE a prescindere
 * - Fatture non pagate alla data fotografia (salvo 'Fare senza')
 * - Flusso 003 con date calcolate dinamicamente (salvo 'Fare senza')
 */
export const buildDynamicActivationRequest = (order: Partial<Order>): string => {
  const dates = calculateOrderEmailDates(order);
  const mat = order.materiale;
  const lines: string[] = [];

  lines.push('- Password / credenziali di accesso al portale (SPID o MEF)');

  if (mat?.nonPagate !== 'Fare senza') {
    lines.push(`- Elenco fatture non pagate alla data del ${dates.dataNonPagate}`);
  }

  if (mat?.flusso003 !== 'Fare senza') {
    let line003 = `- Flusso 003 con i dati di pagamento compresi ${dates.periodo003}`;
    if (dates.hasPre2019Arrears) {
      line003 += ` (per le fatture precedenti al 2019 non occorrono i dati di pagamento)`;
    }
    lines.push(line003);
  }

  return lines.join('\n');
};

/**
 * Genera l'elenco dinamico per i SOLLECITI:
 * include SOLO le tipologie di dati non ancora ricevute ('No' o '-'), escludendo ciò che è 'Sì' o 'Fare senza',
 * con le rispettive date calcolate automaticamente dall'ordine.
 */
export const buildDynamicMissingRequest = (order: Partial<Order>): string => {
  const dates = calculateOrderEmailDates(order);
  const mat = order.materiale;
  const lines: string[] = [];

  if (!mat || mat.passwordRicevuta === 'No' || mat.passwordRicevuta === '-') {
    lines.push('- Password / credenziali di accesso al portale');
  }
  if (!mat || mat.nonPagate === 'No' || mat.nonPagate === '-') {
    lines.push(`- Elenco fatture non pagate alla data del ${dates.dataNonPagate}`);
  }
  if (!mat || mat.flusso003 === 'No' || mat.flusso003 === '-') {
    let line003 = `- Flusso 003 con i dati di pagamento compresi ${dates.periodo003}`;
    if (dates.hasPre2019Arrears) {
      line003 += ` (per le fatture precedenti al 2019 non occorrono i dati di pagamento)`;
    }
    lines.push(line003);
  }

  if (lines.length === 0) {
    if (mat?.exportRicevuto === 'No') {
      return '- Export dati dal gestionale';
    }
    return 'Tutta la documentazione fondamentale risulta già ricevuta.';
  }

  return lines.join('\n');
};

export const MATERIAL_TRIGGER_CONDITION_OPTIONS: {
  id: import('../types').MaterialTriggerCondition;
  label: string;
  description: string;
}[] = [
  {
    id: 'qualsiasi_mancante',
    label: 'Almeno un dato mancante (Non pagate, 003 o Password)',
    description: 'Ideale per sollecito dinamico generale: invia se almeno uno dei 3 dati fondamentali è ancora "No" o "-".',
  },
  {
    id: 'attivazione_da_inviare',
    label: 'Mail di Attivazione non ancora inviata (Avvio)',
    description: 'Invia ai comuni in cui "Data/Ora Attivazione" è vuota, richiedendo Password + Non pagate + 003 con date calcolate.',
  },
  {
    id: 'manca_003',
    label: 'Manca Flusso 003 (anche se mancano altri dati)',
    description: 'Seleziona tutti i comuni in cui la voce "003" è "No" o "-".',
  },
  {
    id: 'manca_solo_003',
    label: 'Manca SOLO Flusso 003 (Non pagate OK / Fare senza)',
    description: 'Ideale per sollecito mirato 003 / senza mandati quando il comune ha già fornito le Non pagate.',
  },
  {
    id: 'manca_non_pagate',
    label: 'Manca Elenco Non Pagate',
    description: 'Seleziona tutti i comuni in cui "Non pagate" è "No" o "-".',
  },
  {
    id: 'manca_solo_non_pagate',
    label: 'Manca SOLO Non Pagate (003 OK / Fare senza)',
    description: 'Sollecito mirato per richiedere esclusivamente le fatture non pagate alla data fotografia.',
  },
  {
    id: 'manca_password',
    label: 'Manca Password di Accesso',
    description: 'Seleziona tutti i comuni in cui "Password" risulta "No" o "-".',
  },
  {
    id: 'materiale_completo',
    label: 'Materiale fondamentale completo (Pronto / Sì / Fare senza)',
    description: 'Seleziona i comuni che hanno già consegnato tutti i 3 dati fondamentali.',
  },
  {
    id: 'tutti',
    label: 'Tutti gli ordini (nessun filtro sul materiale)',
    description: 'Applica la regola a tutti gli enti indipendentemente dallo stato dei materiali.',
  },
];

export const getMaterialConditionLabel = (
  cond?: import('../types').MaterialTriggerCondition,
  soloMaterialeNonInviato?: boolean
): string => {
  const effective = cond || (soloMaterialeNonInviato === false ? 'tutti' : 'qualsiasi_mancante');
  return MATERIAL_TRIGGER_CONDITION_OPTIONS.find((o) => o.id === effective)?.label || effective;
};

export const matchesMaterialCondition = (
  order: Order,
  cond?: import('../types').MaterialTriggerCondition,
  soloMaterialeNonInviato?: boolean
): boolean => {
  const effective: import('../types').MaterialTriggerCondition =
    cond || (soloMaterialeNonInviato === false ? 'tutti' : 'qualsiasi_mancante');
  const mat = order.materiale || { nonPagate: '-', flusso003: '-', passwordRicevuta: '-', exportRicevuto: '-' };
  const isNpMissing = mat.nonPagate === 'No' || mat.nonPagate === '-';
  const is003Missing = mat.flusso003 === 'No' || mat.flusso003 === '-';
  const isPwdMissing = mat.passwordRicevuta === 'No' || mat.passwordRicevuta === '-';

  switch (effective) {
    case 'tutti':
      return true;
    case 'qualsiasi_mancante':
      return isMaterialeMancante(mat);
    case 'manca_non_pagate':
      return isNpMissing;
    case 'manca_003':
      return is003Missing;
    case 'manca_password':
      return isPwdMissing;
    case 'manca_solo_003':
      return !isNpMissing && is003Missing;
    case 'manca_solo_non_pagate':
      return isNpMissing && !is003Missing;
    case 'materiale_completo':
      return !isMaterialeMancante(mat);
    case 'attivazione_da_inviare':
      return !(order.dataOraAttivazione && order.dataOraAttivazione.trim().length > 0);
    default:
      return isMaterialeMancante(mat);
  }
};

export const parseItalianDateToDate = (dateStr?: string): Date | null => {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // dd/mm/yyyy or dd/mm/yyyy hh:mm(:ss)
  const itMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (itMatch) {
    const day = parseInt(itMatch[1], 10);
    const month = parseInt(itMatch[2], 10) - 1;
    const year = parseInt(itMatch[3], 10);
    const hour = itMatch[4] ? parseInt(itMatch[4], 10) : 0;
    const min = itMatch[5] ? parseInt(itMatch[5], 10) : 0;
    const sec = itMatch[6] ? parseInt(itMatch[6], 10) : 0;
    const d = new Date(year, month, day, hour, min, sec);
    return isNaN(d.getTime()) ? null : d;
  }

  // yyyy-mm-dd
  const isoDateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    const d = new Date(
      parseInt(isoDateOnly[1], 10),
      parseInt(isoDateOnly[2], 10) - 1,
      parseInt(isoDateOnly[3], 10)
    );
    return isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? null : d;
};

export const getDaysSinceDate = (dateStr?: string, refDate: Date = new Date()): number | null => {
  const d = parseItalianDateToDate(dateStr);
  if (!d) return null;
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const startOfRef = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()).getTime();
  return Math.floor((startOfRef - startOfDate) / (1000 * 60 * 60 * 24));
};

export const getDaysUntilDate = (dateStr?: string, refDate: Date = new Date()): number | null => {
  const d = parseItalianDateToDate(dateStr);
  if (!d) return null;
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const startOfRef = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()).getTime();
  return Math.floor((startOfDate - startOfRef) / (1000 * 60 * 60 * 24));
};

export const getActivationWaitDays = (order: Partial<Order>): number | null => {
  if (!order.dataOraAttivazione?.trim()) return null;
  return getDaysSinceDate(order.dataOraAttivazione);
};

export const getStalledExportDays = (order: Partial<Order>): number | null => {
  if (order.materiale?.exportRicevuto !== 'In elaborazione') return null;
  if (!order.materiale?.exportData?.trim()) return null;
  return getDaysSinceDate(order.materiale.exportData);
};

export interface RuleEvaluationResult {
  matches: boolean;
  reason: string;
}

export const evaluateRuleForOrder = (
  rule: import('../types').AutomationRule,
  order: Order,
  options?: {
    currentYear?: number;
    currentQuarter?: import('../types').Trimestre;
    ignoreScheduleDate?: boolean;
  }
): RuleEvaluationResult => {
  if (!rule.attiva) {
    return { matches: false, reason: 'Regola in pausa' };
  }

  // Escludi righe chiuse/completate/annullate
  const isClosed =
    order.rigaStato === 'Completato' ||
    order.rigaCompletata ||
    order.rigaStato === 'Annullato' ||
    order.rigaAnnullata ||
    order.finito === 'Sì';
  if (isClosed) {
    return { matches: false, reason: 'Ordine completato/annullato' };
  }

  if (!order.emails || order.emails.length === 0) {
    return { matches: false, reason: 'Nessun indirizzo email presente' };
  }

  // Filtro periodo attivo o esplicito della regola
  if (rule.soloPeriodoAttivo && options?.currentYear && options?.currentQuarter) {
    if (order.annoCompetenza !== options.currentYear || order.trimestre !== options.currentQuarter) {
      return { matches: false, reason: 'Fuori dal foglio/trimestre attivo' };
    }
  }
  if (rule.annoCompetenza && order.annoCompetenza !== rule.annoCompetenza) {
    return { matches: false, reason: 'Anno diverso dalla regola' };
  }
  if (rule.trimestre && order.trimestre !== rule.trimestre) {
    return { matches: false, reason: 'Trimestre diverso dalla regola' };
  }

  if (rule.filtroStato && rule.filtroStato !== 'Tutti' && order.stato !== rule.filtroStato) {
    return { matches: false, reason: `Stato diverso da ${rule.filtroStato}` };
  }

  if (rule.comuniSpecifici && rule.comuniSpecifici.length > 0 && !rule.comuniSpecifici.includes(order.id)) {
    return { matches: false, reason: 'Comune non selezionato nella regola' };
  }

  const dates = calculateOrderEmailDates(order);

  // Controllo sequenza a step (stop automatico se cella materiale diventa Verde)
  if (rule.sequenzaStep) {
    const missing = isMaterialeMancante(order.materiale);
    if (!missing && rule.condizioneMateriale !== 'materiale_completo' && rule.condizioneMateriale !== 'tutti') {
      return { matches: false, reason: 'Materiale completo (Verde): sequenza interrotta' };
    }

    const offsetDays = Math.max(0, rule.giorniOffset ?? 7);
    if (rule.sequenzaStep === 1) {
      if (order.dataOraAttivazione?.trim()) {
        return { matches: false, reason: 'Step 1 già inviato (Attivazione registrata)' };
      }
      return {
        matches: true,
        reason: `Sequenza Step 1: Invio Mail Attivazione (Non pagate al ${dates.dataNonPagate}, 003 ${dates.periodo003})`,
      };
    }

    if (rule.sequenzaStep === 2) {
      const waitDays = getActivationWaitDays(order);
      if (waitDays === null) {
        return { matches: false, reason: 'Step 2 in attesa: inviare prima Step 1 (Attivazione)' };
      }
      if ((order.stepSequenzaCompletato ?? 1) >= 2) {
        return { matches: false, reason: 'Step 2 già eseguito' };
      }
      if (waitDays < offsetDays) {
        return { matches: false, reason: `Attesa ${waitDays}/${offsetDays} gg post-attivazione` };
      }
      return {
        matches: true,
        reason: `Sequenza Step 2: ${waitDays} gg dopo attivazione con dati mancanti (${dates.periodo003})`,
      };
    }

    if (rule.sequenzaStep >= 3) {
      const waitFrom = order.ultimoSollecitoAt || order.dataOraAttivazione;
      const daysElapsed = getDaysSinceDate(waitFrom);
      if (!order.dataOraAttivazione?.trim() || (order.stepSequenzaCompletato ?? 0) < 2) {
        return { matches: false, reason: 'Step 3 in attesa completamento Step 2' };
      }
      if ((order.stepSequenzaCompletato ?? 0) >= 3) {
        return { matches: false, reason: 'Sequenza completata (Step 3 già eseguito)' };
      }
      if (daysElapsed === null || daysElapsed < offsetDays) {
        return { matches: false, reason: `Attesa ${daysElapsed ?? 0}/${offsetDays} gg dopo Step 2` };
      }
      return {
        matches: true,
        reason: `Sequenza Step 3: Sollecito mirato dati mancanti (${daysElapsed} gg dopo sollecito precedente)`,
      };
    }
  }

  // Verifica condizione materiale
  if (!matchesMaterialCondition(order, rule.condizioneMateriale, rule.soloMaterialeNonInviato)) {
    return { matches: false, reason: 'Condizione materiale non soddisfatta' };
  }

  // Verifica trigger temporali specifici
  if (rule.tipoTrigger === 'giorni_dopo_attivazione') {
    const threshold = Math.max(0, rule.giorniOffset ?? 7);
    const waitDays = getActivationWaitDays(order);
    if (waitDays === null) {
      return { matches: false, reason: 'Mail di attivazione non ancora inviata' };
    }
    if (waitDays < threshold) {
      return { matches: false, reason: `Attivazione inviata da ${waitDays} gg (soglia ${threshold} gg)` };
    }
    return {
      matches: true,
      reason: `Attivazione inviata da ${waitDays} gg (>= ${threshold} gg) con dati mancanti`,
    };
  }

  if (rule.tipoTrigger === 'export_in_elaborazione_fermo') {
    const threshold = Math.max(1, rule.giorniOffset ?? 5);
    if (order.materiale?.exportRicevuto !== 'In elaborazione') {
      return { matches: false, reason: 'Export non è in stato "In elaborazione"' };
    }
    const stalledDays = getStalledExportDays(order) ?? 0;
    if (stalledDays < threshold) {
      return { matches: false, reason: `Export fermo da ${stalledDays} gg (soglia ${threshold} gg)` };
    }
    return {
      matches: true,
      reason: `Export in elaborazione fermo da ${stalledDays} gg (dal ${order.materiale.exportData})`,
    };
  }

  if (rule.tipoTrigger === 'giorni_prima_scadenza') {
    const daysBefore = Math.max(0, rule.giorniOffset ?? 5);
    const remaining = getDaysUntilDate(order.dataScadenzaMateriale);
    if (remaining === null || remaining > daysBefore) {
      return { matches: false, reason: 'Scadenza materiale non imminente' };
    }
    return {
      matches: true,
      reason:
        remaining < 0
          ? `Scadenza materiale superata da ${Math.abs(remaining)} gg`
          : `Scadenza materiale tra ${remaining} gg (<= ${daysBefore} gg)`,
    };
  }

  if (rule.tipoTrigger === 'giorni_dopo_creazione') {
    const threshold = Math.max(0, rule.giorniOffset ?? 3);
    const age = getDaysSinceDate(order.dataInserimento);
    if (age === null || age < threshold) {
      return { matches: false, reason: `Ordine inserito da ${age ?? 0} gg (< ${threshold} gg)` };
    }
    return {
      matches: true,
      reason: `Ordine inserito da ${age} gg (${rule.nome})`,
    };
  }

  if (rule.tipoTrigger === 'data_fissa') {
    if (rule.dataOraProgrammata) {
      const targetTs = new Date(rule.dataOraProgrammata).getTime();
      if (!Number.isNaN(targetTs) && !options?.ignoreScheduleDate && Date.now() < targetTs) {
        return {
          matches: false,
          reason: `Programmata per il ${new Date(targetTs).toLocaleString('it-IT')}`,
        };
      }
      return {
        matches: true,
        reason: `Pianificata il ${new Date(targetTs).toLocaleString('it-IT')} · Non pagate ${dates.dataNonPagate} | 003 ${dates.periodo003}`,
      };
    }
  }

  return {
    matches: true,
    reason:
      rule.condizioneMateriale === 'attivazione_da_inviare'
        ? `Attivazione da inviare (Non pagate al ${dates.dataNonPagate}, 003 ${dates.periodo003})`
        : `${rule.nome} • Non pagate ${dates.dataNonPagate} | 003 ${dates.periodo003}`,
  };
};

export const PLACEHOLDER_SOURCE_FIELDS: { id: string; label: string }[] = [
  { id: 'custom', label: 'Valore Fisso Personalizzato' },
  { id: 'nomeComune', label: 'Nome Ente (senza Comune di)' },
  { id: 'dataSituazione', label: 'Data Situazione / Fotografia Trimestre' },
  { id: 'dataNonPagate', label: 'Data Richiesta Fatture Non Pagate' },
  { id: 'data003Da', label: 'Data INIZIO Pagamenti Flusso 003 (Smart: T1 / Arretrati >= 2019)' },
  { id: 'data003A', label: 'Data FINE Pagamenti Flusso 003' },
  { id: 'periodo003', label: 'Intervallo Completo 003 (es. dal 01/01/2019 al 30/09/2027)' },
  { id: 'richiestaMaterialeAvvio', label: 'Blocco Dinamico Avvio (Password + Non pagate + 003 con date)' },
  { id: 'richiestaMaterialeMancante', label: 'Blocco Dinamico Mancanti (Solo voci ancora No + date)' },
  { id: 'anniArretrati', label: 'Anni Arretrati Rilevati' },
  { id: 'notaArretratiPre2019', label: 'Nota Automatica Esenzione Pagamenti Pre-2019' },
  { id: 'anniAllineare', label: 'Anni da Allineare' },
  { id: 'anniScadenze', label: 'Anni Correzione Scadenze' },
  { id: 'gestionale', label: 'Gestionale dell\'Ente' },
  { id: 'trimestre', label: 'Trimestre di Lavorazione con Data' },
  { id: 'annoCompetenza', label: 'Anno Competenza Esercizio' },
  { id: 'nomeUtente', label: 'Nome Utente (Username)' },
  { id: 'password', label: 'Password Accesso' },
  { id: 'tipoCredenziali', label: 'Tipo Credenziale (SPID o MEF)' },
  { id: 'referente', label: 'Nome Referente Principale' },
  { id: 'referenti', label: 'Tutti i Referenti con Ruoli' },
  { id: 'email', label: 'Email Principale' },
  { id: 'emails', label: 'Tutte le Email dei Contatti' },
  { id: 'telefono', label: 'Telefono Principale' },
  { id: 'telefoni', label: 'Tutti i Telefoni con Intestatari' },
  { id: 'materialeInviato', label: 'Stato Completo 4 Voci Materiale' },
  { id: 'materialeMancanteElenco', label: 'Elenco Documenti Mancanti (con date)' },
  { id: 'dataOraAttivazione', label: 'Data e Ora Mail Attivazione' },
  { id: 'dataOraReport', label: 'Data e Ora Invio Report' },
  { id: 'dataFattura', label: 'Data Fatturazione' },
  { id: 'dataOdierna', label: 'Data Odierna' },
  { id: 'stato', label: 'Stato Ordine' },
  { id: 'note', label: 'Note Pratica' },
];

export const DEFAULT_PLACEHOLDERS: import('../types').PlaceholderDefinition[] = [
  { id: 'PH-1', tag: '{{nome_comune}}', label: 'Nome Ente (senza Comune di)', example: 'Desio', group: 'Ente', sourceField: 'nomeComune' },
  { id: 'PH-2', tag: '{{data_situazione}}', label: 'Data Situazione / Fotografia Trimestre (es. 31/03/2027)', example: '31/03/2027', group: 'Periodo', sourceField: 'dataSituazione' },
  { id: 'PH-3', tag: '{{data_fotografia}}', label: 'Data Fotografia (alias di data_situazione)', example: '31/03/2027', group: 'Periodo', sourceField: 'dataSituazione' },
  { id: 'PH-23', tag: '{{data_non_pagate}}', label: 'Data Richiesta Non Pagate (es. 30/06/2027)', example: '30/06/2027', group: 'Periodo', sourceField: 'dataNonPagate' },
  { id: 'PH-24', tag: '{{data_003_da}}', label: 'Data INIZIO Pagamenti 003 (Smart: 01/01, trimestre o 01/01/2019)', example: '01/01/2019', group: 'Periodo', sourceField: 'data003Da' },
  { id: 'PH-25', tag: '{{data_003_a}}', label: 'Data FINE Pagamenti 003 (es. 30/09/2027)', example: '30/09/2027', group: 'Periodo', sourceField: 'data003A' },
  { id: 'PH-26', tag: '{{periodo_003}}', label: 'Intervallo Completo Pagamenti 003', example: 'dal 01/01/2019 al 30/09/2027', group: 'Periodo', sourceField: 'periodo003' },
  { id: 'PH-27', tag: '{{richiesta_materiale_avvio}}', label: 'Elenco Dinamico Avvio (Password sempre + Non pagate + 003 con date)', example: '- Password...\n- Non pagate al 30/06/2027\n- Flusso 003 dal 01/01/2027 al 30/06/2027', group: 'Materiale', sourceField: 'richiestaMaterialeAvvio' },
  { id: 'PH-28', tag: '{{richiesta_materiale_mancante}}', label: 'Elenco Dinamico Mancanti (Solo voci "No" con date esatte)', example: '- Flusso 003 dal 01/01/2019 al 30/09/2027', group: 'Materiale', sourceField: 'richiestaMaterialeMancante' },
  { id: 'PH-29', tag: '{{anni_arretrati}}', label: 'Anni Arretrati Rilevati', example: '2015 - 2026', group: 'Periodo', sourceField: 'anniArretrati' },
  { id: 'PH-30', tag: '{{nota_arretrati_pre_2019}}', label: 'Nota Automatica Esenzione Pagamenti Pre-2019', example: 'Per le fatture precedenti al 2019 non sono richiesti i dati di pagamento sullo 003.', group: 'Periodo', sourceField: 'notaArretratiPre2019' },
  { id: 'PH-4', tag: '{{anni_allineare}}', label: 'Anni da Allineare', example: '2026 - 2028', group: 'Ente', sourceField: 'anniAllineare' },
  { id: 'PH-5', tag: '{{anni_scadenze}}', label: 'Anni Correzione Scadenze', example: '2026 - 2028', group: 'Ente', sourceField: 'anniScadenze' },
  { id: 'PH-6', tag: '{{gestionale}}', label: 'Gestionale dell\'Ente', example: 'Maggioli', group: 'Ente', sourceField: 'gestionale' },
  { id: 'PH-7', tag: '{{trimestre}}', label: 'Trimestre di Lavorazione con Data', example: '1° Trimestre (al 31/03)', group: 'Periodo', sourceField: 'trimestre' },
  { id: 'PH-8', tag: '{{anno_competenza}}', label: 'Anno Competenza Esercizio', example: '2027', group: 'Periodo', sourceField: 'annoCompetenza' },
  { id: 'PH-9', tag: '{{nome_utente}}', label: 'Nome Utente (Username)', example: 'desio_tributi', group: 'Accesso', sourceField: 'nomeUtente' },
  { id: 'PH-10', tag: '{{password}}', label: 'Password / Info Credenziali', example: 'Omnia#2026!Desio', group: 'Accesso', sourceField: 'password' },
  { id: 'PH-11', tag: '{{tipo_credenziali}}', label: 'Tipo Credenziale (SPID o MEF)', example: 'SPID (Poste Italiane)', group: 'Accesso', sourceField: 'tipoCredenziali' },
  { id: 'PH-12', tag: '{{referente}}', label: 'Nome Referente Principale', example: 'Dott. Roberto Mariani', group: 'Referenti', sourceField: 'referente' },
  { id: 'PH-13', tag: '{{referenti}}', label: 'Tutti i Referenti con Ruoli', example: 'Dott. Roberto Mariani, Dott.ssa Silvia Sala', group: 'Referenti', sourceField: 'referenti' },
  { id: 'PH-14', tag: '{{email}}', label: 'Email Principale', example: 'ufficio.entrate@comune.ente.it', group: 'Contatti', sourceField: 'email' },
  { id: 'PH-15', tag: '{{emails}}', label: 'Tutte le Email dei Contatti', example: 'ufficio.entrate@comune.ente.it, tributi@comune.ente.it', group: 'Contatti', sourceField: 'emails' },
  { id: 'PH-16', tag: '{{telefono}}', label: 'Telefono Principale (con referente)', example: '0362 3921 (Centralino)', group: 'Contatti', sourceField: 'telefono' },
  { id: 'PH-17', tag: '{{telefoni}}', label: 'Tutti i Telefoni con Intestatari', example: '0362 3921 (Centralino), 335 1234567 (Mariani)', group: 'Contatti', sourceField: 'telefoni' },
  { id: 'PH-18', tag: '{{materiale_inviato}}', label: 'Stato Completo 4 Voci Materiale', example: 'Non pagate: Sì | 003: Fare senza | Password: No | Export: In elaborazione 13/11/2026', group: 'Materiale', sourceField: 'materialeInviato' },
  { id: 'PH-19', tag: '{{materiale_mancante_elenco}}', label: 'Elenco Documenti Mancanti (con date calcolate)', example: 'Non pagate al 30/06/2027, Flusso 003 (pagamenti dal 01/01/2027 al 30/06/2027)', group: 'Materiale', sourceField: 'materialeMancanteElenco' },
  { id: 'PH-20', tag: '{{data_ora_attivazione}}', label: 'Data e Ora Mail Attivazione', example: '24/10/2026 10:30', group: 'Avanzamento', sourceField: 'dataOraAttivazione' },
  { id: 'PH-21', tag: '{{data_odierna}}', label: 'Data Odierna', example: '30/10/2026', group: 'Avanzamento', sourceField: 'dataOdierna' },
  { id: 'PH-22', tag: '{{note}}', label: 'Note Pratica', example: 'Note operative', group: 'Note', sourceField: 'note' },
];

export const AVAILABLE_PLACEHOLDERS = DEFAULT_PLACEHOLDERS;

export const formatDateIT = (dateStr?: string): string => {
  if (!dateStr) return 'N.D.';
  try {
    if (dateStr.includes('T')) {
      const [dPart, tPart] = dateStr.split('T');
      const p = dPart.split('-');
      const time = tPart ? ` ${tPart.slice(0, 5)}` : '';
      if (p.length === 3) return `${p[2]}/${p[1]}/${p[0]}${time}`;
    }
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString('it-IT');
  } catch {
    return dateStr;
  }
};

export const getTrimestreLabel = (t: string, anno?: number): string => {
  const annoStr = anno ? `/${anno}` : '';
  switch (t) {
    case 'T1_APRILE':
      return `1° Trimestre (al 31/03${annoStr})`;
    case 'T2_LUGLIO':
      return `2° Trimestre (al 30/06${annoStr})`;
    case 'T3_OTTOBRE':
      return `3° Trimestre (al 30/09${annoStr})`;
    case 'T4_GENNAIO':
      return `4° Trimestre (al 31/12${annoStr})`;
    default:
      return t;
  }
};

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildOrderFieldValuesMap(order: Order): Record<string, string> {
  const todayStr = formatDateIT(new Date().toISOString());
  const dataAttivazioneStr = order.dataOraAttivazione ? formatDateIT(order.dataOraAttivazione) : 'Non ancora inviata';
  const dataSituazioneStr = getDataSituazioneTrimestre(order.trimestre, order.annoCompetenza);
  const emailDates = calculateOrderEmailDates(order);

  const mat = order.materiale;
  const exportLabel =
    mat.exportRicevuto === 'In elaborazione' && mat.exportData
      ? `In elaborazione ${mat.exportData}`
      : mat.exportRicevuto;
  const matSummary = `Non pagate: ${mat.nonPagate} | 003: ${mat.flusso003} | Password: ${mat.passwordRicevuta} | Export: ${exportLabel}`;
  const mancanti = getMaterialeMancanteList(mat, order);
  const mancantiStr = mancanti.length > 0 ? mancanti.join(', ') : 'Nessun materiale mancante (Tutto ricevuto)';

  const cleanName = cleanComuneName(order.nomeComune);

  const primaryRef = order.referenti?.[0]?.nome || 'Gentile Referente';
  const allRefs = order.referenti?.map((r) => r.nome + (r.ruolo ? ` (${r.ruolo})` : '')).join(', ') || 'Referente';

  const primaryEmail = order.emails?.[0] || '';
  const allEmails = order.emails?.join(', ') || '';

  const primaryTel = order.telefoni?.[0]
    ? `${order.telefoni[0].numero}${order.telefoni[0].intestatario ? ` (${order.telefoni[0].intestatario})` : ''}`
    : '';

  const allTels = order.telefoni
    ?.map((t) => `${t.numero}${t.intestatario ? ` (${t.intestatario})` : ''}`)
    .join(', ') || '';

  const tipoCredStr =
    order.credenziali?.tipo === 'SPID'
      ? `SPID (${order.credenziali.spidProvider || 'Provider non spec.'})`
      : 'MEF';

  return {
    nomeComune: cleanName,
    anniAllineare: order.anniAllineare || '',
    anniScadenze: order.anniScadenze || 'Non acquistato',
    dataSituazione: dataSituazioneStr,
    dataNonPagate: emailDates.dataNonPagate,
    data003Da: emailDates.data003Da,
    data003A: emailDates.data003A,
    periodo003: emailDates.periodo003,
    anniArretrati: emailDates.anniArretrati,
    notaArretratiPre2019: emailDates.notaArretratiPre2019,
    richiestaMaterialeAvvio: buildDynamicActivationRequest(order),
    richiestaMaterialeMancante: buildDynamicMissingRequest(order),
    gestionale: order.gestionale || 'Non specificato',
    annoCompetenza: String(order.annoCompetenza || ''),
    trimestre: getTrimestreLabel(order.trimestre, order.annoCompetenza),
    nomeUtente: order.credenziali?.nomeUtente || '',
    password: order.credenziali?.password || '',
    tipoCredenziali: tipoCredStr,
    referente: primaryRef,
    referenti: allRefs,
    email: primaryEmail,
    emails: allEmails,
    telefono: primaryTel,
    telefoni: allTels,
    materialeInviato: matSummary,
    materialeMancanteElenco: mancantiStr,
    dataOraAttivazione: dataAttivazioneStr,
    dataOraReport: order.dataOraReport || '',
    dataFattura: order.dataFattura || '',
    dataOdierna: todayStr,
    stato: order.stato || '',
    note: order.note || '',
  };
}

export const renderTemplateText = (
  text: string,
  order: Order,
  customPlaceholders?: import('../types').PlaceholderDefinition[]
): string => {
  if (!text) return '';

  const fieldValues = buildOrderFieldValuesMap(order);
  let result = text;

  // Apply user-managed / edited placeholders first (supports renamed tags and custom values)
  if (customPlaceholders && customPlaceholders.length > 0) {
    for (const ph of customPlaceholders) {
      if (!ph.tag) continue;
      let val = ph.customValue ?? '';
      if (ph.sourceField && ph.sourceField !== 'custom') {
        val = fieldValues[ph.sourceField] ?? ph.customValue ?? '';
      }
      result = result.replace(new RegExp(escapeRegExp(ph.tag), 'gi'), val);
    }
  }

  // Fallback for any standard built-in tags still present in existing templates
  result = result.replace(/\{\{nome_comune\}\}/gi, fieldValues.nomeComune);
  result = result.replace(/\{\{anni_allineare\}\}/gi, fieldValues.anniAllineare);
  result = result.replace(/\{\{anni_scadenze\}\}/gi, fieldValues.anniScadenze);
  result = result.replace(/\{\{data_situazione\}\}/gi, fieldValues.dataSituazione);
  result = result.replace(/\{\{data_fotografia\}\}/gi, fieldValues.dataSituazione);
  result = result.replace(/\{\{data_non_pagate\}\}/gi, fieldValues.dataNonPagate);
  result = result.replace(/\{\{data_003_da\}\}/gi, fieldValues.data003Da);
  result = result.replace(/\{\{data_003_a\}\}/gi, fieldValues.data003A);
  result = result.replace(/\{\{periodo_003\}\}/gi, fieldValues.periodo003);
  result = result.replace(/\{\{anni_arretrati\}\}/gi, fieldValues.anniArretrati);
  result = result.replace(/\{\{nota_arretrati_pre_2019\}\}/gi, fieldValues.notaArretratiPre2019);
  result = result.replace(/\{\{richiesta_materiale_avvio\}\}/gi, fieldValues.richiestaMaterialeAvvio);
  result = result.replace(/\{\{richiesta_materiale_mancante\}\}/gi, fieldValues.richiestaMaterialeMancante);
  result = result.replace(/\{\{gestionale\}\}/gi, fieldValues.gestionale);
  result = result.replace(/\{\{anno_competenza\}\}/gi, fieldValues.annoCompetenza);
  result = result.replace(/\{\{trimestre\}\}/gi, fieldValues.trimestre);
  result = result.replace(/\{\{nome_utente\}\}/gi, fieldValues.nomeUtente);
  result = result.replace(/\{\{password\}\}/gi, fieldValues.password);
  result = result.replace(/\{\{tipo_credenziali\}\}/gi, fieldValues.tipoCredenziali);
  result = result.replace(/\{\{referente\}\}/gi, fieldValues.referente);
  result = result.replace(/\{\{referenti\}\}/gi, fieldValues.referenti);
  result = result.replace(/\{\{email\}\}/gi, fieldValues.email);
  result = result.replace(/\{\{emails\}\}/gi, fieldValues.emails);
  result = result.replace(/\{\{telefono\}\}/gi, fieldValues.telefono);
  result = result.replace(/\{\{telefoni\}\}/gi, fieldValues.telefoni);
  result = result.replace(/\{\{materiale_inviato\}\}/gi, fieldValues.materialeInviato);
  result = result.replace(/\{\{materiale_mancante_elenco\}\}/gi, fieldValues.materialeMancanteElenco);
  result = result.replace(/\{\{data_ora_attivazione\}\}/gi, fieldValues.dataOraAttivazione);
  result = result.replace(/\{\{data_ora_report\}\}/gi, fieldValues.dataOraReport);
  result = result.replace(/\{\{data_fattura\}\}/gi, fieldValues.dataFattura);
  result = result.replace(/\{\{data_odierna\}\}/gi, fieldValues.dataOdierna);
  result = result.replace(/\{\{stato\}\}/gi, fieldValues.stato);
  result = result.replace(/\{\{note\}\}/gi, fieldValues.note);

  return result;
};

export const renderTemplateHtml = (
  html: string,
  order: Order,
  customPlaceholders?: PlaceholderDefinition[]
): string => {
  if (!html) return '';

  const fieldValues = buildOrderFieldValuesMap(order);
  let result = sanitizeTemplateHtml(html);

  const toSafeHtmlVal = (val: string) => escapeHtml(val).replace(/\r?\n/g, '<br>');

  if (customPlaceholders && customPlaceholders.length > 0) {
    for (const ph of customPlaceholders) {
      if (!ph.tag) continue;
      let val = ph.customValue ?? '';
      if (ph.sourceField && ph.sourceField !== 'custom') {
        val = fieldValues[ph.sourceField] ?? ph.customValue ?? '';
      }
      result = result.replace(new RegExp(escapeRegExp(ph.tag), 'gi'), toSafeHtmlVal(val));
    }
  }

  result = result.replace(/\{\{nome_comune\}\}/gi, toSafeHtmlVal(fieldValues.nomeComune));
  result = result.replace(/\{\{anni_allineare\}\}/gi, toSafeHtmlVal(fieldValues.anniAllineare));
  result = result.replace(/\{\{anni_scadenze\}\}/gi, toSafeHtmlVal(fieldValues.anniScadenze));
  result = result.replace(/\{\{data_situazione\}\}/gi, toSafeHtmlVal(fieldValues.dataSituazione));
  result = result.replace(/\{\{data_fotografia\}\}/gi, toSafeHtmlVal(fieldValues.dataSituazione));
  result = result.replace(/\{\{data_non_pagate\}\}/gi, toSafeHtmlVal(fieldValues.dataNonPagate));
  result = result.replace(/\{\{data_003_da\}\}/gi, toSafeHtmlVal(fieldValues.data003Da));
  result = result.replace(/\{\{data_003_a\}\}/gi, toSafeHtmlVal(fieldValues.data003A));
  result = result.replace(/\{\{periodo_003\}\}/gi, toSafeHtmlVal(fieldValues.periodo003));
  result = result.replace(/\{\{anni_arretrati\}\}/gi, toSafeHtmlVal(fieldValues.anniArretrati));
  result = result.replace(/\{\{nota_arretrati_pre_2019\}\}/gi, toSafeHtmlVal(fieldValues.notaArretratiPre2019));
  result = result.replace(/\{\{richiesta_materiale_avvio\}\}/gi, toSafeHtmlVal(fieldValues.richiestaMaterialeAvvio));
  result = result.replace(/\{\{richiesta_materiale_mancante\}\}/gi, toSafeHtmlVal(fieldValues.richiestaMaterialeMancante));
  result = result.replace(/\{\{gestionale\}\}/gi, toSafeHtmlVal(fieldValues.gestionale));
  result = result.replace(/\{\{anno_competenza\}\}/gi, toSafeHtmlVal(fieldValues.annoCompetenza));
  result = result.replace(/\{\{trimestre\}\}/gi, toSafeHtmlVal(fieldValues.trimestre));
  result = result.replace(/\{\{nome_utente\}\}/gi, toSafeHtmlVal(fieldValues.nomeUtente));
  result = result.replace(/\{\{password\}\}/gi, toSafeHtmlVal(fieldValues.password));
  result = result.replace(/\{\{tipo_credenziali\}\}/gi, toSafeHtmlVal(fieldValues.tipoCredenziali));
  result = result.replace(/\{\{referente\}\}/gi, toSafeHtmlVal(fieldValues.referente));
  result = result.replace(/\{\{referenti\}\}/gi, toSafeHtmlVal(fieldValues.referenti));
  result = result.replace(/\{\{email\}\}/gi, toSafeHtmlVal(fieldValues.email));
  result = result.replace(/\{\{emails\}\}/gi, toSafeHtmlVal(fieldValues.emails));
  result = result.replace(/\{\{telefono\}\}/gi, toSafeHtmlVal(fieldValues.telefono));
  result = result.replace(/\{\{telefoni\}\}/gi, toSafeHtmlVal(fieldValues.telefoni));
  result = result.replace(/\{\{materiale_inviato\}\}/gi, toSafeHtmlVal(fieldValues.materialeInviato));
  result = result.replace(/\{\{materiale_mancante_elenco\}\}/gi, toSafeHtmlVal(fieldValues.materialeMancanteElenco));
  result = result.replace(/\{\{data_ora_attivazione\}\}/gi, toSafeHtmlVal(fieldValues.dataOraAttivazione));
  result = result.replace(/\{\{data_ora_report\}\}/gi, toSafeHtmlVal(fieldValues.dataOraReport));
  result = result.replace(/\{\{data_fattura\}\}/gi, toSafeHtmlVal(fieldValues.dataFattura));
  result = result.replace(/\{\{data_odierna\}\}/gi, toSafeHtmlVal(fieldValues.dataOdierna));
  result = result.replace(/\{\{stato\}\}/gi, toSafeHtmlVal(fieldValues.stato));
  result = result.replace(/\{\{note\}\}/gi, toSafeHtmlVal(fieldValues.note));

  return result;
};

export const renderEmail = (
  template: { oggetto: string; corpo: string; corpoHtml?: string },
  order: Order,
  customPlaceholders?: PlaceholderDefinition[]
): RenderedEmail => {
  const renderedHtml = template.corpoHtml?.trim()
    ? renderTemplateHtml(template.corpoHtml, order, customPlaceholders)
    : undefined;
  const plainFromTemplate = renderTemplateText(template.corpo, order, customPlaceholders);
  const renderedPlain = plainFromTemplate || (renderedHtml ? htmlToPlainText(renderedHtml) : '');

  return {
    to: order.emails?.join('; ') || '',
    subject: renderTemplateText(template.oggetto, order, customPlaceholders),
    body: renderedPlain,
    bodyHtml: renderedHtml,
  };
};

export const createMailtoLink = (to: string, subject: string, body: string): string => {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
};

export const createOutlookWebLink = (to: string, subject: string, body: string): string => {
  return `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
};

export const generateEmlFileContent = (
  to: string,
  subject: string,
  body: string,
  sender?: string,
  bodyHtml?: string
): string => {
  const dateStr = new Date().toUTCString();
  const cleanSender = (sender || '').trim();
  const baseHeaders = [
    ...(cleanSender
      ? [`From: ${cleanSender}`, `X-Sender: ${cleanSender}`, `Reply-To: ${cleanSender}`]
      : []),
    `To: ${to}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`,
    `Date: ${dateStr}`,
    `MIME-Version: 1.0`,
    `X-Unsent: 1`,
  ];

  if (bodyHtml && bodyHtml.trim()) {
    const boundary = `----=_PCCDesk_${Date.now()}`;
    const fullHtml = wrapEmailHtmlDocument(bodyHtml);
    return [
      ...baseHeaders,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      ``,
      `--${boundary}`,
      `Content-Type: text/plain; charset=utf-8; format=flowed`,
      `Content-Transfer-Encoding: 8bit`,
      ``,
      body,
      ``,
      `--${boundary}`,
      `Content-Type: text/html; charset=utf-8`,
      `Content-Transfer-Encoding: 8bit`,
      ``,
      fullHtml,
      ``,
      `--${boundary}--`,
    ].join('\r\n');
  }

  return [
    ...baseHeaders,
    `Content-Type: text/plain; charset=utf-8; format=flowed`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    body,
  ].join('\r\n');
};

export const downloadAsEml = (
  to: string,
  subject: string,
  body: string,
  filenameSuffix?: string,
  bodyHtml?: string,
  senderEmail?: string
): void => {
  const content = generateEmlFileContent(to, subject, body, senderEmail, bodyHtml);
  const cleanSubject = (subject || 'mail').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 30);
  const cleanSuffix = (filenameSuffix || 'ente').replace(/^Comune\s+di\s+/i, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Outlook_${cleanSubject}_${cleanSuffix}_${Date.now()}.eml`;
  triggerFileDownload(content, filename, 'message/rfc822');
};
