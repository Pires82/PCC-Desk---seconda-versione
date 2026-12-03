import { Order, EmailTemplate, AutomationRule, EmailLog, PlaceholderDefinition, DriveSyncTarget, SecurityConfig, QueuedEmail } from '../types';
import { DEFAULT_PLACEHOLDERS } from './emailRenderer';
import {
  DEFAULT_ACCESS_PASSWORD_HASH,
  DEFAULT_PASSEPARTOUT_HASH,
  MASTER_ADMIN_EMAIL,
  withSecurityPresetMarker,
} from './security';

const STORAGE_KEYS = {
  ORDERS: 'omniadesk_orders_v4',
  TEMPLATES: 'omniadesk_templates_v4',
  RULES: 'omniadesk_rules_v4',
  LOGS: 'omniadesk_logs_v4',
  PLACEHOLDERS: 'omniadesk_placeholders_v4',
  DRIVE_TARGETS: 'omniadesk_drive_targets_v4',
  SECURITY: 'omniadesk_security_v5',
  OUTLOOK_SENDER: 'omniadesk_outlook_sender_v4',
  M365_SENDER: 'omniadesk_m365_sender_v4',
  FILTER_PRESETS: 'omniadesk_filter_presets_v4',
  SETUP_COMPLETED: 'omniadesk_setup_completed_v2',
  SHARED_WORK_EMAIL: 'omniadesk_shared_work_email_v1',
  QUEUED_EMAILS: 'omniadesk_queued_emails_v1',
};

export const loadSharedWorkEmail = (): string => {
  try {
    return (localStorage.getItem(STORAGE_KEYS.SHARED_WORK_EMAIL) || '').trim().toLowerCase();
  } catch {
    return '';
  }
};

export const saveSharedWorkEmail = (email: string): void => {
  try {
    const norm = email.trim().toLowerCase();
    if (norm) {
      localStorage.setItem(STORAGE_KEYS.SHARED_WORK_EMAIL, norm);
    } else {
      localStorage.removeItem(STORAGE_KEYS.SHARED_WORK_EMAIL);
    }
  } catch (e) {
    console.error('Failed to save shared work email', e);
  }
};

export const loadSetupCompleted = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_KEYS.SETUP_COMPLETED) === 'true';
  } catch {
    return false;
  }
};

export const saveSetupCompleted = (completed: boolean): void => {
  try {
    if (completed) {
      localStorage.setItem(STORAGE_KEYS.SETUP_COMPLETED, 'true');
    } else {
      localStorage.removeItem(STORAGE_KEYS.SETUP_COMPLETED);
    }
  } catch (e) {
    console.error('Failed to save setup completed state', e);
  }
};

export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  adminEmail: MASTER_ADMIN_EMAIL,
  accessPasswordEnabled: true,
  accessPasswordHash: DEFAULT_ACCESS_PASSWORD_HASH,
  passepartoutHash: DEFAULT_PASSEPARTOUT_HASH,
  isLocked: false,
  updatedBy: withSecurityPresetMarker(MASTER_ADMIN_EMAIL),
};

const LEGACY_DEMO_ORDERS_MAP = new Map<string, { comune: string; username: string }>([
  ['ORD-001', { comune: 'sesto san giovanni', username: 'sesto_tributi' }],
  ['ORD-002', { comune: 'cernusco sul naviglio', username: 'cernusco_spid_adm' }],
  ['ORD-003', { comune: 'desio', username: 'desio_entrate_admin' }],
  ['ORD-004', { comune: 'legnano', username: 'legnano_servizio' }],
  ['ORD-005', { comune: 'rho', username: 'rho_ragioneria' }],
]);

const LEGACY_DEMO_CREDENTIALS_BY_COMUNE = new Map<string, string>([
  ['sesto san giovanni', 'sesto_tributi'],
  ['cernusco sul naviglio', 'cernusco_spid_adm'],
  ['desio', 'desio_entrate_admin'],
  ['legnano', 'legnano_servizio'],
  ['rho', 'rho_ragioneria'],
]);

const LEGACY_DEMO_LOGS_MAP = new Map<string, { comune: string; email: string }>([
  ['LOG-001', { comune: 'desio', email: 'ufficio.entrate@comune.desio.mb.it' }],
  ['LOG-002', { comune: 'rho', email: 'ragioneria@comune.rho.mi.it' }],
]);

export const isLegacyDemoOrder = (order: Order): boolean => {
  const comune = String(order.nomeComune || '')
    .replace(/^comune\s+di\s+/i, '')
    .trim()
    .toLowerCase();
  const username = String(order.credenziali?.nomeUtente || '').trim().toLowerCase();
  if (!comune || !username) return false;

  const expectedDemoUsername = LEGACY_DEMO_CREDENTIALS_BY_COMUNE.get(comune);
  if (expectedDemoUsername && expectedDemoUsername === username) {
    return true;
  }

  const sig = LEGACY_DEMO_ORDERS_MAP.get(String(order.id || '').trim());
  return Boolean(sig && comune === sig.comune && username === sig.username);
};

export const isLegacyDemoLog = (log: EmailLog): boolean => {
  const sig = LEGACY_DEMO_LOGS_MAP.get(String(log.id || '').trim());
  if (!sig) return false;
  const comune = String(log.comune || '').trim().toLowerCase();
  const email = String(log.email || '').trim().toLowerCase();
  return comune === sig.comune && email === sig.email;
};

export const sanitizeLegacyRuleStats = (
  rules: AutomationRule[],
  hasRealLogs: boolean
): { rules: AutomationRule[]; changed: boolean } => {
  if (hasRealLogs) return { rules, changed: false };
  let changed = false;
  const cleaned = rules.map((r) => {
    if (
      (r.id === 'RUL-001' && r.totaleInvii === 14) ||
      (r.id === 'RUL-002' && r.totaleInvii === 5)
    ) {
      changed = true;
      return {
        ...r,
        attiva: false,
        totaleInvii: 0,
        dataOraProgrammata:
          r.dataOraProgrammata === '2026-11-01T09:30' ? undefined : r.dataOraProgrammata,
      };
    }
    if (r.id === 'RUL-003' && r.dataOraProgrammata === '2026-11-04T10:00') {
      changed = true;
      return { ...r, dataOraProgrammata: undefined };
    }
    return r;
  });
  return { rules: cleaned, changed };
};

const PRESEEDED_TEMPLATE_SIGNATURES = new Map<string, string>([
  ['TPL-001', 'Sollecito Invio Materiale Mancante (Dinamico)'],
  ['TPL-002', 'Attivazione e Avvio del Servizio (Date Dinamiche)'],
  ['TPL-003', 'Sollecito Materiale Iniziale (Avvio)'],
  ['TPL-004', 'Sollecito Materiale (Solo Flusso 003 / Senza Mandati)'],
  ['TPL-005', 'Comunicazione Debito / Allineamento'],
  ['TPL-006', 'Avviso Scadenza Lavorazione Trimestrale'],
]);

const PRESEEDED_RULE_SIGNATURES = new Map<string, string>([
  ['RUL-001', 'Sollecito Dinamico Materiale Mancante'],
  ['RUL-002', 'Sollecito Mirato Solo Flusso 003 Mancante'],
  ['RUL-003', 'Mail di Attivazione e Richiesta Dati Iniziale'],
]);

export const isLegacyPreseededTemplate = (tpl: EmailTemplate): boolean => {
  const expectedName = PRESEEDED_TEMPLATE_SIGNATURES.get(String(tpl.id || '').trim());
  if (!expectedName) return false;
  const modDate = String(tpl.dataModifica || '').trim();
  const isUntouchedDate =
    modDate === '2026-11-16' || modDate === '2026-10-28' || modDate === '2026-10-29';
  return tpl.nome === expectedName && isUntouchedDate;
};

export const isLegacyPreseededRule = (rule: AutomationRule): boolean => {
  const expectedName = PRESEEDED_RULE_SIGNATURES.get(String(rule.id || '').trim());
  if (!expectedName) return false;
  return rule.nome === expectedName && (rule.totaleInvii || 0) === 0;
};

export const loadOrders = (): Order[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.ORDERS);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    const filtered = parsed.filter((o: Order) => !isLegacyDemoOrder(o));
    if (filtered.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(filtered));
    }
    return filtered;
  } catch (e) {
    console.error('Failed to load orders', e);
    return [];
  }
};

export const saveOrders = (orders: Order[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
  } catch (e) {
    console.error('Failed to save orders', e);
  }
};

export const loadTemplates = (): EmailTemplate[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.TEMPLATES);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    const filtered = parsed.filter((t: EmailTemplate) => !isLegacyPreseededTemplate(t));
    if (filtered.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(filtered));
    }
    return filtered;
  } catch (e) {
    console.error('Failed to load templates', e);
    return [];
  }
};

export const saveTemplates = (templates: EmailTemplate[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(templates));
  } catch (e) {
    console.error('Failed to save templates', e);
  }
};

export const loadRules = (): AutomationRule[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.RULES);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    const hasRealLogs = loadLogs().length > 0;
    const nonPreseeded = parsed.filter((r: AutomationRule) => !isLegacyPreseededRule(r));
    const { rules: sanitized, changed } = sanitizeLegacyRuleStats(nonPreseeded, hasRealLogs);
    if (changed || nonPreseeded.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEYS.RULES, JSON.stringify(sanitized));
    }
    return sanitized;
  } catch (e) {
    console.error('Failed to load rules', e);
    return [];
  }
};

export const saveRules = (rules: AutomationRule[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.RULES, JSON.stringify(rules));
  } catch (e) {
    console.error('Failed to save rules', e);
  }
};

export const loadLogs = (): EmailLog[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.LOGS);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    const filtered = parsed.filter((l: EmailLog) => !isLegacyDemoLog(l));
    if (filtered.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(filtered));
    }
    return filtered;
  } catch (e) {
    console.error('Failed to load logs', e);
    return [];
  }
};

export const saveLogs = (logs: EmailLog[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(logs));
  } catch (e) {
    console.error('Failed to save logs', e);
  }
};

export const loadPlaceholders = (): PlaceholderDefinition[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.PLACEHOLDERS);
    if (!data) return DEFAULT_PLACEHOLDERS;
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return DEFAULT_PLACEHOLDERS;
    let updated = false;
    const mapped = parsed.map((p: PlaceholderDefinition) => {
      if (p.tag?.toLowerCase() === '{{referenti}}' && p.label === 'Tutti i Referenti con Ruoli') {
        updated = true;
        return {
          ...p,
          label: 'Tutti i Referenti (solo nomi)',
          example: 'Dott. Roberto Mariani, Dott.ssa Silvia Sala',
        };
      }
      return p;
    });
    for (const requiredTag of ['{{anno_corrente}}', '{{step_lavorazione}}', '{{scadenza_trimestre}}']) {
      const def = DEFAULT_PLACEHOLDERS.find((d) => d.tag === requiredTag);
      if (
        def &&
        !mapped.some((p: PlaceholderDefinition) => p.tag?.toLowerCase() === requiredTag)
      ) {
        mapped.push(def);
        updated = true;
      }
    }
    if (updated) {
      localStorage.setItem(STORAGE_KEYS.PLACEHOLDERS, JSON.stringify(mapped));
    }
    return mapped;
  } catch (e) {
    console.error('Failed to load placeholders', e);
    return DEFAULT_PLACEHOLDERS;
  }
};

export const savePlaceholders = (placeholders: PlaceholderDefinition[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.PLACEHOLDERS, JSON.stringify(placeholders));
  } catch (e) {
    console.error('Failed to save placeholders', e);
  }
};

export const loadDriveTargets = (): DriveSyncTarget[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.DRIVE_TARGETS);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    console.error('Failed to load drive targets', e);
    return [];
  }
};

export const saveDriveTargets = (targets: DriveSyncTarget[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.DRIVE_TARGETS, JSON.stringify(targets));
  } catch (e) {
    console.error('Failed to save drive targets', e);
  }
};

export const loadSecurityConfig = (): SecurityConfig => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.SECURITY);
    if (!data) return DEFAULT_SECURITY_CONFIG;
    const rawParsed = JSON.parse(data) as Partial<SecurityConfig>;
    const parsed: SecurityConfig = { ...DEFAULT_SECURITY_CONFIG, ...rawParsed };
    if (!rawParsed.accessPasswordHash) {
      parsed.accessPasswordHash = DEFAULT_ACCESS_PASSWORD_HASH;
      parsed.accessPasswordEnabled = true;
    }
    if (!rawParsed.passepartoutHash) {
      parsed.passepartoutHash = DEFAULT_PASSEPARTOUT_HASH;
    }
    if (!parsed.adminEmail || parsed.adminEmail.trim().toLowerCase() === 'pires82@libero.it') {
      parsed.adminEmail = DEFAULT_SECURITY_CONFIG.adminEmail;
    }
    return parsed;
  } catch (e) {
    console.error('Failed to load security config', e);
    return DEFAULT_SECURITY_CONFIG;
  }
};

export const saveSecurityConfig = (cfg: SecurityConfig): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.SECURITY, JSON.stringify(cfg));
  } catch (e) {
    console.error('Failed to save security config', e);
  }
};

export const loadOutlookSenderEmail = (): string => {
  try {
    return localStorage.getItem(STORAGE_KEYS.OUTLOOK_SENDER) || '';
  } catch (e) {
    console.error('Failed to load Outlook sender email', e);
    return '';
  }
};

export const saveOutlookSenderEmail = (email: string): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.OUTLOOK_SENDER, email.trim());
  } catch (e) {
    console.error('Failed to save Outlook sender email', e);
  }
};

export const loadM365SenderEmail = (): string => {
  try {
    return localStorage.getItem(STORAGE_KEYS.M365_SENDER) || '';
  } catch (e) {
    console.error('Failed to load M365 sender email', e);
    return '';
  }
};

export const saveM365SenderEmail = (email: string): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.M365_SENDER, email.trim());
  } catch (e) {
    console.error('Failed to save M365 sender email', e);
  }
};

export interface SavedFilterPreset {
  id: string;
  name: string;
  materialFilter: 'all' | 'lavorabili' | 'mancante' | 'completo';
  rowStatusFilter: 'all' | 'incorso' | 'completati' | 'inlavorazione' | 'in_attesa' | 'annullati';
  colLavorabileFilter: 'all' | 'si' | 'no';
  colScadenzeFilter: 'all' | 'acquistato_si' | 'acquistato_no' | 'completato_si' | 'completato_no';
  colStepPrecFilter: 'all' | 'si' | 'no';
  colReportFilter: 'all' | 'inserito' | 'mancante';
  colFatturaFilter: 'all' | 'fatturato' | 'da_fatturare' | 'con_arretrati';
  colFinitoFilter: 'all' | 'si' | 'no';
  colGestionaleFilter: string;
  searchTerm?: string;
}

export const loadFilterPresets = (): SavedFilterPreset[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.FILTER_PRESETS);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to load filter presets', e);
    return [];
  }
};

export const saveFilterPresets = (presets: SavedFilterPreset[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.FILTER_PRESETS, JSON.stringify(presets));
  } catch (e) {
    console.error('Failed to save filter presets', e);
  }
};

export const loadQueuedEmails = (): QueuedEmail[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.QUEUED_EMAILS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const activeOrderIds = new Set(loadOrders().map((o) => o.id));
    const cleaned = parsed.filter(
      (q: QueuedEmail) => !LEGACY_DEMO_ORDERS_MAP.has(q.ordineId) || activeOrderIds.has(q.ordineId)
    );
    if (cleaned.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEYS.QUEUED_EMAILS, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch (e) {
    console.error('Failed to load queued emails', e);
    return [];
  }
};

export const saveQueuedEmails = (queue: QueuedEmail[]): void => {
  try {
    localStorage.setItem(STORAGE_KEYS.QUEUED_EMAILS, JSON.stringify(queue.slice(0, 500)));
  } catch (e) {
    console.error('Failed to save queued emails', e);
  }
};

export const exportAllDataAsJSON = (): string => {
  const bundle = {
    exportDate: new Date().toISOString(),
    version: '4.0',
    orders: loadOrders(),
    templates: loadTemplates(),
    rules: loadRules(),
    logs: loadLogs()
  };
  return JSON.stringify(bundle, null, 2);
};

export const exportOrdersAsCSV = (orders: Order[]): string => {
  const headers = [
    'ID',
    'Nome Ente',
    'Allineamento Anni',
    'Scadenze Anni',
    'Scadenze Acquistato',
    'Scadenze Completato',
    'Anno Competenza',
    'Trimestre',
    'Tipo Credenziali',
    'Fornitore SPID',
    'Nome Utente',
    'Password',
    'Referenti',
    'Email',
    'Telefoni',
    'Non Pagate',
    '003',
    'Password Inviata',
    'Export Inviato',
    'Data Ora Invio Attivazione',
    'Fatto Step Precedente',
    'Data Ora Report',
    'Data Fatturazione',
    'Ha Arretrati',
    'Finito',
    'Gestionale',
    'Note',
    'Stato'
  ];

  const escapeCSV = (val: string | undefined | null | boolean | number): string => {
    if (val === undefined || val === null) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = orders.map(o => {
    const refs = o.referenti?.map(r => r.nome + (r.ruolo ? ` (${r.ruolo})` : '')).join(' | ') || '';
    const emails = o.emails?.join(' | ') || '';
    const tels = o.telefoni?.map(t => `${t.numero}${t.intestatario ? ` (${t.intestatario})` : ''}`).join(' | ') || '';
    
    let statoStr = 'In lavorazione';
    if (o.rigaStato === 'Completato' || o.rigaCompletata) statoStr = 'Completato (Verde)';
    else if (o.rigaStato === 'InAttesaOrdine' || o.rigaInAttesaOrdine) statoStr = 'In attesa ordine (Blu)';
    else if (o.rigaStato === 'Annullato' || o.rigaAnnullata) statoStr = 'Annullato (Rosso)';

    return [
      escapeCSV(o.id),
      escapeCSV(o.nomeComune),
      escapeCSV(o.anniAllineare),
      escapeCSV(o.anniScadenze),
      escapeCSV(o.servizioScadenze?.acquistato || 'No'),
      escapeCSV(o.servizioScadenze?.completato || 'No'),
      escapeCSV(o.annoCompetenza),
      escapeCSV(o.trimestre),
      escapeCSV(o.credenziali?.tipo || 'Standard'),
      escapeCSV(o.credenziali?.spidProvider || ''),
      escapeCSV(o.credenziali?.nomeUtente || ''),
      escapeCSV(o.credenziali?.password || ''),
      escapeCSV(refs),
      escapeCSV(emails),
      escapeCSV(tels),
      escapeCSV(o.materiale?.nonPagate || 'No'),
      escapeCSV(o.materiale?.flusso003 || 'No'),
      escapeCSV(o.materiale?.passwordRicevuta || 'No'),
      escapeCSV(o.materiale?.exportRicevuto || 'No'),
      escapeCSV(o.dataOraAttivazione || ''),
      escapeCSV(o.fattoStepPrecedente || 'No'),
      escapeCSV(o.dataOraReport || ''),
      escapeCSV(o.dataFattura || ''),
      escapeCSV(o.haArretrati ? 'Sì' : 'No'),
      escapeCSV(o.finito || 'No'),
      escapeCSV(o.gestionale || ''),
      escapeCSV(o.note || ''),
      escapeCSV(statoStr)
    ].join(';');
  });

  return [headers.join(';'), ...rows].join('\r\n');
};

export const triggerFileDownload = (content: string | Blob, filename: string, mimeType: string = 'text/plain;charset=utf-8'): void => {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
