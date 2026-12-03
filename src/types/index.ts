export type OrderStatus =
  | 'In attesa materiale'
  | 'Materiale ricevuto'
  | 'In lavorazione'
  | 'Servizio attivo'
  | 'Completato'
  | 'In attesa ordine'
  | 'Annullato'
  | 'Sospeso';

export type StatoMaterialeConFareSenza = 'Sì' | 'No' | 'Fare senza' | '-';
export type StatoSemplice = 'Sì' | 'No' | '-';
export type StatoExport = 'Sì' | 'No' | 'In elaborazione' | '-';

export interface MaterialeDettaglio {
  nonPagate: StatoMaterialeConFareSenza; // Sì, No, Fare senza, -
  flusso003: StatoMaterialeConFareSenza;  // Sì, No, Fare senza (003), -
  passwordRicevuta: StatoSemplice;        // Sì, No, -
  exportRicevuto: StatoExport;            // Sì, No, In elaborazione, -
  exportData?: string;                    // es. "13/11/2026" impostata in automatico quando diventa In elaborazione
}

export interface ServizioScadenzeDettaglio {
  acquistato: 'Sì' | 'No';
  completato: 'Sì' | 'No';
}

export type TipoCredenziali = 'MEF' | 'Standard' | 'SPID';
export type StatoRigaEvidenziazione = 'InCorso' | 'Completato' | 'InAttesaOrdine' | 'InLavorazione' | 'Annullato';

export type SpidProvider =
  | 'Poste Italiane'
  | 'InfoCert'
  | 'Aruba ID'
  | 'Namirial'
  | 'Register.it / SpidItalia'
  | 'Sielte'
  | 'Intesa'
  | 'TIM'
  | 'Lepida'
  | 'Altro';

export const SPID_PROVIDERS: SpidProvider[] = [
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

export interface CredenzialiDettaglio {
  tipo: TipoCredenziali; // Standard o SPID
  nomeUtente: string;
  password: string;
  spidProvider?: SpidProvider;
  spidTelefonoOtp?: string;
  spidNote?: string;
}

export interface ReferenteItem {
  id: string;
  nome: string;
  ruolo?: string;
}

export interface TelefonoItem {
  id: string;
  numero: string;
  intestatario?: string; // Nome di chi è il numero (es. "Dott.ssa Brambilla")
}

export type Trimestre = 'T1_APRILE' | 'T2_LUGLIO' | 'T3_OTTOBRE' | 'T4_GENNAIO';

export interface TrimestreConfig {
  id: Trimestre;
  nome: string;
  dataFotografia: string; // '31/03', '30/06', '30/09', '31/12'
  numero: 1 | 2 | 3 | 4;
}

export const TRIMESTRI: TrimestreConfig[] = [
  { id: 'T1_APRILE', nome: '1° Trimestre', dataFotografia: '31/03', numero: 1 },
  { id: 'T2_LUGLIO', nome: '2° Trimestre', dataFotografia: '30/06', numero: 2 },
  { id: 'T3_OTTOBRE', nome: '3° Trimestre', dataFotografia: '30/09', numero: 3 },
  { id: 'T4_GENNAIO', nome: '4° Trimestre', dataFotografia: '31/12', numero: 4 },
];

export interface ServizioSpotItem {
  id: string;
  nome: string;       // Nome personalizzabile (es. "Bonifica CSV") -> in statistiche: 850399 - Altri servizi (nome)
  valore?: string;    // Dettaglio breve o anno (visibile in tabella sotto Allineamento e Scadenze)
  importo?: number;   // Costo in € per statistiche codice 850399
  completato?: 'Sì' | 'No';
}

export interface CostiServizi {
  importoArretrati?: number;        // 850252 - Arretrati
  anniArretratiCosto?: string;      // Anni arretrati indicati dall'utente (es. "2018 - 2025")
  importoAllineamento?: number;     // 850354 - Allineamento {anno}
  importoScadenze?: number;         // 850244 - Scadenze {anno}
  altriServiziNome?: string;        // Descrizione personalizzabile 850399 - Altri servizi (...)
  importoAltriServizi?: number;     // Importo manuale aggiuntivo codice 850399
}

export interface DiaryEntry {
  id: string;
  dataOra: string;    // "gg/mm/aaaa hh:mm:ss"
  isoTs?: string;     // ISO timestamp per ordinamento esatto
  tipo:
    | 'creazione'
    | 'lavorazione'
    | 'modifica'
    | 'materiale'
    | 'credenziali'
    | 'fatturazione'
    | 'email'
    | 'nota';
  titolo: string;
  dettaglio: string;
}

export interface Order {
  id: string;
  nomeComune: string;        // Nome ente senza "Comune di" (es. "Desio", "Sesto San Giovanni")
  anniAllineare: string;     // es. "2026 - 2028"
  anniScadenze: string;      // es. "2026 - 2028" o "Non acquistato"
  annoCompetenza: number;    // es. 2026
  trimestre: Trimestre;      // es. T1_APRILE

  // Servizio scadenze (Acquistato e Completato)
  servizioScadenze: ServizioScadenzeDettaglio;

  // Servizi spot aggiuntivi (sotto Allineamento e Scadenze, modificabili anche da fuori)
  altriServizi?: ServizioSpotItem[];

  // Costi servizi per statistiche e codici fatturazione (850252, 850354, 850244, 850399)
  costiServizi?: CostiServizi;

  // Credenziali accesso
  credenziali: CredenzialiDettaglio;

  // Referenti (molteplici)
  referenti: ReferenteItem[];

  // Contatti molteplici (Email e Telefoni con intestatario)
  emails: string[];
  telefoni: TelefonoItem[];

  // Materiale inviato (4 voci centrate con titoli in grassetto)
  materiale: MaterialeDettaglio;

  // Data e ora inizio lavorazione & mail di attivazione (complessiva e divisa per servizio)
  dataOraInizioLavorazione?: string;
  dataOraAttivazione?: string;
  attivazioniServizi?: {
    allineamento?: string;
    scadenze?: string;
    altro?: string;
  };

  // Step precedente fatto (valido dal 2° trimestre in poi)
  fattoStepPrecedente?: StatoSemplice; // 'Sì' | 'No'

  // Report (Data e ora invio report, inseribile SEMPRE anche al primo trimestre)
  dataOraReport?: string;
  reportServizi?: {
    allineamento?: string;
    scadenze?: string;
  };

  // Fattura (Inseribile solo a gennaio / 4° trimestre a meno che non ci siano arretrati)
  dataFattura?: string;
  haArretrati?: boolean;
  arretratiFatturati?: boolean; // Se true, gli arretrati sono stati fatturati in questo trimestre e non verranno ribaltati nel prossimo
  anniArretrati?: string;       // es. "2015 - 2025"

  // Finito
  finito: StatoSemplice; // 'Sì' | 'No'

  // Gestionale dell'ente
  gestionale?: string;

  // Note varie
  note?: string;

  // Stato riga: 'Completato' (Verde), 'InAttesaOrdine' (Blu), 'Annullato' (Rosso), 'InCorso' (Neutro)
  rigaStato?: StatoRigaEvidenziazione;
  // Compatibilità
  rigaCompletata?: boolean;
  rigaAnnullata?: boolean;
  rigaInAttesaOrdine?: boolean;

  dataScadenzaMateriale?: string;
  dataInserimento: string;
  meseAcquisto?: string; // Mese di acquisto ordine (es. Aprile, Giugno, Settembre, Novembre)
  stato: OrderStatus;
  ultimoInvio?: string;

  // Tracciamento sequenze automatiche e solleciti
  ultimoSollecitoAt?: string;
  stepSequenzaCompletato?: number;

  // Diario cronologico di tutte le modifiche e attività sull'ente
  storicoModifiche?: DiaryEntry[];

  // Cestino (soft-delete sincronizzato tra dispositivi)
  cestinato?: boolean;
  cestinatoAt?: string;
}

export type TemplateCategoria =
  | 'Avvio'
  | 'Avvio allineamento'
  | 'Avvio scadenze'
  | 'Avvio altro'
  | 'Report allineamento'
  | 'Report scadenze'
  | 'Sollecito materiale (avvio)'
  | 'Sollecito materiale (mancante)'
  | 'Sollecito materiale (senza mandati)'
  | 'Comunicazione debito'
  | 'Scadenza'
  | 'Altro';

export interface EmailAttachmentPayload {
  name: string;
  mimeType: string;
  contentBase64: string;
  size?: number;
}

export interface EmailTemplate {
  id: string;
  nome: string;
  descrizione: string;
  oggetto: string;
  corpo: string;
  corpoHtml?: string; // HTML formattato originale (es. Arial 10pt, grassetto, sottolineato, colori)
  categoria: TemplateCategoria;
  dataModifica: string;
}

export type TriggerType =
  | 'data_fissa'
  | 'materiale_non_inviato'
  | 'giorni_dopo_attivazione'
  | 'export_in_elaborazione_fermo'
  | 'giorni_prima_scadenza'
  | 'giorni_dopo_creazione'
  | 'ricorrente_settimanale'
  | 'manuale_multiplo';

export type MaterialTriggerCondition =
  | 'qualsiasi_mancante'
  | 'manca_non_pagate'
  | 'manca_003'
  | 'manca_password'
  | 'manca_solo_003'
  | 'manca_solo_non_pagate'
  | 'materiale_completo'
  | 'attivazione_da_inviare'
  | 'acquistato_scadenze'
  | 'acquistato_allineamento'
  | 'acquistato_altri_servizi'
  | 'tutti';

export type M365DispatchMode = 'coda' | 'send' | 'draft';

export interface AutomationRule {
  id: string;
  nome: string;
  descrizione: string;
  templateId: string;
  tipoTrigger: TriggerType;
  attiva: boolean;
  annoCompetenza?: number;
  trimestre?: Trimestre;
  soloPeriodoAttivo?: boolean;
  dataOraProgrammata?: string;
  giorniOffset?: number;
  oraRicorrente?: string;
  giornoSettimana?: number;
  soloMaterialeNonInviato: boolean;
  condizioneMateriale?: MaterialTriggerCondition;
  filtroStato?: OrderStatus | 'Tutti';
  comuniSpecifici?: string[];
  sequenzaId?: string;
  sequenzaStep?: number;
  modalitaInvioM365?: M365DispatchMode;
  ultimoControllo?: string;
  totaleInvii: number;
}

export interface QueuedEmail {
  id: string;
  ordineId: string;
  nomeComune: string;
  destinatarioEmail: string;
  templateId: string;
  templateNome: string;
  regolaId?: string;
  regolaNome?: string;
  sequenzaId?: string;
  sequenzaStep?: number;
  modalitaInvioM365?: M365DispatchMode;
  oggetto: string;
  corpo: string;
  corpoHtml?: string;
  dataCreazione: string;
  dataProgrammata: string;
  stato: 'In attesa' | 'Inviata' | 'Annullata' | 'Bozza';
  motivo: string;
  isSimulation?: boolean;
}

export interface EmailLog {
  id: string;
  dataInvio: string;
  comune: string;
  email: string;
  oggetto: string;
  templateNome: string;
  regolaNome?: string;
  canale:
    | 'Programma Outlook PC'
    | 'Microsoft 365 OAuth'
    | 'Outlook Desktop (.eml)'
    | 'Outlook Web'
    | 'Python Automation'
    | 'Mailto Client';
  stato: 'Successo' | 'Bozza creata' | 'Errore';
  note?: string;
}

export type PlaceholderGroup =
  | 'Ente'
  | 'Periodo'
  | 'Referenti'
  | 'Contatti'
  | 'Accesso'
  | 'Materiale'
  | 'Avanzamento'
  | 'Note'
  | 'Personalizzato';

export interface PlaceholderDefinition {
  id: string;
  tag: string;          // es. "{{nome_comune}}"
  label: string;        // Descrizione leggibile
  example: string;      // Valore d'esempio o default
  group: PlaceholderGroup;
  sourceField?: string; // Campo dinamico collegato (es. "nomeComune", "custom")
  customValue?: string; // Valore fisso se sourceField === 'custom' (o fallback)
}

export interface DriveSyncTarget {
  id: string;
  email: string;
  displayName?: string;
  fileId?: string;
  fileName: string;
  autoSync: boolean;
  lastSyncedAt?: string;
  lastStatus?: 'ok' | 'pending_auth' | 'error';
  lastError?: string;
}

export interface SecurityConfig {
  adminEmail: string;             // birredda@gmail.com
  accessPasswordEnabled: boolean;
  accessPasswordHash?: string;    // SHA-256 hash della password di accesso
  passepartoutHash?: string;      // SHA-256 hash del passepartout amministratore
  isLocked: boolean;              // true = programma e dati bloccati dall'amministratore
  lockReason?: string;
  lockedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface WorkspaceContext {
  workspaceUid: string;
  isCollaborator: boolean;
  ownerEmail: string;
  sharedWorkEmail: string;
  authorizedEmails: string[];
  isExplicitlyDetached?: boolean;
}

