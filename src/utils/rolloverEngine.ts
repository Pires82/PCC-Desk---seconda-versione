import { Order, Trimestre, MaterialeDettaglio } from '../types';
import { cleanComuneName, advanceYearRange } from './emailRenderer';

/**
 * Checks whether a service year string covers a specific target year.
 * E.g. "2026" covers 2026 only.
 * "2026 - 2027" covers 2026 and 2027, but not 2028.
 * "2026 - 2028" covers 2026, 2027, 2028, but not 2029.
 * "Non acquistato" or "-" covers nothing.
 */
export const checkServiceCoversYear = (serviceYearsStr?: string, targetYear?: number): boolean => {
  if (!serviceYearsStr || !targetYear) return false;
  const cleanStr = serviceYearsStr.trim();
  if (cleanStr === '-' || cleanStr.toLowerCase().includes('non acquistat')) {
    return false;
  }

  // Check multi-year range e.g. "2026 - 2028"
  const rangeMatch = cleanStr.match(/(\d{4})\s*-\s*(\d{4})/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    return targetYear >= start && targetYear <= end;
  }

  // Check single years list or isolated 4-digit years
  const years = cleanStr.match(/\b(20\d\d)\b/g);
  if (years) {
    return years.map(Number).includes(targetYear);
  }

  return false;
};

/**
 * Determines target quarter for future year purchase based on acquisition month:
 * - Fra Novembre e Febbraio -> 4° Trimestre (T4_GENNAIO, al 31/12)
 * - Ad Aprile (o Marzo/Aprile) -> 1° Trimestre (T1_APRILE, al 31/03)
 * - Fra Maggio e Luglio -> 2° Trimestre (T2_LUGLIO, al 30/06)
 * - Fra Agosto e Ottobre -> 3° Trimestre (T3_OTTOBRE, al 30/09)
 */
export const inferPeriodFromOrderDate = (
  dateStr?: string
): { trimestre: Trimestre; annoCompetenza: number; meseAcquistoLabel: string } | null => {
  if (!dateStr) return null;
  let year: number | null = null;
  let month: number | null = null;

  const isoMatch = dateStr.match(/^(\d{4})-(\d{2})(?:-\d{2})?/);
  if (isoMatch) {
    year = parseInt(isoMatch[1], 10);
    month = parseInt(isoMatch[2], 10);
  } else {
    const itMatch = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (itMatch) {
      month = parseInt(itMatch[2], 10);
      year = parseInt(itMatch[3], 10);
    }
  }

  if (!year || !month || month < 1 || month > 12) return null;

  if (month >= 11) {
    return { trimestre: 'T4_GENNAIO', annoCompetenza: year, meseAcquistoLabel: 'Novembre - Febbraio' };
  }
  if (month <= 2) {
    return { trimestre: 'T4_GENNAIO', annoCompetenza: year - 1, meseAcquistoLabel: 'Novembre - Febbraio' };
  }
  if (month >= 3 && month <= 4) {
    return { trimestre: 'T1_APRILE', annoCompetenza: year, meseAcquistoLabel: 'Aprile' };
  }
  if (month >= 5 && month <= 7) {
    return { trimestre: 'T2_LUGLIO', annoCompetenza: year, meseAcquistoLabel: 'Maggio - Luglio' };
  }
  return { trimestre: 'T3_OTTOBRE', annoCompetenza: year, meseAcquistoLabel: 'Agosto - Ottobre' };
};

export const determineTargetQuarterFromAcquisition = (monthOrDate?: string): Trimestre => {
  if (!monthOrDate) {
    // Default to current calendar month
    const curMonth = new Date().getMonth() + 1; // 1 - 12
    if (curMonth >= 11 || curMonth <= 2) return 'T4_GENNAIO';
    if (curMonth >= 3 && curMonth <= 4) return 'T1_APRILE';
    if (curMonth >= 5 && curMonth <= 7) return 'T2_LUGLIO';
    return 'T3_OTTOBRE';
  }

  const inferred = inferPeriodFromOrderDate(monthOrDate);
  if (inferred) {
    return inferred.trimestre;
  }

  const str = monthOrDate.toLowerCase();
  if (str.includes('nov') || str.includes('dic') || str.includes('gen') || str.includes('feb') || str.includes('quarto') || str.includes('t4')) {
    return 'T4_GENNAIO';
  }
  if (str.includes('apr') || str.includes('mar') || str.includes('primo') || str.includes('t1')) {
    return 'T1_APRILE';
  }
  if (str.includes('mag') || str.includes('giu') || str.includes('lug') || str.includes('secondo') || str.includes('t2')) {
    return 'T2_LUGLIO';
  }
  if (str.includes('ago') || str.includes('set') || str.includes('ott') || str.includes('terzo') || str.includes('t3')) {
    return 'T3_OTTOBRE';
  }

  return 'T1_APRILE';
};

export type MaterialCellStatus = 'verde' | 'giallo' | 'vuoto';

/**
 * Evaluates the 3 fundamental material parameters (Non pagate, 003, Password).
 * Export is NOT fundamental and does not affect the green/yellow status.
 *
 * - Verde: If (Non pagate is Sì or Fare senza) AND (003 is Sì or Fare senza) AND (Password is Sì).
 * - Giallo: If one or more of these 3 parameters are 'No'.
 * - Vuoto ("-"): If no material has ever been sent (all '-' or initial state after rollover).
 */
export const getMaterialCellStatus = (mat?: Partial<MaterialeDettaglio>): MaterialCellStatus => {
  if (!mat) return 'vuoto';
  const np = mat.nonPagate;
  const f003 = mat.flusso003;
  const pwd = mat.passwordRicevuta;

  // Se tutti i tre parametri fondamentali sono non definiti o trattino
  const isUntouched = (!np || np === '-') && (!f003 || f003 === '-') && (!pwd || pwd === '-');
  if (isUntouched) {
    return 'vuoto';
  }

  // Se uno o più parametri fondamentali sono No -> Giallo
  if (np === 'No' || f003 === 'No' || pwd === 'No') {
    return 'giallo';
  }

  // Se tutti e 3 sono validati -> Verde
  const npOk = np === 'Sì' || np === 'Fare senza';
  const f003Ok = f003 === 'Sì' || f003 === 'Fare senza';
  const pwdOk = pwd === 'Sì';

  if (npOk && f003Ok && pwdOk) {
    return 'verde';
  }

  return 'vuoto';
};

/**
 * Creates clean initial material with all items set to "-"
 */
export const createCleanMaterial = (): MaterialeDettaglio => ({
  nonPagate: '-',
  flusso003: '-',
  passwordRicevuta: '-',
  exportRicevuto: '-',
});

/**
 * An order is "Lavorabile" when all working material has arrived / is ready
 * (cell is green) and the order has not been completed or cancelled yet.
 */
export const isOrderLavorabile = (order: Order): boolean => {
  const matStatus = getMaterialCellStatus(order.materiale);
  if (matStatus !== 'verde') return false;

  const rowState = order.rigaStato || (order.finito === 'Sì' ? 'Completato' : 'InCorso');
  if (rowState === 'Completato' || rowState === 'Annullato') return false;
  if (order.finito === 'Sì') return false;

  return true;
};

/**
 * Strips resolved arretrati from a year range string when rolling over after billing.
 * E.g., if range is "2015 - 2026" and currentYear is 2026:
 * - Arretrati were 2015 - 2025.
 * - Once billed, for subsequent quarters the range becomes "2026".
 * E.g., if range was "2015 - 2028" and currentYear is 2026:
 * - Becomes "2026 - 2028".
 */
export const stripArretratiFromYearRange = (rangeStr?: string, currentYear?: number): string => {
  if (!rangeStr || !currentYear) return rangeStr || '-';
  const cleanStr = rangeStr.trim();
  if (cleanStr === '-' || cleanStr.toLowerCase().includes('non acquistat')) {
    return cleanStr;
  }

  const rangeMatch = cleanStr.match(/(\d{4})\s*-\s*(\d{4})/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (start < currentYear) {
      if (end === currentYear) {
        return `${currentYear}`;
      } else if (end > currentYear) {
        return `${currentYear} - ${end}`;
      }
    }
  }

  return cleanStr;
};

/**
 * Extracts and returns the arretrati range string if present.
 * E.g. "2015 - 2026" with current year 2026 returns "2015 - 2025".
 */
export const extractArretratiRange = (rangeStr?: string, currentYear?: number): string | null => {
  if (!rangeStr || !currentYear) return null;
  const cleanStr = rangeStr.trim();
  const rangeMatch = cleanStr.match(/(\d{4})\s*-\s*(\d{4})/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (start < currentYear) {
      const prevYear = currentYear - 1;
      return start === prevYear ? `${start}` : `${start} - ${prevYear}`;
    }
  }
  return null;
};

export interface RolloverSequenceState {
  prefix: string;
  nextSequence: number;
  usedIds: Set<string>;
}

/**
 * Computes the next unused numeric sequence for `ORD-{year}-{T1|T2|T3|T4}-{seq}`
 * across ALL existing orders (including Cestino) so rollover IDs never collide.
 */
export const createPeriodOrderSequenceState = (
  existingOrders: Order[],
  targetYear: number,
  targetQuarter: Trimestre
): RolloverSequenceState => {
  const qPrefix = targetQuarter.slice(0, 2);
  const prefix = `ORD-${targetYear}-${qPrefix}-`;
  const idRegex = new RegExp(`^ORD-${targetYear}-${qPrefix}-(\\d+)$`);
  const usedIds = new Set<string>();
  let maxSeq = 0;

  for (const o of existingOrders) {
    if (!o.id) continue;
    usedIds.add(o.id);
    const exactMatch = o.id.match(idRegex);
    if (exactMatch) {
      const n = parseInt(exactMatch[1], 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    } else if (o.annoCompetenza === targetYear && o.trimestre === targetQuarter) {
      const tailMatch = o.id.match(/-(\d+)$/);
      if (tailMatch) {
        const n = parseInt(tailMatch[1], 10);
        if (!Number.isNaN(n) && n > maxSeq && n < 100000) maxSeq = n;
      }
    }
  }

  return {
    prefix,
    nextSequence: maxSeq + 1,
    usedIds,
  };
};

export const allocateNextPeriodOrderId = (state: RolloverSequenceState): string => {
  let candidate = `${state.prefix}${String(state.nextSequence).padStart(3, '0')}`;
  while (state.usedIds.has(candidate)) {
    state.nextSequence += 1;
    candidate = `${state.prefix}${String(state.nextSequence).padStart(3, '0')}`;
  }
  state.usedIds.add(candidate);
  state.nextSequence += 1;
  return candidate;
};

export interface NonDestructiveRolloverResult {
  createdOrders: Order[];
  skippedExistingOrders: Order[];
  firstSequenceNumber: number;
}

/**
 * Plans a non-destructive rollover into (newYear, newQuarter):
 * - Deduplicates source orders by normalized municipality name.
 * - Filters by year coverage when moving to a new year.
 * - Skips any municipality that already has an active order in (newYear, newQuarter)
 *   so existing work/progress in the target period is NEVER overwritten or deleted.
 * - Assigns progressive IDs strictly beyond any existing IDs in the dataset (including Cestino).
 */
export const prepareNonDestructiveRolloverOrders = (params: {
  existingOrders: Order[];
  ordersToRollover: Order[];
  sourceYear: number;
  sourceQuarter: Trimestre;
  newYear: number;
  newQuarter: Trimestre;
  stamp: { dataOra: string; isoTs: string };
  todayIso?: string;
}): NonDestructiveRolloverResult => {
  const {
    existingOrders,
    ordersToRollover,
    sourceYear,
    sourceQuarter,
    newYear,
    newQuarter,
    stamp,
    todayIso = new Date().toISOString().split('T')[0],
  } = params;

  let defaultScadenza = `${newYear}-04-15`;
  if (newQuarter === 'T2_LUGLIO') defaultScadenza = `${newYear}-07-15`;
  else if (newQuarter === 'T3_OTTOBRE') defaultScadenza = `${newYear}-10-15`;
  else if (newQuarter === 'T4_GENNAIO') defaultScadenza = `${newYear + 1}-01-15`;

  const isNewYear = newYear !== sourceYear;

  const dedupedSource: Order[] = [];
  const seenSourceNames = new Set<string>();
  for (const orig of ordersToRollover) {
    if (orig.cestinato) continue;
    if (
      isNewYear &&
      !checkServiceCoversYear(orig.anniAllineare, newYear) &&
      !checkServiceCoversYear(orig.anniScadenze, newYear)
    ) {
      continue;
    }
    const normName = cleanComuneName(orig.nomeComune).toLowerCase();
    if (!normName || seenSourceNames.has(normName)) continue;
    seenSourceNames.add(normName);
    dedupedSource.push(orig);
  }

  const existingTargetComuni = new Set<string>();
  for (const o of existingOrders) {
    if (!o.cestinato && o.annoCompetenza === newYear && o.trimestre === newQuarter) {
      existingTargetComuni.add(cleanComuneName(o.nomeComune).toLowerCase());
    }
  }

  const seqState = createPeriodOrderSequenceState(existingOrders, newYear, newQuarter);
  const firstSequenceNumber = seqState.nextSequence;
  const createdOrders: Order[] = [];
  const skippedExistingOrders: Order[] = [];

  for (let i = 0; i < dedupedSource.length; i++) {
    const orig = dedupedSource[i];
    const normName = cleanComuneName(orig.nomeComune).toLowerCase();

    if (existingTargetComuni.has(normName)) {
      skippedExistingOrders.push(orig);
      continue;
    }

    existingTargetComuni.add(normName);
    const cleanId = allocateNextPeriodOrderId(seqState);

    let updatedAnniAllineare = isNewYear
      ? checkServiceCoversYear(orig.anniAllineare, newYear)
        ? advanceYearRange(orig.anniAllineare, newYear)
        : '-'
      : orig.anniAllineare;

    const arretratiBilled = Boolean(orig.arretratiFatturati || (orig.haArretrati && orig.dataFattura));
    let remainingArretrati = Boolean(orig.haArretrati);
    if (arretratiBilled) {
      updatedAnniAllineare = stripArretratiFromYearRange(updatedAnniAllineare, newYear);
      remainingArretrati = false;
    }

    const updatedAnniScadenze = isNewYear
      ? checkServiceCoversYear(orig.anniScadenze, newYear)
        ? advanceYearRange(orig.anniScadenze, newYear)
        : 'Non acquistato'
      : orig.anniScadenze || updatedAnniAllineare;

    createdOrders.push({
      id: cleanId,
      nomeComune: cleanComuneName(orig.nomeComune),
      anniAllineare: updatedAnniAllineare,
      anniScadenze: updatedAnniScadenze,
      annoCompetenza: newYear,
      trimestre: newQuarter,
      servizioScadenze: {
        acquistato: checkServiceCoversYear(orig.anniScadenze, newYear) ? 'Sì' : 'No',
        completato: 'No',
      },
      credenziali: { ...orig.credenziali },
      referenti: orig.referenti ? orig.referenti.map((r) => ({ ...r })) : [],
      emails: orig.emails ? [...orig.emails] : [],
      telefoni: orig.telefoni ? orig.telefoni.map((t) => ({ ...t })) : [],
      altriServizi: !isNewYear && orig.altriServizi ? orig.altriServizi.map((s) => ({ ...s })) : [],
      costiServizi: !isNewYear && orig.costiServizi ? { ...orig.costiServizi } : undefined,
      materiale: createCleanMaterial(),
      dataOraAttivazione: undefined,
      fattoStepPrecedente: 'No',
      dataOraReport: undefined,
      dataFattura: undefined,
      haArretrati: remainingArretrati,
      arretratiFatturati: false,
      finito: 'No',
      gestionale: orig.gestionale,
      note: orig.note || undefined,
      rigaStato: 'InCorso',
      rigaCompletata: false,
      rigaAnnullata: false,
      dataScadenzaMateriale: defaultScadenza,
      dataInserimento: todayIso,
      stato: 'In attesa materiale',
      storicoModifiche: [
        {
          id: `DRY-ROLL-${Date.now()}-${i}`,
          dataOra: stamp.dataOra,
          isoTs: stamp.isoTs,
          tipo: 'creazione' as const,
          titolo: `Ribaltato in ${newYear} (${newQuarter})`,
          dettaglio: `Generato da foglio ${sourceYear} (${sourceQuarter}). Allineamento: ${updatedAnniAllineare}; Scadenze: ${updatedAnniScadenze}.`,
        },
        ...(orig.storicoModifiche || []),
      ].slice(0, 150),
    });
  }

  return {
    createdOrders,
    skippedExistingOrders,
    firstSequenceNumber,
  };
};
